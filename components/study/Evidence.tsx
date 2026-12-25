import { pdfLabel } from "@/lib/kb/pdf-pages";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  FileText,
  Github,
  Quote,
  ExternalLink,
} from "lucide-react";
import type { Source } from "@/lib/kb/types";

import { studyOf, isExample } from "@/lib/kb/papers";
import { resolveAnchor, anchorAt, textParts } from "@/lib/kb/anchors";
import type { Anchor } from "@/lib/kb/anchors";

export function Emblem({ item }: { item: Source }) {
  const id = isExample(item) ? item.id : null;
  return (
    <span
      aria-hidden="true"
      className={"lm-emblem " + (id === "s7" ? "lm-github" : id === "s8" ? "lm-metr" : "")}
    >
      {id === "s7" ? (
        <Github size={20} strokeWidth={2} />
      ) : id === "s8" ? (
        <svg viewBox="0 0 26 24" width="23" height="23" fill="currentColor">
          <path d="M2 20V11L8.5 4v16zM10 20v-9l6.5-7v16zM18 20v-9l6-7v16z" />
        </svg>
      ) : (
        <FileText size={18} />
      )}
    </span>
  );
}

export function Evidence({
  item,
  index,
  extract,
  open,
  clipText,
}: {
  clipText?: string;
  item: Source;
  index: number;
  extract: boolean;
  open: () => void;
}) {
  const paper = studyOf(item);
  const down = item.id === "s7";
  const Arrow = down ? ArrowDownRight : ArrowUpRight;
  const clip =
    paper?.excerpt ?? clipText ?? item.text.slice(0, 220) + (item.text.length > 220 ? "…" : "");
  return (
    <article
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button,.lm-bars")) return;
        if (!window.getSelection()?.toString()) open();
      }}
      className={"lm-card " + (paper && item.id === "s8" ? "lm-rust" : "")}
    >
      <div className="lm-card-head">
        <Emblem item={item} />
        <div className="lm-card-name">
          <h3>{paper?.name ?? item.title}</h3>
          <span>{paper?.by ?? (item.url ? "链接素材" : "文本素材")}</span>
        </div>
        <span className="lm-index">[{index + 1}]</span>
      </div>
      {extract ? (
        <div className="lm-quote">
          <Quote size={17} />
          <blockquote>{clip}</blockquote>
          <p>{paper?.source ?? (isExample(item) ? "中文整理 · 素材正文" : "素材正文")}</p>
        </div>
      ) : paper ? (
        <>
          <div className="lm-results">
            <div>
              <div className="lm-number">
                <Arrow size={32} strokeWidth={2.15} />
                {paper.change}
                <small>%</small>
              </div>
              <span>任务耗时{paper.unit}</span>
            </div>
            <div
              className="lm-bars"
              tabIndex={0}
              role="img"
              aria-label={"各自对照组耗时为 100，允许 AI 组为 " + paper.index}
            >
              <div>
                对照
                <i style={{ width: "68%" }} />
              </div>
              <div>
                AI
                <i style={{ width: (68 * paper.index) / 100 + "%" }} />
              </div>
            </div>
          </div>
          <dl>
            <div>
              <dt>研究对象</dt>
              <dd>{paper.participants}</dd>
            </div>
            <div>
              <dt>实验任务</dt>
              <dd>{paper.task}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="lm-summary">{item.summary || item.text.slice(0, 230)}</p>
      )}
      <button className="lm-card-end" onClick={open}>
        <FileText size={15} />
        {paper ? "查看研究依据" : "查看素材详情"}
        <ChevronRight size={15} />
      </button>
    </article>
  );
}

export function Reading({
  item,
  selected,
  match,
  attach,
  metadata,
  cited,
  choose,
}: {
  item: Source;
  selected?: Anchor;
  match?: { start: number; end: number };
  attach?: boolean;
  metadata?: React.ReactNode;
  cited?: Anchor;
  choose?: (ref: Anchor) => void;
}) {
  const paper = studyOf(item);
  const current = cited && resolveAnchor(cited, [item]) ? cited : null;
  const active = selected && resolveAnchor(selected, [item]) ? selected : null;
  const range = match ?? (active?.kind === "text" ? active : undefined);
  return (
    <div className="lm-reading">
      <Emblem item={item} />
      <h2>{item.title}</h2>
      {item.thumbnail && <img src={item.thumbnail} alt="素材缩略图" />}
      {metadata ?? (item.intent && <p>收藏理由 · {item.intent}</p>)}
      {selected && !active && (
        <p role="alert" className="lm-warning">
          材料已变动，旧引用无法定位。请重新选择。
        </p>
      )}
      {paper && (
        <>
          <h3>论文摘录</h3>
          <blockquote>{paper.excerpt}</blockquote>
          <p>{paper.source}</p>
          {choose && (
            <button
              className="lm-outline"
              onClick={() => choose(anchorAt(item, 0, paper.excerpt.length, "paper"))}
            >
              <Quote size={14} />
              {attach && "加入对照并"}
              {current?.kind === "paper" ? "已引用论文摘录" : "引用论文摘录"}
            </button>
          )}
          <h3>如何理解这项结果</h3>
          <p>{paper.note}</p>
        </>
      )}
      {(paper || item.url) && (
        <a href={paper?.link ?? item.url} target="_blank" rel="noopener noreferrer">
          {paper ? "打开论文对应页" : "打开来源链接"}
          <ExternalLink size={15} />
        </a>
      )}
      <h3>
        {isExample(item) ? "中文整理" : "素材正文"}
        {choose ? " · 可按段引用" : ""}
      </h3>
      {textParts(item.text).map(({ start, end }) => {
        const marked = range && range.start < end && range.end > start;
        return (
          <section key={start}>
            {item.pageStarts && <small>{pdfLabel(item.pageStarts, start, end)}</small>}
            <p>
              {marked ? (
                <>
                  {item.text.slice(start, Math.max(start, range.start))}
                  <mark>
                    {item.text.slice(Math.max(start, range.start), Math.min(end, range.end))}
                  </mark>
                  {item.text.slice(Math.min(end, range.end), end)}
                </>
              ) : (
                item.text.slice(start, end)
              )}
            </p>
            {choose && (
              <button className="lm-inline" onClick={() => choose(anchorAt(item, start, end))}>
                <Quote size={14} />
                {attach && "加入对照并"}
                {current?.kind === "text" && current.start === start && current.end === end
                  ? "已引用此段"
                  : "引用此段"}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
