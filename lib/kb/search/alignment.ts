import { normalized, statements } from "./normalized.ts";
import { canonicalUrl } from "../source-url.ts";
import type { Source } from "../types.ts";
import { contentLetters, fragments, requests } from "./questions.ts";
import { detailTests, evidenceTests, supports } from "./fields.ts";

export type Note = {
  weakTitle: boolean;
  doc: Source;
  title: string;
  body: string;
  statements: string;
  url?: string;
};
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
  const counts = new Map<string, number>();
  for (const doc of sources) {
    const { title } = normalized(doc);
    counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  return sources
    .filter((s) => s.text.trim())
    .map((doc) => ({
      doc,
      ...normalized(doc),
      weakTitle:
        !normalized(doc).title ||
        (counts.get(normalized(doc).title) ?? 0) > 1 ||
        /^(?:未命名|无标题|untitled)/u.test(normalized(doc).title),
      get statements() {
        return statements(doc);
      },
      url: canonicalUrl(doc.url),
    }))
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
  // With no discriminating heading, let several uncommon characters
  // support a request whose words have been broken up in the body.
  const sparse = pool.length >= 4 && pool.some((n) => n.weakTitle);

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
    if (sparse)
      for (const key of contentLetters(text)) {
        let term = weights.get(key);
        if (!term) {
          const frequency = pool.reduce((count, n) => count + Number(n.body.includes(key)), 0);
          term = {
            key,
            strength: 0.2,
            weight: frequency && frequency <= pool.length * 0.3 ? 0.44 : 0,
          };
          weights.set(key, term);
        }
        if (term.weight > 0) out.push(term);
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
  for (const { key, weight } of keys) if (key.length > 1 && text.includes(key)) score += weight;
  return score;
}
export function found(note: Note, term: Feature) {
  if (term.key.length === 1 && !note.weakTitle) return false;
  return note.body.includes(term.key) || note.title.includes(term.key);
}
export function relevant(keys: Feature[], note: Note) {
  let score = 0;
  for (const { key, weight } of keys) {
    if (key.length === 1) {
      if (
        note.weakTitle &&
        note.body.includes(key) &&
        !keys.some((t) => t.key.length > 1 && t.key.includes(key) && found(note, t))
      )
        score += weight;
    } else score += weight * (note.title.includes(key) ? 1.2 : note.body.includes(key) ? 1 : 0);
  }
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
