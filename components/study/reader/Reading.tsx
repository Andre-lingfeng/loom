import { ExternalLink, Quote } from "lucide-react";
import { anchorAt, resolveAnchor, type Anchor } from "@/lib/kb/anchors";
import type { Source } from "@/lib/kb/types";
import { isExample, studyOf } from "@/lib/kb/papers";
import { Emblem } from "../Evidence";
import { DocumentBody } from "./DocumentBody";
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

      <DocumentBody
        item={item}
        active={range}
        cited={current ?? undefined}
        attach={attach}
        choose={choose}
      />
    </div>
  );
}
