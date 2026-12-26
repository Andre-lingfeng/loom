import { anchorAt, resolveAnchor, validSet } from "./anchors.ts";
import { contextRange, literalMatcher } from "./literal.ts";
import { rank } from "./retrieval.ts";
import { canonicalUrl } from "./source-url.ts";
import type { Study } from "./study.ts";
import type { Source } from "./types.ts";
import type { Anchor } from "./anchors.ts";

export type FollowUp = {
  since: number;
  gap: string;
  baseline: string[];
  ignored: string[];
};

export const validTime = (t: number) => Number.isSafeInteger(t) && t > 0 && t <= 8640000000000000;
export function validFollowUp(f: FollowUp) {
  return (
    !!f &&
    validTime(f.since) &&
    typeof f.gap === "string" &&
    f.gap.length <= 400 &&
    [f.baseline, f.ignored].every(
      (xs) =>
        Array.isArray(xs) &&
        xs.every((x) => typeof x === "string" && !!x) &&
        xs.length === new Set(xs).size,
    )
  );
}

export function postpone(s: Study, at: number, gap = s.followUp?.gap ?? ""): Study {
  return {
    ...s,
    deferred: true,
    closedAt: undefined,
    followUp: { ...(s.followUp ?? { since: at, baseline: [...s.ids], ignored: [] }), gap },
  };
}
// Older workspaces only stored deferred=true. Freeze the previous selection
// before its first change so new attachments still appear in their queue.
export function withMaterials(s: Study, ids: string[], at: number): Study {
  const previous = s.deferred && !s.followUp ? postpone(s, at) : s;
  const next = { ...previous, closedAt: s.closedAt, ids };
  if (previous.preview) next.preview = previous.preview.filter((ref) => ids.includes(ref.sourceId));
  return next;
}

export function clearFollowUp(s: Study): Study {
  return { ...s, deferred: undefined, followUp: undefined };
}

// A decision to keep the same conclusion must never overwrite an unsubmitted edit.
export function canKeep(s: Study, sources: Source[]) {
  const last = s.history[0];
  return (
    !!s.deferred &&
    !s.closedAt &&
    !!last?.refs &&
    s.question === last.question &&
    validSet(last.refs, s.ids, sources) &&
    (s.draft === undefined || s.draft === last.text) &&
    (!s.refs || JSON.stringify(s.refs) === JSON.stringify(last.refs))
  );
}
export function keepConclusion(s: Study, sources: Source[], at: number): Study {
  if (!canKeep(s, sources)) return s;
  const [last, ...rest] = s.history;
  return {
    ...clearFollowUp(s),
    refs: undefined,
    draft: undefined,
    history: [{ ...last, confirmedAt: at }, ...rest],
  };
}

const version = (s: Source) => anchorAt(s, 0, 1).version;
export function dismiss(s: Study, source: Source): Study {
  const f = s.followUp;
  if (!f || f.ignored.includes(version(source))) return s;
  return { ...s, followUp: { ...f, ignored: [...f.ignored, version(source)] } };
}

export type Revisit = {
  study: Study;
  kind: "invalid" | "added" | "possible" | "waiting";
  source?: Source;
  snippet?: string;
  issue?: string;
  anchor?: Anchor;
};
function invalid(s: Study, sources: Map<string, Source>): Revisit | undefined {
  for (const [label, refs] of [
    ["上次判断", s.history[0]?.refs],
    ["草稿", s.refs],
  ] as const) {
    for (const r of refs ?? []) {
      const source = sources.get(r.sourceId);
      if (source && resolveAnchor(r, [source])) continue;
      const why = !source
        ? "缺失"
        : source.absorbedBy || source.supersededBy
          ? "已归档"
          : "版本或位置有变动";
      return {
        study: s,
        kind: "invalid",
        source,
        issue: label + "的引用" + why + "，请重新选段。",
      };
    }
  }
}

const body = (s: Source) => s.text.replace(/\s+/g, "");
function nextLead(study: Study, available: Source[], index: Map<string, Source>): Revisit {
  const waiting = { study, kind: "waiting" } as const;
  const follow = study.followUp;
  if (!follow) return waiting;
  const ignored = new Set(follow.ignored);
  const gap = follow.gap.trim();
  const ids = new Set(study.ids);
  const matches = (docs: Source[]) =>
    gap
      ? rank(
          gap,
          docs.map(({ id, text }) => ({ id, text, title: "" })),
        )
      : [];
  const attached = study.ids
    .filter((id) => !follow.baseline.includes(id))
    .map((id) => index.get(id))
    .filter(
      (s): s is Source =>
        !!s && !s.absorbedBy && !s.supersededBy && (!ignored.size || !ignored.has(version(s))),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  const describe = (source: Source, kind: "added" | "possible", text?: string): Revisit => {
    const snippet = text && source.text.includes(text) ? text : source.text.slice(0, 135);
    const start = source.text.indexOf(snippet);
    const anchor =
      snippet.trim() && start === source.text.lastIndexOf(snippet)
        ? anchorAt(source, start, start + snippet.length)
        : undefined;
    return { study, kind, source, snippet, anchor };
  };
  if (attached.length) return describe(attached[0], "added", matches([attached[0]])[0]?.snippet);
  if (!gap) return waiting;
  // Compare only newly stored bodies. A matching title, tag or private note cannot qualify.
  const knownText = new Set<string>(),
    knownUrl = new Set<string>();
  const fresh: Source[] = [];
  for (const s of available) {
    if (
      ids.has(s.id) ||
      s.createdAt <= follow.since ||
      (ignored.size > 0 && ignored.has(version(s)))
    ) {
      knownText.add(body(s));
      const url = canonicalUrl(s.url);
      if (url) knownUrl.add(url);
    } else fresh.push(s);
  }
  const docs = fresh.filter((s) => !knownText.has(body(s)) && !knownUrl.has(canonicalUrl(s.url)));
  // The ranker intentionally omits some short or technical terms. An explicit
  // gap such as "C++" still has a locatable answer when the body says it verbatim.
  if ([...gap].length >= 2 && /[\p{L}\p{N}]/u.test(gap)) {
    const find = literalMatcher(gap, true);
    for (const s of docs) {
      const match = find(s.text);
      if (!match) continue;
      const { start, end } = contextRange(s.text, match);
      return describe(s, "possible", s.text.slice(start, end));
    }
  }
  for (const hit of matches(docs)) {
    if (hit.hits >= 2) return describe(index.get(hit.sourceId)!, "possible", hit.snippet);
  }
  return waiting;
}

// Compute on demand. This view has no side effects and never schedules model requests.
export function revisit(studies: Study[], sources: Source[]): Revisit[] {
  const index = new Map(sources.map((s) => [s.id, s]));
  const available = sources.filter((s) => !s.absorbedBy && !s.supersededBy && s.text.trim());
  const items: Revisit[] = [];
  for (const s of studies) {
    if (s.closedAt) continue;
    const issue = invalid(s, index);
    if (issue) items.push(issue);
    else if (s.deferred) items.push(nextLead(s, available, index));
  }
  const priority = { invalid: 0, added: 1, possible: 2, waiting: 3 };
  const at = (item: Revisit) => item.source?.createdAt ?? item.study.followUp?.since ?? 0;
  return items.sort((a, b) => priority[a.kind] - priority[b.kind] || at(b) - at(a));
}

export function citationsFor(source: Source, studies: Study[]) {
  return studies.flatMap((study) =>
    study.history.flatMap((h, i) => {
      const ref = h.refs?.find((r) => r.sourceId === source.id);
      if (!ref) return [];
      return [
        {
          study,
          index: i,
          judgment: h,
          current: i === 0,
          quote: resolveAnchor(ref, [source])?.quote,
        },
      ];
    }),
  );
}
