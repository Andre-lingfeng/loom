import test from "node:test";
import assert from "node:assert/strict";
import { verifyRelation } from "./evidence.ts";
import { parseCloud, cloudInput } from "./study-cloud.ts";
import { seedSources } from "./seed.ts";
const a = "全部 100 件中恰有 12 件不合格",
  b = "全部 100 件中恰有 18 件不合格";
const failed = {
  population: "same",
  metric: "same",
  task: "same",
  period: "same",
  quoteA: a,
  quoteB: b,
  reason: "同批号同终表，合格件数分别为12与18，冲突",
};
test("DeepSeek 实测第 2 轮漏否定词：保留两段证据，不复述错误理由", () => {
  const result = verifyRelation("contradicts", failed, a, b);
  assert.equal(result.kind, "contradicts");
  assert.deepEqual(result.evidence, [a, b]);
  assert.doesNotMatch(result.reason, /合格件数/);
  const input = cloudInput(
    "relations",
    seedSources()
      .slice(0, 2)
      .map((s, i) => ({ ...s, text: i ? b : a })),
    "",
  );
  const parsed = parseCloud("relations", input, {
    relations: [
      {
        source: "doc-1",
        target: "doc-2",
        kind: "contradicts",
        reason: failed.reason,
        evidence: [a, b],
      },
    ],
  });
  assert.ok(parsed.task === "relations");
  assert.doesNotMatch(parsed.pairs[0].reason, /合格件数/);
});
import { exampleBook, readBook, asMarkdown } from "./study.ts";
import { anchorAt } from "./anchors.ts";
import { combineRefs, replacing, validateReview, fromQuote } from "./review.ts";
import { checkBook } from "./backup.ts";
import { locateQuote } from "./evidence.ts";
test("条件不同、截掉否定词、截断百分比或重复引文都不能触发冲突", () => {
  for (const text of [
    "不符合质量要求",
    "未符合质量要求",
    "不能符合质量要求",
    "发现符合质量要求，仍符合质量要求",
  ]) {
    assert.equal(locateQuote(text, "符合质量要求"), undefined);
  }
  assert.equal(locateQuote("共计112件不合格", "12件不合格"), undefined);
  assert.equal(locateQuote("比例下降12%", "比例下降12"), undefined);
  assert.equal(
    verifyRelation("contradicts", { ...failed, task: "different" }, a, b).kind,
    "related",
  );
  assert.equal(
    verifyRelation("contradicts", { ...failed, quoteA: "合格率为90%" }, "不合格率为90%", b).kind,
    "related",
  );
  const result = verifyRelation("related", failed, a, b);
  assert.deepEqual(result.evidence, [a, b]);
  assert.equal(
    verifyRelation("related", { ...failed, quoteB: "不存在的引用" }, a, b).evidence,
    undefined,
  );
});
test("核对记录只存两处锚点，脱离当前对照后仍可导出，备份阻止损坏引用", () => {
  const sources = seedSources(),
    book = { ...exampleBook(), shared: true as const };
  const refs = sources.slice(0, 2).map((s) => anchorAt(s, 0, 12));
  const review = {
    at: 17,
    ids: refs.map((r) => r.sourceId),
    refs,
    question: "当时的问题",
    decision: "different" as const,
    note: "对象不一致",
  };
  validateReview(review, sources);
  const study = book.studies[0];
  study.reviews = [review];
  const raw = JSON.stringify(book);
  assert.ok(!raw.includes(sources[0].text));
  checkBook(readBook(raw), sources);
  assert.match(asMarkdown(study, sources), /条件不同[\s\S]*对象不一致/);
  assert.throws(() => validateReview({ ...review, refs: [refs[0], refs[0]] }, sources));
  assert.throws(() => readBook(raw.replace('"different"', '"other"')));
  assert.throws(() => checkBook(book, sources.slice(1)));
  assert.throws(() =>
    checkBook(
      book,
      sources.map((s, i) => (i ? s : { ...s, text: "换版本了" })),
    ),
  );
});
test("引用覆盖需确认，保留第三份引用，不将同一文字强行定位到重复段落", () => {
  const [x, y, z] = seedSources();
  const old = anchorAt(x, 0, 6),
    add = [anchorAt(x, 1, 5), anchorAt(y, 0, 7)],
    other = anchorAt(z, 0, 6);
  assert.ok(replacing([old], add));
  assert.ok(!replacing(add, add));
  assert.deepEqual(combineRefs([old, other], add), [other, ...add]);
  assert.equal(fromQuote({ ...x, text: "多段重复。多段重复。" }, "多段重复。"), undefined);
});
