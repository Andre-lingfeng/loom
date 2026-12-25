import { paragraphLabel } from "./structure.ts";
export { textParts } from "./structure.ts";
import { pdfLabel } from "./pdf-pages.ts";
import { studyOf, isExample } from "./papers.ts";
import { rank } from "./retrieval.ts";
import type { Source } from "./types.ts";

// UTF-16 offsets into the actual stored text or the verified extract, never normalized text.
export type Anchor = {
  sourceId: string;
  kind: "paper" | "text";
  start: number;
  end: number;
  version: string;
};

export type LocatedExcerpt = { ref: Anchor; label: string; quote: string; chosen: boolean };

function origin(s: Source, kind: Anchor["kind"]) {
  const paper = studyOf(s);
  if (kind === "paper")
    return paper && { text: paper.excerpt, url: paper.link, label: paper.source };
  return { text: s.text, url: s.url, label: isExample(s) ? "中文整理" : "素材正文" };
}

// Local revision check, not a cryptographic authenticity check. Never store a second copy of the source.
function revision(s: Source, kind: Anchor["kind"]) {
  const paper = kind === "paper" ? studyOf(s) : null;
  let a = 2166136261,
    b = 5381;
  for (const field of [
    s.id,
    s.title,
    s.url ?? "",
    s.text,
    ...(s.pageStarts ? [JSON.stringify(s.pageStarts)] : []),
    kind,
    paper?.excerpt ?? "",
    paper?.link ?? "",
    paper?.source ?? "",
  ]) {
    a = Math.imul(a ^ field.length, 16777619);
    for (let i = 0; i < field.length; i++) {
      const n = field.charCodeAt(i);
      a = Math.imul(a ^ n, 16777619);
      b = Math.imul(b, 33) ^ n;
    }
  }
  return (a >>> 0).toString(36) + "-" + (b >>> 0).toString(36);
}

export function anchorAt(
  s: Source,
  start: number,
  end: number,
  kind: Anchor["kind"] = "text",
): Anchor {
  return { sourceId: s.id, kind, start, end, version: revision(s, kind) };
}

export function resolveAnchor(ref: Anchor, sources: Source[]) {
  const s = sources.find((x) => x.id === ref.sourceId);
  if (!s || s.absorbedBy || s.supersededBy || ref.version !== revision(s, ref.kind)) return null;
  const source = origin(s, ref.kind);
  if (
    !source ||
    !Number.isInteger(ref.start) ||
    !Number.isInteger(ref.end) ||
    ref.start < 0 ||
    ref.end <= ref.start ||
    ref.end > source.text.length
  )
    return null;
  const quote = source.text.slice(ref.start, ref.end);
  if (!quote.trim() || /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(quote)) return null;

  const label =
    ref.kind === "paper"
      ? source.label
      : (pdfLabel(s.pageStarts, ref.start, ref.end) || source.label) +
        " · " +
        paragraphLabel(s, ref.start, ref.end);
  return { s, label, quote, url: source.url };
}

export function proposalsFor(question: string, sources: Source[]) {
  const ranked = rank(question, sources);
  return sources.flatMap((s) => {
    if (s.absorbedBy || s.supersededBy) return [];
    const paper = studyOf(s);
    if (paper) return [anchorAt(s, 0, paper.excerpt.length, "paper")];
    const match = ranked.find((x) => x.sourceId === s.id)?.snippet;
    if (match) {
      const start = s.text.indexOf(match);
      if (start >= 0 && s.text.indexOf(match, start + 1) < 0)
        return [anchorAt(s, start, start + match.length)];
      // Ambiguous repeated sentence: require a manual paragraph choice.
      return [];
    }
    // Without a unique match, open the reader so the user picks the passage.
    return [];
  });
}

// Manual selections, including expired ones, take precedence. Replacing an
// invalid historical quotation with a current suggestion would hide the change.
export function excerptsFor(picked: Source[], proposals: Anchor[], refs: Anchor[]) {
  const rows = new Map<string, LocatedExcerpt>();
  for (const item of picked) {
    const selected = refs.find((r) => r.sourceId === item.id);
    const ref = selected ?? proposals.find((r) => r.sourceId === item.id);
    const resolved = ref && resolveAnchor(ref, [item]);
    if (ref && resolved)
      rows.set(item.id, {
        ref,
        label: resolved.label,
        quote: resolved.quote,
        chosen: !!selected,
      });
  }
  return rows;
}
export function validSet(refs: Anchor[], ids: string[], sources: Source[]) {
  return (
    refs.length > 0 &&
    new Set(refs.map((r) => r.sourceId)).size === refs.length &&
    refs.every((r) => ids.includes(r.sourceId) && resolveAnchor(r, sources) !== null)
  );
}

export function formatRef(ref: Anchor, sources: Source[], index: number) {
  const found = resolveAnchor(ref, sources);
  if (!found) return "[" + index + "] 原材料有变动，无法核对这条引用。";
  const { s, label, quote, url } = found;
  return ["[" + index + "] " + s.title + " · " + label, "「" + quote + "」", url]
    .filter(Boolean)
    .join("\n");
}
