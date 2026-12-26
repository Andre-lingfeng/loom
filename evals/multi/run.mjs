// Offline, label-blind inference. The historical public scorer receives
// labels only after answerQuery returns. audit.py recomputes from offsets.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { score } from "../holdout/score.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] || resolve(here, "../.."));
const load = (name) => JSON.parse(readFileSync(resolve(here, name), "utf8"));
const { answerQuery } = await import(pathToFileURL(resolve(root, "lib/kb/answer.ts")).href);
const { suggestEvidence } = await import(pathToFileURL(resolve(root, "lib/kb/study.ts")).href);

function implementation() {
  const hash = createHash("sha256");
  const files = readdirSync(resolve(root, "lib"), { recursive: true })
    .filter((p) => p.endsWith(".ts") && !p.endsWith(".test.ts"))
    .map((p) => p.split(sep).join("/"))
    .sort();
  for (const path of files)
    hash
      .update(path + "\0")
      .update(readFileSync(resolve(root, "lib", path)))
      .update("\0");
  return hash.digest("hex");
}

const sets = {
  release: load("../release-test/corpus.json"),
  campus: load("../holdout/campus-24.json"),
  unseen: load("../unseen/unseen.json"),
};
for (const [dir, prefix, n] of [
  ["development", "dev", 3],
  ["sealed", "test", 4],
  ["field", "field", 6],
  ["trial", "trial", 5],
]) {
  for (let i = 1; i <= n; i++) {
    const name = prefix + i;
    sets[name] = load("data/" + dir + "/" + name + ".json");
  }
}
for (const name of ["restatements", "variants"]) {
  const formulations = load("data/" + name + ".json");
  const { docs, items } = sets.release;
  sets[name] = {
    docs,
    items: items
      .filter((q) => q.kind === "multi")
      .flatMap((q) =>
        formulations[q.id].map((question, i) => ({ ...q, question, id: q.id + "-" + (i + 1) })),
      ),
  };
}
const mixed = ["release", "unseen", "campus", "dev1", "dev2", "dev3"].flatMap((name, i) =>
  sets[name].docs.map((d) => ({ ...d, id: i ? "guest" + i + "." + d.id : d.id })),
);
assert.equal(mixed.length, 84);

function source(d) {
  return Object.freeze({
    id: d.id,
    title: d.title,
    text: d.text,
    kind: "text",
    tags: [],
    summary: "",
    createdAt: 0,
    openedAt: 0,
  });
}

function predict(question, docs, back = new Map(), checkStudy = false) {
  const result = answerQuery(question, docs);
  const hits = result.citations.slice(0, 3);
  if (checkStudy)
    assert.deepEqual(
      suggestEvidence(question, docs).slice(0, 3),
      hits.map((t) => t.sourceId),
    );
  const spans = hits.map(({ sourceId, snippet }) => {
    const doc = docs.find((d) => d.id === sourceId);
    assert(doc && snippet && snippet.isWellFormed() && snippet.length <= 120);
    const start = doc.text.indexOf(snippet);
    assert(start >= 0, "Quote not found in its source");
    return [back.get(sourceId) ?? sourceId, start, start + snippet.length];
  });
  assert.equal(new Set(spans.map((row) => row[0])).size, spans.length);
  return { result, spans };
}

function evaluate(name, { docs: raw, items }) {
  const docs = raw.map(source);
  const reverse = docs.toReversed();
  const back = new Map();
  const renamed = docs.map((d, i) => {
    const id = "anon-" + (1777 - i * 13);
    back.set(id, d.id);
    return source({ ...d, id });
  });
  const local =
    name === "release"
      ? {
          commonTitle: docs.map((d) => source({ ...d, title: "我的笔记" })),
          mixed: mixed.map(source),
        }
      : {};
  const rows = {};
  for (const q of items) {
    const { result, spans } = predict(q.question, docs, undefined, true);
    const { pass } = score(q, result);
    const row = {
      pass,
      spans,
      reverse: predict(q.question, reverse).spans,
      renamed: predict(q.question, renamed, back).spans,
    };
    if (q.kind === "multi") {
      row.removed = {};
      for (const id of Object.keys(q.must))
        row.removed[id] = predict(
          q.question,
          docs.filter((d) => d.id !== id),
        ).spans;
    }
    if (name === "release") {
      row.stress = {};
      for (const [test, pool] of Object.entries(local))
        row.stress[test] = predict(q.question, pool).spans;
      const punct = q.question.slice(0, -1).replace(/[，？。]/gu, "，") + "？";
      const spaces = q.question.replace(/[，？。]/gu, " ");
      const ascii = q.question.replaceAll("，", ",").replaceAll("？", "?").replaceAll("。", ".");
      for (const [test, text] of Object.entries({ punct, spaces, ascii }))
        row.stress[test] = predict(text, docs).spans;
    }
    if (result.text.includes("以下仅为部分线索")) row.caution = true;
    rows[q.id] = row;
  }
  return rows;
}
const report = { schema: 1, implementation: implementation(), sets: {} };
for (const [name, pack] of Object.entries(sets)) report.sets[name] = evaluate(name, pack);
process.stdout.write(JSON.stringify(report) + "\n");
