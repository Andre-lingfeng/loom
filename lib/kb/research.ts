import { isExample } from "./papers.ts";
import { clearFollowUp, withMaterials } from "./revisit.ts";
import { draftRefs, type Study } from "./study.ts";
import type { Source } from "./types.ts";

export type SearchPool = "all" | "mine" | "picked";
export function researchPools(sources: Source[], ids: string[]) {
  const live = sources.filter((s) => !s.absorbedBy && !s.supersededBy);
  const selected = new Set(ids);
  return {
    all: live,
    mine: live.filter((s) => !isExample(s)),
    picked: live.filter((s) => selected.has(s.id)),
  };
}

// A search scope applies to a single run. Persist only the confirmed list so
// importing a new document cannot silently change a completed comparison.
export function reviseResearch(
  study: Study,
  question: string,
  ids: string[] | undefined,
  at: number,
) {
  const changed = study.question !== question;
  const nextList = ids ?? study.ids;
  const newSelection =
    nextList.length !== study.ids.length || nextList.some((id, i) => id !== study.ids[i]);
  if (!changed && !newSelection) return study;
  if (changed)
    return { ...clearFollowUp(study), question, ids: nextList, refs: [], closedAt: undefined };
  const next = withMaterials(study, nextList, at);
  const refs = draftRefs(study).filter((ref) => nextList.includes(ref.sourceId));
  // Never move a historical citation into a new draft just because the user
  // refreshed results. Explicitly chosen draft citations survive if retained.
  return { ...next, closedAt: undefined, refs: study.refs !== undefined ? refs : undefined };
}
