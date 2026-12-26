import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { anchorAt } from "@/lib/kb/anchors";
import type { CloudResult, prepareCloud } from "@/lib/kb/cloud-analysis";
import { studyOf } from "@/lib/kb/papers";
import type { Source } from "@/lib/kb/types";
import type { Inspect } from "./types";

// All links refer to this result's immutable display order. A numbered link
// opens the supplied window, not an inferred supporting sentence.
export function useLinkedSources(
  value: CloudResult,
  sources: Source[],
  snapshot: ReturnType<typeof prepareCloud>,
  inspect: Inspect,
) {
  const [hovered, hover] = useState<number>();
  const [focused, focus] = useState<number>();
  const text =
    value.task === "studyBrief"
      ? value.sections.join("\n")
      : value.task === "answer"
        ? value.grounded
        : "";
  const used = new Set(Array.from(text.matchAll(/\[(\d+)\]/g), (m) => Number(m[1])));
  const active = hovered ?? focused;
  function common(n: number) {
    const source = sources[n - 1];
    const span = snapshot.windows[n - 1];
    return {
      title: source.title,
      "data-linked": active === n || undefined,
      onPointerEnter: () => hover(n),
      onPointerLeave: () => hover(undefined),
      onPointerCancel: () => hover(undefined),
      onFocus: () => focus(n),
      onBlur: () => focus(undefined),
      onClick() {
        hover(undefined);
        inspect(source, anchorAt(source, span.start, span.end));
      },
    };
  }

  function cite(line: string) {
    return line.split(/(\[\d+\])/g).map((part, i) => {
      const match = part.match(/^\[(\d+)\]$/);
      if (!match) return part;
      const n = Number(match[1]);
      if (!sources[n - 1] || !snapshot.windows[n - 1]) return part;
      return (
        <button
          key={i}
          className="lm-citation"
          aria-label={"核对素材 " + n}
          aria-description={sources[n - 1].title}
          {...common(n)}
        >
          {part}
        </button>
      );
    });
  }
  const links = used.size ? (
    <div className="lm-linked-sources" role="group" aria-label="本次引用的材料">
      <span>所引材料</span>
      {sources.map((s, i) =>
        used.has(i + 1) && snapshot.windows[i] ? (
          <button
            key={s.id}
            aria-label={"查阅引用 " + (i + 1) + " 的选段 · " + s.title}
            {...common(i + 1)}
          >
            <b>[{i + 1}]</b>
            <span>{studyOf(s)?.name ?? s.title}</span>
            <ArrowUpRight aria-hidden="true" size={13} />
          </button>
        ) : null,
      )}
    </div>
  ) : null;
  return { cite, links };
}
