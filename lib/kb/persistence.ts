import type { GraphEdge } from "./graph.ts";
import type { Source, Conflict } from "./types.ts";

export const keys = {
  sources: "loom.kb.v1",
  conflicts: "loom.conflicts.v1",
  edges: "loom.edges.v1",
  seed: "loom.seedVersion",
} as const;
export const seedVersion = 2;
export interface SavedEdges {
  ids: string;
  edges: GraphEdge[];
  tokens: number | null;
  at: number;
}
export const idsKey = (sources: Source[]) =>
  sources
    .map((s) => s.id)
    .sort()
    .join(",");

export function usableEdges(input: unknown, sources: Source[]): SavedEdges | null {
  const saved = input as SavedEdges | null;
  if (
    !saved ||
    saved.ids !== idsKey(sources) ||
    !Array.isArray(saved.edges) ||
    !Number.isFinite(saved.at) ||
    !(saved.tokens == null || Number.isFinite(saved.tokens))
  )
    return null;
  const ids = new Set(sources.map((s) => s.id));
  const edges: GraphEdge[] = [];
  for (const e of saved.edges) {
    if (
      !e ||
      !ids.has(e.source) ||
      !ids.has(e.target) ||
      e.source === e.target ||
      !Number.isFinite(e.strength) ||
      e.strength < 0 ||
      e.strength > 1 ||
      !["contradicts", "duplicates", "supports", "related"].includes(e.kind ?? "related") ||
      (e.reason !== undefined && typeof e.reason !== "string")
    )
      return null;
    edges.push({
      source: e.source,
      target: e.target,
      strength: e.strength,
      kind: e.kind ?? "related",
      level: e.strength >= 0.7 ? "strong" : e.strength >= 0.45 ? "mid" : "weak",
      ...(e.reason !== undefined ? { reason: e.reason } : {}),
      shared: Array.isArray(e.shared) ? e.shared.filter((x) => typeof x === "string") : [],
      ...(validEvidence(e.evidence) ? { evidence: e.evidence } : {}),
    });
  }
  return { ids: saved.ids, at: saved.at, tokens: saved.tokens ?? null, edges };
}

export function validEvidence(input: unknown): input is [string, string] {
  return Array.isArray(input) && input.length === 2 && input.every((x) => typeof x === "string");
}

export function readEdges(sources: Source[]): SavedEdges | null {
  try {
    return usableEdges(JSON.parse(localStorage.getItem(keys.edges) ?? "null"), sources);
  } catch {
    return null;
  }
}

export interface Changes {
  sources?: Source[];
  conflicts?: Conflict[];
  edges?: SavedEdges | null;
  seed?: number;
}

// localStorage 只保证单键写入。先缩小再扩容，遇到异常逆序撤销本次写入。
export function persist(changes: Changes) {
  const updates = (Object.keys(changes) as (keyof Changes)[])
    .map((name) => {
      const key = keys[name];
      const before = localStorage.getItem(key);
      const after = changes[name] === null ? null : JSON.stringify(changes[name]);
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
