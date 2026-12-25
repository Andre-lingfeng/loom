import type { DocumentFormat, Source } from "../types.ts";

export const documentAccept = ".docx,.pdf,.txt,.text,.md,.markdown";
export const maxFiles = 24;
export type LocalDocument = {
  title: string;
  text: string;
  format: DocumentFormat;
  pageStarts?: Source["pageStarts"];
  hint: string;
};

export function formatOf(file: Pick<File, "name" | "type">): DocumentFormat {
  const ext = file.name.split(".").at(-1)?.toLowerCase();
  switch (ext) {
    case "md":
    case "markdown":
      return "markdown";
    case "text":
    case "txt":
      return "txt";
    case "pdf":
      return "pdf";
    case "docx":
      return "docx";
    case "doc":
      throw Error("请将旧版 .doc 另存为 .docx 再导入。");
  }
  if (file.type === "application/pdf") return "pdf";
  if (file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    return "docx";
  throw Error("请选择 Word (.docx)、PDF、TXT 或 Markdown 文件。");
}

// Keep Markdown untouched for anchors. Read the first actual H1, not a comment,
// a line inside front matter or a fenced code sample.
export function markdownTitle(text: string) {
  let fence = "",
    front = false;
  const lines = text.slice(0, 16384).split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (index === 0 && line === "---") {
      front = true;
      continue;
    }
    if (front) {
      if (line === "---" || line === "...") front = false;
      continue;
    }
    if (fence) {
      if (line.startsWith(fence) && !line.replace(/[\x60~]/g, "")) fence = "";
      continue;
    }
    const marker = line.match(/^(\x60{3,}|~{3,})/)?.[0];
    if (marker) {
      fence = marker;
      continue;
    }
    const match =
      raw.match(/^ {0,3}#\s+(.+)/)?.[1] ?? (/^=+\s*$/.test(lines[index + 1] ?? "") ? line : "");
    if (match)
      return match
        .replace(/\s+#+\s*$/, "")
        .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
        .replace(/\*\*|__|\x60/g, "")
        .trim();
  }
  return "";
}
export function decodeText(data: ArrayBuffer) {
  const bytes = new Uint8Array(data);
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? "utf-16le"
      : bytes[0] === 254 && bytes[1] === 255
        ? "utf-16be"
        : "utf-8";
  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(data);
  } catch {
    try {
      text = new TextDecoder("gb18030", { fatal: true }).decode(data);
    } catch {
      throw Error("无法读取文字，请另存为 UTF-8 文本。");
    }
  }
  if (!text.trim() || text.includes("\0")) throw Error("没有可用文本，请检查文件编码。");
  return text.replace(/\r\n?/g, "\n");
}

export async function readDocument(
  file: File,
  progress?: (message: string) => void,
): Promise<LocalDocument> {
  if (!file.size) throw Error("文件为空，无法导入。");
  const format = formatOf(file);
  const maxMiB = format === "pdf" ? 64 : format === "docx" ? 24 : 6;
  if (file.size > maxMiB * 1024 * 1024) throw Error("文件超过 " + maxMiB + " MB，请拆分后再导入。");
  const fallback = file.name.replace(/\.[^.]+$/, "").trim() || "未命名文档";
  if (format === "pdf") {
    const { extractPdfText } = await import("../pdf.ts");
    const result = await extractPdfText(file, (n, total) =>
      progress?.("正在读取第 " + n + " / " + total + " 页"),
    ).catch(() => {
      throw Error("无法在本机读取 PDF，请检查文件是否加密或损坏。");
    });
    if (!result.text.trim()) throw Error("没有可复制的文字层。扫描件可用「图片」导入页面截图。");
    return {
      title: fallback.slice(0, 180),
      text: result.text,
      format,
      pageStarts: result.pageStarts,
      hint: "PDF · " + result.pages + " 页 · 本机解析完成",
    };
  }
  const data = await file.arrayBuffer();
  if (format === "docx") {
    const { extractDocx } = await import("./docx.ts");
    const { title, text } = extractDocx(data);
    return {
      format,
      title: (title || fallback).slice(0, 180),
      text,
      hint: "Word · 已在本机读取正文与表格文字，不含图片和批注",
    };
  }
  const text = decodeText(data);
  // Preserve meaningful filenames used by existing bookmarks and backups.
  // Exports from note apps often give every file the same placeholder prefix.
  const untitled =
    /^(?:未命名(?:文档|文件|笔记)?|无标题(?:文档|笔记)?|新建(?:文本文档|笔记)|untitled(?:[ _-]?(?:note|document))?)[\s_()（）.\d-]*$/i.test(
      fallback,
    );
  const heading = format === "markdown" && untitled ? markdownTitle(text) : "";
  return {
    title: (heading || fallback).slice(0, 180),
    text,
    format,
    hint: heading ? "Markdown · 已采用文内标题，可自行修改" : "已在本机读取全文",
  };
}
