import { calendar, periods } from "./calendar.ts";
export const clean = (text: string) =>
  calendar(text)
    .replace(/图书馆/g, "馆")
    .replace(/年底/g, "年末");
const patterns = {
  ...periods,
  zone: /(?:东北|西北|东南|西南|[东西南北中甲乙丙丁a-z])区(?!分|别|域|间|块)/g,
};
const facility =
  /医院|校区|分店|门店|分院|分校|分馆|馆|园区|车站|机场|食堂|餐厅|工坊|车间|实验室|工作室/gu;
const organization = /协会|研究所|合作社|俱乐部|基金会|社团|[剧乐舞]团|社(?!会|区|交|保|科|团)/gu;
const domain = new RegExp(facility.source + "|" + organization.source, "gu");
const displayName = new RegExp("[\\p{Script=Han}a-z0-9]{1,12}?(?:" + facility.source + ")", "gu");
const issuerName = new RegExp(
  "[\\p{Script=Han}a-z0-9]{1,12}?(?:" + organization.source + ")",
  "gu",
);
const quantity = new RegExp("([两二三])(?:家|个|间|所|座|处)(?:" + domain.source + ")", "u");
const jointName = new RegExp(
  "([\\p{Script=Han}a-z0-9]{1,12}?)[和与、]([\\p{Script=Han}a-z0-9]{1,12}?)[两二](?:家|个|间|所|座|处)(" +
    domain.source +
    ")",
  "gu",
);
const planned = /预算|规划|计划(?:支出|招|安排|在)|目标|控制在|拟支出|报名上限|名额/;
const observed =
  /实付|已付|支付了|已支付|实际(?:支付|付|支出|花费|测量)|实测|测得|称得|称重结果|已支出|结算|实到|签到|到场|实有|实际(?:来|到|出席)|出勤/;
const distinct = (values: string[]) => [...new Set(values)];
const keys = <T extends object>(value: T) => Object.keys(value) as (keyof T)[];
function dimensions(text: string) {
  let s = text;
  const values = {} as Record<keyof typeof patterns, string[]>;
  for (const key of keys(patterns)) {
    const pattern = patterns[key];
    values[key] = distinct(text.match(pattern) ?? []);
    s = s.replace(pattern, " ");
  }
  // Shared suffixes in explicit enumerations, e.g. 甲和乙两家门店.
  // Bare 和 by itself can be part of a name.
  s = s
    .replace(/(?:^|\s)(?:起|按|关于|请(?!问|查|告诉)|来自|由|向)(?=[\p{Script=Han}])/gu, " ")
    .replace(
      /请告诉我|告诉我|想知道|帮我查一下|请问|查询|请查|对比|比较|分别|以及|列出|说明|标明|期间|哪个|哪家|每个|(?<=[馆院区店校站场堂厅坊间室社会所团部])[和与及跟]|[、在的把给]|(?:开|闭)馆/g,
      " ",
    )
    .replace(jointName, (_, a: string, b: string, kind: string) =>
      [a, b].map((x) => (x.endsWith(kind) ? x : x + kind)).join(" "),
    )
    .replace(/[两二三](?:家|个|间|所|座|处)/g, " ");
  // An organization and a venue may co-occur in the same assertion.
  const issuer = distinct(s.match(issuerName) ?? []);
  s = s.replace(issuerName, " ");
  const place = distinct(s.match(displayName) ?? []);
  const kind = distinct(s.match(facility) ?? []);
  const positive = text.replace(
    /(?:尚无|没有|未见|并无|暂无|尚未|未|无)(?:相关|公布|提供)?(?:实付|支付|实测|测得|预算|目标|结算)/g,
    "",
  );
  const role = [];
  if (planned.test(positive)) role.push("planned");
  if (observed.test(positive)) role.push("observed");
  if (!role.length && positive !== text) role.push("negated");
  return { ...values, kind, place, issuer, role };
}
type Fields = ReturnType<typeof dimensions>;
type Field = keyof Fields;
type Slot = Partial<Record<Field, string>>;
const qualified = (fields: Fields) =>
  keys(fields).some((k) => k !== "role" && k !== "kind" && fields[k].length);

// Link only unambiguous alternatives. A list of locations and a separate
// list of months without an explicit pairing is not a sequence of pairs.
function alternatives(q: string, fields: Fields) {
  const varying = keys(fields).filter((k) => fields[k].length > 1);
  const primary = varying[0];
  const count = primary ? fields[primary].length : 1;
  if (count > 3) return [];
  const choices =
    varying.length > 1
      ? q
          .split(/[,;]|和|与|、|以及/)
          .map(dimensions)
          .filter((f) => varying.some((k) => f[k].length))
      : [];
  if (
    varying.length > 1 &&
    (choices.length !== count ||
      varying.some(
        (k) =>
          distinct(choices.flatMap((f) => f[k])).length !== count ||
          choices.some((f) => f[k].length !== 1),
      ))
  )
    return [];
  const slots: Slot[] = [];
  for (let n = 0; n < count; n++) {
    const slot: Slot = {};
    for (const key of keys(fields)) {
      if (!fields[key].length) continue;
      slot[key] =
        fields[key].length === 1 ? fields[key][0] : (choices[n]?.[key][0] ?? fields[key][n]);
    }
    // "2024 年和 2025 年 3 月起" does not assign March to both versions.
    if (
      fields.year.length > 1 &&
      fields.month.length === 1 &&
      /\d{4}年\s*\d{1,2}月/.test(q) &&
      !q.replace(/\s+/g, "").includes(slot.year! + slot.month!)
    )
      delete slot.month;
    slots.push(slot);
  }
  return slots;
}

// Only require a literal object when its boundaries are explicit. In
// particular, spotting a shared date and "consumables" does not identify
// the equipment. Keep unmarked prose on the regular lexical scoring path.
export function explicitSubjects(q: string) {
  let s = q.replace(domain, " ");
  for (const pattern of Object.values(patterns)) s = s.replace(pattern, " ");
  s = s.replace(/[起的]/g, " ").replace(/(?:借用?|租用?|购买)了?(?:哪些|什么)/gu, " ");
  const forms = [
    /(?:借用|租用|申领|购置|购买|借)([\p{Script=Han}a-z0-9]{1,8}?[机仪车器])/gu,
    /(?:^|[,;\s])([\p{Script=Han}a-z0-9]{2,10}?)(?=耗材|配件)/gu,
  ];
  return distinct(forms.flatMap((form) => Array.from(s.matchAll(form), (m) => m[1]))).filter(
    (name) => !/[和与及]$|哪[个类些]/.test(name),
  );
}
export function noticePlan(q: string) {
  const fields = dimensions(q);
  if (
    !qualified(fields) &&
    !quantity.test(q) &&
    !(fields.role.length && fields.kind.length) &&
    !/预算|实付|已付/.test(q)
  )
    return;
  const parts = q.split(/[,;]\s*(?:并且|并|同时|另(?:外)?|还要|再)/);
  const groups =
    parts.length > 1 && parts.every((part) => qualified(dimensions(part))) ? parts : [q];
  const slots: { fields: Slot; clause: string; cohort: number }[] = [];
  for (const [group, part] of groups.entries()) {
    const f = groups.length === 1 ? fields : dimensions(part);
    const requested = part.match(quantity)?.[1];
    const count = requested === "三" ? 3 : requested ? 2 : 1;
    const choices = alternatives(part, f);
    if (!choices.length || (count > 1 && choices.length > 1 && choices.length !== count)) return [];
    for (let n = 0; n < Math.max(choices.length, count); n++) {
      slots.push({
        fields: choices[n] ?? choices[0],
        clause: part,
        cohort: count > 1 ? group : -1,
      });
    }
  }
  return slots;
}

// A date or place in the body overrides the title. Never inherit it from
// another sentence in the body. "Year end" can retrieve the last month, but
// a document saying only "year end" is not precise evidence for December.
export function forHeader(title: string) {
  const inherited = dimensions(title);
  return (text: string) => {
    const local = dimensions(text);
    const get = (key: Field) => (local[key].length ? local[key] : inherited[key]);
    const agrees = (k: Field, value: string, wanted?: string) =>
      value === wanted || (k === "month" && wanted === "年末" && value === "12月");
    return {
      // A split-off clause may omit a field that the full statement has
      // already overridden. A stale title must not supply that field again.
      compatible: (slot: Slot) =>
        keys(slot).every((k) => local[k].length !== 1 || agrees(k, local[k][0], slot[k])),
      matches: (slot: Slot) =>
        keys(slot).every((k) => {
          const values = get(k);
          return values.length === 1 && agrees(k, values[0], slot[k]);
        }),
      site:
        get("place").length > 1 || get("zone").length > 1 || get("issuer").length > 1
          ? undefined
          : [...get("zone"), ...get("place"), ...get("issuer")].join(""),
    };
  };
}
