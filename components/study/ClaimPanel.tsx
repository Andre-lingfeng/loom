"use client";

import { useRef, useEffect, useState, useMemo } from "react";
import { ArrowUpRight, ChevronDown, ScanText } from "lucide-react";
import { anchorAt, type Anchor } from "@/lib/kb/anchors";
import { claimRows, warning } from "@/lib/kb/claims";
import { rangeInWindow } from "@/lib/kb/passage";
import type { Source } from "@/lib/kb/types";
import { requestCheck } from "@/lib/kb/cloud-client";
import type { ModelAccess, prepareCloud } from "@/lib/kb/cloud-analysis";

type Props = {
  text: string;
  sources: Source[];
  snapshot: ReturnType<typeof prepareCloud>;
  inspect: (item: Source, ref?: Anchor) => void;
  access?: ModelAccess | null;
  disabled: boolean;
};
type Check = Awaited<ReturnType<typeof requestCheck>>;
const labels = { supported: "有支持线索", opposed: "有相反线索", insufficient: "证据不足" };

export function ClaimPanel({ text, sources, snapshot, inspect, access, disabled }: Props) {
  const pieces = snapshot.input.sources;
  const rows = useMemo(() => claimRows(text, pieces), [text, pieces]);
  const flagged = rows.filter((row) => row.flag).length;
  const [index, select] = useState<number | null>(null);
  const [custom, edit] = useState("");
  const [review, setReview] = useState<Check>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const current = index === null ? undefined : rows[index];
  const sentence = current?.sentence ?? custom.trim();
  const ids = current?.indices.length ? current.indices : pieces.map((_, i) => i);
  const selected = ids.map((i) => pieces[i]);
  const localFlag = sentence
    ? warning(
        sentence,
        selected.map((p) => p.text),
      )
    : "";
  function reset() {
    controller.current?.abort();
    controller.current = null;
    setReview(undefined);
    setBusy(false);
    setError("");
  }
  function reference(source: number, quote: string) {
    const id = ids[source - 1];
    const s = sources[id],
      span = rangeInWindow(s.text, quote, snapshot.windows[id]);
    if (!span) throw Error("引文在片段边界无法核对，请换段重试。");
    return { s, anchor: anchorAt(s, span.start, span.end), number: id + 1 };
  }
  async function check() {
    if (!access || !sentence || controller.current || disabled || sentence.length > 600) return;
    const handle = new AbortController();
    controller.current = handle;
    setBusy(true);
    setError("");
    setReview(undefined);
    const timer = setTimeout(() => handle.abort(), 75000);
    try {
      const result = await requestCheck(sentence, selected, access, handle.signal);
      if (controller.current !== handle || handle.signal.aborted) return;
      for (const q of result.evidence) reference(q.source, q.quote);
      setReview(result);
    } catch (e) {
      if (controller.current !== handle) return;
      setError(
        handle.signal.aborted
          ? "已超时，请稍后再试。"
          : e instanceof Error && !(e instanceof TypeError || e instanceof SyntaxError)
            ? e.message
            : "无法完成核查，请检查模型连接。",
      );
    } finally {
      clearTimeout(timer);
      if (controller.current === handle) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <details className="lm-claims">
      <summary>
        <ScanText size={16} />
        {rows.length ? "逐句核对" : "核对一句话"}
        {rows.length > 0 && (
          <span>
            {rows.length} 句 · {flagged} 句需留意
          </span>
        )}
        <ChevronDown size={15} />
      </summary>
      <p>
        {rows.length
          ? "本机初筛检查出处、数字、单位和措辞。选一句，可让模型再核对。"
          : "填入一条想核对的结论，使用上方预览的片段。"}
      </p>
      {rows.length > 0 && (
        <div className="lm-claim-list">
          {rows.map((row, i) => (
            <button
              key={i}
              aria-pressed={index === i}
              onClick={() => {
                reset();
                select(i);
              }}
              disabled={busy}
            >
              <b>{i + 1}</b>
              <span>
                {row.sentence} {row.indices.map((id) => "[" + (id + 1) + "]").join("")}
                <small className={row.flag ? "lm-flag" : ""}>
                  {row.flag ||
                    (row.calculation
                      ? "本机复算　" + row.calculation + " · 含义待核对"
                      : "有出处 · 含义待核对")}
                </small>
              </span>
            </button>
          ))}
          <button
            disabled={busy}
            aria-pressed={index === null}
            onClick={() => {
              reset();
              select(null);
            }}
          >
            自己输入一句话
          </button>
        </div>
      )}
      {!current && (
        <textarea
          aria-label="待核对的结论"
          value={custom}
          maxLength={600}
          rows={2}
          placeholder="输入一句结论，尽量写清对象、条件和数字…"
          disabled={busy}
          onChange={(e) => {
            reset();
            edit(e.target.value);
          }}
        />
      )}
      {sentence && (
        <>
          {localFlag && <p className="lm-flag">{localFlag}</p>}
          <details className="lm-check-preview">
            <summary>核对发送范围 · 这句话和 {selected.length} 份选段</summary>
            <b>{sentence}</b>
            {ids.map((i) => (
              <p key={i}>
                [{i + 1}] {pieces[i].title}
                {"\n"}
                {pieces[i].text}
              </p>
            ))}
          </details>
          <div className="lm-check-actions">
            <small>
              {sentence.length > 600
                ? "句子过长，请缩短到 600 字内。"
                : access
                  ? "发给 " + access.name + "，单独计费或消耗额度。"
                  : "接入模型后可以进一步核对。"}
            </small>
            {busy ? (
              <button
                className="lm-outline"
                onClick={() => {
                  reset();
                  setError("已停止等待，请求可能已计费。");
                }}
              >
                停止核对
              </button>
            ) : (
              <button
                className="lm-outline"
                disabled={disabled || !access || sentence.length > 600}
                onClick={check}
              >
                发送并核对
              </button>
            )}
          </div>
        </>
      )}
      <div aria-live="polite">
        {busy && <p>正在核对这句话…</p>}
        {error && (
          <p role="alert" className="lm-flag">
            {error}
          </p>
        )}
        {review && (
          <div className="lm-verdict">
            <b>模型意见 · {labels[review.verdict]}</b>
            <p>{review.reason}</p>
            {review.evidence.map(({ source, quote }, i) => {
              const ref = reference(source, quote);
              return (
                <button key={i} onClick={() => inspect(ref.s, ref.anchor)}>
                  [{ref.number}] 「{quote}」 <ArrowUpRight size={13} />
                </button>
              );
            })}
            <small>
              {review.via}
              {review.tokens !== null ? " · " + review.tokens + " tokens" : ""} ·
              请对照原文判断，结果不会写入研究记录。
            </small>
          </div>
        )}
      </div>
    </details>
  );
}
