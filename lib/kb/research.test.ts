import test from "node:test";
import assert from "node:assert/strict";
import { initialSearchPool, researchPools, reviseResearch } from "./research.ts";
import { exampleBook, writeJudgment } from "./study.ts";
import { anchorAt } from "./anchors.ts";
import { seedSources } from "./seed.ts";

test("检索范围以存储内容识别示例，忽略已归档材料和幽灵编号", () => {
  const [sample, template] = seedSources();
  const real = { ...template, text: "本人的手写记录。" };
  const archived = { ...real, id: "old", absorbedBy: real.id };
  const hidden = { ...real, id: "gone", supersededBy: "new" };
  const pools = researchPools([sample, real, archived, hidden], [real.id, "gone", "missing"]);
  assert.deepEqual(pools.all, [sample, real]);
  assert.deepEqual(pools.mine, [real]);
  assert.deepEqual(pools.picked, [real]);
});

test("有个人资料时新研究默认排除示例，已有示例对照和空资料库仍能检索示例", () => {
  const [sample, other] = seedSources();
  const mine = { ...other, id: "local" };
  const mixed = researchPools([sample, mine], [sample.id, mine.id]);
  assert.equal(initialSearchPool("new", mixed), "mine");
  assert.equal(initialSearchPool("edit", mixed), "all");
  assert.equal(initialSearchPool("edit", researchPools([sample, mine], [mine.id])), "mine");
  assert.equal(
    initialSearchPool("new", researchPools([sample, { ...mine, absorbedBy: sample.id }], [])),
    "all",
  );
  assert.equal(initialSearchPool("new", researchPools([], [])), "all");
});

test("重新检索保留能定位的草稿引用，不改动历史；改题清空旧依据并保留手写文字", () => {
  const sources = seedSources();
  const [a, b] = sources.slice(-2).map((s) => anchorAt(s, 0, 6));
  const study = writeJudgment(
    { ...exampleBook().studies[0], ids: [a.sourceId, b.sourceId], refs: [a, b] },
    "初稿",
    1,
    sources,
  );
  assert.equal(study.history.length, 1);
  const draft = { ...study, closedAt: 1, refs: [a, b], draft: "新的补充" };
  assert.equal(reviseResearch(draft, study.question, undefined, 2), draft);
  const sameQuestion = reviseResearch(draft, study.question, [b.sourceId], 2);
  assert.deepEqual(sameQuestion.refs, [b]);
  assert.equal(sameQuestion.closedAt, undefined);
  const revised = reviseResearch(draft, "另一个问题", [], 3);
  assert.equal(revised.draft, draft.draft);
  assert.deepEqual(revised.refs, []);
  assert.deepEqual(revised.history[0].refs, [a, b]);
  assert.equal(revised.history, study.history);
  assert.deepEqual(draft.refs, [a, b]);
});

test("改换对照材料而保留选段和判断时，保存为独立版本，禁止重复保存未改版本", () => {
  const sources = seedSources();
  const [a, b] = sources;
  const study = writeJudgment(
    { ...exampleBook().studies[0], ids: [a.id], refs: [anchorAt(a, 0, 8)] },
    "原判断",
    1,
    sources,
  );
  const revised = reviseResearch(study, study.question, [a.id, b.id], 2);
  const saved = writeJudgment(revised, "原判断", 3, sources);
  assert.equal(saved.history.length, 2);
  assert.deepEqual(
    saved.history.map((h) => h.ids),
    [[a.id, b.id], [a.id]],
  );
  assert.deepEqual(saved.history[0].refs, study.history[0].refs);
  assert.equal(writeJudgment(saved, " 原判断 ", 4, sources), saved);
});
