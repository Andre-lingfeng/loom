import { verifyClaim } from "./claims.ts";
import { selectWindow, rangeInWindow, type Span } from "./passage.ts";
import type { Scope } from "./evidence.ts";
import {
  excerpt,
  splitAnswer,
  validateCitations,
  scopeOf,
  pairedEvidence,
  conflictHint,
  scopeKeys,
} from "./evidence.ts";
import type { RelationKind } from "./graph.ts";
import type { Source } from "./types.ts";

export type CloudTask = "relations" | "answer" | "studyBrief";
export type Credentials = { model: string; baseUrl: string; apiKey: string };
export type ModelAccess = {
  name: string;
  credentials?: Credentials;
};
export type Pair = {
  left: number;
  right: number;
  kind: RelationKind;
  reason: string;
  evidence?: [string, string];
  scope?: Scope;
  windows?: [Span, Span];
};
export type CloudContent =
  | { task: "relations"; pairs: Pair[] }
  | { task: "answer"; grounded: string; extra: string }
  | { task: "studyBrief"; sections: string[] };
export type CloudResult = CloudContent & { tokens: number | null; at: number; via: string };

export const cloudLimits = { relations: 24, answer: 8, studyBrief: 8 };
export const briefHeadings = ["主要发现", "适用范围", "待核对"] as const;

export function cloudIssue(task: CloudTask, sources: Source[], question: string) {
  if (!sources.length) return "请先选择对照素材。";
  if (task === "relations" && sources.length < 2) return "对照两份或更多素材，才能分析它们的关系。";
  if (sources.length > cloudLimits[task])
    return "本次最多分析 " + cloudLimits[task] + " 份素材，请先调整选择。";
  if (task !== "relations" && !question.trim()) return "请输入问题。";
  if (sources.some((s) => !s.text.trim() || s.supersededBy || s.absorbedBy))
    return "存在空白或已归档材料，请调整选择。";
  return "";
}

// Only these fields can leave the notebook. Use the very same snapshot for
// the disclosure and the POST. The local item ID, URL, notes and history stay local.
export function prepareCloud(
  task: CloudTask,
  sources: Source[],
  question: string,
  overrides: (number | undefined)[] = [],
) {
  const issue = cloudIssue(task, sources, question);
  if (issue) throw new Error(issue);
  const limit = task === "relations" ? 520 : 900;
  const windows = sources.map((s, i) => selectWindow(s, question, limit, overrides[i]));
  const input = {
    ...(task === "relations" ? {} : { task, question: question.trim() }),
    sources: sources.map((s, i) => {
      const { start, end } = windows[i];
      const raw = s.text.slice(start, end);
      return {
        id: "doc-" + (i + 1),
        title: s.title,
        text: task === "relations" ? excerpt(raw) : raw,
      };
    }),
  };
  return { input, windows };
}
export function cloudInput(task: CloudTask, sources: Source[], question: string) {
  return prepareCloud(task, sources, question).input;
}
export type CloudInput = ReturnType<typeof cloudInput>;

export function checkCredentials(value: Credentials): Credentials {
  const apiKey = value.apiKey.trim(),
    model = value.model.trim();
  const baseUrl = value.baseUrl
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/i, "");
  if (!apiKey || !model || !baseUrl) throw new Error("请填写服务地址、模型名和 API Key。");
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("请检查模型服务地址。");
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error("请使用不含凭据、查询参数或锚点的 HTTP 或 HTTPS 地址。");
  return { model, apiKey, baseUrl };
}

// The relationship endpoint folds whitespace. Map a unique quotation back
// to original UTF-16 offsets; never guess which of two identical passages is meant.
export function quoteRange(text: string, quote: string, span?: Span) {
  if (!span) {
    const folded = excerpt(text);
    if (!folded.includes(quote)) return;
    return rangeInWindow(text, quote, { start: 0, end: text.length });
  }
  return rangeInWindow(text, quote, span);
}

export function bindWindows(value: CloudResult, sources: Source[], windows: Span[]): CloudResult {
  if (value.task !== "relations") return value;
  const pairs = value.pairs.map((pair) => {
    const indexes = [pair.left, pair.right];
    if (
      pair.evidence &&
      !indexes.every((id, i) => quoteRange(sources[id].text, pair.evidence![i], windows[id]))
    ) {
      throw Error("引文在选段边界无法安全定位，请换段后重试。");
    }
    const spans: [Span, Span] = [windows[pair.left], windows[pair.right]];
    return { ...pair, windows: spans };
  });
  return { ...value, pairs };
}

export function parseCloud(
  task: CloudTask,
  input: CloudInput,
  data: Record<string, unknown>,
): CloudContent {
  const bad = "模型返回格式有误，请重试或更换模型。";
  if (task === "relations") {
    if (!Array.isArray(data.relations)) throw new Error(bad);
    const pairs: Pair[] = [];
    const seen = new Set<string>();
    for (const row of data.relations) {
      if (!row || typeof row !== "object") throw new Error(bad);
      const left = input.sources.findIndex((s) => s.id === row.source);
      const right = input.sources.findIndex((s) => s.id === row.target);
      if (
        left < 0 ||
        right < 0 ||
        left === right ||
        !["supports", "contradicts", "related", "duplicates"].includes(row.kind)
      )
        throw new Error(bad);
      const key = [left, right].sort().join("/");
      if (seen.has(key)) continue;
      seen.add(key);
      const pair: Pair = {
        left,
        right,
        kind: row.kind,
        reason: typeof row.reason === "string" ? row.reason.trim() : "",
      };
      if (row.scope && typeof row.scope === "object")
        pair.scope = scopeOf(row.scope as Record<string, unknown>);
      const q = row.evidence;
      const quotes =
        Array.isArray(q) && q.length === 2
          ? pairedEvidence(input.sources[left].text, input.sources[right].text, q[0], q[1])
          : undefined;
      if (pair.kind === "contradicts") {
        if (!pair.reason || !quotes || quotes[0] === quotes[1])
          throw new Error("冲突摘录无法在本次材料中核对，请重试。");
        if (!pair.scope || scopeKeys.some((k) => pair.scope![k] !== "same")) {
          pair.kind = "related";
          pair.reason = "适用条件不同或不明，请核对原文。";
        } else pair.reason = conflictHint;
      }
      if (quotes) pair.evidence = quotes;
      pairs.push(pair);
    }
    pairs.sort((a, b) => Number(b.kind === "contradicts") - Number(a.kind === "contradicts"));
    return { task, pairs };
  }
  if (typeof data.text !== "string") throw new Error(bad);
  if (task === "answer") return { task, ...splitAnswer(data.text, input.sources.length) };
  const match = data.text
    .trim()
    .match(/^【主要发现】([\s\S]*?)【适用范围】([\s\S]*?)【待核对】([\s\S]*)$/);
  if (!match) throw new Error("简报缺少分区，请重新生成。");
  const sections = match.slice(1).map((s) => s.trim());
  for (const section of sections) {
    if (!section || /【(?:主要发现|适用范围|待核对)】/.test(section)) throw new Error(bad);
    validateCitations(section, input.sources.length);
  }
  return { task, sections };
}

async function sendToModel(
  task: CloudTask | "checkClaim",
  input: CloudInput | { task: "checkClaim"; question: string; sources: CloudInput["sources"] },
  access: ModelAccess,
  signal: AbortSignal,
) {
  const creds = access.credentials ? checkCredentials(access.credentials) : {};
  const response = await fetch(task === "relations" ? "/api/relations" : "/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, ...creds }),
    signal,
  });
  if (!response.ok) {
    // Upstream errors may contain excerpts, endpoint details or secrets.
    if (response.status === 422)
      throw new Error("模型未给出可定位的原话或输出格式不正确。请更换片段后重试。");
    if (response.status === 429)
      throw new Error("请求频繁或共享额度已用完。请稍后重试，也可以接入自己的模型。");
    if (response.status === 400) throw new Error("请检查模型配置和所选材料后再试。");
    throw new Error("云端暂时无法完成分析，请检查模型连接或稍后重试。");
  }
  const data = await response.json();
  if (!data || typeof data !== "object") throw new Error("没有收到可用的模型结果。");
  return data;
}

export async function requestCheck(
  statement: string,
  sources: CloudInput["sources"],
  access: ModelAccess,
  signal: AbortSignal,
) {
  const input = {
    task: "checkClaim" as const,
    question: statement,
    sources: sources.map(({ title, text }, i) => ({ id: "doc-" + (i + 1), title, text })),
  };
  const data = await sendToModel("checkClaim", input, access, signal);
  return {
    ...verifyClaim(statement, input.sources, data.check),
    tokens: Number.isSafeInteger(data.tokens) && data.tokens >= 0 ? data.tokens : null,
    via: access.name,
  };
}

export async function requestCloud(
  task: CloudTask,
  input: CloudInput,
  access: ModelAccess,
  signal: AbortSignal,
): Promise<CloudResult> {
  const data = await sendToModel(task, input, access, signal);
  return {
    ...parseCloud(task, input, data),
    tokens: Number.isSafeInteger(data.tokens) && data.tokens >= 0 ? data.tokens : null,
    at: Date.now(),
    via: access.name,
  };
}
