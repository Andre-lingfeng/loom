import { useLocalFile } from "../runtime";
import { SidebarScroll } from "../SidebarScroll";
import {
  ArrowDownToLine,
  DatabaseBackup,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  PlugZap,
  ListRestart,
  LibraryBig,
  MessageSquare,
  NotebookPen,
  PanelLeft,
  PencilLine,
  Plus,
  Search,
  Star,
  Menu,
  Layers3,
  PanelTop,
} from "lucide-react";
import { LoomMark, Threadscape } from "../Threadscape";
import { label, copyLabel } from "./labels";
import type { Workspace } from "./useWorkspace";
import type { ActiveStudy } from "./useActiveStudy";
import type { Navigation } from "./useNavigation";

export function Sidebar({
  workspace,
  study,
  nav,
}: {
  workspace: Pick<Workspace, "book" | "error">;
  study: Pick<ActiveStudy, "visible" | "pinned" | "withNotes">;
  nav: Pick<Navigation, "open" | "jump" | "setMode">;
}) {
  const { book, error } = workspace;
  const localFile = useLocalFile();
  const { visible, pinned, withNotes } = study;
  const { open, jump, setMode } = nav;
  return (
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
        {!localFile && (
          <button onClick={() => open("model")}>
            <PlugZap size={17} /> 模型接入
          </button>
        )}
        <button onClick={() => open("help")}>
          <CircleHelp size={17} /> 使用说明
        </button>
        {!localFile && (
          <a href="/kb">
            <ArrowUpRight size={17} /> 经典工作台
          </a>
        )}
        <div>
          <span className={error ? "lm-unsaved" : ""} />
          {error ? "存储异常" : "本机存储"}
          <span className="lm-version">{localFile ? "离线文件版" : "网页版"}</span>
        </div>
      </div>
    </>
  );
}
export function DeskHeader({
  workspace,
  study,
  nav,
  download,
}: {
  workspace: Pick<Workspace, "update" | "flash">;
  study: Pick<ActiveStudy, "notebook">;
  nav: Pick<Navigation, "collapsed" | "setCollapsed" | "open">;
  download: () => void;
}) {
  const { open, collapsed, setCollapsed } = nav;
  const { notebook } = study;
  const { update, flash } = workspace;
  return (
    <>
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
    </>
  );
}
export function ResearchTitle({
  study,
  open,
  workspace,
}: {
  study: Pick<ActiveStudy, "notebook" | "picked" | "composing" | "pending" | "last">;
  open: Navigation["open"];
  workspace: Pick<Workspace, "error" | "retry" | "rescue" | "unsaved" | "locked">;
}) {
  const { error, unsaved, locked, rescue, retry } = workspace;
  const { notebook, picked, composing, pending, last } = study;
  return (
    <>
      {error && (
        <p className="lm-warning" role="alert">
          {error}{" "}
          {unsaved && (
            <>
              <span>本页有未写入的草稿。副本只含本页的版本，可在刷新后合并导入。</span>
              <button className="lm-inline" onClick={rescue}>
                导出本页副本
              </button>
              {!locked && (
                <button className="lm-inline" onClick={retry}>
                  重试保存
                </button>
              )}
            </>
          )}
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
            {unsaved
              ? "本页草稿未保存"
              : notebook.deferred
                ? "待补材料"
                : composing && pending
                  ? "草稿已保留"
                  : last
                    ? "已记录判断"
                    : "待记录判断"}
          </div>
        </div>
      </section>
    </>
  );
}
