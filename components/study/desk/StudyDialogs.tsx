import { Reading } from "../reader/Reading";
import { Backlinks, RevisitPanel } from "../RevisitPanel";
import { ReviewPanel, ReviewLog } from "../ReviewPanel";
import { type StudyModel, ModelPanel } from "../ModelAccess";
import { ImportSource } from "../ImportSource";
import { DataPanel } from "../DataPanel";
import type { ReactNode } from "react";
import type { Workspace } from "./useWorkspace";
import type { ActiveStudy } from "./useActiveStudy";
import type { Navigation } from "./useNavigation";
import type { StudyCommands } from "./studyCommands";
import { DialogShell } from "./DialogShell";
import { LibraryDialog } from "./LibraryDialog";
import { ResearchForm } from "./ResearchForm";
import { StudyList, StudyHistory } from "./ResearchDialogs";
import { StudyHelp } from "./StudyHelp";

export function StudyDialogs({
  workspace,
  study,
  nav,
  commands,
  connection,
  sidebar,
}: {
  workspace: Workspace;
  study: ActiveStudy;
  nav: Navigation;
  commands: StudyCommands;
  connection: StudyModel;
  sidebar: ReactNode;
}) {
  const { book, all, locked, error, baseline, update, flash } = workspace;
  const { notebook, picked, refs } = study;
  const {
    mode,
    back,
    setMode,
    open,
    jump,
    reviewPair,
    showSource,
    highlight,
    reading,
    readingRef,
    fromSource,
    attach,
  } = nav;
  const { keepReview, submit, add, chooseRef } = commands;
  const catalog =
    mode === "read"
      ? back === "library" || back === "choose"
        ? back
        : null
      : mode === "library" || mode === "choose"
        ? mode
        : null;

  return (
    <DialogShell nav={nav} error={error} catalog={!!catalog} sidebar={sidebar}>
      {mode === "revisit" && (
        <RevisitPanel
          studies={book.studies}
          sources={all}
          update={update}
          locked={locked}
          inspect={(s, r) => showSource(s, "revisit", r)}
          create={() => open("new")}
          resume={(s) => {
            jump(s);
            if (!s.closedAt)
              requestAnimationFrame(() =>
                document.getElementById("judgment")?.scrollIntoView({ block: "start" }),
              );
          }}
        />
      )}
      {mode === "review" && picked.length >= 2 && (
        <ReviewPanel
          sources={picked}
          question={notebook.question}
          initial={reviewPair}
          disabled={locked}
          save={(r, cite) => keepReview(r, cite ? r.refs : [])}
        />
      )}
      {mode === "checks" && (
        <ReviewLog
          records={notebook.reviews ?? []}
          sources={all}
          current={picked.map((s) => s.id)}
          inspect={(s, r) => showSource(s, "checks", r)}
          cite={(anchors) => keepReview(undefined, anchors)}
        />
      )}
      {mode === "model" && (
        <ModelPanel
          connection={connection}
          done={(msg) => {
            setMode(null);
            flash(msg);
          }}
        />
      )}

      {(mode === "new" || mode === "edit") && (
        <ResearchForm
          mode={mode}
          notebook={notebook}
          all={all}
          studies={book.studies}
          onSubmit={submit}
          openStudy={jump}
        />
      )}
      {catalog && (
        <LibraryDialog
          key={catalog}
          catalog={catalog}
          workspace={workspace}
          study={study}
          nav={nav}
          commands={commands}
        />
      )}
      {(mode === "notes" || mode === "find" || mode === "stars") && (
        <StudyList book={book} mode={mode} study={study} jump={jump} />
      )}
      {mode === "data" && <DataPanel disabled={locked || !!error} baseline={baseline} />}
      {mode === "add" && (
        <ImportSource
          existing={all}
          add={add}
          attachDefault={attach}
          temporary={connection.temporary}
        />
      )}
      {mode === "read" && reading && !catalog && (
        <Reading
          item={reading}
          selected={readingRef}
          cited={refs.find((r) => r.sourceId === reading.id)}
          choose={!back && notebook.ids.includes(reading.id) ? chooseRef : undefined}
        />
      )}
      {mode === "read" && reading && catalog !== "choose" && (
        <Backlinks source={reading} studies={book.studies} open={fromSource} />
      )}

      {mode === "history" && (
        <StudyHistory notebook={notebook} all={all} highlight={highlight} showSource={showSource} />
      )}
      {mode === "help" && <StudyHelp />}
    </DialogShell>
  );
}
