// A document hit is weaker than showing all the words specified by the annotator.
// This diagnostic never awards semantic equivalence or changes the strict score.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { answerQuery } from "../lib/kb/answer.ts";
import { suggestEvidence } from "../lib/kb/study.ts";

for (const [dir, file] of [
  ["holdout", "campus-24.json"], ["unseen", "unseen.json"], ["release-test", "corpus.json"],
]) {
  const read = (name) => readFileSync(new URL("./" + dir + "/" + name, import.meta.url));
  const raw = read(file);
  const hash = createHash("sha256").update(raw).digest("hex");
  assert(read("SHA256SUMS").toString().split(/\r?\n/).includes(hash + "  " + file));
  const { docs, items } = JSON.parse(raw);
  const corpus = docs.map(({ id, title, text }) => ({
    id, title, text, kind: "text", summary: "", tags: [], createdAt: 0, openedAt: 0,
  }));
  const missing = [], partial = [];
  let total = 0, shown = 0, complete = 0;
  for (const { id, question, must } of items) {
    const citations = answerQuery(question, structuredClone(corpus)).citations.slice(0, 3);
    assert.deepEqual(citations.map((c) => c.sourceId), suggestEvidence(question, structuredClone(corpus)).slice(0, 3));
    for (const [sourceId, expected] of Object.entries(must)) {
      total++;
      const snippet = citations.find((c) => c.sourceId === sourceId)?.snippet;
      if (!snippet) {
        missing.push([id, sourceId]);
        continue;
      }
      assert(corpus.find((d) => d.id === sourceId).text.includes(snippet));
      shown++;
      if (snippet.includes(expected)) complete++;
      else partial.push([id, sourceId]);
    }
  }
  console.log(JSON.stringify({ file, total, shown, complete, missing, partial }));
}
