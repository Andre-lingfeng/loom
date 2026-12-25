import { useMemo } from "react";
import { ArrowUpRight } from "lucide-react";
import type { Source } from "@/lib/kb/types";
import { pdfLabel } from "@/lib/kb/pdf-pages";
import type { Window as PassageWindow } from "@/lib/kb/passage";
import { anchorAt, textParts } from "@/lib/kb/anchors";
import type { Inspect } from "./types";

export function WindowPicker({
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
