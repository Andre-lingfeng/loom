import type { RelationKind } from "./graph.ts";

export const excerpt = (text: string) => text.replace(/\s+/g, " ").slice(0, 520);

// 范围仍由模型判断。服务端仅校验模型是否明确比对条件、两段引文是否确实存在。
export function verifyRelation(
  kind: RelationKind,
  row: Record<string, unknown>,
  left: string,
  right: string,
): { kind: RelationKind; reason: string; evidence?: [string, string] } {
  const reason = typeof row.reason === "string" ? row.reason.trim().slice(0, 80) : "";
  if (kind !== "contradicts") return { kind, reason };
  const scope = [row.population, row.task, row.metric, row.period];
  if (scope.some((item) => item !== "same")) {
    return {
      kind: "related",
      reason: scope.includes("different")
        ? "适用条件不同，请分别核对研究范围"
        : "适用条件不明确，暂不判定矛盾",
    };
  }
  const quote = (input: unknown, source: string) => {
    if (typeof input !== "string") return "";
    const text = input.trim().replace(/\s+/g, " ");
    return text.length >= 4 && text.length <= 120 && excerpt(source).includes(text) ? text : "";
  };
  const a = quote(row.quoteA, left);
  const b = quote(row.quoteB, right);
  if (!a || !b || a === b || !reason) {
    return { kind: "related", reason: "缺少可核对的双方原文或理由，暂不判定矛盾" };
  }
  return { kind, reason, evidence: [a, b] };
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
  if (none(grounded) && none(extra)) throw new Error("模型没有给出可用回答");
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
