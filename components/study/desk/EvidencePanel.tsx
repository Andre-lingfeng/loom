import { useLocalFile } from "../runtime";
import {
  BookOpenCheck,
  ChevronRight,
  Cloud,
  Columns2,
  GitCompareArrows,
  ListFilter,
  Quote,
  TextSearch,
} from "lucide-react";
import type { StudyCommands } from "./studyCommands";
import { Evidence } from "../Evidence";
import { lazy, Suspense, useState } from "react";
import type { StudyModel } from "../ModelAccess";
import { isExample } from "@/lib/kb/papers";
import type { Workspace } from "./useWorkspace";
import type { ActiveStudy } from "./useActiveStudy";
import type { Navigation } from "./useNavigation";

const CloudAnalysis = lazy(() =>
  import("../CloudAnalysis").then((m) => ({ default: m.CloudAnalysis })),
);

export function EvidencePanel({
  study,
  nav,
  workspace,
  connection,
  cite,
}: {
  study: Pick<ActiveStudy, "notebook" | "picked" | "clips">;
  nav: Pick<Navigation, "view" | "setView" | "open" | "showSource" | "startCheck">;
  workspace: Pick<Workspace, "flash" | "locked">;
  connection: StudyModel;
  cite: StudyCommands["chooseRef"];
}) {
  const { notebook, picked, clips } = study;
  const { view, setView, open, showSource, startCheck } = nav;
  const { flash, locked } = workspace;
  const localFile = useLocalFile();
  // Only prepare model inputs after the first explicit visit. The parent
  // keys this panel to the study and its sources so stale results cannot leak.
  const [visited, setVisited] = useState(view === "cloud");
  const selectedBoth = ["s7", "s8"].every((id) => picked.some((s) => s.id === id && isExample(s)));
  const relatedContext = ["s4", "s5"].every((id) =>
    picked.some((s) => s.id === id && isExample(s)),
  );
  return (
    <>
      <section aria-label="研究材料">
        {picked.length < notebook.ids.length && (
          <p className="lm-warning">已归档或缺失的素材已移出本次对照。历史判断仍可回看。</p>
        )}
        <div className="lm-tabs">
          <button aria-pressed={view === "compare"} onClick={() => setView("compare")}>
            <Columns2 />
            证据对照
          </button>
          <button aria-pressed={view === "extract"} onClick={() => setView("extract")}>
            <Quote />
            {picked.length > 0 &&
            picked.every((s) => isExample(s) && (s.id === "s7" || s.id === "s8"))
              ? "原文摘录"
              : "素材摘录"}
          </button>
          {!localFile && (
            <button
              aria-pressed={view === "cloud"}
              onClick={() => {
                setVisited(true);
                setView("cloud");
              }}
            >
              <Cloud />
              云端分析
            </button>
          )}
          <button className="lm-adjust" onClick={() => open("choose")}>
            <ListFilter />
            调整素材
          </button>
        </div>
        {visited && !localFile && (
          <div hidden={view !== "cloud"}>
            <Suspense fallback={<p role="status">正在打开云端分析…</p>}>
              <CloudAnalysis
                sources={picked}
                question={notebook.question}
                connection={connection}
                configure={() => open("model")}
                inspect={(s, r) => showSource(s, null, r)}
                choose={() => open("choose")}
                flash={flash}
                blocked={locked}
                review={startCheck}
              />
            </Suspense>
          </div>
        )}
        {view !== "cloud" && (
          <>
            <div className="lm-grid">
              {picked.map((s, i) => (
                <Evidence
                  key={s.id}
                  item={s}
                  excerpt={clips.get(s.id)}
                  onCite={
                    locked
                      ? undefined
                      : (ref) => {
                          if (cite(ref)) flash("已引用到判断草稿");
                        }
                  }
                  index={i}
                  extract={view === "extract"}
                  open={() => showSource(s, null, clips.get(s.id)?.ref)}
                />
              ))}
            </div>
            {!picked.length && (
              <div className="lm-blank">
                <TextSearch />
                <h3>还没有可对照的材料</h3>
                <p>请核对对象和时间是否同时有依据，也可以手动选择或补充材料。</p>
                <button className="lm-outline" onClick={() => open("choose")}>
                  从素材库选择
                </button>
              </div>
            )}
            {(selectedBoth || relatedContext) && (
              <div className="lm-insight">
                <GitCompareArrows size={19} />
                <b>对照提示</b>
                <span>
                  {selectedBoth
                    ? "独立编程和维护熟悉的项目是两种任务。耗时各以本研究的对照组为基准。"
                    : "模型能容纳长文本，和它能否准确调用中间的信息，是两个不同的问题。"}
                </span>
              </div>
            )}
          </>
        )}
      </section>
      {(picked.length >= 2 || !!notebook.reviews?.length) && (
        <div className="lm-check-entry">
          {picked.length >= 2 && (
            <button className="lm-inline" onClick={() => startCheck()}>
              <BookOpenCheck size={16} />
              核对证据
            </button>
          )}
          {notebook.reviews?.length ? (
            <button className="lm-inline" onClick={() => open("checks")}>
              核对记录 · {notebook.reviews.length}
              <ChevronRight size={14} />
            </button>
          ) : (
            <span>对照两处原文，记录你的看法</span>
          )}
        </div>
      )}
    </>
  );
}
