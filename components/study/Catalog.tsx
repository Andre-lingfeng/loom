"use client";
import { paragraphAt } from "@/lib/kb/structure";
import { pdfLabel } from "@/lib/kb/pdf-pages";
import { useMemo, useRef, useState, useEffect } from "react";
import {
  ArrowUpRight,
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronUp,
  FileSearch,
  PencilLine,
  Plus,
  Search,
  X,
} from "lucide-react";
import { citationCounts, bodyMatches, isArchived, searchCatalog } from "@/lib/kb/catalog";
import type { MaterialHit, Range, Scope } from "@/lib/kb/catalog";
import { contextRange } from "@/lib/kb/literal";
import type { Source } from "@/lib/kb/types";
import type { Study } from "@/lib/kb/study";
import type { Anchor } from "@/lib/kb/anchors";
import { Emblem } from "./Evidence";
import { Reading } from "./reader/Reading";

const labels = {
  active: "在用",
  cited: "已引用",
  missing: "未写用途",
  archived: "旧归档",
  picked: "已选",
};
const kinds = { url: "网页", image: "图片", file: "文件", text: "文本" };

function Snippet({ text, hit, full = false }: { text: string; hit?: Range; full?: boolean }) {
  if (!hit) return <>{text}</>;
  const { start, end } = full ? { start: 0, end: text.length } : contextRange(text, hit, 32);
  return (
    <>
      {start > 0 && "…"}
      {text.slice(start, hit.start)}
      <mark>{text.slice(hit.start, hit.end)}</mark>
      {text.slice(hit.end, end)}
      {end < text.length && "…"}
    </>
  );
}

type Props = {
  sources: Source[];
  studies: Study[];
  current: Study;
  selected: string[];
  query: string;
  setQuery: (q: string) => void;
  choose: boolean;
  hidden: boolean;
  inspect: (s: Source) => void;
  toggle: (s: Source) => boolean;
  apply: () => void;
  add: () => void;
  locked: boolean;
};
export function Catalog({
  sources,
  studies,
  current,
  selected,
  query,
  setQuery,
  choose,
  hidden,
  inspect,
  toggle,
  apply,
  add,
  locked,
}: Props) {
  const [scope, setScope] = useState<Scope>("active");
  const [limit, setLimit] = useState(30);
  const input = useRef<HTMLInputElement>(null);
  const previous = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState("");
  const cited = useMemo(() => citationCounts(studies, sources), [studies, sources]);
  const { direct, clues, counts } = useMemo(
    () => searchCatalog(sources, query, scope, cited, selected),
    [sources, query, scope, cited, selected],
  );
  const tabs: Scope[] = choose
    ? ["active", "picked", "cited", "missing"]
    : ["active", "cited", "missing", "archived"];
  const total = direct.length + clues.length;
  const filtering = !!query.trim();
  useEffect(() => {
    if (hidden) return;
    const frame = requestAnimationFrame(() => {
      const button = previous.current;
      if (button?.isConnected) {
        button.focus({ preventScroll: true });
        button.scrollIntoView({ block: "nearest" });
      } else input.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [hidden]);
  function reset() {
    setLimit(30);
    setMessage("");
    if (list.current) list.current.scrollTop = 0;
  }
  function row(hit: MaterialHit) {
    const s = hit.source;
    const checked = selected.includes(s.id);
    const count = cited.get(s.id);
    const archive = isArchived(s);
    const preview = hit.clue ? (
      <>
        <b>{hit.clue.label}</b>
        <Snippet text={hit.clue.text} hit={hit.clue.match} />
      </>
    ) : hit.body ? (
      <>
        <b>正文</b>
        <Snippet text={s.text} hit={hit.body} />
      </>
    ) : null;
    return (
      <div key={s.id} className="lm-library-row" data-picked={choose && checked}>
        <button
          className="lm-option"
          aria-pressed={choose ? checked : undefined}
          onClick={(e) => {
            if (choose) toggle(s);
            else {
              previous.current = e.currentTarget;
              inspect(s);
            }
          }}
        >
          {choose ? (
            <span className="lm-library-box">{checked && <Check size={15} />}</span>
          ) : (
            <Emblem item={s} />
          )}
          <span className="lm-library-info">
            <strong>
              <Snippet text={s.title} hit={hit.title} full />
            </strong>
            {preview && <span className="lm-library-preview">{preview}</span>}
            <span className="lm-library-meta">
              <span>{kinds[s.kind]}</span>
              {archive ? (
                <span>已归档</span>
              ) : (
                <>
                  {count && (
                    <span className="lm-library-count">
                      <BookOpenCheck size={13} />
                      引用 {count} 次
                    </span>
                  )}
                  {!s.intent?.trim() && <span>未写用途</span>}
                </>
              )}
              {!filtering && s.intent && <span className="lm-library-purpose">{s.intent}</span>}
            </span>
          </span>
        </button>
        {choose ? (
          <button
            className="lm-tool"
            aria-label={"预览原文 " + s.title}
            title="预览原文"
            onClick={(e) => {
              previous.current = e.currentTarget;
              inspect(s);
            }}
          >
            <ArrowUpRight />
          </button>
        ) : archive ? null : checked ? (
          <span className="lm-in-study">
            <Check size={15} />
            已加入
          </span>
        ) : (
          <button
            className="lm-inline lm-library-add"
            aria-label={"加入对照 " + s.title}
            disabled={locked}
            onClick={() => {
              if (toggle(s)) setMessage(s.id);
            }}
          >
            <Plus size={15} />
            加入对照
          </button>
        )}
      </div>
    );
  }
  return (
    <div hidden={hidden}>
      <div className="lm-finder">
        <label className="lm-search">
          <Search size={18} />
          <input
            ref={input}
            type="search"
            aria-label="搜索素材标题或正文"
            placeholder="搜索标题、正文、标签或收藏理由"
            value={query}
            maxLength={400}
            onChange={(e) => {
              setQuery(e.target.value);
              reset();
            }}
          />
          {query && (
            <button
              className="lm-tool"
              aria-label="清空搜索"
              onClick={() => {
                setQuery("");
                reset();
                input.current?.focus();
              }}
            >
              <X />
            </button>
          )}
        </label>
        <div className="lm-library-tabs" role="group" aria-label="筛选素材">
          {tabs.map((t) => (
            <button
              key={t}
              aria-pressed={scope === t}
              onClick={() => {
                setScope(t);
                reset();
              }}
            >
              {labels[t]}
              <small>{counts[t]}</small>
            </button>
          ))}
        </div>
        <div className="lm-library-list" ref={list}>
          {filtering && direct.length > 0 && (
            <h3>
              标题与正文 <span>{direct.length}</span>
            </h3>
          )}
          {direct.slice(0, limit).map(row)}
          {clues.length > 0 && limit > direct.length && (
            <>
              <h3>
                按收藏线索找回 <span>{clues.length}</span>
              </h3>
              <p>仅标签或收藏理由匹配。请打开素材核对正文。</p>
              {clues.slice(0, limit - direct.length).map(row)}
            </>
          )}
          {total > limit && (
            <button className="lm-inline lm-library-more" onClick={() => setLimit(limit + 30)}>
              显示更多 · 还有 {total - limit} 份<ChevronDown size={15} />
            </button>
          )}
          {!total && (
            <div className="lm-library-empty">
              <FileSearch size={25} />
              <strong>{filtering ? "没有找到匹配的素材" : "这里还没有素材"}</strong>
              <p>
                {scope === "archived"
                  ? "旧归档只可查看，不能用于新引用。"
                  : scope === "cited"
                    ? "仅统计正式判断中能够定位的引用。"
                    : filtering
                      ? "试试更短的原文片段，或换一个筛选条件。"
                      : "你可以切换筛选条件或添加素材。"}
              </p>
              {scope !== "active" && (
                <button
                  className="lm-inline"
                  onClick={() => {
                    setScope("active");
                    reset();
                  }}
                >
                  查看在用素材
                </button>
              )}
            </div>
          )}
        </div>
        <div className="lm-finder-foot">
          <div role="status">
            <small>
              {choose
                ? "已选 " + selected.length + " 份"
                : message && current.ids.includes(message)
                  ? "已加入当前对照"
                  : "当前研究"}
            </small>
            <b title={current.question}>{current.question}</b>
          </div>
          {choose ? (
            <button className="lm-primary" disabled={locked} onClick={apply}>
              应用选择
              <Check size={15} />
            </button>
          ) : (
            <button className="lm-primary" disabled={locked} onClick={add}>
              <Plus size={16} />
              添加素材
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Purpose({
  source,
  save,
  locked,
}: {
  source: Source;
  save: (intent: string) => boolean;
  locked: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(source.intent ?? "");
  return (
    <div className="lm-purpose">
      {source.tags.length > 0 && (
        <div className="lm-tags">
          {source.tags.map((tag, i) => (
            <span key={i}>{tag}</span>
          ))}
        </div>
      )}
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (save(value.trim())) setEditing(false);
          }}
        >
          <label>
            收藏理由
            <textarea
              autoFocus
              rows={2}
              value={value}
              placeholder="这份材料会用在哪里？"
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <div className="lm-actions">
            <button type="button" className="lm-inline" onClick={() => setEditing(false)}>
              取消
            </button>
            <button className="lm-outline" disabled={locked}>
              保存用途
            </button>
          </div>
        </form>
      ) : (
        <div className="lm-purpose-value">
          <span>{source.intent ? "收藏理由 · " + source.intent : "还未填写用途"}</span>
          {!isArchived(source) && (
            <button
              className="lm-inline"
              disabled={locked}
              onClick={() => {
                setValue(source.intent ?? "");
                setEditing(true);
              }}
            >
              <PencilLine size={14} />
              {source.intent ? "修改用途" : "补写用途"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function CatalogReader({
  source,
  query,
  save,
  locked,
  choose,
  cited,
  attached,
}: {
  source: Source;
  query: string;
  save?: (intent: string) => boolean;
  locked: boolean;
  choose?: (r: Anchor) => void;
  cited?: Anchor;
  attached: boolean;
}) {
  const matches = useMemo(() => bodyMatches(source.text, query), [source.text, query]);
  const [at, setAt] = useState(0);
  const paragraph = matches[at] ? paragraphAt(source, matches[at].start) : 0;
  const reader = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() =>
      reader.current?.querySelector(".lm-reading mark")?.scrollIntoView({ block: "center" }),
    );
    return () => cancelAnimationFrame(id);
  }, [at]);
  return (
    <div ref={reader}>
      {isArchived(source) && <p className="lm-warning">已归档 · 仅供回看，不能加入对照或引用。</p>}
      {query.trim() && (
        <div className="lm-match-tools">
          <span>
            {matches.length
              ? "正文匹配 " +
                (at + 1) +
                " / " +
                matches.length +
                " · 第 " +
                paragraph +
                " 段" +
                (source.pageStarts
                  ? " · " + pdfLabel(source.pageStarts, matches[at].start, matches[at].end)
                  : "")
              : "仅标题或收藏线索匹配，正文中未找到原词。"}
          </span>
          {matches.length > 1 && (
            <>
              <button
                className="lm-tool"
                aria-label="上一处匹配"
                disabled={!at}
                onClick={() => setAt(at - 1)}
              >
                <ChevronUp />
              </button>
              <button
                className="lm-tool"
                aria-label="下一处匹配"
                disabled={at === matches.length - 1}
                onClick={() => setAt(at + 1)}
              >
                <ChevronDown />
              </button>
            </>
          )}
        </div>
      )}
      <Reading
        item={source}
        match={matches[at]}
        cited={cited}
        attach={!attached}
        choose={locked || isArchived(source) ? undefined : choose}
        metadata={save ? <Purpose source={source} save={save} locked={locked} /> : undefined}
      />
    </div>
  );
}
