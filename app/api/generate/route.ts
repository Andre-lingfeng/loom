import { generationMessages, readGeneration } from "@/lib/server/generation-request";
import { completionSettings, modelFetch } from "@/lib/server/model-transport";
import { checkedAnswerText } from "@/lib/kb/answer-policy";
import { verifyClaim } from "@/lib/kb/claims";
import { NextResponse } from "next/server";

import { clientIp, consumeQuota, recordTokens, resolveTextModel } from "@/lib/server/model";
import { withMetrics } from "@/lib/server/metrics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function parseJson(raw: string): {
  understand?: string;
  intents?: string[];
  substance?: string;
  difference?: string;
  question?: string;
  sources?: unknown;
} | null {
  const cleaned = raw
    .replace(/```json/g, "")
    .replace(/```/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as {
      understand?: string;
      intents?: string[];
      substance?: string;
      difference?: string;
      question?: string;
    };
  } catch {
    return null;
  }
}

async function handle(request: Request) {
  const payload = readGeneration(await request.json().catch(() => null));
  if (!payload)
    return NextResponse.json({ error: "请检查任务、问题、材料和消息格式。" }, { status: 400 });
  const { task, sources } = payload;
  const resolved = resolveTextModel(payload);
  if (!resolved) {
    return NextResponse.json(
      { error: "还没配置模型，先去「模型接入」填一个 Key" },
      { status: 400 },
    );
  }

  if (resolved.shared) {
    const quota = consumeQuota(clientIp(request));
    if (!quota.ok) {
      return NextResponse.json({ error: quota.reason }, { status: 429 });
    }
  }

  const messages = generationMessages(payload);
  try {
    const response = await modelFetch(resolved, "chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${resolved.apiKey}`,
      },
      body: JSON.stringify({
        model: resolved.model,
        temperature: 0.2,
        max_tokens: 1600,
        ...completionSettings(resolved.baseUrl, resolved.model),
        messages,
      }),
      signal: AbortSignal.timeout(60_000),
    });

    if (!response.ok) {
      await response.body?.cancel();
      return NextResponse.json(
        { error: `模型请求失败（HTTP ${response.status}），请检查模型配置与服务额度` },
        { status: 502 },
      );
    }

    const data = (await response.json()) as {
      choices?: {
        finish_reason?: string;
        message?: { content?: string };
      }[];
      usage?: { total_tokens?: number };
    };

    const usage = (value: unknown) =>
      typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
    const tokens = usage(data.usage?.total_tokens);
    if (resolved.shared) recordTokens(tokens);
    // Only the provider's final answer may be displayed or re-sent.
    const raw = data.choices?.[0]?.message?.content;
    const text = typeof raw === "string" ? raw.trim() : "";
    if (text.length < 8) {
      return NextResponse.json({ error: "模型没有返回内容，请重试" }, { status: 502 });
    }

    if (task === "studyBrief" && data.choices?.[0]?.finish_reason === "length") {
      return NextResponse.json(
        { error: "模型返回的简报被截断，请缩小问题范围后重试。" },
        { status: 422 },
      );
    }

    if (task === "answer") {
      try {
        if (data.choices?.[0]?.finish_reason === "length") throw Error();
        return NextResponse.json({
          text: checkedAnswerText(text, sources.length),
          tokens,
          model: resolved.model,
        });
      } catch {
        return NextResponse.json(
          { error: "模型回答不完整或引用编号无效，请重新提问。" },
          { status: 422 },
        );
      }
    }

    if (task === "checkClaim") {
      try {
        if (data.choices?.[0]?.finish_reason === "length") throw Error();
        const check = verifyClaim(payload.question, sources, JSON.parse(text));
        return NextResponse.json({ check, tokens: data.usage?.total_tokens ?? null });
      } catch {
        return NextResponse.json(
          { error: "模型答复缺少可核对的原文或格式不正确。" },
          { status: 422 },
        );
      }
    }

    if (task === "conflict") {
      const parsed = parseJson(text);
      const substance = (parsed?.substance ?? "").trim();
      if (!substance) {
        return NextResponse.json({ error: "模型没有分析出分歧实质，稍后重试" }, { status: 502 });
      }
      return NextResponse.json({
        substance: substance.slice(0, 120),
        difference: (parsed?.difference ?? "").trim().slice(0, 20),
        question: (parsed?.question ?? "").trim().slice(0, 60),
        tokens,
        model: resolved.model,
      });
    }

    if (task === "suggest") {
      let enriched = text;
      let total = tokens;

      const parseList = (value: string) => {
        const parsed = parseJson(value);
        return Array.isArray(parsed?.sources) ? parsed.sources : [];
      };

      let list = parseList(enriched);

      // 模型偶尔会写成散文，追问一次只要 JSON
      if (list.length === 0) {
        if (resolved.shared) {
          const remaining = consumeQuota(clientIp(request));
          if (!remaining.ok) return NextResponse.json({ error: remaining.reason }, { status: 429 });
        }
        const retry = await modelFetch(resolved, "chat/completions", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${resolved.apiKey}`,
          },
          body: JSON.stringify({
            model: resolved.model,
            temperature: 0.2,
            max_tokens: 1600,
            ...completionSettings(resolved.baseUrl, resolved.model),
            messages: [
              ...messages,
              { role: "assistant", content: enriched.slice(0, 400) },
              {
                role: "user",
                content:
                  '只输出 JSON 对象，形如 {"sources":[{"title":"...","url":"https://...","reason":"..."}]}，不要任何解释。',
              },
            ],
          }),
          signal: AbortSignal.timeout(60_000),
        });

        if (retry.ok) {
          const retryData = (await retry.json()) as {
            choices?: { message?: { content?: string } }[];
            usage?: { total_tokens?: number };
          };
          const more = usage(retryData.usage?.total_tokens);
          if (resolved.shared) recordTokens(more);
          total = total !== null && more !== null ? total + more : null;
          enriched = retryData.choices?.[0]?.message?.content?.trim() ?? "";
          list = parseList(enriched);
        }
      }

      const candidates = list
        .map((item) => {
          const row = item as Record<string, unknown>;
          const title = typeof row.title === "string" ? row.title.trim() : "";
          const url = typeof row.url === "string" ? row.url.trim() : "";
          const reason = typeof row.reason === "string" ? row.reason.trim() : "";
          return { title, url, reason };
        })
        .filter((item) => item.title.length > 0)
        .slice(0, 4);

      if (candidates.length === 0) {
        return NextResponse.json(
          { error: "模型没有给出可用的材料建议，稍后重试" },
          { status: 502 },
        );
      }

      return NextResponse.json({
        suggestions: candidates,
        tokens: total,
        model: resolved.model,
      });
    }

    if (task === "intent") {
      const parsed = parseJson(text);
      const intents = (parsed?.intents ?? [])
        .map((item) => String(item).trim())
        .filter((item) => item.length >= 2)
        .slice(0, 3);

      if (intents.length === 0) {
        return NextResponse.json(
          { error: "模型没有给出可用的收藏理由，换个模型再试" },
          { status: 502 },
        );
      }

      return NextResponse.json({
        understand: (parsed?.understand ?? "").trim().slice(0, 80),
        intents,
        tokens,
        model: resolved.model,
      });
    }

    return NextResponse.json({
      text,
      tokens,
      model: resolved.model,
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return NextResponse.json(
      {
        error:
          name === "TimeoutError"
            ? "模型超时（60s），减少素材数量后重试"
            : "无法连接模型，检查 Base URL 与网络",
      },
      { status: 502 },
    );
  }
}

// 自动记录耗时与状态码，供 /api/metrics 聚合
export const POST = withMetrics("generate", handle);
