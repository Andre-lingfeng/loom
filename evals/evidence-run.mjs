// Only inputs are provided to the retriever. Keep answers, annotated lines and
// scoring in another process. No snippets or document titles in the output.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { suggestEvidence } from "../lib/kb/study.ts";
import { proposalsFor, resolveAnchor } from "../lib/kb/anchors.ts";
import { answerQuery } from "../lib/kb/answer.ts";

const digest = (s) => createHash("sha256").update(s).digest("hex");
const data = JSON.parse(readFileSync(0, "utf8"));
const docs = data.documents.map(({ id, title, text, format }) => ({
  id,
  title,
  text,
  format,
  kind: "file",
  tags: [],
  summary: "",
  createdAt: 1,
  openedAt: 1,
}));
const byId = new Map(docs.map((d) => [d.id, d]));
const results = data.questions.map((question) => {
  const selected = suggestEvidence(question, docs);
  const cards = selected.map((id) => byId.get(id));
  const evidence = proposalsFor(question, cards).map((ref) => {
    const found = resolveAnchor(ref, docs);
    if (!found || ref.kind !== "text") throw Error("Expected a verifiable local anchor");
    return { id: ref.sourceId, start: ref.start, end: ref.end, digest: digest(found.quote) };
  });
  const classic = answerQuery(question, docs).citations.map((cite) => {
    const raw = byId.get(cite.sourceId).text;
    const start = raw.indexOf(cite.snippet);
    return {
      id: cite.sourceId,
      start,
      end: start + cite.snippet.length,
      digest: digest(cite.snippet),
    };
  });
  return { selected, evidence, classic };
});
process.stdout.write(JSON.stringify(results));
