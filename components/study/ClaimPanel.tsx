"use client";

import { useState, useMemo } from "react";
import { ArrowUpRight, ChevronDown, ScanText } from "lucide-react";
import { anchorAt, type Anchor } from "@/lib/kb/anchors";
import { claimRows, warning } from "@/lib/kb/claims";
import { rangeInWindow } from "@/lib/kb/passage";
import type { Source } from "@/lib/kb/types";
import { ReadSteps, Waiting } from "./cloud/RequestStatus";
import { useClaimCheck } from "./cloud/useClaimCheck";
import type { ModelAccess, prepareCloud } from "@/lib/kb/cloud-analysis";

type Props = {
  text: string;
  sources: Source[];
  snapshot: ReturnType<typeof prepareCloud>;
  inspect: (item: Source, ref?: Anchor) => void;
  access?: ModelAccess | null;
  disabled: boolean;
};

const labels = { supported: "有支持线索", opposed: "有相反线索", insufficient: "证据不足" };

export function ClaimPanel({ text, sources, snapshot, inspect, access, disabled }: Props) {
  const pieces = snapshot.input.sources;
  const rows = useMemo(() => claimRows(text, pieces), [text, pieces]);
  const flagged = rows.filter((row) => row.flag).length;
  const [index, select] = useState<number | null>(null);
  const [custom, edit] = useState("");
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
  function reference(source: number, quote: string) {
    const id = ids[source - 1];
    const s = sources[id],
      span = rangeInWindow(s.text, quote, snapshot.windows[id]);
    if (!span) throw Error("引文在片段边界无法核对，请换段重试。");
    return { s, anchor: anchorAt(s, span.start, span.end), number: id + 1 };
  }
  const {
    busy,
    error,
    review,
    choice,
    choosing,
    noSelection,
    useTool,
    check,
    permit,
    reset,
    toggle,
    cancel,
  } = useClaimCheck(sentence, selected, access, disabled, reference);
  const sending = choice
    ? choice.allowed.map((n) => ids[n - 1]).filter((n) => n !== undefined)
    : ids;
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
          {selected.length > 1 && (
            <div className="lm-tool-mode">
              <label className="lm-tick">
                <input
                  type="checkbox"
                  checked={useTool}
                  disabled={busy}
                  onChange={(e) => toggle(e.target.checked)}
                />
                先让模型按标题选材
              </label>
              {useTool && <small>分两次确认，分别计费。需要支持工具调用的模型。</small>}
            </div>
          )}
          {useTool && (
            <ReadSteps
              stage={
                noSelection
                  ? "empty"
                  : choosing
                    ? "title"
                    : review
                      ? "done"
                      : busy
                        ? "sending"
                        : "confirm"
              }
              requested={choice?.plan.numbers.length ?? 0}
              permitted={choice?.allowed.length ?? 0}
              tokens={
                choice?.tokens != null && review?.tokens != null
                  ? choice.tokens + review.tokens
                  : null
              }
            />
          )}
          {choice && (
            <div className="lm-tool-plan" role="status">
              <b>
                {noSelection
                  ? "模型没有选出相关材料，未发送正文。"
                  : (review ? "本次已发送" : "模型申请读取") +
                    " " +
                    (review ? choice.allowed : choice.plan.numbers)
                      .map((n) => "[" + (ids[n - 1] + 1) + "]")
                      .join(" ")}
              </b>
              <span>{choice.tokens === null ? "" : "选材 " + choice.tokens + " tokens"}</span>
            </div>
          )}
          {choice && !noSelection && !review && (
            <fieldset className="lm-allow-read">
              <legend>允许发送哪些正文？可取消勾选。</legend>
              {choice.plan.numbers.map((n) => {
                const index = ids[n - 1];
                if (index === undefined) return null;
                return (
                  <label key={n}>
                    <input
                      type="checkbox"
                      checked={choice.allowed.includes(n)}
                      disabled={busy}
                      onChange={(event) => permit(n, event.target.checked)}
                      aria-label={"允许发送素材 " + (index + 1) + " 的正文"}
                    />
                    <span>
                      [{index + 1}] {pieces[index].title}
                    </span>
                  </label>
                );
              })}
            </fieldset>
          )}
          {!noSelection && (
            <details
              key={choice?.plan.id ?? "initial"}
              className="lm-check-preview"
              open={choice && !review ? true : undefined}
            >
              <summary>
                {choosing
                  ? "待发送 · 结论和 " + ids.length + " 个标题"
                  : choice
                    ? "核对范围 · 结论、全部候选标题和 " + sending.length + " 份选段"
                    : "核对发送范围 · 这句话和 " + selected.length + " 份选段"}
                {!choosing &&
                  " · 正文 " +
                    sending.reduce((sum, i) => sum + [...pieces[i].text].length, 0) +
                    " 字符"}
              </summary>
              <b>{sentence}</b>
              {ids.map((i) => (
                <p key={i}>
                  [{i + 1}] {pieces[i].title}
                  {!choosing && sending.includes(i) ? "\n" + pieces[i].text : ""}
                </p>
              ))}
            </details>
          )}
          {!noSelection && !(choice && review) && (
            <div className="lm-check-actions">
              <small>
                {sentence.length > 600
                  ? "句子过长，请缩短到 600 字内。"
                  : access
                    ? "发给 " + access.name + "，单独计费或消耗额度。"
                    : "接入模型后可以进一步核对。"}
              </small>
              {busy ? (
                <button className="lm-outline" onClick={cancel}>
                  停止核对
                </button>
              ) : (
                <button
                  className="lm-outline"
                  disabled={
                    disabled ||
                    !access ||
                    sentence.length > 600 ||
                    (!!choice && !choice.allowed.length)
                  }
                  onClick={check}
                >
                  {choosing ? "只发结论和标题" : choice ? "发送选段并核对" : "发送并核对"}
                </button>
              )}
            </div>
          )}
        </>
      )}
      <div aria-live="polite">
        {busy && <Waiting message={choosing ? "正在按标题选材…" : "正在核对这句话…"} />}
        {error && (
          <p role="alert" className="lm-flag">
            {error}
          </p>
        )}
        {review && (
          <div className="lm-verdict" data-verdict={review.verdict}>
            <b>核对结果 · {labels[review.verdict]}</b>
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
