import type { Notebook, Study } from "../study.ts";
import { assertAcyclic, keyOf, projectJudgments } from "../judgments.ts";
import { seedVersion, usableEdges } from "../storage/schema.ts";
import { validateRecords, checkBook, sameOriginal } from "./records.ts";
import type { BackupFile } from "./format.ts";

function mergeBooks(current?: Notebook | null, incoming?: Notebook | null) {
  if (!current || !incoming) return current ?? incoming ?? null;
  const studies = new Map(current.studies.map((study) => [study.id, study]));
  const signature = ({ id, ...rest }: Study) => JSON.stringify(rest);
  for (const entry of incoming.studies) {
    let id = entry.id;
    let copy = 1;
    while (studies.has(id)) {
      const other = studies.get(id)!;
      if (signature(entry) === signature(other)) break;
      id = entry.id + "~" + ++copy;
    }
    if (!studies.has(id)) studies.set(id, { ...entry, id });
  }
  return { ...current, studies: [...studies.values()] };
}
export type ImportMode = "merge" | "restore";

export function planBackup(localBackup: BackupFile, backup: BackupFile, mode: ImportMode) {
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
      if (!sameOriginal(local, s)) {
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
        if (!replacement || !sameOriginal(replacement, s))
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

export type ImportPreview =
  | { allowed: true; result: ReturnType<typeof planBackup>["result"] }
  | { allowed: false; error: string };

// Preview never writes. The adapter rechecks the snapshot and recomputes the
// same plan inside the write lock. Never accept precomputed browser changes.
export function previewBackup(local: BackupFile, incoming: BackupFile) {
  function preview(mode: ImportMode): ImportPreview {
    try {
      return { allowed: true, result: planBackup(local, incoming, mode).result };
    } catch (e) {
      return { allowed: false, error: e instanceof Error ? e.message : "数据校验失败" };
    }
  }
  return { merge: preview("merge"), restore: preview("restore") };
}
