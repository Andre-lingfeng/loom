import type { Anchor } from "./anchors.ts";
import { validSet, anchorAt } from "./anchors.ts";
import { quoteRange } from "./study-cloud.ts";
import type { Source } from "./types.ts";
export const decisions = {
  different: "条件不同",
  conflict: "确有冲突",
  support: "存在支持",
  duplicate: "内容重复",
  related: "仅相关",
  insufficient: "证据不足",
};
export type Review = {
  ids: string[];
  refs: Anchor[];
  at: number;
  question: string;
  decision: keyof typeof decisions;
  note: string;
};
export function isReview(r: Review) {
  return (
    !!r &&
    typeof r.decision === "string" &&
    Object.hasOwn(decisions, r.decision) &&
    typeof r.note === "string" &&
    !!r.note.trim() &&
    r.note.length <= 1000 &&
    typeof r.question === "string" &&
    Number.isSafeInteger(r.at) &&
    r.at > 0 &&
    r.at <= 8640000000000000 &&
    Array.isArray(r.refs) &&
    r.refs.length === 2 &&
    Array.isArray(r.ids) &&
    r.ids.length === 2 &&
    r.ids[0] !== r.ids[1] &&
    r.refs.every((ref, i) => !!ref && typeof r.ids[i] === "string" && ref.sourceId === r.ids[i])
  );
}
export function validateReview(r: Review, sources: Source[]) {
  if (!isReview(r) || !validSet(r.refs, r.ids, sources))
    throw Error("核对记录中的两段引用缺失或已变动，请重新选取。");
}
export function fromQuote(s: Source, q?: string, span?: import("./passage.ts").Span) {
  const range = q ? quoteRange(s.text, q, span) : undefined;
  return range ? anchorAt(s, range.start, range.end) : undefined;
}
export function combineRefs(existing: Anchor[], next: Anchor[]) {
  return [...existing.filter((r) => !next.some((item) => item.sourceId === r.sourceId)), ...next];
}
export function replacing(existing: Anchor[], next: Anchor[]) {
  return existing.some((r) =>
    next.some(
      (x) =>
        r.sourceId === x.sourceId &&
        (r.version !== x.version || r.start !== x.start || r.end !== x.end || r.kind !== x.kind),
    ),
  );
}
