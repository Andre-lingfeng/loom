import { useMemo, useState } from "react";
import { BookOpen, Check, ChevronDown, ListFilter, RotateCcw } from "lucide-react";
import { isExample } from "@/lib/kb/papers";
import { searchCatalog, type MaterialHit } from "@/lib/kb/catalog";
import { contextRange } from "@/lib/kb/literal";
import type { Source } from "@/lib/kb/types";
import type { Ranked } from "@/lib/kb/retrieval";

function extract(hit: MaterialHit) {
  const t = hit.source.text;
  if (!hit.body) return t.slice(0, 80) + (t.length > 80 ? "…" : "");
  const { start, end } = contextRange(t, hit.body, 34);
  return (
    <>
      {start ? "…" : ""}
      {t.slice(start, hit.body.start)}
      <mark>{t.slice(hit.body.start, hit.body.end)}</mark>
      {t.slice(hit.body.end, end)}
      {end < t.length ? "…" : ""}
    </>
  );
}

// The manual selection is a local edit, never feedback to the ranking
// function. Neither opening a paragraph nor filtering the list selects it.
export function SourceSelection({
  pool,
  selected,
  suggested,
  manual,
  change,
}: {
  pool: Source[];
  selected: string[];
  suggested: Ranked[];
  manual: boolean;
  change: (ids?: string[]) => void;
}) {
  const missing = !manual && suggested[0]?.unmatched?.join("」「");
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(24);
  const results = useMemo(
    () => (open ? searchCatalog(pool, filter, "active", new Map(), []).direct : []),
    [pool, filter, open],
  );
  const index = useMemo(() => new Map(pool.map((s) => [s.id, s])), [pool]);
  return (
    <div className="lm-source-selection">
      <div className="lm-match-summary">
        <b role="status">
          {selected.length > 0 && <Check size={15} />}
          {manual
            ? "手动选择 " + selected.length + " 份素材"
            : selected.length
              ? "找到 " + selected.length + " 份相关素材"
              : "暂未找到匹配。可换个问法或手动选材。"}
        </b>
        {selected.length > 0 && (
          <>
            <ul>
              {selected.map((id) => {
                const source = index.get(id);
                if (!source) return null;
                const suggestion = suggested.find((r) => r.sourceId === id);
                const sample = suggestion?.snippet;
                return (
                  <li key={id}>
                    <details>
                      <summary title={source.title}>
                        <BookOpen size={14} />
                        <span>
                          {isExample(source) && "示例 · "}
                          {source.title}
                        </span>
                        <ChevronDown size={14} />
                      </summary>
                      {suggestion?.matchedQuestion && (
                        <small className="lm-match-clue">
                          检索线索 · {suggestion.matchedQuestion}
                        </small>
                      )}
                      <blockquote>
                        {sample && source.text.includes(sample) ? (
                          sample
                        ) : (
                          <>
                            正文开头 · {source.text.slice(0, 120)}
                            {source.text.length > 120 ? "…" : ""}
                          </>
                        )}
                      </blockquote>
                    </details>
                  </li>
                );
              })}
            </ul>
            {missing ? (
              <small className="lm-match-gap" role="status">
                「{missing}」还没找到独立依据。可手动补选，或换个问法。
              </small>
            ) : (
              <small>
                {!manual && suggested[0]?.multipleRequests
                  ? "多个追问只匹配到一份材料，请展开核对每一项依据。"
                  : "点标题预览原文。相关材料可能只回答了部分问题。"}
              </small>
            )}
          </>
        )}
        {manual && !selected.length && <small>开始后将保留空白对照，可随时补选。</small>}
      </div>
      <div className="lm-pick-tools">
        <button
          className="lm-inline"
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <ListFilter size={15} />
          {open ? "收起选材" : "手动选材"}
        </button>
        {manual && (
          <button
            className="lm-inline"
            type="button"
            onClick={() => {
              change();
              setFilter("");
              setLimit(24);
            }}
          >
            <RotateCcw size={14} />
            恢复推荐
          </button>
        )}
      </div>
      {open && (
        <div className="lm-pick-list">
          <input
            type="search"
            aria-label="在本次范围查找原文"
            placeholder="在本次范围按标题或正文查找"
            value={filter}
            maxLength={120}
            onChange={(e) => {
              setFilter(e.target.value);
              setLimit(24);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) e.preventDefault();
            }}
          />
          <small role="status">
            找到 {results.length} 份 · 已选 {selected.length} 份。改变研究问题或检索范围会重新推荐。
          </small>
          <div role="group" aria-label="选择本次对照素材">
            {results.slice(0, limit).map((hit) => {
              const s = hit.source;
              const n = selected.indexOf(s.id);
              return (
                <label key={s.id} className="lm-pick-option">
                  <input
                    type="checkbox"
                    aria-label={"选择素材 " + s.title}
                    checked={n !== -1}
                    onChange={() =>
                      change(n === -1 ? [...selected, s.id] : selected.filter((id) => id !== s.id))
                    }
                  />
                  <span>
                    <b>
                      {isExample(s) && "示例 · "}
                      {s.title}
                    </b>
                    <small>{extract(hit)}</small>
                  </span>
                </label>
              );
            })}
            {results.length > limit && (
              <button type="button" className="lm-inline" onClick={() => setLimit(limit + 24)}>
                查看更多
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
