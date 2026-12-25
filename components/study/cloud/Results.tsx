import { useState } from "react";
import { ArrowUpRight, BookOpenCheck, Copy, TriangleAlert } from "lucide-react";
import { briefHeadings, type prepareCloud, quoteRange } from "@/lib/kb/cloud-analysis";
import type { CloudResult, Pair } from "@/lib/kb/cloud-analysis";
import type { Source } from "@/lib/kb/types";
import { anchorAt } from "@/lib/kb/anchors";
import { studyOf } from "@/lib/kb/papers";
import { Conditions } from "../ReviewPanel";
import type { Inspect, Props } from "./types";

const relationLabels = {
  supports: "相互支持",
  contradicts: "可能冲突",
  duplicates: "内容重复",
  related: "相关",
};
function PairView({
  pair,
  sources,
  inspect,
  review,
}: {
  pair: Pair;
  sources: Source[];
  inspect: Inspect;
  review: Props["review"];
}) {
  const conflict = pair.kind === "contradicts";
  return (
    <article className={"lm-pair" + (conflict ? " lm-pair-conflict" : "")}>
      <div className="lm-pair-sources">
        {[pair.left, pair.right].map((index, i) => {
          const s = sources[index];
          const quote = pair.evidence?.[i];
          const range = quote ? quoteRange(s.text, quote, pair.windows?.[i]) : undefined;
          const anchor = range ? anchorAt(s, range.start, range.end) : undefined;
          return (
            <button key={index} onClick={() => inspect(s, anchor)}>
              <b>
                [{index + 1}] {studyOf(s)?.name ?? s.title} <ArrowUpRight size={14} />
              </b>
              {quote && <span>「{quote}」</span>}
            </button>
          );
        })}
        <strong>
          {conflict && <TriangleAlert size={14} />}
          {relationLabels[pair.kind]}
        </strong>
      </div>
      {pair.reason && <p>{pair.reason}</p>}
      <Conditions pair={pair} />
      <div className="lm-check-link">
        <span>{pair.evidence ? "两段引文可定位 · 内容待核对" : "未定位双引文 · 可手动选段"}</span>
        <button className="lm-inline" onClick={() => review(pair)}>
          <BookOpenCheck size={15} />
          核对这组证据
        </button>
      </div>
    </article>
  );
}

export function Results({
  value,
  snapshot,
  question,
  sources,
  inspect,
  flash,
  review,
}: {
  value: CloudResult;
  snapshot: ReturnType<typeof prepareCloud>;
  question: string;
  sources: Source[];
  inspect: Inspect;
  flash: Props["flash"];
  review: Props["review"];
}) {
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const cite = (text: string) =>
    text.split(/(\[\d+\])/g).map((part, i) => {
      const token = part.match(/^\[(\d+)\]$/);
      if (!token) return part;
      const source = sources[Number(token[1]) - 1];
      const span = snapshot.windows[Number(token[1]) - 1];
      return (
        <button
          key={i}
          className="lm-citation"
          title={source.title}
          aria-label={"核对素材 " + token[1]}
          onClick={() => inspect(source, anchorAt(source, span.start, span.end))}
        >
          {part}
        </button>
      );
    });
  const conflicts =
    value.task === "relations" ? value.pairs.filter((p) => p.kind === "contradicts") : [];
  async function copyBrief() {
    if (value.task !== "studyBrief") return;
    const rendered = value.sections
      .map((section, i) => briefHeadings[i] + "\n" + section)
      .join("\n\n");
    const used = new Set(Array.from(rendered.matchAll(/\[(\d+)\]/g), (m) => Number(m[1])));
    const notes = sources.flatMap((s, i) =>
      used.has(i + 1) ? ["[" + (i + 1) + "] " + s.title] : [],
    );
    try {
      await navigator.clipboard.writeText(
        ["研究简报 · AI 生成，待核对", question, rendered, notes.join("\n")].join("\n\n"),
      );
      flash("已复制简报及所引材料的标题");
    } catch {
      flash("浏览器未允许复制，请检查剪贴板权限");
    }
  }
  return (
    <section className="lm-cloud-results" aria-label="云端分析结果">
      <div className="lm-result-meta">
        <span>
          AI 生成 · {value.via} ·{" "}
          {new Date(value.at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
          {value.tokens !== null ? " · " + value.tokens + " tokens" : ""}
        </span>
        {value.task === "studyBrief" && (
          <button className="lm-inline" onClick={copyBrief}>
            <Copy size={14} />
            复制简报
          </button>
        )}
      </div>
      {value.task === "relations" && (
        <>
          <div className="lm-pair-meta">
            <b>
              {value.pairs.length} 组关系 · {conflicts.length} 组可能冲突
            </b>
            {conflicts.length > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={conflictsOnly}
                  onChange={(e) => setConflictsOnly(e.target.checked)}
                />
                只看冲突
              </label>
            )}
          </div>
          {!value.pairs.length && <p>本次没有找到有充分依据的关系，可调整材料后重试。</p>}
          {(conflictsOnly ? conflicts : value.pairs).map((pair) => (
            <PairView
              key={pair.left + "-" + pair.right}
              pair={pair}
              review={review}
              sources={sources}
              inspect={inspect}
            />
          ))}
          {conflicts.length > 0 && (
            <small>请核对双方摘录及研究条件。这里的提示不会自动归档材料或改变你的判断。</small>
          )}
        </>
      )}
      {value.task === "answer" && (
        <>
          <h3>库中依据</h3>
          <p>{value.grounded ? cite(value.grounded) : "本次材料不足以回答问题。"}</p>
          {value.extra && (
            <aside>
              <h3>库外补充 · 请独立核实</h3>
              <p>{value.extra}</p>
            </aside>
          )}
        </>
      )}
      {value.task === "studyBrief" &&
        value.sections.map((text, i) => (
          <section key={i}>
            <h3>{briefHeadings[i]}</h3>
            <p>{cite(text)}</p>
          </section>
        ))}
      {value.task !== "relations" && (
        <small>编号对应当前对照素材。请核对原文后，再为自己的判断选择引用。</small>
      )}
    </section>
  );
}
