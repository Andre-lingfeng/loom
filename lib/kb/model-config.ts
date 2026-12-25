export type Credentials = { model: string; baseUrl: string; apiKey: string };

export interface LlmConfig {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;

  /** 独立视觉服务需使用自己的密钥。 */
  visionBaseUrl: string;
  visionModel: string;
  visionApiKey: string;
}

export function normalizedEndpoint(value: string) {
  return value
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/i, "");
}

export function needsVisionKey(config: LlmConfig) {
  return (
    !!config.visionBaseUrl.trim() &&
    normalizedEndpoint(config.baseUrl) !== normalizedEndpoint(config.visionBaseUrl) &&
    !config.visionApiKey.trim()
  );
}

// Reset tokens attached to a previous endpoint, even for custom servers on the
// same host. A provider switch must not silently reuse another provider's key.
export function changeConfig(current: LlmConfig, patch: Partial<LlmConfig>): LlmConfig {
  const next = { ...current, ...patch };
  if (normalizedEndpoint(next.baseUrl) !== normalizedEndpoint(current.baseUrl)) next.apiKey = "";
  if (
    normalizedEndpoint(next.visionBaseUrl || next.baseUrl) !==
    normalizedEndpoint(current.visionBaseUrl || current.baseUrl)
  )
    next.visionApiKey = "";
  return next;
}

export function checkCredentials(value: Credentials): Credentials {
  const apiKey = value.apiKey.trim(),
    model = value.model.trim();
  const baseUrl = normalizedEndpoint(value.baseUrl);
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

export function isConfigured(config: LlmConfig | null): boolean {
  return Boolean(config?.apiKey.trim() && config.baseUrl.trim() && config.model.trim());
}

/** 只有同一服务地址可以复用主密钥。 */
export function resolveVision(config: LlmConfig): {
  baseUrl: string;
  model: string;
  apiKey: string;
} {
  return {
    baseUrl: normalizedEndpoint(config.visionBaseUrl || config.baseUrl),
    // 主模型本身支持图片时，不必重复配置视觉模型
    model: config.visionModel.trim() || config.model.trim(),
    apiKey: config.visionApiKey.trim() || (needsVisionKey(config) ? "" : config.apiKey.trim()),
  };
}

export function isVisionConfigured(config: LlmConfig | null): boolean {
  if (!config) return false;
  const vision = resolveVision(config);
  return Boolean(vision.model && vision.baseUrl && vision.apiKey);
}

/** 是否显式配置了独立的视觉模型（用于界面文案） */
export function hasDedicatedVision(config: LlmConfig | null): boolean {
  return Boolean(config?.visionModel);
}

export function maskKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "•".repeat(key.length);
  return `${key.slice(0, 3)}${"•".repeat(Math.min(18, key.length - 6))}${key.slice(-3)}`;
}
