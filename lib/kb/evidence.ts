import type { RelationKind } from "./graph.ts";

export const relationLimit = 24;
export const excerpt = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .slice(0, 520)
    .replace(/[\uD800-\uDBFF]$/u, "");

export const scopeKeys = ["population", "task", "metric", "period"] as const;
export type Scope = Record<(typeof scopeKeys)[number], "same" | "different" | "unknown">;
export function scopeOf(row: Record<string, unknown>): Scope {
  return Object.fromEntries(
    scopeKeys.map((k) => [k, row[k] === "same" || row[k] === "different" ? row[k] : "unknown"]),
  ) as Scope;
}

// An exact substring can still silently turn 不合格 into 合格 or 112 into 12.
// Reject ambiguous passages and obvious clipped boundaries. This checks location, not truth.
export function locateQuote(text: string, value: unknown, limit = 520) {
  if (typeof value !== "string") return;
  const q = value.trim().replace(/\s+/g, " ");
  const src = text.replace(/\s+/g, " ").slice(0, limit);
  const start = src.indexOf(q),
    end = start + q.length;
  if (q.length < 4 || q.length > 120 || start < 0 || src.indexOf(q, start + 1) >= 0) return;
  const before = src.slice(0, start),
    after = src.slice(end);
  if (
    /(?:不|非|没|未|无|没有|并非|不是|不能|从未|不得|无法|不可|禁止|\bno|\bnot|\bnever|n't)\s*$/i.test(
      before,
    )
  )
    return;
  if (/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(q)) return;
  if (
    (/^[0-9]/.test(q) && /(?:[0-9+−-]|[0-9][.,])$/.test(before)) ||
    (/[0-9]$/.test(q) && /^(?:[0-9%％]|[.,][0-9])/.test(after))
  )
    return;
  if ((/[a-z]$/i.test(before) && /^[a-z]/i.test(q)) || (/[a-z]$/i.test(q) && /^[a-z]/i.test(after)))
    return;
  return { quote: q, start, end };
}

export function pairedEvidence(
  left: string,
  right: string,
  a: unknown,
  b: unknown,
): [string, string] | undefined {
  const x = locateQuote(left, a),
    y = locateQuote(right, b);
  return x && y ? [x.quote, y.quote] : undefined;
}

// Never forward a generated paraphrase as an explanation for a conflict.
// The two verbatim excerpts carry the numbers and negations.
export const conflictHint = "模型提示两处说法可能冲突，请对照双方原文核实条件和结论。";
export function verifyRelation(
  kind: RelationKind,
  row: Record<string, unknown>,
  left: string,
  right: string,
): { kind: RelationKind; reason: string; evidence?: [string, string]; scope?: Scope } {
  const reason = typeof row.reason === "string" ? row.reason.trim().slice(0, 80) : "";
  const evidence = pairedEvidence(left, right, row.quoteA, row.quoteB);
  const scope = scopeOf(row);
  const details = {
    ...(evidence ? { evidence } : {}),
    ...(scopeKeys.some((k) => k in row) || kind === "contradicts" ? { scope } : {}),
  };
  if (kind !== "contradicts") return { kind, reason, ...details };
  if (scopeKeys.some((k) => scope[k] !== "same")) {
    return {
      kind: "related",
      ...details,
      reason: scopeKeys.some((k) => scope[k] === "different")
        ? "适用条件不同，请分别核对研究范围"
        : "适用条件不明确，暂不判定矛盾",
    };
  }
  if (!evidence || evidence[0] === evidence[1] || !reason)
    return { kind: "related", scope, reason: "双方摘录无法唯一核对，请回到原文判断。" };
  return { kind, reason: conflictHint, evidence, scope };
}

// 只能核对引用编号及分区格式，不能自动证明结论为真。
export function splitAnswer(raw: string, count: number) {
  const parts = raw.trim().match(/^【库中依据】([\s\S]*?)【库外补充】([\s\S]*)$/);
  if (!parts || /【库中依据】|【库外补充】/.test(parts[1] + parts[2])) {
    throw new Error("模型没有明确区分库内外信息，已保留本地检索结果");
  }
  const grounded = parts[1].trim();
  const extra = parts[2].trim();
  const none = (text: string) => !text || /^无[。.]?$/.test(text);
  if (/\[\d+\]/.test(extra)) throw new Error("库外补充混入了素材编号，请重试");
  if (!none(grounded)) {
    validateCitations(grounded, count);
  }
  // An explicit “无” in both sections is a valid abstention. Empty markup is not.
  if (none(grounded) && none(extra) && (!grounded || !extra))
    throw new Error("模型没有给出可用回答");
  return { grounded: none(grounded) ? "" : grounded, extra: none(extra) ? "" : extra };
}

export function validateCitations(text: string, count: number) {
  const paragraphs = text.split(/\n+/).filter((line) => line.trim());
  for (const paragraph of paragraphs) {
    const refs = Array.from(paragraph.matchAll(/\[(\d+)\]/g), (match) => Number(match[1]));
    if (!refs.length || refs.some((n) => n < 1 || n > count)) {
      throw new Error("模型综述缺少有效引用，已保留本地检索结果");
    }
  }
}
