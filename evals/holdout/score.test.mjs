import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { failure, paired, score, stability, summarize, validate } from "./score.mjs";

const suite = JSON.parse(readFileSync(new URL("campus-24.json", import.meta.url)));
const query = (id) => suite.items.find((q) => q.id === id);
const cite = (...ids) => ({ citations: ids.map((sourceId) => ({ sourceId })) });
const grade = (id, ...ids) => score(query(id), cite(...ids));

test("labels partition the corpus and mandatory quotes occur verbatim", () => {
  validate(suite);
  const bad = structuredClone(suite);
  bad.items[0].forbid.push("a2");
  assert.throws(() => validate(bad));
  const mismatch = structuredClone(suite);
  mismatch.items[0].must.a2 = "a wrong quote";
  assert.throws(() => validate(mismatch));
});

test("all required, no forbidden, optional is neutral", () => {
  assert(grade("B1", "b1").pass);
  assert(grade("B1", "b1", "b2").pass);
  assert(!grade("B1", "b2").pass);
  assert(!grade("B1", "b1", "b3").pass);
  assert(!grade("A3", "a1").pass);
  assert(grade("A3", "a2", "a1").pass);
  assert(grade("C4", "c2", "c1", "c3").pass);
  assert.deepEqual(grade("C4", "c1", "c2", "c2", "c3").missing, ["c3"]);
  assert(grade("A3", "a1", "a1", "a2", "a3").pass);
});

test("abstention requires an explicit empty citation list", () => {
  assert(grade("D5").pass);
  assert(!grade("D5", "d3").pass);
  assert(!grade("A1").pass);
  for (const malformed of [undefined, {}, { citations: new Array(1) }, cite("z9")]) {
    assert(!score(query("D5"), malformed).pass);
    assert(score(query("D5"), malformed).error);
  }
});

test("errors stay in denominators, source-set and rank stability differ", () => {
  const rows = [
    { id: "B1", kind: "single", forward: grade("B1", "b1", "b3"), reverse: grade("B1", "b1") },
    { id: "A3", kind: "multi", forward: grade("A3", "a1", "a2"), reverse: grade("A3", "a2", "a1") },
    { id: "D5", kind: "abstain", forward: failure("query_exception"), reverse: grade("D5") },
    { id: "B6", kind: "abstain", forward: grade("B6", "b1"), reverse: grade("B6", "b1") },
  ];
  const primary = summarize(rows, "forward");
  assert.equal(primary.total, 4);
  assert.equal(primary.pass, 1);
  assert.equal(primary.errors, 1);
  assert.deepEqual(primary.byKind.abstain, { pass: 0, total: 2 });
  assert.equal(primary.answerable.allRequired, 2);
  assert.equal(primary.answerable.anyForbidden, 1);
  assert.equal(primary.falseCitationOnAbstain, 1);
  assert.deepEqual(stability(rows), { total: 4, bothPass: 1, sameSourceSet: 2, sameRanking: 1 });
  const changed = rows.map((r) => ({ ...r, forward: r.reverse }));
  assert.deepEqual(paired(rows, changed), {
    delta: 2,
    total: 4,
    improved: ["B1", "D5"],
    regressed: [],
    bothPass: ["A3"],
    bothFail: ["B6"],
  });
  assert.deepEqual(paired(changed, rows).regressed, ["B1", "D5"]);
  assert.throws(() => paired(rows, [...changed].reverse()));
});

test("every valid sequence of zero to three source IDs agrees with a set-based oracle", () => {
  const sequences = [[]];
  const ids = suite.docs.map((d) => d.id);
  for (let n = 1; n <= 3; n++) {
    for (const prefix of sequences.filter((row) => row.length === n - 1)) {
      for (const id of ids) sequences.push([...prefix, id]);
    }
  }
  assert.equal(sequences.length, 1 + 12 + 144 + 1728);
  for (const item of suite.items) {
    const required = new Set(Object.keys(item.must));
    const allowed = new Set([...required, ...Object.keys(item.may)]);
    for (const sequence of sequences) {
      const cited = new Set(sequence);
      const expected = required.isSubsetOf(cited) && cited.isSubsetOf(allowed);
      assert.equal(score(item, cite(...sequence)).pass, expected, item.id);
    }
  }
});
