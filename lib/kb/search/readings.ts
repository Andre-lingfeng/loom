import type { Term } from "../retrieval-terms.ts";
import { calendar, periods } from "./calendar.ts";
import { itemAmount } from "./measurements.ts";
import { citationWidth, sentences, windows } from "./passages.ts";
import type { Candidate } from "./types.ts";

// Keep the direct quantity ahead of incidental high-overlap material.
// A substitution requires a unique baseline in the same unit and subject.
export function measuredRows(rows: Candidate[], item: string) {
  const readings = rows.flatMap((row) => {
    if (!row.body.includes(item)) return [];
    for (const text of windows(row.doc.text, citationWidth)) {
      const amount = itemAmount(text, item);
      if (amount) return [{ row, ...amount }];
    }
    return [];
  });
  if (!readings.length)
    return rows.filter((row) => row.title.includes(item) || row.body.includes(item));
  const direct = readings.filter((r) => !r.substitution);
  const variants = readings.filter((r) => r.substitution);
  if (!variants.length) return direct.map((r) => r.row);
  if (variants.length !== 1) return [];
  const [change] = variants;
  const topics = [...change.row.focus].filter(
    (t) => t.raw !== item && t.pattern.test(change.row.title),
  );
  const matches = direct.filter(
    (r) => r.unit === change.unit && topics.some((t) => t.pattern.test(r.row.title)),
  );
  if (matches.length !== 1) return [];
  const base = matches[0].row;
  change.row.pairedId = base.doc.id;
  base.pairedId = change.row.doc.id;
  return [change.row, base];
}

// Both endpoints must belong to this subject, use the same unit and fit
// in one continuous quotation. A short date heading can introduce the
// very next line. Blank lines and an intervening record break that link.
function intervalQuote(row: Candidate) {
  if (!row.scope) return;
  const text = row.doc.text;
  type Span = { value: string; offset: number };
  let heading: Span | undefined;
  let previous: { index: number; unit: string; start: number; end: number } | undefined;
  const contiguous = (end: number, next: number) =>
    end <= next && /^[ \t]*(?:\r?\n[ \t]*)?$/u.test(text.slice(end, next));
  for (const span of sentences(text, citationWidth)) {
    const end = span.offset + span.value.length;
    const label = calendar(span.value);
    const start =
      heading &&
      !label.match(periods.day) &&
      end - heading.offset <= citationWidth &&
      contiguous(heading.offset + heading.value.length, span.offset)
        ? heading.offset
        : span.offset;
    const value = text.slice(start, end);
    const matches = row.scope(value);
    heading =
      !matches.length &&
      /^(?:\d{4}年)?(?:\d{1,2}月)?\d{1,2}日(?:,\s*[^,。]{1,3})?[。:]?$/u.test(label)
        ? span
        : undefined;
    const [hit, other] = matches;
    if (!hit?.unit) continue;
    if (other) {
      if (matches.length === 2 && other.index !== hit.index && other.unit === hit.unit)
        return { value, unit: hit.unit };
      previous = undefined;
      continue;
    }
    if (
      previous &&
      previous.index !== hit.index &&
      previous.unit === hit.unit &&
      end - previous.start <= citationWidth &&
      contiguous(previous.end, start)
    ) {
      return { value: text.slice(previous.start, end), unit: hit.unit };
    }
    previous = { index: hit.index, unit: hit.unit, start, end };
  }
}

export function attachInterval(row: Candidate, subjects: Term[]) {
  const ids = subjects.flatMap((t, i) => (row.focus.has(t) ? [i] : []));
  if (ids.length !== 1) return false;
  const reading = intervalQuote(row);
  if (!reading) return false;
  // A date and one subject alone cannot identify the quantity being compared.
  if (
    ![...row.focus].some(
      (t) =>
        t.kind !== "name" &&
        !subjects.includes(t) &&
        (t.pattern.test(row.title) || t.pattern.test(reading.value)),
    )
  )
    return false;
  row.jointQuote = reading.value;
  row.groups.set(ids[0], reading.unit);
  return true;
}
