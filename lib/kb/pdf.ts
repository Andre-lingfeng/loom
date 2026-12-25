import { joinPages, type PageStart } from "./pdf-pages.ts";
let workerSource = "/pdf.worker.mjs";
export function setPdfWorkerSource(src: string) {
  workerSource = src;
}
/**
 * 浏览器内解析 PDF：文件不上传，因此没有服务端请求体大小限制。
 * 只有解析失败（加密、损坏、扫描件）时才由调用方决定是否回退。
 */
export async function extractPdfText(
  file: File,
  onProgress?: (page: number, total: number) => void,
): Promise<{ text: string; pages: number; pageStarts: PageStart[] }> {
  const pdfjs = await import("pdfjs-dist/build/pdf.mjs");

  pdfjs.GlobalWorkerOptions.workerSrc = workerSource;

  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, isEvalSupported: false });
  try {
    const doc = await task.promise;

    const chunks: string[] = [];
    const total = doc.numPages;

    for (let pageNumber = 1; pageNumber <= total; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();

      let line = "";
      const lines: string[] = [];

      for (const item of content.items) {
        if (!("str" in item)) continue;
        line += item.str;
        // hasEOL 标记换行；没有它就在行尾按宽度判断
        if (item.hasEOL) {
          lines.push(line);
          line = "";
        }
      }
      if (line) lines.push(line);

      chunks.push(lines.join("\n"));
      page.cleanup();
      onProgress?.(pageNumber, total);
    }

    return { ...joinPages(chunks), pages: total };
  } finally {
    await task.destroy();
  }
}
