import { checkCredentials } from "../kb/model-config.ts";
import { Agent, EnvHttpProxyAgent, fetch } from "undici";
import { assertPublicUrl, publicConnections, publicLookup } from "./ssrf.ts";
import type { ResolvedModel } from "./model.ts";

type Provider = Pick<ResolvedModel, "baseUrl" | "shared">;
const configuredConnections = new Agent({ connections: 8, maxResponseSize: 8 * 1024 * 1024 });
let deepSeekConnections: EnvHttpProxyAgent | undefined;

// A CONNECT proxy resolves the remote host itself. Never let a caller choose
// that host, port or path. Custom providers keep the existing socket checks.
export function officialDeepSeek(base: string) {
  return base === "https://api.deepseek.com" || base === "https://api.deepseek.com/v1";
}

// DeepSeek's structured answers and the provider probe must reserve their
// output window for the final response. Never send this proprietary field
// to a generic OpenAI-compatible server or infer support from a model prefix.
export function completionSettings(base: string, model: string) {
  return officialDeepSeek(base) && model === "deepseek-flash"
    ? { thinking: { type: "disabled" as const } }
    : {};
}

function connectionsFor(base: string, shared: boolean) {
  const httpsProxy = (process.env.https_proxy ?? process.env.HTTPS_PROXY)?.trim();
  if (httpsProxy && officialDeepSeek(base)) {
    if (!/^https?:\/\//i.test(httpsProxy)) throw Error("请检查服务器的 HTTPS 代理配置");
    // Environment is read at service start. Undici also honours NO_PROXY.
    // On that direct path the socket must still resolve to public addresses.
    return (deepSeekConnections ??= new EnvHttpProxyAgent({
      httpProxy: "",
      httpsProxy,
      connect: { lookup: publicLookup, timeout: 10000 },
      connections: 4,
      maxResponseSize: 8 * 1024 * 1024,
    }));
  }
  return shared ? configuredConnections : publicConnections;
}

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
  const base = modelTarget(provider);
  return fetch(base + "/" + path, {
    ...init,
    dispatcher: connectionsFor(base, provider.shared),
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
