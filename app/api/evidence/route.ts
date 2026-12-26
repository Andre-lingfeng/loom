import { NextResponse } from "next/server";
import { isObject, parseToolRequest } from "@/lib/kb/evidence-tool";
import { evidenceCompletion, evidenceResult } from "@/lib/server/evidence-tool";
import { withMetrics } from "@/lib/server/metrics";
import { resolveTextModel, consumeQuota, recordTokens, clientIp } from "@/lib/server/model";
import { modelFetch, officialDeepSeek } from "@/lib/server/model-transport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "cache-control": "private, no-store" } });
}

// Bound both declared and chunked request bodies before parsing any fields.
async function body(request: Request) {
  const max = 65536;
  if (
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "") ||
    Number(request.headers.get("content-length")) > max ||
    !request.body
  )
    throw Error();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw Error();
    }
    chunks.push(value);
  }
  const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!isObject(data)) throw Error();
  const fields = ["step", "statement", "titles", "plan", "clips", "model", "baseUrl", "apiKey"];
  if (Object.keys(data).some((k) => !fields.includes(k))) throw Error();
  const custom = [data.model, data.apiKey, data.baseUrl];
  if (
    custom.some((v) => v !== undefined) &&
    !custom.every((v) => typeof v === "string" && v.length <= 2048 && v.trim())
  )
    throw Error();
  return {
    input: parseToolRequest(data),
    model: resolveTextModel({
      baseUrl: typeof data.baseUrl === "string" ? data.baseUrl : undefined,
      apiKey: typeof data.apiKey === "string" ? data.apiKey : undefined,
      model: typeof data.model === "string" ? data.model : undefined,
    }),
  };
}

async function handle(request: Request) {
  const params = await body(request).catch(() => null);
  if (!params) return reply({ error: "请检查待核对结论、标题和材料编号。" }, 400);
  const { input, model } = params;
  if (!model) return reply({ error: "请先接入支持工具调用的文本模型。" }, 400);
  if (model.shared && !consumeQuota(clientIp(request)).ok)
    return reply({ error: "共享额度不足。" }, 429);
  try {
    const result = await modelFetch(model, "chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + model.apiKey },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(55000)]),
      body: JSON.stringify({
        model: model.model,
        temperature: 0,
        ...(officialDeepSeek(model.baseUrl) && model.model === "deepseek-flash"
          ? { thinking: { type: "disabled" } }
          : {}),
        ...evidenceCompletion(input),
      }),
    });
    if (!result.ok) {
      await result.body?.cancel();
      return reply({ error: "模型未能执行工具调用。" }, 502);
    }
    const data: unknown = await result.json();
    const count = isObject(data) && isObject(data.usage) ? data.usage.total_tokens : null;
    const tokens =
      typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
    if (model.shared) recordTokens(tokens);
    try {
      return reply({ ...evidenceResult(input, data), tokens });
    } catch {
      return reply({ error: "工具请求或引文不符合本次授权范围。" }, 422);
    }
  } catch {
    return reply({ error: "工具核对暂时不可用。" }, 502);
  }
}
export const POST = withMetrics("evidence", handle);
