import { clean, forHeader, noticePlan, explicitSubjects } from "./search/notices.ts";
export { calendar } from "./search/notices.ts";
import type { Term } from "./retrieval-terms.ts";

const time = /([01]?\d|2[0-3]):[0-5]\d|[零一二三四五六七八九十两\d]+[点时]/;
const details: [RegExp, RegExp][] = [
  [/几点|开放时间|开门时间|发车时间/, time],
  [/闭馆/, /闭馆|不开放/],
  [/停诊/, /停诊|休诊/],
  [/首班车/, /首班车|首班|首发/],
  [/挂号费|停车费|门票|学费/, /元|免费|免收|￥|¥/],
];

// A currency unit or the verb "borrow" alone never identifies a charge.
// Match the item and fee category in the same passage or its heading.
function chargeFor(q: string, anchors: Term[]) {
  const kind = q.match(
    /押金|保证金|定金|违约金|赔偿金|租金|学费|停车费|挂号费|报名费|门票|订阅费/,
  )?.[0];
  if (!kind && !anchors.some((t) => t.kind === "topic" && t.pattern.test("价格"))) return;
  const items = anchors.filter(
    (t) =>
      !t.pattern.test("价格") &&
      t.raw !== kind &&
      !/^(?:借用|领用|购买|租赁|租用|租借|申请|交纳|缴纳|支付|收取|金额|费用|每月|每年|每次|每小时|\d+)$/.test(
        t.raw,
      ),
  );
  const amount = /多少|几元|几块|金额|价格|价钱|报价|收费标准|费用标准|定价|月费|单价/.test(q);
  return (title: string, body: string) => {
    if (kind && !body.includes(kind) && !title.includes(kind)) return false;
    if (
      amount &&
      !/(?:\d|[一二三四五六七八九十百千万两])\s*(?:元|美元|美金|欧元|块|人民币)|[¥$€￥]|免费|免收|免押金|无需(?:支付|缴纳)?押金/u.test(
        body,
      )
    )
      return false;
    return (
      (!items.length && !!kind) || items.some((t) => t.pattern.test(body) || t.pattern.test(title))
    );
  };
}

export function scopeFor(query: string, evidence?: { anchors: Term[]; units: RegExp[] }) {
  const q = clean(query);
  const charge = evidence && chargeFor(q, evidence.anchors);
  const plan = noticePlan(q) ?? (charge ? { slots: [{}], uniqueWithin: [-1] } : undefined);
  if (!plan) return;
  const { slots, uniqueWithin } = plan;
  const objects = evidence ? explicitSubjects(q) : [];
  const checks = [
    ...(evidence?.units ?? []),
    ...details.filter(([pattern]) => pattern.test(q)).map(([, test]) => test),
  ];
  const subject = q.match(/挂号费|停车费|门票|学费|阅览室|自习室|停车场/)?.[0];
  return {
    count: slots.length,
    uniqueWithin,
    forTitle(title: string) {
      const header = clean(title);
      const context = forHeader(header);
      return (text: string) => {
        const body = clean(text);
        if (
          objects.some((item) => !body.includes(item) && !header.includes(item)) ||
          (charge && !charge(header, body)) ||
          checks.some((test) => !test.test(body)) ||
          (subject && !body.includes(subject) && !header.includes(subject))
        )
          return [];
        const scope = context(body);
        return slots.flatMap((slot, index) => {
          if (!scope.matches(slot)) return [];
          if (uniqueWithin[index] >= 0 && !scope.site) return [];
          return [{ index, site: uniqueWithin[index] >= 0 ? scope.site : undefined }];
        });
      };
    },
  };
}
