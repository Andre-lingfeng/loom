import { structureOf } from "@/lib/kb/structure";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  FileText,
  Github,
  Quote,
  Check,
  BookOpenText,
  FileType2,
  Image as Picture,
  Link2,
} from "lucide-react";
import type { Source } from "@/lib/kb/types";

import { studyOf, isExample } from "@/lib/kb/papers";
import type { Anchor, LocatedExcerpt } from "@/lib/kb/anchors";

export function Emblem({ item }: { item: Source }) {
  const id = isExample(item) ? item.id : null;
  const Icon =
    item.kind === "url"
      ? Link2
      : item.kind === "image"
        ? Picture
        : item.format === "markdown"
          ? BookOpenText
          : item.format === "docx"
            ? FileType2
            : FileText;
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
        <Icon size={18} />
      )}
    </span>
  );
}

export function Evidence({
  item,
  index,
  extract,
  open,
  excerpt,
  onCite,
}: {
  excerpt?: LocatedExcerpt;
  onCite?: (ref: Anchor) => void;
  item: Source;
  index: number;
  extract: boolean;
  open: () => void;
}) {
  const paper = studyOf(item);
  const down = item.id === "s7";
  const Arrow = down ? ArrowDownRight : ArrowUpRight;
  const personal = !isExample(item);
  const info = personal ? structureOf(item) : null;
  const part = info && excerpt ? info.parts[info.indexAt(excerpt.ref.start)] : undefined;
  const kind = item.format
    ? ({ docx: "Word", markdown: "Markdown", txt: "TXT", pdf: "PDF" } as const)[item.format]
    : item.kind === "url"
      ? "链接"
      : item.kind === "image"
        ? "图片文字"
        : "文本";
  const clip =
    paper?.excerpt ??
    excerpt?.quote ??
    item.text.slice(0, 220) + (item.text.length > 220 ? "…" : "");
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
          <span>{info ? kind + " · " + info.paragraphs + " 段" : (paper?.by ?? "示例素材")}</span>
        </div>
        <span className="lm-index">[{index + 1}]</span>
      </div>
      {personal ? (
        <div className={"lm-personal-copy" + (extract ? " is-extract" : "")}>
          <div className="lm-copy-origin">
            <span>{excerpt ? (excerpt.chosen ? "已选引文" : "建议摘录") : "素材开头"}</span>
            {excerpt && <small>{excerpt.label.replace(/^素材正文 · /, "")}</small>}
          </div>
          {part?.section && part.section !== item.title && <h4>{part.section}</h4>}
          <blockquote>{clip}</blockquote>
          {!excerpt && <small>未定位到唯一相关段落，请打开正文选段。</small>}
        </div>
      ) : extract ? (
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
      <div className="lm-card-actions">
        <button className="lm-card-end" onClick={open}>
          <FileText size={15} />
          {paper ? "查看研究依据" : "查看素材详情"}
          <ChevronRight size={15} />
        </button>
        {personal && excerpt && (
          <button
            className="lm-inline lm-clip"
            disabled={!onCite || excerpt.chosen}
            aria-label={(excerpt.chosen ? "已引用卡片 " : "引用卡片摘录 ") + (index + 1)}
            onClick={() => onCite?.(excerpt.ref)}
          >
            {excerpt.chosen ? <Check size={14} /> : <Quote size={14} />}
            {excerpt.chosen ? "已引用" : "引用这段"}
          </button>
        )}
      </div>
    </article>
  );
}
