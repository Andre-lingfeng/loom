import assert from "node:assert/strict";

const categories = ["single", "multi", "abstain"];
const size = (value) => Object.keys(value).length;
const nonempty = (value) => typeof value === "string" && value.trim().length > 0;
const distinct = (values) => [...new Set(values)].sort();
const count = (items, test) => items.filter(test).length;

// Check the gold annotations independently of any search implementation.
export function validate({ version, docs, items }) {
  assert.equal(version, 1);
  assert.equal(docs.length, 12);
  assert.equal(items.length, 24);
  const ids = docs.map((d) => d.id).sort();
  assert.equal(distinct(ids).length, docs.length);
  assert.equal(distinct(items.map((q) => q.id)).length, items.length);
  assert.equal(distinct(items.map((q) => q.question)).length, items.length);
  for (const doc of docs) {
    assert([doc.id, doc.title, doc.text].every(nonempty));
  }
  for (const item of items) {
    const { id, kind, question, focus, why, must, may, forbid, answer } = item;
    assert([id, question, focus, why].every(nonempty));
    const required = size(must);
    assert(required <= 3, id);
    assert.equal(kind, ["abstain", "single", "multi", "multi"][required], id);
    if (kind === "abstain") {
      assert.equal(answer, null, id);
      assert.equal(size(may), 0, id);
    } else {
      assert(nonempty(answer), id);
    }
    const partition = [...Object.keys(must), ...Object.keys(may), ...forbid];
    assert.deepEqual(partition.sort(), ids, id);
    assert(Object.values(may).every(nonempty), id);
    for (const [key, span] of Object.entries(must)) {
      const doc = docs.find((d) => d.id === key);
      assert(nonempty(span) && doc.text.includes(span), id);
    }
  }
  for (const prefix of ["A", "B", "C", "D"]) {
    for (const category of categories) {
      const rows = items.filter((q) => q.id.startsWith(prefix) && q.kind === category);
      assert.equal(rows.length, 2);
    }
  }
}

// Truncate *before* deduplication. A fourth citation never repairs a missing source.
export function score(item, answer) {
  if (!Array.isArray(answer?.citations)) return failure("invalid_citations");
  const top3 = Array.from(answer.citations.slice(0, 3), (c) => c?.sourceId);
  const known = new Set([...Object.keys(item.must), ...Object.keys(item.may), ...item.forbid]);
  if (!top3.every((id) => known.has(id))) return failure("unknown_source");
  const sources = distinct(top3);
  const missing = Object.keys(item.must).filter((id) => !sources.includes(id));
  const forbidden = sources.filter((id) => item.forbid.includes(id));
  return {
    pass: missing.length === 0 && forbidden.length === 0,
    top3,
    missing,
    forbidden,
  };
}

export function failure(error) {
  return { pass: false, error };
}

export function summarize(rows, order) {
  const results = rows.map((row) => row[order]);
  const answerable = rows.filter((row) => row.kind !== "abstain");
  const byKind = Object.fromEntries(
    categories.map((kind) => {
      const group = rows.filter((row) => row.kind === kind);
      return [kind, { pass: count(group, (row) => row[order].pass), total: group.length }];
    }),
  );
  return {
    pass: count(results, (r) => r.pass),
    total: rows.length,
    byKind,
    errors: count(results, (r) => !!r.error),
    answerable: {
      total: answerable.length,
      allRequired: count(answerable, (row) => row[order].missing?.length === 0),
      anyForbidden: count(answerable, (row) => row[order].forbidden?.length > 0),
      empty: count(answerable, (row) => row[order].top3?.length === 0),
    },
    falseCitationOnAbstain: count(
      rows,
      (row) => row.kind === "abstain" && row[order].top3?.length > 0,
    ),
  };
}

export function stability(rows) {
  const valid = rows.filter((r) => !r.forward.error && !r.reverse.error);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return {
    total: rows.length,
    bothPass: count(rows, (r) => r.forward.pass && r.reverse.pass),
    sameSourceSet: count(valid, (r) => same(distinct(r.forward.top3), distinct(r.reverse.top3))),
    sameRanking: count(valid, (r) => same(r.forward.top3, r.reverse.top3)),
  };
}

export function paired(before, after) {
  assert.deepEqual(
    before.map((r) => r.id),
    after.map((r) => r.id),
  );
  const parts = { improved: [], regressed: [], bothPass: [], bothFail: [] };
  before.forEach(({ id, forward }, i) => {
    const result = after[i].forward;
    if (forward.pass) parts[result.pass ? "bothPass" : "regressed"].push(id);
    else parts[result.pass ? "improved" : "bothFail"].push(id);
  });
  const delta = parts.improved.length - parts.regressed.length;
  return { delta, total: before.length, ...parts };
}
