import { generationPrompt } from "./generation-prompts.ts";

const tasks = [
  "answer",
  "studyBrief",
  "checkClaim",
  "brief",
  "suggest",
  "intent",
  "reflect",
  "discuss",
  "conflict",
] as const;
export type Task = (typeof tasks)[number];
type Source = { title: string; text: string };
type Extra = { apiKey?: string; baseUrl?: string; model?: string };
type Entry = { role: "assistant" | "user"; text: string };
type Stat = { label: string; value: string };
type Generation = Extra & {
  task: Task;
  question: string;
  sources: Source[];
  notes: string[];
  history: Entry[];
  stats: Stat[];
};
const obj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
const isTask = (t: unknown): t is Task => tasks.some((item) => item === t);

// Sanitize once before allocating quota. Unknown properties (including local
// IDs) never enter model messages. A malformed explicit key cannot turn into
// a request billed to the shared demo account.
export function readGeneration(x: unknown): Generation | null {
  if (!obj(x)) return null;
  const { task, question = "", sources = [], notes = [], history = [], stats = [] } = x;
  if (
    !isTask(task) ||
    !text(question, task === "checkClaim" ? 600 : 4000) ||
    (["answer", "studyBrief", "checkClaim", "suggest", "reflect", "discuss"].includes(task) &&
      !question.trim()) ||
    !Array.isArray(sources) ||
    sources.length > 8 ||
    (!sources.length && !["brief", "answer", "suggest"].includes(task)) ||
    !Array.isArray(notes) ||
    notes.length > 32 ||
    !Array.isArray(history) ||
    history.length > 100 ||
    !Array.isArray(stats) ||
    stats.length > 24 ||
    (task === "brief" && !stats.length && !sources.length)
  )
    return null;
  const result: Generation = { task, question, sources: [], notes: [], history: [], stats: [] };
  for (const k of ["apiKey", "baseUrl", "model"] as const) {
    const v = x[k];
    if (v === undefined) continue;
    if (!text(v, 4096)) return null;
    result[k] = v;
  }
  for (const source of sources) {
    if (
      !obj(source) ||
      !text(source.title, 500) ||
      !text(source.text, task === "checkClaim" ? 900 : 200000) ||
      (task === "checkClaim" && !source.text.trim())
    )
      return null;
    result.sources.push({ title: source.title, text: source.text.slice(0, 900) });
  }
  for (const item of notes.slice(0, 6)) {
    if (!text(item, 2000)) return null;
    if (["answer", "discuss", "reflect"].includes(task)) result.notes.push(item);
  }
  for (const item of stats) {
    if (!obj(item) || !text(item.label, 200) || !text(item.value, 2000)) return null;
    if (task === "brief") result.stats.push({ label: item.label, value: item.value });
  }
  for (const item of history.slice(-8)) {
    if (!obj(item) || (item.role !== "user" && item.role !== "assistant") || !text(item.text, 8000))
      return null;
    if (task === "discuss" || task === "reflect")
      result.history.push({ role: item.role, text: item.text });
  }
  return result;
}

export function generationMessages({ task, question, notes, history, stats, sources }: Generation) {
  const context: string[] = [];
  if (question) context.push("问题：" + question);
  if (notes.length) context.push("以往记录（待核对）：", ...notes.map((n) => "- " + n));
  if (stats.length) context.push("统计：", ...stats.map((s) => "- " + s.label + "：" + s.value));
  context.push("素材：");
  sources.forEach((s, i) => context.push("[" + (i + 1) + "] " + s.title, s.text));
  const content =
    task === "checkClaim"
      ? JSON.stringify({
          statement: question,
          sources: sources.map(({ title, text }, i) => ({ source: i + 1, title, text })),
        })
      : context.join("\n");
  return [
    { role: "system", content: generationPrompt(task, sources.length) },
    ...history.map((item) => ({ role: item.role, content: item.text })),
    { role: "user", content },
  ];
}
