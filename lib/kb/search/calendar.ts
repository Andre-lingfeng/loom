import { normalize } from "../retrieval-terms.ts";

// Parse a bounded number only next to a supported calendar/ordinal marker.
// In particular, versions, prices, percentages and item counts stay intact.
const digits = "零一二三四五六七八九";
function smallNumber(token: string) {
  if (/^\d+$/.test(token)) return Number(token);
  const [tens, ones] = token.split("十");
  if (ones === undefined) return digits.indexOf(tens);
  return (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
}
const numeral = "(?:[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])";
const component = new RegExp(
  "(?<![\\d一二三四五六七八九十])(" +
    numeral +
    "|\\d{1,2})\\s*(月|日|号(?!楼|线|站|门|桌|柜|车|房|桥|包|箱|机|仓|艇|船|牌|单元|泊位|车道|柜台|窗口|场地|跑道|通道|工具))",
  "g",
);
const ordinal = new RegExp("第\\s*(" + numeral + "|\\d{1,2})\\s*([场轮期届批])", "g");
export function calendar(text: string) {
  return normalize(text)
    .replace(/(?:二[〇零一二三四五六七八九]{3})(?=\s*年)/gu, (t) =>
      Array.from(t, (x) => Math.max(0, digits.indexOf(x))).join(""),
    )
    .replace(/\s+年/g, "年")
    .replace(/(?<!\d)((?:19|20)\d{2})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/g, "$1年$2月$3日")
    .replace(component, (raw: string, token: string, unit: string) => {
      const n = smallNumber(token);
      if (n < 1 || n > (unit === "月" ? 12 : 31)) return raw;
      return n + (unit === "号" ? "日" : unit);
    })
    .replace(
      /(?:第?([1234])季度|(?<![a-z])q([1234])(?![a-z\d]))/g,
      (_, d, q) => "第" + digits[Number(d ?? q)] + "季度",
    )
    .replace(/首([场轮期届批])/g, "第一$1")
    .replace(ordinal, (raw: string, token: string, unit: string) => {
      const n = smallNumber(token);
      return n < 1 || n > 99 ? raw : "第" + (n <= 9 ? digits[n] : String(n)) + unit;
    });
}
export const periods = {
  year: /(?:19|20)\d\d年/g,
  month: /(?<!\d)(?:1[0-2]|[1-9])月|年末/g,
  day: /(?<!\d)(?:3[01]|[12]\d|[1-9])日(?!期|志|记|前|后)/g,
  quarter: /第[一二三四]季度/g,
  vacation: /寒假|暑假/g,
  season: /春季|夏季|秋季|冬季/g,
  schedule: /工作日|周末|节假日/g,
  session: /第[一二三四五六七八九\d]{1,2}[场轮期届批]/g,
};

// When a sentence enumerates different appointments, each value must be
// justified by its own clause. Leave shared or ambiguous lists unsplit.
export function calendarEntries(text: string) {
  if (!text.includes(",") || /[。!?].+/.test(text)) return [text];
  for (const field of [periods.session, periods.day, periods.month, periods.year]) {
    const values = new Set(text.match(field));
    if (values.size < 2) continue;
    const entries = text.split(",").filter((part) => part.match(field));
    if (entries.length === values.size && entries.every((part) => part.match(field)?.length === 1))
      return entries;
  }
  return [text];
}
