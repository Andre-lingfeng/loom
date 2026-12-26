import { excerpt, verifyRelation } from "../kb/evidence.ts";
import type { RelationKind } from "../kb/graph.ts";

export type RelationSource = { id: string; title: string; text: string };
type Edge = ReturnType<typeof verifyRelation> & {
  source: string;
  target: string;
  strength: number;
};

const aliases = new Map<string, RelationKind>([
  ["supports", "supports"],
  ["support", "supports"],
  ["supported", "supports"],
  ["contradicts", "contradicts"],
  ["contradict", "contradicts"],
  ["contradiction", "contradicts"],
  ["conflict", "contradicts"],
  ["duplicates", "duplicates"],
  ["duplicate", "duplicates"],
  ["same", "duplicates"],
  ["related", "related"],
  ["similar", "related"],
  ["overlap", "related"],
  ["relate", "related"],
]);

// Binary string order is reproducible across server locales. Local ids break
// ties only for identical visible content, and never appear in the prompt.
function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function candidate(item: unknown, byId: Map<string, RelationSource>): Edge | undefined {
  if (!item || typeof item !== "object") return;
  const row = item as Record<string, unknown>;
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = row[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  const a = byId.get(pick("a", "source", "from"));
  const b = byId.get(pick("b", "target", "to"));
  const strength = typeof row.strength === "string" ? Number(row.strength) : row.strength;
  const kind = aliases.get(pick("kind").toLowerCase());
  if (
    !a ||
    !b ||
    a === b ||
    !kind ||
    typeof strength !== "number" ||
    !Number.isFinite(strength) ||
    strength < 0.45 ||
    strength > 1
  )
    return;
  const result = verifyRelation(kind, row, a.text, b.text);
  // Preserve the direction of support. For symmetric pairs keep quotations
  // attached to the matching document even if the model returned b first.
  const swap = result.kind !== "supports" && compare(a.id, b.id) > 0;
  if (swap && result.evidence) result.evidence = [result.evidence[1], result.evidence[0]];
  return {
    source: swap ? b.id : a.id,
    target: swap ? a.id : b.id,
    ...result,
    strength: Number(strength.toFixed(3)),
  };
}

function priority(a: Edge, b: Edge) {
  return (
    Number(!!b.evidence) - Number(!!a.evidence) ||
    Number(b.kind === "contradicts") - Number(a.kind === "contradicts") ||
    b.strength - a.strength ||
    compare(a.source, b.source) ||
    compare(a.target, b.target) ||
    compare(JSON.stringify(a), JSON.stringify(b))
  );
}

export function relationBatch(sources: RelationSource[]) {
  const sorted = sources
    .map(({ id, title, text }) => ({ id, title, text: excerpt(text) }))
    .sort((a, b) => compare(a.title, b.title) || compare(a.text, b.text) || compare(a.id, b.id));
  const documents = sorted.map(({ title, text }, i) => ({ id: "doc-" + (i + 1), title, text }));
  const byId = new Map(documents.map((d) => [d.id, d]));
  const callerIds = new Map(documents.map((d, i) => [d.id, sorted[i].id]));

  function resolve(rows: unknown[]) {
    // De-duplicate before the per-document budget. Never let row order
    // decide a type, and never turn a disagreement into a definite conflict.
    const pairs = new Map<string, Edge>();
    const ambiguous = new Set<string>();
    for (const row of rows) {
      const edge = candidate(row, byId);
      if (!edge) continue;
      const key = [edge.source, edge.target].sort().join("|");
      const old = pairs.get(key);
      if (
        old &&
        (old.kind !== edge.kind || (edge.kind === "supports" && old.source !== edge.source))
      )
        ambiguous.add(key);
      if (!old || priority(edge, old) < 0) pairs.set(key, edge);
    }
    for (const key of ambiguous) {
      const row = pairs.get(key)!;
      row.kind = "related";
      row.reason = "同一组材料的关系判断不一致，请逐条核对原文。";
    }
    const degrees = new Map<string, number>();
    const edges: Edge[] = [];
    for (const edge of [...pairs.values()].sort(priority)) {
      const a = degrees.get(edge.source) ?? 0;
      const b = degrees.get(edge.target) ?? 0;
      if (a >= 3 || b >= 3) continue;
      degrees.set(edge.source, a + 1);
      degrees.set(edge.target, b + 1);
      edges.push({
        ...edge,
        source: callerIds.get(edge.source)!,
        target: callerIds.get(edge.target)!,
      });
    }
    return edges;
  }
  return { documents, resolve };
}
