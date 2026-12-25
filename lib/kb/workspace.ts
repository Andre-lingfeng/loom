import { capture, ensureCurrent, keys, persist, readEdges, seedVersion } from "./persistence.ts";
import { checkpoint, exclusive } from "./checkpoint.ts";
import { planWorkspace } from "./storage/workspace-plan.ts";

export { initialBook, combineLegacy, planWorkspace } from "./storage/workspace-plan.ts";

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
