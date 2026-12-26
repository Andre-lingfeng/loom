import { test } from "node:test";
import assert from "node:assert/strict";
import {
  prepareToolRequest,
  parseToolRequest,
  readPlan,
  verifyToolVerdict,
  toolName,
} from "../kb/evidence-tool.ts";
import { evidenceCompletion, evidenceResult } from "./evidence-tool.ts";

const items = [
  { title: "资料甲", text: "第一项只用于校对。" },
  { title: "资料乙", text: "周四实测通行时间为 18 分钟。" },
  { title: "资料丙", text: "周五实测通行时间为 23 分钟。" },
];
const question = "周五通行时间是 23 分钟。";
const chosen = { id: "call_3", numbers: [3, 2] };
const first = prepareToolRequest(question, items);
const second = prepareToolRequest(question, items, chosen);
function plan(numbers: unknown = chosen.numbers, name = toolName) {
  return {
    id: chosen.id,
    type: "function",
    function: { name, arguments: JSON.stringify({ numbers }) },
  };
}
const completion = (tool_calls: unknown[], finish_reason = "tool_calls") => ({
  choices: [{ finish_reason, message: { tool_calls } }],
});
const verdict = {
  verdict: "supported",
  reason: "请对照原文。",
  evidence: [{ source: 3, quote: items[2].text }],
};
const output = (v: unknown, finish_reason = "stop") => ({
  choices: [{ finish_reason, message: { content: JSON.stringify(v) } }],
});
test("选材前不读取正文，即使素材带有额外私密字段也只投影标题", () => {
  const restricted = {
    title: "资料甲",
    get text(): string {
      throw Error("提前读取正文");
    },
    secret: "private-tag",
  };
  const requested = prepareToolRequest(question, [restricted, items[1], items[2]]);
  const approved = prepareToolRequest(question, [restricted, items[1], items[2]], chosen);
  assert.equal(JSON.stringify(requested), JSON.stringify(first));
  assert.equal(JSON.stringify(approved), JSON.stringify(second));
  assert.ok(!JSON.stringify(evidenceCompletion(first)).includes(items[1].text));
  assert.ok(!JSON.stringify(evidenceCompletion(second)).includes("private-tag"));
  assert.throws(() => parseToolRequest({ ...first, clips: [] }));
});
test("单个只读调用可以保留非连续编号，空选材不会执行第二步", () => {
  assert.deepEqual(evidenceResult(first, completion([plan()])), { plan: chosen });
  assert.deepEqual(evidenceResult(first, completion([plan([])])), {
    plan: { ...chosen, numbers: [] },
  });
  assert.throws(() => prepareToolRequest(question, items, { ...chosen, numbers: [] }));
  const messages = evidenceCompletion(second).messages;
  assert.deepEqual(
    messages.map((m) => m.role),
    ["system", "user", "assistant", "tool"],
  );
  assert.equal("tool_call_id" in messages[3] ? messages[3].tool_call_id : "", chosen.id);
  assert.deepEqual(JSON.parse(messages[3].content!), [
    { source: 3, text: items[2].text },
    { source: 2, text: items[1].text },
  ]);
  assert.ok(!JSON.stringify(messages).includes(items[0].text));
  assert.deepEqual(evidenceResult(second, output(verdict)), { check: verdict });
});
test("拒绝工具名替换、并行调用、额外参数、越界、重复、截断与异常编号", () => {
  const changed = plan();
  changed.function.arguments = JSON.stringify({ numbers: [3], path: "file" });
  for (const out of [
    completion([plan([1], "other_tool")]),
    completion([changed]),
    completion([plan(), plan()]),
    completion([plan()], "length"),
    completion([]),
    completion([plan(false)]),
    completion([plan([1, 1])]),
    completion([plan([0])]),
    completion([plan([1.1])]),
    completion([plan([4])]),
    completion([plan(["1"])]),
    completion([{ ...plan(), id: "bad\nline" }]),
    output(verdict),
    null,
    {},
  ])
    assert.throws(() => evidenceResult(first, out));
  assert.throws(() => readPlan({ id: "c", numbers: [1, 2, 3, 4, 5] }, 8));
});
test("二次调用禁止范围外片段、换序、空文、额外片段与过长输入", () => {
  if (second.step !== "review") throw Error();
  for (const clips of [
    [],
    [second.clips[0], second.clips[0]],
    [...second.clips].reverse(),
    [...second.clips, { source: 1, text: "extra" }],
    [{ source: 3, text: " " }, second.clips[1]],
    [{ source: 3, text: "文".repeat(901) }, second.clips[1]],
  ])
    assert.throws(() => parseToolRequest({ ...second, clips }));
  for (const request of [
    { ...first, titles: [] },
    { ...first, titles: ["  "] },
    { ...first, titles: Array(9).fill("a") },
    { ...first, titles: ["a".repeat(501)] },
    { ...first, statement: "x".repeat(601) },
    { ...first, statement: "  " },
    { ...first, step: "unknown" },
  ])
    assert.throws(() => parseToolRequest(request));
});
test("二次核对只接受已选原话，不将未选正文、错引、截断或递归工具调用视作支持", () => {
  for (const evidence of [
    [{ source: 1, quote: items[0].text }],
    [{ source: 2, quote: items[2].text }],
    [{ source: 3, quote: "这句话并不存在" }],
    [],
    [{ source: 3, quote: "" }],
  ])
    assert.throws(() => verifyToolVerdict(second, { ...verdict, evidence }));
  assert.throws(() => evidenceResult(second, output(verdict, "length")));
  assert.throws(() => evidenceResult(second, completion([plan()])));
  const bad = prepareToolRequest("周五实测只有 19 分钟。", items, chosen);
  assert.equal(verifyToolVerdict(bad, verdict).verdict, "insufficient");
});
test("用户可拒绝部分申请，模型无法引用用户取消勾选的正文", () => {
  const protectedItem = {
    title: items[2].title,
    get text(): string {
      throw Error("读取了被拒绝的片段");
    },
  };
  const allowed = prepareToolRequest(question, [items[0], items[1], protectedItem], chosen, [2]);
  if (allowed.step !== "review") throw Error();
  assert.deepEqual(allowed.plan.numbers, [3, 2]);
  assert.deepEqual(allowed.clips, [{ source: 2, text: items[1].text }]);
  assert.throws(() => verifyToolVerdict(allowed, verdict));
  assert.throws(() => prepareToolRequest(question, items, chosen, []));
  assert.throws(() => prepareToolRequest(question, items, chosen, [1]));
  const permitted = {
    ...verdict,
    verdict: "opposed",
    evidence: [{ source: 2, quote: items[1].text }],
  };
  assert.deepEqual(verifyToolVerdict(allowed, permitted), permitted);
});
