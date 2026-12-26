import { normalize } from "../retrieval-terms.ts";
import { calendar } from "./calendar.ts";
import type { Document } from "./types.ts";

type View = { title: string; body: string };
type Snapshot = {
  sourceTitle: string;
  sourceText: string;
  plain?: View;
  dated?: View;
  statements?: string;
};
// This is only a cache of text transformations. Results, scope, URLs,
// availability and ranking always depend on the live request. Weak keys
// do not keep a deleted source alive or persist its contents to disk.
const snapshots = new WeakMap<Document, Snapshot>();
function snapshot(doc: Document) {
  let cached = snapshots.get(doc);
  if (!cached || cached.sourceTitle !== doc.title || cached.sourceText !== doc.text) {
    cached = { sourceTitle: doc.title, sourceText: doc.text };
    snapshots.set(doc, cached);
  }
  return cached;
}
export function normalized(doc: Document, dated = false) {
  const current = snapshot(doc);
  if (dated) return (current.dated ??= { title: calendar(doc.title), body: calendar(doc.text) });
  return (current.plain ??= { title: normalize(doc.title), body: normalize(doc.text) });
}
export function statements(doc: Document) {
  const current = snapshot(doc);
  if (current.statements === undefined) {
    const { title, body } = normalized(doc);
    const text = /[\n\r]/.test(doc.text) ? normalize(doc.text.replace(/[\r\n]+/g, "。")) : body;
    current.statements = title + "。" + text;
  }
  return current.statements;
}
