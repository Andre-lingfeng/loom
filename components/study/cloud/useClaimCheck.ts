import { useRef, useState, useEffect, useCallback } from "react";
import { requestCheck, requestEvidenceTool } from "@/lib/kb/cloud-client";
import type { ReadPlan } from "@/lib/kb/evidence-tool";
import type { CloudInput, ModelAccess } from "@/lib/kb/cloud-analysis";

type Check = Awaited<ReturnType<typeof requestCheck>>;
type Suggestion = { allowed: number[]; plan: ReadPlan; tokens: number | null };

// Only deliberate clicks can run either step. Changing the provider, the
// statement or the excerpts discards a pending selection and cancels late work.
export function useClaimCheck(
  sentence: string,
  selected: CloudInput["sources"],
  access: ModelAccess | null | undefined,
  disabled: boolean,
  reference: (source: number, quote: string) => unknown,
) {
  const [review, setReview] = useState<Check>();
  const [choice, setChoice] = useState<Suggestion>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [byTitle, setByTitle] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setReview(undefined);
    setBusy(false);
    setChoice(undefined);
    setError("");
  }, []);
  const signature = JSON.stringify([sentence, selected]);
  useEffect(() => {
    reset();
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, [
    access?.credentials?.apiKey,
    access?.credentials?.model,
    access?.credentials?.baseUrl,
    access?.name,
    signature,
    reset,
  ]);

  const useTool = byTitle && selected.length > 1;
  const choosing = useTool && !choice;
  const noSelection = !!choice && !choice.plan.numbers.length;
  async function check() {
    if (
      !access ||
      !sentence ||
      controller.current ||
      disabled ||
      sentence.length > 600 ||
      noSelection ||
      (choice && !choice.allowed.length)
    )
      return;
    const handle = new AbortController();
    controller.current = handle;
    setBusy(true);
    setError("");
    setReview(undefined);
    const timer = setTimeout(() => handle.abort(), 75000);
    try {
      const output = useTool
        ? await requestEvidenceTool(
            sentence,
            selected,
            access,
            handle.signal,
            choice?.plan,
            choice?.allowed,
          )
        : {
            kind: "review" as const,
            check: await requestCheck(sentence, selected, access, handle.signal),
          };
      if (controller.current !== handle || handle.signal.aborted) return;
      if (output.kind === "plan") {
        setChoice({ plan: output.plan, tokens: output.tokens, allowed: output.plan.numbers });
        return;
      }
      for (const q of output.check.evidence) reference(q.source, q.quote);
      setReview(output.check);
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
  return {
    busy,
    error,
    review,
    choice,
    choosing,
    noSelection,
    useTool,
    check,
    permit(n: number, value: boolean) {
      if (controller.current || review || !choice || !choice.plan.numbers.includes(n)) return;
      const allowed = choice.plan.numbers.filter((id) =>
        id === n ? value : choice.allowed.includes(id),
      );
      setChoice({ ...choice, allowed });
      setError("");
    },
    reset() {
      reset();
      setByTitle(false);
    },
    toggle(value: boolean) {
      reset();
      setByTitle(value);
    },
    cancel() {
      reset();
      setError("已停止等待，请求可能已计费。");
    },
  };
}
