import { sameOriginal } from "../backup/records.ts";
import { readBook } from "../study.ts";
import type { Source } from "../types.ts";
import type { Changes } from "./schema.ts";

// Classic library edits may remove an idle selection. They cannot silently
// invalidate a judgment, draft or review saved from the other interface.
// Parse the latest book only if the meaning of a source will actually change.
export function protectResearch(
  changes: Changes,
  prior: Source[],
  rawBook: string | null,
): Changes {
  if (!changes.sources || !rawBook) return changes;
  const keep = new Map(changes.sources.map((s) => [s.id, s]));
  const lost = new Set(
    prior
      .filter((s) => {
        const replacement = keep.get(s.id);
        return !replacement || !sameOriginal(s, replacement);
      })
      .map((s) => s.id),
  );
  if (!lost.size) return changes;
  const book = readBook(rawBook);
  const affected = (ids: string[]) => ids.some((id) => lost.has(id));
  for (const item of book.studies) {
    if (
      ((item.draft?.trim() || item.followUp?.gap.trim()) && affected(item.ids)) ||
      item.refs?.some((r) => lost.has(r.sourceId)) ||
      item.reviews?.some((r) => affected(r.ids)) ||
      item.history.some((h) => affected(h.ids ?? item.ids))
    )
      throw new Error("这份材料仍被研究草稿、核对记录或历史判断引用，已保留原材料。");
    item.ids = item.ids.filter((id) => !lost.has(id));
  }
  return { ...changes, book };
}
