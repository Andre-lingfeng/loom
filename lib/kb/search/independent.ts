import type { Source } from "../types.ts";
import { normalize } from "../retrieval-terms.ts";
import { canonicalUrl } from "../source-url.ts";
import type { Ranked } from "./types.ts";
import { parseQuestion, type QueryPlan } from "./query.ts";
import { fragments } from "./questions.ts";

// Two complete questions can have independent constraints. Keep the
// existing date, amount, and role checks on each side. A follow-up with
// no independently supported subject stays with the parent query.
export function independentRows(
  query: string,
  plan: QueryPlan,
  sources: Source[],
  retrieve: (part: string) => Ranked[],
) {
  if (plan.scope?.count !== 1 || plan.scope.interval || plan.metrics) return;
  const parts = normalize(query.slice(0, 512))
    .split(/[?;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => p.length >= 6)) return;
  // Follow-ups like "after the class" are tied to the preceding event.
  // Let separateQuestions enforce that shared subject on both sides.
  if (
    parts
      .slice(1)
      .some((p) =>
        /^(?:散场|下课|课后|完事|结束|事后|之后|然后|用完|归还时|到时|这|那|它|其|还要|他|她)/.test(
          p,
        ),
      )
  )
    return;
  const plans = parts.map((part) => parseQuestion(part));
  if (plans.filter((p) => p.scope).length !== 1 || plans.some((p) => p.anchors.length < 2)) return;
  const keys = parts.map((p) => [...fragments(p)].filter(([, w]) => w >= 0.8).map(([k]) => k));
  const terms = keys.map((local, i) =>
    local.filter((t) => !keys.some((set, j) => i !== j && set.includes(t))),
  );
  if (terms.some((k) => k.length < 2)) return;
  const items = new Map(sources.map((s) => [s.id, s]));
  const chosen: Ranked[] = [];
  const urls = new Set<string>();
  const bodies = new Set<string>();
  for (const [i, part] of parts.entries()) {
    const matches = retrieve(part);
    if (!matches.length) return [];
    const good = matches.filter((row) => {
      const doc = items.get(row.sourceId)!;
      const value = normalize(doc.title + " " + row.snippet);
      return terms[i].filter((key) => value.includes(key)).length >= 2;
    });
    if (!good.length) return;
    for (const row of good) {
      const doc = items.get(row.sourceId)!;
      const url = canonicalUrl(doc.url);
      const body = normalize(doc.text);
      if ((url && urls.has(url)) || bodies.has(body)) return;
      if (url) urls.add(url);
      bodies.add(body);
      chosen.push(row);
    }
  }
  if (chosen.length <= 3) return chosen;
}
