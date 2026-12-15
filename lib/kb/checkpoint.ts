import { capture, ensureCurrent, fields, writeRaw } from "./persistence.ts";
import type { RawState } from "./persistence.ts";

// Keep the pre-operation copy outside localStorage's tight quota. Only data
// keys from capture() are included. No provider configuration or preferences.
type Point = { at: number; label: string; raw: RawState };
export type Slot = "migration" | "last";
function connection() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("loom.recovery", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("points");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new Error("无法打开还原点存储，本次操作已取消"));
  });
}
async function transaction<T>(action: (s: IDBObjectStore) => IDBRequest<T>, write = false) {
  const db = await connection();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction("points", write ? "readwrite" : "readonly");
      const r = action(t.objectStore("points"));
      t.oncomplete = () => resolve(r.result);
      t.onabort = () => reject(new Error("无法保存还原点，请检查浏览器存储空间"));
    });
  } finally {
    db.close();
  }
}
export async function getPoint(slot: Slot = "last"): Promise<Point | undefined> {
  return transaction((s) => s.get(slot));
}
export async function exclusive<T>(action: () => Promise<T>) {
  if (typeof navigator !== "undefined" && navigator.locks)
    return navigator.locks.request("loom.data", action);
  return action();
}

export async function checkpoint(
  before: RawState,
  label: string,
  run: () => void,
  slot: Slot = "last",
) {
  ensureCurrent(before);
  const old = await getPoint(slot);
  await transaction((s) => s.put({ at: Date.now(), label, raw: before }, slot), true);
  try {
    ensureCurrent(before);
    run();
  } catch (error) {
    if (old) await transaction((s) => s.put(old, slot), true);
    else await transaction((s) => s.delete(slot), true);
    throw error;
  }
}
export async function undo(slot: Slot, at: number, before: RawState = capture()) {
  return exclusive(async () => {
    const point = await getPoint(slot);
    if (
      !point ||
      point.at !== at ||
      !fields.every((k) => point.raw[k] === null || typeof point.raw[k] === "string")
    )
      throw new Error("还原点已更改，请重新打开数据与备份");
    await checkpoint(before, "回退前", () => {
      const target = { ...point.raw };
      // Restoring an old layout must not immediately run the migration again.
      if (slot === "migration") target.paused = "true";
      writeRaw(target);
    });
  });
}
