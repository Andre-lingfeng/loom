import test from "node:test";
import assert from "node:assert/strict";
import { score, summarize } from "./relations.mjs";
import { suites } from "./relations-data.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const edge = (source, target, kind = "related", strength = 0.8) => ({
  source,
  target,
  kind,
  strength,
});
const run = (...relations) => ({ relations });
const e67 = edge("e7", "e6", "supports");
test("historical labels: a supports hit cannot also be an E false link", () => {
  const s = score(run(e67), suites.bridge);
  assert.equal(s.typedMicro.tp, 1);
  assert.equal(s.perKind.supports.recall, 0.5);
  assert.deepEqual([s.eForbiddenStrong.count, s.eForbiddenAny.count], [0, 0]);
});
test("claim-level labels: complementary claims do not entail each other", () => {
  const s = score(run(e67, edge("a1", "a2", "contradicts")));
  assert.equal(s.perKind.supports.fp, 1);
  assert.equal(s.perKind.contradicts.fp, 1);
  assert.equal(s.perKind.contradicts.recall, null);
  assert.equal(s.perKind.related.fn, 2);
  assert.equal(s.eForbiddenAny.count, 0);
  const t = score(run(edge("a2", "a1"), edge("e6", "e7")));
  assert.equal(t.perKind.related.recall, 1);
  assert.equal(t.typedMicro.precision, 1);
});
test("all five old pairs connected but all types wrong", () => {
  const s = score(
    run(...suites.bridge.labels.slice(0, 5).map(([a, b]) => edge(a, b))),
    suites.bridge,
  );
  assert.equal(s.typedMicro.tp, 0);
  assert.equal(s.typedMicro.fn, 5);
  assert.equal(s.typedMicro.fp, 5);
  assert.equal(s.typedMicro.precision, 0);
});
test("unjudged predictions require review, even contradictions", () => {
  const s = score(run(edge("b1", "b2", "contradicts"), edge("e4", "e7")));
  assert.equal(s.review.length, 2);
  assert.equal(s.typedMicro.fp, 0);
  assert.equal(s.typedMicro.precision, null);
  assert.equal(s.eForbiddenAny.count, 0);
  assert.equal(s.possiblePairs, 190);
  assert.equal(s.labelledPairs, 8);
});
test("E denominators, 0.45 admission and 0.70 strong boundaries", () => {
  const s = score(
    run(
      edge("e1", "e3", "related", 0.45),
      edge("e3", "e4", "supports", 0.699),
      edge("e7", "e3", "related", 0.7),
    ),
  );
  assert.equal(s.eForbiddenAny.rate, 3 / 6);
  assert.equal(s.eForbiddenStrong.rate, 1 / 6);
  assert.equal(s.typedMicro.fp, 3);
});
test("reverse duplicates do not inflate recall; conflicting duplicates invalidate the round", () => {
  const s = score(run(e67, edge("e6", "e7", "supports")), suites.bridge);
  assert.equal(s.repeats, 1);
  assert.equal(s.typedMicro.tp, 1);
  assert.throws(() => score(run(e67, edge("e6", "e7"))), /Conflicting/);
});
test("malformed outputs and overlapping labels fail explicitly", () => {
  for (const r of [
    null,
    {},
    run(edge("e1", "e1")),
    run(edge("e1", "z")),
    run(edge("a1", "a2", "bad")),
    run(edge("a1", "a2", "related", 0.449)),
    run({ ...e67, strength: undefined }),
    run({ ...e67, strength: 1.1 }),
  ])
    assert.throws(() => score(r));
  assert.throws(
    () => score(run(), { ...suites.audit, labels: [...suites.audit.labels, ["e7", "e6", "none"]] }),
    /overlapping/,
  );
});
test("controls include a genuine contradiction; no E denominator in controls", () => {
  const s = score(
    run(
      edge("x1", "x2", "contradicts"),
      edge("x3", "x4", "duplicates"),
      edge("x5", "x6", "supports"),
    ),
    suites.controls,
  );
  assert.equal(s.typedMicro.f1, 1);
  assert.equal(s.perKind.contradicts.tp, 1);
  assert.equal(s.eForbiddenAny.rate, null);
});
test("failed attempts do not become empty graphs; missing token counts are not zero", () => {
  const s = summarize([run(), { failure: "HTTP 502" }, {}, { ...run(e67), tokens: 20 }]);
  assert.equal(s.failed, 2);
  assert.equal(s.valid, 2);
  assert.deepEqual(s.meanTokens, { value: 20, defined: 1 });
  assert.deepEqual(s.frequency["e6|e7"], { none: 1, supports: 1 });
  assert.equal(s.meanTypedPrecision.defined, 1);
});
test("CLI defaults to no model call", () => {
  const p = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("relations.mjs", import.meta.url))],
    { encoding: "utf8" },
  );
  assert.equal(p.status, 1);
  assert.match(p.stderr, /--replay/);
});
