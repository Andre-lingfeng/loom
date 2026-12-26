import type { Source } from "@/lib/kb/types";
import { writeJudgment, asMarkdown } from "@/lib/kb/study";
import type { Study } from "@/lib/kb/study";
import type { Anchor } from "@/lib/kb/anchors";
import { validSet } from "@/lib/kb/anchors";
import { citeFromLibrary, isArchived } from "@/lib/kb/catalog";
import { reviseResearch } from "@/lib/kb/research";
import { withMaterials } from "@/lib/kb/revisit";
import { combineRefs, replacing, validateReview } from "@/lib/kb/review";
import type { Review } from "@/lib/kb/review";
import { planImport, type AddItems } from "@/lib/kb/importing/plan";
import type { Workspace } from "./useWorkspace";
import type { ActiveStudy } from "./useActiveStudy";
import type { Navigation } from "./useNavigation";

const uid = () => "u" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);

// Event handlers bridge the notebook domain and the UI. They never access
// storage or a model directly, and only close a dialog after a successful write.
export type StudyCommands = ReturnType<typeof studyCommands>;
export function studyCommands(
  {
    book,
    all,
    update,
    persist,
    flash,
    setError,
    locked,
  }: Pick<Workspace, "book" | "all" | "update" | "persist" | "flash" | "setError" | "locked">,
  { notebook, refs, picked, pending, draft, copyText, composing }: ActiveStudy,
  { setMode, setEditing, mode, activate }: Navigation,
) {
  function keepReview(record: Review | undefined, anchors: Anchor[]) {
    if (record)
      try {
        validateReview(record, picked);
      } catch {
        setError("两处引文无法定位，请重新选段。");
        return;
      }
    if (
      anchors.length &&
      (!validSet(anchors, notebook.ids, picked) ||
        (replacing(refs, anchors) &&
          !window.confirm(
            "这两份材料已有其他引用。用本次选段替换草稿中的引用吗？已保存的判断保持原样。",
          )))
    )
      return;
    if (
      !update({
        ...notebook,
        ...(record ? { reviews: [record, ...(notebook.reviews ?? [])] } : {}),
        ...(anchors.length ? { refs: combineRefs(refs, anchors) } : {}),
      })
    )
      return;
    setMode(null);
    if (anchors.length) {
      setEditing(true);
      requestAnimationFrame(() =>
        document.querySelector<HTMLTextAreaElement>(".lm-editor textarea")?.focus(),
      );
    }
    flash(
      record
        ? anchors.length
          ? "已保存核对并引用到草稿"
          : "已保存到核对记录"
        : "已引用到判断草稿",
    );
  }

  function submit(question: string, ids?: string[], preview?: Anchor[]) {
    if (!question) return;
    if (mode === "edit") {
      const next = reviseResearch(notebook, question, ids, Date.now());
      const changed = question !== notebook.question;
      const removesDraft = composing && refs.some((r) => changed || !next.ids.includes(r.sourceId));
      const clearsNote = changed && notebook.followUp?.gap.trim();
      if (
        (removesDraft || clearsNote) &&
        !window.confirm(
          "修改后会移除不再适用的草稿引用或待补说明。历史判断和草稿文字会保留。继续吗？",
        )
      )
        return;
      if (update(preview ? { ...next, preview } : next)) setMode(null);
      return;
    }
    if (!ids) return;
    const study: Study = {
      id: uid(),
      question,
      ids,
      history: [],
      ...(preview?.length ? { preview } : {}),
    };
    if (!persist({ ...book, studies: [study, ...book.studies], active: study.id })) return;

    activate();
  }
  const add: AddItems = (items, target) => {
    const next = planImport(book, all, items, target, Date.now(), uid);
    if (!persist(next.book, { sources: next.sources }))
      throw Error("导入未保存。请检查存储空间和其他标签页。");

    if (target.kind === "study") activate();
    setMode(null);
    flash(
      !next.count
        ? "已从素材库加入对照"
        : target.kind === "study"
          ? "已新建研究并加入 " + next.count + " 份素材"
          : target.kind === "attach"
            ? "已加入当前研究"
            : "已保存 " + next.count + " 份素材到本机",
    );
  };
  function save() {
    if (!pending || !draft.trim() || locked) return;
    const next = writeJudgment(notebook, draft, Date.now(), all);
    if (next === notebook) {
      flash("请先确认要引用的摘录");
      return;
    }
    if (update(next)) {
      setEditing(false);
      flash("判断已保存在本机");
    }
  }
  function chooseRefs(next: Anchor[]) {
    if (update({ ...notebook, refs: next })) {
      setEditing(true);
      setMode(null);
      return true;
    }
    return false;
  }
  function chooseRef(ref: Anchor) {
    return chooseRefs([...refs.filter((r) => r.sourceId !== ref.sourceId), ref]);
  }
  async function copy() {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      flash("已复制判断和所选出处");
    } catch {
      flash("浏览器未允许复制，请检查剪贴板权限");
    }
  }
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([asMarkdown(notebook, all)], { type: "text/markdown;charset=utf-8" }),
    );
    a.download =
      (notebook.question.replace(/[\\/:*?"<>|]/g, "").slice(0, 55) || "织识研究") + ".md";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  function saveIntent(source: Source, value: string) {
    if (isArchived(source)) return false;
    const next = { ...source, intent: value || undefined };
    if (
      !persist(book, {
        sources: all.map((s) => (s.id === source.id ? next : s)),
        metadataOnly: true,
      })
    )
      return false;

    return true;
  }
  function attachCitation(source: Source, r: Anchor) {
    if (
      replacing(refs, [r]) &&
      !window.confirm("用本次选段替换草稿中的旧引用吗？已保存的判断不受影响。")
    )
      return;
    try {
      if (!update(citeFromLibrary(notebook, source, r, Date.now()))) return;
      setEditing(true);
      setMode(null);
      flash("已引用到判断草稿");
      requestAnimationFrame(() =>
        document.querySelector<HTMLTextAreaElement>(".lm-editor textarea")?.focus(),
      );
    } catch {
      setError("引用已失效，请回到素材库重新选段。");
    }
  }
  function applySelection(selection: string[]) {
    const remaining = refs.filter((r) => selection.includes(r.sourceId));
    if (
      composing &&
      remaining.length !== refs.length &&
      !window.confirm("移出素材也会移除草稿中对应的引用。已保存的判断不受影响，继续吗？")
    )
      return;
    if (
      update({
        ...withMaterials(notebook, selection, Date.now()),
        refs: composing ? remaining : undefined,
      })
    )
      setMode(null);
  }

  return {
    keepReview,
    submit,
    add,
    save,
    chooseRefs,
    chooseRef,
    copy,
    download,
    saveIntent,
    attachCitation,
    applySelection,
  };
}
