import { paragraphLabel } from "./structure.ts";
export { textParts } from "./structure.ts";
import { pdfLabel } from "./pdf-pages.ts";
import { studyOf, isExample } from "./papers.ts";
import { citationRows, rank, type Ranked } from "./retrieval.ts";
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

function uniqueMatch(source: Source, snippet?: string) {
  if (!snippet) return;
  const start = source.text.indexOf(snippet);
  if (start < 0 || source.text.indexOf(snippet, start + 1) >= 0) return;
  return anchorAt(source, start, start + snippet.length);
}

// Save only revision-bound offsets from the confirmed preview. The search
// pool, scores and raw passages are not notebook data. These hints cannot
// count as citations or mark an excerpt as accepted by the reader.
export function previewAnchors(rows: Ranked[], sources: Source[], selected: string[]) {
  const ids = new Set(selected);
  const hints: Anchor[] = [];
  for (const { sourceId, snippet } of rows) {
    if (!ids.delete(sourceId)) continue;
    const s = sources.find((item) => item.id === sourceId);
    if (!s || s.absorbedBy || s.supersededBy || studyOf(s)) continue;
    const ref = uniqueMatch(s, snippet);
    if (ref) hints.push(ref);
  }
  return hints;
}

export function proposalsFor(question: string, sources: Source[], preview: Anchor[] = []) {
  const current = sources.filter((s) => !s.absorbedBy && !s.supersededBy);
  // A source edited since the preview needs a new manual choice.
  const hints = new Map(preview.map((a) => [a.sourceId, a]));
  const missing = current.some((s) => !hints.has(s.id) && !studyOf(s));
  const proposed = missing ? citationRows(question, current) : [];
  const fallback = missing && proposed.length < current.length ? rank(question, current) : [];
  return current.flatMap((s) => {
    const paper = studyOf(s);
    if (paper) return [anchorAt(s, 0, paper.excerpt.length, "paper")];
    const hint = hints.get(s.id);
    if (hint) return hint.kind === "text" && resolveAnchor(hint, [s]) ? [hint] : [];
    const row =
      proposed.find((x) => x.sourceId === s.id) ?? fallback.find((x) => x.sourceId === s.id);
    const ref = uniqueMatch(s, row?.snippet);
    return ref ? [ref] : [];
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
