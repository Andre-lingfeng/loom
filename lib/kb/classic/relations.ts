import { excerpt, relationLimit } from "../evidence.ts";
import { deriveConflicts } from "../judgments.ts";
import type { Credentials } from "../model-config.ts";
import type { GraphEdge } from "../graph.ts";
import type { Conflict, Source } from "../types.ts";

export type RelationDocument = Pick<Source, "id" | "title" | "text">;

// Project before crossing the browser boundary. Preserve library order and
// never use an archived source to fill an otherwise incomplete batch.
export function classicDocuments(sources: Source[]): RelationDocument[] {
  return sources
    .filter((s) => !s.absorbedBy && !s.supersededBy)
    .slice(0, relationLimit)
    .map(({ id, title, text }) => ({ id, title, text: excerpt(text.slice(0, 800)) }));
}

// A partial analysis says nothing about pairs that were never submitted.
export function reviewedConflicts(
  docs: RelationDocument[],
  edges: GraphEdge[],
  previous: Conflict[],
) {
  const ids = new Set(docs.map((s) => s.id));
  if (edges.some((e) => !ids.has(e.source) || !ids.has(e.target) || e.source === e.target))
    throw Error("关系结果包含本次范围以外的材料。");
  const kept = previous.filter(
    (c) => c.status === "pending" && (!ids.has(c.aId) || !ids.has(c.bId)),
  );
  return [...deriveConflicts(edges, previous), ...kept];
}

type Delay = (job: () => void) => () => void;

// Re-check opt-in and the actual account at send time. Switching providers,
// removing credentials, deleting a source or starting a manual run cancels
// the pending batch. A scheduled callback may already be queued after cancel.
export function automaticRelations(
  authorized: () => Credentials | null,
  trigger: () => void,
  defer: Delay,
) {
  let cancelTimer: (() => void) | undefined;
  let revision = 0;
  function cancel() {
    revision++;
    cancelTimer?.();
    cancelTimer = undefined;
  }
  return {
    cancel,
    schedule() {
      cancel();
      const expected = authorized();
      if (!expected) return;
      const batch = revision;
      cancelTimer = defer(() => {
        if (batch !== revision) return;
        cancelTimer = undefined;
        const current = authorized();
        if (
          current &&
          current.apiKey === expected.apiKey &&
          current.baseUrl === expected.baseUrl &&
          current.model === expected.model
        )
          trigger();
      });
    },
  };
}
