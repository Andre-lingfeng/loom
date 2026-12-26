// Node ≥ 22.18. Run the same harness against arbitrary extracted source trees.
// for rev in e63dc50 1a84c855ba96148c458db919a7af4e3618bdafbc; do
//   tree=$(mktemp -d); git archive "$rev" lib/kb | tar -x -C "$tree"
//   node evals/retrieval-16.mjs "$tree"
// done
// node evals/retrieval-16.mjs . --check
// node evals/retrieval-16.mjs . --study --check
// This set was used to debug the retriever. Exact source selection does not
// grade answer text, entailment or generalization to unseen documents.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const data = readFileSync(new URL("./retrieval-16.json", import.meta.url));
const dataset = createHash("sha256").update(data).digest("hex");
assert.equal(dataset, "883e6c278a2584a52b6807ee7b089fcfe3dd5021d15e6a1f261363b1afcf1b9d");
const { docs, rows } = JSON.parse(data);
const study = process.argv.includes("--study");
const check = process.argv.includes("--check");
const root = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".";
const load = (path) => import(pathToFileURL(resolve(root, "lib/kb", path)));
const { answerQuery } = await load("answer.ts");
const { suggestEvidence } = study ? await load("study.ts") : {};
const input = docs.map(([id, title, text]) => ({
  id,
  title,
  text,
  summary: "",
  tags: [],
  kind: "text",
  createdAt: 0,
  openedAt: 0,
}));
const ids = new Set(input.map((s) => s.id));
assert.equal(ids.size, 8);
assert.equal(new Set(rows.map(([id]) => id)).size, 16);
assert.equal(rows.length, 16);
function predict(q, order) {
  const sources = structuredClone(input);
  const map = new Map();
  if (order !== "regular") sources.reverse();
  if (order === "renamed")
    sources.forEach((source, i) => {
      const key = "alternate-" + (101 + i);
      map.set(key, source.id);
      source.id = key;
    });
  const result = study
    ? suggestEvidence(q, sources)
    : answerQuery(q, sources).citations.map((c) => c.sourceId);
  assert.equal(new Set(result).size, result.length);
  const top = result
    .slice(0, 3)
    .map((id) => map.get(id) ?? id)
    .sort();
  assert(top.every((id) => ids.has(id)));
  return top;
}
const cases = rows.map(([id, q, expected]) => {
  assert(expected.every((key) => ids.has(key)));
  const regular = predict(q, "regular");
  const reverse = predict(q, "reverse");
  const renamed = predict(q, "renamed");
  const same = (keys) => keys.join() === regular.join();
  return {
    id,
    expected,
    regular,
    reverse,
    renamed,
    exact: same([...expected].sort()),
    stable: same(reverse) && same(renamed),
  };
});
function summary(group) {
  return {
    exact: group.filter((c) => c.exact).length,
    total: group.length,
    changed: group.filter((c) => !c.stable).map((c) => c.id),
    errors: group.filter((c) => !c.exact).map((c) => c.id),
  };
}
const bySize = Object.fromEntries(
  [
    ["single", 1],
    ["multiple", 2],
    ["unsupported", 0],
  ].map(([label, n]) => [
    label,
    summary(cases.filter((c) => Math.min(2, c.expected.length) === n)),
  ]),
);
console.log(
  JSON.stringify(
    {
      node: process.version,
      icu: process.versions.icu,
      mode: study ? "study" : "answer",
      dataset,
      summary: summary(cases),
      bySize,
      cases,
    },
    null,
    2,
  ),
);
if (check && cases.some((c) => !c.exact || !c.stable)) process.exitCode = 1;
