// Browser boundary. File parsing and planning can run without DOM or browser storage.
import type { Notebook } from "./study.ts";
import { capture, ensureCurrent, persist, type RawState } from "./persistence.ts";
import { checkpoint, exclusive } from "./checkpoint.ts";
import { backupFromSnapshot, parseBackup, type BackupFile } from "./backup/format.ts";
import { planBackup, previewBackup, type ImportMode } from "./backup/plan.ts";

export { validateRecords, checkBook } from "./backup/records.ts";
export { parseBackup, type BackupFile } from "./backup/format.ts";
export type { ImportMode } from "./backup/plan.ts";

export function buildBackup(): BackupFile {
  return backupFromSnapshot(capture(), new Date().toISOString());
}

export type BackupReview = ReturnType<typeof reviewBackup>;
export function reviewBackup(text: string, expected: RawState) {
  const backup = parseBackup(text);
  ensureCurrent(expected);
  const local = backupFromSnapshot(expected, new Date().toISOString());
  return { backup, ...previewBackup(local, backup) };
}

export function downloadBackup() {
  return download(buildBackup(), "loom-backup");
}

// Keep the source snapshot that the draft was written against. A different
// tab may already be using a newer version of a document with the same id.
export function downloadRecovery(baseline: RawState, book: Notebook) {
  const snapshot = { ...baseline, book: JSON.stringify(book) };
  return download(backupFromSnapshot(snapshot, new Date().toISOString()), "loom-recovery");
}
function download(backup: BackupFile, prefix: string) {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${prefix}-${backup.exportedAt.slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return backup.counts;
}

export function applyBackup(backup: BackupFile, mode: ImportMode = "merge") {
  const plan = planBackup(buildBackup(), backup, mode);
  persist(plan.changes);
  return plan.result;
}
export function restoreBackup(backup: BackupFile, mode: ImportMode, expected: RawState) {
  return exclusive(async () => {
    ensureCurrent(expected);
    if (expected.paused) throw new Error("已回退，请在研究台重新迁移后再导入备份。");
    const local = backupFromSnapshot(expected, new Date().toISOString());
    const plan = planBackup(local, backup, mode);
    await checkpoint(expected, mode === "merge" ? "合并备份前" : "完整恢复前", () =>
      persist(plan.changes),
    );
    return plan.result;
  });
}
