import { useEffect, useState } from "react";
import type { Source } from "@/lib/kb/types";
import type { Study } from "@/lib/kb/study";
import type { Anchor } from "@/lib/kb/anchors";
import type { Pair } from "@/lib/kb/cloud-analysis";
import type { Mode } from "./labels";
import type { Workspace } from "./useWorkspace";

export type Navigation = ReturnType<typeof useNavigation>;
export function useNavigation(
  { book, all, locked, persist }: Pick<Workspace, "book" | "all" | "persist" | "locked">,
  setEditing: (v: boolean) => void,
  refs: Anchor[],
) {
  const [reviewPair, setReviewPair] = useState<Pair>();
  const [highlight, setHighlight] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [view, setView] = useState<"compare" | "extract" | "cloud">("compare");
  const [readingId, setReadingId] = useState<string | null>(null);
  const reading = all.find((s) => s.id === readingId);
  const [readingRef, setReadingRef] = useState<Anchor>();
  const [back, setBack] = useState<Mode | null>(null);
  const [attach, setAttach] = useState(true);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k" &&
        !mode &&
        !event.isComposing
      ) {
        event.preventDefault();
        setMode("find");
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [mode]);
  function open(next: Mode) {
    setHighlight(null);
    setAttach(true);
    setBack(null);
    setMode(next);
  }
  function startCheck(pair?: Pair) {
    setReviewPair(pair);
    open("review");
  }
  function showSource(source: Source, from: Mode | null = null, ref?: Anchor) {
    setReadingRef(ref ?? (!from ? refs.find((r) => r.sourceId === source.id) : undefined));
    setReadingId(source.id);
    setBack(from);
    setMode("read");
  }
  function jump(study: Study) {
    if (!persist({ ...book, active: study.id }, { navigate: true }) && !locked) return;
    activate();
  }
  function fromSource(study: Study, index: number) {
    if (study.id !== book.active && !persist({ ...book, active: study.id })) return;
    setEditing(false);
    setView("compare");
    setBack(null);
    setHighlight(index);
    setMode("history");
  }

  function activate() {
    setView("compare");
    setEditing(false);
    setMode(null);
    window.scrollTo(0, 0);
  }
  return {
    mode,
    setMode,
    view,
    setView,
    open,
    startCheck,
    reviewPair,
    reading,
    readingRef,
    back,
    attach,
    setAttach,
    jump,
    activate,
    fromSource,
    highlight,
    showSource,
    collapsed,
    setCollapsed,
    setEditing,
  };
}
