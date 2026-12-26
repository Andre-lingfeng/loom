import { checkStatement, warning } from "./claim-checks.ts";
import { locateQuote } from "./evidence.ts";

export { warning };

type Evidence = { source: number; quote: string };
export type Verdict = {
  verdict: "supported" | "opposed" | "insufficient";
  reason: string;
  evidence: Evidence[];
};
type Piece = { text: string; title: string };
const ref = /\[(\d+)\]/g;
export function claimRows(text: string, sources: Piece[]) {
  // Use the first reference position on each line to distinguish
  // "[1] A. [2] B." from "A. [1] B. [2]". Do not inherit citations
  // across lines, or between separately checkable clauses.
  const rows: string[] = [];
  for (const line of text.split(/\n+/)) {
    const prefix = /^\s*(?:[-*•]\s*)?\[\d+\]/u.test(line);
    const pattern = prefix
      ? /(?:[^。！？!?；;.]|\.(?=\d))+[。！？!?；;.]*/gu
      : /(?:[^。！？!?；;.]|\.(?=\d))+[。！？!?；;.]*[ \t]*(?:\[\d+\][ \t]*)*/gu;
    const start = rows.length;
    for (const match of line.matchAll(pattern)) {
      const part = match[0].trim();
      if (!part) continue;
      if (rows.length > start && /^(?:\[\d+\]\s*)+$/u.test(part)) {
        rows[rows.length - 1] += part;
      } else {
        rows.push(part);
      }
    }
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
        ...checkStatement(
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
