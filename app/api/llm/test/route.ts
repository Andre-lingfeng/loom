import { modelFetch, modelTarget, officialDeepSeek, readProbe } from "@/lib/server/model-transport";
import { NextResponse } from "next/server";

import { explainProviderError } from "@/lib/server/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * 用一次短请求验证实际可见的生成结果。仅收到 HTTP 200 还不能说明能输出正文。
 * 注意：密钥只在本次请求内使用，不落库、不回显、不打日志。
 */
export async function POST(request: Request) {
  const config = await readProbe(request);
  if (!config)
    return NextResponse.json(
      { ok: false, error: "请填写公网 HTTPS 模型地址、模型名和密钥。内网模型请在服务器配置。" },
      { status: 400 },
    );
  const { baseUrl, apiKey, model, provider } = config;

  const startedAt = Date.now();

  /** 列出该端点可用的模型（只在模型名疑似写错时才调用） */
  const listModels = async (): Promise<string[]> => {
    try {
      const res = await modelFetch(provider, "models", {
        headers: { authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { data?: { id?: string }[] };
      return (data.data ?? [])
        .map((item) => item.id)
        .filter((id): id is string => Boolean(id))
        .slice(0, 20);
    } catch {
      return [];
    }
  };

  try {
    const endpoint = `${baseUrl}/chat/completions`;
    const response = await modelFetch(provider, "chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with only the word OK." }],
        max_tokens: 64,
        ...(officialDeepSeek(modelTarget(provider)) && model === "deepseek-flash"
          ? { thinking: { type: "disabled" } }
          : {}),
        temperature: 0,
        stream: false,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const latencyMs = Date.now() - startedAt;

    if (!response.ok) {
      const text = await response.text();
      const looksLikeModelIssue =
        /model/i.test(text) || response.status === 404 || response.status === 400;
      const suggestions = looksLikeModelIssue ? await listModels() : [];

      // 把状态码翻译成"该怎么办"，比丢一段英文报错有用
      // Key 形态与平台不匹配时，直接指出问题在哪
      const keyHint =
        baseUrl.includes("deepseek") && !apiKey.startsWith("sk-")
          ? "DeepSeek 的 Key 以 sk- 开头；当前填的不像 DeepSeek Key，检查是不是复制了别的平台的"
          : baseUrl.includes("bigmodel") && !apiKey.includes(".")
            ? "智谱的 API Key 形如「id.secret」（中间有个点）；只复制了一半会 401"
            : baseUrl.includes("dashscope") && !apiKey.startsWith("sk-")
              ? "通义的 Key 以 sk- 开头，检查是否复制完整"
              : baseUrl.includes("openai") && !apiKey.startsWith("sk-")
                ? "OpenAI 的 Key 以 sk- 开头，检查是否复制完整"
                : "";

      const codeHint = explainProviderError(response.status, text);

      const reason =
        response.status === 401 || response.status === 403
          ? "Key 无效或没有权限：检查是否复制完整、是否过期、是否和这个平台对应"
          : response.status === 404
            ? "接口地址不对：Base URL 通常要以 /v1 结尾（如 https://api.deepseek.com/v1）"
            : response.status === 429
              ? "请求太频繁或额度用完了：稍后再试，或检查账户余额"
              : response.status === 400 && /model/i.test(text)
                ? "模型名不存在：从下方可用模型里选一个"
                : `上游返回 ${response.status}，检查地址、Key 与模型名`;

      return NextResponse.json({
        ok: false,
        latencyMs,
        status: response.status,
        endpoint,
        reason: codeHint || reason,
        keyHint,

        suggestions,
      });
    }

    const data = (await response.json()) as {
      model?: string;
      usage?: { total_tokens?: number };
      choices?: { finish_reason?: string; message?: { content?: unknown } }[];
    };
    const choice = data.choices?.[0];
    const text = choice?.message?.content;
    if (choice?.finish_reason === "length" || typeof text !== "string" || !text.trim()) {
      return NextResponse.json({
        ok: false,
        latencyMs,
        code: "no_output",
        error: "服务已连接，但模型未返回完整正文。请检查模型或推理设置。",
        tokens: data.usage?.total_tokens ?? null,
      });
    }

    return NextResponse.json({
      ok: true,
      latencyMs,
      model: data.model ?? model,
      tokens: data.usage?.total_tokens ?? null,
    });
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const name = error instanceof Error ? error.name : "Error";
    const message =
      name === "TimeoutError"
        ? "模型连接超时，请稍后重试。"
        : "无法建立连接，请检查模型地址和服务器网络。";
    return NextResponse.json({ ok: false, latencyMs, error: message });
  }
}
