import type { Source } from "../types.ts";
import type { Ranked } from "./types.ts";

export function weekdays(text: string) {
  return Array.from(
    text.matchAll(/(?:周|礼拜|星期)([一二三四五六日天])/gu),
    (m) => "周" + (m[1] === "天" ? "日" : m[1]),
  );
}

// A date on a methods sheet must not silently date a different observation.
// Keep relevant rules visible when a question asks for an exception.
// These are verification prompts, never additions to the source quotation.
export function qualify(query: string, rows: Ranked[], docs: Source[]): Ranked[] {
  if (!rows.length) return rows;
  const gaps = new Set(rows.flatMap((r) => r.unmatched ?? []));
  for (const row of rows) {
    const target = row.matchedQuestion ?? (rows.length === 1 ? query : "");
    if (!target) continue;
    const days = weekdays(target);
    if (days.length) {
      const doc = docs.find((d) => d.id === row.sourceId);
      const shown = weekdays((doc?.title ?? "") + " " + row.snippet);
      for (const day of days) {
        if (shown.includes(day)) continue;
        if (
          rows.length === 1 &&
          /一共|总数|总共|合计/.test(query) &&
          !weekdays(doc?.text ?? "").includes(day)
        )
          return [];
        gaps.add("记录是否对应" + day);
      }
    }
    if (
      /如果|假如|能否破例|还能(?:不能)?/.test(target) &&
      /能|可以|行吗|允许|是否/.test(target) &&
      /不能|不再|不准|只能|不得|须在|要在/.test(row.snippet) &&
      !/如果|假如|例外|除非|即使|也不|破例/.test(row.snippet)
    )
      gaps.add("所问情形是否有例外");
  }
  if (!gaps.size) return rows;
  return [{ ...rows[0], unmatched: [...gaps] }, ...rows.slice(1)];
}
