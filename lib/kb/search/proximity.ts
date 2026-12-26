import type { Candidate } from "./types.ts";
import type { QueryPlan } from "./query.ts";

// Short phrases are a supplementary signal, never enough on their own for a
// citation. This tolerates different word boundaries across ICU versions.
export function phraseFeatures(query: string) {
  const runs =
    query
      .replace(
        /什么|哪些|有没有|怎么样|多少|如何|为什么|会不会|之间|哪?两[篇份条]|各自|笔记|材料|文章/g,
        " ",
      )
      .match(/[\u3400-\u9fff]{2,}/g) ?? [];
  const keys = new Set<string>();
  for (const word of runs)
    for (let i = 0; i < word.length - 1 && keys.size < 64; i++) {
      keys.add(word.slice(i, i + 2));
      if (i + 2 < word.length && keys.size < 64) keys.add(word.slice(i, i + 3));
    }
  return [...keys];
}

export function phraseHits(keys: string[], normalized: string) {
  let total = 0;
  for (const gram of keys) if (normalized.includes(gram)) total += gram.length === 3 ? 1.5 : 1;
  return total;
}

// Count each phrase once within a single short stretch. Long documents often
// mention every query word, but in unrelated sections.
export function nearby(keys: string[], body: string) {
  if (!keys.length) return 0;
  const text = body.replace(/[\s*#「」“”]/gu, "");
  let best = 0;
  for (let i = 0; i < text.length; i += 72) {
    best = Math.max(best, phraseHits(keys, text.slice(i, i + 144)));
    if (i + 144 >= text.length) break;
  }
  return best;
}

export function refine(rows: Candidate[], plan: QueryPlan) {
  if (rows.length < 2 || plan.phrases.length < 3 || plan.scope || plan.names.length || plan.metrics)
    return;
  const evidence = rows.map((row) => nearby(plan.phrases, row.body));
  const best = evidence.reduce((a, b) => Math.max(a, b), 0);
  if (best < 6) return;
  for (const [i, row] of rows.entries()) {
    // Two-source requests should still retrieve complementary passages.
    row.nearby = evidence[i];
    const ratio = evidence[i] / best;
    row.score *= plan.multiple ? 0.8 + 0.2 * ratio : 0.22 + 0.78 * ratio * ratio;
  }
}

// A series label before a title separator can name the collection but says
// little about the requested procedure. When it accounts for every lexical
// match, look for at least one short, independent phrase in the text or title.
export function onlySeriesLabel(row: Candidate, plan: QueryPlan) {
  const label = row.title.match(/^([\p{Script=Han}a-z0-9]{2,16})\s*[·•|—]/u)?.[1];
  if (!label || !plan.q.includes(label) || [...row.focus].some((t) => !t.pattern.test(label)))
    return false;
  const phrases = phraseFeatures(plan.q.replaceAll(label, " "));
  return phrases.length >= 3 && !phrases.some((p) => row.body.includes(p) || row.title.includes(p));
}
