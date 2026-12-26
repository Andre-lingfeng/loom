// Offline evaluation of the public answerQuery API. No answer keys go into the API.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { failure, paired, score, stability, summarize } from "./holdout/score.mjs";

const read = (name) => readFileSync(new URL("unseen/" + name, import.meta.url));
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const manifest = read("SHA256SUMS");
const pinned = new Set();
for (const row of manifest.toString().trimEnd().split(/\r?\n/)) {
  const match = /^([0-9a-f]{64})  ([a-zA-Z0-9.-]+)$/.exec(row);
  assert(match, "Invalid checksum line");
  const [, hash, name] = match;
  assert.equal(sha256(read(name)), hash, "Checksum mismatch: " + name);
  pinned.add(name);
}
assert.equal(sha256(manifest), "4ece5e17d9eeda6b7dbc99f767c9f7ededf68bc1ae6c435bad8b8c79d77ad63e");
for (const name of [".gitattributes", "README.md", "unseen.json"]) assert(pinned.has(name));
const frozen = read("unseen.json");
const suite = JSON.parse(frozen);
const ids = suite.docs.map((d) => d.id).sort();
const populated = (value) => typeof value === "string" && value.trim().length > 0;
assert.equal(ids.length, 16);
assert.equal(new Set(ids).size, 16);
assert.ok(suite.docs.every((d) => [d.id, d.title, d.text].every(populated)));
assert.equal(suite.items.length, 28);
for (const field of ["id", "question"])
  assert.equal(new Set(suite.items.map((q) => q[field])).size, 28);
for (const [kind, n] of Object.entries({ single: 14, multi: 8, abstain: 6 })) {
  assert.equal(suite.items.filter((q) => q.kind === kind).length, n);
}
for (const q of suite.items) {
  assert([q.id, q.question, q.focus, q.why].every(populated));
  const needed = Object.keys(q.must);
  const optional = Object.keys(q.may);
  assert(needed.length <= 3);
  assert.equal(q.kind, ["abstain", "single", "multi", "multi"][needed.length]);
  if (q.kind === "abstain") assert.equal(optional.length, 0);
  assert.deepEqual([...needed, ...optional, ...q.forbid].sort(), ids);
  for (const [id, quote] of Object.entries(q.must)) {
    assert(populated(quote) && suite.docs.find((d) => d.id === id).text.includes(quote));
  }
}
const corpus = suite.docs.map(({ id, title, text }) => ({
  id,
  title,
  text,
  kind: "text",
  summary: "",
  tags: [],
  createdAt: 0,
  openedAt: 0,
}));

async function evaluate(root, index) {
  const file = pathToFileURL(resolve(root, "lib/kb/answer.ts"));
  const { answerQuery } = await import(file.href);
  assert.equal(typeof answerQuery, "function", "Missing answerQuery");
  async function run(item, reverse) {
    const docs = structuredClone(corpus);
    if (reverse) docs.reverse();
    try {
      return score(item, await answerQuery(item.question, docs));
    } catch {
      return failure("query_exception");
    }
  }
  const rows = [];
  for (const item of suite.items) {
    rows.push({
      id: item.id,
      kind: item.kind,
      forward: await run(item, false),
      reverse: await run(item, true),
    });
  }
  return {
    index,
    primary: summarize(rows, "forward"),
    reversed: summarize(rows, "reverse"),
    stability: stability(rows),
    rows,
  };
}

const targets = process.argv.slice(2);
if (targets.length === 0) targets.push(fileURLToPath(new URL("../", import.meta.url)));
const report = {
  node: process.version,
  dataSHA256: sha256(frozen),
  manifestSHA256: sha256(manifest),
  variants: [],
  pairedForward: [],
};
for (const [index, root] of targets.entries()) {
  const variant = await evaluate(root, index);
  for (const older of report.variants) {
    report.pairedForward.push({
      before: older.index,
      after: index,
      ...paired(older.rows, variant.rows),
    });
  }
  report.variants.push(variant);
  if (variant.primary.errors || variant.reversed.errors) process.exitCode = 2;
}
console.log(JSON.stringify(report, null, 2));
