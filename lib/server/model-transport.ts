import { checkCredentials } from "../kb/model-config.ts";
import { Agent, fetch } from "undici";
import { assertPublicUrl, publicConnections } from "./ssrf.ts";
import type { ResolvedModel } from "./model.ts";

type Provider = Pick<ResolvedModel, "baseUrl" | "shared">;
const configuredConnections = new Agent({ connections: 8, maxResponseSize: 8 * 1024 * 1024 });

// Only a URL selected by the operator through server configuration can be
// local. Never trust a client-provided 'shared' flag or follow redirects.
export function modelTarget({ baseUrl, shared }: Provider) {
  const target = shared ? new URL(baseUrl) : assertPublicUrl(baseUrl);
  if (
    (shared ? !["http:", "https:"].includes(target.protocol) : target.protocol !== "https:") ||
    target.username ||
    target.password ||
    target.search ||
    target.hash
  )
    throw Error("个人模型请使用不含凭据和参数的公网 HTTPS 地址");
  return target.href.replace(/\/+$/, "");
}
export async function modelFetch(
  provider: Provider,
  path: "models" | "chat/completions",
  init: {
    method?: "POST";
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
  },
) {
  const url = modelTarget(provider) + "/" + path;
  return fetch(url, {
    ...init,
    dispatcher: provider.shared ? configuredConnections : publicConnections,
    redirect: "error",
  });
}

// The test routes accept only client credentials. A failed probe cannot use
// the operator's key as a fallback.
export async function readProbe(request: Request) {
  const value = await request.json().catch(() => null);
  if (
    !value ||
    [value.apiKey, value.model, value.baseUrl].some((field) => typeof field !== "string")
  )
    return null;
  try {
    const credentials = checkCredentials(value);
    const provider = { baseUrl: credentials.baseUrl, shared: false };
    modelTarget(provider);
    return { ...credentials, provider };
  } catch {
    return null;
  }
}
