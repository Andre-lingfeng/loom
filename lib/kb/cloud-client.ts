import {
  isObject,
  prepareToolRequest,
  readPlan,
  verifyToolVerdict,
  type ReadPlan,
} from "./evidence-tool.ts";
import { verifyClaim } from "./claims.ts";
import {
  checkCredentials,
  parseCloud,
  type CloudTask,
  type CloudInput,
  type CloudResult,
  type ModelAccess,
} from "./cloud-analysis.ts";

// The only network boundary for study analysis. Explicit user actions supply
// a prepared request, never a notebook, a source collection or a storage key.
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
    redirect: "error",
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

export async function requestEvidenceTool(
  statement: string,
  sources: CloudInput["sources"],
  access: ModelAccess,
  signal: AbortSignal,
  selection?: ReadPlan,
  allowed?: readonly number[],
) {
  const input = prepareToolRequest(statement, sources, selection, allowed);
  const creds = access.credentials ? checkCredentials(access.credentials) : {};
  const response = await fetch("/api/evidence", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, ...creds }),
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    if (response.status === 429) throw Error("共享额度已用完。请稍后再试或接入自己的模型。");
    if (input.step === "choose")
      throw Error("模型没有返回可用的选材请求。本次未发送正文，可换用支持工具调用的模型。");
    throw Error("核对未完成或引文无法定位。请检查模型是否支持工具调用并复查选段。");
  }
  const data: unknown = await response.json();
  if (!isObject(data)) throw Error("没有收到有效的核对结果。");
  const tokens =
    typeof data.tokens === "number" && Number.isSafeInteger(data.tokens) && data.tokens >= 0
      ? data.tokens
      : null;
  if (input.step === "choose")
    return {
      kind: "plan" as const,
      plan: readPlan(data.plan, sources.length),
      tokens,
    };
  return {
    kind: "review" as const,
    check: {
      ...verifyToolVerdict(input, data.check),
      tokens,
      via: access.name,
    },
  };
}
