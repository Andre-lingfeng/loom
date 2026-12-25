import { X } from "lucide-react";
import type { Source } from "@/lib/kb/types";
import type { Anchor } from "@/lib/kb/anchors";
import { resolveAnchor } from "@/lib/kb/anchors";
import type { Navigation } from "./useNavigation";
import type { StudyCommands } from "./studyCommands";

export function Citations({
  items,
  all,
  where,
  ids,
  showSource,
  chooseRefs,
}: {
  items: Anchor[];
  all: Source[];
  where: "saved" | "edit" | "history";
  ids?: string[];
  showSource: Navigation["showSource"];
  chooseRefs?: StudyCommands["chooseRefs"];
}) {
  return (
    <ol className="lm-excerpts">
      {items.map((r, i) => {
        const result = resolveAnchor(r, all);
        const source = all.find((s) => s.id === r.sourceId);
        return (
          <li key={r.sourceId}>
            <button
              disabled={!source}
              className="lm-peek"
              onClick={() =>
                source && showSource(source, where === "history" ? "history" : null, r)
              }
            >
              {result ? (
                <>
                  <b>
                    {where === "edit"
                      ? "[" + ((ids ?? []).indexOf(r.sourceId) + 1) + "]"
                      : "出处 " + (i + 1)}{" "}
                    · {result.label} · {result.s.title}
                  </b>
                  <span>{result.quote}</span>
                </>
              ) : (
                <strong>材料已变动或缺失，旧引用无法定位。请重新选择。</strong>
              )}
            </button>
            {where === "edit" && chooseRefs && (
              <button
                className="lm-tool"
                aria-label={"移除引用 " + ((ids ?? []).indexOf(r.sourceId) + 1)}
                onClick={() => chooseRefs(items.filter((x) => x !== r))}
              >
                <X size={14} />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
