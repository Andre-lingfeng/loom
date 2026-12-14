"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleHelp,
  Columns2,
  Feather,
  FileText,
  GitCompareArrows,
  History,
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
  bookKey,
  readBook,
  exampleBook,
  library,
  suggestEvidence,
  writeJudgment,
  asMarkdown,
} from "@/lib/kb/study";
import type { Notebook, Study } from "@/lib/kb/study";
import { LoomMark, Threadscape } from "./Threadscape";
import { Emblem, Evidence, Reading } from "./Evidence";

const titles = {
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
  const [mode, setMode] = useState<Mode | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [extract, setExtract] = useState(false);
  const [editing, setEditing] = useState(false);
  const [filter, setFilter] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [reading, setReading] = useState<Source | null>(null);
  const [back, setBack] = useState<Mode | null>(null);
  const [attach, setAttach] = useState(true);
  const [custom, setCustom] = useState("");
  const [formError, setFormError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const saved = useRef<string | null>(null);
  const blocked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notebook = book.studies.find((s) => s.id === book.active) ?? book.studies[0];
  const all = useMemo(() => library(book), [book.added]);
  const picked = notebook.ids
    .map((id) => all.find((s) => s.id === id))
    .filter((s): s is Source => !!s);
  const last = notebook.history[0];
  const draft = notebook.draft ?? last?.text ?? "";
  const pending = draft.trim() !== (last?.text ?? "");
  const changedContext =
    last &&
    last.question &&
    (last.question !== notebook.question || last.ids?.join(",") !== notebook.ids.join(","));
  const withNotes = book.studies.filter((s) => s.history.length > 0);
  const pinned = book.studies.filter((s) => s.starred);
  const selectedBoth = ["s7", "s8"].every((id) => notebook.ids.includes(id));
  const relatedContext = ["s4", "s5"].every((id) => notebook.ids.includes(id));
  const label = (s: Study) =>
    s.question === examples.find((q) => q.id === s.id)?.question ? exampleTitles[s.id] : s.question;

  useEffect(() => {
    try {
      saved.current = localStorage.getItem(bookKey);
      setBook(readBook(saved.current));
    } catch {
      blocked.current = true;
      setError("研究记录无法读取。已停止写入，当前显示示例。");
    }
    function otherTab(e: StorageEvent) {
      if (e.key === bookKey || e.key === null) {
        blocked.current = true;
        setError("另一页面更改了研究记录，请先导出本页草稿，再刷新页面。");
      }
    }
    window.addEventListener("storage", otherTab);
    setReady(true);
    return () => {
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
      const t = requestAnimationFrame(() => el.querySelector<HTMLElement>("[data-focus]")?.focus());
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
  function persist(next: Notebook, volatile = false) {
    if (!ready) return false;
    if (volatile) setBook(next);
    if (blocked.current) return false;
    try {
      if (localStorage.getItem(bookKey) !== saved.current) {
        blocked.current = true;
        setError("本地研究已更新。请导出草稿，再刷新页面。");
        return false;
      }
      const raw = JSON.stringify(next);
      localStorage.setItem(bookKey, raw);
      saved.current = raw;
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
    setFilter("");
    setCustom(next === "edit" ? notebook.question : "");
    setSelection(notebook.ids);
    setFormError("");
    setAttach(true);
    setBack(null);
    setMode(next);
  }
  function showSource(source: Source, from: Mode | null = null) {
    setReading(source);
    setBack(from);
    setMode("read");
  }
  function jump(study: Study) {
    if (!persist({ ...book, active: study.id }, true) && !blocked.current) return;
    setEditing(false);
    setMode(null);
    setExtract(false);
    window.scrollTo(0, 0);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const question = custom.trim();
    if (!question) return;
    if (mode === "edit") {
      if (update({ ...notebook, question })) setMode(null);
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
    setExtract(false);
    setEditing(false);
    setMode(null);
    window.scrollTo(0, 0);
  }
  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const read = (name: string) => String(values.get(name) || "").trim();
    const title = read("title"),
      text = read("text"),
      url = read("url");
    if (!text || !title) {
      setFormError("请填写标题和正文");
      return;
    }
    if (url && !/^https?:\/\//i.test(url)) {
      setFormError("仅支持 http 或 https 来源链接");
      return;
    }
    const source: Source = {
      id: uid(),
      title,
      kind: url ? "url" : "text",
      url: url || undefined,
      text,
      tags: [],
      summary: text.slice(0, 145) + (text.length > 145 ? "…" : ""),
      createdAt: Date.now(),
      openedAt: Date.now(),
    };
    const studies = book.studies.map((s) =>
      s.id === notebook.id && attach ? { ...s, ids: [...s.ids, source.id] } : s,
    );
    if (persist({ ...book, added: [source, ...book.added], studies })) {
      setMode(null);
      flash(attach ? "已加入当前研究" : "素材已保存到本机");
    }
  }
  function save() {
    if (!pending || !draft.trim()) return;
    if (update(writeJudgment(notebook, draft, Date.now()))) {
      setEditing(false);
      flash("判断已保存在本机");
    }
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
          素材库<small>{all.length}</small>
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
            title={s.question}
          >
            <MessageSquare size={15} />
            <span>{label(s)}</span>
            {s.starred && <Star size={13} fill="currentColor" />}
          </button>
        ))}
      </div>
      <div className="lm-foot">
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
    (s.question + " " + (s.history[0]?.text ?? "")).toLowerCase().includes(filter.toLowerCase()),
  );
  const materials = all.filter((s) =>
    (s.title + " " + s.text).toLowerCase().includes(filter.toLowerCase()),
  );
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
              {error}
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
                {last ? "已记录判断" : notebook.draft ? "草稿已保留" : "待记录判断"}
              </div>
            </div>
          </section>
          <section aria-label="研究材料">
            <div className="lm-tabs">
              <button aria-pressed={!extract} onClick={() => setExtract(false)}>
                <Columns2 />
                证据对照
              </button>
              <button aria-pressed={extract} onClick={() => setExtract(true)}>
                <Quote />
                {picked.length > 0 && picked.every((s) => s.id === "s7" || s.id === "s8")
                  ? "原文摘录"
                  : "素材摘录"}
              </button>
              <button className="lm-adjust" onClick={() => open("choose")}>
                <ListFilter />
                调整素材
              </button>
            </div>
            <div className="lm-grid">
              {picked.map((s, i) => (
                <Evidence
                  key={s.id}
                  item={s}
                  index={i}
                  extract={extract}
                  open={() => showSource(s)}
                />
              ))}
            </div>
            {!picked.length && (
              <div className="lm-blank">
                <TextSearch />
                <h3>还没有可对照的材料</h3>
                <p>可以从素材库选择，也可以粘贴一段新材料。</p>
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
          </section>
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
            {last && !editing && !pending ? (
              <div className="lm-saved">
                {changedContext && (
                  <p className="lm-warning">
                    保存后问题或素材有变动。可在历史记录中查看当时的依据。
                  </p>
                )}
                <p>{last.text}</p>
                <div>
                  <span>
                    <Check size={14} /> 已保存 · {when(last.at)}
                  </span>
                  <button className="lm-outline" onClick={() => setEditing(true)}>
                    <PencilLine size={15} />
                    修改判断
                  </button>
                </div>
              </div>
            ) : (
              <div className="lm-editor">
                <textarea
                  aria-label="写下我的判断"
                  value={draft}
                  rows={2}
                  maxLength={4000}
                  placeholder="这些证据给了你什么启发？写下你的判断和理由…"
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
                      : pending
                        ? "草稿已在本机保留"
                        : last
                          ? "保存后可回看旧判断"
                          : "仅保存在本机"}
                  </span>
                  {last && (
                    <button
                      className="lm-inline"
                      onClick={() => {
                        if (update({ ...notebook, draft: undefined })) setEditing(false);
                      }}
                    >
                      取消
                    </button>
                  )}
                  <button
                    className="lm-primary"
                    onClick={save}
                    disabled={!pending || !draft.trim() || blocked.current}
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
        className={"lm-dialog" + (mode === "menu" ? " lm-menu" : "")}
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
                      : "修改问题会保留当前素材和判断。需要重新检索时，请新建研究。"}
                  </p>
                  <div className="lm-actions">
                    <button className="lm-primary" disabled={!custom.trim()}>
                      {mode === "new" ? "开始研究" : "保存修改"}
                      <ArrowRight size={16} />
                    </button>
                  </div>
                </form>
              )}
              {(mode === "library" || mode === "choose") && (
                <>
                  {search("搜索素材标题或正文")}
                  <div className="lm-options">
                    {materials.map((s) => {
                      const checked = selection.includes(s.id);
                      return (
                        <button
                          className="lm-option"
                          key={s.id}
                          aria-pressed={mode === "choose" ? checked : undefined}
                          onClick={() =>
                            mode === "library"
                              ? showSource(s, "library")
                              : setSelection(
                                  checked
                                    ? selection.filter((id) => id !== s.id)
                                    : [...selection, s.id],
                                )
                          }
                        >
                          <Emblem id={s.id} />
                          <span>{s.title}</span>
                          {mode === "choose" ? (
                            <i>{checked && <Check size={14} />}</i>
                          ) : (
                            <ChevronRight size={16} />
                          )}
                        </button>
                      );
                    })}
                    {!materials.length && <p>没有找到相关素材</p>}
                  </div>
                  <div className="lm-actions">
                    {mode === "choose" ? (
                      <>
                        <span>已选 {selection.length} 条</span>
                        <button
                          className="lm-primary"
                          onClick={() => {
                            if (update({ ...notebook, ids: selection })) setMode(null);
                          }}
                        >
                          应用选择
                          <Check size={16} />
                        </button>
                      </>
                    ) : (
                      <button
                        className="lm-primary"
                        onClick={() => {
                          open("add");
                          setAttach(false);
                        }}
                      >
                        <Plus size={16} />
                        添加素材
                      </button>
                    )}
                  </div>
                </>
              )}
              {(mode === "notes" || mode === "find" || mode === "stars") && (
                <>
                  {list.length > 0 && search("查找问题或判断")}
                  <div className="lm-options">
                    {matching.map((s) => (
                      <button key={s.id} className="lm-option" onClick={() => jump(s)}>
                        <BookOpen size={18} />
                        <span>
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
              {mode === "add" && (
                <form onSubmit={add}>
                  <label>
                    标题
                    <input
                      required
                      name="title"
                      data-focus
                      maxLength={180}
                      placeholder="给素材起个名字"
                    />
                  </label>
                  <label>
                    素材正文
                    <textarea
                      required
                      name="text"
                      rows={5}
                      placeholder="粘贴原文、读书笔记或访谈摘录…"
                      maxLength={50000}
                    />
                  </label>
                  <label>
                    来源链接（选填）
                    <input type="url" name="url" placeholder="https://" />
                  </label>
                  <label className="lm-tick">
                    <input
                      type="checkbox"
                      checked={attach}
                      onChange={(e) => setAttach(e.target.checked)}
                    />
                    加入当前研究
                  </label>
                  {formError && (
                    <p role="alert" className="lm-warning">
                      {formError}
                    </p>
                  )}
                  <div className="lm-actions">
                    <button className="lm-primary">
                      <Plus size={16} />
                      保存素材
                    </button>
                  </div>
                </form>
              )}
              {mode === "read" && reading && <Reading item={reading} />}
              {mode === "history" && (
                <div className="lm-log">
                  {notebook.history.map((h, i) => (
                    <article key={h.at}>
                      <h3>
                        {i === 0 ? "当前判断" : "上次判断"} · {when(h.at)}
                      </h3>
                      <p>{h.text}</p>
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
                    <h3>从一个问题开始</h3>
                    <p>
                      点击「新建研究」，从本机的示例和你添加的文本中检索。点「调整素材」可以自行选取来源，也可以在素材库中查看全文。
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
                    <h3>数据和快捷键</h3>
                    <p>
                      预览使用独立的浏览器存储，和经典工作台互不影响。清除网站数据会丢失记录，请先用顶部导出按钮保留笔记。⌘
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
