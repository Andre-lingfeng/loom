import test from "node:test";
import assert from "node:assert/strict";
import { researchPools, reviseResearch } from "./research.ts";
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
