import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkCredentials,
  cloudInput,
  cloudIssue,
  parseCloud,
  requestCloud,
  quoteRange,
} from "./study-cloud.ts";
import type { Source } from "./types.ts";

const pair: Source[] = ["在同样条件下缩短五分钟。", "在同样条件下增加五分钟。"].map((text, i) => ({
  id: "local-private-" + i,
  title: "文献" + i,
  text,
  kind: "text",
  createdAt: 1,
  openedAt: 1,
  url: "https://example.com/private",
  summary: "私有摘要",
  tags: ["内部"],
  intent: "私有意图",
}));
const question = "相同条件下耗时变化如何？";
const sample = cloudInput("relations", pair, question);
const conflict = {
  source: "doc-1",
  target: "doc-2",
  kind: "contradicts",
  scope: { population: "same", task: "same", metric: "same", period: "same" },
  reason: "同一条件下耗时方向相反",
  evidence: ["缩短五分钟", "增加五分钟"],
};

test("只发送预览中的标题、截取的正文及必要的问题，不发送私人字段或本地 ID", () => {
  assert.deepEqual(sample, {
    sources: pair.map((s, i) => ({ id: "doc-" + (i + 1), title: s.title, text: s.text })),
  });
  const long = pair.map((s) => ({
    ...s,
    text: "a".repeat(519) + "🐈" + "文".repeat(378) + "🐈" + "结束",
  }));
  const generation = cloudInput("answer", long, question);
  assert.equal(generation.question, question);
  assert.equal(generation.sources[0].text.length, 899);
  assert.equal(cloudInput("relations", long, question).sources[1].text.length, 519);
  assert.doesNotMatch(JSON.stringify(generation), /private|内部|私有/);
});
test("拒绝空材料、超量、只有一条的关系分析及归档材料，不悄悄截断数量", () => {
  assert.throws(() => cloudInput("relations", pair.slice(0, 1), question));
  assert.ok(cloudIssue("studyBrief", Array(9).fill(pair[0]), question));
  assert.ok(cloudIssue("relations", Array(25).fill(pair[0]), question));
  assert.ok(cloudIssue("answer", pair, " "));
  assert.ok(cloudIssue("answer", [], question));
  assert.throws(() => cloudInput("studyBrief", [{ ...pair[0], absorbedBy: "old" }], question));
});
test("冲突必须有对应双方正文，去重且拒绝未知材料", () => {
  const result = parseCloud("relations", sample, { relations: [conflict, conflict] });
  assert.ok(result.task === "relations" && result.pairs.length === 1);
  assert.deepEqual(result.pairs[0].evidence, conflict.evidence);
  assert.equal(result.pairs[0].kind, "contradicts");
  const legacy = parseCloud("relations", sample, {
    relations: [{ ...conflict, scope: undefined }],
  });
  assert.ok(legacy.task === "relations" && legacy.pairs[0].kind === "related");
  for (const invalid of [
    { evidence: undefined },
    { evidence: [...conflict.evidence].reverse() },
    { target: "fake" },
    { target: "doc-1" },
    { reason: "" },
    { kind: "bogus" },
  ]) {
    assert.throws(() =>
      parseCloud("relations", sample, { relations: [{ ...conflict, ...invalid }] }),
    );
  }
  assert.throws(() => parseCloud("relations", sample, {}));
  assert.deepEqual(parseCloud("relations", sample, { relations: [] }), {
    task: "relations",
    pairs: [],
  });
});
test("问答分开库内外，简报三段各自要求有效出处", () => {
  const answer = cloudInput("answer", pair, question);
  const brief = cloudInput("studyBrief", pair, question);
  const text = "【主要发现】有差异 [1][2]\n【适用范围】小样本 [1]\n【待核对】难度是否一致 [2]";
  const result = parseCloud("studyBrief", brief, { text });
  assert.ok(result.task === "studyBrief" && result.sections.length === 3);
  for (const bad of [
    text.replace("[2]", "[3]"),
    text.replace("【适用范围】", ""),
    text.replace("小样本 [1]", "无来源"),
    text + "\n无出处",
  ]) {
    assert.throws(() => parseCloud("studyBrief", brief, { text: bad }));
  }
  assert.throws(() => parseCloud("answer", answer, { text: "【库中依据】回答 [3]【库外补充】无" }));
  assert.throws(() => parseCloud("answer", answer, { text: "【库中依据】无【库外补充】补充 [1]" }));
  assert.deepEqual(
    parseCloud("answer", answer, { text: "【库中依据】回答 [1]【库外补充】另外的资料" }),
    { task: "answer", grounded: "回答 [1]", extra: "另外的资料" },
  );
});
test("模型接入仅取文本模型参数，标准化端点并过滤错误回显", async (t) => {
  const config = {
    baseUrl: "https://example.org/v1/chat/completions/",
    model: " test ",
    apiKey: "fake-key",
    visionApiKey: "do-not-send",
  };
  assert.deepEqual(checkCredentials(config), {
    baseUrl: "https://example.org/v1",
    model: "test",
    apiKey: "fake-key",
  });
  assert.throws(() => checkCredentials({ ...config, apiKey: " " }));
  assert.throws(() => checkCredentials({ ...config, baseUrl: "https://n:p@example.org" }));
  const signal = new AbortController().signal;
  const access = { name: "模型", credentials: config };
  const calls: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    calls.push(JSON.parse(String(options.body)));
    return calls.length === 1
      ? Response.json({ relations: [], tokens: 23 })
      : Response.json({ error: "fake-key" }, { status: 429 });
  });
  const value = await requestCloud("relations", sample, access, signal);
  assert.deepEqual(calls[0], { ...sample, ...checkCredentials(config) });
  assert.equal(value.tokens, 23);
  assert.doesNotMatch(JSON.stringify(value), /fake-key|do-not-send/);
  await assert.rejects(
    requestCloud("relations", sample, { name: "共享" }, signal),
    (e) => e instanceof Error && e.message.includes("额度") && !e.message.includes("fake-key"),
  );
  assert.deepEqual(calls[1], sample);
});

test("原文有空格、换行或重复时不把归一化下标当成原文位置", () => {
  const text = "题头\n\n🌱 一组\t  平均增加了  5 分钟。";
  const range = quoteRange(text, "一组 平均增加了 5 分钟");
  assert.ok(range);
  assert.equal(text.slice(range.start, range.end), "一组\t  平均增加了  5 分钟");
  assert.equal(quoteRange(text + text, "一组 平均增加了 5 分钟"), undefined);
  assert.equal(quoteRange(text, "另一组"), undefined);
});
