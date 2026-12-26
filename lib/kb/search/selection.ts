import { singleRecord } from "./passages.ts";
import { canonicalUrl } from "../source-url.ts";
import type { Source } from "../types.ts";
import type { Term } from "../retrieval-terms.ts";
import type { Candidate } from "./types.ts";
import type { QueryPlan } from "./query.ts";

// 仅用于在候选中给不同方向留位置，不生成“冲突”结论。
// 方向不唯一时返回 0；实测结果与预测并列时优先实测。
function direction(row: Candidate): number {
  const observed = row.body.match(/(?:实测|实际耗时|测得)[^。；]{0,90}/)?.[0];
  const s = observed ?? row.title + " " + row.body;
  const faster =
    /(?:耗时|用时|时间|工时|时长)(?:同比|平均|明显|显著)?(?:减少|降低|缩短|下降|更短)|(?:效率|速度|生产力)(?:提高|提升|上升|更高)|变快|更快|快了|省时/.test(
      s,
    );
  const slower =
    /(?:耗时|用时|时间|工时|时长)(?:同比|平均|明显|显著)?(?:增加|上升|延长|变长|更长)|(?:效率|速度|生产力)(?:下降|降低|更低)|变慢|更慢|慢了|拖慢/.test(
      s,
    );
  return Number(faster) - Number(slower);
}

export function selectSources(plan: QueryPlan, rows: Candidate[], sources: Source[]) {
  const { comparing, metrics, q: query } = plan;
  const scope = plan.scope;
  if (!rows.length) return [];
  const byId = new Map(sources.map((s) => [s.id, s]));
  const selected: Candidate[] = [];
  const seenText = new Set<string>();
  const urls = new Set<string>();
  const limit = comparing && /两(?:步|项研究|篇|份|组实验|条记录)/.test(query) ? 2 : 3;
  const add = (row: Candidate) => {
    const url = canonicalUrl(byId.get(row.doc.id)?.url);
    if (url && urls.has(url)) return;
    if (!seenText.has(row.body) && !selected.some((s) => s.doc.id === row.doc.id)) {
      selected.push(row);
      seenText.add(row.body);
      if (url) urls.add(url);
    }
  };
  if (scope?.interval) {
    // Pair only complete, comparable series. Do not assign one date per source.
    const second = new Map<string, Candidate>();
    for (const row of rows) {
      const unit = row.groups.get(1);
      if (unit && !second.has(unit)) second.set(unit, row);
    }
    for (const row of rows) {
      const unit = row.groups.get(0);
      const pair = unit && second.get(unit);
      if (!pair) continue;
      add(row);
      add(pair);
      break;
    }
    return selected.length === 2 ? selected : [];
  }
  if (scope && scope.count > 1) {
    for (let group = 0; group < scope.count; group++) {
      const before = selected.length;
      const cohort = scope.uniqueWithin[group];
      for (const row of rows) {
        if (!row.groups.has(group)) continue;
        if (
          cohort >= 0 &&
          selected.some(
            (prior, i) =>
              scope.uniqueWithin[i] === cohort && prior.groups.get(i) === row.groups.get(group),
          )
        )
          continue;
        add(row);
        if (selected.length > before) break;
      }
      if (selected.length === before) return singleRecord(rows, scope.count);
      const row = selected.at(-1)!;
      const matches = row.scope!;
      selected[before] = {
        ...row,
        scope: (text) =>
          matches(text).filter(
            ({ index, site }) => index === group && site === row.groups.get(group),
          ),
      };
    }
    return selected;
  }
  add(rows[0]);
  if (rows[0].pairedId) {
    const other = rows.find((r) => r.doc.id === rows[0].pairedId);
    if (other) add(other);
    return selected.length === 2 ? selected : [];
  }

  // 比较问题让独立主题有机会进入前三；其余只保留有竞争力的候选。
  if (comparing) {
    // 另一篇综述可能提到所有名字，不能因此挤走被点名的原文。
    for (const row of rows) {
      if (selected.length >= limit) break;
      if (
        [...row.focus].some(
          (t) =>
            t.kind === "name" &&
            t.pattern.test(row.title) &&
            !selected.some((s) => t.pattern.test(s.title)),
        )
      )
        add(row);
    }
    // In descending score order, remember stronger single-subject matches
    // that include a concrete modifier. Avoid an extra scan for every title.
    const specific = new Map<Term, number>();
    // 标题直接命中的主题，不能被同时提到几个主题的综述挤掉。
    for (const row of rows) {
      if (selected.length >= limit) break;
      if (
        [...row.focus].some(
          (t) =>
            t.kind === "topic" &&
            t.pattern.test(row.title) &&
            !selected.some((s) => t.pattern.test(s.title)) &&
            (specific.get(t) ?? 0) <= row.focus.size,
        )
      )
        add(row);
      const focus = [...row.focus];
      const topics = focus.filter((t) => t.kind === "topic");
      if (topics.length === 1 && focus.some((t) => t.kind === "word")) {
        const topic = topics[0];
        if ((specific.get(topic) ?? 0) < focus.length) specific.set(topic, focus.length);
      }
    }
    for (const row of rows) {
      if (selected.length >= limit) break;
      if (
        [...row.focus].some(
          (t) =>
            !selected.some((s) => s.focus.has(t)) &&
            (t.kind !== "word" || row.focus.size > 1 || row.score >= rows[0].score * 0.35),
        )
      )
        add(row);
    }
  }
  if (metrics && !comparing && selected.length < limit) {
    // 首条也可能是中性综述。在有足够相关度的候选中各取方向最明确的一条。
    let faster: Candidate | undefined;
    let slower: Candidate | undefined;
    for (const row of rows) {
      if (row.score < rows[0].score * 0.22) break;
      const sign = direction(row);
      if (sign === 1) faster ??= row;
      if (sign === -1) slower ??= row;
      if (faster && slower) {
        if (!selected.some((s) => direction(s) === 1)) add(faster);
        if (selected.length < limit && !selected.some((s) => direction(s) === -1)) add(slower);
        break;
      }
    }
  }
  for (const row of rows) {
    if (selected.length >= limit) break;
    const complementary =
      plan.multiple &&
      row.nearby &&
      rows[0].nearby &&
      row.nearby >= 4 &&
      row.nearby >= rows[0].nearby * 0.58;
    if (complementary || row.score >= rows[0].score * (comparing ? 0.4 : 0.42)) add(row);
  }

  // 只扩一跳，且必须仍有主题关联。保留已登记的一对，最多 4 个出处。
  for (const row of selected.slice()) {
    const links = byId.get(row.doc.id)?.disputesWith;
    if (!links?.length) continue;
    for (const other of rows) {
      if (selected.length >= 4) break;
      if (links.includes(other.doc.id)) add(other);
    }
  }
  return selected;
}
