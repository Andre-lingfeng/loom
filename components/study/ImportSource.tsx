"use client";
import { useEffect, useRef, useState } from "react";
import { Check, FileUp, ImageIcon, Link2, LoaderCircle, Type, ScanText } from "lucide-react";
import type { Source, SourceKind } from "@/lib/kb/types";
import type { Credentials } from "@/lib/kb/study-cloud";
import { loadConfig, resolveVision } from "@/lib/kb/llm";
import { toDataUrls, recognizeImage } from "@/lib/kb/vision";
import { estimateTags, summarize } from "@/lib/kb/text";

const options = [
  { id: "text", name: "粘贴", icon: Type },
  { id: "file", name: "文件", icon: FileUp },
  { id: "url", name: "网页", icon: Link2 },
  { id: "image", name: "图片", icon: ImageIcon },
] as const;
export type NewItem = Omit<Source, "id" | "createdAt" | "openedAt">;

function address(value: string) {
  try {
    const u = new URL(value);
    if (["http:", "https:"].includes(u.protocol) && !u.username && !u.password) return u.href;
  } catch {}
  throw new Error("请填写有效的 http 或 https 网址。");
}
export function ImportSource({
  add,
  attachDefault,
  temporary,
}: {
  add: (source: NewItem, attach: boolean) => void;
  attachDefault: boolean;
  temporary: Credentials | null;
}) {
  const [kind, setKind] = useState<SourceKind>("text");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [body, setBody] = useState("");
  const [pages, setPages] = useState<Source["pageStarts"]>();
  const [intent, setIntent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [hint, setHint] = useState("");
  const [attach, setAttach] = useState(attachDefault);
  const [image, setImage] = useState<{ image: string; thumb: string } | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function reset(tab: SourceKind) {
    setKind(tab);
    setHint("");
    setError("");
    setBody("");
    setPages(undefined);
    setTitle("");
    setImage(null);
    setUrl("");
  }
  async function read(label: string, task: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setBusy(label);
    try {
      await task(controller.signal);
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取失败，请换用粘贴正文。");
    } finally {
      setBusy("");
      request.current = null;
    }
  }
  function file(input: File) {
    if (input.size === 0) {
      setError("文件为空，无法导入。");
      return;
    }
    const isImage =
      /^image\/(jpeg|webp|png)$/i.test(input.type) || /\.(jpe?g|webp|png)$/i.test(input.name);
    const pdf = /\.pdf$/i.test(input.name) || input.type === "application/pdf";
    if (!isImage && !pdf && !/\.(txt|md|markdown)$/i.test(input.name)) {
      setError("支持 PDF、TXT、Markdown、JPG、PNG 和 WebP 文件。");
      return;
    }
    if ((body || image) && !window.confirm("选择新文件会替换现有内容，继续吗？")) return;
    reset(isImage ? "image" : "file");
    setTitle(input.name.replace(/\.[^.]+$/, "").slice(0, 180));
    void read("正在本机读取…", async () => {
      if (isImage) {
        const prepared = await toDataUrls(input);
        setImage(prepared);
        return;
      }
      if (pdf) {
        try {
          const { extractPdfText } = await import("@/lib/kb/pdf");
          const result = await extractPdfText(input, (page, total) =>
            setBusy("正在读取第 " + page + " / " + total + " 页"),
          );
          if (!result.text.trim()) {
            setError("没有可复制的文字层。扫描件可用「图片」导入页面截图。");
            return;
          }
          setBody(result.text);
          setPages(result.pageStarts);
          setHint("PDF · " + result.pages + " 页 · 本机解析完成");
          return;
        } catch {
          throw new Error("无法在本机读取 PDF，请检查文件是否加密或损坏。");
        }
      }
      const data = await input.arrayBuffer();
      let text = "";
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(data);
      } catch {
        try {
          text = new TextDecoder("gb18030", { fatal: true }).decode(data);
        } catch {
          throw new Error("无法读取文字，请另存为 UTF-8 文本。");
        }
      }
      if (!text.trim() || text.includes("\0")) throw new Error("没有可用文本，请检查文件编码。");
      setBody(text);
      setHint("已在本机读取全文");
    });
  }
  async function fetchUrl(signal: AbortSignal) {
    const endpoint = address(url);
    if (body && !window.confirm("重新提取网页会替换已填写的内容，继续吗？")) return;
    const res = await fetch("/api/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: endpoint }),
      signal,
    });
    const data = await res.json();
    if (!res.ok || !data.text) throw new Error(data.error || "无法获取网页，请手动粘贴。");
    setTitle((data.title || endpoint).slice(0, 180));
    setBody(data.text);
    setHint(
      data.truncated
        ? "网页很长，仅读取了前 2 万字。请确认或粘贴完整内容。"
        : "网页正文已提取，请核对后保存。",
    );
  }
  const vision = temporary ?? resolveVision(loadConfig());
  const hasKey = !!vision.apiKey.trim();
  return (
    <form
      className="lm-import"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        const text = body.trim(),
          name = title.trim();
        try {
          if (!name || !text) throw new Error("请填写标题和素材正文。");
          if (kind === "image" && !image) throw new Error("请先选择图片。");
          if (kind === "url" && !url.trim()) throw new Error("请填写来源网址。");
          const link = url.trim() ? address(url.trim()) : undefined;
          setError("");
          add(
            {
              title: name,
              text,
              ...(pages ? { pageStarts: pages } : {}),
              kind: kind === "text" && link ? "url" : kind,
              url: link,
              intent: intent.trim() || undefined,
              thumbnail: image?.thumb,
              tags: estimateTags(name, text),
              summary: summarize(text).slice(0, 230) || text.slice(0, 145),
            },
            attach,
          );
        } catch (e) {
          setError((e as Error).message);
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!busy && e.dataTransfer.files.length === 1) file(e.dataTransfer.files[0]);
        else setError("请每次选择一个文件。");
      }}
    >
      <div className="lm-switch lm-file-tabs" role="group" aria-label="导入方式">
        {options.map((tab) => (
          <button
            type="button"
            key={tab.id}
            disabled={!!busy}
            aria-pressed={kind === tab.id}
            onClick={() => {
              if (
                tab.id !== kind &&
                (!(body || image || title || url) ||
                  window.confirm("切换方式会清空当前素材内容，继续吗？"))
              )
                reset(tab.id);
            }}
          >
            <tab.icon size={15} />
            {tab.name}
          </button>
        ))}
      </div>
      {(kind === "file" || kind === "image") && (
        <label className="lm-drop">
          {image ? <img src={image.thumb} alt="待导入的图片" /> : <FileUp size={22} />}
          <b>{kind === "image" ? "选择图片或拖到这里" : "选择文件或拖到这里"}</b>
          <span>
            {kind === "image"
              ? "JPG、PNG 或 WebP · 仅在本机生成缩略图"
              : "PDF、TXT 或 Markdown · 文件在本机读取"}
          </span>
          <input
            type="file"
            disabled={!!busy}
            accept={
              kind === "image" ? "image/jpeg,image/png,image/webp" : ".pdf,.txt,.md,.markdown"
            }
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) file(f);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {kind === "url" && (
        <>
          <label>
            网页地址
            <input
              type="url"
              required
              value={url}
              disabled={!!busy}
              placeholder="https://"
              onChange={(e) => {
                setUrl(e.target.value);
                if (hint) setHint("来源地址已修改，正文保持原样。请核对或重新提取。");
              }}
            />
          </label>
          <div className="lm-fetch">
            <p>点击后由织识服务器读取该网址。也可以直接填写下方正文。</p>
            <button
              type="button"
              className="lm-outline"
              disabled={!!busy || !url.trim()}
              onClick={() => void read("正在提取…", fetchUrl)}
            >
              提取网页正文
            </button>
          </div>
        </>
      )}
      {image && (
        <div className="lm-fetch">
          <p>
            可手动填写正文。点击识别后会将压缩图片发送给
            {hasKey ? " " + vision.model + " " : "已配置的服务端视觉模型"}，可能计费。
          </p>
          <button
            type="button"
            className="lm-outline"
            disabled={!!busy}
            onClick={() =>
              void read("正在识别图片…", async (signal) => {
                if (body && !window.confirm("识别结果将替换下方正文，继续吗？")) return;
                try {
                  const result = await recognizeImage(image, vision, signal);
                  setBody(result.text);
                  setHint("请核对识别结果。保存后仅保留缩略图与正文。");
                } catch {
                  throw new Error("无法识别。请在模型接入中配置可读图的模型，或手动填写正文。");
                }
              })
            }
          >
            <ScanText size={15} />
            识别文字
          </button>
        </div>
      )}
      {busy && (
        <p role="status" className="lm-fetch">
          <LoaderCircle size={15} className="lm-spin" />
          {busy}
        </p>
      )}
      {hint && <p className="lm-ingest-note">{hint}</p>}
      <label>
        标题
        <input
          required
          disabled={!!busy}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          data-focus
          maxLength={180}
          placeholder="给素材起个名字"
        />
      </label>
      <label>
        素材正文
        <textarea
          required
          disabled={!!busy}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            if (pages) {
              setPages(undefined);
              setHint("正文已编辑，保存后按段定位。重新导入原文件可保留 PDF 页码。");
            }
          }}
          rows={5}
          placeholder="粘贴原文、读书笔记或访谈摘录…"
        />
      </label>
      {body && <small>{body.length.toLocaleString("zh-CN")} 字 · 可在保存前编辑</small>}
      {kind !== "url" && (
        <label>
          来源链接（选填）
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
          />
        </label>
      )}
      <label>
        收藏理由（选填）
        <input
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          placeholder="准备在哪个问题上用到它？"
        />
      </label>
      <label className="lm-tick">
        <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
        加入当前研究
      </label>
      {error && (
        <p role="alert" className="lm-cloud-error">
          {error}
        </p>
      )}
      <div className="lm-actions">
        <span>保存至共享素材库</span>
        <button className="lm-primary" disabled={!!busy}>
          <Check size={16} />
          保存素材
        </button>
      </div>
    </form>
  );
}
