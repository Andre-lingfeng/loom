// Generate paired requests offline. No annotations are passed to either retriever.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const data = readFileSync(new URL("../retrieval-16.json", import.meta.url));
assert.equal(
  createHash("sha256").update(data).digest("hex"),
  "883e6c278a2584a52b6807ee7b089fcfe3dd5021d15e6a1f261363b1afcf1b9d",
);
const { docs, rows } = JSON.parse(data);
const corpus = docs.map(([id, title, text]) => ({
  id,
  title,
  text,
  summary: "",
  tags: [],
  kind: "text",
  createdAt: 0,
  openedAt: 0,
}));
const [base, compare] = process.argv.slice(2);
assert(base && compare, "Provide both source directories");
const load = (root, file) => import(pathToFileURL(resolve(root, "lib/kb/" + file + ".ts")));
const { cloudInput } = await load(compare, "cloud-analysis");
const variants = await Promise.all([load(base, "answer"), load(compare, "answer")]);
const arms = rows.map(([id, question], i) => {
  const attempts = variants.map(({ answerQuery }, index) => {
    const results = answerQuery(question, structuredClone(corpus)).citations.slice(0, 3);
    const sources = results.map((r) => corpus.find((d) => d.id === r.sourceId));
    const selected = sources.map((d) => d.id);
    const payload = sources.length ? cloudInput("answer", sources, question) : null;
    return { arm: index ? "scope" : "old", selected, payload };
  });
  return { id, attempts: i % 2 ? attempts.reverse() : attempts };
});
console.log(JSON.stringify(arms, null, 2));
