// A tool can select numbered excerpts from the current preview. The arguments
// have no provision for file names, URLs, model credentials or library keys.
import { verifyClaim } from "./claims.ts";

export const toolName = "read_sources";
export type ReadPlan = { id: string; numbers: number[] };
type Catalog = { statement: string; titles: string[] };
type Clip = { source: number; text: string };
export type ToolRequest = Catalog &
  ({ step: "choose" } | { step: "review"; plan: ReadPlan; clips: Clip[] });
const invalid = () => new Error("选材请求或选段不符合当前范围。");
export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function plain(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && !!value.trim();
}

export function readPlan(value: unknown, count: number): ReadPlan {
  if (!isObject(value) || typeof value.id !== "string" || !/^[\w:-]{1,128}$/.test(value.id))
    throw invalid();
  const numbers: unknown = value.numbers;
  if (
    !Array.isArray(numbers) ||
    numbers.length > Math.min(count, 4) ||
    new Set(numbers).size !== numbers.length ||
    !numbers.every((n) => Number.isSafeInteger(n) && n >= 1 && n <= count)
  )
    throw invalid();
  return { id: value.id, numbers: [...numbers] };
}

export function parseToolRequest(data: unknown): ToolRequest {
  if (
    !isObject(data) ||
    !plain(data.statement, 600) ||
    !Array.isArray(data.titles) ||
    !data.titles.length ||
    data.titles.length > 8 ||
    !data.titles.every((s) => plain(s, 500))
  )
    throw invalid();
  const base: Catalog = { statement: data.statement, titles: [...data.titles] };
  if (data.step === "choose") {
    if (data.clips !== undefined || data.plan !== undefined || data.sources !== undefined)
      throw invalid();
    return { ...base, step: "choose" };
  }
  if (data.step !== "review") throw invalid();
  const plan = readPlan(data.plan, base.titles.length);
  if (
    !plan.numbers.length ||
    !Array.isArray(data.clips) ||
    data.clips.length !== plan.numbers.length
  )
    throw invalid();
  const clips = data.clips.map((item, i) => {
    if (!isObject(item) || item.source !== plan.numbers[i] || !plain(item.text, 900))
      throw invalid();
    return { source: plan.numbers[i], text: item.text };
  });
  return { ...base, step: "review", plan, clips };
}

// The first request never reads a document body. A second explicit action
// supplies the validated plan and reads only the chosen preview windows.
export function prepareToolRequest(
  statement: string,
  sources: { title: string; text: string }[],
  choice?: ReadPlan,
): ToolRequest {
  const titles = sources.map((s) => s.title);
  if (!choice) return parseToolRequest({ step: "choose", statement, titles });
  const plan = readPlan(choice, titles.length);
  return parseToolRequest({
    step: "review",
    statement,
    titles,
    plan,
    clips: plan.numbers.map((source) => ({ source, text: sources[source - 1].text })),
  });
}

// Provider numbers refer to the original title list, not the clipped subset.
// Remap to a dense array for verifyClaim, then map back for the browser reader.
export function verifyToolVerdict(input: ToolRequest, value: unknown) {
  if (
    input.step !== "review" ||
    !isObject(value) ||
    !Array.isArray(value.evidence) ||
    value.evidence.length > 8
  )
    throw invalid();
  const evidence = value.evidence.map((e) => {
    if (!isObject(e) || typeof e.source !== "number") throw invalid();
    const position = input.plan.numbers.indexOf(e.source);
    if (position < 0) throw invalid();
    return { source: position + 1, quote: e.quote };
  });
  const docs = input.clips.map(({ source, text }) => ({ title: input.titles[source - 1], text }));
  const check = verifyClaim(input.statement, docs, { ...value, evidence });
  return {
    ...check,
    evidence: check.evidence.map(({ source, quote }) => ({
      source: input.plan.numbers[source - 1],
      quote,
    })),
  };
}
