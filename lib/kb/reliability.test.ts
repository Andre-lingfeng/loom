import assert from "node:assert/strict";
import { test } from "node:test";

import { answerQuery } from "./answer.ts";
import { applyBackup, buildBackup, parseBackup } from "./backup.ts";
import type { BackupFile } from "./backup.ts";
import { splitAnswer, verifyRelation } from "./evidence.ts";
import { analyzeGaps } from "./gaps.ts";
import { assertAcyclic, deriveConflicts, projectJudgments, revise } from "./judgments.ts";
import { keys, idsKey, persist } from "./persistence.ts";
import type { Conflict, Source } from "./types.ts";

const source = (id: string): Source => ({
  id,
  title: "检索实验 " + id,
  text: "检索练习和间隔学习 " + id,
  summary: "实验",
  tags: [],
  kind: "text",
  createdAt: 1,
  openedAt: 2,
});
const pair = (aId: string, bId: string): Conflict => ({
  id: [aId, bId].sort().join("|"),
  aId,
  bId,
  status: "pending",
  reason: "示例分歧",
});
const sources = ["s7", "s8"].map(source);
const pending = pair("s7", "s8");
const first = revise(pending, "a", "区分任务和人群", 1);
const edges = {
  ids: idsKey(sources),
  at: 1,
  tokens: 5,
  edges: [
    {
      source: "s7",
      target: "s8",
      strength: 0.9,
      kind: "contradicts" as const,
      shared: [],
      level: "strong" as const,
    },
  ],
};
function file(): BackupFile {
  return parseBackup(
    JSON.stringify({
      format: "loom-backup",
      version: 1,
      sources: projectJudgments(sources, [first]),
      conflicts: [first],
      edges,
    }),
  );
}
function mockStorage() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => data.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  return { storage, data };
}

test("合并同 ID 演示素材可还原反方、用户判断、关系缓存并保留本机收藏理由", () => {
  const { storage } = mockStorage();
  storage.setItem("loom.llm.v1", "TEST_KEY_ONLY");
  persist({ sources: [{ ...sources[0], intent: "本机笔记" }, sources[1]], conflicts: [pending] });
  const backup = file();
  applyBackup(backup);
  const after = buildBackup();
  assert.equal(after.sources[0].intent, "本机笔记");
  assert.deepEqual(after.sources[0].absorbed, ["s8"]);
  assert.equal(after.sources[1].absorbedBy, "s7");
  assert.equal(after.conflicts[0].note, first.note);
  assert.deepEqual(after.edges, edges);
  assert.ok(!JSON.stringify(after).includes("TEST_KEY_ONLY"));
  assert.equal(applyBackup(backup).conflicts, 0);
  const repeated = buildBackup();
  assert.deepEqual(repeated.sources, after.sources);
  assert.deepEqual(repeated.conflicts, after.conflicts);
});

test("保留本机改判，完整恢复才替换；素材集合不同不使用旧缓存", () => {
  mockStorage();
  const mine = revise(first, "both", "需要比较不同任务", 2);
  persist({ sources: [...sources, source("more")], conflicts: [mine] });
  assert.equal(applyBackup(file()).kept, 1);
  const merged = buildBackup();
  assert.deepEqual(merged.conflicts, [mine]);
  assert.equal(merged.edges, null);
  assert.deepEqual(merged.sources[1].disputesWith, ["s7"]);
  applyBackup(file(), "restore");
  const restored = buildBackup();
  assert.equal(restored.sources.length, 2);
  assert.deepEqual(restored.edges, edges);
  assert.deepEqual(restored.conflicts, [first]);
  assert.equal(restored.sources[1].disputesWith, undefined);
});

test("原地合并同 ID 异文时中止；缺失端点、未知版本和重复 ID 不能进入库", () => {
  const { data } = mockStorage();
  persist({ sources: [{ ...sources[0], text: "修改后的正文" }] });
  const before = new Map(data);
  assert.throws(() => applyBackup(file()), /合并已取消/);
  for (const patch of [
    { version: 2 },
    { conflicts: [pair("s7", "missing")] },
    { sources: [sources[0], sources[0]] },
    { sources: [{ ...sources[0], tags: null }, sources[1]] },
    { conflicts: [{ ...first, note: "" }] },
  ])
    assert.throws(() => parseBackup(JSON.stringify({ ...file(), ...patch })));
  assert.deepEqual(data, before);
});

test("多键写入中途空间耗尽，撤销之前的写入并恢复旧缓存", () => {
  const { data, storage } = mockStorage();
  persist({ sources, edges, conflicts: [] });
  const before = new Map(data);
  const setItem = storage.setItem;
  let written = 0;
  storage.setItem = (key, value) => {
    if (++written === 2) throw new Error("QuotaExceededError");
    setItem(key, value);
  };
  assert.throws(
    () => persist({ sources: [...sources, source("extra")], conflicts: [first], edges: null }),
    /未保存/,
  );
  assert.deepEqual(data, before);
  assert.ok(data.has(keys.edges));
});

test("重新分析不丢判断，反向边不重复，改判历史能经 JSON 备份恢复", () => {
  assert.throws(() => revise(first, "both", "  一二三四五  ", 2));
  const changed = revise(first, "b", "选取第二项研究", 2);
  const both = revise(changed, "both", "样本条件不同应并存", 3);
  assert.equal(revise(both, "both", "样本条件不同应并存", 4), both);
  assert.deepEqual(deriveConflicts([], [both]), [both]);
  assert.deepEqual(deriveConflicts([{ ...edges.edges[0], source: "s8", target: "s7" }], [both]), [
    both,
  ]);
  const backup = parseBackup(JSON.stringify({ ...file(), conflicts: [both] }));
  mockStorage();
  applyBackup(backup);
  const after = buildBackup();
  assert.deepEqual(
    after.conflicts[0].history?.map((h) => h.note),
    [first.note, changed.note],
  );
  assert.equal(after.sources[0].absorbed, undefined);
  assert.deepEqual(after.sources[0].disputesWith, ["s8"]);
});

test("同一素材的多组判断互不抹除，删除后不留下悬空归档，拒绝成环", () => {
  const three = [...sources, source("s9")];
  const second = revise(pair("s7", "s9"), "a", "另一个独立判断", 2);
  const modified = revise(first, "both", "两项都有参考价值", 3);
  const initial = projectJudgments(three, [first, second]);
  const after = projectJudgments(initial, [modified, second]);
  assert.deepEqual(after[0].absorbed, ["s9"]);
  assert.deepEqual(after[0].disputesWith, ["s8"]);
  assert.equal(after[1].supersededBy, undefined);
  const orphan = projectJudgments(after.slice(1), []);
  assert.equal(orphan[1].absorbedBy, undefined);
  assert.equal(orphan[0].disputesWith, undefined);
  const cycle = projectJudgments(three, [
    first,
    revise(pair("s8", "s9"), "a", first.note!, 3),
    revise(second, "b", first.note!, 4),
  ]);
  assert.throws(() => assertAcyclic(cycle), /循环/);
});

test("归档证据不参与检索，全部被取代时也不兜底引用", () => {
  const after = projectJudgments(sources, [first]);
  assert.deepEqual(
    answerQuery("检索练习", after).citations.map((x) => x.sourceId),
    ["s7"],
  );
  assert.equal(answerQuery("检索练习", after.slice(1)).empty, true);
});

test("缺口去除同 URL、跨站同文和反方归档，分歧与近似匹配不当作充分支撑", () => {
  const list = ["x", "y", "z"].map(source);
  const copies = [
    { ...list[0], url: "https://example.org/doc?utm_source=feed" },
    { ...list[1], url: "https://example.org/doc#intro" },
    { ...list[2], text: list[1].text },
    { ...source("archived"), absorbedBy: "x" },
  ];
  assert.equal(analyzeGaps("检索练习", copies).terms[0].count, 1);
  assert.equal(analyzeGaps("检索练习", list).coverage, 100);
  const both = projectJudgments(list, [revise(pair("x", "y"), "both", first.note!, 1)]);
  assert.equal(analyzeGaps("检索练习", both).coverage, 0);
  assert.equal(analyzeGaps("检索模型", list).terms[0].count, 0);
});

test("条件不同、范围缺失或引文不实不能锁定简报；同条件原文可核对才进入待办", () => {
  const row = {
    population: "same",
    task: "same",
    metric: "same",
    period: "same",
    quoteA: "速度明显提升",
    quoteB: "速度明显下降",
    reason: "同任务方向相反",
  };
  const check = (patch: object) =>
    verifyRelation("contradicts", { ...row, ...patch }, row.quoteA, row.quoteB);
  for (const patch of [
    { population: "different" },
    { metric: "unknown" },
    { task: undefined },
    { quoteB: "虚构一条引文" },
  ]) {
    assert.equal(check(patch).kind, "related");
  }
  assert.deepEqual(check({}).evidence, [row.quoteA, row.quoteB]);
});

test("库内外分区与引用编号错误时拒绝把生成结果当作证据", () => {
  for (const raw of [
    "缺少分区",
    "【库中依据】无编号【库外补充】无",
    "【库中依据】结论[2]【库外补充】无",
    "【库中依据】结论[1]【库外补充】补充[1]",
  ])
    assert.throws(() => splitAnswer(raw, 1));
  assert.deepEqual(splitAnswer("【库中依据】无【库外补充】这是背景", 0), {
    grounded: "",
    extra: "这是背景",
  });
  assert.deepEqual(splitAnswer("【库中依据】现象[1]【库外补充】无", 1), {
    grounded: "现象[1]",
    extra: "",
  });
});

test("旧备份没有改判历史时仍能恢复，损坏的关系缓存不覆盖原始记录", () => {
  mockStorage();
  const { history: _history, ...old } = first;
  const legacy = parseBackup(
    JSON.stringify({
      ...file(),
      conflicts: [old],
      edges: { ...edges, edges: [{ ...edges.edges[0], target: "missing" }] },
    }),
  );
  applyBackup(legacy);
  const after = buildBackup();
  assert.equal(after.edges, null);
  assert.equal(after.sources[1].absorbedBy, "s7");
  assert.equal(after.conflicts[0].note, old.note);
  const changed = revise(after.conflicts[0], "both", "两项都有保留价值", 5);
  assert.equal(changed.history?.[0].note, old.note);
});

test("旧版重算后仅存于素材的归档和收藏理由可合并，不覆盖本机并存判断", () => {
  mockStorage();
  persist({ sources });
  const legacy = file();
  legacy.sources[0].intent = "旧版收藏理由";
  legacy.conflicts = [];
  legacy.counts.conflicts = 0;
  applyBackup(legacy);
  const after = buildBackup();
  assert.deepEqual(after.sources[0].absorbed, ["s8"]);
  assert.equal(after.sources[0].intent, "旧版收藏理由");
  assert.equal(after.sources[1].absorbedBy, "s7");
  assert.deepEqual(after.conflicts, []);
  const both = revise(first, "both", "两个结论均有局限", 3);
  persist({ sources: projectJudgments(sources, [both]), conflicts: [both] });
  applyBackup(legacy);
  assert.deepEqual(buildBackup().sources[0].disputesWith, ["s8"]);
  assert.equal(buildBackup().sources[1].absorbedBy, undefined);
});
