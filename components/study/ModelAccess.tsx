"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowUpRight, CircleCheck, KeyRound, LoaderCircle, PlugZap, Unplug } from "lucide-react";
import { loadConfig, PROVIDERS } from "@/lib/kb/llm";
import { checkCredentials } from "@/lib/kb/cloud-analysis";
import type { Credentials, ModelAccess } from "@/lib/kb/cloud-analysis";

type Availability = { relations: boolean; generate: boolean };

export function useStudyModel(active: boolean) {
  const [temporary, setTemporary] = useState<Credentials | null>(null);
  const [saved, setSaved] = useState<Credentials | null>(null);
  const [shared, setShared] = useState<Availability | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!active) return;
    function restore() {
      try {
        setSaved(checkCredentials(loadConfig()));
      } catch {
        setSaved(null);
      }
    }
    restore();
    window.addEventListener("storage", restore);
    window.addEventListener("focus", restore);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let current = true;
    setFailed(false);
    fetch("/api/health", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const cloud = (await r.json()).features.cloud;
        if (current)
          setShared({ relations: cloud.relations === true, generate: cloud.generate === true });
      })
      .catch(() => {
        if (current) {
          setShared(null);
          setFailed(true);
        }
      })
      .finally(() => clearTimeout(timer));
    return () => {
      current = false;
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("storage", restore);
      window.removeEventListener("focus", restore);
    };
  }, [active, retry]);
  const credentials = temporary ?? saved;
  const local: ModelAccess | null = credentials ? { credentials, name: credentials.model } : null;
  function accessFor(task: "relations" | "generate"): ModelAccess | null {
    return local ?? (shared?.[task] ? { name: "服务端共享模型" } : null);
  }
  return {
    accessFor,
    temporary,
    setTemporary,
    checking: !shared && !failed && !credentials,
    failed,
    retry: () => setRetry((n) => n + 1),
    shared,
    saved,
  };
}
export type StudyModel = ReturnType<typeof useStudyModel>;

export function ModelPanel({
  connection,
  done,
}: {
  connection: StudyModel;
  done: (msg: string) => void;
}) {
  const { temporary, setTemporary, saved, shared } = connection;
  const current = temporary ?? saved;
  const [provider, setProvider] = useState(PROVIDERS[0]);
  const [base, setBase] = useState(provider.baseUrl);
  const [model, setModel] = useState(provider.model);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
    },
    [],
  );
  const usingShared = shared?.generate || shared?.relations;
  function read() {
    try {
      return checkCredentials({ model, apiKey: key, baseUrl: base });
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }
  function apply(input: Credentials, msg: string) {
    setTemporary(input);
    done(msg);
  }
  async function test(e: FormEvent) {
    e.preventDefault();
    const input = read();
    if (!input || busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const response = await fetch("/api/llm/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      const info = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || info.ok !== true) {
        setError(
          info.status === 401 || info.status === 403
            ? "服务商没有接受这个 Key，请核对权限。"
            : info.code === "no_output"
              ? "服务已连接，但模型未返回完整正文。请检查模型或推理设置。"
              : info.status === 429
                ? "服务商额度不足或请求过于频繁。"
                : "未能连接，请核对服务地址、模型名和 Key。",
        );
        return;
      }
      apply(input, "模型连接成功，已在本页启用");
    } catch {
      setError("连接测试未完成，请检查网络或模型地址。");
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }
  return (
    <div className="lm-model">
      <div className="lm-model-current">
        {current || usingShared ? <CircleCheck size={18} /> : <PlugZap size={18} />}
        <div>
          <b>
            {temporary
              ? "本页临时模型"
              : saved
                ? "沿用经典工作台的模型"
                : usingShared
                  ? "可使用服务端共享模型"
                  : connection.checking
                    ? "正在检查服务端配置"
                    : connection.failed
                      ? "无法检查服务端配置"
                      : "尚未接入模型"}
          </b>
          {current ? (
            <p>
              {current.model} · {new URL(current.baseUrl).host}
            </p>
          ) : (
            <p>
              {usingShared
                ? "使用共享额度，也可以临时切换至自己的模型。"
                : "添加自己的模型后，可在研究台使用云端分析。"}
            </p>
          )}
        </div>
        {temporary && (
          <button
            className="lm-inline"
            onClick={() => {
              setTemporary(null);
              done("已移除临时模型");
            }}
          >
            <Unplug size={15} />
            移除
          </button>
        )}
        {!current && connection.failed && (
          <button className="lm-inline" onClick={connection.retry}>
            重试
          </button>
        )}
      </div>
      <form onSubmit={test}>
        <fieldset disabled={busy} onChange={() => setError("")}>
          <label>
            模型服务
            <select
              value={provider.key}
              onChange={(e) => {
                const chosen = PROVIDERS.find((p) => p.key === e.target.value)!;
                setProvider(chosen);
                setModel(chosen.model);
                setBase(chosen.baseUrl);
                setKey("");
              }}
            >
              {PROVIDERS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {provider.key === "custom" ? (
            <label>
              服务地址
              <input
                required
                type="url"
                autoComplete="off"
                value={base}
                onChange={(e) => {
                  setBase(e.target.value);
                  setKey("");
                }}
                placeholder="https://example.com/v1"
              />
            </label>
          ) : (
            <small>{base}</small>
          )}
          <label>
            模型名
            <input
              required
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="服务商提供的模型标识"
              autoComplete="off"
            />
          </label>
          <label>
            API Key
            <input
              required
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="仅在本页临时使用"
              autoComplete="new-password"
              spellCheck={false}
            />
          </label>
        </fieldset>
        <p>
          临时 Key
          只保留在当前页面内存中，刷新后清除。连接测试会通过织识服务器向所选服务发送测试请求，不发送研究材料，可能消耗少量额度。
        </p>
        {base.trim().startsWith("http:") && (
          <p className="lm-cloud-error">
            个人接入请使用公网 HTTPS 地址。自建内网模型请在服务器上配置。
          </p>
        )}
        {error && (
          <p role="alert" className="lm-cloud-error">
            {error}
          </p>
        )}
        <div className="lm-actions">
          <button
            type="button"
            disabled={busy}
            className="lm-inline"
            onClick={() => {
              const v = read();
              if (v) apply(v, "已在本页启用，尚未测试连接");
            }}
          >
            直接使用
          </button>
          <button disabled={busy} className="lm-primary">
            {busy ? <LoaderCircle className="lm-spin" size={16} /> : <KeyRound size={16} />}
            {busy ? "正在测试" : "测试并使用"}
          </button>
        </div>
      </form>
      <a href="/kb/settings" target="_blank" rel="noopener noreferrer">
        管理浏览器中保存的模型设置 <ArrowUpRight size={14} />
      </a>
    </div>
  );
}
