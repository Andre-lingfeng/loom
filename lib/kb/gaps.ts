import { keywords } from "./text.ts";
import type { GapReport, GapTerm, Source } from "./types.ts";

function canonicalUrl(value?: string) {
  if (!value) return "";
  try {
    const url = new URL(value);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.toString();
  } catch {
    return "";
  }
}

// 同一网址或完全相同的正文只计一次。分组支持跨链接的传递重复。
function separateSources(hits: Source[]) {
  const groups = new Map<string, string>();
  const parent = new Map<string, string>();
  function root(id: string) {
    while (parent.has(id)) id = parent.get(id)!;
    return id;
  }
  for (const s of hits) {
    const text = s.text.normalize("NFKC").replace(/\s+/g, "");
    const url = canonicalUrl(s.url);
    for (const key of [text && "text:" + text, url && "url:" + url]) {
      if (!key) continue;
      const previous = groups.get(key);
      if (previous && root(previous) !== root(s.id)) parent.set(root(s.id), root(previous));
      groups.set(key, s.id);
    }
  }
  return new Set(hits.map((s) => root(s.id))).size;
}

export function analyzeGaps(goal: string, sources: Source[]): GapReport {
  const docs = sources
    .filter((s) => !s.absorbedBy && !s.supersededBy)
    .map((source) => ({
      source,
      text: (source.title + "\n" + source.text).toLowerCase(),
    }));
  const rows: GapTerm[] = keywords(goal, 6).map((term) => {
    const key = term.toLowerCase();
    const exact = docs.filter((d) => d.text.includes(key)).map((d) => d.source);
    const near =
      key.length > 2 && /[\u4e00-\u9fff]/.test(key)
        ? docs
            .filter((d) => !d.text.includes(key) && d.text.includes(key.slice(0, 2)))
            .map((d) => d.source)
        : [];
    const count = separateSources(exact);
    const ids = new Set(exact.map((s) => s.id));
    const disputed = exact.some((s) => s.disputesWith?.some((id) => ids.has(id)));
    return {
      term,
      count,
      matches: exact.length,
      approximate: near.length,
      disputed,
      sourceIds: [...ids, ...near.map((s) => s.id)],
      level: !count ? "missing" : count < 3 || disputed ? "weak" : "ok",
    };
  });
  const missing = rows.filter((r) => r.level === "missing").length;
  const ok = rows.filter((r) => r.level === "ok").length;
  const coverage = rows.length ? Math.round((100 * ok) / rows.length) : 0;
  const verdict = !rows.length
    ? "请写一个具体的目标或关键词。"
    : missing
      ? `有 ${missing} 个方向没有完整词组命中，请补充材料或换个说法检索。`
      : rows.some((r) => r.disputed)
        ? "存在保留双方的判断，请先核对各自的适用条件。"
        : ok < rows.length
          ? `有 ${rows.length - ok} 个方向去重后不足 3 条，请核对来源。`
          : "每个方向至少命中 3 条去重材料，请再核对它们是否支持你的论点。";
  return { goal, terms: rows.sort((a, b) => a.count - b.count), coverage, verdict };
}
