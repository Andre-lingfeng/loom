// The classic workspace saves configuration only on explicit user action.
// Requests using these credentials pass through the app server to that provider.
import type { LlmConfig } from "./model-config.ts";
export {
  changeConfig,
  resolveVision,
  needsVisionKey,
  isConfigured,
  isVisionConfigured,
  hasDedicatedVision,
  maskKey,
  type LlmConfig,
} from "./model-config.ts";

export const PROVIDERS: {
  key: string;
  label: string;
  baseUrl: string;
  model: string;
  note: string;
}[] = [
  {
    key: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-flash",
    note: "请以服务商控制台中的可用模型名为准",
  },
  {
    key: "zhipu",
    label: "智谱",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
    note: "如需视觉功能，可在下方单独选择视觉模型",
  },
  {
    key: "dashscope",
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    note: "如需视觉功能，请核对所选模型是否支持图片",
  },
  {
    key: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    note: "当前环境需能访问服务商接口",
  },
  {
    key: "custom",
    label: "自定义",
    baseUrl: "",
    model: "",
    note: "任何 OpenAI 兼容端点",
  },
];

/** 视觉模型预设。不同地址需要单独配置密钥。 */
export const VISION_PRESETS: {
  key: string;
  label: string;
  baseUrl: string;
  model: string;
  note: string;
}[] = [
  {
    key: "glm-4v-flash",
    label: "智谱 GLM-4V-Flash",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4v-flash",
    note: "免费，够做文字识别与图表描述",
  },
  {
    key: "qwen-vl-plus",
    label: "通义 qwen-vl-plus",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-vl-plus",
    note: "识别质量更稳，按量计费",
  },
  {
    key: "siliconflow-vl",
    label: "硅基流动 Qwen-VL",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-VL-72B-Instruct",
    note: "一个 Key 用多家模型；模型名以控制台为准",
  },
  {
    key: "moonshot-vl",
    label: "月之暗面 Kimi",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "kimi-latest",
    note: "kimi-latest 支持图片输入，按量计费",
  },
  {
    key: "gpt-4o-mini",
    label: "OpenAI gpt-4o-mini",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    note: "需自备网络环境",
  },
];

const KEY = "loom.llm.v1";

export const EMPTY_CONFIG: LlmConfig = {
  provider: "deepseek",
  baseUrl: PROVIDERS[0].baseUrl,
  model: PROVIDERS[0].model,
  apiKey: "",
  visionBaseUrl: "",
  visionModel: "",
  visionApiKey: "",
};

export function loadConfig(): LlmConfig {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY_CONFIG;

    const parsed = JSON.parse(raw) as Partial<Record<keyof LlmConfig, unknown>>;
    // 只接受字符串：旧版本残留的 null / 数字 / 对象会让后续 .trim() 直接抛错
    const str = (value: unknown, fallback: string) =>
      typeof value === "string" ? value : fallback;

    return {
      provider: str(parsed.provider, EMPTY_CONFIG.provider),
      baseUrl: str(parsed.baseUrl, EMPTY_CONFIG.baseUrl),
      model: str(parsed.model, EMPTY_CONFIG.model),
      apiKey: str(parsed.apiKey, EMPTY_CONFIG.apiKey),
      visionBaseUrl: str(parsed.visionBaseUrl, ""),
      visionModel: str(parsed.visionModel, ""),
      visionApiKey: str(parsed.visionApiKey, ""),
    };
  } catch {
    return EMPTY_CONFIG;
  }
}

export function saveConfig(config: LlmConfig): boolean {
  try {
    const value = JSON.stringify(config);
    localStorage.setItem(KEY, value);
    return localStorage.getItem(KEY) === value;
  } catch {
    return false;
  }
}

export function clearConfig(): boolean {
  try {
    localStorage.removeItem(KEY);
    return localStorage.getItem(KEY) === null;
  } catch {
    return false;
  }
}
