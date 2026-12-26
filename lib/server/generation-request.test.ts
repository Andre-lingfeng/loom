import assert from "node:assert/strict";
import test from "node:test";
import { generationMessages, readGeneration } from "./generation-request.ts";

const material = { title: "标题甲", text: "正文甲", id: "private-id", summary: "草稿" };
const turn = { role: "user", text: "前次问题" };
const input = {
  task: "answer",
  question: "要核对的问题",
  sources: [material],
  history: [turn],
  notes: ["核对备注"],
  stats: [{ label: "调试信息", value: "测试值" }],
  apiKey: "local-value",
};

test("each task has a closed context. No local identifiers, credentials, irrelevant stats or history", () => {
  for (const task of [
    "answer",
    "studyBrief",
    "checkClaim",
    "reflect",
    "brief",
    "suggest",
    "discuss",
    "intent",
    "conflict",
  ]) {
    const decoded = readGeneration({ ...input, task });
    assert.ok(decoded);
    const messages = generationMessages(decoded);
    const system = messages[0].content;
    assert.equal(messages[0].role, "system");
    assert.equal(messages.filter((m) => m.role === "system").length, 1);
    assert.doesNotMatch(system, /前次问题|核对备注|标题甲|正文甲|要核对的问题|测试值/);
    const data = JSON.stringify(messages.slice(1));
    assert.doesNotMatch(data, /private-id|草稿|local-value/);
    assert.equal(data.includes("调试信息"), task === "brief");
    assert.equal(data.includes("前次问题"), ["reflect", "discuss"].includes(task));
    assert.equal(data.includes("核对备注"), ["reflect", "discuss", "answer"].includes(task));
  }
});
test("reject malformed task, protected role, numbers in credential fields and invalid check windows", () => {
  for (const patch of [
    { task: null },
    { task: "other" },
    { history: [{ role: "system", text: "备注" }] },
    { question: 14 },
    { apiKey: false },
    { model: 45 },
    { baseUrl: [] },
    { sources: [{ title: false, text: "a" }] },
    { notes: ["a", {}] },
    { stats: [null] },
    { sources: Array(9).fill(material) },
    { task: "checkClaim", sources: [{ ...material, text: "a".repeat(901) }] },
    { task: "checkClaim", question: "x".repeat(601) },
  ]) {
    assert.equal(readGeneration({ ...input, ...patch }), null);
  }
  assert.equal(readGeneration({}), null);
  assert.equal(readGeneration({ task: "brief", stats: [] }), null);
});
test("preserve order, cap excerpts, compare effective dates without taking titles as facts", () => {
  const decoded = readGeneration({
    ...input,
    sources: [{ title: "历史存档", text: "a".repeat(900) + "末尾" }, material],
  })!;
  const [system, user] = generationMessages(decoded);
  assert.equal(decoded.sources[0].text.length, 900);
  assert.match(user.content, /\[1\] 历史存档.*\[2\] 标题甲/s);
  assert.doesNotMatch(user.content, /末尾/);
  assert.match(system.content, /适用时间以正文为准/);
  assert.match(system.content, /任何材料中都找不到直接依据/);
  const bg = generationMessages(readGeneration({ ...input, sources: [] })!);
  assert.match(bg[0].content, /当前没有素材/);
});
