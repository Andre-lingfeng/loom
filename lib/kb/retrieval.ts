// Keep the public API independent of the browser, state stores and model clients.
import type { Source } from "./types.ts";
import type { Document, Ranked } from "./search/types.ts";
import { boundaryText, requests } from "./search/questions.ts";
import { independentRows } from "./search/independent.ts";
import { qualify } from "./search/qualification.ts";
import { factCheck } from "./search/facts.ts";
import { proseRows } from "./search/compose.ts";
import { canonicalUrl } from "./source-url.ts";
import { parseQuestion, separateQuestions } from "./search/query.ts";
import { candidates } from "./search/candidates.ts";
import { selectSources } from "./search/selection.ts";
import { result, citationWidth } from "./search/passages.ts";

export type { Ranked } from "./search/types.ts";
export function rank(query: string, docs: Document[]): Ranked[] {
  const plan = parseQuestion(query, false);
  return candidates(plan, docs, false).map((row) => result(row, plan, 110));
}
export function citationRows(question: string, docs: Source[]): Ranked[] {
  return qualify(question.slice(0, 512), select(question, docs), docs);
}

function select(question: string, docs: Source[]): Ranked[] {
  const query = boundaryText(question);
  const check = factCheck(query);
  const verify = check && requests(query).length === 1 ? check : undefined;
  const sources = docs.filter(
    (s) => !s.absorbedBy && !s.supersededBy && (!verify || verify(s.text)),
  );
  if (!sources.length) return [];
  const plan = parseQuestion(query);
  const retrieve = (p: typeof plan) => selectSources(p, candidates(p, sources, true), sources);
  const joined = independentRows(query, plan, sources, (part) => select(part, sources));
  if (joined) return joined;
  const parts = separateQuestions(plan);
  if (parts) {
    const [first, second] = parts;
    const a = retrieve(first);
    const b = retrieve(second);
    if (!a.length || !b.length) return [];
    // Keep the same deduplication rules across both independent searches.
    const urls = new Map(sources.map((s) => [s.id, s.url]));
    const extra = b.filter((row) => {
      // An unqualified follow-up can only draw on the same subject.
      const connected = first.anchors.some(
        (t) => !/^\d/.test(t.raw) && (t.pattern.test(row.title) || t.pattern.test(row.body)),
      );
      const url = canonicalUrl(urls.get(row.doc.id));
      return (
        connected &&
        row.focus.size >= 2 &&
        !a.some(
          (prior) =>
            prior.doc.id === row.doc.id ||
            prior.body === row.body ||
            (url && url === canonicalUrl(urls.get(prior.doc.id))),
        )
      );
    });
    if (!extra.length && !b.some((row) => a.some((prior) => prior.doc.id === row.doc.id)))
      return [];
    if (extra.length && a.length + extra.length <= 3)
      return [
        ...a.map((row) => result(row, first, citationWidth)),
        ...extra.map((row) => result(row, second, citationWidth)),
      ];
  }
  const ordinary = retrieve(plan).map((row) => result(row, plan, citationWidth));
  const rows = proseRows(query, plan, sources, ordinary);
  return verify ? rows.filter((r) => verify(r.snippet)) : rows;
}
