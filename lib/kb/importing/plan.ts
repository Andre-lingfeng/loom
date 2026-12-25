import { withMaterials } from "../revisit.ts";
import type { Notebook, Study } from "../study.ts";
import { estimateTags, summarize } from "../text.ts";
import type { Source } from "../types.ts";
import { readDocument, type LocalDocument, maxFiles } from "./documents.ts";

export type NewItem = Omit<Source, "id" | "createdAt" | "openedAt">;
export type Destination = { kind: "library" | "attach" } | { kind: "study"; question: string };
export type AddItems = (items: NewItem[], target: Destination) => void;
export type Entry = { filename: string; error: string; doc?: LocalDocument; selected: boolean };

export function material(input: Omit<NewItem, "tags" | "summary">): NewItem {
  const text = input.text.trim(),
    title = input.title.trim();
  if (!text || !title) throw Error("请填写标题和正文。");
  // Index only the opening for auto-tags. Never truncate the stored source.
  const preview = text.slice(0, 4800);
  return {
    ...input,
    title,
    text,
    tags: estimateTags(title, preview),
    summary: summarize(preview).slice(0, 230) || preview.slice(0, 145),
  };
}

export function fileItem({ text, title, format, pageStarts }: LocalDocument) {
  return material({ text, title, format, kind: "file", ...(pageStarts ? { pageStarts } : {}) });
}
const fileKey = (text: string) => text.trim().replace(/\r\n?/g, "\n");

// Read one at a time. Keep draft entries away from browser storage until the
// user confirms the batch. A bad file cannot silently remove the good ones.
export async function prepareFiles(
  files: File[],
  existing: Source[],
  signal: AbortSignal,
  progress: (value: string) => void,
  read = readDocument,
) {
  if (files.length > maxFiles) throw Error("一次最多可选择 " + maxFiles + " 份文档，请分批添加。");
  const stored = new Set(existing.filter((s) => s.kind === "file").map((s) => fileKey(s.text)));
  const seen = new Set<string>();
  const entries: Entry[] = [];
  for (const [i, file] of files.entries()) {
    signal.throwIfAborted();
    const report = (s: string) => progress(i + 1 + " / " + files.length + " · " + s);
    report(file.name);
    try {
      const doc = await read(file, report);
      signal.throwIfAborted();
      const key = fileKey(doc.text);
      const error = stored.has(key)
        ? "库中已有相同正文"
        : seen.has(key)
          ? "与本批其他文件重复"
          : "";
      entries.push({ filename: file.name, error, doc: error ? undefined : doc, selected: !error });
      seen.add(key);
    } catch (e) {
      signal.throwIfAborted();
      entries.push({
        filename: file.name,
        error: e instanceof Error ? e.message : "读取失败，请单独重试。",
        selected: false,
      });
    }
  }
  return entries;
}

// Pure transaction plan shared by single and batch import. No storage, clock
// or routing dependencies. The owner persists book and material changes together.
export function planImport(
  book: Notebook,
  all: Source[],
  items: NewItem[],
  target: Destination,
  at: number,
  uid: () => string,
) {
  if (!items.length) throw Error("请至少选择一份素材。");
  const current = book.studies.find((s) => s.id === book.active);
  if (!current) throw Error("当前研究不可用，请重新打开。");
  const added: Source[] = [];
  const ids: string[] = [];
  for (const item of items) {
    if (!item.title.trim() || !item.text.trim()) throw Error("标题或正文为空，请检查后重试。");
    const match = [...added, ...all].find(
      (s) =>
        s.kind === item.kind &&
        (item.kind === "file"
          ? fileKey(s.text) === fileKey(item.text)
          : s.text === item.text &&
            s.title === item.title &&
            s.url === item.url &&
            s.thumbnail === item.thumbnail),
    );
    if (match?.absorbedBy || match?.supersededBy)
      throw Error("相同素材已归档，可在经典工作台查看。");
    if (match && target.kind === "library" && !added.includes(match))
      throw Error("这份素材已在库中，未重复保存。");
    const source = match ?? { ...item, id: uid(), createdAt: at, openedAt: at };
    if (!match) added.push(source);
    if (!ids.includes(source.id)) ids.push(source.id);
  }
  let next = book;
  if (target.kind === "attach") {
    const more = ids.filter((id) => !current.ids.includes(id));
    if (!more.length) throw Error("当前研究已包含这些素材。");
    next = {
      ...book,
      studies: book.studies.map((s) =>
        s === current ? withMaterials(current, [...current.ids, ...more], at) : s,
      ),
    };
  } else if (target.kind === "study") {
    const question = target.question.trim();
    if (!question || question.length > 135) throw Error("请填写 135 字以内的研究问题。");
    if (book.studies.some((s) => s.question === question))
      throw Error("已有同名研究，请换一个问题，或选择加入当前研究。");
    const study: Study = { id: uid(), question, ids, history: [] };
    next = { ...book, active: study.id, studies: [study, ...book.studies] };
  }
  return {
    book: next,
    sources: added.length ? [...added, ...all] : undefined,
    count: added.length,
  };
}
