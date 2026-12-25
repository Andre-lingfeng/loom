import type { DocumentFormat, Source } from "./types.ts";

// All offsets are UTF-16 indices into the untouched source. These are layout
// hints only. They are never used to reconstitute or normalize a quotation.
export type Part = {
  start: number;
  end: number;
  paragraph: number;
  heading?: string;
  level?: number;
  section?: string;
};
type Heading = { title: string; level: number };
type DocumentText = Pick<Source, "text" | "format">;

function markdownHeadings(text: string) {
  const headings = new Map<number, Heading>();
  let fence = "",
    front = false,
    comment = false,
    previous: { title: string; start: number } | undefined;
  let lastEnd = 0;
  for (const m of text.matchAll(/[^\n\r]+/gu)) {
    const raw = m[0],
      line = raw.trim(),
      start = m.index + raw.length - raw.trimStart().length;
    const gap = text.slice(lastEnd, m.index);
    if (gap.replace(/\r\n/g, "\n").length > 1) previous = undefined;
    lastEnd = m.index + raw.length;
    if (!m.index && line === "---") {
      front = true;
      continue;
    }
    if (front) {
      if (line === "---" || line === "...") front = false;
      continue;
    }
    if (fence) {
      if (line.startsWith(fence) && !line.replace(/[`~]/g, "")) fence = "";
      continue;
    }
    const marker = line.match(/^(`{3,}|~{3,})/)?.[0];
    if (marker && !comment) {
      fence = marker;
      previous = undefined;
      continue;
    }
    if (comment || line.startsWith("<!--")) {
      comment = !line.includes("-->");
      previous = undefined;
      continue;
    }
    if (!line || /^(?: {4}|\t)/.test(raw)) {
      previous = undefined;
      continue;
    }
    const atx = raw.match(/^ {0,3}(#{1,6})[ \t]+(.+)/u);
    const under = previous && /^(?:=+|-+)$/.test(line) ? previous : undefined;
    if (atx || under) {
      const title = (atx?.[2] ?? under!.title)
        .replace(/\s+#+\s*$/u, "")
        .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
        .replace(/\*\*|__|`/g, "")
        .trim();
      if (title)
        headings.set(under?.start ?? start, {
          title,
          level: atx?.[1].length ?? (line[0] === "=" ? 1 : 2),
        });
      previous = undefined;
    } else previous = { title: line, start };
  }
  return headings;
}

export function markdownTitle(text: string) {
  for (const { title, level } of markdownHeadings(text.slice(0, 16384)).values())
    if (level === 1) return title;
  return "";
}

function numberedHeading(line: string, format?: DocumentFormat): Heading | undefined {
  if (line.length > 76 || /[。；]$/.test(line) || /[\r\n]/.test(line)) return;
  if (/^(?:[一二三四五六七八九十百]+、|第[一二三四五六七八九十百\d]+[章节篇])/u.test(line))
    return { title: line, level: 2 };
  if (
    format === "docx" &&
    line.length <= 46 &&
    /^(?:\d+[.、]\s+|[（(][一二三四五六七八九十\d]+[)）])/u.test(line)
  )
    return { title: line, level: 3 };
}

function buildStructure({ text, format }: DocumentText) {
  const markdown = format === "markdown" || (!format && /^ {0,3}#{1,6}\s/m.test(text));
  const headings = markdown ? markdownHeadings(text) : undefined;
  const boundaries = markdown ? /[^\r\n]+/gu : /\S[\s\S]*?(?=\r?\n\s*\r?\n|$)/gu;
  const parts: Part[] = [];
  const outline: Part[] = [];
  let paragraph = 0,
    section: string | undefined;
  for (const match of text.matchAll(boundaries)) {
    const line = match[0].trim();
    if (!line) continue;
    let start = match.index + match[0].length - match[0].trimStart().length;
    const end = start + line.length;
    let heading = markdown ? headings?.get(start) : numberedHeading(line, format);
    if (heading) section = heading.title;
    paragraph++;
    while (start < end) {
      let stop = Math.min(end, start + 450);
      if (stop < end) {
        const boundary = text.slice(start, stop).lastIndexOf("。") + 1;
        if (boundary > 120) stop = start + boundary;
        if (/[\uDC00-\uDFFF]/.test(text[stop])) stop--;
      }
      const part: Part = {
        start,
        end: stop,
        paragraph,
        ...(section ? { section } : {}),
        ...(heading ? { heading: heading.title, level: heading.level } : {}),
      };
      parts.push(part);
      if (heading) {
        outline.push(part);
        heading = undefined;
      }
      start = stop;
    }
  }
  function indexAt(offset: number) {
    let a = 0,
      b = parts.length;
    while (a + 1 < b) {
      const mid = (a + b) >>> 1;
      if (parts[mid].start <= offset) a = mid;
      else b = mid;
    }
    return a;
  }
  return { parts, outline, paragraphs: paragraph, indexAt };
}

type Structure = ReturnType<typeof buildStructure>;
// Share the index across the reader, cards and catalog. Weak keys release the
// index when a document is removed. Editing content invalidates it immediately.
const indexes = new WeakMap<DocumentText, DocumentText & { index: Structure }>();
export function structureOf(source: DocumentText) {
  const hit = indexes.get(source);
  if (hit && hit.format === source.format && hit.text === source.text) return hit.index;
  const index = buildStructure(source);
  indexes.set(source, { text: source.text, format: source.format, index });
  return index;
}
export function textParts(text: string, format?: DocumentFormat) {
  return buildStructure({ text, format }).parts;
}
export function paragraphAt(source: DocumentText, offset: number) {
  const { parts, indexAt } = structureOf(source);
  return parts[indexAt(offset)]?.paragraph ?? 1;
}
export function paragraphLabel(source: DocumentText, start: number, end: number) {
  const first = paragraphAt(source, start),
    last = paragraphAt(source, end - 1);
  return "第 " + first + (first === last ? "" : "–" + last) + " 段";
}
