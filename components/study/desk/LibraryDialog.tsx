import { useState } from "react";
import { Catalog, CatalogReader } from "../Catalog";
import { addToStudy } from "@/lib/kb/catalog";
import type { Workspace } from "./useWorkspace";
import type { ActiveStudy } from "./useActiveStudy";
import type { Navigation } from "./useNavigation";
import type { StudyCommands } from "./studyCommands";

// Keep the catalog mounted behind its reader so a round trip preserves
// filters, scroll position and unapplied selections.
export function LibraryDialog({
  catalog,
  workspace,
  study,
  nav,
  commands,
}: {
  catalog: "choose" | "library";
  workspace: Pick<Workspace, "book" | "all" | "update" | "locked">;
  study: Pick<ActiveStudy, "notebook" | "picked" | "refs">;
  nav: Pick<Navigation, "open" | "setAttach" | "mode" | "showSource" | "reading">;
  commands: Pick<StudyCommands, "saveIntent" | "attachCitation" | "applySelection">;
}) {
  const { book, all, update, locked } = workspace;
  const { notebook, picked, refs } = study;
  const { mode, reading, showSource, open, setAttach } = nav;
  const { saveIntent, attachCitation, applySelection } = commands;
  const [filter, setFilter] = useState("");
  const [selection, setSelection] = useState(() => picked.map((s) => s.id));
  return (
    <>
      {" "}
      <Catalog
        sources={all}
        studies={book.studies}
        current={notebook}
        choose={catalog === "choose"}
        selected={catalog === "choose" ? selection : notebook.ids}
        inspect={(source) => showSource(source, catalog)}
        hidden={mode === "read"}
        query={filter}
        setQuery={setFilter}
        locked={locked}
        toggle={(s) => {
          if (catalog === "library") return update(addToStudy(notebook, s, Date.now()));
          setSelection((prev) =>
            prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id],
          );
          return true;
        }}
        apply={() => applySelection(selection)}
        add={() => {
          open("add");
          setAttach(false);
        }}
      />
      {mode === "read" && reading && (
        <CatalogReader
          key={reading.id}
          source={reading}
          query={filter}
          locked={locked}
          cited={refs.find((r) => r.sourceId === reading.id)}
          attached={notebook.ids.includes(reading.id)}
          save={catalog === "library" ? (value) => saveIntent(reading, value) : undefined}
          choose={catalog === "library" ? (r) => attachCitation(reading, r) : undefined}
        />
      )}
    </>
  );
}
