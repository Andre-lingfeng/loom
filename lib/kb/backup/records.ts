import { validPages } from "../pdf-pages.ts";
import type { Notebook } from "../study.ts";
import { resolveAnchor } from "../anchors.ts";
import type { Conflict, Judgment, Source } from "../types.ts";
import { validEvidence } from "../storage/schema.ts";

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((x) => typeof x === "string");
}
function validId(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && !/[|,]/.test(value);
}
function judgment(value: unknown): value is Judgment {
  return (
    record(value) &&
    ["a", "b", "both"].includes(String(value.resolution)) &&
    typeof value.resolution === "string" &&
    typeof value.note === "string" &&
    value.note.trim().length >= 6 &&
    Number.isFinite(value.resolvedAt)
  );
}

export function validateRecords(sources: unknown, conflicts: unknown) {
  if (!Array.isArray(sources) || !Array.isArray(conflicts)) throw new Error("缺少素材或判断列表");
  const ids = new Set<string>();
  for (const s of sources as unknown[]) {
    if (
      !record(s) ||
      !validId(s.id) ||
      ids.has(s.id) ||
      typeof s.title !== "string" ||
      typeof s.text !== "string" ||
      (s.pageStarts !== undefined && (s.kind !== "file" || !validPages(s.text, s.pageStarts))) ||
      (s.format !== undefined &&
        (s.kind !== "file" ||
          typeof s.format !== "string" ||
          !["docx", "markdown", "txt", "pdf"].includes(s.format))) ||
      typeof s.summary !== "string" ||
      !strings(s.tags) ||
      typeof s.kind !== "string" ||
      !["url", "text", "file", "image"].includes(s.kind) ||
      !Number.isFinite(s.createdAt) ||
      !Number.isFinite(s.openedAt) ||
      (s.url != null && (typeof s.url !== "string" || !/^https?:\/\//i.test(s.url))) ||
      (s.intent != null && typeof s.intent !== "string") ||
      (s.thumbnail != null &&
        (typeof s.thumbnail !== "string" || !s.thumbnail.startsWith("data:image/"))) ||
      (s.absorbedBy != null && !validId(s.absorbedBy)) ||
      (s.supersededBy != null && !validId(s.supersededBy)) ||
      (s.absorbed != null && !strings(s.absorbed)) ||
      (s.disputesWith != null && !strings(s.disputesWith))
    ) {
      throw new Error("素材格式错误或 ID 重复，未修改知识库");
    }
    ids.add(s.id);
  }
  const pairs = new Set<string>();
  const conflictIds = new Set<string>();
  for (const c of conflicts as unknown[]) {
    if (
      !record(c) ||
      typeof c.id !== "string" ||
      !c.id.trim() ||
      conflictIds.has(c.id) ||
      !validId(c.aId) ||
      !validId(c.bId) ||
      !ids.has(c.aId) ||
      !ids.has(c.bId) ||
      c.aId === c.bId ||
      typeof c.reason !== "string" ||
      (c.status !== "pending" && c.status !== "resolved") ||
      (c.status === "resolved" && !judgment(c)) ||
      (c.status === "pending" && (c.note != null || c.resolution != null)) ||
      (c.evidence != null && !validEvidence(c.evidence)) ||
      (c.history != null && (!Array.isArray(c.history) || !c.history.every(judgment)))
    ) {
      throw new Error("判断记录无效或引用缺失，未修改知识库");
    }
    const pair = [c.aId, c.bId].sort().join("|");
    if (pairs.has(pair)) throw new Error("同一对素材有重复判断，未修改知识库");
    pairs.add(pair);
    conflictIds.add(c.id);
  }
  return { sources: sources as Source[], conflicts: conflicts as Conflict[] };
}

export function checkBook(book: Notebook, sources: Source[]) {
  if (!book.shared || book.added.length) throw new Error("请先完成旧版研究记录迁移");
  const ids = new Set(sources.map((s) => s.id));
  const all = sources.map((s) => ({ ...s, absorbedBy: undefined, supersededBy: undefined }));
  for (const study of book.studies) {
    for (const item of [study, ...study.history, ...(study.reviews ?? [])]) {
      const scope = item.ids ?? study.ids;
      if (scope.some((id) => !ids.has(id))) throw new Error("研究引用的素材缺失，未修改数据");
      if (item.refs?.some((r) => !scope.includes(r.sourceId) || !resolveAnchor(r, all)))
        throw new Error("引用与材料版本或位置不匹配，未修改数据");
    }
  }
}

// Migration, classic edits and backup restores must agree on which changes
// could silently move an excerpt. User-added notes and open dates may vary.
export function sameOriginal(a: Source, b: Source) {
  return (
    a.id === b.id &&
    a.text === b.text &&
    a.title === b.title &&
    a.url === b.url &&
    a.kind === b.kind &&
    (!a.format || !b.format || a.format === b.format) &&
    JSON.stringify(a.pageStarts) === JSON.stringify(b.pageStarts) &&
    a.thumbnail === b.thumbnail
  );
}
