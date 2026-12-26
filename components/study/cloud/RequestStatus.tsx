import { useEffect, useState } from "react";
import { Check, FileCheck2, ListChecks, ScanText } from "lucide-react";

// Measure time in this browser. No assumptions about which steps the provider
// has already executed, how much it will charge or how long it has left.
export function Waiting({ message }: { message: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const id = window.setInterval(
      () => setSeconds(Math.floor((performance.now() - start) / 1000)),
      1000,
    );
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="lm-cloud-wait">
      <span className="lm-wait-mark" aria-hidden="true" />
      <span>{message}</span>
      <time aria-hidden="true" dateTime={"PT" + seconds + "S"}>
        {seconds} 秒
      </time>
    </div>
  );
}

export function ReadSteps({
  stage,
  requested,
  permitted,
  tokens,
}: {
  stage: "title" | "confirm" | "sending" | "done" | "empty";
  requested: number;
  permitted: number;
  tokens: number | null;
}) {
  const items = [
    {
      name: "按标题选材",
      Icon: ScanText,
      help: stage === "title" ? "暂不发正文" : "申请 " + requested + " 份",
    },
    {
      name: "确认范围",
      Icon: ListChecks,
      help:
        stage === "title" || stage === "empty"
          ? "等待选材"
          : stage === "confirm"
            ? "已勾选 " + permitted + " 份"
            : "同意 " + permitted + " 份",
    },
    {
      name: "核对原文",
      Icon: FileCheck2,
      help:
        stage === "done"
          ? tokens === null
            ? "已返回"
            : "共 " + tokens + " tokens"
          : stage === "sending"
            ? "等待结果"
            : "待确认",
    },
  ];
  const index = stage === "title" ? 0 : stage === "confirm" ? 1 : stage === "sending" ? 2 : 3;
  return (
    <ol className="lm-read-steps" aria-label="选材与核对进度">
      {items.map(({ name, Icon, help }, i) => {
        const skipped = stage === "empty" && i > 0;
        const complete = !skipped && index > i;
        const Symbol = complete ? Check : Icon;
        return (
          <li
            key={name}
            data-complete={complete || undefined}
            aria-current={index === i ? "step" : undefined}
          >
            <Symbol aria-hidden="true" size={17} />
            <span>
              <b>{name}</b>
              <small>{skipped ? "已跳过" : help}</small>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
