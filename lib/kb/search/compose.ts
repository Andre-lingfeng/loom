import { normalize } from "../retrieval-terms.ts";
import type { Source } from "../types.ts";
import type { QueryPlan } from "./query.ts";
import type { Ranked } from "./types.ts";
import {
  compatible,
  cues,
  eligible,
  features,
  found,
  indexNotes,
  relevant,
  type Feature,
  type Need,
  type Note,
} from "./alignment.ts";
import { assignment, handback, identifiers, linked } from "./identity.ts";
import { requests } from "./questions.ts";
import { evidenceTests, supports } from "./fields.ts";
import { factCheck } from "./facts.ts";
import { chooseExcerpt } from "./excerpts.ts";

type Evidence = { note: Note; needs: Need[]; bridges: string[]; score: number; snippet?: string };
type Target = { note: Note; all: number; subject: number };
type Match = Target & {
  local: number;
  lead: number;
  support: number;
  title: boolean;
  independent: number;
  bridges: string[];
  score: number;
};

function strong(keys: Feature[], note: Note) {
  return keys.reduce((n, k) => n + Number(k.strength >= 0.8 && found(note, k)), 0);
}

// All scores are local to the request. Do not compare the total scores of
// a very short follow-up and a long first question as interchangeable hits.
function match(
  target: Target,
  need: Need,
  prior: Evidence | undefined,
  ids: string[],
): Match | undefined {
  const { note, all } = target;
  const bridges = ids.filter((id) => linked(id, note));
  if (!bridges.length && (!all || (!prior && all < 1.1 && need.context.length))) return;
  if (!eligible(need, note)) return;
  if (
    assignment.test(need.text) &&
    !/(?:领|借|租|拿|领取|发给|分到|分给|分配)[^。!?;]{0,18}(?:[“「"《]|[\da-z一二三四五六七八九十]+号|是|[a-z]-?\d)/u.test(
      note.body,
    )
  )
    return;
  const local = relevant(need.keys, note);
  const lead = relevant(need.context, note);
  const independent = strong(need.keys, note);
  if (
    ids.length &&
    handback.test(need.text) &&
    note !== prior?.note &&
    !bridges.length &&
    (!independent || prior?.needs.some((n) => assignment.test(n.text)))
  )
    return;
  if (need.required.length && !need.context.length && need.keys.length && !local && !prior) return;
  const support = cues(need, note.body);
  const title = need.keys.some((k) => note.title.includes(k.key) && k.strength >= 0.8);
  const score =
    local +
    Math.min(lead * 0.25, 1.55) +
    Math.min(all * 0.09, 1.15) +
    support * 1.18 +
    Number(title) * 0.65 +
    Number(bridges.length > 0 && prior?.note !== note) * 3;
  return { ...target, local, lead, independent, support, bridges, score, title };
}

// Absolute admission gate, independent of the runner-up. Removing a fact
// must not turn the last topical mention into evidence for it.
function substantiated(need: Need, m: Match) {
  const { all, subject, independent, bridges, local, lead, support, title } = m;
  // A previously mentioned label still needs support for the new request.
  if (bridges.length && (need.required.length || local > 0 || support >= 2)) return true;
  if (independent >= 2 || (local >= 1.6 && support >= 2)) return true;
  const typed = need.required.length > 0;
  if (typed && independent && support > 0 && local >= 1) return true;
  if (
    independent &&
    ((need.size <= 6 && (title || typed || support >= 2)) || (all >= 5 && support > 0))
  )
    return true;
  if (subject === 0 && all >= 1.3 && (support >= 2 || (support > 0 && local >= 0.85))) return true;
  const context = lead >= 2.3 && (support > 0 || !need.size);
  if (context || (subject >= 1 && support >= 3)) return true;
  return (all >= 4 && typed && support > 0) || (all >= 3 && subject >= 1 && support >= 2);
}

function belongsWithPrior(choices: Evidence[], need: Need, top: Match) {
  const prior = choices.at(-1);
  if (!prior || top.bridges.length) return false;
  const { note, local, support, lead, title, all } = top;
  const gain = need.keys
    .filter((k) => found(note, k) && !choices.some((p) => found(p.note, k)))
    .reduce((n, k) => n + k.strength, 0);
  if (
    !gain &&
    local &&
    !note.weakTitle &&
    eligible(need, prior.note) &&
    support <= cues(need, prior.note.body) + 1
  )
    return true;
  const direct = local >= 1 && (title || support > 0 || gain >= 1.6 || need.separate);
  const contextual =
    lead >= 2 ||
    (support >= 2 && all >= 1) ||
    (top.subject === 0 && local >= 0.85 && support > 0 && all >= 1.3);
  return !direct && !contextual && !need.required.length;
}

function select(q: string, pool: Note[], ordinary: Ranked[]) {
  const { needs, keys } = features(q, pool);
  if (!keys.length || needs.length > 8) return;
  const whole = pool.map((note) => ({
    note,
    all: relevant(keys, note),
    subject: strong(keys, note),
  }));
  const choices: Evidence[] = [];
  const unmatched: string[] = [];
  function excerpt(pick: Evidence) {
    return (pick.snippet ??= chooseExcerpt(
      pick.note,
      keys,
      pick.needs,
      pick.bridges,
      ordinary.find((v) => v.sourceId === pick.note.doc.id)?.snippet,
    ));
  }
  function attach(prior: Evidence, need: Need) {
    prior.needs.push(need);
    prior.snippet = undefined;
  }
  for (const need of needs) {
    const check = factCheck(need.text);
    const prior = choices.at(-1);
    const ids = prior ? identifiers(excerpt(prior), prior.needs) : [];
    let top: Match | undefined;
    for (const target of whole) {
      const candidate = match(target, need, prior, ids);
      if (candidate && check && !check(target.note.doc.text)) continue;
      if (
        candidate &&
        (!top ||
          candidate.score > top.score ||
          (candidate.score === top.score && candidate.all > top.all))
      )
        top = candidate;
    }
    if (!top) {
      if (need.required.length || check) return [];
      unmatched.push(need.text);
      continue;
    }
    const { note, score, local, lead, support, bridges, title } = top;
    if (need.required.length && local + lead === 0 && !bridges.length && note !== prior?.note)
      return [];
    if (needs.length === 1 && need.required.length && whole.some((row) => top.all < 0.46 * row.all))
      return [];
    const current = choices.find((p) => p.note === note);
    if (current) {
      attach(current, need);
      continue;
    }
    if (needs.length > 1 && !substantiated(need, top)) {
      if (prior && eligible(need, prior.note) && !need.separate) {
        attach(prior, need);
        continue;
      }
      if (need.required.length || !prior) return [];
      unmatched.push(need.text);
      continue;
    }
    if (prior && belongsWithPrior(choices, need, top)) {
      attach(prior, need);
      continue;
    }
    if (!prior && !ordinary.length && local + lead < 1.8 && !title && !support) return;
    if (choices.length === 3 || choices.some((p) => !compatible(p.note, note))) {
      unmatched.push(need.text);
      continue;
    }
    choices.push({ note, needs: [need], bridges, score });
  }
  if (!choices.length) return;
  return choices.map((pick, i) => ({
    sourceId: pick.note.doc.id,
    snippet: excerpt(pick),
    score: pick.score,
    hits: Math.max(1, keys.filter((k) => found(pick.note, k)).length),
    ...(choices.length > 1
      ? { matchedQuestion: pick.needs.map((n) => n.text).join("，") }
      : needs.length > 1
        ? { multipleRequests: true }
        : {}),
    ...(i === 0 && unmatched.length ? { unmatched } : {}),
  }));
}

// The existing structured selector retains ownership of notice slots,
// numeric comparisons, named studies and explicitly registered disputes.
function useStructured(
  plan: QueryPlan,
  q: string,
  count: number,
  parallel: boolean,
  ordinary: Ranked[],
) {
  if (
    plan.scope ||
    plan.requiredEvent ||
    plan.anchors.some((t) => t.kind === "topic" && !/^(位置|费用|售价)$/.test(t.raw))
  )
    return true;
  if (
    plan.item &&
    plan.item !== "分" &&
    !(parallel && /^[只条件个张盆套份瓶袋本箱把辆枚册棵]/.test(plan.item))
  )
    return true;
  if (plan.wants.length && !parallel && !/什么时候|何时/.test(q)) return true;
  if (parallel) return false;
  const comparison =
    /各自|区别|相比|比较|两件事|两段|两篇|比率|每[人组]限|(?:一[起共]|两[件个]|这两|分别|对比).{0,20}(?:都|一样|相同|不同|差异)/;
  if (comparison.test(q)) return true;
  if (!plan.comparing) return false;
  return (
    (count === 1 && /[和与、]|两种|两类/.test(q)) ||
    (plan.multiple && ordinary.length === 2 && count === 2)
  );
}

export function proseRows(
  question: string,
  plan: QueryPlan,
  sources: Source[],
  ordinary: Ranked[],
) {
  const q = normalize(question.slice(0, 512));
  if (
    !sources.length ||
    !plan.anchors.length ||
    q.length > 180 ||
    !/\p{Script=Han}/u.test(q) ||
    plan.names.some((t) => !/^[a-z]+[-_.]?\d+$/.test(t.raw)) ||
    plan.metrics ||
    plan.approx ||
    sources.some((s) => s.disputesWith?.length && ordinary.some((r) => s.id === r.sourceId))
  )
    return ordinary;
  const needs = requests(q);
  const parallel = needs.some((n) => n.separate && n.text.length >= 5);
  const singular = needs.length === 1;
  const tests = singular ? evidenceTests(q) : [];
  if (
    (!plan.scope || /什么时候|何时/.test(q)) &&
    tests.length &&
    !sources.some((doc) => supports(q, normalize(doc.title + " " + doc.text), tests))
  )
    return [];
  // If a question asks for both a duration and its reason, prefer the
  // passage stating both over another that only repeats the measurement.
  if (
    ordinary.length > 1 &&
    !plan.scope &&
    !plan.comparing &&
    !parallel &&
    plan.wants.length === 1 &&
    /多久|几分钟|几天/.test(q) &&
    /为什么|原因|为何/.test(q)
  ) {
    const explained = ordinary.filter(
      (r) => plan.wants[0].test(r.snippet) && /因为|由于|所以|原因是|这是为了/.test(r.snippet),
    );
    if (explained.length === 1 && explained[0] === ordinary[0]) return explained;
  }
  if (useStructured(plan, q, needs.length, parallel, ordinary)) return ordinary;
  if (!/[?,。;、]|哪位|几点|哪家|多少|什么颜色|几时/.test(q)) return ordinary;
  const pool = indexNotes(sources);
  if (!pool.length) return ordinary;
  if (singular && ordinary.length === 1) {
    const doc = pool.find((n) => n.doc.id === ordinary[0].sourceId);
    if (
      doc &&
      (!tests.length || supports(q, doc.title + " " + ordinary[0].snippet, tests)) &&
      !plan.subjects &&
      !/提醒|理由|怎么跟|怎么[办做]|怎样|该怎|要先|怎么回事|怎么写|怎么盖|为什么/.test(q)
    )
      return ordinary;
  }
  return select(q, pool, ordinary) ?? ordinary;
}
