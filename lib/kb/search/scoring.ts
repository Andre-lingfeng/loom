import { normalize, type Term } from "../retrieval-terms.ts";
import { calendar } from "./calendar.ts";
import { core, type QueryPlan } from "./query.ts";
import type { Candidate, Document } from "./types.ts";

// Collect document frequencies on the full pool, before filtering by the
// requested fact. This keeps each query's lexical scores comparable.
export function scoreDocuments({ terms, entities, scope }: QueryPlan, docs: Document[]) {
  const lengths = docs.map((d) => d.text.length);
  const avg = Math.max(1, lengths.reduce((a, b) => a + b, 0) / docs.length);
  const normalizeDoc = scope ? calendar : normalize;
  const rows: Candidate[] = docs.map((doc) => ({
    doc,
    title: normalizeDoc(doc.title),
    body: normalizeDoc(doc.text),
    scope: scope?.forTitle(doc.title),
    groups: new Map(),
    matched: new Set(),
    focus: new Set(),
    score: 0,
  }));

  // 按词项统计 DF；标题加权、正文 TF 饱和、轻量长度归一。每个概念最多数 4 次。
  const searchable = new Set<Term>();
  const titledNames = new Set<Term>();
  for (const term of terms) {
    const matched: { row: Candidate; tf: number }[] = [];
    const find = new RegExp(term.pattern.source, "gu");
    for (const row of rows) {
      let count = 0;
      let direct = false;
      find.lastIndex = 0;
      for (let i = 0; i < 4; i++) {
        const hit = find.exec(row.body);
        if (!hit) break;
        count++;
        direct ||= hit[0] === term.raw;
      }
      const title = term.pattern.exec(row.title);
      if (!title && !count) continue;
      if (title && entities.includes(term)) titledNames.add(term);
      direct ||= title?.[0] === term.raw;
      const length = 0.7 + 0.3 * (row.body.length / avg);
      const tf = (count / length + (title ? 3 : 0)) * (direct ? 1 : 0.8);
      matched.push({ row, tf });
      row.matched.add(term);
      if (core(term)) row.focus.add(term);
    }
    if (!matched.length) continue;
    searchable.add(term);
    const idf = Math.log1p((docs.length - matched.length + 0.5) / (matched.length + 0.5));
    for (const { row, tf } of matched) {
      row.score += term.weight * (0.35 + idf) * ((tf * 2.2) / (tf + 1.2));
    }
  }

  return { rows, searchable, titledNames };
}
