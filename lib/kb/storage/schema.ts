import type { GraphEdge } from "../graph.ts";
import type { Source, Conflict } from "../types.ts";

import type { Notebook } from "../study.ts";

export const keys = {
  book: "loom.study.v1",
  paused: "loom.migration.paused",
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

export function decodeEdges(raw: string | null, sources: Source[]): SavedEdges | null {
  try {
    return usableEdges(JSON.parse(raw ?? "null"), sources);
  } catch {
    return null;
  }
}

export interface Changes {
  book?: Notebook | null;
  paused?: boolean | null;
  sources?: Source[];
  conflicts?: Conflict[];
  edges?: SavedEdges | null;
  seed?: number;
}

export type RawState = Record<keyof Changes, string | null>;
export const fields = Object.keys(keys) as (keyof Changes)[];
