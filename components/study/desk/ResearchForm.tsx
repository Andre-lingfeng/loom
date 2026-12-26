import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRight, Search } from "lucide-react";
import { previewAnchors } from "@/lib/kb/anchors";
import type { Study } from "@/lib/kb/study";
import { citationRows, type Ranked } from "@/lib/kb/retrieval";
import { SourceSelection } from "./SourceSelection";
import { initialSearchPool, researchPools, type SearchPool } from "@/lib/kb/research";
import type { Source } from "@/lib/kb/types";
import type { StudyCommands } from "./studyCommands";

const scopeNames = { all: "全部素材", mine: "我的资料", picked: "当前对照" } as const;
type Match = { question: string; pool: Source[]; rows: Ranked[] };

export function ResearchForm({
  mode,
  notebook,
  all,
  studies,
  onSubmit,
  openStudy,
}: {
  mode: "new" | "edit";
  notebook: Study;
  all: Source[];
  studies: Study[];
  onSubmit: StudyCommands["submit"];
  openStudy: (s: Study) => void;
}) {
  const [custom, setCustom] = useState(mode === "edit" ? notebook.question : "");
  const [selection, setScope] = useState<SearchPool>();
  const [refresh, setRefresh] = useState(false);
  const [match, setMatch] = useState<Match>();
  const pools = useMemo(() => researchPools(all, notebook.ids), [all, notebook.ids]);
  const scope = selection ?? initialSearchPool(mode, pools);
  const pool = pools[scope];
  const question = custom.trim();
  const runSearch = mode === "new" || refresh;
  const previous = mode === "new" && studies.find((s) => s.question === question);
  const rows = match?.question === question && match.pool === pool ? match.rows : undefined;
  const [override, setOverride] = useState<{ pool: Source[]; ids: string[] }>();
  const chosen = override?.pool === pool ? override.ids : undefined;
  const ids = chosen ?? rows?.map((r) => r.sourceId);
  useEffect(() => {
    if (!runSearch || !question) return;
    const timer = setTimeout(
      () => setMatch({ question, pool, rows: citationRows(question, pool) }),
      240,
    );
    return () => clearTimeout(timer);
  }, [runSearch, question, pool]);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!question) return;
    if (!runSearch) return onSubmit(question);
    const results = rows ?? citationRows(question, pool);
    const selected = ids ?? results.map((r) => r.sourceId);
    onSubmit(question, selected, previewAnchors(results, pool, selected));
  }
  return (
    <form className="lm-question" onSubmit={submit}>
      <label>
        你想弄清什么问题？
        <textarea
          data-focus
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value);
            setOverride(undefined);
          }}
          placeholder="例如，哪两份材料给出了不同的解释？"
          maxLength={135}
          rows={3}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
          }}
        />
      </label>
      {mode === "edit" && (
        <label className="lm-tick">
          <input
            type="checkbox"
            checked={refresh}
            onChange={(e) => {
              setRefresh(e.target.checked);
              setOverride(undefined);
            }}
          />
          重新检索，更新对照素材
        </label>
      )}
      {runSearch && (
        <>
          <fieldset className="lm-search-pool">
            <legend>这次从哪里找？</legend>
            <div>
              {(Object.keys(scopeNames) as SearchPool[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={scope === key}
                  aria-label={scopeNames[key]}
                  disabled={key !== "all" && !pools[key].length}
                  onClick={() => {
                    if (key !== scope) {
                      setScope(key);
                      setOverride(undefined);
                    }
                  }}
                >
                  {scopeNames[key]}
                  <span>{pools[key].length}</span>
                </button>
              ))}
            </div>
          </fieldset>
          {question && rows && ids ? (
            <SourceSelection
              key={scope + ":" + question}
              pool={pool}
              suggested={rows}
              selected={ids}
              manual={!!chosen}
              change={(ids) => setOverride(ids ? { pool, ids } : undefined)}
            />
          ) : (
            <div className="lm-match-summary" role="status">
              <p>
                <Search size={15} />
                {question
                  ? "正在本机检索…"
                  : scope === "mine"
                    ? "只查自己添加的资料，排除示例。"
                    : scope === "all" && pools.all.length > pools.mine.length
                      ? "包含示例资料，开始后仍可调整。"
                      : "在本机检索，开始后仍可调整素材。"}
              </p>
            </div>
          )}
        </>
      )}
      {mode === "edit" && (
        <p>
          历史判断和草稿文字会保留。改题后需重选引用，待补说明会清空。
          {refresh ? "将使用本次检索结果。" : "保留当前对照素材。"}
        </p>
      )}
      {previous && <p>已有同名研究。可以打开原记录，或保留原记录并另建一份。</p>}
      <div className="lm-actions">
        {previous && (
          <button type="button" className="lm-inline" onClick={() => openStudy(previous)}>
            打开已有研究
          </button>
        )}
        <button className="lm-primary" disabled={!question}>
          {mode === "new" ? (previous ? "另建研究" : "开始研究") : "保存修改"}
          <ArrowRight size={16} />
        </button>
      </div>
    </form>
  );
}
