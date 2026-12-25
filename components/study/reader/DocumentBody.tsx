import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Quote, LocateFixed } from "lucide-react";
import { anchorAt, type Anchor } from "@/lib/kb/anchors";
import { pdfLabel } from "@/lib/kb/pdf-pages";
import { structureOf, paragraphLabel } from "@/lib/kb/structure";
import type { Span } from "@/lib/kb/passage";
import type { Source } from "@/lib/kb/types";
import { selectedSpan } from "./selection";

const perPage = 80;
function highlighted(text: string, { start, end }: Span, range?: Span) {
  if (!range || range.start >= end || range.end <= start) return text.slice(start, end);
  const a = Math.max(start, range.start),
    b = Math.min(end, range.end);
  return (
    <>
      {text.slice(start, a)}
      <mark>{text.slice(a, b)}</mark>
      {text.slice(b, end)}
    </>
  );
}

export function DocumentBody({
  item,
  active,
  attach,
  cited,
  choose,
}: {
  item: Source;
  active?: Span;
  attach?: boolean;
  cited?: Anchor;
  choose?: (ref: Anchor) => void;
}) {
  const { parts, outline, indexAt } = structureOf(item);
  const pageFor = (i: number) => Math.floor(i / perPage);
  const target = active ? indexAt(active.start) : 0;
  const [page, setPage] = useState(pageFor(target));
  const [selection, setSelection] = useState<Span>();
  const body = useRef<HTMLDivElement>(null);
  const index = page * perPage;
  const pages = Math.ceil(parts.length / perPage);
  const visible = parts.slice(index, index + perPage);
  const navigation = outline.length > 0 || pages > 1;
  const canSelect = !!choose;
  const frame = useRef<number | null>(null);

  function scrollToPart(i: number) {
    setSelection(undefined);
    setPage(pageFor(i));
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = body.current?.querySelector<HTMLElement>('[data-part="' + i + '"]');
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "center" });
    });
  }
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );
  useEffect(() => {
    if (!active) return;
    setPage(pageFor(target));
    const handle = requestAnimationFrame(() =>
      body.current?.querySelector("mark")?.scrollIntoView({ block: "center" }),
    );
    return () => cancelAnimationFrame(handle);
  }, [target, active?.start, active?.end]);
  useEffect(() => {
    if (!canSelect) return;
    const changed = () => {
      if (body.current) setSelection(selectedSpan(body.current, item.text, window.getSelection()));
    };
    document.addEventListener("selectionchange", changed);
    return () => document.removeEventListener("selectionchange", changed);
  }, [canSelect, item.text]);
  const pageControl = pages > 1 && (
    <div className="lm-page-control">
      <button
        className="lm-tool"
        aria-label="上一组段落"
        disabled={!page}
        onClick={() => scrollToPart(index - perPage)}
      >
        <ChevronLeft />
      </button>
      <span>
        {page + 1} / {pages}
      </span>
      <button
        className="lm-tool"
        aria-label="下一组段落"
        disabled={page + 1 === pages}
        onClick={() => scrollToPart(index + perPage)}
      >
        <ChevronRight />
      </button>
    </div>
  );
  return (
    <div ref={body} className="lm-doc-body">
      {navigation && (
        <div className="lm-doc-nav">
          {outline.length > 0 && (
            <label>
              <BookOpen size={15} />
              <select
                aria-label="跳到章节"
                value=""
                onChange={(e) => {
                  if (e.target.value) scrollToPart(Number(e.target.value));
                }}
              >
                <option value="">跳到章节 · {outline.length}</option>
                {outline.map((entry) => (
                  <option value={indexAt(entry.start)} key={entry.start}>
                    {"　".repeat(Math.max(0, (entry.level ?? 1) - 1))}
                    {entry.heading}
                  </option>
                ))}
              </select>
            </label>
          )}
          {pageControl}
          {active && (
            <button
              className="lm-tool"
              title="回到定位处"
              aria-label="回到定位处"
              onClick={() => scrollToPart(target)}
            >
              <LocateFixed />
            </button>
          )}
        </div>
      )}
      {canSelect && (
        <small className="lm-selection-hint">可整段引用，也可在正文中选中需要的文字。</small>
      )}
      {visible.map((part, i) => {
        const { start, end, paragraph, heading } = part;
        const chosen = cited?.kind === "text" && cited.start === start && cited.end === end;
        const segment =
          parts[index + i - 1]?.paragraph === paragraph ||
          parts[index + i + 1]?.paragraph === paragraph;
        return (
          <section
            key={start}
            data-part={index + i}
            tabIndex={-1}
            className={heading ? "lm-doc-heading" : undefined}
          >
            <div className="lm-location">
              <small>
                {item.pageStarts && pdfLabel(item.pageStarts, start, end) + " · "}第 {paragraph} 段
              </small>
            </div>
            <p data-text-offset={start}>{highlighted(item.text, part, active)}</p>
            {choose && (
              <button className="lm-inline" onClick={() => choose(anchorAt(item, start, end))}>
                <Quote size={14} />
                {attach && "加入对照并"}
                {chosen ? "已引用此段" : segment ? "引用此片段" : "引用此段"}
              </button>
            )}
          </section>
        );
      })}
      {pages > 1 && <div className="lm-doc-bottom">{pageControl}</div>}
      {selection && choose && (
        <div className="lm-selection-bar">
          <span>
            {paragraphLabel(item, selection.start, selection.end)} ·{" "}
            {selection.end - selection.start} 字符
          </span>
          <button
            className="lm-primary"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(anchorAt(item, selection.start, selection.end))}
          >
            <Quote size={14} />
            {attach && "加入对照并"}引用选中文字
          </button>
        </div>
      )}
    </div>
  );
}
