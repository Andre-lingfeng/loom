// Offline evaluation of the public answerQuery API. No answer keys go into the API.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { failure, paired, score, stability, summarize, validate } from "./score.mjs";

const read = (name) => readFileSync(new URL(name, import.meta.url));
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
for (const required of [
  "campus-24.json",
  "README.md",
  "score.mjs",
  "score.test.mjs",
  "run.mjs",
  "audit.py",
]) {
  assert(pinned.has(required), "Missing checksum for " + required);
}

const frozen = read("campus-24.json");
const suite = JSON.parse(frozen);
validate(suite);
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
if (targets.length === 0) targets.push(fileURLToPath(new URL("../../", import.meta.url)));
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
