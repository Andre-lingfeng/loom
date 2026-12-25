import {
  Check,
  Copy,
  BookmarkPlus,
  ChevronRight,
  Feather,
  History,
  PencilLine,
  Plus,
  Quote,
} from "lucide-react";
import { clearFollowUp, postpone } from "@/lib/kb/revisit";
import { when } from "./labels";
import type { Workspace } from "./useWorkspace";
import type { ActiveStudy } from "./useActiveStudy";
import type { Navigation } from "./useNavigation";
import type { StudyCommands } from "./studyCommands";
import { Citations } from "./Citations";

export function JudgmentPanel({
  workspace,
  study,
  nav,
  commands,
}: {
  workspace: Pick<Workspace, "all" | "error" | "update" | "flash" | "locked">;
  study: ActiveStudy;
  nav: Pick<Navigation, "open" | "showSource" | "setEditing">;
  commands: Pick<StudyCommands, "save" | "chooseRef" | "chooseRefs" | "copy">;
}) {
  const { all, error, update, flash, locked } = workspace;
  const {
    notebook,
    picked,
    proposals,
    refs,
    readyToCite,
    last,
    draft,
    pending,
    composing,
    copyText,
    changedContext,
  } = study;
  const { open, showSource, setEditing } = nav;
  const { save, chooseRef, chooseRefs, copy } = commands;
  return (
    <section className="lm-opinion" id="judgment">
      <div className="lm-subhead">
        <Feather size={20} />
        <h2>我的判断</h2>
        {notebook.history.length > 0 && (
          <button className="lm-inline" onClick={() => open("history")}>
            <History size={15} />
            历史记录
          </button>
        )}
      </div>
      {notebook.closedAt && (
        <div className="lm-restore-return">
          已结束回顾，资料和判断仍会保留
          <button
            className="lm-inline"
            onClick={() => update({ ...notebook, closedAt: undefined })}
          >
            恢复回顾
          </button>
        </div>
      )}
      {notebook.deferred && (
        <div className="lm-gap-note">
          <label htmlFor="lm-missing">
            <BookmarkPlus size={16} />
            还缺什么证据？
          </label>
          <button className="lm-inline" onClick={() => open("revisit")}>
            查看回顾
            <ChevronRight size={15} />
          </button>
          <textarea
            id="lm-missing"
            rows={2}
            maxLength={400}
            value={notebook.followUp?.gap ?? ""}
            onChange={(e) =>
              update(
                {
                  ...postpone(notebook, Date.now(), e.target.value),
                  closedAt: notebook.closedAt,
                },
                true,
              )
            }
            placeholder="例如，团队维护旧项目的耗时和返工记录（选填）"
          />
          <small>单独保存到本机。打开回顾时，用这里的内容查找新素材。</small>
        </div>
      )}
      {last && !composing ? (
        <div className="lm-saved">
          {changedContext && (
            <p className="lm-warning">此判断对应保存时的问题与材料。复制时将保留原问题。</p>
          )}
          <p>{last.text}</p>
          {last.refs?.length ? (
            <Citations items={last.refs} where="saved" all={all} showSource={showSource} />
          ) : (
            <p className="lm-warning">旧判断没有单独标明引用，可在修改时补选。</p>
          )}
          <div>
            <span>
              <Check size={14} />{" "}
              {last.confirmedAt
                ? "维持原判 · " + when(last.confirmedAt)
                : "已保存 · " + when(last.at)}
            </span>
            {last.refs?.length ? (
              <button className="lm-inline" disabled={!copyText} onClick={copy}>
                <Copy size={14} />
                复制并附出处
              </button>
            ) : null}
            <button className="lm-outline" onClick={() => setEditing(true)}>
              <PencilLine size={15} />
              修改判断
            </button>
          </div>
        </div>
      ) : (
        <div className="lm-editor">
          {changedContext && (
            <p className="lm-warning">对照内容已变更。保存将记录当前问题和材料，并保留上个版本。</p>
          )}
          {picked.length > 0 && (
            <section className="lm-cite" aria-label="选择判断依据">
              <span>
                <Quote size={14} />
                引用依据
              </span>
              {picked.map((s, i) => {
                const selected = refs.find((r) => r.sourceId === s.id);
                const suggestion = proposals.find((r) => r.sourceId === s.id);
                return (
                  <button
                    key={s.id}
                    aria-pressed={!!selected}
                    aria-label={(selected ? "取消引用 " : "引用 ") + (i + 1)}
                    title={suggestion ? s.title : "打开材料，手动选择段落"}
                    onClick={() =>
                      selected
                        ? chooseRefs(refs.filter((r) => r !== selected))
                        : suggestion
                          ? chooseRef(suggestion)
                          : showSource(s)
                    }
                  >
                    {selected ? <Check size={13} /> : <Plus size={13} />} [{i + 1}]
                  </button>
                );
              })}
              {picked.length > 1 &&
                proposals.length === picked.length &&
                refs.length < picked.length && (
                  <button
                    className="lm-all"
                    onClick={() =>
                      chooseRefs(
                        proposals.map((r) => refs.find((x) => x.sourceId === r.sourceId) ?? r),
                      )
                    }
                  >
                    引用这组对照
                  </button>
                )}
            </section>
          )}
          {!!refs.length && (
            <Citations
              items={refs}
              where="edit"
              all={all}
              ids={notebook.ids}
              showSource={showSource}
              chooseRefs={chooseRefs}
            />
          )}
          <textarea
            aria-label="写下我的判断"
            value={draft}
            rows={2}
            maxLength={4000}
            placeholder={
              notebook.deferred || !picked.length
                ? "写下你的初步想法，选好引用后再保存判断…"
                : "这些证据给了你什么启发？写下你的判断和理由…"
            }
            onChange={(e) => update({ ...notebook, draft: e.target.value }, true)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save();
              }
            }}
          />
          <div>
            <span className="lm-saveinfo">
              {error
                ? "请导出保留草稿"
                : draft.trim() && !refs.length
                  ? picked.length
                    ? "草稿已保留 · 请选引用"
                    : "草稿已保留 · 请补材料"
                  : pending && draft.trim()
                    ? "草稿已在本机保留"
                    : last
                      ? "保存后可回看旧判断"
                      : !refs.length && picked.length
                        ? "先选摘录，再保存判断"
                        : "仅保存在本机"}
            </span>
            {!notebook.deferred && (
              <button
                className="lm-inline lm-defer"
                onClick={() => {
                  if (update(postpone(notebook, Date.now()))) {
                    requestAnimationFrame(() => document.getElementById("lm-missing")?.focus());
                    flash("已标记待补，未新增判断");
                    setEditing(false);
                  }
                }}
              >
                <BookmarkPlus size={15} />
                暂不判断
              </button>
            )}
            {notebook.deferred && (
              <button
                className="lm-inline"
                onClick={() => {
                  if (
                    !notebook.followUp?.gap.trim() ||
                    window.confirm("取消待补会移除待补说明，保留判断和草稿。继续吗？")
                  )
                    update(clearFollowUp(notebook));
                }}
              >
                取消待补
              </button>
            )}
            {last && !notebook.deferred && (
              <button
                className="lm-inline"
                onClick={() => {
                  if (
                    update({
                      ...notebook,
                      draft: undefined,
                      refs: undefined,
                    })
                  )
                    setEditing(false);
                }}
              >
                取消
              </button>
            )}
            <button
              className="lm-primary"
              onClick={save}
              disabled={!pending || !draft.trim() || !readyToCite || locked}
              title="Ctrl / ⌘ + Enter"
            >
              保存判断
              <Check size={16} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
