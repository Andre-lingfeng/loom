import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowRight, BookOpen, Check, Search } from "lucide-react";
import { suggestEvidence, type Study } from "@/lib/kb/study";
import { isExample } from "@/lib/kb/papers";
import { initialSearchPool, researchPools, type SearchPool } from "@/lib/kb/research";
import type { Source } from "@/lib/kb/types";
import type { StudyCommands } from "./studyCommands";

const scopeNames = { all: "全部素材", mine: "我的资料", picked: "当前对照" } as const;
type Match = { question: string; pool: Source[]; ids: string[] };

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
  const ids = match?.question === question && match.pool === pool ? match.ids : undefined;
  useEffect(() => {
    if (!runSearch || !question) return;
    const timer = setTimeout(
      () => setMatch({ question, pool, ids: suggestEvidence(question, pool) }),
      240,
    );
    return () => clearTimeout(timer);
  }, [runSearch, question, pool]);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!question) return;
    onSubmit(question, runSearch ? (ids ?? suggestEvidence(question, pool)) : undefined);
  }
  return (
    <form className="lm-question" onSubmit={submit}>
      <label>
        你想弄清什么问题？
        <textarea
          data-focus
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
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
          <input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} />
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
                  onClick={() => setScope(key)}
                >
                  {scopeNames[key]}
                  <span>{pools[key].length}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <div className="lm-match-summary" role="status">
            {question && ids?.length ? (
              <>
                <b>
                  <Check size={15} />
                  找到 {ids.length} 份相关素材
                </b>
                <ul>
                  {ids.map((id) => {
                    const source = pool.find((s) => s.id === id);
                    if (!source) return null;
                    return (
                      <li key={id}>
                        <BookOpen size={14} />
                        <span>
                          {isExample(source) && "示例 · "}
                          {source.title}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p>
                <Search size={15} />
                {!question
                  ? scope === "mine"
                    ? "只查自己添加的资料，排除示例。"
                    : scope === "all" && pools.all.length > pools.mine.length
                      ? "包含示例资料，开始后仍可调整。"
                      : "在本机检索，开始后仍可调整素材。"
                  : ids
                    ? "暂未找到匹配。可换个问法，或开始后手动选材。"
                    : "正在本机检索…"}
              </p>
            )}
          </div>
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
