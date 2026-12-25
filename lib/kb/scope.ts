import { normalize } from "./retrieval-terms.ts";

// Small, explicit dimensions for Chinese notices. A passage may inherit an
// unambiguous title, never the conditions of another passage in the body.
const place =
  /[\p{Script=Han}a-z0-9]{1,12}?(?:医院|校区|分店|门店|分院|分校|分馆|馆|园区|车站|机场)/gu;
const periods = [
  /(?:19|20)\d\d年/g,
  /第[一二三四]季度/g,
  /寒假|暑假/g,
  /春季|夏季|秋季|冬季/g,
  /工作日|周末|节假日/g,
];
const time = /([01]?\d|2[0-3]):[0-5]\d|[零一二三四五六七八九十两\d]+[点时]/;
const details: [RegExp, RegExp][] = [
  [/几点|开放时间|开门时间|发车时间/, time],
  [/闭馆/, /闭馆|不开放/],
  [/停诊/, /停诊|休诊/],
  [/首班车/, /首班车|首班|首发/],
  [/挂号费|停车费|门票|学费/, /元|免费|免收|￥|¥/],
];
export const calendar = (s: string) =>
  normalize(s)
    .replace(/\s+年/g, "年")
    .replace(
      /(?:第?([1234])季度|(?<![a-z])q([1234])(?![a-z\d]))/g,
      (_, d, q) => "第" + "一二三四"[Number(d ?? q) - 1] + "季度",
    );
const clean = (s: string) => calendar(s).replace(/图书馆/g, "馆");
const distinct = (items: string[]) => [...new Set(items)];
function places(text: string) {
  let s = text;
  for (const p of periods) s = s.replace(p, " ");
  s = s.replace(
    /请告诉我|告诉我|想知道|帮我查一下|请问|查询|请查|对比|比较|分别|以及|期间|哪个|哪家|每个|(?<=[馆院区店校站场])[和与及跟]|[、在的]|(?:开|闭)馆/g,
    " ",
  );
  return distinct(Array.from(s.matchAll(place), (m) => m[0]));
}
const dimensions = (s: string) => [places(s), ...periods.map((p) => distinct(s.match(p) ?? []))];

export function scopeFor(query: string) {
  const q = clean(query);
  const needed = dimensions(q);
  if (!needed.some((d) => d.length)) return;
  // A single varying dimension supports “甲和乙在同一时期” or “甲的两个时期”.
  // Do not guess a pairing when several dimensions vary.
  const varying = needed.filter((d) => d.length > 1);
  const choices = varying[0] ?? [""];
  const requirements = choices.map((choice) => needed.map((d) => (d.length > 1 ? choice : d[0])));
  const checks = details.filter(([pattern]) => pattern.test(q)).map(([, test]) => test);
  const subject = q.match(/挂号费|停车费|门票|学费|阅览室|自习室|停车场/)?.[0];
  return {
    count: choices.length,
    forTitle(title: string) {
      const header = clean(title);
      const inherited = dimensions(header);
      return (text: string) => {
        const body = clean(text);
        if (
          varying.length > 1 ||
          checks.some((test) => !test.test(body)) ||
          (subject && !body.includes(subject) && !header.includes(subject))
        )
          return [];
        const local = dimensions(body);
        return requirements.flatMap((wanted, index) =>
          wanted.every((term, i) => {
            if (!term) return true;
            const values = local[i].length ? local[i] : inherited[i];
            return values.length === 1 && values[0] === term;
          })
            ? [index]
            : [],
        );
      };
    },
  };
}
