import { capture, ensureCurrent, keys, persist, readEdges, seedVersion } from "./persistence.ts";
import type { RawState } from "./persistence.ts";
import { checkBook, validateRecords } from "./backup.ts";
import { assertAcyclic, projectJudgments } from "./judgments.ts";
import { isExample } from "./papers.ts";
import { seedSources } from "./seed.ts";
import { exampleBook, readBook } from "./study.ts";
import { anchorAt, resolveAnchor } from "./anchors.ts";
import type { Anchor } from "./anchors.ts";
import type { Notebook } from "./study.ts";
import type { Source } from "./types.ts";
import { checkpoint, exclusive } from "./checkpoint.ts";

export function initialBook(sources: Source[]): Notebook {
  const book = exampleBook();
  const visible = sources.filter((s) => !s.absorbedBy && !s.supersededBy);
  for (const study of book.studies)
    study.ids = study.ids.filter((id) => visible.some((s) => s.id === id && isExample(s)));
  return { ...book, shared: true };
}

export function combineLegacy(existing: Source[], book: Notebook) {
  const ids = new Set(existing.map((s) => s.id));
  const added: Source[] = [];
  const replaced = new Map<string, Source>();
  for (const item of book.added) {
    const local = existing.find((s) => s.id === item.id);
    if (!local) {
      added.push(item);
      ids.add(item.id);
      continue;
    }
    if (
      local.title === item.title &&
      local.text === item.text &&
      local.url === item.url &&
      local.kind === item.kind &&
      local.thumbnail === item.thumbnail
    )
      continue;
    let id = "u-" + item.id;
    while (ids.has(id) || book.added.some((s) => s.id === id)) id += "~";
    const copy = { ...item, id };
    ids.add(id);
    added.push(copy);
    replaced.set(item.id, copy);
  }
  const remap = (id: string) => replaced.get(id)?.id ?? id;
  function reference(r: Anchor) {
    const s = replaced.get(r.sourceId);
    if (!s) return r;
    if (!resolveAnchor(r, book.added)) throw new Error("旧摘录无法核对，未变更原数据");
    return anchorAt(s, r.start, r.end, r.kind);
  }
  const studies = book.studies.map((s) => ({
    ...s,
    ids: s.ids.map(remap),
    refs: s.refs?.map(reference),
    history: s.history.map((h) => ({ ...h, ids: h.ids?.map(remap), refs: h.refs?.map(reference) })),
  }));
  return {
    sources: [...added, ...existing],
    book: { ...book, shared: true as const, added: [], studies },
  };
}

export function planWorkspace(raw: RawState) {
  const seeds = seedSources();
  const { sources: stored, conflicts } = validateRecords(
    raw.sources === null ? seeds : JSON.parse(raw.sources),
    JSON.parse(raw.conflicts ?? "[]"),
  );
  const legacy = raw.book === null ? null : readBook(raw.book);
  const sources = [...stored];
  if (
    Number(raw.seed ?? 0) < seedVersion &&
    sources.some((s) => seeds.some((x) => x.id === s.id))
  ) {
    sources.unshift(...seeds.filter((s) => !sources.some((x) => x.id === s.id)));
  }
  const migrating = !!legacy && !legacy.shared;
  // The old desk always included the eight original materials, independently of
  // the classic library. Preserve historical references to them during migration.
  if (legacy && migrating) {
    validateRecords(legacy.added, []);
    const referenced = new Set(
      legacy.studies.flatMap((s) => [...s.ids, ...s.history.flatMap((h) => h.ids ?? [])]),
    );
    for (const s of seeds) {
      if (!referenced.has(s.id)) continue;
      const found = sources.find((x) => x.id === s.id);
      if (!found) sources.push(s);
      else if (found.text !== s.text || found.title !== s.title || found.url !== s.url)
        throw new Error("示例编号与本机素材冲突，已停止迁移并保留原数据");
    }
  }
  const unified = combineLegacy(sources, legacy ?? initialBook(sources));
  const shared = projectJudgments(unified.sources, conflicts);
  validateRecords(shared, conflicts);
  assertAcyclic(shared);
  if (migrating) checkBook(unified.book, shared);
  return { book: unified.book, sources: shared, conflicts, migrating };
}

export const pausedMessage = "已回退到迁移前，原数据已保留。";
export function openWorkspace({ resume = false, study = false } = {}) {
  return exclusive(async () => {
    const before = capture();
    if (before.paused && !resume) throw new Error(pausedMessage);
    const plan = planWorkspace(before);
    const write = () =>
      persist({
        sources: plan.sources,
        seed: seedVersion,
        paused: null,
        ...(plan.migrating || (study && before.book === null) ? { book: plan.book } : {}),
        ...(before.edges && !readEdges(plan.sources) ? { edges: null } : {}),
      });
    if (plan.migrating) await checkpoint(before, "旧版迁移前", write, "migration");
    else {
      ensureCurrent(before);
      write();
    }
    return { ...plan, raw: capture() };
  });
}
export function isWorkspaceKey(key: string | null) {
  return key === null || Object.values(keys).some((k) => k === key);
}
