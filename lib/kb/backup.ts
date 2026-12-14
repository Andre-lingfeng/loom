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
  version: 1;
  exportedAt: string;
  counts: { sources: number; conflicts: number };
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

export function buildBackup(): BackupFile {
  const { sources, conflicts } = validateRecords(
    JSON.parse(localStorage.getItem(keys.sources) ?? "[]"),
    JSON.parse(localStorage.getItem(keys.conflicts) ?? "[]"),
  );
  return {
    format: "loom-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    counts: { sources: sources.length, conflicts: conflicts.length },
    sources,
    conflicts,
    edges: readEdges(sources),
  };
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
  if (!record(file) || file.format !== "loom-backup" || file.version !== 1) {
    throw new Error("请使用织识导出的第 1 版 JSON 备份");
  }
  const { sources, conflicts } = validateRecords(file.sources, file.conflicts);
  if (
    record(file.counts) &&
    (file.counts.sources !== sources.length || file.counts.conflicts !== conflicts.length)
  ) {
    throw new Error("备份数量与内容不一致，未修改知识库");
  }
  return {
    format: "loom-backup",
    version: 1,
    exportedAt: typeof file.exportedAt === "string" ? file.exportedAt : "",
    counts: { sources: sources.length, conflicts: conflicts.length },
    sources,
    conflicts,
    edges: usableEdges(file.edges, sources),
  };
}

export type ImportMode = "merge" | "restore";

export function applyBackup(backup: BackupFile, mode: ImportMode = "merge") {
  const current = mode === "merge" ? buildBackup() : null;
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
      if (local.text !== s.text || local.title !== s.title) {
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
  persist({ sources, conflicts, edges, seed: seedVersion });
  return {
    sources: sources.length - (current?.sources.length ?? 0),
    conflicts: added,
    skipped,
    kept,
  };
}
