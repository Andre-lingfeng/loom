import { validPages } from "./pdf-pages.ts";
import { readBook } from "./study.ts";
import type { Notebook, Study } from "./study.ts";
import { resolveAnchor } from "./anchors.ts";
import { capture, ensureCurrent } from "./persistence.ts";
import type { RawState } from "./persistence.ts";
import { checkpoint, exclusive } from "./checkpoint.ts";
import type { Conflict, Judgment, Source } from "./types.ts";
import { assertAcyclic, keyOf, projectJudgments } from "./judgments.ts";
import {
  keys,
  persist,
  readEdges,
  seedVersion,
  usableEdges,
  validEvidence,
} from "./persistence.ts";
import type { SavedEdges } from "./persistence.ts";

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

function record(value: unknown): value is Record<string, unknown> {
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
export function buildBackup(): BackupFile {
  const { sources, conflicts } = validateRecords(
    JSON.parse(localStorage.getItem(keys.sources) ?? "[]"),
    JSON.parse(localStorage.getItem(keys.conflicts) ?? "[]"),
  );
  const raw = localStorage.getItem(keys.book);
  const notebook = raw ? readBook(raw) : null;
  if (notebook) checkBook(notebook, sources);
  const payload: BackupFile = {
    format: "loom-backup",
    version: 2,
    exportedAt: new Date().toISOString(),
    counts: { sources: sources.length, conflicts: conflicts.length, ...countBook(notebook) },
    sources,
    conflicts,
    edges: readEdges(sources),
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

export function downloadBackup() {
  const backup = buildBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `loom-backup-${backup.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return backup.counts;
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
      counts,
      sources,
      conflicts,
      edges,
      notebook,
      exportedAt: String(file.exportedAt),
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

function mergeBooks(current?: Notebook | null, incoming?: Notebook | null) {
  if (!current || !incoming) return current ?? incoming ?? null;
  const studies = [...current.studies];
  const signature = ({ id, ...rest }: Study) => JSON.stringify(rest);
  for (const entry of incoming.studies) {
    let id = entry.id;
    let copy = 1;
    while (studies.some((s) => s.id === id)) {
      const other = studies.find((s) => s.id === id)!;
      if (signature(entry) === signature(other)) break;
      id = entry.id + "~" + ++copy;
    }
    if (!studies.some((s) => s.id === id)) studies.push({ ...entry, id });
  }
  return { ...current, studies };
}
export type ImportMode = "merge" | "restore";

function planBackup(backup: BackupFile, mode: ImportMode) {
  const localBackup = buildBackup();
  const current = mode === "merge" ? localBackup : null;
  const byId = new Map(current?.sources.map((s) => [s.id, s]));
  const pairs = new Map(current?.conflicts.map((c) => [keyOf(c), c]));
  let skipped = 0;
  let added = 0;
  let kept = 0;

  for (const s of backup.sources) {
    const local = byId.get(s.id);
    if (!local) byId.set(s.id, s);
    else {
      // 同 ID 不同正文时，不能把外部判断错误地套在本地材料上。
      if (
        local.text !== s.text ||
        local.title !== s.title ||
        local.url !== s.url ||
        local.kind !== s.kind ||
        JSON.stringify(local.pageStarts) !== JSON.stringify(s.pageStarts) ||
        local.thumbnail !== s.thumbnail
      ) {
        throw new Error("同一 ID 对应不同材料，合并已取消。请先分别备份并核实内容");
      }
      if (!local.intent && s.intent) byId.set(s.id, { ...local, intent: s.intent });
      skipped++;
    }
  }
  for (const c of backup.conflicts) {
    const local = pairs.get(keyOf(c));
    if (!local || (local.status === "pending" && c.status === "resolved")) {
      pairs.set(keyOf(c), c);
      added++;
    } else if (
      local.status === "resolved" &&
      c.status === "resolved" &&
      (local.note !== c.note || local.resolution !== c.resolution || local.aId !== c.aId)
    ) {
      kept++;
    }
  }
  const conflicts = [...pairs.values()];
  const sources = projectJudgments([...byId.values()], conflicts, current ? backup.sources : []);
  validateRecords(sources, conflicts);
  assertAcyclic(sources);
  // 仅当整组素材一致才复用缓存。不把两次独立分析拼成一次。
  const edges = usableEdges(current?.edges, sources) ?? usableEdges(backup.edges, sources);
  const book =
    mode === "merge"
      ? mergeBooks(localBackup.notebook, backup.notebook)
      : backup.version === 1
        ? (localBackup.notebook ?? null)
        : (backup.notebook ?? null);
  if (book) {
    checkBook(book, sources);
    if (backup.version === 1 && mode === "restore") {
      const referenced = new Set(
        book.studies.flatMap((s) => [
          ...s.ids,
          ...s.history.flatMap((h) => h.ids ?? []),
          ...(s.reviews ?? []).flatMap((r) => r.ids),
        ]),
      );
      for (const s of localBackup.sources) {
        if (!referenced.has(s.id)) continue;
        const replacement = byId.get(s.id);
        if (
          !replacement ||
          replacement.text !== s.text ||
          replacement.title !== s.title ||
          replacement.url !== s.url ||
          replacement.kind !== s.kind ||
          JSON.stringify(replacement.pageStarts) !== JSON.stringify(s.pageStarts) ||
          replacement.thumbnail !== s.thumbnail
        )
          throw new Error("旧版备份与本机研究引用的素材不一致，已取消恢复");
      }
    }
  }
  return {
    changes: { sources, conflicts, edges, seed: seedVersion, book },
    result: {
      sources: sources.length - (current?.sources.length ?? 0),
      conflicts: added,
      skipped,
      kept,
      studies: (book?.studies.length ?? 0) - (current?.notebook?.studies.length ?? 0),
    },
  };
}

export function applyBackup(backup: BackupFile, mode: ImportMode = "merge") {
  const plan = planBackup(backup, mode);
  persist(plan.changes);
  return plan.result;
}
export function restoreBackup(backup: BackupFile, mode: ImportMode, expected: RawState) {
  return exclusive(async () => {
    ensureCurrent(expected);
    if (expected.paused) throw new Error("已回退，请在研究台重新迁移后再导入备份。");
    const plan = planBackup(backup, mode);
    await checkpoint(expected, mode === "merge" ? "合并备份前" : "完整恢复前", () =>
      persist(plan.changes),
    );
    return plan.result;
  });
}
