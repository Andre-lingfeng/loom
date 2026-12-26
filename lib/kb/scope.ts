import { monetary, priceChecks } from "./search/charges.ts";
import { clean, forHeader, noticePlan, explicitSubjects } from "./search/notices.ts";
export { calendar } from "./search/calendar.ts";
import { measurements, countEvidence } from "./search/measurements.ts";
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
  return {
    count: slots.length,
    adjacent: costs,
    uniqueWithin: slots.map((slot) => slot.cohort),
    forTitle(title: string) {
      const header = clean(title);
      const context = forHeader(header);
      return (text: string) => {
        const body = clean(text);
        const scope = context(body);
        return slots.flatMap(({ fields, cohort, checks, price }, index) => {
          if (!scope.matches(fields) || !checks(header, body) || (price && !price(header, body)))
            return [];
          if (cohort >= 0 && !scope.site) return [];
          return [{ index, site: cohort >= 0 ? scope.site : undefined }];
        });
      };
    },
  };
}
