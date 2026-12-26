import { normalize } from "../retrieval-terms.ts";
import { citationWidth, sentences } from "./passages.ts";
import { affinity, cues, type Feature, type Need, type Note } from "./alignment.ts";
import { weekdays } from "./qualification.ts";
import { supports } from "./fields.ts";

const continuation =
  /^(?:随后|接着|然后|看到这|遇到这|这种|这(?:就|箱|条|些|时|样)|回来|回去|我交给|还要|另外|再把|如果|要是|注意|不过|但是|否则|拔起|上次|先[取拿看捞把]|换场|[^。；，]{0,8}只(?:同意|允许|准))/;
function definition(text: string) {
  for (const m of text.matchAll(/[“「『]([^”」』\n，。]{1,15})[”」』]/gu)) {
    if (text.indexOf(m[0]) !== m.index && /[叫记写注标]为?|定义|指的|称为|分[子母]/.test(text))
      return true;
  }
  return false;
}

// Score unmodified, adjacent sentences. No stitching across paragraphs,
// headings or a truncation. Every candidate has exact original offsets.
export function chooseExcerpt(
  note: Note,
  keys: Feature[],
  needs: Need[],
  bridges: string[],
  fallback?: string,
  accept?: (text: string) => boolean,
) {
  const body = note.doc.text;
  let best = -Infinity,
    snippet = fallback ?? "";
  let previous: { offset: number; end: number; value: string }[] = [];
  const focus = needs
    .flatMap((n) => n.keys)
    .map((k) => (note.title.includes(k.key) ? { ...k, weight: k.weight * 0.62 } : k));
  const lead = needs.flatMap((n) => n.context);
  const foreground = keys.filter((t) => !note.title.includes(t.key));
  const header = keys.filter((t) => note.title.includes(t.key));
  const days = [...new Set(needs.flatMap((n) => weekdays(n.text)))];
  const sparse = note.weakTitle && !focus.some((k) => k.key.length > 1);
  const score = (text: string) => {
    const raw = normalize(text);
    const direct = affinity(focus, raw),
      all = affinity(foreground, raw);
    let value =
      direct +
      Math.min(all, 5) * (sparse ? 0.19 : 0.41) +
      Math.min(affinity(header, raw), 2) * 0.1 +
      Math.min(affinity(lead, raw), 2) * 0.33;
    for (const need of needs) {
      if (need.required.length && supports(need.text, raw, need.required)) value += 4;
      value += cues(need, raw) * 1.45;
    }
    if (days.length && direct > 0) {
      const shown = weekdays(text);
      if (days.some((d) => shown.includes(d))) value += 2.25;
    }
    if (bridges.some((key) => raw.includes(key))) value += 2;
    if (fallback && text.includes(fallback)) value += 0.23;
    if (needs.some((n) => /怎么算|定义|口径|分[子母]|计算|规则/.test(n.text)) && definition(text))
      value += 1.55;
    return value;
  };
  for (const part of sentences(body, citationWidth)) {
    const { value, offset } = part;
    if (/^#{1,6}\s/.test(value)) {
      previous = [];
      continue;
    }
    const end = offset + value.length;
    const last = previous.at(-1);
    if (last && (last.end > offset || /\n\s*\n/.test(body.slice(last.end, offset)))) previous = [];
    previous.push({ offset, end, value });
    while (previous.length > 1 && (end - previous[0].offset > citationWidth || previous.length > 5))
      previous.shift();
    let penalty = 0;
    for (let i = previous.length - 1; i >= 0; i--) {
      const span = previous[i];
      const quote = body.slice(span.offset, end);
      const points = score(quote) - penalty - 0.002 * quote.length;
      if (points > best && (!accept || accept(quote))) {
        best = points;
        snippet = quote;
      }
      const prior = i > 0 ? previous[i - 1].value : "";
      const continues =
        continuation.test(span.value) ||
        /^[”」』]/u.test(span.value) ||
        /^.{0,12}(?:也在|不在|也要|不算|也算|不计入|也计入|另计|不包括)/u.test(span.value) ||
        /[“「『][^”」』]*$/u.test(prior);
      penalty += continues ? -0.14 : 0.62;
    }
  }
  return snippet;
}
