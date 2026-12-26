import { NextResponse } from "next/server";

import { tokenBudgetState, resolveTextModel, resolveVisionModel } from "@/lib/server/model";

export const dynamic = "force-dynamic";

/**
 * 部署后核对构建标识和配置状态。此处不访问模型供应商。
 * 不返回任何密钥内容，只说"有 / 没有"。
 */
export async function GET() {
  const textKey = !!resolveTextModel({});
  const vision = !!resolveVisionModel({});
  return NextResponse.json(
    {
      ok: true,
      release: process.env.LOOM_BUILD_COMMIT || null,
      time: new Date().toISOString(),
      runtime: process.env.VERCEL ? "vercel" : "node",
      quota: tokenBudgetState(),
      features: {
        localOnly: ["检索", "缺口检测", "简报", "图谱（本地算法）"],
        cloud: {
          relations: textKey,
          generate: textKey,
          vision,
        },
      },
      hint: textKey
        ? "服务端模型已配置，实际可用性需连接测试确认"
        : "未配置共享文本模型，可自行接入模型。本地功能不受影响",
    },
    { headers: { "cache-control": "no-store" } },
  );
}
