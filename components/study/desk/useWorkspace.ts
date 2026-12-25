import { useEffect, useRef, useState } from "react";
import type { Source } from "@/lib/kb/types";
import { exampleBook, library } from "@/lib/kb/study";
import type { Notebook, Study } from "@/lib/kb/study";
import { downloadRecovery } from "@/lib/kb/backup";
import { getPoint, undo } from "@/lib/kb/checkpoint";
import { openWorkspace, isWorkspaceKey, pausedMessage } from "@/lib/kb/workspace";
import { capture, ensureCurrent, persist as writeChanges } from "@/lib/kb/persistence";
import type { RawState } from "@/lib/kb/persistence";

// Only this adapter owns the live storage snapshot. A failed draft write
// remains available in memory for export. Structural changes commit first.
type WriteOptions = {
  navigate?: boolean;
  draft?: boolean;
  sources?: Source[];
  metadataOnly?: boolean;
};
export type Workspace = ReturnType<typeof useWorkspace>;
export function useWorkspace() {
  const [book, setBook] = useState<Notebook>(exampleBook);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [unsaved, setUnsaved] = useState(false);
  const [notice, setNotice] = useState("");
  const saved = useRef<RawState | null>(null);
  const [initialError, setInitialError] = useState("");
  const [all, setAll] = useState(() => library(exampleBook()));
  const blocked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    let current = true;
    function otherTab(e: StorageEvent) {
      if (e.storageArea !== localStorage || !isWorkspaceKey(e.key) || !saved.current) return;
      try {
        ensureCurrent(saved.current);
        return;
      } catch {}
      blocked.current = true;
      setError("另一页面更新了素材或研究。请先导出未保存的草稿，再刷新页面。");
    }
    window.addEventListener("storage", otherTab);
    openWorkspace({ study: true })
      .then((result) => {
        if (!current) return;
        saved.current = result.raw;
        setAll(result.sources);
        setBook(result.book);
        if (result.migrating) flash("旧版研究已迁移，已保留还原点");
        setReady(true);
      })
      .catch((e) => {
        if (!current) return;
        blocked.current = true;
        setInitialError(e instanceof Error ? e.message : "无法读取本机数据");
      });
    return () => {
      current = false;
      window.removeEventListener("storage", otherTab);
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  function flash(message: string) {
    clearTimeout(timer.current);
    setNotice(message);
    timer.current = setTimeout(() => setNotice(""), 2300);
  }
  function persist(
    next: Notebook,
    { navigate = false, draft: volatile = false, sources, metadataOnly = false }: WriteOptions = {},
  ) {
    if (!ready) return false;
    if (volatile || navigate) setBook(next);
    if (volatile) setUnsaved(true);
    if (blocked.current) return false;
    try {
      if (!saved.current) return false;
      try {
        ensureCurrent(saved.current);
      } catch {
        blocked.current = true;
        setError("本地研究已更新。请导出草稿，再刷新页面。");
        return false;
      }
      writeChanges({
        book: next,
        ...(sources ? { sources, ...(metadataOnly ? {} : { edges: null }) } : {}),
      });
      saved.current = capture();
      if (sources) setAll(sources);
      if (!volatile && !navigate) setBook(next);
      setUnsaved(false);
      setError("");
      return true;
    } catch {
      setError("无法保存。请检查浏览器存储权限或剩余空间。");
      return false;
    }
  }
  function rescue() {
    if (!saved.current) return;
    try {
      downloadRecovery(saved.current, book);
      flash("已导出本页副本。刷新后可用「合并导入」找回草稿。");
    } catch {
      setError("本页副本无法核对，请用顶部「导出」保存当前笔记或复制未保存文字。");
    }
  }
  function retry() {
    if (persist(book)) flash("本页草稿已重新写入本机");
  }
  async function recover(action: "resume" | "undo") {
    try {
      if (action === "resume") await openWorkspace({ resume: true, study: true });
      else {
        const previous = await getPoint();
        if (!previous) throw Error("还原点不存在");
        await undo("last", previous.at);
      }
      window.location.reload();
    } catch (e) {
      setInitialError(e instanceof Error ? e.message : "恢复失败，请重新读取");
    }
  }
  function update(study: Study, volatile = false) {
    return persist(
      { ...book, studies: book.studies.map((s) => (s.id === study.id ? study : s)) },
      { draft: volatile },
    );
  }

  return {
    book,
    all,
    ready,
    unsaved,
    rescue,
    retry,
    error,
    initialError,
    recover,
    paused: initialError === pausedMessage,
    notice,
    flash,
    setError,
    update,
    persist,
    locked: !ready || blocked.current,
    baseline: saved.current,
  };
}
