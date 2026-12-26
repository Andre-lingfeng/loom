"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  CircleHelp,
  FileText,
  ListFilter,
  MessagesSquare,
  Network,
  PlugZap,
  RefreshCw,
  Send,
  Settings2,
} from "lucide-react";
import type { CloudTask } from "@/lib/kb/cloud-analysis";
import { studyOf } from "@/lib/kb/papers";
import { ClaimPanel } from "./ClaimPanel";
import { Emblem } from "./Evidence";
import { Waiting } from "./cloud/RequestStatus";
import { Results } from "./cloud/Results";
import { WindowPicker } from "./cloud/WindowPicker";
import { useCloudAnalysis } from "./cloud/useCloudAnalysis";
import type { Props, RelationState } from "./cloud/types";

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
    hint: "回答仅依据所选材料。点击编号可核对原文，证据不足时会提示还缺什么。",
  },
  studyBrief: {
    title: "研究简报",
    label: "生成简报",
    icon: FileText,
    action: FileText,
    hint: "围绕研究问题整理主要发现、适用范围和仍需核对的细节，逐段标明出处。",
  },
};
export function CloudAnalysis(props: Props) {
  const [previous, remember] = useState<RelationState["previous"]>();
  // Reordering remounts position-sensitive answers and in-flight requests.
  // Only a completed, unchanged relation set may be rebound to new indexes.
  return (
    <OrderedAnalysis
      {...props}
      key={JSON.stringify(props.sources.map((s) => s.id))}
      previous={previous}
      remember={remember}
    />
  );
}

function OrderedAnalysis({
  previous,
  remember,
  sources,
  question,
  connection,
  configure,
  inspect,
  choose,
  flash,
  blocked,
  review,
}: Props & RelationState) {
  const [previewOpen, setPreviewOpen] = useState(false);

  const {
    task,
    ask,
    activeQuestion,
    access,
    issue,
    snapshot,
    input,
    choices,
    origin,
    result,
    reused,
    failure,
    busy,
    stop,
    run,
    switchTask,
    changeQuestion,
    changeWindow,
  } = useCloudAnalysis({ sources, question, connection, blocked, configure, previous, remember });
  const info = tasks[task];
  const characters = input?.sources.reduce((count, item) => count + [...item.text].length, 0) ?? 0;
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
                  switchTask(id);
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
              onChange={(e) => changeQuestion(e.target.value)}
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
                {sources.length} 份素材{task !== "relations" ? "和问题" : ""} · 正文 {characters}{" "}
                字符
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
                    change={(start) => changeWindow(i, start)}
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
        {busy && <Waiting message={"正在分析 " + sources.length + " 份素材，等待模型返回…"} />}
        {failure && (
          <div className="lm-cloud-error lm-recovery" role="alert">
            <div>
              {failure}
              <small>{result ? "下方仍是上次的结果。" : "本次选段仍在页面上。"}</small>
            </div>
            <button className="lm-inline" type="button" onClick={configure}>
              检查模型设置
            </button>
          </div>
        )}
      </div>
      {reused && (
        <p role="status" className="lm-cloud-tip">
          仅调整了素材顺序，已保留上次的关系和引文。没有再次调用模型。
        </p>
      )}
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
