import { useEffect, useMemo, useRef, useState } from "react";
import { prepareCloud, bindWindows, cloudIssue } from "@/lib/kb/cloud-analysis";
import type { CloudResult, CloudTask } from "@/lib/kb/cloud-analysis";
import { requestCloud } from "@/lib/kb/cloud-client";
import type { Props, RelationState } from "./types";
import { rememberRelations, reorderRelations } from "@/lib/kb/relation-session";

// Preserve one result per task. Presentation components only edit the input,
// select a passage or start/stop a run. Never send during render or on mount.
export function useCloudAnalysis({
  sources,
  question,
  connection,
  blocked,
  configure,
  previous,
  remember,
}: RelationState & Pick<Props, "sources" | "question" | "connection" | "blocked" | "configure">) {
  const [task, setTask] = useState<CloudTask>("relations");
  const [ask, setAsk] = useState(question);
  const [restored] = useState(() => reorderRelations(previous, question, sources));
  const [results, setResults] = useState<Partial<Record<CloudTask, CloudResult>>>({
    relations: restored?.result,
  });
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const activeQuestion = task === "answer" ? ask : question;
  const access = connection.accessFor(task === "relations" ? "relations" : "generate");
  const issue = cloudIssue(task, sources, activeQuestion);
  const [choices, setChoices] = useState<Partial<Record<CloudTask, (number | undefined)[]>>>({
    relations: restored?.choices,
  });
  const snapshot = useMemo(
    () => (issue ? null : prepareCloud(task, sources, activeQuestion, choices[task])),
    [task, activeQuestion, issue, sources, choices],
  );
  const input = snapshot?.input;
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
    const started = performance.now();
    const handle = new AbortController();
    controller.current = handle;
    const timer = setTimeout(() => handle.abort(), 135000);
    setFailure("");
    setBusy(true);
    try {
      const bound = bindWindows(
        await requestCloud(task, input, access, handle.signal),
        sources,
        snapshot.windows,
      );
      const value = { ...bound, elapsedMs: Math.round(performance.now() - started) };
      if (controller.current === handle && !handle.signal.aborted) {
        setResults((old) => ({ ...old, [task]: value }));
        if (value.task === "relations")
          remember(rememberRelations(question, sources, choices.relations, value));
      }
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

  function switchTask(id: CloudTask) {
    if (busy) return;
    setTask(id);
    setFailure("");
  }
  function changeQuestion(value: string) {
    if (busy) return;
    setAsk(value);
    setChoices((old) => ({ ...old, answer: undefined }));
    setFailure("");
    setResults((old) => ({ ...old, answer: undefined }));
  }
  function changeWindow(i: number, start: number | undefined) {
    if (busy) return;
    const next = [...(choices[task] ?? [])];
    next[i] = start;
    if (task === "relations") remember(undefined);
    setChoices((old) => ({ ...old, [task]: next }));
    setResults((old) => ({ ...old, [task]: undefined }));
    setFailure("");
  }
  return {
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
    reused: !!result && result === restored?.result,
    failure,
    busy,
    stop,
    run,
    switchTask,
    changeQuestion,
    changeWindow,
  };
}
