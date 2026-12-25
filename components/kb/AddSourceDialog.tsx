"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, ImageIcon, Link2, Loader2, Type, X } from "lucide-react";

import { isVisionConfigured, loadConfig, resolveVision } from "@/lib/kb/llm";
import { useKb } from "@/lib/kb/store";
import { extractImageText } from "@/lib/kb/vision";
import { readDocument, documentAccept, type LocalDocument } from "@/lib/kb/importing/documents";
import { readWebpage } from "@/lib/kb/importing/webpage";
import { cn } from "@/lib/utils";

import { ErrorNote } from "./ErrorNote";
import { input, primary } from "./theme";

type Tab = "text" | "file" | "image" | "url";

const TABS: { key: Tab; label: string; icon: typeof Type }[] = [
  { key: "text", label: "粘贴", icon: Type },
  { key: "file", label: "文件", icon: FileText },
  { key: "image", label: "图片", icon: ImageIcon },
  { key: "url", label: "链接", icon: Link2 },
];

export function AddSourceDialog({ onClose }: { onClose: () => void }) {
  const add = useKb((s) => s.addSource);
  const addSource = (input: Parameters<typeof add>[0]) => {
    if (!add(input)) {
      setError(useKb.getState().storageError ?? "未保存，请重试");
      return;
    }
    setView("graph");
    onClose();
  };
  const setView = useKb((s) => s.setView);

  const [tab, setTab] = useState<Tab>("text");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [intent, setIntent] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [visionModel, setVisionModel] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("");
  const [progress, setProgress] = useState("");
  const [loaded, setLoaded] = useState<LocalDocument>();
  const autoRecompute = useKb((s) => s.autoRecompute);

  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const config = loadConfig();
    setVisionModel(isVisionConfigured(config) ? resolveVision(config).model : "");
  }, []);

  useEffect(
    () => () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    },
    [imagePreview],
  );
  async function loadDocument(file: File) {
    if (loading) return;
    setError("");
    setLoading(true);
    setLoaded(undefined);
    setProgress("在本机读取文件…");
    try {
      const doc = await readDocument(file, setProgress);
      setLoaded(doc);
      setTitle(doc.title);
    } catch (e) {
      setError(e instanceof Error ? e.message : "未能读取文档，请换用纯文本。");
    } finally {
      setProgress("");
      setLoading(false);
    }
  }

  const canSubmit =
    !loading &&
    (tab === "url"
      ? url.trim().length > 8
      : tab === "image"
        ? Boolean(imageFile)
        : tab === "file"
          ? !!loaded
          : body.trim().length > 0);

  /** 只要一行、且是 http(s) 链接，就当作链接处理 */
  const looksLikeUrl = (value: string) => {
    const text = value.trim();
    return /^https?:\/\/\S+$/i.test(text) && !/\s/.test(text);
  };

  /** 抓取网页正文并入库；链接页签与粘贴页签共用 */
  const ingestUrl = async (target: string) => {
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const data = await readWebpage(target, controller.signal);
      if (controller.signal.aborted) return;
      if (
        data.truncated &&
        !window.confirm(
          "网页较长，只取到了前 2 万字。继续保存这部分内容吗？取消后可改用粘贴导入全文。",
        )
      )
        return;
      addSource({
        kind: "url",
        title: data.title || target,
        text: data.text.trim(),
        url: data.url,
        intent,
      });
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "网络异常，请改用粘贴");
    } finally {
      request.current = null;
      setLoading(false);
    }
  };

  const submit = async () => {
    setError("");

    if (tab === "url") {
      await ingestUrl(url.trim());
    } else if (tab === "text" && looksLikeUrl(body)) {
      // 直接粘网址进「粘贴」框：自动按链接抓取，而不是把网址当正文存下
      await ingestUrl(body.trim());
    } else if (tab === "image") {
      if (!imageFile) return;
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      try {
        const result = await extractImageText(imageFile, controller.signal);
        if (controller.signal.aborted) return;
        addSource({
          kind: "image",
          title: title.trim() || imageFile.name.replace(/\.[^.]+$/, ""),
          text: result.text,
          thumbnail: result.thumb,
          intent,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "图片识别失败");
        return;
      } finally {
        request.current = null;
        setLoading(false);
      }
    } else if (tab === "file") {
      if (!loaded) return;
      addSource({
        kind: "file",
        title: title.trim() || loaded.title,
        text: loaded.text.trim(),
        format: loaded.format,
        pageStarts: loaded.pageStarts,
        intent,
      });
    } else {
      addSource({
        kind: "text",
        title,
        text: body.trim(),
        intent,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid overflow-y-auto place-items-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="添加素材"
        className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/10 bg-[var(--kb-modal)]"
      >
        <div className="flex items-start justify-between border-b border-white/[0.07] px-5 py-4">
          <div>
            <div className="text-sm font-medium">添加素材</div>
            <div className="mt-0.5 text-2xs text-white/30">
              写完一句「为什么存它」，这条素材才算消化过
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭"
            className="rounded-lg p-1.5 text-white/35 transition-colors hover:bg-white/5 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-1 px-4 pt-4">
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                disabled={loading}
                onClick={() => setTab(item.key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors duration-200",
                  active
                    ? "bg-white text-black"
                    : "text-white/40 hover:bg-white/5 hover:text-white/70",
                )}
              >
                <Icon size={13} />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-3 p-5">
          {tab === "url" ? (
            <>
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://… 文章链接"
                className={input}
              />
              <p className="text-xs text-white/60">
                点击入库后会把网址发给织识服务器提取正文。请勿填写带有登录令牌的链接。
              </p>
            </>
          ) : tab === "image" ? (
            <>
              <input
                ref={imageRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;

                  const isPdf =
                    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

                  // 误选 PDF：自动切到「文件」页签并按 PDF 解析，不用重新选
                  if (isPdf) {
                    setTab("file");
                    setError("");
                    await loadDocument(file);
                    return;
                  }

                  if (!file.type.startsWith("image/")) {
                    setError(
                      `「${file.name}」不是图片。文档用「文件」页签，网页用「链接」，纯文本用「粘贴」。`,
                    );
                    return;
                  }

                  setImageFile(file);
                  setImagePreview(URL.createObjectURL(file));
                  if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
                  setError("");
                }}
              />

              <button
                onClick={() => imageRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/10 py-6 text-xs text-white/35 transition-colors hover:border-white/30 hover:text-white/70"
              >
                {imagePreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imagePreview}
                    alt="待识别图片"
                    className="max-h-40 rounded-lg object-contain"
                  />
                ) : (
                  <>
                    <ImageIcon size={14} />
                    选择截图 / 白板 / 论文页（PNG · JPG · WebP）
                  </>
                )}
              </button>

              {imageFile && (
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="标题（默认用文件名）"
                  className={input}
                />
              )}

              <p className="text-2xs leading-relaxed text-white/30">
                {visionModel ? (
                  <>点击后会将压缩图片发给模型「{visionModel}」识别并入库，可能计费。</>
                ) : (
                  <>
                    还没配置能看图的模型。
                    <a href="/kb/settings" className="text-violet-300 hover:underline">
                      去配置
                    </a>
                  </>
                )}
              </p>
            </>
          ) : tab === "text" ? (
            <>
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={7}
                placeholder="把正文粘贴进来…"
                className="scrollbar-thin w-full resize-none rounded-xl bg-[var(--kb-input)] px-4 py-3 text-sm leading-relaxed text-white outline-none placeholder:text-white/25 focus:ring-2 focus:ring-white/20"
              />
              {looksLikeUrl(body) && (
                <p className="text-2xs text-violet-300/80">
                  检测到链接。点击入库后由服务器提取网页正文，请勿填写带有登录令牌的链接。
                </p>
              )}
            </>
          ) : (
            <>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="标题（可留空自动命名）"
                className={input}
              />

              <input
                ref={fileRef}
                type="file"
                accept={documentAccept}
                disabled={loading}
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void loadDocument(file);
                }}
              />

              <button
                onClick={() => fileRef.current?.click()}
                className="w-full rounded-xl border border-dashed border-white/10 py-8 text-xs text-white/35 transition-colors hover:border-white/30 hover:text-white/70"
              >
                {progress ||
                  (loaded
                    ? "已读取 " + loaded.text.length.toLocaleString("zh-CN") + " 字，点击更换文件"
                    : "选择 Word (.docx)、Markdown、TXT 或 PDF")}
              </button>
              <p className="text-2xs leading-relaxed text-white/40">
                {loaded?.hint ?? "文档仅在本机读取。多个文件可在研究台批量导入。"}
              </p>
            </>
          )}

          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <span className="text-2xs text-white/45">为什么存它？</span>
              <span className="text-2xs text-white/25">留空会进「未消化」</span>
            </div>
            <input
              value={intent}
              onChange={(event) => setIntent(event.target.value)}
              placeholder="例：写综述时要用的失败率数据"
              className={input}
            />
          </div>

          {autoRecompute && (
            <p className="text-xs text-amber-300">
              已开启自动重算。配置模型后，入库可能将素材片段发送到模型服务。
            </p>
          )}
          {error && (
            <ErrorNote message={error} hint="检查上面的地址与 Key；实在不行可以先把正文粘贴进来" />
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/[0.07] px-5 py-4">
          <button
            onClick={onClose}
            className="rounded-xl px-3.5 py-2 text-sm text-white/45 transition-colors hover:text-white"
          >
            取消
          </button>
          <button onClick={submit} disabled={!canSubmit} className={primary}>
            {loading && <Loader2 size={12} className="animate-spin" />}
            {tab === "image" ? (loading ? "识别中…" : "识别并入库") : "入库"}
          </button>
        </div>
      </div>
    </div>
  );
}
