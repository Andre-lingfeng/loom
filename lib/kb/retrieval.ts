// Keep the public API independent of the browser, state stores and model clients.
import type { Source } from "./types.ts";
import type { Document, Ranked } from "./search/types.ts";
import { parseQuestion } from "./search/query.ts";
import { candidates } from "./search/candidates.ts";
import { selectSources } from "./search/selection.ts";
import { result, citationWidth } from "./search/passages.ts";

export type { Ranked } from "./search/types.ts";
export function rank(query: string, docs: Document[]): Ranked[] {
  const plan = parseQuestion(query, false);
  return candidates(plan, docs, false).map((row) => result(row, plan, 110));
}
export function citationRows(query: string, sources: Source[]): Ranked[] {
  const plan = parseQuestion(query);
  const rows = candidates(plan, sources, true);
  return selectSources(plan, rows, sources).map((row) => result(row, plan, citationWidth));
}
