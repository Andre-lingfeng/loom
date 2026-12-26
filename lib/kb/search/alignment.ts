import { normalize } from "../retrieval-terms.ts";
import { canonicalUrl } from "../source-url.ts";
import type { Source } from "../types.ts";
import { fragments, requests } from "./questions.ts";
import { detailTests, evidenceTests, supports } from "./fields.ts";

export type Note = { doc: Source; title: string; body: string; statements: string; url?: string };
export type Feature = { key: string; weight: number; strength: number };
export type Need = {
  text: string;
  size: number;
  separate: boolean;
  keys: Feature[];
  context: Feature[];
  required: RegExp[];
  detail: RegExp[];
};

export function indexNotes(sources: Source[]) {
  return sources
    .filter((s) => s.text.trim())
    .map((doc) => {
      const title = normalize(doc.title),
        body = normalize(doc.text);
      const paragraphs = /[\n\r]/.test(doc.text)
        ? normalize(doc.text.replace(/[\r\n]+/g, "。"))
        : body;
      return {
        doc,
        title,
        body,
        statements: title + "。" + paragraphs,
        url: canonicalUrl(doc.url),
      };
    })
    .sort((a, b) =>
      a.title < b.title
        ? -1
        : a.title > b.title
          ? 1
          : a.body < b.body
            ? -1
            : a.body > b.body
              ? 1
              : a.doc.id < b.doc.id
                ? -1
                : a.doc.id > b.doc.id
                  ? 1
                  : 0,
    );
}

export function features(q: string, pool: Note[]) {
  // Count a phrase at most once per document, even when the word
  // occurs in both its title and body. Never use ids, tags or summaries.
  const weights = new Map<string, Feature>();
  function select(text: string) {
    const out: Feature[] = [];
    for (const [key, strength] of fragments(text)) {
      let value = weights.get(key);
      if (!value) {
        const count = pool.reduce(
          (n, d) => n + Number(d.title.includes(key) || d.body.includes(key)),
          0,
        );
        const rarity = Math.log((pool.length + 1) / (1 + count)) / Math.log(pool.length + 1);
        value = { key, strength, weight: count ? strength * (0.65 + rarity) : 0 };
        weights.set(key, value);
      }
      if (value.weight > 0) out.push(value);
    }
    return out;
  }
  const needs: Need[] = requests(q).map(({ text, lead, separate }) => ({
    text,
    size: fragments(text).size,
    separate,
    keys: select(text),
    context: select(lead),
    required: evidenceTests(text),
    detail: detailTests(text),
  }));
  const keys = select(q);
  return { keys, needs };
}
export function affinity(keys: Feature[], text: string) {
  let score = 0;
  for (const { key, weight } of keys) if (text.includes(key)) score += weight;
  return score;
}
export function found(note: Note, term: Feature) {
  return note.body.includes(term.key) || note.title.includes(term.key);
}
export function relevant(keys: Feature[], note: Note) {
  let score = 0;
  for (const { key, weight } of keys)
    score += weight * (note.title.includes(key) ? 1.2 : note.body.includes(key) ? 1 : 0);
  return score;
}
export function cues(need: Need, text: string) {
  let score = 0;
  for (const test of need.detail) if (test.test(text)) score++;
  return score;
}
export function compatible(a: Note, b: Note) {
  return a.doc.id !== b.doc.id && a.body !== b.body && (!a.url || a.url !== b.url);
}

export function eligible(need: Need, note: Note) {
  return supports(need.text, note.statements, need.required);
}
