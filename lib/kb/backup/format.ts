import { readBook, type Notebook } from "../study.ts";
import { assertAcyclic, projectJudgments } from "../judgments.ts";
import { decodeEdges, usableEdges, type SavedEdges, type RawState } from "../storage/schema.ts";
import type { Source, Conflict } from "../types.ts";
import { record, validateRecords, checkBook } from "./records.ts";

export interface BackupFile {
  format: "loom-backup";
  version: 1 | 2;
  notebook?: Notebook | null;
  checksum?: string;
  exportedAt: string;
  counts: { sources: number; conflicts: number; studies?: number; judgments?: number };
  sources: Source[];
  conflicts: Conflict[];
  edges: SavedEdges | null;
}

function countBook(book: Notebook | null) {
  return {
    studies: book?.studies.length ?? 0,
    judgments: book?.studies.reduce((n, s) => n + s.history.length, 0) ?? 0,
  };
}

// Detection of accidental edits, not a signature or proof of authenticity.
function checksum(file: BackupFile) {
  const { checksum: ignored, ...payload } = file;
  const text = JSON.stringify(payload);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}
export function backupFromSnapshot(snapshot: RawState, exportedAt: string): BackupFile {
  const { sources, conflicts } = validateRecords(
    JSON.parse(snapshot.sources ?? "[]"),
    JSON.parse(snapshot.conflicts ?? "[]"),
  );
  const raw = snapshot.book;
  const notebook = raw ? readBook(raw) : null;
  if (notebook) checkBook(notebook, sources);
  const payload: BackupFile = {
    format: "loom-backup",
    version: 2,
    exportedAt,
    counts: { sources: sources.length, conflicts: conflicts.length, ...countBook(notebook) },
    sources,
    conflicts,
    edges: decodeEdges(snapshot.edges, sources),
    notebook,
  };
  // Backups never read model settings. Strip accidental credential fields in historical imports.
  const file: BackupFile = JSON.parse(
    JSON.stringify(payload, (name, value) =>
      /^(?:vision)?(?:api[_-]?key|password|secret|access[_-]?token|authorization)$/i.test(name)
        ? undefined
        : value,
    ),
  );
  file.checksum = checksum(file);
  return file;
}

export function parseBackup(text: string): BackupFile {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("文件不是合法的 JSON");
  }
  if (
    !record(file) ||
    file.format !== "loom-backup" ||
    (file.version !== 1 && file.version !== 2)
  ) {
    throw new Error("请选择织识导出的第 1 或第 2 版 JSON 备份");
  }
  if (
    file.version === 2 &&
    (typeof file.checksum !== "string" || file.checksum !== checksum(file as unknown as BackupFile))
  )
    throw new Error("备份校验不一致，文件可能已损坏或被修改");
  const { sources, conflicts } = validateRecords(file.sources, file.conflicts);
  if (
    record(file.counts) &&
    (file.counts.sources !== sources.length || file.counts.conflicts !== conflicts.length)
  ) {
    throw new Error("备份数量与内容不一致，未修改知识库");
  }
  const edges = usableEdges(file.edges, sources);
  if (file.version === 2) {
    if (file.edges != null && !edges) throw new Error("关系缓存损坏");
    const notebook = file.notebook === null ? null : readBook(JSON.stringify(file.notebook));
    if (notebook) checkBook(notebook, sources);
    const counts = { sources: sources.length, conflicts: conflicts.length, ...countBook(notebook) };
    if (
      !record(file.counts) ||
      counts.studies !== file.counts.studies ||
      counts.judgments !== file.counts.judgments
    )
      throw new Error("研究记录数量不符");
    assertAcyclic(projectJudgments(sources, conflicts));
    const parsed: BackupFile = {
      format: "loom-backup",
      version: 2,
      exportedAt: String(file.exportedAt),
      counts,
      sources,
      conflicts,
      edges,
      notebook,
    };
    return { ...parsed, checksum: checksum(parsed) };
  }
  return {
    format: "loom-backup",
    version: 1,
    counts: { sources: sources.length, conflicts: conflicts.length },
    sources,
    conflicts,
    edges,
    exportedAt: typeof file.exportedAt === "string" ? file.exportedAt : "",
  };
}
