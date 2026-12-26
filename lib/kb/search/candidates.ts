import { refine, onlySeriesLabel } from "./proximity.ts";
import { classifier } from "./measurements.ts";
import { scoreDocuments } from "./scoring.ts";
import { attachInterval, measuredRows } from "./readings.ts";
import { windows, citationWidth } from "./passages.ts";
import type { QueryPlan } from "./query.ts";
import type { Candidate, Document } from "./types.ts";

export function candidates(plan: QueryPlan, docs: Document[], answering: boolean): Candidate[] {
  const {
    q,
    terms,
    anchors,
    names,
    metrics,
    entities,
    subjects,
    comparing,
    multiPart,
    wants,
    approx,
    percent,
  } = plan;
  if (!terms.length || !docs.length || (plan.scope && (!plan.scope.count || plan.scope.count > 3)))
    return [];
  const ai = terms.find((t) => t.kind === "soft" && t.pattern.test("ai"));
  if (answering && !anchors.length && !(ai && metrics)) return [];

  const { rows, searchable, titledNames } = scoreDocuments(plan, docs);
  if (anchors.length && !anchors.some((t) => searchable.has(t))) return [];
  if (answering && names.some((t) => !searchable.has(t))) return [];

  // 跨材料比较按主题并集召回。单项问答优先该名称的主文，抑制结尾顺带提及的其它文章。
  const supported = anchors.filter((t) => searchable.has(t));
  const named = names.filter((t) => searchable.has(t));
  // Price is a requested measurement. A quoted amount need not contain the word "price".
  const topics = supported.filter((t) => t.kind === "topic" && !t.pattern.test("价格"));
  // “分别”也可能只问同一项研究的几个数。存在一篇覆盖所有主体的主文时，
  // 不用其他文章仅仅提到的普通词为这项研究作证。
  // A bare year in another title is not the name of a study.
  const primary = rows.filter(
    (r) =>
      names.some((t) => !(plan.scope && /^\d+$/.test(t.raw)) && t.pattern.test(r.title)) &&
      topics.every((t) => r.focus.has(t)) &&
      names.every((t) => r.focus.has(t)),
  );
  const singleStudy =
    answering &&
    primary.length === 1 &&
    titledNames.size <= 1 &&
    (!multiPart || !/相互|互补|另一|对照看/.test(q));
  const versions = names.filter((t) => /^\d+\.\d+$/.test(t.raw));
  const compareVersions = versions.length > 1 && /比|对比|相比|差距|分别/.test(q);
  const mixed = multiPart && topics.length + names.length >= 2 && !singleStudy;
  // A generic “两种 X” asks for a distinction. When a source actually
  // enumerates the alternatives, prefer it over a passing mention of one X.
  const category =
    !named.length &&
    supported.find((t) => q.includes("两种" + t.raw) || q.includes("两类" + t.raw));
  const enumerates = (row: Candidate) =>
    category &&
    row.focus.has(category) &&
    (row.body.split(category.raw, 3).length === 3 ||
      /两种|两类|分为|分别为|包括|另一种|另一类/.test(row.body));
  // A shared noun repeated on both sides of a comparison is a constraint.
  // Matching only the contrasting modifiers doesn't identify the subject.
  const repeated =
    answering && comparing && !plan.multiple && !topics.length && !named.length
      ? supported.filter(
          (t) =>
            t.kind === "word" &&
            !classifier.test(t.raw) &&
            t.raw.length >= 2 &&
            q.split(t.raw, 3).length >= 3,
        )
      : [];
  const eligible = rows.filter((row) => {
    if (plan.context.length >= 2 && !plan.context.some((t) => row.focus.has(t))) return false;
    if (repeated.length && !repeated.some((term) => row.focus.has(term))) return false;
    if (singleStudy && row !== primary[0]) return false;
    if (answering && approx && !(comparing && subjects > 1) && !row.body.includes(approx[0])) {
      const nearby = [...row.body.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].some((m) =>
        approx[2] === "多"
          ? +m[1] > percent && +m[1] < percent + 10
          : Math.abs(+m[1] - percent) <= 5,
      );
      if (!nearby) return false;
    }
    // A mention of several version numbers does not measure the difference between them.
    if (
      answering &&
      compareVersions &&
      !/[0-9]\.[0-9]+.{0,30}(?:比|对比|相比|对照|分别|优于|落后|差距|vs)/.test(row.body)
    )
      return false;
    if (!row.matched.size || (anchors.length && !row.focus.size)) return false;
    if (answering && (!row.body || onlySeriesLabel(row, plan))) return false;
    if (!mixed && ai && metrics && !named.length && !row.matched.has(ai)) return false;
    if (!named.length && !comparing && topics.length && !topics.some((t) => row.focus.has(t)))
      return false;
    if (answering && mixed && row.focus.size === 1 && [...row.focus][0].kind === "word")
      return false;
    if (
      answering &&
      comparing &&
      entities.length > 1 &&
      !topics.length &&
      titledNames.size === entities.length &&
      !entities.some((t) => t.pattern.test(row.title)) &&
      entities.filter((t) => row.focus.has(t)).length < 2
    )
      return false;
    if (!comparing && named.some((t) => !row.matched.has(t))) return false;
    if (
      answering &&
      named.length &&
      !comparing &&
      named.some((t) => titledNames.has(t) && !t.pattern.test(row.title))
    )
      return false;
    if (
      (answering || ai) &&
      metrics &&
      !mixed &&
      !terms.some((t) => t.kind === "metric" && row.matched.has(t))
    )
      return false;
    if (
      answering &&
      wants.some((evidence) => !evidence.test(row.body) && !evidence.test(row.title))
    )
      return false;
    // 单个普通词与其他关键内容无交集时宁缺毋滥。
    if (
      answering &&
      !named.length &&
      !comparing &&
      row.focus.size === 1 &&
      anchors.length >= 3 &&
      !enumerates(row) &&
      [...row.focus][0]?.kind === "word" &&
      ![...row.focus][0].pattern.test(row.title)
    )
      return false;
    const event = plan.requiredEvent;
    if (event) {
      // The event and any other constraints must hold in the same quote.
      const prior = row.scope;
      row.scope = (text) => (event(text) ? (prior ? prior(text) : [{ index: 0 }]) : []);
    }
    if (row.scope) {
      if (
        answering &&
        anchors.some((t) => !/^\d+$/.test(t.raw)) &&
        [...row.focus].every((t) => /^\d+$/.test(t.raw))
      )
        return false;
      if (plan.scope?.interval) return attachInterval(row, plan.scope.interval);
      for (const chunk of windows(
        row.doc.text,
        answering ? citationWidth : 110,
        plan.scope?.adjacent,
      )) {
        for (const { index, site } of row.scope(chunk))
          if (!row.groups.has(index)) row.groups.set(index, site);
      }
      if (!row.groups.size) return false;
    }
    return true;
  });
  const pool = plan.item ? measuredRows(eligible, plan.item) : eligible;
  const classified = answering && category && pool.some(enumerates);
  const bestCoverage = pool.reduce((m, r) => Math.max(m, r.focus.size), 0);
  const ranked = pool.filter((row) => {
    if (classified && !enumerates(row)) return false;
    const coverage = row.focus.size / Math.max(1, supported.length);
    row.score *= 0.55 + 0.45 * coverage;
    return !!row.pairedId || comparing || row.focus.size >= Math.ceil(bestCoverage * 0.6);
  });
  if (answering) refine(ranked, plan);
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      b.focus.size - a.focus.size ||
      (a.title < b.title
        ? -1
        : a.title > b.title
          ? 1
          : a.body < b.body
            ? -1
            : a.body > b.body
              ? 1
              : 0),
  );
  return ranked;
}
