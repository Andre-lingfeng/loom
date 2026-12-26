import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { snapshot } from "@/lib/server/metrics";

export const dynamic = "force-dynamic";

/**
 * 运行时指标（只读）。
 * 如果设置了 METRICS_TOKEN，只接受 Authorization 请求头，避免访问日志记录口令。
 * 无论哪种模式，都不返回任何用户内容。
 */
export async function GET(request: Request) {
  const expected = process.env.METRICS_TOKEN?.trim();

  const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };
  if (expected) {
    const presented = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1] ?? "";
    const given = Buffer.from(presented);
    const secret = Buffer.from(expected);
    if (given.length !== secret.length || !timingSafeEqual(given, secret)) {
      return NextResponse.json({ error: "需要访问口令" }, { status: 401, headers });
    }
  }

  return NextResponse.json(snapshot(), { headers });
}
