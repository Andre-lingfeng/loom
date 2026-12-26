"use client";

import { useLocalFile } from "./runtime";
import { useState } from "react";
import { Check } from "lucide-react";
import { useStudyModel } from "./ModelAccess";
import { useWorkspace } from "./desk/useWorkspace";
import { useActiveStudy } from "./desk/useActiveStudy";
import { useNavigation } from "./desk/useNavigation";
import { studyCommands } from "./desk/studyCommands";
import { Sidebar, DeskHeader, ResearchTitle } from "./desk/DeskChrome";
import { EvidencePanel } from "./desk/EvidencePanel";
import { JudgmentPanel } from "./desk/JudgmentPanel";
import { StudyDialogs } from "./desk/StudyDialogs";
import { Recovery } from "./desk/StudyHelp";

export function StudyDesk() {
  const workspace = useWorkspace();
  const localFile = useLocalFile();
  const { ready, notice, initialError, recover, paused } = workspace;
  const [editing, setEditing] = useState(false);
  const study = useActiveStudy(workspace, editing);
  const nav = useNavigation(workspace, setEditing, study.refs);
  const commands = studyCommands(workspace, study, nav);
  const connection = useStudyModel(!localFile && (nav.view === "cloud" || nav.mode === "model"));
  if (initialError)
    return <Recovery initialError={initialError} recover={recover} paused={paused} />;
  const sidebar = <Sidebar workspace={workspace} study={study} nav={nav} />;
  const panels = { workspace, study, nav };
  return (
    <div
      data-runtime={localFile ? "file" : "web"}
      className={"loom-desk" + (nav.collapsed ? " lm-compact" : "")}
    >
      <aside className="lm-side">{sidebar}</aside>
      <main className="lm-main" aria-busy={!ready}>
        <DeskHeader {...panels} download={commands.download} />
        <div className="lm-sheet">
          <ResearchTitle study={study} open={nav.open} workspace={workspace} />
          <EvidencePanel
            cite={commands.chooseRef}
            key={JSON.stringify([
              study.notebook.id,
              study.notebook.question,
              [...study.notebook.ids].sort(),
            ])}
            {...panels}
            connection={connection}
          />
          <JudgmentPanel {...panels} commands={commands} />
        </div>
      </main>
      <StudyDialogs {...panels} commands={commands} connection={connection} sidebar={sidebar} />
      {notice && (
        <div role="status" className="lm-toast">
          <Check size={16} />
          {notice}
        </div>
      )}
    </div>
  );
}
