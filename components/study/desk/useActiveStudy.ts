import { useMemo } from "react";
import type { Source } from "@/lib/kb/types";
import { draftRefs, isChanged, copyJudgment } from "@/lib/kb/study";
import { proposalsFor, resolveAnchor, validSet } from "@/lib/kb/anchors";
import type { Workspace } from "./useWorkspace";

export type ActiveStudy = ReturnType<typeof useActiveStudy>;
export function useActiveStudy({ book, all }: Pick<Workspace, "book" | "all">, editing: boolean) {
  const notebook = book.studies.find((s) => s.id === book.active) ?? book.studies[0];
  const visible = useMemo(() => all.filter((s) => !s.absorbedBy && !s.supersededBy), [all]);
  const picked = useMemo(
    () =>
      notebook.ids.map((id) => visible.find((s) => s.id === id)).filter((s): s is Source => !!s),
    [visible, notebook.ids],
  );
  const proposals = useMemo(
    () => proposalsFor(notebook.question, picked),
    [notebook.question, picked],
  );
  const clips = useMemo(
    () => new Map(proposals.map((r) => [r.sourceId, resolveAnchor(r, picked)?.quote])),
    [proposals, picked],
  );
  const refs = useMemo(
    () => draftRefs(notebook),
    [notebook.refs, notebook.history, notebook.question, notebook.ids],
  );
  const readyToCite = useMemo(() => validSet(refs, notebook.ids, all), [refs, notebook.ids, all]);
  const last = notebook.history[0];
  const draft =
    notebook.draft ??
    (last?.question && last.question !== notebook.question ? "" : (last?.text ?? ""));
  const pending = isChanged(notebook, draft);
  const composing =
    !last ||
    editing ||
    notebook.draft !== undefined ||
    notebook.refs !== undefined ||
    notebook.deferred;
  const copyText = useMemo(() => (last ? copyJudgment(last, all) : null), [last, all]);
  const changedContext =
    last &&
    last.question &&
    (last.question !== notebook.question || last.ids?.join(",") !== notebook.ids.join(","));
  const withNotes = book.studies.filter((s) => s.history.length > 0);
  const pinned = book.studies.filter((s) => s.starred);

  return {
    notebook,
    visible,
    picked,
    proposals,
    clips,
    refs,
    readyToCite,
    last,
    draft,
    pending,
    composing,
    copyText,
    changedContext,
    withNotes,
    pinned,
  };
}
