import { useState } from "react";
import { BookOpen, ChevronRight, FileText, Search, FolderOpen } from "lucide-react";
import type { Source } from "@/lib/kb/types";
import type { Notebook, Study } from "@/lib/kb/study";
import { when, copyLabel } from "./labels";
import type { ActiveStudy } from "./useActiveStudy";
import type { Navigation } from "./useNavigation";
import { Citations } from "./Citations";

export function StudyList({
  mode,
  book,
  study,
  jump,
}: {
  mode: "notes" | "find" | "stars";
  book: Notebook;
  study: Pick<ActiveStudy, "withNotes" | "pinned">;
  jump: Navigation["jump"];
}) {
  const { withNotes, pinned } = study;
  const [filter, setFilter] = useState("");
  const list = mode === "notes" ? withNotes : mode === "stars" ? pinned : book.studies;
  const matching = list.filter((s) =>
    (s.question + " " + (s.history[0]?.text ?? "") + " " + (s.followUp?.gap ?? ""))
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  const search = (placeholder: string) => (
    <label className="lm-search">
      <Search size={17} />
      <input
        data-focus
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
    </label>
  );
  return (
    <>
      {list.length > 0 && search("查找问题或判断")}
      <div className="lm-options">
        {matching.map((s) => (
          <button key={s.id} className="lm-option" onClick={() => jump(s)}>
            <BookOpen size={18} />
            <span>
              {copyLabel(s)}
              {s.question}
              {s.history.length > 0 && <small>{s.history[0].text}</small>}
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      {!matching.length && (
        <div className="lm-blank">
          <FolderOpen />
          <p>
            {filter
              ? "没有匹配的研究"
              : mode === "stars"
                ? "点研究页右上角的星标，把常用研究放在这里。"
                : "在研究页写下并保存你的判断，就能在这里回看。"}
          </p>
        </div>
      )}
    </>
  );
}
export function StudyHistory({
  notebook,
  all,
  highlight,
  showSource,
}: {
  notebook: Study;
  all: Source[];
  highlight: Navigation["highlight"];
  showSource: Navigation["showSource"];
}) {
  return (
    <div className="lm-log">
      {notebook.history.map((h, i) => (
        <article
          key={i}
          className={highlight === i ? "lm-history-target" : undefined}
          tabIndex={-1}
        >
          <h3>
            {i === 0 ? "当前判断" : "上次判断"} · {when(h.at)}
          </h3>
          <p>{h.text}</p>
          {h.confirmedAt && <small>维持原判 · {when(h.confirmedAt)}</small>}
          {!!h.refs?.length && (
            <Citations items={h.refs} where="history" all={all} showSource={showSource} />
          )}
          <details>
            <summary>保存时的问题和素材</summary>
            <p>{h.question ?? notebook.question}</p>
            {(h.ids ?? notebook.ids)
              .map((id) => all.find((s) => s.id === id))
              .map(
                (s) =>
                  s && (
                    <button
                      className="lm-inline"
                      key={s.id}
                      onClick={() => showSource(s, "history")}
                    >
                      <FileText size={14} />
                      {s.title}
                    </button>
                  ),
              )}
          </details>
        </article>
      ))}
    </div>
  );
}
