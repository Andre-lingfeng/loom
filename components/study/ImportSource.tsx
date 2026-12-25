"use client";
import { useLocalFile } from "./runtime";
import { useEffect, useRef, useState } from "react";
import { Check, FileUp, ImageIcon, Link2, LoaderCircle, Type, ScanText } from "lucide-react";
import type { Source, SourceKind } from "@/lib/kb/types";
import type { Credentials } from "@/lib/kb/cloud-analysis";
import { loadConfig, resolveVision } from "@/lib/kb/llm";
import { toDataUrls, recognizeImage } from "@/lib/kb/vision";
import { prepareFiles, type Entry } from "@/lib/kb/importing/batch";
import { material, type AddItems } from "@/lib/kb/importing/plan";
import { documentAccept, readDocument } from "@/lib/kb/importing/documents";
import { FileBatch } from "./intake/FileBatch";

const options = [
  { id: "text", name: "粘贴", icon: Type },
  { id: "file", name: "文件", icon: FileUp },
  { id: "url", name: "网页", icon: Link2 },
  { id: "image", name: "图片", icon: ImageIcon },
] as const;

function address(value: string) {
  try {
    const u = new URL(value);
    if (["http:", "https:"].includes(u.protocol) && !u.username && !u.password) return u.href;
  } catch {}
  throw new Error("请填写有效的 http 或 https 网址。");
}
export function ImportSource({
  add,
  existing,
  attachDefault,
  temporary,
}: {
  add: AddItems;
  existing: Source[];
  attachDefault: boolean;
  temporary: Credentials | null;
}) {
  const localFile = useLocalFile();
  const [kind, setKind] = useState<SourceKind>("text");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [body, setBody] = useState("");
  const [batch, setBatch] = useState<Entry[]>();
  const [format, setFormat] = useState<Source["format"]>();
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
    setFormat(undefined);
    setBatch(undefined);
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
  function files(list: File[]) {
    if (busy || !list.length) return;
    const input = list[0];
    const isImage =
      /^image\/(jpeg|webp|png)$/i.test(input.type) || /\.(jpe?g|webp|png)$/i.test(input.name);
    if (isImage && list.length === 1 && localFile) {
      setError("离线文件版支持文档和文字。图片识别请使用完整版。");
      return;
    }
    if ((body || image || title || url) && !window.confirm("选择新文件会替换现有内容，继续吗？"))
      return;
    if (list.length > 1) {
      reset("file");
      void read("正在本机读取…", async (signal) => {
        const entries = await prepareFiles(list, existing, signal, setBusy);
        if (!signal.aborted) setBatch(entries);
      });
      return;
    }
    reset(isImage ? "image" : "file");
    void read("正在本机读取…", async (signal) => {
      if (!input.size) throw Error("文件为空，无法导入。");
      if (isImage) {
        setTitle(input.name.replace(/\.[^.]+$/, "").slice(0, 180));
        setImage(await toDataUrls(input));
        return;
      }
      const doc = await readDocument(input, setBusy);
      if (signal.aborted) return;
      setTitle(doc.title);
      setBody(doc.text);
      setHint(doc.hint);
      setPages(doc.pageStarts);
      setFormat(doc.format);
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
  if (batch) return <FileBatch entries={batch} add={add} reset={() => reset("file")} />;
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
            [
              material({
                ...(format ? { format } : {}),
                title: name,
                text,
                ...(pages ? { pageStarts: pages } : {}),
                kind: kind === "text" && link ? "url" : kind,
                url: link,
                intent: intent.trim() || undefined,
                thumbnail: image?.thumb,
              }),
            ],
            { kind: attach ? "attach" : "library" },
          );
        } catch (e) {
          setError((e as Error).message);
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        files(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="lm-switch lm-file-tabs" role="group" aria-label="导入方式">
        {options
          .filter((tab) => !localFile || tab.id === "file" || tab.id === "text")
          .map((tab) => (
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
              : "Word (.docx)、PDF、TXT、Markdown · 可多选，仅本机读取"}
          </span>
          <input
            type="file"
            disabled={!!busy}
            multiple={kind === "file"}
            accept={kind === "image" ? "image/jpeg,image/png,image/webp" : documentAccept}
            onChange={(e) => {
              files(Array.from(e.target.files ?? []));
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
            if (format === "pdf") setFormat(undefined);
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
        <span>保存至本机素材库</span>
        <button className="lm-primary" disabled={!!busy}>
          <Check size={16} />
          保存素材
        </button>
      </div>
    </form>
  );
}
