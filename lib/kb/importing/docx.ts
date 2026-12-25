import { unzipSync } from "fflate";

// Read just the main Word part. Never interpret relationships, field commands,
// remote templates, HTML, media, embedded objects or macros.
const MAIN = "word/document.xml";
const NS = new Set([
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  "http://purl.oclc.org/ooxml/wordprocessingml/main",
]);
const xmlBudget = 12 * 1024 * 1024;
const fail = "无法读取 Word 正文，请确认是未加密的 .docx 文件。";

export function documentXml(bytes: Uint8Array) {
  let entries = 0,
    count = 0;
  let xml: Uint8Array | undefined;
  try {
    xml = unzipSync(bytes, {
      filter: (entry) => {
        if (++entries > 5000) throw Error();
        if (entry.name !== MAIN) return false;
        if (++count !== 1 || !entry.originalSize || entry.originalSize > xmlBudget) throw Error();
        return true;
      },
    })[MAIN];
  } catch {
    throw Error(fail);
  }
  if (!xml?.length || xml.length > xmlBudget) throw Error(fail);
  const encoding =
    xml[0] === 0xff && xml[1] === 0xfe
      ? "utf-16le"
      : xml[0] === 0xfe && xml[1] === 0xff
        ? "utf-16be"
        : "utf-8";
  const source = new TextDecoder(encoding, { fatal: true }).decode(xml);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error(fail);
  return source;
}

// DOMParser's XML document is never inserted into the page. Keep literal text
// only, not formatting or deleted text. Flatten table rows in reading order.
export function wordText(xml: string) {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const root = document.documentElement;
  const ns = root.namespaceURI;
  if (
    !ns ||
    !NS.has(ns) ||
    root.localName !== "document" ||
    document.getElementsByTagName("parsererror").length
  )
    throw Error(fail);
  const body = root.getElementsByTagNameNS(ns, "body").item(0);
  if (!body) throw Error(fail);
  const hidden = new Set([
    "del",
    "moveFrom",
    "drawing",
    "object",
    "pict",
    "instrText",
    "delText",
    "txbxContent",
  ]);
  const paragraphs: string[] = [];
  let line = "",
    title = "";
  let row: string[] | undefined;
  let cell: string[] | undefined;
  let visited = 0;
  function walk(node: Element, depth: number) {
    if (++visited > 260000 || depth > 100) throw Error("文档结构过于复杂，请拆分后再试。");
    const tag = node.localName;
    if (node.namespaceURI !== ns || hidden.has(tag)) return;
    if (tag === "r") {
      const vanish = node.getElementsByTagNameNS(ns!, "vanish").item(0);
      if (vanish && !["0", "false", "off"].includes(vanish.getAttributeNS(ns, "val") ?? "")) return;
    }
    if (tag === "t") {
      line += node.textContent ?? "";
      return;
    }
    if (tag === "tab") {
      line += "\t";
      return;
    }
    if (tag === "br" || tag === "cr") {
      line += "\n";
      return;
    }
    if (tag === "noBreakHyphen") {
      line += "‑";
      return;
    }
    const outerRow = row,
      outerCell = cell;
    if (tag === "tr") row = [];
    if (tag === "tc") cell = [];
    if (tag === "p") line = "";
    for (const child of node.children) walk(child, depth + 1);
    if (tag === "p") {
      const text = line.trim();
      if (text) {
        if (cell) cell.push(text);
        else {
          const style = node
            .getElementsByTagNameNS(ns!, "pStyle")
            .item(0)
            ?.getAttributeNS(ns, "val");
          if (
            !paragraphs.length &&
            (style === "Title" || (text.length <= 72 && !/[。！？；\n]$/.test(text)))
          )
            title = text;
          paragraphs.push(text);
        }
      }
      line = "";
    }
    if (tag === "tc") {
      row?.push(cell?.join(" ") ?? "");
      cell = outerCell;
    }
    if (tag === "tr") {
      const text = row?.join("\t").trim();
      if (text) (cell ?? paragraphs).push(text);
      row = outerRow;
    }
  }
  walk(body, 0);
  const text = paragraphs.join("\n\n");
  if (!text) throw Error("Word 文档没有可读取的文字。扫描页请用图片导入。");
  return { text, title };
}
export function extractDocx(data: ArrayBuffer) {
  return wordText(documentXml(new Uint8Array(data)));
}
