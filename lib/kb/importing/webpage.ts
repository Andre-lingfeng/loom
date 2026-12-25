import { sourceAddress } from "../source-url.ts";

export async function readWebpage(value: string, signal?: AbortSignal) {
  const url = sourceAddress(value);
  const request = new URL(url);
  request.hash = "";
  const fallback = "网页提取暂时不可用，请重试或手动粘贴正文。";
  const timeout = AbortSignal.timeout(18000);
  try {
    const res = await fetch("/api/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: request.href }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (res.status === 429) throw Error("网页提取次数暂时用完，可手动粘贴正文。");
    if (res.status === 400) throw Error("网页地址无法访问，请检查链接或手动粘贴正文。");
    if (!res.ok) throw Error(fallback);
    const data = await res.json().catch(() => null);
    if (typeof data?.text !== "string" || !data.text.trim()) throw Error(fallback);
    return {
      url,
      title: typeof data.title === "string" ? data.title.trim().slice(0, 180) : "",
      text: data.text.trim(),
      truncated: data.truncated === true,
    };
  } catch (e) {
    signal?.throwIfAborted();
    if (timeout.aborted) throw Error("网页提取超时，可重试或手动粘贴正文。");
    if (e instanceof TypeError) throw Error(fallback);
    throw e;
  }
}
