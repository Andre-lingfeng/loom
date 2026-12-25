import { useState } from "react";
import { ArrowRight, BookOpen, ChevronRight, FileText, Search, FolderOpen } from "lucide-react";
import type { FormEvent } from "react";
import type { Source } from "@/lib/kb/types";
import type { Notebook, Study } from "@/lib/kb/study";
import { when, copyLabel } from "./labels";
import type { ActiveStudy } from "./useActiveStudy";
import type { Navigation } from "./useNavigation";
import type { StudyCommands } from "./studyCommands";
import { Citations } from "./Citations";

export function ResearchForm({
  mode,
  notebook,
  onSubmit,
}: {
  mode: "new" | "edit";
  notebook: Study;
  onSubmit: StudyCommands["submit"];
}) {
  const [custom, setCustom] = useState(mode === "edit" ? notebook.question : "");
  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit(custom.trim());
  }
  return (
    <form onSubmit={submit}>
      <label>
        你想弄清什么问题？
        <textarea
          data-focus
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="例如，长上下文有哪些局限？"
          maxLength={135}
          rows={3}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit(e);
            }
          }}
        />
      </label>
      <p>
        {mode === "new"
          ? "在本机素材库中检索，之后可手动调整。"
          : "修改问题会保留当前素材和判断，清除待补说明与回顾状态。需要重新检索时，请新建研究。"}
      </p>
      <div className="lm-actions">
        <button className="lm-primary" disabled={!custom.trim()}>
          {mode === "new" ? "开始研究" : "保存修改"}
          <ArrowRight size={16} />
        </button>
      </div>
    </form>
  );
}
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
