import { seedSources } from "./seed.ts";
import { rank, tokenize } from "./text.ts";
import type { Source } from "./types.ts";

export type Study = {
  id: string;
  question: string;
  ids: string[];
  starred?: boolean;
  history: { text: string; at: number; question: string; ids: string[] }[];
  draft?: string;
};
export interface Notebook {
  studies: Study[];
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

// Separate storage for the design trial. It never hydrates or changes the main library.
export const bookKey = "loom.study.v1";
export function readBook(raw: string | null): Notebook {
  if (raw === null) return exampleBook();
  const book: Notebook = JSON.parse(raw);
  if (
    !Array.isArray(book.added) ||
    !Array.isArray(book.studies) ||
    !book.studies.some((s) => s.id === book.active) ||
    !book.studies.every(
      (s) =>
        typeof s.question === "string" &&
        Array.isArray(s.ids) &&
        Array.isArray(s.history) &&
        s.history.every((h) => typeof h.text === "string" && Number.isFinite(h.at)),
    ) ||
    !book.added.every(
      (s) => typeof s.title === "string" && typeof s.text === "string" && Array.isArray(s.tags),
    )
  )
    throw new Error("无法读取研究记录");
  return book;
}
export function library(book: Notebook): Source[] {
  return [...book.added, ...seedSources()];
}

export function writeJudgment(study: Study, draft: string, at: number): Study {
  const text = draft.trim();
  if (!text || text === study.history[0]?.text) return study;
  return {
    ...study,
    history: [{ text, at, question: study.question, ids: [...study.ids] }, ...study.history],
    draft: undefined,
  };
}

// Let a topic shared by multiple items weigh more than a generic word like AI.
// Match whole tags as well as title and body, without singling out example IDs.
export function suggestEvidence(question: string, sources: Source[]): string[] {
  const pool = sources.filter((s) => !s.absorbedBy && !s.supersededBy);
  const q = question
    .toLowerCase()
    .replace(/写代码|写程序|程序员|代码开发/g, "编程")
    .replace(/记住|背书|记牢/g, "记忆")
    .replace(/读书|看书/g, "阅读");
  const words = new Set(
    tokenize(q).filter(
      (t) =>
        !["ai", "真的", "能不", "不能", "到底", "提高", "效率", "可以", "怎样", "工具"].includes(t),
    ),
  );
  const exact = rank(q, pool);
  const scored = pool
    .map((s) => {
      const title = s.title.toLowerCase();
      const body = s.text.toLowerCase();
      const tags = s.tags.map((t) => t.toLowerCase());
      const tagged = tags.some((t) => t.length >= 2 && q.includes(t) && t !== "ai");
      const hits = [...words].filter((w) => title.includes(w) || body.includes(w));
      const titleHits = hits.filter((w) => title.includes(w));
      const rankScore = exact.find((x) => x.sourceId === s.id)?.score ?? 0;
      const score = (tagged ? 10 : 0) + titleHits.length * 3 + hits.length + Math.min(rankScore, 3);
      return {
        id: s.id,
        score,
        valid: tagged || titleHits.length > 0 || hits.length >= 2 || rankScore > 0,
      };
    })
    .filter((x) => x.valid)
    .sort((a, b) => b.score - a.score);
  return scored
    .filter((x) => x.score > 0 && x.score >= (scored[0]?.score ?? 0) * 0.44)
    .slice(0, 4)
    .map((x) => x.id);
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
      "当时对照的材料 · " + (names.join(" / ") || "无"),
    ].join("\n\n");
  };
  return [
    "# " + study.question,
    ...(draft && draft !== study.history[0]?.text ? ["## 未保存的草稿", draft] : []),
    "## 我的判断",
    study.history[0] ? linked(study.history[0]) : "尚未记录判断。",
    "## 参考材料",
    ...items.map(
      (s, i) =>
        "### [" + (i + 1) + "] " + s.title + "\n\n" + s.summary + (s.url ? "\n\n" + s.url : ""),
    ),
    ...study.history
      .slice(1)
      .map((h) => "## 历史判断 · " + new Date(h.at).toLocaleString("zh-CN") + "\n\n" + linked(h)),
  ].join("\n\n");
}
