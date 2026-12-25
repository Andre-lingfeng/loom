import { locateQuote } from "./evidence.ts";

type Evidence = { source: number; quote: string };
export type Verdict = {
  verdict: "supported" | "opposed" | "insufficient";
  reason: string;
  evidence: Evidence[];
};
type Piece = { text: string; title: string };
const ref = /\[(\d+)\]/g;
const numbers = (text: string) =>
  text
    .normalize("NFKC")
    .replace(ref, "")
    .match(/[+−-]?\d+(?:[.,]\d+)*\s*%?/g)
    ?.map((n) => n.trim().replace(/\s+%/g, "%").replace("−", "-")) ?? [];
const quantities = (text: string) =>
  Array.from(
    text
      .normalize("NFKC")
      .replace(ref, "")
      .matchAll(
        /[+−-]?\d+(?:[.,]\d+)*\s*(?:万|亿|千|百)?(?:个百分点|小时|分钟|毫秒|秒|年|天|美元|人民币|元|人|公里|千米|厘米|米|公斤|千克|克|倍|次|%)/g,
      ),
    (m) => m[0].replace(/\s+/g, "").replace("−", "-"),
  );
const polarity = (text: string) => [
  /不得|无法|不能|并非|没有|未能|不支持|不允许|未通过|未发现|不合格|\b(?:not|never|no)\b/i.test(
    text,
  ),
  /减少|下降|降低|缩短|节省|更少|更快|变快/.test(text),
  /增加|上升|提高|延长|更多|更慢|变慢/.test(text),
];
export function warning(sentence: string, texts: string[]) {
  if (!texts.length) return "这句话没有标明出处";
  const source = texts.join("\n");
  const values = new Set(numbers(source));
  const absent = [...new Set(numbers(sentence).filter((n) => !values.has(n)))];
  if (absent.length) return "引文中未找到数字 " + absent.join("、");
  const units = new Set(quantities(source));
  if (quantities(sentence).some((value) => !units.has(value))) return "请核对数字单位或数量级";
  const a = polarity(sentence),
    b = polarity(source);
  if (a[0] !== b[0] || (a[1] && !b[1] && b[2]) || (a[2] && !b[2] && b[1]))
    return "请核对否定词或变化方向";
  if (
    /所有|全部|必然|一律|普遍|总是/.test(sentence) &&
    !/所有|全部|必然|一律|普遍|总是/.test(source)
  )
    return "请核对结论是否扩大了范围";
  return "";
}

export function claimRows(text: string, sources: Piece[]) {
  // A reference after punctuation belongs to the preceding sentence.
  const rows: string[] = [];
  for (const line of text.split(/\n+/)) {
    const parts =
      line.match(/(?:[^。！？!?；;.]|\.(?=\d))+[。！？!?；;.]*[ \t]*(?:\[\d+\][ \t]*)*/gu) ?? [];
    for (const part of parts) if (part.trim()) rows.push(part.trim());
  }
  return rows.flatMap((line) => {
    const ids = [...new Set(Array.from(line.matchAll(ref), (m) => Number(m[1]) - 1))];
    const sentence = line.replace(ref, "").trim();
    if (!sentence) return [];
    const indices = ids.filter((i) => sources[i]);
    return [
      {
        sentence,
        indices,
        flag: warning(
          sentence,
          indices.map((i) => sources[i].text),
        ),
      },
    ];
  });
}

// Apply the same checks at both ends. A found quotation establishes provenance
// only. Users should still judge whether the quoted words entail the statement.
export function verifyClaim(statement: string, sources: Piece[], data: unknown): Verdict {
  const error = new Error("模型未提供可唯一定位的原话或格式有误，无法核查。");
  if (!data || typeof data !== "object") throw error;
  const { verdict, reason, evidence } = data as Verdict;
  if (
    !["supported", "opposed", "insufficient"].includes(verdict) ||
    typeof reason !== "string" ||
    !reason.trim() ||
    !Array.isArray(evidence) ||
    evidence.length > 8
  )
    throw error;
  const quotes = evidence.map((item) => {
    if (!Number.isSafeInteger(item?.source) || !sources[item.source - 1]) throw error;
    const q = locateQuote(sources[item.source - 1].text, item.quote, 900);
    if (!q) throw error;
    return { source: item.source, quote: q.quote };
  });
  if (verdict !== "insufficient" && !quotes.length) throw error;
  if (verdict === "supported") {
    const flag = warning(
      statement,
      quotes.map((e) => e.quote),
    );
    if (flag)
      return {
        verdict: "insufficient",
        reason: flag + "，暂不采纳模型的支持判断。",
        evidence: quotes,
      };
  }
  return { verdict, reason: reason.trim().slice(0, 240), evidence: quotes };
}
