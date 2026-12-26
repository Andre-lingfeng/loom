import { cloudIssue, type CloudResult } from "./cloud-analysis.ts";
import type { Source } from "./types.ts";

type Result = Extract<CloudResult, { task: "relations" }>;
type Selection = Pick<Source, "id" | "title" | "text"> & { choice?: number };
export type RelationSession = { question: string; materials: Selection[]; result: Result };

// Keep only the last completed set in the mounted study. Source strings are
// immutable references, never serialized, put in storage or sent to a provider.
export function rememberRelations(
  question: string,
  sources: Source[],
  selected: (number | undefined)[] | undefined,
  result: Result,
): RelationSession {
  return {
    question,
    materials: sources.map(({ id, title, text }, i) => ({
      id,
      title,
      text,
      choice: selected?.[i],
    })),
    result,
  };
}

export function reorderRelations(
  previous: RelationSession | undefined,
  question: string,
  sources: Source[],
) {
  if (
    !previous ||
    previous.question !== question ||
    previous.materials.length !== sources.length ||
    cloudIssue("relations", sources, question)
  )
    return;
  const byId = new Map(sources.map((item, i) => [item.id, i]));
  if (byId.size !== sources.length) return;
  const positions: number[] = [];
  const choices: (number | undefined)[] = [];
  for (const old of previous.materials) {
    const at = byId.get(old.id);
    if (at === undefined || old.text !== sources[at].text || old.title !== sources[at].title)
      return;
    positions.push(at);
    choices[at] = old.choice;
  }
  // Evidence and its window are ordered by the two endpoints. Move indexes,
  // never swap the excerpts, turn a support edge around or repeat a request.
  const result: Result = {
    ...previous.result,
    pairs: previous.result.pairs.map((pair) => ({
      ...pair,
      left: positions[pair.left],
      right: positions[pair.right],
    })),
  };
  return { result, choices };
}
