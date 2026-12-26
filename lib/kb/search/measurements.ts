// Evidence for one unit cannot satisfy a request for another one. These
// tests apply to each requested passage independently in a compound query.
const number = String.raw`(?<![\d.])(?:\d{1,12}(?:\.\d{1,8})?|[零一二三四五六七八九十百千万两半]{1,12})\s*`;
const duration = new RegExp(
  "(?!(?:19|20)\\d{2}\\s*年)" + number + "(?:毫秒|秒|分钟|个?小时|天|周|个月|年)",
);
const physical = new RegExp(
  number +
    "(千克|公斤|毫克|克|毫升|升|毫米|厘米|千米|公里|米|度|吨|斤|kg|ml|mg|cm|km|mm|g\\b|l\\b|m\\b)",
  "gu",
);
export function quantityUnit(text: string) {
  const units = new Set(Array.from(text.matchAll(physical), (m) => m[1]));
  return units.size === 1 ? [...units][0] : undefined;
}
// Resolve the noun next to a physical quantity. Only explicitly linked
// substitutions can contribute a value for a different noun.
export function itemAmount(text: string, item: string) {
  if (!text.includes(item)) return;
  for (const m of text.matchAll(physical)) {
    const before = text.slice(0, m.index).trimEnd();
    const after = text.slice(m.index + m[0].length).trimStart();
    if (after.startsWith(item) || before.endsWith(item)) return { unit: m[1], substitution: false };
    const clause = after.split(/[,，;；。]/u, 1)[0];
    if (/替换|替代|代替/u.test(clause) && clause.includes(item))
      return { unit: m[1], substitution: true };
  }
}
export const classifier = new RegExp(
  "^" + number + "[份张件辆台架袋套本册棵瓶箱封枚名位组批次段条篇个]$",
);
const headcount: [RegExp, RegExp] = [
  /多少人|几个?人|多少位|多少名|几位|几名|多少个?(?:参与者|开发者|成员)/,
  /\d+\s*(?:名|人|位)|[一二三四五六七八九十百千万两]+(?:人|名|位)/,
];
const units: [RegExp, RegExp][] = [
  [/多久|时长/, duration],
  [/多少克|几克/, /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*(?:克|g\b)/],
  [/多少天|几天/, /(?:\d+|[一二三四五六七八九十百两半]+)\s*(?:个工作日|天)/],
  [/多少(?:个)?分钟|几分钟/, /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*分钟/],
  [/多少(?:个)?小时|几小时/, /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*个?小时/],
  [
    /多少(?:公)?斤|多少千克/,
    /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*(?:公斤|千克|斤|kg)/,
  ],
  [/百分之几|多少个百分点/, /\d+(?:\.\d+)?\s*(?:%|个百分点)|百分之[零一二三四五六七八九十百两\d]/],
  headcount,
];
const count = /(?:多少|几)([张份件辆台架袋套本册棵瓶箱封枚])/gu;
const amount = number;
export function measurements(q: string, notice = false) {
  const tests = units.filter(([request]) => request.test(q)).map(([, expectation]) => expectation);
  if (notice) for (const match of q.matchAll(count)) tests.push(new RegExp(amount + match[1], "u"));
  return tests;
}

// A list often has several numbers on one line. Bind a named group to an
// adjacent count, e.g. 八位讲师, 讲师共八位. Do not take a number across
// punctuation or the next noun. Avoid guessing an implicit object.
const counted = /(?:多少|几)([位名张份件辆台架袋套本册棵瓶箱封枚])/gu;
const boundary =
  /[，,。?.、；;！!]|报名|签到|出席|到场|参加|参与|来到|来了|实到|分别|共计|和|与|可以|需要|已经|送|便可|即|奖励|赠送|的|是|有|要|能|可|由|在|被|吗|呢|了|去/;
const before =
  /(?:实到|到场|参加|签到|报名|出席|抵达|的|招募)的?([\p{Script=Han}]{2,8}?)(?:分别|共|一共)?有?$/u;
const joiner = "(?:实际|共计|共|实到|到场|有|为|来了|出席|签到|达|计|约|[:：\\s]){0,5}";
function countChecks(q: string) {
  const checks: ((s: string) => boolean)[] = [];
  for (const m of q.matchAll(counted)) {
    const after = q
      .slice(m.index! + m[0].length)
      .trim()
      .split(boundary, 1)[0];
    const name = after || q.slice(0, m.index).match(before)?.[1];
    if (!name || !/^[\p{Script=Han}]{2,10}$/u.test(name)) continue;
    const unit = /[名位]/.test(m[1]) ? "[位名人]" : m[1];
    const value = amount + unit;
    const left = new RegExp(value + "\\s*$", "u");
    const right = new RegExp("^" + joiner + value, "u");
    checks.push((text) => {
      for (let pos = text.indexOf(name); pos >= 0; pos = text.indexOf(name, pos + name.length)) {
        if (left.test(text.slice(0, pos)) || right.test(text.slice(pos + name.length))) return true;
      }
      return false;
    });
  }
  return checks;
}

// Registration and absence figures are also headcounts. For a request
// about attendance bind the positive attendance event to the count.
const attendance = /实到|签到|到场|出席|实际(?:来|参加)|出勤/;
const absence = /(?:未|没有|尚未|无)(?:能|实际)?(?:实到|到场|签到|出席|出勤)|缺席/;
export function countEvidence(q: string, role?: string) {
  const checks = countChecks(q);

  if (role === "observed" && attendance.test(q) && headcount[0].test(q))
    return (header: string, text: string) =>
      text.split(/[,;。]/u).some((part) => {
        if (absence.test(part) || !headcount[1].test(part)) return false;
        if (!attendance.test(part) && (!attendance.test(header) || /计划|报名|预计/.test(part)))
          return false;
        return checks.every((check) => check(part));
      });
  return (_header: string, text: string) => checks.every((check) => check(text));
}
