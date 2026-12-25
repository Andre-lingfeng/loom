"use client";

import { SidebarScroll } from "./SidebarScroll";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  DatabaseBackup,
  BookOpenCheck,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  BookmarkPlus,
  ChevronRight,
  CircleHelp,
  Cloud,
  PlugZap,
  Columns2,
  Feather,
  FileText,
  GitCompareArrows,
  History,
  ListRestart,
  LibraryBig,
  ListFilter,
  MessageSquare,
  NotebookPen,
  PanelLeft,
  PencilLine,
  Plus,
  Quote,
  Search,
  Star,
  X,
  Menu,
  TextSearch,
  Layers3,
  FolderOpen,
  PanelTop,
} from "lucide-react";
import type { FormEvent } from "react";
import type { Source } from "@/lib/kb/types";
import {
  exampleBook,
  library,
  suggestEvidence,
  writeJudgment,
  asMarkdown,
  draftRefs,
  isChanged,
  copyJudgment,
} from "@/lib/kb/study";
import type { Notebook, Study } from "@/lib/kb/study";
import type { Anchor } from "@/lib/kb/anchors";
import { proposalsFor, resolveAnchor, validSet } from "@/lib/kb/anchors";
import { LoomMark, Threadscape } from "./Threadscape";
import { Evidence, Reading } from "./Evidence";

import { Catalog, CatalogReader } from "./Catalog";
import { addToStudy, citeFromLibrary, isArchived } from "@/lib/kb/catalog";
import { Backlinks, RevisitPanel } from "./RevisitPanel";
import { clearFollowUp, postpone, withMaterials } from "@/lib/kb/revisit";
import { ReviewPanel, ReviewLog } from "./ReviewPanel";
import { combineRefs, replacing, validateReview } from "@/lib/kb/review";
import type { Review } from "@/lib/kb/review";
import type { Pair } from "@/lib/kb/study-cloud";
import { CloudAnalysis } from "./CloudAnalysis";
import { useStudyModel, ModelPanel } from "./ModelAccess";

import { openWorkspace, isWorkspaceKey, pausedMessage } from "@/lib/kb/workspace";
import { capture, ensureCurrent, persist as writeChanges } from "@/lib/kb/persistence";
import type { RawState } from "@/lib/kb/persistence";
import { getPoint, undo } from "@/lib/kb/checkpoint";
import { isExample } from "@/lib/kb/papers";
import { ImportSource } from "./ImportSource";
import type { NewItem } from "./ImportSource";
import { DataPanel } from "./DataPanel";

const titles = {
  data: "数据与备份",
  review: "核对证据",
  checks: "核对记录",
  revisit: "研究回顾",
  model: "模型接入",
  new: "新建研究",
  edit: "修改问题",
  library: "素材库",
  choose: "调整对照素材",
  stars: "星标研究",
  history: "判断历史",
  notes: "我的判断",
  find: "查找研究",
  add: "添加素材",
  read: "来源详情",
  help: "研究台使用说明",
  menu: "工作区",
};
type Mode = keyof typeof titles;
const uid = () => "u" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
const when = (at: number) =>
  new Date(at).toLocaleString("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const examples = exampleBook().studies;
const exampleTitles: Record<string, string> = {
  dev: "AI 编程与开发效率",
  long: "长上下文与检索",
  learn: "阅读与长期记忆",
};

export function StudyDesk() {
  const [book, setBook] = useState<Notebook>(exampleBook);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviewPair, setReviewPair] = useState<Pair>();
  const [highlight, setHighlight] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [view, setView] = useState<"compare" | "extract" | "cloud">("compare");
  const connection = useStudyModel(view === "cloud" || mode === "model");
  const [editing, setEditing] = useState(false);
  const [filter, setFilter] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [reading, setReading] = useState<Source | null>(null);
  const [readingRef, setReadingRef] = useState<Anchor>();
  const [back, setBack] = useState<Mode | null>(null);
  const [attach, setAttach] = useState(true);
  const [custom, setCustom] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const saved = useRef<RawState | null>(null);
  const [initialError, setInitialError] = useState("");
  const [all, setAll] = useState(() => library(exampleBook()));
  const blocked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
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
  const refs = draftRefs(notebook);
  const readyToCite = validSet(refs, notebook.ids, all);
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
  const selectedBoth = ["s7", "s8"].every((id) => picked.some((s) => s.id === id && isExample(s)));
  const relatedContext = ["s4", "s5"].every((id) =>
    picked.some((s) => s.id === id && isExample(s)),
  );
  const copyLabel = (s: Study) => {
    const suffix = s.id.match(/~(\d+)$/);
    return suffix ? "导入副本 " + suffix[1] + " · " : "";
  };
  const label = (s: Study) =>
    s.question === examples.find((q) => q.id === s.id)?.question ? exampleTitles[s.id] : s.question;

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
    const el = dialog.current;
    if (!el) return;
    if (mode) {
      if (!el.open) el.showModal();
      el.scrollTop = 0;
      const t = requestAnimationFrame(() => {
        el.querySelector<HTMLElement>("[data-focus]")?.focus();
        if (mode === "read") el.querySelector("mark")?.scrollIntoView({ block: "center" });
        if (mode === "history") el.querySelector<HTMLElement>(".lm-history-target")?.focus();
      });
      return () => cancelAnimationFrame(t);
    } else if (el.open) el.close();
  }, [mode]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !mode) {
        event.preventDefault();
        setFilter("");
        setMode("find");
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [mode]);
  function flash(message: string) {
    clearTimeout(timer.current);
    setNotice(message);
    timer.current = setTimeout(() => setNotice(""), 2300);
  }
  function persist(next: Notebook, volatile = false, sources?: Source[], metadataOnly = false) {
    if (!ready) return false;
    if (volatile) setBook(next);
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
      if (!volatile) setBook(next);
      setError("");
      return true;
    } catch {
      setError("无法保存。请检查浏览器存储权限或剩余空间。");
      return false;
    }
  }
  function update(study: Study, volatile = false) {
    return persist(
      { ...book, studies: book.studies.map((s) => (s.id === study.id ? study : s)) },
      volatile,
    );
  }
  function open(next: Mode) {
    setHighlight(null);
    setFilter("");
    setCustom(next === "edit" ? notebook.question : "");
    setSelection(picked.map((s) => s.id));
    setAttach(true);
    setBack(null);
    setMode(next);
  }
  function startCheck(pair?: Pair) {
    setReviewPair(pair);
    open("review");
  }
  function keepReview(record: Review | undefined, anchors: Anchor[]) {
    if (record)
      try {
        validateReview(record, picked);
      } catch {
        setError("两处引文无法定位，请重新选段。");
        return;
      }
    if (
      anchors.length &&
      (!validSet(anchors, notebook.ids, picked) ||
        (replacing(refs, anchors) &&
          !window.confirm(
            "这两份材料已有其他引用。用本次选段替换草稿中的引用吗？已保存的判断保持原样。",
          )))
    )
      return;
    if (
      !update({
        ...notebook,
        ...(record ? { reviews: [record, ...(notebook.reviews ?? [])] } : {}),
        ...(anchors.length ? { refs: combineRefs(refs, anchors) } : {}),
      })
    )
      return;
    setMode(null);
    if (anchors.length) {
      setEditing(true);
      requestAnimationFrame(() =>
        document.querySelector<HTMLTextAreaElement>(".lm-editor textarea")?.focus(),
      );
    }
    flash(
      record
        ? anchors.length
          ? "已保存核对并引用到草稿"
          : "已保存到核对记录"
        : "已引用到判断草稿",
    );
  }
  function showSource(source: Source, from: Mode | null = null, ref?: Anchor) {
    setReadingRef(ref ?? (!from ? refs.find((r) => r.sourceId === source.id) : undefined));
    setReading(source);
    setBack(from);
    setMode("read");
  }
  function jump(study: Study) {
    if (!persist({ ...book, active: study.id }, true) && !blocked.current) return;
    setEditing(false);
    setMode(null);
    setView("compare");
    window.scrollTo(0, 0);
  }
  function fromSource(study: Study, index: number) {
    if (study.id !== book.active && !persist({ ...book, active: study.id })) return;
    setEditing(false);
    setView("compare");
    setBack(null);
    setHighlight(index);
    setMode("history");
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const question = custom.trim();
    if (!question) return;
    if (mode === "edit") {
      if (
        update(
          question === notebook.question
            ? notebook
            : { ...clearFollowUp(notebook), question, refs: [], closedAt: undefined },
        )
      )
        setMode(null);
      return;
    }
    const found = book.studies.find((s) => s.question === question);
    if (found) {
      jump(found);
      return;
    }
    const ids = suggestEvidence(question, all);
    const study: Study = { id: uid(), question, ids, history: [] };
    if (!persist({ ...book, studies: [study, ...book.studies], active: study.id })) return;
    setView("compare");
    setEditing(false);
    setMode(null);
    window.scrollTo(0, 0);
  }
  function add(input: NewItem, attach: boolean) {
    const same = all.find(
      (s) =>
        s.text === input.text &&
        s.title === input.title &&
        s.url === input.url &&
        s.kind === input.kind &&
        s.thumbnail === input.thumbnail,
    );
    if (same?.absorbedBy || same?.supersededBy) {
      throw new Error("相同素材已归档，可在经典工作台查看。");
    }
    if (same && (!attach || notebook.ids.includes(same.id))) {
      throw new Error("这份素材已在库中，未重复保存。");
    }
    const now = Date.now();
    const source: Source = same ?? { ...input, id: uid(), createdAt: now, openedAt: now };
    const studies = book.studies.map((s) =>
      s.id === notebook.id && attach ? withMaterials(s, [...s.ids, source.id], now) : s,
    );
    if (persist({ ...book, studies }, false, same ? undefined : [source, ...all])) {
      setMode(null);
      flash(same ? "已从素材库加入对照" : attach ? "已加入当前研究" : "素材已保存到本机");
    }
  }
  function save() {
    if (!pending || !draft.trim() || blocked.current) return;
    const next = writeJudgment(notebook, draft, Date.now(), all);
    if (next === notebook) {
      flash("请先确认要引用的摘录");
      return;
    }
    if (update(next)) {
      setEditing(false);
      flash("判断已保存在本机");
    }
  }
  function chooseRefs(next: Anchor[]) {
    if (update({ ...notebook, refs: next })) {
      setEditing(true);
      setMode(null);
    }
  }
  function chooseRef(ref: Anchor) {
    chooseRefs([...refs.filter((r) => r.sourceId !== ref.sourceId), ref]);
  }
  async function copy() {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      flash("已复制判断和所选出处");
    } catch {
      flash("浏览器未允许复制，请检查剪贴板权限");
    }
  }
  function excerpts(items: Anchor[], where: "edit" | "saved" | "history") {
    return (
      <ol className="lm-excerpts">
        {items.map((r, i) => {
          const result = resolveAnchor(r, all);
          const source = all.find((s) => s.id === r.sourceId);
          return (
            <li key={r.sourceId}>
              <button
                disabled={!source}
                className="lm-peek"
                onClick={() =>
                  source && showSource(source, where === "history" ? "history" : null, r)
                }
              >
                {result ? (
                  <>
                    <b>
                      {where === "edit"
                        ? "[" + (notebook.ids.indexOf(r.sourceId) + 1) + "]"
                        : "出处 " + (i + 1)}{" "}
                      · {result.label} · {result.s.title}
                    </b>
                    <span>{result.quote}</span>
                  </>
                ) : (
                  <strong>材料已变动或缺失，旧引用无法定位。请重新选择。</strong>
                )}
              </button>
              {where === "edit" && (
                <button
                  className="lm-tool"
                  aria-label={"移除引用 " + (notebook.ids.indexOf(r.sourceId) + 1)}
                  onClick={() => chooseRefs(items.filter((x) => x !== r))}
                >
                  <X size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ol>
    );
  }
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([asMarkdown(notebook, all)], { type: "text/markdown;charset=utf-8" }),
    );
    a.download =
      (notebook.question.replace(/[\\/:*?"<>|]/g, "").slice(0, 55) || "织识研究") + ".md";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  const sidebar = (
    <>
      <div className="lm-brand">
        <LoomMark />
        <span>织识</span>
        <b>Loom</b>
      </div>
      <button className="lm-primary lm-create" onClick={() => open("new")}>
        <Plus size={18} /> 新建研究
      </button>
      <SidebarScroll>
        <nav aria-label="研究区">
          <button
            className="lm-active"
            onClick={() => {
              setMode(null);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <PanelTop />
            研究台
          </button>
          <button onClick={() => open("library")}>
            <LibraryBig />
            素材库<small>{visible.length}</small>
          </button>
          <button onClick={() => open("revisit")}>
            <ListRestart />
            研究回顾
          </button>
          <button onClick={() => open("notes")}>
            <NotebookPen />
            我的判断{withNotes.length > 0 && <small>{withNotes.length}</small>}
          </button>
          <button onClick={() => open("stars")}>
            <Star />
            星标研究{pinned.length > 0 && <small>{pinned.length}</small>}
          </button>
        </nav>
        <div className="lm-side-label">
          研究记录
          <button title="查找研究  Ctrl / ⌘ K" aria-label="查找研究" onClick={() => open("find")}>
            <Search size={16} />
          </button>
        </div>
        <div className="lm-records">
          {book.studies.map((s) => (
            <button
              key={s.id}
              onClick={() => jump(s)}
              aria-current={s.id === book.active ? "page" : undefined}
              title={copyLabel(s) + s.question}
            >
              <MessageSquare size={15} />
              <span>
                {copyLabel(s)}
                {label(s)}
              </span>
              {s.deferred && !s.closedAt && <small className="lm-wait">待补</small>}
              {s.starred && <Star size={13} fill="currentColor" />}
            </button>
          ))}
        </div>
      </SidebarScroll>
      <div className="lm-foot">
        <button onClick={() => open("data")}>
          <DatabaseBackup size={17} />
          数据与备份
        </button>
        <button onClick={() => open("model")}>
          <PlugZap size={17} /> 模型接入
        </button>
        <button onClick={() => open("help")}>
          <CircleHelp size={17} /> 使用说明
        </button>
        <a href="/kb">
          <ArrowUpRight size={17} /> 经典工作台
        </a>
        <div>
          <span className={error ? "lm-unsaved" : ""} />
          {error ? "存储异常" : "本机存储"}
          <span className="lm-version">设计预览</span>
        </div>
      </div>
    </>
  );
  const list = mode === "notes" ? withNotes : mode === "stars" ? pinned : book.studies;
  const matching = list.filter((s) =>
    (s.question + " " + (s.history[0]?.text ?? "") + " " + (s.followUp?.gap ?? ""))
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  const catalog =
    mode === "read"
      ? back === "library" || back === "choose"
        ? back
        : null
      : mode === "library" || mode === "choose"
        ? mode
        : null;
  function saveIntent(source: Source, value: string) {
    if (isArchived(source)) return false;
    const next = { ...source, intent: value || undefined };
    if (
      !persist(
        book,
        false,
        all.map((s) => (s.id === source.id ? next : s)),
        true,
      )
    )
      return false;
    setReading(next);
    return true;
  }
  function attachCitation(source: Source, r: Anchor) {
    if (
      replacing(refs, [r]) &&
      !window.confirm("用本次选段替换草稿中的旧引用吗？已保存的判断不受影响。")
    )
      return;
    try {
      if (!update(citeFromLibrary(notebook, source, r, Date.now()))) return;
      setEditing(true);
      setMode(null);
      flash("已引用到判断草稿");
      requestAnimationFrame(() =>
        document.querySelector<HTMLTextAreaElement>(".lm-editor textarea")?.focus(),
      );
    } catch {
      setError("引用已失效，请回到素材库重新选段。");
    }
  }
  function applySelection() {
    const remaining = refs.filter((r) => selection.includes(r.sourceId));
    if (
      composing &&
      remaining.length !== refs.length &&
      !window.confirm("移出素材也会移除草稿中对应的引用。已保存的判断不受影响，继续吗？")
    )
      return;
    if (
      update({
        ...withMaterials(notebook, selection, Date.now()),
        refs: composing ? remaining : undefined,
      })
    )
      setMode(null);
  }
  const search = (placeholder: string) => (
    <label className="lm-search">
      <Search size={17} />
      <input
        data-focus
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
    </label>
  );
  if (initialError) {
    const paused = initialError === pausedMessage;
    return (
      <main className="loom-desk lm-rescue">
        <section>
          <LoomMark />
          <h1>{paused ? "已回退到迁移前" : "本机数据未载入"}</h1>
          <p>
            {paused
              ? "旧版原始数据已恢复。重新合并后即可继续使用共享素材库。"
              : initialError + "。原数据已保留，本页已停止写入。"}
          </p>
          {paused ? (
            <>
              <button
                className="lm-primary"
                onClick={async () => {
                  try {
                    await openWorkspace({ resume: true, study: true });
                    window.location.reload();
                  } catch (e) {
                    setInitialError((e as Error).message);
                  }
                }}
              >
                重新迁移
              </button>
              <button
                className="lm-outline"
                onClick={async () => {
                  try {
                    const previous = await getPoint();
                    if (!previous) throw new Error("还原点不存在");
                    await undo("last", previous.at);
                    window.location.reload();
                  } catch (e) {
                    setInitialError((e as Error).message);
                  }
                }}
              >
                撤销回退
              </button>
            </>
          ) : (
            <button className="lm-outline" onClick={() => window.location.reload()}>
              重新读取
            </button>
          )}
        </section>
      </main>
    );
  }
  return (
    <div className={"loom-desk" + (collapsed ? " lm-compact" : "")}>
      <aside className="lm-side">{sidebar}</aside>
      <main className="lm-main" aria-busy={!ready}>
        <header className="lm-toolbar">
          <button
            className="lm-tool lm-desktop"
            aria-label={collapsed ? "展开侧栏" : "收起侧栏"}
            title={collapsed ? "展开侧栏" : "收起侧栏"}
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft />
          </button>
          <button className="lm-tool lm-mobile" aria-label="打开菜单" onClick={() => open("menu")}>
            <Menu />
          </button>
          <span className="lm-separator" />
          <span className="lm-desktop">研究台</span>
          <span className="lm-mobile lm-mini-brand">
            <LoomMark /> 织识
          </span>
          <ChevronRight className="lm-desktop lm-fade" size={14} />
          <span className="lm-trail lm-desktop">{label(notebook)}</span>
          <div className="lm-tools">
            <button
              className="lm-tool"
              aria-label="星标当前研究"
              title={notebook.starred ? "取消星标" : "添加星标"}
              aria-pressed={!!notebook.starred}
              onClick={() => {
                if (update({ ...notebook, starred: !notebook.starred }))
                  flash(notebook.starred ? "已取消星标" : "已添加到星标研究");
              }}
            >
              <Star fill={notebook.starred ? "currentColor" : "none"} />
            </button>
            <button
              className="lm-tool"
              onClick={download}
              aria-label="导出研究笔记"
              title="导出 Markdown 研究笔记"
            >
              <ArrowDownToLine />
              <span className="lm-desktop">导出</span>
            </button>
            <span className="lm-separator" />
            <button className="lm-outline" onClick={() => open("add")}>
              <Plus size={16} />
              添加素材
            </button>
          </div>
        </header>
        <div className="lm-sheet">
          {error && (
            <p className="lm-warning" role="alert">
              {error}{" "}
              <button className="lm-inline" onClick={() => window.location.reload()}>
                刷新页面
              </button>
            </p>
          )}
          <section className="lm-hero">
            <Threadscape />
            <div className={"lm-title" + (notebook.question.length > 17 ? " lm-long" : "")}>
              <span className="lm-eyebrow">研究问题</span>
              <h1>
                {notebook.question}
                <button
                  className="lm-tool"
                  onClick={() => open("edit")}
                  aria-label="修改问题"
                  title="修改问题"
                >
                  <PencilLine />
                </button>
              </h1>
              <div className="lm-meta">
                <Layers3 size={15} />
                {picked.length} 条对照素材
                <i />
                {notebook.deferred
                  ? "待补材料"
                  : composing && pending
                    ? "草稿已保留"
                    : last
                      ? "已记录判断"
                      : "待记录判断"}
              </div>
            </div>
          </section>
          <section aria-label="研究材料">
            {picked.length < notebook.ids.length && (
              <p className="lm-warning">已归档或缺失的素材已移出本次对照。历史判断仍可回看。</p>
            )}
            <div className="lm-tabs">
              <button aria-pressed={view === "compare"} onClick={() => setView("compare")}>
                <Columns2 />
                证据对照
              </button>
              <button aria-pressed={view === "extract"} onClick={() => setView("extract")}>
                <Quote />
                {picked.length > 0 &&
                picked.every((s) => isExample(s) && (s.id === "s7" || s.id === "s8"))
                  ? "原文摘录"
                  : "素材摘录"}
              </button>
              <button aria-pressed={view === "cloud"} onClick={() => setView("cloud")}>
                <Cloud />
                云端分析
              </button>
              <button className="lm-adjust" onClick={() => open("choose")}>
                <ListFilter />
                调整素材
              </button>
            </div>
            <div hidden={view !== "cloud"}>
              <CloudAnalysis
                key={JSON.stringify([notebook.id, notebook.question, notebook.ids])}
                sources={picked}
                question={notebook.question}
                connection={connection}
                configure={() => open("model")}
                inspect={(s, r) => showSource(s, null, r)}
                choose={() => open("choose")}
                flash={flash}
                blocked={blocked.current}
                review={startCheck}
              />
            </div>
            {view !== "cloud" && (
              <>
                <div className="lm-grid">
                  {picked.map((s, i) => (
                    <Evidence
                      key={s.id}
                      item={s}
                      clipText={clips.get(s.id)}
                      index={i}
                      extract={view === "extract"}
                      open={() => showSource(s)}
                    />
                  ))}
                </div>
                {!picked.length && (
                  <div className="lm-blank">
                    <TextSearch />
                    <h3>还没有可对照的材料</h3>
                    <p>请核对对象和时间是否同时有依据，也可以手动选择或补充材料。</p>
                    <button className="lm-outline" onClick={() => open("choose")}>
                      从素材库选择
                    </button>
                  </div>
                )}
                {(selectedBoth || relatedContext) && (
                  <div className="lm-insight">
                    <GitCompareArrows size={19} />
                    <b>对照提示</b>
                    <span>
                      {selectedBoth
                        ? "独立编程和维护熟悉的项目是两种任务。耗时各以本研究的对照组为基准。"
                        : "模型能容纳长文本，和它能否准确调用中间的信息，是两个不同的问题。"}
                    </span>
                  </div>
                )}
              </>
            )}
          </section>
          {(picked.length >= 2 || !!notebook.reviews?.length) && (
            <div className="lm-check-entry">
              {picked.length >= 2 && (
                <button className="lm-inline" onClick={() => startCheck()}>
                  <BookOpenCheck size={16} />
                  核对证据
                </button>
              )}
              {notebook.reviews?.length ? (
                <button className="lm-inline" onClick={() => open("checks")}>
                  核对记录 · {notebook.reviews.length}
                  <ChevronRight size={14} />
                </button>
              ) : (
                <span>对照两处原文，记录你的看法</span>
              )}
            </div>
          )}
          <section className="lm-opinion" id="judgment">
            <div className="lm-subhead">
              <Feather size={20} />
              <h2>我的判断</h2>
              {notebook.history.length > 0 && (
                <button className="lm-inline" onClick={() => open("history")}>
                  <History size={15} />
                  历史记录
                </button>
              )}
            </div>
            {notebook.closedAt && (
              <div className="lm-restore-return">
                已结束回顾，资料和判断仍会保留
                <button
                  className="lm-inline"
                  onClick={() => update({ ...notebook, closedAt: undefined })}
                >
                  恢复回顾
                </button>
              </div>
            )}
            {notebook.deferred && (
              <div className="lm-gap-note">
                <label htmlFor="lm-missing">
                  <BookmarkPlus size={16} />
                  还缺什么证据？
                </label>
                <button className="lm-inline" onClick={() => open("revisit")}>
                  查看回顾
                  <ChevronRight size={15} />
                </button>
                <textarea
                  id="lm-missing"
                  rows={2}
                  maxLength={400}
                  value={notebook.followUp?.gap ?? ""}
                  onChange={(e) =>
                    update(
                      {
                        ...postpone(notebook, Date.now(), e.target.value),
                        closedAt: notebook.closedAt,
                      },
                      true,
                    )
                  }
                  placeholder="例如，团队维护旧项目的耗时和返工记录（选填）"
                />
                <small>单独保存到本机。打开回顾时，用这里的内容查找新素材。</small>
              </div>
            )}
            {last && !composing ? (
              <div className="lm-saved">
                {changedContext && (
                  <p className="lm-warning">此判断对应保存时的问题与材料。复制时将保留原问题。</p>
                )}
                <p>{last.text}</p>
                {last.refs?.length ? (
                  excerpts(last.refs, "saved")
                ) : (
                  <p className="lm-warning">旧判断没有单独标明引用，可在修改时补选。</p>
                )}
                <div>
                  <span>
                    <Check size={14} />{" "}
                    {last.confirmedAt
                      ? "维持原判 · " + when(last.confirmedAt)
                      : "已保存 · " + when(last.at)}
                  </span>
                  {last.refs?.length ? (
                    <button className="lm-inline" disabled={!copyText} onClick={copy}>
                      <Copy size={14} />
                      复制并附出处
                    </button>
                  ) : null}
                  <button className="lm-outline" onClick={() => setEditing(true)}>
                    <PencilLine size={15} />
                    修改判断
                  </button>
                </div>
              </div>
            ) : (
              <div className="lm-editor">
                {picked.length > 0 && (
                  <section className="lm-cite" aria-label="选择判断依据">
                    <span>
                      <Quote size={14} />
                      引用依据
                    </span>
                    {picked.map((s, i) => {
                      const selected = refs.find((r) => r.sourceId === s.id);
                      const suggestion = proposals.find((r) => r.sourceId === s.id);
                      return (
                        <button
                          key={s.id}
                          aria-pressed={!!selected}
                          aria-label={(selected ? "取消引用 " : "引用 ") + (i + 1)}
                          title={suggestion ? s.title : "打开材料，手动选择段落"}
                          onClick={() =>
                            selected
                              ? chooseRefs(refs.filter((r) => r !== selected))
                              : suggestion
                                ? chooseRef(suggestion)
                                : showSource(s)
                          }
                        >
                          {selected ? <Check size={13} /> : <Plus size={13} />} [{i + 1}]
                        </button>
                      );
                    })}
                    {picked.length > 1 &&
                      proposals.length === picked.length &&
                      refs.length < picked.length && (
                        <button
                          className="lm-all"
                          onClick={() =>
                            chooseRefs(
                              proposals.map(
                                (r) => refs.find((x) => x.sourceId === r.sourceId) ?? r,
                              ),
                            )
                          }
                        >
                          引用这组对照
                        </button>
                      )}
                  </section>
                )}
                {!!refs.length && excerpts(refs, "edit")}
                <textarea
                  aria-label="写下我的判断"
                  value={draft}
                  rows={2}
                  maxLength={4000}
                  placeholder={
                    notebook.deferred || !picked.length
                      ? "写下你的初步想法，选好引用后再保存判断…"
                      : "这些证据给了你什么启发？写下你的判断和理由…"
                  }
                  onChange={(e) => update({ ...notebook, draft: e.target.value }, true)}
                  onKeyDown={(e) => {
                    if (
                      (e.ctrlKey || e.metaKey) &&
                      e.key === "Enter" &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      save();
                    }
                  }}
                />
                <div>
                  <span className="lm-saveinfo">
                    {error
                      ? "请导出保留草稿"
                      : draft.trim() && !refs.length
                        ? picked.length
                          ? "草稿已保留 · 请选引用"
                          : "草稿已保留 · 请补材料"
                        : pending && draft.trim()
                          ? "草稿已在本机保留"
                          : last
                            ? "保存后可回看旧判断"
                            : !refs.length && picked.length
                              ? "先选摘录，再保存判断"
                              : "仅保存在本机"}
                  </span>
                  {!notebook.deferred && (
                    <button
                      className="lm-inline lm-defer"
                      onClick={() => {
                        if (update(postpone(notebook, Date.now()))) {
                          requestAnimationFrame(() =>
                            document.getElementById("lm-missing")?.focus(),
                          );
                          flash("已标记待补，未新增判断");
                          setEditing(false);
                        }
                      }}
                    >
                      <BookmarkPlus size={15} />
                      暂不判断
                    </button>
                  )}
                  {notebook.deferred && (
                    <button
                      className="lm-inline"
                      onClick={() => {
                        if (
                          !notebook.followUp?.gap.trim() ||
                          window.confirm("取消待补会移除待补说明，保留判断和草稿。继续吗？")
                        )
                          update(clearFollowUp(notebook));
                      }}
                    >
                      取消待补
                    </button>
                  )}
                  {last && !notebook.deferred && (
                    <button
                      className="lm-inline"
                      onClick={() => {
                        if (
                          update({
                            ...notebook,
                            draft: undefined,
                            refs: undefined,
                          })
                        )
                          setEditing(false);
                      }}
                    >
                      取消
                    </button>
                  )}
                  <button
                    className="lm-primary"
                    onClick={save}
                    disabled={!pending || !draft.trim() || !readyToCite || blocked.current}
                    title="Ctrl / ⌘ + Enter"
                  >
                    保存判断
                    <Check size={16} />
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
      <dialog
        className={
          "lm-dialog" +
          (catalog
            ? " lm-library-dialog"
            : mode === "menu"
              ? " lm-menu"
              : mode === "review"
                ? " lm-review-dialog"
                : mode === "revisit"
                  ? " lm-return-dialog"
                  : "")
        }
        ref={dialog}
        aria-label={mode ? titles[mode] : "对话框"}
        onCancel={() => setMode(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const r = e.currentTarget.getBoundingClientRect();
            if (
              e.clientX < r.left ||
              e.clientX > r.right ||
              e.clientY < r.top ||
              e.clientY > r.bottom
            )
              setMode(null);
          }
        }}
      >
        {mode === "menu" ? (
          <div className="lm-side">
            {sidebar}
            <button aria-label="关闭" className="lm-close lm-tool" onClick={() => setMode(null)}>
              <X />
            </button>
          </div>
        ) : (
          mode && (
            <>
              <div className="lm-dialog-title">
                {mode === "read" && back && (
                  <button className="lm-tool" aria-label="返回" onClick={() => setMode(back)}>
                    <ArrowLeft />
                  </button>
                )}
                <h2>{titles[mode]}</h2>
                <button className="lm-tool" aria-label="关闭" onClick={() => setMode(null)}>
                  <X />
                </button>
              </div>
              {error && (
                <p className="lm-warning" role="alert">
                  {error}
                </p>
              )}
              {mode === "revisit" && (
                <RevisitPanel
                  studies={book.studies}
                  sources={all}
                  update={update}
                  locked={blocked.current || !ready}
                  inspect={(s, r) => showSource(s, "revisit", r)}
                  create={() => open("new")}
                  resume={(s) => {
                    jump(s);
                    if (!s.closedAt)
                      requestAnimationFrame(() =>
                        document.getElementById("judgment")?.scrollIntoView({ block: "start" }),
                      );
                  }}
                />
              )}
              {mode === "review" && picked.length >= 2 && (
                <ReviewPanel
                  sources={picked}
                  question={notebook.question}
                  initial={reviewPair}
                  disabled={blocked.current || !ready}
                  save={(r, cite) => keepReview(r, cite ? r.refs : [])}
                />
              )}
              {mode === "checks" && (
                <ReviewLog
                  records={notebook.reviews ?? []}
                  sources={all}
                  current={picked.map((s) => s.id)}
                  inspect={(s, r) => showSource(s, "checks", r)}
                  cite={(anchors) => keepReview(undefined, anchors)}
                />
              )}
              {mode === "model" && (
                <ModelPanel
                  connection={connection}
                  done={(msg) => {
                    setMode(null);
                    flash(msg);
                  }}
                />
              )}
              {(mode === "new" || mode === "edit") && (
                <form onSubmit={submit}>
                  <label>
                    你想弄清什么问题？
                    <textarea
                      data-focus
                      value={custom}
                      onChange={(e) => setCustom(e.target.value)}
                      placeholder="例如，长上下文有哪些局限？"
                      maxLength={135}
                      rows={3}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          submit(e);
                        }
                      }}
                    />
                  </label>
                  <p>
                    {mode === "new"
                      ? "在本机素材库中检索，之后可手动调整。"
                      : "修改问题会保留当前素材和判断，清除待补说明与回顾状态。需要重新检索时，请新建研究。"}
                  </p>
                  <div className="lm-actions">
                    <button className="lm-primary" disabled={!custom.trim()}>
                      {mode === "new" ? "开始研究" : "保存修改"}
                      <ArrowRight size={16} />
                    </button>
                  </div>
                </form>
              )}
              {catalog && (
                <Catalog
                  sources={all}
                  studies={book.studies}
                  current={notebook}
                  choose={catalog === "choose"}
                  selected={catalog === "choose" ? selection : notebook.ids}
                  inspect={(source) => showSource(source, catalog)}
                  hidden={mode === "read"}
                  query={filter}
                  setQuery={setFilter}
                  locked={!ready || blocked.current}
                  toggle={(s) => {
                    if (catalog === "library") return update(addToStudy(notebook, s, Date.now()));
                    setSelection((prev) =>
                      prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                    );
                    return true;
                  }}
                  apply={applySelection}
                  add={() => {
                    open("add");
                    setAttach(false);
                  }}
                />
              )}
              {(mode === "notes" || mode === "find" || mode === "stars") && (
                <>
                  {list.length > 0 && search("查找问题或判断")}
                  <div className="lm-options">
                    {matching.map((s) => (
                      <button key={s.id} className="lm-option" onClick={() => jump(s)}>
                        <BookOpen size={18} />
                        <span>
                          {copyLabel(s)}
                          {s.question}
                          {s.history.length > 0 && <small>{s.history[0].text}</small>}
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </div>
                  {!matching.length && (
                    <div className="lm-blank">
                      <FolderOpen />
                      <p>
                        {filter
                          ? "没有匹配的研究"
                          : mode === "stars"
                            ? "点研究页右上角的星标，把常用研究放在这里。"
                            : "在研究页写下并保存你的判断，就能在这里回看。"}
                      </p>
                    </div>
                  )}
                </>
              )}
              {mode === "data" && (
                <DataPanel
                  disabled={blocked.current || !!error || !ready}
                  baseline={saved.current}
                />
              )}
              {mode === "add" && (
                <ImportSource add={add} attachDefault={attach} temporary={connection.temporary} />
              )}
              {mode === "read" && reading && catalog && (
                <CatalogReader
                  key={reading.id}
                  source={reading}
                  query={filter}
                  locked={!ready || blocked.current}
                  cited={refs.find((r) => r.sourceId === reading.id)}
                  attached={notebook.ids.includes(reading.id)}
                  save={catalog === "library" ? (value) => saveIntent(reading, value) : undefined}
                  choose={catalog === "library" ? (r) => attachCitation(reading, r) : undefined}
                />
              )}
              {mode === "read" && reading && !catalog && (
                <Reading
                  item={reading}
                  selected={readingRef}
                  cited={refs.find((r) => r.sourceId === reading.id)}
                  choose={!back && notebook.ids.includes(reading.id) ? chooseRef : undefined}
                />
              )}
              {mode === "read" && reading && catalog !== "choose" && (
                <Backlinks source={reading} studies={book.studies} open={fromSource} />
              )}
              {mode === "history" && (
                <div className="lm-log">
                  {notebook.history.map((h, i) => (
                    <article
                      key={i}
                      className={highlight === i ? "lm-history-target" : undefined}
                      tabIndex={-1}
                    >
                      <h3>
                        {i === 0 ? "当前判断" : "上次判断"} · {when(h.at)}
                      </h3>
                      <p>{h.text}</p>
                      {h.confirmedAt && <small>维持原判 · {when(h.confirmedAt)}</small>}
                      {!!h.refs?.length && excerpts(h.refs, "history")}
                      <details>
                        <summary>保存时的问题和素材</summary>
                        <p>{h.question ?? notebook.question}</p>
                        {(h.ids ?? notebook.ids)
                          .map((id) => all.find((s) => s.id === id))
                          .map(
                            (s) =>
                              s && (
                                <button
                                  className="lm-inline"
                                  key={s.id}
                                  onClick={() => showSource(s, "history")}
                                >
                                  <FileText size={14} />
                                  {s.title}
                                </button>
                              ),
                          )}
                      </details>
                    </article>
                  ))}
                </div>
              )}
              {mode === "help" && (
                <div className="lm-log">
                  <article>
                    <h3>查找并引用素材</h3>
                    <p>
                      在素材库里输入原文中的字词。标题、正文优先显示，收藏理由和标签单列。点素材可切换匹配位置，按段引用。只点「加入对照」会保留原有引用。「已引用」统计能从正式判断定位到的有效引用，包含历史版本。
                    </p>
                  </article>
                  <article>
                    <h3>选段与逐句核对</h3>
                    <p>新导入的文字 PDF 可以按页查找。长文会按研究问题选择一处连续片段，找不到明确位置时先展示开头。展开「核对发送内容」可换段。云端问答和简报会在本机标出待核对的句子。点「发送并核对」会单独调用模型，发送范围可提前查看。模型意见不会自动写入判断。</p>
                  </article>
                  <article>
                    <h3>研究回顾</h3>
                    <p>
                      点「暂不判断」可以记下待补的证据。有已存判断时，先点「修改判断」。从左侧打开「研究回顾」，检查失效引用、主动补入的材料和本机正文匹配。忽略只隐藏该版本的提示。结束回顾后可在「已结束」恢复。在来源详情下方可查看引用过它的判断。
                    </p>
                  </article>
                  <article>
                    <h3>从一个问题开始</h3>
                    <p>
                      点击「新建研究」，从共享素材库中检索。点「添加素材」可以粘贴文字、读取网页、导入
                      PDF、文本文件或图片。点「调整素材」可以自行选取来源，也可以在素材库中查看全文。
                    </p>
                  </article>
                  <article>
                    <h3>怎样理解对照图</h3>
                    <p>
                      两张示例卡各以本研究的对照组耗时为
                      100。条形长度表示相对耗时。两项研究使用不同的任务和样本，条形不能跨卡比较绝对时间。点「查看研究依据」可核对论文。
                    </p>
                  </article>
                  <article>
                    <h3>按需使用云端模型</h3>
                    <p>
                      在「云端分析」中选择关系与冲突、问答或简报。展开「核对发送内容」查看本次材料，点运行按钮后才会发送。云端重算只分析当前对照素材。结果在切换问题、更改素材或刷新页面时清除。AI
                      结果不会写入你的判断。
                    </p>
                  </article>
                  <article>
                    <h3>选择判断依据</h3>
                    <p>
                      在「核对证据」中对照两份材料并记录理由。勾选「同时引用到判断草稿」可带入两处原文，核对记录会随笔记导出。点编号引用对应卡片的摘录，或在详情里逐段选择。每份素材可选一段，点已选摘录能核对上下文。证据不足时可先标为待补。「复制并附出处」只复制这次保存的问题、判断和已选摘录。导出研究笔记会包含草稿、历史及所有当前对照素材的摘要。
                    </p>
                  </article>
                  <article>
                    <h3>数据和快捷键</h3>
                    <p>
                      研究台与经典工作台在同一浏览器站点共享素材，已归档材料不参与新研究。清除网站数据前，请从「数据与备份」导出完整备份。⌘
                      或 Ctrl + K 查找研究，⌘ 或 Ctrl + Enter 保存判断。
                    </p>
                  </article>
                </div>
              )}
            </>
          )
        )}
      </dialog>
      {notice && (
        <div role="status" className="lm-toast">
          <Check size={16} />
          {notice}
        </div>
      )}
    </div>
  );
}
