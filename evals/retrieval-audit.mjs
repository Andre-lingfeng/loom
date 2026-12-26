// Run each implementation on the same frozen examples. Only the query and documents
// enter the ranking function. The returned IDs measure selection, not answer quality.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.argv[2] ?? ".", "lib/kb");
const mode = process.argv[3] ?? "answer";
assert(["answer", "study", "study-with-tags"].includes(mode));
const load = (name) => import(pathToFileURL(resolve(root, name)).href);
const digest = (data) => createHash("sha256").update(data).digest("hex");
const data = readFileSync(new URL("./retrieval-60.json", import.meta.url));
const { questions, corpus } = JSON.parse(data);
assert.equal(digest(data), "75a445b7212f2c304d4bfba936392f9532d3dc1d9ec91f58b5cd1c1501a1f5fc");
// Keep the original corpus fixed when evaluating a newer implementation.
// The optional third argument points at a checkout containing the frozen seed.
// Read the labeled lines as JSON literals. Do not execute archived source or
// silently grade corrected papers against labels for the historical summaries.
const snapshot = readFileSync(
  process.argv[4]
    ? resolve(process.argv[4], corpus.path)
    : new URL("./fixtures/retrieval-60-seed.ts.txt", import.meta.url),
);
assert.equal(digest(snapshot), corpus.sha256);
const lines = snapshot
  .toString("utf8")
  .split("\n")
  .map((line) => line.trim());
function literal(line, key) {
  assert(line.startsWith(key + ":") && line.endsWith(","), key);
  return JSON.parse(line.slice(key.length + 1, -1));
}
const recordIds = lines.filter((line) => line.startsWith("id:")).map((line) => literal(line, "id"));
assert.deepEqual(
  recordIds,
  corpus.sources.map((s) => s.id),
);
const docs = corpus.sources.map(({ title_line, text_line }, index) => {
  const fields = lines.slice(title_line - 1, text_line);
  return {
    id: recordIds[index],
    title: literal(fields[0], "title"),
    text: literal(fields.at(-1), "text"),
    tags: literal(
      fields.find((line) => line.startsWith("tags:")),
      "tags",
    ),
  };
});
const ids = docs.map((d) => d.id);
assert.equal(new Set(ids).size, 8);
for (const d of docs) {
  const meta = corpus.sources.find((s) => s.id === d.id);
  assert.equal(d.title, meta.title);
  assert.equal(d.text.split(/\n\s*\n/).length, meta.paragraph_count);
}
assert.equal(questions.length, 60);
assert.equal(
  new Set(questions.map((q) => q.question.normalize("NFKC").replace(/[\s\p{P}]/gu, ""))).size,
  60,
);
const groups = [..."FMCPAU"];
assert.deepEqual(
  questions.map((q) => q.id).sort(),
  groups
    .flatMap((c) => Array.from({ length: 10 }, (_, i) => c + String(i + 1).padStart(2, "0")))
    .sort(),
);
for (const q of questions) {
  const permitted = [...q.required_ids, ...q.optional_ids];
  assert.deepEqual([...permitted, ...q.forbidden_ids].sort(), [...ids].sort(), q.id);
  assert.deepEqual(Object.keys(q.evidence).sort(), permitted.sort(), q.id);
  for (const [id, refs] of Object.entries(q.evidence)) {
    const n = corpus.sources.find((s) => s.id === id).paragraph_count;
    assert(
      refs.length &&
        refs.every((r) => r === "title" || (/^p[1-9]\d*$/.test(r) && Number(r.slice(1)) <= n)),
      q.id,
    );
  }
  assert(
    q.hard_negative_ids.every((id) => q.forbidden_ids.includes(id)),
    q.id,
  );
  assert(q.expected_answer_points.length && q.rationale);
  if (q.paraphrase_of) {
    const original = questions.find((x) => x.id === q.paraphrase_of);
    assert.deepEqual([...q.required_ids].sort(), [...original.required_ids].sort(), q.id);
  }
}
const { answerQuery } = await load("answer.ts");
const { suggestEvidence } = mode === "answer" ? {} : await load("study.ts");
const visible =
  mode === "answer"
    ? (q, docs) => answerQuery(q, docs).citations.map((c) => c.sourceId)
    : suggestEvidence;
const input = docs.map(({ id, title, text, tags }) => ({
  id,
  title,
  text,
  tags: mode === "study-with-tags" ? tags : [],
  summary: "",
  kind: "text",
  createdAt: 0,
  openedAt: 0,
}));
function predict(q, permuted = false) {
  const source = structuredClone(input);
  const rename = new Map();
  if (permuted) {
    source.reverse().forEach((s, i) => {
      const old = s.id;
      s.id = "alt-" + (i + 101);
      rename.set(s.id, old);
    });
  }
  const result = visible(q, source).map((s) => rename.get(s) ?? s);
  assert(result.every((s) => ids.includes(s)));
  assert.equal(new Set(result).size, result.length);
  return result;
}
const rows = questions.map((q) => {
  const shown = predict(q.question);
  const top = shown.slice(0, 3);
  const missing = q.required_ids.filter((id) => !top.includes(id));
  const forbidden = top.filter((id) => q.forbidden_ids.includes(id));
  const need = q.required_ids.length;
  return {
    id: q.id,
    retained_ids: shown,
    missing,
    forbidden,
    need,
    recall: need ? 1 - missing.length / need : null,
    clean: need ? !missing.length && !forbidden.length : null,
    hard: q.hard_negative_ids.length ? top.some((id) => q.hard_negative_ids.includes(id)) : null,
    negative: q.answer_mode === "abstain",
    changed: shown.join() !== predict(q.question, true).join(),
    allForbidden: shown.some((id) => q.forbidden_ids.includes(id)),
  };
});
function report(list) {
  const pos = list.filter((r) => r.need);
  const multi = pos.filter((r) => r.need > 1);
  const neg = list.filter((r) => r.negative);
  const hard = list.filter((r) => r.hard != null);
  return {
    recall: pos.length
      ? +(pos.reduce((sum, r) => sum + r.recall, 0) / pos.length).toFixed(5)
      : null,
    required: pos.length,
    complete: pos.filter((r) => !r.missing.length).length,
    clean: pos.filter((r) => r.clean).length,
    multiComplete: [multi.filter((r) => !r.missing.length).length, multi.length],
    forbidden: [list.filter((r) => r.forbidden.length).length, list.length],
    hard: [hard.filter((r) => r.hard).length, hard.length],
    negativeEmpty: [neg.filter((r) => !r.retained_ids.length).length, neg.length],
    allForbidden: list.filter((r) => r.allForbidden).length,
    orderOrIdChanges: list.filter((r) => r.changed).map((r) => r.id),
  };
}
const paired = questions.filter((q) => q.paraphrase_of);
const clean = (id) => rows.find((r) => r.id === id)?.clean;
// Secondary diagnostic on extractive QA only. A hit must be an exact, unambiguous
// substring in a labeled paragraph, not merely a match on the article's title.
// One matching paragraph does not establish every requested fact.
function passageAudit() {
  const pairs = [];
  for (const q of questions) {
    const citations = answerQuery(q.question, structuredClone(input)).citations.slice(0, 3);
    for (const id of q.required_ids) {
      const expected = q.evidence[id].filter((p) => p !== "title");
      if (!expected.length) continue;
      const snippet = citations.find((c) => c.sourceId === id)?.snippet;
      const text = input.find((s) => s.id === id).text;
      const paragraphs = text.split(/\n\s*\n/);
      const matches = snippet
        ? paragraphs.flatMap((s, i) => (s.includes(snippet) ? ["p" + (i + 1)] : []))
        : [];
      const hit = matches.length === 1 && expected.includes(matches[0]);
      pairs.push({ question: q.id, id, expected, matches, hit, present: !!snippet });
    }
  }
  return {
    requiredPairs: pairs.length,
    retrieved: pairs.filter((p) => p.present).length,
    matched: pairs.filter((p) => p.hit).length,
    failures: pairs.filter((p) => !p.hit),
  };
}
const result = {
  node: process.version,
  icu: process.versions.icu,
  mode,
  dataset: digest(data),
  frozenCorpus: digest(snapshot),
  summary: report(rows),
  passages: mode === "answer" ? passageAudit() : undefined,
  pairedClean: [paired.filter((q) => clean(q.id) && clean(q.paraphrase_of)).length, paired.length],
  byGroup: Object.fromEntries(
    groups.map((c) => [c, report(rows.filter((r) => r.id.startsWith(c)))]),
  ),
  rows,
};
console.log(JSON.stringify(result, null, 2));
