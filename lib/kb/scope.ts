import { monetary, priceChecks } from "./search/charges.ts";
import { clean, forHeader, noticePlan, explicitSubjects } from "./search/notices.ts";
export { calendar } from "./search/calendar.ts";
import { calendarEntries } from "./search/calendar.ts";
import { measurements, countEvidence, quantityUnit } from "./search/measurements.ts";
import type { Term } from "./retrieval-terms.ts";

const time = /([01]?\d|2[0-3]):[0-5]\d|[零一二三四五六七八九十两\d]+[点时]/;
const details: [RegExp, RegExp][] = [
  [/几点|开放时间|开门时间|发车时间/, time],
  [/闭馆/, /闭馆|不开放/],
  [/停诊/, /停诊|休诊/],
  [/首班车/, /首班车|首班|首发/],
  [/挂号费|停车费|门票|学费/, /元|免费|免收|￥|¥/],
];

function evidenceFor(q: string, anchors?: Term[], role?: string) {
  const objects = anchors ? explicitSubjects(q) : [];
  const checks = [
    ...(anchors ? measurements(q, true) : []),
    ...details.filter(([pattern]) => pattern.test(q)).map(([, test]) => test),
  ];
  const counts = anchors && countEvidence(q, role);
  const subject = q.match(/挂号费|停车费|门票|学费|阅览室|自习室|停车场/)?.[0];
  if (subject) objects.push(subject);
  return (header: string, body: string) =>
    objects.every((item) => body.includes(item) || header.includes(item)) &&
    checks.every((test) => test.test(body)) &&
    (!counts || counts(header, body));
}
// In a comparison over an interval, dates label columns, not subjects.
// Require an explicit pair of independent terms adjacent to a conjunction.
function intervalSubjects(q: string, anchors: Term[] | undefined) {
  if (!anchors || !/\d+日\s*(?:到|至)\s*(?:\d+月)?\d+日/.test(q) || !/多少|变化|差/.test(q)) return;
  for (const { index } of q.matchAll(/[和与、]/gu)) {
    const left = anchors.find((t) => t.kind === "word" && q.slice(0, index).endsWith(t.raw));
    const right = anchors.find((t) => t.kind === "word" && q.startsWith(t.raw, index + 1));
    if (left && right && left !== right) return [left, right];
  }
}

export function scopeFor(query: string, anchors?: Term[]) {
  const q = clean(query);
  const costs = !!anchors && monetary(q);
  const plan = noticePlan(q) ?? (costs ? [{ fields: {}, clause: q, cohort: -1 }] : undefined);
  if (!plan) return;
  const slots = plan.flatMap(({ fields, clause, cohort }) => {
    const checks = evidenceFor(clause, anchors, fields.role);
    const prices = anchors && monetary(clause) ? priceChecks(clause, anchors) : [undefined];
    return prices.map((price) => ({ fields, cohort, checks, price }));
  });
  const interval =
    slots.length === 2 && slots.every((s) => s.fields.day && !s.price)
      ? intervalSubjects(q, anchors)
      : undefined;
  return {
    interval,
    count: slots.length,
    adjacent: costs,
    uniqueWithin: slots.map((slot) => slot.cohort),
    forTitle(title: string) {
      const header = clean(title);
      const context = forHeader(header);
      return (text: string) => {
        const body = clean(text);
        const parts = costs ? [body] : calendarEntries(body);
        const statement = parts.length > 1 ? context(body) : undefined;
        return parts.flatMap((part) => {
          const unit = interval ? quantityUnit(part) : undefined;
          if (interval && !unit) return [];
          const scope = context(part);
          return slots.flatMap(({ fields, cohort, checks, price }, index) => {
            if (statement && !statement.compatible(fields)) return [];
            if (!scope.matches(fields) || !checks(header, part) || (price && !price(header, part)))
              return [];
            if (cohort >= 0 && !scope.site) return [];
            return [{ index, site: cohort >= 0 ? scope.site : undefined, unit }];
          });
        });
      };
    },
  };
}
