import assert from "node:assert/strict";
import { test } from "node:test";
import { relationBatch } from "./relation-batch.ts";

const sources = [
  { id: "private|b", title: "表 B", text: "批次 B 在三月发现不合格品 18 件。" },
  { id: "private|c", title: "表 C", text: "独立的另一份记录。" },
  { id: "private|a", title: "表 A", text: "批次 A 在三月发现不合格品 12 件。" },
];
const forward = {
  a: "doc-1",
  b: "doc-2",
  kind: "related",
  strength: 0.78,
  reason: "不同批次的结果",
  quoteA: "发现不合格品 12 件",
  quoteB: "发现不合格品 18 件",
};
const reverse = {
  ...forward,
  a: forward.b,
  b: forward.a,
  quoteA: forward.quoteB,
  quoteB: forward.quoteA,
};
const same = { population: "same", task: "same", metric: "same", period: "same" };

test("关系输入与本地顺序、当前位置编号无关，返回编号和双引文仍指向正确素材", () => {
  const batch = relationBatch(sources);
  assert.doesNotMatch(JSON.stringify(batch.documents), /private/);
  const expected = batch.resolve([forward]);
  assert.equal(expected[0].source, "private|a");
  assert.equal(expected[0].target, "private|b");
  assert.deepEqual(expected[0].evidence, [forward.quoteA, forward.quoteB]);
  for (const row of [forward, reverse]) {
    for (const raw of [sources, [sources[1], sources[0], sources[2]], [...sources].reverse()]) {
      assert.deepEqual(relationBatch(raw).resolve([row]), expected);
      const docs = raw.map((s, i) => ({ ...s, id: "doc-" + (i + 1) }));
      const reordered = relationBatch(docs);
      assert.deepEqual(reordered.documents, batch.documents);
      const [pair] = reordered.resolve([row]);
      assert.ok(docs.find((d) => d.id === pair.source)!.text.includes(pair.evidence![0]));
      assert.ok(docs.find((d) => d.id === pair.target)!.text.includes(pair.evidence![1]));
    }
  }
  assert.equal(sources[0].title, "表 B");
});

test("相同标题按片段排序，长文的未选内容与用户字段不发往模型", () => {
  const docs = sources.map((s, i) => ({
    ...s,
    title: "同名",
    text: "节选 " + i + " 界".repeat(270) + "私有尾注",
    history: ["过往判断"],
  }));
  const batch = relationBatch(docs);
  assert.deepEqual(batch.documents, relationBatch([...docs].reverse()).documents);
  assert.doesNotMatch(JSON.stringify(batch.documents), /私有尾注|过往判断|private/);
  assert.equal(batch.documents[0].text.length, 520);
});

test("保留支持方向，反向重复不多计，不一致的类型须人工核对", () => {
  const batch = relationBatch(sources);
  const support = { ...reverse, kind: "supports" };
  const [edge] = batch.resolve([support]);
  assert.deepEqual([edge.source, edge.target], ["private|b", "private|a"]);
  assert.deepEqual(edge.evidence, [reverse.quoteA, reverse.quoteB]);
  const rows = [support, { ...forward, ...same, kind: "contradicts" }];
  const merged = batch.resolve(rows);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].kind, "related");
  assert.match(merged[0].reason, /不一致/);
  assert.deepEqual(merged, batch.resolve([...rows].reverse()));
  assert.deepEqual(batch.resolve([forward, reverse]), batch.resolve([reverse]));
  assert.equal(batch.resolve([support, { ...forward, kind: "supports" }])[0].kind, "related");
});

test("关系数量上限独立于返回顺序，保留引文有效的冲突和强边", () => {
  const docs = Array.from({ length: 6 }, (_, i) => ({
    id: "s" + i,
    title: "表" + i,
    text: "封存终表记载 " + i + " 件",
  }));
  const group = relationBatch(docs);
  const rows = docs.slice(1).map((b, i) => ({
    ...forward,
    b: "doc-" + (i + 2),
    strength: 0.5 + i / 10,
    quoteA: docs[0].text,
    quoteB: b.text,
  }));
  const values = [...rows.slice(1), { ...rows[0], kind: "contradicts", ...same }];
  const result = group.resolve(values);
  assert.deepEqual(result, group.resolve([...values].reverse()));
  assert.deepEqual(
    result.map((x) => x.target),
    ["s1", "s5", "s4"],
  );
  assert.equal(result[0].kind, "contradicts");
});

test("不能通过猜测原始 id、无效类型或自连建立关系", () => {
  const invalid = [
    null,
    false,
    { ...forward, a: sources[0].id },
    { ...forward, kind: "maybe" },
    { ...forward, b: "doc-1" },
    { ...forward, strength: 0.449 },
  ];
  assert.deepEqual(relationBatch(sources).resolve(invalid), []);
  const [guarded] = relationBatch(sources).resolve([
    { ...forward, ...same, kind: "contradicts", period: "unknown" },
  ]);
  assert.equal(guarded.kind, "related");
});
