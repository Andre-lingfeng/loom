"use client";
import { structureOf } from "@/lib/kb/structure";
import { useMemo, useState } from "react";
import { ArrowUpRight, BookOpenCheck, Check, ChevronLeft, ChevronRight, Quote } from "lucide-react";
import type { Source } from "@/lib/kb/types";
import { resolveAnchor, anchorAt, validSet } from "@/lib/kb/anchors";
import type { Anchor } from "@/lib/kb/anchors";
import { studyOf } from "@/lib/kb/papers";
import { decisions, fromQuote } from "@/lib/kb/review";
import type { Review } from "@/lib/kb/review";
import type { Pair } from "@/lib/kb/cloud-analysis";
import { scopeKeys } from "@/lib/kb/evidence";
const scopeNames = { population: "对象", task: "任务", metric: "指标", period: "时段" };
const marks = { same: "相同", different: "不同", unknown: "不明" };
export function Conditions({ pair }: { pair: Pair }) {
  if (!pair.scope) return null;
  return (
    <div className="lm-conditions">
      <span>模型对照</span>
      {scopeKeys.map((k) => (
        <span key={k} data-mark={pair.scope![k]}>
          {scopeNames[k]}
          {marks[pair.scope![k]]}
        </span>
      ))}
    </div>
  );
}
type Choice = { id: string; index: number };
function options(s: Source, hint?: Anchor) {
  const paper = studyOf(s);
  const parts = structureOf(s).parts.map(({ start, end }, i) => ({
    start,
    end,
    kind: "text" as const,
    label: "正文选段 " + (i + 1),
  }));
  return [
    ...(hint ? [{ ...hint, label: "模型所引原文" }] : []),
    ...(paper
      ? [{ kind: "paper" as const, start: 0, end: paper.excerpt.length, label: "论文摘录" }]
      : []),
    ...parts,
  ];
}
type SideProps = {
  list: Source[];
  source: Source;
  side: number;
  other: string;
  hint?: Anchor;
  index: number;
  set: (choice: Choice) => void;
};
function Excerpt({ source: s, list, side, other, hint, index, set }: SideProps) {
  const parts = useMemo(() => options(s, hint), [s, hint]);
  const part = parts[index];
  const paper = studyOf(s);
  const link = part?.kind === "paper" ? paper?.link : s.url;
  const name = side ? "右侧" : "左侧";
  const range = part && part.kind === "text";
  const before = range ? s.text.slice(Math.max(0, part.start - 65), part.start) : "";
  const after = range ? s.text.slice(part.end, part.end + 65) : "";
  return (
    <section className="lm-check-card">
      <div className="lm-check-title">
        <span>{side ? "B" : "A"}</span>
        <select
          value={s.id}
          aria-label={name + "材料"}
          onChange={(e) => set({ id: e.target.value, index: 0 })}
        >
          {list.map((item) => (
            <option key={item.id} value={item.id} disabled={item.id === other}>
              {studyOf(item)?.name ?? item.title}
            </option>
          ))}
        </select>
      </div>
      <div className="lm-part-nav">
        <select
          value={index}
          aria-label={name + "摘录"}
          onChange={(e) => set({ id: s.id, index: Number(e.target.value) })}
        >
          {parts.map((p, i) => (
            <option key={i} value={i}>
              {p.label} · {i + 1}/{parts.length}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label={name + "上一段"}
          disabled={!index}
          onClick={() => set({ id: s.id, index: index - 1 })}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          aria-label={name + "下一段"}
          disabled={index + 1 >= parts.length}
          onClick={() => set({ id: s.id, index: index + 1 })}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <blockquote key={s.id + ":" + index} tabIndex={0}>
        {before && (
          <span>
            {part.start > 65 ? "…" : ""}
            {before}
          </span>
        )}
        <mark>
          {!part ? "没有可引用的文字" : range ? s.text.slice(part.start, part.end) : paper?.excerpt}
        </mark>
        {after && (
          <span>
            {after}
            {s.text.length > part.end + 65 ? "…" : ""}
          </span>
        )}
      </blockquote>
      <div className="lm-check-source">
        <span title={s.title}>{part?.kind === "paper" ? paper?.source : s.title}</span>
        {link && (
          <a target="_blank" rel="noopener noreferrer" href={link}>
            查看来源 <ArrowUpRight size={14} />
          </a>
        )}
      </div>
    </section>
  );
}
export function ReviewPanel({
  sources,
  question,
  initial,
  save,
  disabled,
}: {
  sources: Source[];
  question: string;
  initial?: Pair;
  save: (review: Review, cite: boolean) => void;
  disabled: boolean;
}) {
  const start = [initial?.left ?? 0, initial?.right ?? 1];
  const [choices, setChoices] = useState<Choice[]>(() =>
    start.map((i) => ({ id: sources[i].id, index: 0 })),
  );
  const [decision, setDecision] = useState<Review["decision"]>();
  const [note, setNote] = useState("");
  const [cite, setCite] = useState(false);
  const pair =
    initial && choices.every((c, i) => c.id === sources[start[i]].id) ? initial : undefined;
  const sides = useMemo(
    () =>
      choices.map(({ id }, i) => {
        const source = sources.find((s) => s.id === id)!;
        const hint =
          initial && source.id === sources[i ? initial.right : initial.left].id
            ? fromQuote(source, initial.evidence?.[i], initial.windows?.[i])
            : undefined;
        return { source, hint };
      }),
    [sources, choices, initial],
  );
  return (
    <form
      className="lm-review-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!decision || !note.trim()) return;
        const refs = sides.flatMap(({ source, hint }, i) => {
          const p = options(source, hint)[choices[i].index];
          return p ? [anchorAt(source, p.start, p.end, p.kind)] : [];
        });
        save(
          {
            at: Date.now(),
            question,
            ids: choices.map((c) => c.id),
            decision,
            note: note.trim(),
            refs,
          },
          cite,
        );
      }}
    >
      <p className="lm-check-question">{question}</p>
      {pair && <Conditions pair={pair} />}
      <div className="lm-check-grid">
        {sides.map(({ source, hint }, i) => (
          <Excerpt
            key={i}
            source={source}
            list={sources}
            side={i}
            hint={hint}
            index={choices[i].index}
            other={choices[1 - i].id}
            set={(c) => {
              if (note.trim() && !window.confirm("更换证据会清空本次核对意见，继续吗？")) return;
              setDecision(undefined);
              setNote("");
              setChoices(choices.map((old, j) => (i === j ? c : old)));
            }}
          />
        ))}
      </div>
      <p className="lm-check-tip">
        {pair && !pair.evidence ? "模型未提供可定位的双引文，请手动选段。" : ""}
        仅高亮文字会存入核对记录。请检查对象、任务、时间、单位和否定词。
      </p>
      <fieldset>
        <legend>这两段证据是什么关系？</legend>
        <div className="lm-verdicts">
          {(Object.keys(decisions) as Review["decision"][]).map((k) => (
            <button
              key={k}
              aria-pressed={decision === k}
              type="button"
              onClick={() => setDecision(k)}
            >
              {decision === k && <Check size={14} />}
              {decisions[k]}
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        核对理由
        <textarea
          rows={2}
          required
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="哪些条件可以对照？哪些差异会影响结论？"
        />
      </label>
      <div className="lm-check-actions">
        <label className="lm-tick">
          <input type="checkbox" checked={cite} onChange={(e) => setCite(e.target.checked)} />
          同时引用到判断草稿
        </label>
        <button
          className="lm-primary"
          type="submit"
          disabled={disabled || !decision || !note.trim()}
        >
          <BookOpenCheck size={16} />
          保存核对
        </button>
      </div>
    </form>
  );
}

export function ReviewLog({
  records,
  sources,
  current,
  inspect,
  cite,
}: {
  records: Review[];
  sources: Source[];
  current: string[];
  inspect: (s: Source, r: Anchor) => void;
  cite: (refs: Anchor[]) => void;
}) {
  return (
    <div className="lm-reviews">
      {records.map((item, i) => {
        const valid = validSet(item.refs, item.ids, sources);
        const inScope = item.ids.every((id) => current.includes(id));
        return (
          <article key={i}>
            <header>
              <strong>{decisions[item.decision]}</strong>
              <time>{new Date(item.at).toLocaleString("zh-CN")}</time>
            </header>
            <small>{item.question}</small>
            <p>{item.note}</p>
            {item.refs.map((r) => {
              const found = resolveAnchor(r, sources);
              return found ? (
                <button
                  className="lm-checked-quote"
                  key={r.sourceId}
                  onClick={() => inspect(found.s, r)}
                >
                  <b>
                    {found.s.title} <ArrowUpRight size={14} />
                  </b>
                  <span>{found.quote}</span>
                </button>
              ) : (
                <p className="lm-warning" key={r.sourceId}>
                  素材已归档、缺失或版本变化，无法定位这段引文。
                </p>
              );
            })}
            {valid &&
              (inScope ? (
                <button className="lm-inline" onClick={() => cite(item.refs)}>
                  <Quote size={14} />
                  引用到判断草稿
                </button>
              ) : (
                <small>将这两份材料加入当前对照后即可引用。</small>
              ))}
          </article>
        );
      })}
    </div>
  );
}
