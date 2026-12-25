import { excerpt } from "./evidence.ts";
import { rank } from "./retrieval.ts";
import { normalize, termsFor } from "./retrieval-terms.ts";
import type { Source } from "./types.ts";

export type Span = { start: number; end: number };
export type Window = Span & { mode: "full" | "match" | "start" | "manual" };

// The query chooses a focus locally. Send a single continuous context so that
// neither the positions nor the boundaries of quotations have to be invented.
export function selectWindow(
  source: Source,
  question: string,
  limit: number,
  manual?: number,
): Window {
  const { text } = source;
  if (text.length <= limit) return { start: 0, end: text.length, mode: "full" };
  let start = 0;
  let mode: Window["mode"] = "start";
  if (manual !== undefined) {
    if (
      !Number.isSafeInteger(manual) ||
      manual < 0 ||
      manual >= text.length ||
      /[\uDC00-\uDFFF]/.test(text[manual])
    )
      throw Error("选段位置已失效，请重新选择。");
    start = manual;
    mode = "manual";
  } else if (question.trim()) {
    const focus = rank(question, [source])[0]?.snippet;
    if (
      focus &&
      termsFor(normalize(question.slice(0, 512))).some(
        (t) => t.kind !== "soft" && t.pattern.test(normalize(focus)),
      )
    ) {
      const index = text.indexOf(focus);
      if (index >= 0 && index === text.lastIndexOf(focus)) {
        const left = Math.max(0, index - Math.floor((limit - focus.length) / 2));
        const prefix = text.slice(left, index);
        const at = prefix.search(/[。！？；\n]\s*/u);
        start = at < 0 ? left : left + at + 1;
        while (start < index && /\s/u.test(text[start])) start++;
        mode = "match";
      }
    }
  }
  if (/[\uDC00-\uDFFF]/.test(text[start])) start++;
  let end = Math.min(text.length, start + limit);
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
  if (mode === "match" && end < text.length) {
    const cut = text.slice(start, end).match(/[。！？；\n][^。！？；\n]*$/u)?.index;
    if (cut !== undefined && cut >= limit * 0.8) end = start + cut + 1;
  }
  return { start, end, mode };
}

// Both routes may condense whitespace. Locate the exact unique match within
// the approved span, then translate back to raw offsets, including newlines.
export function rangeInWindow(text: string, quote: string, span: Span) {
  if (!quote.trim() || span.start < 0 || span.end > text.length || span.start >= span.end) return;
  const raw = text.slice(span.start, span.end);
  const sent = raw.replace(/\s+/g, " ");
  const q = quote.replace(/\s+/g, " ");
  const begin = sent.indexOf(q);
  if (begin < 0 || sent.indexOf(q, begin + 1) >= 0) return;
  let n = 0,
    start = 0;
  for (let i = 0; i < raw.length; ) {
    if (n === begin) start = i;
    if (/\s/.test(raw[i])) {
      do {
        i++;
      } while (i < raw.length && /\s/.test(raw[i]));
    } else i++;
    if (++n === begin + q.length) {
      // Context just outside a clipped window can reverse its meaning.
      if (
        (start === 0 &&
          span.start > 0 &&
          /(?:不|非|无|未|没|不得|没有|并非|不能|禁止|\bnot|\bno|[+\d−-])\s*$/i.test(
            text.slice(0, span.start),
          )) ||
        (i === raw.length && /\d$/.test(q) && /^[\d%％.]/.test(text.slice(span.end)))
      )
        return;
      return { start: span.start + start, end: span.start + i };
    }
  }
}

// The relationship endpoint folds whitespace. Map a unique quotation back
// to original UTF-16 offsets; never guess which of two identical passages is meant.
export function quoteRange(text: string, quote: string, span?: Span) {
  if (!span) {
    const folded = excerpt(text);
    if (!folded.includes(quote)) return;
    return rangeInWindow(text, quote, { start: 0, end: text.length });
  }
  return rangeInWindow(text, quote, span);
}
