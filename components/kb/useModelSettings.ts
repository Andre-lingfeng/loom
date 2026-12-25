import { checkCredentials, type Credentials } from "@/lib/kb/model-config";
import { useEffect, useState, useRef } from "react";
import {
  EMPTY_CONFIG,
  PROVIDERS,
  changeConfig,
  resolveVision,
  clearConfig,
  isConfigured,
  loadConfig,
  saveConfig,
  type LlmConfig,
} from "@/lib/kb/llm";
type TestResult =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "ok"; latencyMs: number; model: string }
  | {
      kind: "fail";
      error: string;
      latencyMs?: number;
      reason?: string;
      detail?: string;
      keyHint?: string;
    };

export function useModelSettings() {
  const [config, setConfig] = useState<LlmConfig>(EMPTY_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState("");
  const revision = useRef(0);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [renamedFrom, setRenamedFrom] = useState<string | null>(null);
  const [visionTest, setVisionTest] = useState<
    | { kind: "idle" }
    | { kind: "running" }
    | { kind: "ok"; latencyMs: number; model: string; answer: string }
    | { kind: "fail"; error: string; endpoint?: string; suggestions?: string[] }
  >({ kind: "idle" });

  const [result, setResult] = useState<TestResult>({ kind: "idle" });
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    setConfig(loadConfig());
    setLoaded(true);
  }, []);

  const patch = (next: Partial<LlmConfig>) => {
    revision.current++;
    setStorageError("");
    setConfig((current) => changeConfig(current, next));
    setVisionTest({ kind: "idle" });
    setSuggestions([]);
    setSaved(false);
    setDirty(true);
    setResult({ kind: "idle" });
  };

  const pickProvider = (key: string) => {
    const provider = PROVIDERS.find((item) => item.key === key);
    if (!provider) return;
    patch({
      provider: key,
      baseUrl: key === "custom" ? config.baseUrl : provider.baseUrl,
      model: key === "custom" ? config.model : provider.model,
    });
  };

  function validConnection(data: Credentials) {
    try {
      checkCredentials(data);
      setStorageError("");
      return true;
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : "请检查模型设置。");
      return false;
    }
  }
  const test = async () => {
    if (!validConnection(config)) return;
    const version = revision.current;
    setResult({ kind: "running" });
    setSuggestions([]);
    try {
      const res = await fetch("/api/llm/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          model: config.model,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        latencyMs?: number;
        model?: string;
        error?: string;
        reason?: string;
        detail?: string;
        keyHint?: string;
        suggestions?: string[];
      };
      if (version !== revision.current) return;
      if (data.ok) {
        // A successful probe neither changes the configured alias nor persists a key.
        const actual = typeof data.model === "string" ? data.model.trim() : "";
        setRenamedFrom(actual && actual !== config.model ? config.model : null);
        setResult({
          kind: "ok",
          latencyMs: data.latencyMs ?? 0,
          model: data.model ?? config.model,
        });
      } else {
        setSuggestions(data.suggestions ?? []);
        setResult({
          kind: "fail",
          error: data.error ?? "连接失败",
          latencyMs: data.latencyMs,
          reason: data.reason,
          detail: data.detail,
          keyHint: data.keyHint,
        });
      }
    } catch {
      if (version !== revision.current) return;
      setResult({ kind: "fail", error: "请求失败，检查网络后重试" });
    }
  };

  const vision = resolveVision(config);
  const visionReady = Boolean(vision.baseUrl && vision.apiKey && vision.model);

  const testVision = async () => {
    if (!validConnection(vision)) return;
    const version = revision.current;
    setVisionTest({ kind: "running" });

    try {
      const res = await fetch("/api/vision/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          baseUrl: vision.baseUrl,
          apiKey: vision.apiKey,
          model: vision.model,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        latencyMs?: number;
        model?: string;
        answer?: string;
        error?: string;
        endpoint?: string;
        suggestions?: string[];
      };

      if (version !== revision.current) return;
      if (data.ok) {
        setVisionTest({
          kind: "ok",
          latencyMs: data.latencyMs ?? 0,
          model: data.model ?? vision.model,
          answer: data.answer ?? "",
        });
      } else {
        setVisionTest({
          kind: "fail",
          error: data.error ?? "视觉测试失败",
          endpoint: data.endpoint,
          suggestions: data.suggestions ?? [],
        });
      }
    } catch {
      if (version !== revision.current) return;
      setVisionTest({ kind: "fail", error: "网络异常，无法请求测试接口" });
    }
  };

  const save = () => {
    if (!validConnection(config) || (visionReady && !validConnection(vision))) return;
    if (!saveConfig(config)) {
      setDirty(true);
      setSaved(false);
      setStorageError("配置未保存。请检查浏览器存储权限和剩余空间。");
      return;
    }
    setSaved(true);
    setDirty(false);
  };

  const reset = () => {
    if (!clearConfig()) {
      setStorageError("未能清除本机配置，请检查浏览器的网站存储权限。");
      return;
    }
    revision.current++;
    setStorageError("");
    setVisionTest({ kind: "idle" });
    setSuggestions([]);
    setConfig(EMPTY_CONFIG);
    setResult({ kind: "idle" });
    setSaved(false);
    setDirty(false);
  };

  const active = PROVIDERS.find((item) => item.key === config.provider);
  const ready = isConfigured(config);

  return {
    loaded,
    config,
    patch,
    pickProvider,
    active,
    saved,
    dirty,
    result,
    ready,
    suggestions,
    renamedFrom,
    visionTest,
    visionReady,
    save,
    reset,
    test,
    testVision,
    storageError,
  };
}
