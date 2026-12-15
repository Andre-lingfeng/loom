import { resolveAnchor } from "./anchors.ts";
import type { Anchor } from "./anchors.ts";
import { literalMatcher } from "./literal.ts";
import { combineRefs } from "./review.ts";
import { withMaterials } from "./revisit.ts";
import { draftRefs } from "./study.ts";
import type { Study } from "./study.ts";
import type { Source } from "./types.ts";

export type Scope = "active" | "cited" | "missing" | "archived" | "picked";
export type Range = { start: number; end: number };
export type MaterialHit = {
  source: Source;
  title?: Range;
  body?: Range;
  clue?: { label: "收藏理由" | "标签"; text: string; match: Range };
};

export function isArchived(s: Source) {
  return !!(s.absorbedBy || s.supersededBy);
}

// One count per saved version. In-progress selections, comparisons and broken
// anchors are not citations. Only compute this index inside the open library.
export function citationCounts(studies: Study[], sources: Source[]) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const counts = new Map<string, number>();
  for (const study of studies)
    for (const h of study.history) {
      const counted = new Set<string>();
      for (const r of h.refs ?? []) {
        const source = byId.get(r.sourceId);
        if (!source || counted.has(source.id) || !resolveAnchor(r, [source])) continue;
        counted.add(source.id);
        counts.set(source.id, (counts.get(source.id) ?? 0) + 1);
      }
    }
  return counts;
}

export function searchCatalog(
  sources: Source[],
  query: string,
  scope: Scope,
  cited: Map<string, number>,
  selected: string[],
) {
  const counts = { active: 0, cited: 0, missing: 0, archived: 0, picked: 0 };
  const filter = query.trim();
  const find = literalMatcher(filter);
  const picked = new Set(selected);
  const direct: MaterialHit[] = [],
    clues: MaterialHit[] = [];
  for (const s of sources) {
    const hit: MaterialHit = { source: s };
    if (filter) {
      hit.body = find(s.text);
      hit.title = find(s.title);
      if (!hit.body && !hit.title) {
        const intent = s.intent ?? "";
        const why = find(intent);
        if (why) hit.clue = { label: "收藏理由", text: intent, match: why };
        else
          for (const tag of s.tags) {
            const match = find(tag);
            if (match) {
              hit.clue = { label: "标签", text: tag, match };
              break;
            }
          }
        if (!hit.clue) continue;
      }
    }
    const scopes: Scope[] = isArchived(s) ? ["archived"] : ["active"];
    if (!isArchived(s)) {
      if (cited.has(s.id)) scopes.push("cited");
      if (!s.intent?.trim()) scopes.push("missing");
      if (picked.has(s.id)) scopes.push("picked");
    }
    for (const name of scopes) counts[name]++;
    if (scopes.includes(scope)) (hit.clue ? clues : direct).push(hit);
  }
  return { direct, clues, counts };
}

// Search positions are transient. Even repeated sentences keep their own offsets.
// Only the paragraph explicitly chosen by the reader becomes an Anchor.
export function bodyMatches(text: string, query: string) {
  const find = literalMatcher(query);
  const positions: Range[] = [];
  let hit = find(text);
  while (hit) {
    positions.push(hit);
    hit = find(text, hit.end);
  }
  return positions;
}

export function addToStudy(study: Study, source: Source, at: number) {
  if (isArchived(source) || study.ids.includes(source.id)) return study;
  return withMaterials(study, [...study.ids, source.id], at);
}

export function citeFromLibrary(study: Study, source: Source, ref: Anchor, at: number): Study {
  if (!resolveAnchor(ref, [source])) throw Error("这处引用已失效，请重新选择。");
  // Derive refs before adding a previously removed source. Never silently
  // reactivate that source's earlier quotation.
  return { ...addToStudy(study, source, at), refs: combineRefs(draftRefs(study), [ref]) };
}
