import type { Term } from "../retrieval-terms.ts";

// Money questions often share an organization, event and currency. Identify
// what changed hands, in which direction, and on which basis before ranking.
const money =
  /(?:\d|[一二三四五六七八九十百千万两])\s*(?:元|美元|美金|欧元|块钱|人民币)|[¥$€￥]|免费|免收|免押金|无需(?:支付|缴纳)?押金/u;
const category =
  /押金|保证金|定金|违约金|赔偿金|租金|学费|停车费|挂号费|报名费|门票|订阅费|收入|营业额/;
const ask =
  /多少(?:[元钱]|[\p{Script=Han}]{1,4}费)|几元|几块钱|金额|价格|价钱|报价|定价|月费|费用|收费|单价|资费|售价|月租|贵不贵/u;
const basis =
  /每(?:小时|分钟|个月|公斤|千克|千米|公里|平方米|[年天月人件台米斤块张份辆套册袋本箱瓶])/;
const action = /购入|购买|采购|借用|租用|租借|租赁|支付|买|租(?!金)/g;
const end =
  /[?。;,的]|每|分别|实际|结算|单价|总价|报价|价钱|费用|花费|价格|支付|[两二三]笔|各(?:花|付|买|用)|花了|多少|需要|用了|实付|一共|共计/;
const paid =
  /实付|已付|已[^。；,]{0,12}支付|实际(?:付款|支付|付|支出|花)|已支出|结算(?:了|为|金额|价)|花了|支付了/;
const received = /到账|入账|拿到|收到|实收|领到/;
const initial = /报价|标价|开价|原价/;
const negated = /(?:未|并未|尚未|无|没有)(?:实际)?(?:支付|付款|结算|到账|收到|实收|报价|实付)/;
// In account notes Chinese amounts are often colloquial. Require a
// payment cue and a number boundary: "花了三百小时" is not a price.
export const payment =
  /(?:花了?|实付|支出|结算为?|买成|卖了|(?:挂牌|标价|挂价|挂|原价|开价|卖价|成交价|报价)(?:为|是|了)?|预算.{0,4}(?:是|为|定))\s*[一二三四五六七八九十百千万零两\d]{1,12}(?=[,。;!?]|$)|[零一二三四五六七八九十百千万两\d]{1,12}块(?:钱|[零一二三四五六七八九\d](?:毛|角)?(?=[,。;!?]|$)|(?=[,。;!?]|$))/u;
export const monetary = (q: string) => {
  // A question about splitting a bill or a settlement ratio may have no price.
  if (
    /费用(?:怎么|如何)(?:分|摊|算谁)|(?:售价|标价|总价|成本)的(?:多少|几成)|(?:单价|价格|每[份套袋件本])(?:贵|便宜|涨|降)了?多少/.test(
      q,
    ) &&
    !/多少钱|几元|多少元/.test(q)
  )
    return false;
  if (
    /报价单?.{0,6}(?:有效|作废|失效|生效|过期|沿用)|哪些费用(?:另算|单算|包含|不含)/.test(q) &&
    !/多少钱|几元|多少元|报价(?:是|为)?多少/.test(q)
  )
    return false;
  const kind = q.match(category)?.[0];
  if (!kind || kind === "收入" || kind === "营业额")
    return ask.test(q) || /(?:收入|营业额)(?:是|为|有|共|合计)?多少/.test(q);
  return true;
};

function purchasedItems(q: string) {
  const split = q.split(action);
  if (split.length === 1) return [];
  // Object after a buying/renting verb, up to the next indicator of price
  // or clause boundary. Do not treat an unbounded phrase as an object.
  return [
    ...new Set(
      split.slice(1).flatMap((part) => {
        const subject = part
          .split(end, 1)[0]
          .replace(/(?:和|与|、)$/, "")
          .trim();
        if (subject === part) return [];
        return subject
          .split(/[和与、]/)
          .filter((name) => /^[\p{Script=Han}a-z0-9]{2,12}$/u.test(name));
      }),
    ),
  ];
}

export function priceChecks(q: string, anchors: Term[]) {
  const kind =
    q.match(/的([\p{Script=Han}]{1,6}?(?:收入|营业额))/u)?.[1] ??
    q.match(category)?.[0] ??
    q.match(/多少([\p{Script=Han}]{1,4}费)/u)?.[1];
  const unit = q.match(basis)?.[0];
  const amount = /多少|几元|几块钱|金额|价格|价钱|报价|收费标准|费用标准|定价|月费|单价/.test(q);
  const credit = received.test(q);
  const purchases = purchasedItems(q);
  const debit =
    paid.test(q) || /结算|实际[花付]/.test(q) || (credit && /支付|支出|付清|开销/.test(q));
  const quote = initial.test(q);
  const recipient = q.match(
    /(?:收到|拿到|领到)的?([\p{Script=Han}]{2,12}?)(?=是|有|够|能否|是否|金额|多少)/u,
  )?.[1];
  const terms = anchors.filter(
    (t) =>
      q.includes(t.raw) &&
      !t.pattern.test("价格") &&
      t.raw !== kind &&
      !/^(?:借用|领用|购买|租赁|租用|租借|申请|交纳|缴纳|支付|收取|金额|费用|每月|每年|每次|每小时|\d+)$/.test(
        t.raw,
      ),
  );
  const targets: { item?: string; operation?: RegExp }[] = [];
  if (credit) targets.push({ item: recipient, operation: received });
  if (!credit || debit) {
    const operation = quote ? initial : debit ? paid : undefined;
    if (purchases.length) for (const item of purchases) targets.push({ item, operation });
    else targets.push({ operation });
  }
  return targets.map(({ item, operation }) => (title: string, text: string) => {
    const parts = text.split(/[。！？；\n]/u).filter(Boolean);
    const body = parts.at(-1) ?? "";
    const has = (s: string) => body.includes(s) || title.includes(s);
    if (kind && !has(kind)) return false;
    const cash = (part: string) => (amount || debit) && payment.test(part);
    const claims = body.split(/[,;、]/u).filter((part) => money.test(part) || cash(part));
    const quotedList =
      operation === initial && initial.test(body) && !paid.test(body) && claims.length > 1;
    if (amount || operation) {
      const applies = claims.some((part) => {
        const local = (name: string) => part.includes(name) || title.includes(name);
        if (kind && !local(kind)) return false;
        if (unit && !local(unit) && !part.includes("元/" + unit.slice(1))) return false;
        if (
          unit &&
          !/差|贵|便宜|节省|优惠/.test(q) &&
          /便宜|便宜了|省了|贵了?|优惠|降了/.test(part)
        )
          return false;
        const recordedTotal =
          operation === paid &&
          cash(part) &&
          /一共|总计|合计/.test(part) &&
          /购买|采购|开支|账单|花费|支出/.test(title);
        if (
          operation &&
          ((!operation.test(part) && !recordedTotal && !quotedList) || negated.test(part))
        )
          return false;
        return !item || claims.length === 1 || local(item);
      });
      if (!applies) return false;
    }
    if (!kind && !claims.length && !monetary(body) && !monetary(title)) return false;
    // A prior quote can identify the object of a later settlement. Keep
    // both statements verbatim, and never pair two separate payments.
    if (parts.length > 1) {
      return (
        parts.length === 2 &&
        !!item &&
        !has(item) &&
        parts[0].includes(item) &&
        operation === paid &&
        !paid.test(parts[0]) &&
        /折扣|优惠|归还|结算|最后|最终|实付/.test(body)
      );
    }
    if (item) return has(item);
    return (
      (!terms.length && !!kind) || terms.some((t) => t.pattern.test(body) || t.pattern.test(title))
    );
  });
}
