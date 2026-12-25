import type { Source } from "./types.ts";
import { decodeEdges, fields, keys, type Changes, type RawState } from "./storage/schema.ts";
export { fields, keys, idsKey, seedVersion, usableEdges, validEvidence } from "./storage/schema.ts";
export type { SavedEdges, Changes, RawState } from "./storage/schema.ts";

export function readEdges(sources: Source[]) {
  try {
    return decodeEdges(localStorage.getItem(keys.edges), sources);
  } catch {
    return null;
  }
}

export function capture(): RawState {
  return Object.fromEntries(
    fields.map((name) => [name, localStorage.getItem(keys[name])]),
  ) as RawState;
}
export function ensureCurrent(before: RawState) {
  if (fields.some((name) => localStorage.getItem(keys[name]) !== before[name]))
    throw new Error("本地数据已在其他页面更新，请刷新后再试");
}
export function persist(changes: Changes) {
  const raw: Partial<RawState> = {};
  for (const name of fields) {
    if (changes[name] !== undefined)
      raw[name] = changes[name] === null ? null : JSON.stringify(changes[name]);
  }
  writeRaw(raw);
}

// localStorage 只保证单键写入。先缩小再扩容，遇到异常逆序撤销本次写入。
export function writeRaw(changes: Partial<RawState>) {
  const updates = (Object.keys(changes) as (keyof Changes)[])
    .map((name) => {
      const key = keys[name];
      const before = localStorage.getItem(key);
      const after = changes[name]!;
      return { key, before, after, delta: (after?.length ?? 0) - (before?.length ?? 0) };
    })
    .filter((u) => u.before !== u.after)
    .sort((a, b) => a.delta - b.delta);
  const done: typeof updates = [];
  const put = (key: string, value: string | null) =>
    value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value);
  try {
    for (const update of updates) {
      put(update.key, update.after);
      done.push(update);
    }
  } catch {
    let failed = false;
    for (const update of done.reverse()) {
      try {
        put(update.key, update.before);
      } catch {
        failed = true;
      }
    }
    if (failed) throw new Error("存储异常，未能完全撤销写入，请保留原备份并检查本地数据");
    throw new Error("未保存更改，请检查浏览器存储空间和网站权限后重试");
  }
}
