import { useLocalFile } from "../runtime";
import { useEffect, useRef, useState } from "react";
import type { Source, SourceKind } from "@/lib/kb/types";
import type { Credentials } from "@/lib/kb/cloud-analysis";
import { loadConfig, needsVisionKey, resolveVision } from "@/lib/kb/llm";
import { toDataUrls, recognizeImage } from "@/lib/kb/vision";
import { prepareFiles, type Entry } from "@/lib/kb/importing/batch";
import { material, type AddItems } from "@/lib/kb/importing/plan";
import { readDocument } from "@/lib/kb/importing/documents";
import { readWebpage } from "@/lib/kb/importing/webpage";
import { sourceAddress } from "@/lib/kb/source-url";

export interface IntakeOptions {
  add: AddItems;
  existing: Source[];
  attachDefault: boolean;
  temporary: Credentials | null;
}

export function useSourceIntake({ add, existing, attachDefault, temporary }: IntakeOptions) {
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
      if (!controller.signal.aborted)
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
  // No model settings are needed to paste, read or store a document.
  const savedVision = image && !localFile && !temporary ? loadConfig() : null;
  const missingVisionKey = !!savedVision && needsVisionKey(savedVision);
  const vision = savedVision ? resolveVision(savedVision) : temporary;
  const visionName = vision?.apiKey.trim() ? " " + vision.model + " " : "已配置的服务端视觉模型";
  function fetchUrl() {
    if (localFile || kind !== "url") return;
    if (body && !window.confirm("重新提取网页会替换已填写的内容，继续吗？")) return;
    void read("正在提取…", async (signal) => {
      const data = await readWebpage(url, signal);
      if (signal.aborted) return;
      setTitle((data.title || data.url).slice(0, 180));
      setBody(data.text);
      setHint(
        data.truncated
          ? "网页很长，仅读取了前 2 万字。请确认或粘贴完整内容。"
          : "网页正文已提取，请核对后保存。",
      );
    });
  }
  function transcribe() {
    if (!image || !vision || localFile || missingVisionKey) return;
    if (body && !window.confirm("识别结果将替换下方正文，继续吗？")) return;
    void read("正在识别图片…", async (signal) => {
      try {
        const result = await recognizeImage(image, vision, signal);
        if (signal.aborted) return;
        setBody(result.text);
        setHint("请核对识别结果。保存后仅保留缩略图与正文。");
      } catch {
        throw new Error("无法识别。请在模型接入中配置可读图的模型，或手动填写正文。");
      }
    });
  }
  function editBody(value: string) {
    setBody(value);
    if (format === "pdf") setFormat(undefined);
    if (pages) {
      setPages(undefined);
      setHint("正文已编辑，保存后按段定位。重新导入原文件可保留 PDF 页码。");
    }
  }
  function save() {
    if (busy) return;
    const text = body.trim(),
      name = title.trim();
    try {
      if (!name || !text) throw new Error("请填写标题和素材正文。");
      if (kind === "image" && !image) throw new Error("请先选择图片。");
      if (kind === "url" && !url.trim()) throw new Error("请填写来源网址。");
      const link = url.trim() ? sourceAddress(url.trim()) : undefined;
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
  }
  return {
    localFile,
    kind,
    title,
    setTitle,
    url,
    setUrl,
    body,
    editBody,
    intent,
    setIntent,
    batch,
    error,
    busy,
    hint,
    setHint,
    attach,
    setAttach,
    image,
    visionName,
    missingVisionKey,
    reset,
    files,
    fetchUrl,
    transcribe,
    save,
  };
}
