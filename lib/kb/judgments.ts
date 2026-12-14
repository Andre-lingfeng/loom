import type { Conflict, ConflictResolution, Source } from "./types.ts";
import type { GraphEdge } from "./graph.ts";

export const pairKey = (a: string, b: string) => [a, b].sort().join("|");
export const keyOf = (item: Conflict) => pairKey(item.aId, item.bId);

export function revise(
  item: Conflict,
  resolution: ConflictResolution,
  note: string,
  at: number,
): Conflict {
  const trimmed = note.trim();
  if (trimmed.length < 6) throw new Error("请至少写 6 个字说明判断依据");
  if (item.status === "resolved" && item.resolution === resolution && item.note === trimmed) {
    return item;
  }
  const history = [...(item.history ?? [])];
  if (item.status === "resolved" && item.resolution && item.note) {
    history.push({
      resolution: item.resolution,
      note: item.note,
      resolvedAt: item.resolvedAt ?? 0,
    });
  }
  return { ...item, resolution, note: trimmed, resolvedAt: at, status: "resolved", history };
}

// 重新分析只更新模型的待办。用户已写的判断（包括这次模型没有返回的关系）独立保留。
export function deriveConflicts(edges: GraphEdge[], previous: Conflict[]): Conflict[] {
  const result = new Map(previous.filter((c) => c.status === "resolved").map((c) => [keyOf(c), c]));
  for (const edge of edges) {
    if (edge.kind !== "contradicts" || edge.source === edge.target) continue;
    const id = pairKey(edge.source, edge.target);
    if (result.has(id)) continue;
    result.set(id, {
      id,
      aId: edge.source,
      bId: edge.target,
      status: "pending",
      reason: edge.reason || "两条素材的说法不一致",
      evidence: edge.evidence,
    });
  }
  return [...result.values()];
}

/**
 * 判断是归档和分歧的依据。修改一对时重建所有关系，避免抹掉第三条素材的判断。
 * 老版本重算可能清空冲突记录，未被新判断覆盖的历史引用也要保留。
 */
export function projectJudgments(
  sources: Source[],
  conflicts: Conflict[],
  legacy: Source[] = [],
): Source[] {
  const byId = new Map<string, Source>();
  for (const source of sources) {
    const copy = { ...source };
    delete copy.absorbed;
    delete copy.absorbedBy;
    delete copy.supersededBy;
    delete copy.disputesWith;
    byId.set(copy.id, copy);
  }
  const decided = new Set(conflicts.filter((c) => c.status === "resolved").map(keyOf));
  const add = (list: string[] = [], id: string) => (list.includes(id) ? list : [...list, id]);
  function link(winner: string, other: string, both = false) {
    const a = byId.get(winner);
    const b = byId.get(other);
    if (!a || !b || a === b) return;
    if (both) {
      a.disputesWith = add(a.disputesWith, other);
      b.disputesWith = add(b.disputesWith, winner);
    } else {
      a.absorbed = add(a.absorbed, other);
      b.absorbedBy = b.supersededBy = winner;
    }
  }
  function restoreLinks(source: Source) {
    const id = source.id;
    const parent = source.absorbedBy ?? source.supersededBy;
    if (parent && !decided.has(pairKey(parent, id))) link(parent, id);
    for (const child of source.absorbed ?? []) {
      if (!decided.has(pairKey(id, child))) link(id, child);
    }
    for (const peer of source.disputesWith ?? []) {
      if (!decided.has(pairKey(id, peer))) link(id, peer, true);
    }
  }
  sources.forEach(restoreLinks);
  // 早期备份可能仅在素材上保留归档关系。合并同 ID 素材时补回缺失的配对。
  if (legacy.length) {
    for (const s of byId.values()) {
      for (const peer of [...(s.absorbed ?? []), ...(s.disputesWith ?? [])]) {
        decided.add(pairKey(s.id, peer));
      }
    }
    legacy.forEach(restoreLinks);
  }
  for (const c of conflicts) {
    if (c.status !== "resolved") continue;
    if (c.resolution === "b") link(c.bId, c.aId);
    else if (c.resolution) link(c.aId, c.bId, c.resolution === "both");
  }
  return [...byId.values()];
}

// 一条材料不能经其他材料间接归档到自己名下。
export function assertAcyclic(sources: Source[]) {
  const incoming = new Map(sources.map((s) => [s.id, 0]));
  const byId = new Map(sources.map((s) => [s.id, s]));
  for (const source of sources) {
    for (const child of source.absorbed ?? []) incoming.set(child, (incoming.get(child) ?? 0) + 1);
  }
  const queue = sources.filter((s) => !incoming.get(s.id));
  for (const source of queue) {
    for (const child of source.absorbed ?? []) {
      const left = (incoming.get(child) ?? 0) - 1;
      incoming.set(child, left);
      if (!left && byId.has(child)) queue.push(byId.get(child)!);
    }
  }
  if (queue.length !== sources.length) throw new Error("存在循环归档，请先改判其中一组或保留双方");
}
