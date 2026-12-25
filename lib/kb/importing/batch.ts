import type { Source } from "../types.ts";
import { readDocument, type LocalDocument, maxFiles } from "./documents.ts";
import { fileKey } from "./plan.ts";

export type Entry = { filename: string; error: string; doc?: LocalDocument; selected: boolean };

// Read one at a time. Keep draft entries away from browser storage until the
// user confirms the batch. A bad file cannot silently remove the good ones.
export async function prepareFiles(
  files: File[],
  existing: Source[],
  signal: AbortSignal,
  progress: (value: string) => void,
  read = readDocument,
) {
  if (files.length > maxFiles) throw Error("一次最多可选择 " + maxFiles + " 份文档，请分批添加。");
  const stored = new Set(existing.filter((s) => s.kind === "file").map((s) => fileKey(s.text)));
  const seen = new Set<string>();
  const entries: Entry[] = [];
  for (const [i, file] of files.entries()) {
    signal.throwIfAborted();
    const report = (s: string) => progress(i + 1 + " / " + files.length + " · " + s);
    report(file.name);
    try {
      const doc = await read(file, report);
      signal.throwIfAborted();
      const key = fileKey(doc.text);
      const error = stored.has(key)
        ? "库中已有相同正文"
        : seen.has(key)
          ? "与本批其他文件重复"
          : "";
      entries.push({ filename: file.name, error, doc: error ? undefined : doc, selected: !error });
      seen.add(key);
    } catch (e) {
      signal.throwIfAborted();
      entries.push({
        filename: file.name,
        error: e instanceof Error ? e.message : "读取失败，请单独重试。",
        selected: false,
      });
    }
  }
  return entries;
}
