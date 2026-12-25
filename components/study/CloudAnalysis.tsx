"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  BookOpenCheck,
  ChevronDown,
  CircleHelp,
  Copy,
  FileText,
  ListFilter,
  LoaderCircle,
  MessagesSquare,
  Network,
  PlugZap,
  RefreshCw,
  Send,
  Settings2,
  TriangleAlert,
} from "lucide-react";
import {
  briefHeadings,
  prepareCloud,
  bindWindows,
  cloudIssue,
  requestCloud,
  quoteRange,
} from "@/lib/kb/study-cloud";
import type { CloudResult, CloudTask, Pair } from "@/lib/kb/study-cloud";
import type { Source } from "@/lib/kb/types";
import { pdfLabel } from "@/lib/kb/pdf-pages";
import type { Window as PassageWindow } from "@/lib/kb/passage";
import { anchorAt, textParts } from "@/lib/kb/anchors";
import type { Anchor } from "@/lib/kb/anchors";
import type { StudyModel } from "./ModelAccess";
import { studyOf } from "@/lib/kb/papers";
import { Conditions } from "./ReviewPanel";
import { ClaimPanel } from "./ClaimPanel";
import { Emblem } from "./Evidence";

const tasks = {
  relations: {
    title: "关系与冲突",
    label: "云端重算",
    icon: Network,
    action: RefreshCw,
    hint: "对照材料中的说法，找出相互支持、可能冲突、重复或相关的内容。",
  },
  answer: {
    title: "云端问答",
    label: "获取回答",
    icon: MessagesSquare,
    action: Send,
    hint: "基于所选材料回答。库外补充单独列出，点击编号可核对出处。",
  },
  studyBrief: {
    title: "研究简报",
    label: "生成简报",
    icon: FileText,
    action: FileText,
    hint: "围绕研究问题整理主要发现、适用范围和仍需核对的细节，逐段标明出处。",
  },
};
const relationLabels = {
  supports: "相互支持",
  contradicts: "可能冲突",
  duplicates: "内容重复",
  related: "相关",
};
type Inspect = (source: Source, ref?: Anchor) => void;
type Props = {
  sources: Source[];
  question: string;
  connection: StudyModel;
  configure: () => void;
  inspect: Inspect;
  choose: () => void;
  flash: (msg: string) => void;
  blocked: boolean;
  review: (pair: Pair) => void;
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

function WindowPicker({
  item,
  span,
  index,
  busy,
  change,
  inspect,
}: {
  item: Source;
  span: PassageWindow;
  index: number;
  busy: boolean;
  change: (start?: number) => void;
  inspect: Inspect;
}) {
  const parts = useMemo(() => textParts(item.text), [item.text]);
  const label = pdfLabel(item.pageStarts, span.start, span.end);
  return (
    <div className="lm-window">
      <span>
        {span.mode === "match" ? "按问题选段" : span.mode === "manual" ? "手动选段" : "正文开头"} ·{" "}
        {label || "第 " + (span.start + 1) + "–" + span.end + " 字"}
      </span>
      <select
        aria-label={"更换素材 " + (index + 1) + " 的选段"}
        disabled={busy}
        value={span.mode === "manual" ? String(span.start) : "auto"}
        onChange={(e) => change(e.target.value === "auto" ? undefined : Number(e.target.value))}
      >
        <option value="auto">自动选段</option>
        {parts.map(({ start, end }, n) => (
          <option key={start} value={start}>
            {n === 0 ? "从开头" : "从片段 " + (n + 1)} · {pdfLabel(item.pageStarts, start, end)}{" "}
            {item.text.slice(start, Math.min(end, start + 17))}…
          </option>
        ))}
      </select>
      <button
        className="lm-inline"
        onClick={() => inspect(item, anchorAt(item, span.start, span.end))}
      >
        查看原文 <ArrowUpRight size={13} />
      </button>
    </div>
  );
}

function Results({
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

export function CloudAnalysis({
  sources,
  question,
  connection,
  configure,
  inspect,
  choose,
  flash,
  blocked,
  review,
}: Props) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [task, setTask] = useState<CloudTask>("relations");
  const [ask, setAsk] = useState(question);
  const [results, setResults] = useState<Partial<Record<CloudTask, CloudResult>>>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const activeQuestion = task === "answer" ? ask : question;
  const access = connection.accessFor(task === "relations" ? "relations" : "generate");
  const issue = cloudIssue(task, sources, activeQuestion);
  const [choices, setChoices] = useState<Partial<Record<CloudTask, (number | undefined)[]>>>({});
  const snapshot = useMemo(
    () => (issue ? null : prepareCloud(task, sources, activeQuestion, choices[task])),
    [task, activeQuestion, issue, sources, choices],
  );
  const input = snapshot?.input;
  const info = tasks[task];
  const result = results[task];
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );
  function stop() {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setFailure("已停止等待。本次请求可能已发送并计费。");
  }
  async function run() {
    if (!snapshot || !input || controller.current || blocked) return;
    if (!access) {
      configure();
      return;
    }
    const handle = new AbortController();
    controller.current = handle;
    const timer = setTimeout(() => handle.abort(), 135000);
    setFailure("");
    setBusy(true);
    try {
      const value = bindWindows(
        await requestCloud(task, input, access, handle.signal),
        sources,
        snapshot.windows,
      );
      if (controller.current === handle && !handle.signal.aborted)
        setResults((old) => ({ ...old, [task]: value }));
    } catch (e) {
      if (controller.current !== handle) return;
      setFailure(
        handle.signal.aborted
          ? "分析超时，请减少材料或稍后重试。"
          : e instanceof TypeError || e instanceof SyntaxError
            ? "网络异常或服务未就绪，请稍后重试。"
            : e instanceof Error
              ? e.message
              : "云端分析失败，请重试。",
      );
    } finally {
      clearTimeout(timer);
      if (controller.current === handle) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  const origin = access?.credentials ? new URL(access.credentials.baseUrl).host : "服务端共享模型";
  return (
    <div className="lm-cloud">
      <div className="lm-cloud-head">
        <div className="lm-switch" role="group" aria-label="选择云端功能">
          {(Object.keys(tasks) as CloudTask[]).map((id) => {
            const Icon = tasks[id].icon;
            return (
              <button
                key={id}
                aria-pressed={task === id}
                disabled={busy}
                onClick={() => {
                  if (id !== task) setPreviewOpen(false);
                  setTask(id);
                  setFailure("");
                }}
              >
                <Icon size={15} />
                {tasks[id].title}
              </button>
            );
          })}
        </div>
        <button
          className="lm-inline lm-model-trigger"
          disabled={busy}
          onClick={configure}
          aria-label="查看模型配置"
          title="模型接入"
        >
          <i className={access ? "is-on" : ""} />
          <span>{access?.name ?? (connection.checking ? "检查配置中" : "未接入模型")}</span>
          <Settings2 size={15} />
        </button>
      </div>
      <div className="lm-cloud-body">
        <p className="lm-cloud-tip">{info.hint}</p>
        {task === "answer" && (
          <label className="lm-ask">
            <CircleHelp size={18} />
            <textarea
              aria-label="云端问题"
              rows={1}
              maxLength={300}
              value={ask}
              disabled={busy}
              placeholder="就当前对照素材提问…"
              onChange={(e) => {
                setAsk(e.target.value);
                setChoices((old) => ({ ...old, answer: undefined }));
                setFailure("");
                setResults((old) => ({ ...old, answer: undefined }));
              }}
            />
          </label>
        )}
        {snapshot && input ? (
          <details
            className="lm-cloud-input"
            key={task}
            onToggle={(e) => setPreviewOpen(e.currentTarget.open)}
          >
            <summary>
              <BookOpen size={16} />
              核对发送内容{" "}
              <span>
                {sources.length} 份素材{task !== "relations" ? "和问题" : ""}
              </span>
              <ChevronDown size={16} />
            </summary>
            {task !== "relations" && <p>问题 · {input.question}</p>}
            {input.sources.map((source, i) => (
              <section key={source.id}>
                <b>
                  [{i + 1}] {source.title}
                </b>
                {previewOpen && snapshot.windows[i].mode !== "full" && (
                  <WindowPicker
                    item={sources[i]}
                    span={snapshot.windows[i]}
                    busy={busy}
                    index={i}
                    inspect={inspect}
                    change={(start) => {
                      const next = [...(choices[task] ?? [])];
                      next[i] = start;
                      setChoices((old) => ({ ...old, [task]: next }));
                      setResults((old) => ({ ...old, [task]: undefined }));
                      setFailure("");
                    }}
                  />
                )}
                <p>{source.text}</p>
              </section>
            ))}
          </details>
        ) : (
          <div className="lm-cloud-issue">
            <span>{issue}</span>
            {!activeQuestion.trim() && task === "answer" ? null : (
              <button className="lm-outline" onClick={choose}>
                <ListFilter size={15} />
                选择素材
              </button>
            )}
          </div>
        )}
        {input && (
          <div className="lm-send">
            <div>
              {access ? (
                <span>将通过织识服务器发送给 {origin}，可能消耗额度。</span>
              ) : (
                <span>
                  {connection.checking
                    ? "正在检查可用模型…"
                    : connection.failed
                      ? "服务端状态未知，可检查连接或自行接入模型。"
                      : "接入模型后可以运行分析。本地功能照常可用。"}
                </span>
              )}
              <small>
                仅发送{task === "relations" ? "" : "问题、"}标题和预览片段，每份最多{" "}
                {task === "relations" ? 520 : 900} 字。长文可在上方换段，笔记和历史留在本机。
              </small>
            </div>
            {!access && !connection.checking ? (
              <button className="lm-primary" onClick={configure}>
                <PlugZap size={16} />
                接入模型
              </button>
            ) : null}
            {busy ? (
              <button className="lm-outline" onClick={stop}>
                停止等待
              </button>
            ) : (
              <button
                className={access ? "lm-primary" : "lm-outline"}
                disabled={!access || blocked}
                onClick={run}
              >
                <info.action size={15} />
                {info.label}
              </button>
            )}
          </div>
        )}
      </div>
      <div aria-live="polite">
        {busy && (
          <div className="lm-cloud-wait">
            <LoaderCircle className="lm-spin" size={16} />
            正在分析 {sources.length} 份素材，请稍候…
          </div>
        )}
        {failure && (
          <p className="lm-cloud-error" role="alert">
            {failure}
            {result ? " 下方保留上次结果。" : ""}
          </p>
        )}
      </div>
      {result && snapshot && (
        <Results
          key={result.at}
          question={question}
          value={result}
          snapshot={snapshot}
          review={review}
          sources={sources}
          inspect={inspect}
          flash={flash}
        />
      )}
      {snapshot && task !== "relations" && (
        <ClaimPanel
          key={JSON.stringify([task, activeQuestion, choices[task], result?.at])}
          text={
            result?.task === "answer"
              ? result.grounded
              : result?.task === "studyBrief"
                ? result.sections.join("\n")
                : ""
          }
          sources={sources}
          snapshot={snapshot}
          inspect={inspect}
          access={access}
          disabled={blocked || busy}
        />
      )}
      {!result && input && (
        <div className="lm-cloud-sources">
          {sources.map((s, i) => (
            <button key={s.id} onClick={() => inspect(s)} title={s.title}>
              <Emblem item={s} />
              <span>
                [{i + 1}] {studyOf(s)?.name ?? s.title}
              </span>
              <ArrowUpRight size={14} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
