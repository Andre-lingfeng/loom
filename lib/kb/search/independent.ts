import type { Source } from "../types.ts";
import { normalize } from "../retrieval-terms.ts";
import { canonicalUrl } from "../source-url.ts";
import type { Ranked } from "./types.ts";
import { parseQuestion, type QueryPlan } from "./query.ts";
import { fragments, requests } from "./questions.ts";
import { affinity, cues, features, indexNotes, relevant, type Note } from "./alignment.ts";
import { chooseExcerpt } from "./excerpts.ts";
import { supports } from "./fields.ts";
import { assignment, handback } from "./identity.ts";
import { factCheck } from "./facts.ts";
import { citationWidth } from "./passages.ts";

// First look for a self-contained passage for the complete local question.
// A strong noun in the title is not enough. Require independent evidence
// in the quote, and keep date and transaction constraints local.
function direct(part: string, plan: QueryPlan, pool: Note[], terms: string[]) {
  const { keys, needs } = features(part, pool);
  if (!keys.length || needs.length > 5) return;
  const verify = factCheck(part);
  const candidates = pool
    .map((n) => ({ n, weight: relevant(keys, n) }))
    .filter(
      ({ n, weight }) =>
        weight >= 2.15 &&
        terms.filter((k) => n.body.includes(k) || n.title.includes(k)).length >= 2,
    )
    .sort((a, b) => b.weight - a.weight);
  let best: Ranked | undefined;
  let tie = false;
  for (const { n, weight } of candidates.slice(0, 6)) {
    if (weight < candidates[0].weight * 0.52) break;
    const scope = plan.scope?.forTitle(n.title);
    function eligible(quote: string) {
      if (verify && !verify(quote)) return false;
      const body = normalize(quote);
      if (plan.requiredEvent && !plan.requiredEvent(body)) return false;
      if (plan.wants.some((w) => !w.test(body))) return false;
      if (needs.some((need) => !supports(need.text, n.title + " " + body, need.required)))
        return false;
      return !scope || !!scope(quote).length;
    }
    const snippet = chooseExcerpt(n, keys, needs, [], undefined, eligible);
    if (!snippet) continue;
    const excerpt = normalize(snippet);
    const merged = n.title + " " + excerpt;
    const hits = terms.filter((t) => merged.includes(t)).length;
    if (hits < 2 || !terms.some((t) => excerpt.includes(t))) continue;
    const support = needs.reduce((sum, need) => sum + cues(need, excerpt), 0);
    const score =
      affinity(keys, excerpt) + 0.28 * affinity(keys, n.title) + 0.2 * weight + 1.3 * support;
    if (best && score === best.score) tie = true;
    if (!best || score > best.score) {
      best = { sourceId: n.doc.id, score, hits, snippet };
      tie = false;
    }
  }
  if (!tie) return best;
}

// When neither date nor answer type ties a long question to a short
// mention, count the distinct characters covered by its content words.
// Repeating a keyword cannot buy coverage of the rest of the request.
function weakMatch(keys: string[], text: string) {
  const matched = keys.filter((k) => text.includes(k));
  const letters = new Set(keys.join(""));
  const covered = new Set(matched.join(""));
  return (
    letters.size >= 9 &&
    (covered.size * 2 < letters.size ||
      (covered.size * 5 < letters.size * 3 && matched.length * 3 < keys.length))
  );
}

function knownPart(part: string, pool: Note[], terms: string[]) {
  const parts = requests(part);
  if (parts.length < 2 || parts[0].lead) return;
  const head = parts[0].text;
  const plan = parseQuestion(head);
  // Never relax a single claim by dropping a modifier, a date or a
  // transaction. An independently answerable first request can stand
  // on its own only if the remaining requests are also identifiable.
  if (!plan.scope || plan.scope.count !== 1 || !/[哪几]|什么|多少|多久|谁/.test(head)) return;
  const others = parts.slice(1).map((p) => p.text);
  if (!others.every((s) => /多少|几[张本件份把天辆页棵台]|多久|几点|谁|哪[里家天]/.test(s))) return;
  const row = direct(
    head,
    plan,
    pool,
    terms.filter((key) => head.includes(key)),
  );
  if (row) return { ...row, matchedQuestion: head, unmatched: others };
}

function combine(body: string, a: string, b: string) {
  if (a.includes(b)) return a;
  if (b.includes(a)) return b;
  const i = body.indexOf(a),
    j = body.indexOf(b);
  if (i < 0 || j < 0 || body.lastIndexOf(a) !== i || body.lastIndexOf(b) !== j) return;
  const from = Math.min(i, j),
    end = Math.max(i + a.length, j + b.length);
  if (end - from > citationWidth) return;
  const span = body.slice(from, end);
  if (!/\n\s*\n/.test(span)) return span;
}

const followUp =
  /^(?:照|按照|根据|散场|下课|课后|完事|结束|事后|之后|然后|用完|归还时|到时|也[写补说算给]|[再还]补|这[个位些条份篇张两]|那|它|其|还要|他|她|到了?那里)/u;
export function independentRows(
  query: string,
  plan: QueryPlan,
  sources: Source[],
  retrieve: (part: string) => Ranked[],
) {
  if (
    /分[子母]|口径/.test(query) ||
    plan.scope?.interval ||
    plan.metrics ||
    plan.approx ||
    plan.entities.length ||
    !/\p{Script=Han}/u.test(query) ||
    query.length > 180
  )
    return;
  const parts = normalize(query.slice(0, 512))
    .split(/[?;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => p.length >= 5)) return;
  if (
    parts.slice(1).some((p) => followUp.test(p)) ||
    (assignment.test(parts[0]) && handback.test(query))
  )
    return;
  const keys = parts.map((p) => [...fragments(p)].filter(([, w]) => w >= 0.8).map(([k]) => k));
  const terms = keys.map((local, i) =>
    local.filter((t) => !keys.some((set, j) => i !== j && set.includes(t))),
  );
  if (terms.some((k) => k.length < 2)) return;
  const plans = parts.map((part) => parseQuestion(part));
  if (plans.some((p) => (p.scope?.count ?? 0) > 1 || p.metrics || p.approx)) return;
  const items = new Map(sources.map((s) => [s.id, s]));
  const pool = indexNotes(sources);
  const chosen: Ranked[] = [];
  const unresolved: string[] = [];
  const urls = new Set<string>();
  const bodies = new Set<string>();
  for (const [i, part] of parts.entries()) {
    const focus = direct(part, plans[i], pool, terms[i]) ?? knownPart(part, pool, terms[i]);
    const matches = focus ? [focus] : retrieve(part);
    if (!matches.length) {
      if (plans[i].scope) return [];
      return;
    }
    const good = matches.filter((row) => {
      const doc = items.get(row.sourceId)!;
      const value = normalize(doc.title + " " + row.snippet);
      return terms[i].filter((key) => value.includes(key)).length >= 2;
    });
    if (!good.length || good.length > 1) return;
    const row = good[0];
    const doc = items.get(row.sourceId)!;
    if (doc.disputesWith?.length) return;
    if (!row.unmatched?.length && weakMatch(keys[i], normalize(doc.title + " " + row.snippet))) {
      unresolved.push(part);
      continue;
    }
    if (row.unmatched) unresolved.push(...row.unmatched);
    const prior = chosen.find((r) => r.sourceId === row.sourceId);
    if (prior) {
      const span = combine(doc.text, prior.snippet, row.snippet);
      if (!span) return;
      prior.snippet = span;
      prior.matchedQuestion += "，" + (row.matchedQuestion ?? part);
      continue;
    }
    const url = canonicalUrl(doc.url);
    const body = normalize(doc.text);
    if ((url && urls.has(url)) || bodies.has(body)) return;
    if (url) urls.add(url);
    bodies.add(body);
    chosen.push({ ...row, matchedQuestion: row.matchedQuestion ?? part });
  }
  if (chosen.length && unresolved.length) chosen[0].unmatched = [...new Set(unresolved)];
  if (chosen.length === 1) {
    chosen[0].multipleRequests = true;
    delete chosen[0].matchedQuestion;
  }
  return chosen;
}
