import { seedSources } from "./seed.ts";
import { citationRows } from "./retrieval.ts";
import { formatRef, validSet } from "./anchors.ts";
import type { Anchor } from "./anchors.ts";
import type { Source } from "./types.ts";

import type { Review } from "./review.ts";
import { isReview, decisions } from "./review.ts";
import type { FollowUp } from "./revisit.ts";
import { validFollowUp, validTime } from "./revisit.ts";
export type Study = {
  followUp?: FollowUp;
  closedAt?: number;
  reviews?: Review[];
  id: string;
  question: string;
  ids: string[];
  /** Unconfirmed, revision-bound suggestions, separate from refs and history. */
  preview?: Anchor[];
  starred?: boolean;
  history: {
    confirmedAt?: number;
    text: string;
    at: number;
    question: string;
    ids: string[];
    refs?: Anchor[];
  }[];
  refs?: Anchor[];
  deferred?: boolean;
  draft?: string;
};
export interface Notebook {
  studies: Study[];
  /** Only legacy notebooks embedded source bodies. */
  shared?: true;
  added: Source[];
  active: string;
}

export function exampleBook(): Notebook {
  return {
    studies: [
      { id: "dev", question: "AI 编程真的能提高效率吗？", ids: ["s7", "s8"], history: [] },
      { id: "long", question: "长上下文能替代检索吗？", ids: ["s4", "s5", "s3"], history: [] },
      { id: "learn", question: "怎样记住所读的内容？", ids: ["s6"], history: [] },
    ],
    added: [],
    active: "dev",
  };
}

// Keep the original key for continuity. Shared notebooks hold only references.
export const bookKey = "loom.study.v1";
function validRefs(refs?: Anchor[]) {
  return (
    refs === undefined ||
    (Array.isArray(refs) &&
      refs.every(
        (r) =>
          r &&
          typeof r.sourceId === "string" &&
          Number.isInteger(r.start) &&
          Number.isInteger(r.end) &&
          typeof r.version === "string" &&
          (r.kind === "text" || r.kind === "paper"),
      ))
  );
}
const strings = (value: string[]) =>
  Array.isArray(value) && value.every((id) => typeof id === "string");

export function readBook(raw: string | null): Notebook {
  if (raw === null) return exampleBook();
  const book: Notebook = JSON.parse(raw);
  if (
    !Array.isArray(book.added) ||
    (book.shared !== undefined && (book.shared !== true || book.added.length > 0)) ||
    !Array.isArray(book.studies) ||
    new Set(book.added.map((s) => s.id)).size !== book.added.length ||
    new Set(book.studies.map((s) => s.id)).size !== book.studies.length ||
    !book.studies.some((s) => s.id === book.active) ||
    !book.studies.every(
      (s) =>
        typeof s.question === "string" &&
        typeof s.id === "string" &&
        !!s.id.trim() &&
        (s.starred === undefined || typeof s.starred === "boolean") &&
        strings(s.ids) &&
        new Set(s.ids).size === s.ids.length &&
        validRefs(s.refs) &&
        validRefs(s.preview) &&
        (!s.preview ||
          (s.preview.length <= 4 &&
            s.preview.every(
              (r) => r.kind === "text" && r.start >= 0 && r.end > r.start && r.end - r.start <= 120,
            ))) &&
        (s.reviews === undefined ||
          (book.shared === true &&
            Array.isArray(s.reviews) &&
            s.reviews.every((r) => isReview(r) && validRefs(r.refs)))) &&
        (s.draft === undefined || typeof s.draft === "string") &&
        (s.deferred === undefined || typeof s.deferred === "boolean") &&
        (s.followUp === undefined ||
          (book.shared === true && s.deferred === true && validFollowUp(s.followUp))) &&
        (s.closedAt === undefined || validTime(s.closedAt)) &&
        Array.isArray(s.history) &&
        s.history.every(
          (h) =>
            typeof h.text === "string" &&
            Number.isFinite(h.at) &&
            (h.confirmedAt === undefined || validTime(h.confirmedAt)) &&
            validRefs(h.refs) &&
            (h.ids === undefined || strings(h.ids)) &&
            (h.question === undefined || typeof h.question === "string"),
        ),
    ) ||
    !book.added.every(
      (s) =>
        typeof s.title === "string" &&
        typeof s.text === "string" &&
        strings(s.tags) &&
        typeof s.id === "string" &&
        !!s.id.trim() &&
        (s.url === undefined || (typeof s.url === "string" && /^https?:\/\//i.test(s.url))),
    )
  )
    throw new Error("无法读取研究记录");
  return book;
}
export function library(book: Notebook): Source[] {
  return [...book.added, ...seedSources()];
}

export function draftRefs(study: Study): Anchor[] {
  const last = study.history[0];
  return (
    study.refs ??
    (last?.question === study.question
      ? last.refs?.filter((r) => study.ids.includes(r.sourceId))
      : undefined) ??
    []
  );
}

// The order is meaningful. It determines the numbering on the evidence cards.
// A legacy entry without a selection cannot certify a changed selection.
export function contextChanged(study: Study): boolean {
  const last = study.history[0];
  if (!last) return false;
  return (
    last.question !== study.question ||
    (!!last.ids &&
      (last.ids.length !== study.ids.length || last.ids.some((id, i) => id !== study.ids[i])))
  );
}

export function isChanged(study: Study, text: string) {
  const last = study.history[0];
  return (
    text.trim() !== (last?.text ?? "") ||
    (!!last &&
      (contextChanged(study) ||
        JSON.stringify(draftRefs(study)) !== JSON.stringify(last.refs ?? [])))
  );
}

export function writeJudgment(study: Study, draft: string, at: number, sources: Source[]): Study {
  const text = draft.trim();
  const refs = draftRefs(study);
  if (!text || !isChanged(study, text) || !validSet(refs, study.ids, sources)) return study;
  return {
    ...study,
    history: [
      {
        text,
        at,
        question: study.question,
        ids: [...study.ids],
        refs: refs.map((r) => ({ ...r })),
      },
      ...study.history,
    ],
    draft: undefined,
    refs: undefined,
    deferred: undefined,
    followUp: undefined,
    closedAt: undefined,
  };
}

export function copyJudgment(h: Study["history"][number], sources: Source[]) {
  if (!h.refs || !h.question || !h.ids || !validSet(h.refs, h.ids, sources)) return null;
  return [h.question, h.text, ...h.refs.map((r, i) => formatRef(r, sources, i + 1))].join("\n\n");
}

export function suggestEvidence(question: string, sources: Source[]) {
  return citationRows(
    question,
    sources.filter((s) => !s.absorbedBy && !s.supersededBy),
  ).map((r) => r.sourceId);
}

export function asMarkdown(study: Study, sources: Source[]) {
  const items = study.ids
    .map((id) => sources.find((s) => s.id === id))
    .filter((s): s is Source => !!s);
  const draft = study.draft?.trim();
  const linked = (h: Study["history"][number]) => {
    const names = (h.ids ?? study.ids)
      .map((id) => sources.find((s) => s.id === id)?.title)
      .filter(Boolean);
    return [
      h.question ?? study.question,
      h.text,
      ...(h.confirmedAt ? ["维持原判 · " + new Date(h.confirmedAt).toISOString()] : []),
      ...(h.refs?.length
        ? h.refs.map((r, i) => formatRef(r, sources, i + 1))
        : ["旧记录未单独选择引用。"]),
      "当时对照的材料 · " + (names.join(" / ") || "无"),
    ].join("\n\n");
  };
  return [
    "# " + study.question,
    ...(study.closedAt ? ["已结束回顾 · " + new Date(study.closedAt).toISOString()] : []),
    ...(study.followUp?.gap.trim() ? ["待补证据 · " + study.followUp.gap] : []),
    ...(study.deferred ? ["状态 · 待补材料"] : []),
    ...(study.refs?.length
      ? ["## 草稿选中的摘录", ...study.refs.map((r, i) => formatRef(r, sources, i + 1))]
      : []),
    ...(draft && draft !== study.history[0]?.text ? ["## 未保存的草稿", draft] : []),
    "## 我的判断",
    study.history[0] ? linked(study.history[0]) : "尚未记录判断。",
    ...(study.reviews ?? []).map((r) =>
      [
        "## 证据核对 · " + decisions[r.decision],
        new Date(r.at).toISOString(),
        r.question,
        r.note,
        ...r.refs.map((a, i) => formatRef(a, sources, i + 1)),
      ].join("\n\n"),
    ),
    "## 当前对照材料（含未引用项）",
    ...items.map(
      (s, i) =>
        "### [" + (i + 1) + "] " + s.title + "\n\n" + s.summary + (s.url ? "\n\n" + s.url : ""),
    ),
    ...study.history
      .slice(1)
      .map((h) => "## 历史判断 · " + new Date(h.at).toLocaleString("zh-CN") + "\n\n" + linked(h)),
  ].join("\n\n");
}
