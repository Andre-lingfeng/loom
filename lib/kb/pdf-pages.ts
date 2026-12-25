export type PageStart = { page: number; start: number };

// Offsets refer to stored plain text. Empty image-only pages still count.
export function joinPages(chunks: string[]) {
  const pageStarts: PageStart[] = [];
  let text = "";
  for (const [i, chunk] of chunks.entries()) {
    const content = chunk
      .replace(/[ \t]+$/gm, "")
      .replace(/\r\n?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (!content) continue;
    if (text) text += "\n\n";
    pageStarts.push({ page: i + 1, start: text.length });
    text += content;
  }
  return { text, pageStarts };
}
export function validPages(text: string, starts: unknown): starts is PageStart[] {
  if (!Array.isArray(starts) || !starts.length || starts.length > text.length) return false;
  return starts.every(
    (entry, i) =>
      entry &&
      Number.isSafeInteger(entry.page) &&
      entry.page > (starts[i - 1]?.page ?? 0) &&
      Number.isSafeInteger(entry.start) &&
      entry.start < text.length &&
      /\S/.test(text[entry.start]) &&
      (i === 0
        ? entry.start === 0
        : entry.start > starts[i - 1].start + 2 &&
          text.slice(entry.start - 2, entry.start) === "\n\n"),
  );
}
export function pdfLabel(pages: PageStart[] | undefined, start: number, end: number) {
  if (!pages?.length) return "";
  function number(at: number) {
    let low = 0,
      high = pages!.length;
    while (low + 1 < high) {
      const mid = (low + high) >>> 1;
      if (pages![mid].start <= at) low = mid;
      else high = mid;
    }
    return pages![low].page;
  }
  const first = number(start),
    last = number(end - 1);
  return "PDF 第 " + first + (last === first ? "" : "–" + last) + " 页";
}
