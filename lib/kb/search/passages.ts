import { itemAmount } from "./measurements.ts";
import { calendar, calendarEntries } from "./calendar.ts";
import { phraseFeatures, phraseHits } from "./proximity.ts";
import { normalize } from "../retrieval-terms.ts";
import type { Candidate, Ranked } from "./types.ts";
import type { QueryPlan } from "./query.ts";
export const citationWidth = 120;
const quantitative = /\d+(?:\.\d+)?\s*(?:%|倍|分钟|小时|秒|人|位|个|件|元|天|万|亿)/;
const outcome = /实测|观察到|实际|发现|结果|表明|导致|反而|结论|影响|证明/;
// 在原文上切有重叠的窗口。NFKC 与空白折叠会改变下标，归一化后的下标不能用来截原文。
export function* sentences(text: string, width: number) {
  if (width < 2 || !Number.isInteger(width)) throw new RangeError("原文窗口至少需要两个字符");
  for (const match of text.matchAll(/[^。！？；\n]*[。！？；\n]|[^。！？；\n]+$/gu)) {
    const sentence = match[0];
    const s = sentence.trim();
    if (!s) continue;
    const initial = match.index + sentence.length - sentence.trimStart().length;
    const end = Math.max(0, s.length - width);
    for (let start = 0; ; start = Math.min(end, start + Math.floor(width / 2))) {
      const from = start + Number(/[\uDC00-\uDFFF]/.test(s[start]));
      const to = start + width - Number(/[\uD800-\uDBFF]/.test(s[start + width - 1]));
      const cut = s.slice(from, to);
      const value = cut.trim();
      if (value) {
        const offset = initial + from + cut.length - cut.trimStart().length;
        yield { value, offset };
      }
      if (start === end) break;
    }
  }
}

// Some receipts name an item in one sentence and record the settlement
// in the next. Joined windows remain a continuous slice of the original.
function* spans(text: string, width: number, adjacent = false) {
  let previous: { value: string; offset: number } | undefined;
  for (const span of sentences(text, width)) {
    yield span;
    if (
      adjacent &&
      previous &&
      span.offset > previous.offset &&
      /[。！？；]$/.test(previous.value)
    ) {
      const end = span.offset + span.value.length;
      if (end - previous.offset <= width) {
        const value = text.slice(previous.offset, end);
        if (!/\n/.test(value)) yield { value, offset: previous.offset };
      }
    }
    previous = span;
  }
}
export function* windows(text: string, width: number, adjacent = false) {
  for (const span of spans(text, width, adjacent)) yield span.value;
}

// 评分与展示分离：引用一定是原文里的连续片段，不能把同义词当成原话。
function passage(row: Candidate, plan: QueryPlan, width: number): string {
  const { q: query, numeric, wants, phrases } = plan;
  const prose = !plan.scope && !plan.names.length && !plan.metrics && plan.subjects < 2;
  const narrative = !plan.scope && !plan.names.length && plan.subjects === 0;
  const clauses = query.split(/[,;。?]/u).filter(Boolean);
  const detail = narrative && clauses.length > 1 ? phraseFeatures(clauses.at(-1)!) : [];
  // An identifying detail occurring once in a short note breaks ties between
  // repeated mentions of the topic. Bound the extra scans on long documents.
  const rare =
    narrative && !wants.length && !plan.item && row.body.length <= 4096
      ? phrases.filter((term) => {
          const at = row.body.indexOf(term);
          return at >= 0 && !row.title.includes(term) && at === row.body.lastIndexOf(term);
        })
      : [];
  const bibliographic =
    /作者|谁写|谁提出|谁发表|哪年|几月|何时|时间线|发表|提交|年份|日期|发布|推出|哪天/.test(query);
  const combining = /平均|抵掉|抵消|相抵|加权|外推/.test(query) && /[%％]|实验|研究/.test(query);
  const design =
    /分组|抽签|实验设计|什么任务|哪些任务|几种任务|哪两种|样本|参与者|多少人|几个人|随机|研究方法|怎么测|如何测|怎么查/.test(
      query,
    );
  const reason = /解释|原因|为什么|归因|阻力|归咎|怪|瓶颈|困难/.test(query);
  const mechanism =
    /机制|流程|技术方案|实施方案|步骤|工作原理|技术|标准|规范|怎么走|排查|如何实现|怎样实现|各靠/.test(
      query,
    );
  const quoteRequested = /原话|说的|说过|所说|讲的|提到的|怎么说|怎么讲|怎么写/.test(query);
  let best = "";
  let position = -1;
  let bestScore = -1;
  const namesInTitle = new Set(
    [...row.matched].filter(
      (t) => t.kind === "name" && !/^\d/.test(t.raw) && t.pattern.test(row.title),
    ),
  );
  for (const { value: raw, offset } of spans(row.doc.text, width, plan.scope?.adjacent)) {
    if (row.scope && !row.scope(raw).length) continue;
    const s = normalize(raw);
    let score = 0;
    for (const t of row.matched) {
      const hit = t.pattern.exec(s);
      if (!hit) continue;
      // 标题已说明对象，片段更应突出被问到的细节。
      const repeated = namesInTitle.has(t) && (numeric || row.matched.size > 1);
      score += t.weight * (hit[0] === t.raw ? 1 : 0.8) * (repeated ? 0.35 : 1);
      if (narrative && t.kind === "metric" && hit[0] === t.raw) score += 3;
    }
    // A heading can match every term and still contain none of the answer.
    // Look for the explanation immediately following a heading or a question.
    const isHeading = /^#{1,6}\s/.test(raw);
    const isPrompt = /[?？:：]$/.test(raw);
    if (prose && phrases.length > 1) {
      const shared = phraseHits(phrases, s);
      score += Math.min(5, shared * 0.35);
      if (shared > 0 && raw.length < width) {
        const context = row.doc.text.slice(Math.max(0, offset - 55), offset + raw.length + 55);
        const covered = phraseHits(phrases, normalize(context));
        score += Math.min(3, (covered - shared) * 0.33);
      }
      if (quoteRequested && /[「“‘《].+[」”’》]/u.test(raw) && shared > 0) score += 2;
      if (reason && shared < 2) score *= 0.65;
    }
    if (detail.length) score += Math.min(6, phraseHits(detail, s) * 0.8);
    if (rare.length)
      score += rare.reduce((m, t) => (s.includes(t) ? Math.max(m, 2 * (t.length - 1)) : m), 0);

    if (plan.item && itemAmount(raw, plan.item)) score += 8;
    for (const expectation of wants) if (expectation.test(s)) score += 4;
    if (numeric && quantitative.test(s)) score += 1.2;
    if (outcome.test(s)) score += numeric ? 1.5 : 0.35;
    // Prefer evidence about the requested aspect over bibliographic metadata
    // or a passing product mention. These are ranking cues, not truth labels.
    if (!bibliographic && /(?:等人|《.{8,}》).{0,45}(?:提交|发表|修订|接收)/u.test(s)) score -= 2.5;
    if (combining && /随机|任务是|对照试验/.test(s)) score += 8;
    if (design && /随机|任务[是为]|实验设计|研究方法|问卷|访谈|样本|参与者|招募|设计了/.test(s))
      score += 3;
    if (
      /换位置|搬动|搬迁|挪动|变更地点/.test(query) &&
      /搬动|搬[到回去来出]|迁[到回至移]|挪[到走]|移[到走至]/.test(s)
    )
      score += 5;
    if (reason && /原因|解释|归因|障碍|瓶颈|问题在于|主要是因为/.test(s))
      score += !prose || score >= 2 ? 3.2 : 0.4;
    if (mechanism && /方案|做法|定义|定位是|旨在|原理|用于|先.{1,18}再/.test(s)) score += 2;
    let quote = raw;
    if (!plan.scope && (isHeading || isPrompt || /^(?:[一二三四五六七八九十]+、)/.test(raw))) {
      const after = row.doc.text
        .slice(offset + raw.length, offset + raw.length + width)
        .trimStart();
      // Quote the answer instead of a Markdown heading. For enumerations
      // and questions preserve the lead-in if the two fit together.
      const first = after.match(/^[^。！？\n]+[。！？]?/u)?.[0]?.trim() ?? "";
      if (first && !/^#{1,6}\s/.test(first)) {
        if (isHeading) {
          quote = first.slice(0, width).replace(/[\uD800-\uDBFF]$/u, "");
          // A title may refer to the section as a whole. Favor a body
          // sentence that independently explains the requested detail.
          score *= 0.62;
        } else {
          const follow = row.doc.text
            .slice(offset, offset + width)
            .replace(/[\uD800-\uDBFF]$/u, "");
          const end = follow.lastIndexOf("。") + 1;
          if (end > raw.length) quote = follow.slice(0, end);
          else score *= 0.55;
        }
      } else score *= 0.45;
    }
    if (score > bestScore) {
      best = quote;
      position = quote === raw ? offset : -1;
      bestScore = score;
    }
  }
  const quote = extendQuote(row, plan, best, position, width, { prose, narrative, reason });
  // Duration and scheduling instructions can have an adjacent condition
  // or exception. Keep it only within the original paragraph and scope.
  if (
    width !== citationWidth ||
    !quote ||
    !/(?:几[点时]|多久|几分钟|多少分钟|怎么填|换位置)/.test(query)
  )
    return quote;
  const at = row.doc.text.indexOf(quote);
  if (at < 0 || row.doc.text.indexOf(quote, at + 1) >= 0) return quote;
  let joined = quote;
  // A return movement alone can omit the outbound leg. Use the same
  // actor's immediately preceding movement, never a detached earlier date.
  if (
    !plan.scope &&
    /换位置|搬动|搬迁|挪动|变更地点/.test(query) &&
    /(?:搬|迁|挪|移)回/.test(quote)
  ) {
    const before = row.doc.text.slice(0, at).match(/[^。！？；\n]+[。！？；][ \t]*$/u)?.[0];
    if (before && before.length + quote.length <= width && /(?:搬|迁|挪|移)[到至去出]/.test(before))
      return before + quote;
  }
  for (let i = 0; i < 2; i++) {
    const rest = row.doc.text.slice(at + joined.length, at + width);
    const next = rest.match(
      /^[ \t]*(?:先[^。！？；\n]{0,16}(?:看|试|检查|确认)|如果|要是|但|否则|上次|只有|若|注意|不过|[^。！？；\n]{0,30}(?:照旧|不变))[^。！？；\n]*[。！？；]/u,
    )?.[0];
    if (!next) break;
    const sameRule =
      /(?:照旧|不变)/.test(next) &&
      !/(?:\d|[一二三四五六七八九十两]+[年月日场批轮期点时]|周[一二三四五六日天末]|另[一外]|改为|取消)/.test(
        next,
      );
    if (row.scope && !sameRule && !row.scope(joined + next).length) break;
    joined += next;
  }
  return joined;
}

function extendQuote(
  row: Candidate,
  plan: QueryPlan,
  best: string,
  position: number,
  width: number,
  { prose, narrative, reason }: { prose: boolean; narrative: boolean; reason: boolean },
) {
  const { q: query, phrases, wants } = plan;
  // A quantitative statement often depends on a count, duration or
  // condition in the preceding sentence. Keep the original offsets, and
  // never expand across a heading, unrelated paragraph or notice boundary.
  if (narrative && position >= 0 && best.length < width) {
    const left = Math.max(0, position + best.length - width);
    const before = row.doc.text.slice(left, position);
    const prior = before.match(/[^。！？；\n]+[。！？；][ \t]*$/u)?.[0];
    if (prior && (before.length > prior.length || !left) && !/^\s*#/u.test(prior)) {
      const prev = normalize(prior),
        current = normalize(best);
      const fills =
        wants.some((test) => !test.test(current) && test.test(prev)) ||
        [...row.focus].some((t) => !t.pattern.test(current) && t.pattern.test(prev));
      if (fills || (plan.item && phraseHits(phrases, prev)) || /[「“‘][^」”’]*$/u.test(prior)) {
        best = prior + best;
        position -= prior.length;
      }
    }
  }
  // Keep the contiguous example or qualification after the winning sentence
  // when it supplies a missing concept. Never splice unrelated text together.
  if (
    (prose || narrative || row.scope) &&
    position >= 0 &&
    /[。！？；]$/u.test(best) &&
    best.length < width
  ) {
    const rest = row.doc.text.slice(position + best.length, position + width);
    const extra = rest.match(/^\s*[^。！？；\n]+[。！？；]/u)?.[0];
    if (
      extra &&
      !/^\s*\n\s*\n/u.test(extra) &&
      !/^\s*(?:#{1,6}\s|[一二三四五六七八九十]+、)/u.test(extra)
    ) {
      const a = normalize(best),
        b = normalize(extra);
      // Both sentences must still agree on every scoped field. Another
      // date or a different measured group invalidates a joined quotation.
      const quote = best + extra;
      const fillsGap = [...row.focus].some((t) => !t.pattern.test(a) && t.pattern.test(b));
      const followUp =
        prose &&
        /用什么|怎样|如何|为什么/.test(query) &&
        (a.at(-2) === b[0] || /^(?:该|这|随后|然后|再|接着|此时|其中|还|并|它|其|因此)/.test(b));
      const related =
        narrative &&
        !/\n/u.test(extra) &&
        (reason || phraseHits(phrases, b) > 0 || /[「“‘][^」”’]*$/u.test(best));
      if ((fillsGap || followUp || related) && (!row.scope || row.scope(quote).length))
        return quote;
    }
  }
  return best;
}

// Fallback for a single short record with one complete sentence per
// requested condition. Never join non-contiguous observations, repeated
// sites, different paragraphs or excerpts beyond the same quote budget.
export function singleRecord(rows: Candidate[], count: number): Candidate[] {
  for (const row of rows) {
    if (!row.scope || row.groups.size !== count) continue;
    const sequence: { index: number; offset: number; end: number }[] = [];
    for (const span of sentences(row.doc.text, citationWidth)) {
      const matches = row.scope(span.value);
      if (
        matches.length === count &&
        calendarEntries(calendar(span.value)).length === count &&
        matches.every((m) => m.site === undefined) &&
        new Set(matches.map((m) => m.index)).size === count
      )
        return [{ ...row, jointQuote: span.value }];
      const last = sequence.at(-1);
      if (
        last &&
        (last.end > span.offset || !/^[ \t]*$/u.test(row.doc.text.slice(last.end, span.offset)))
      )
        sequence.length = 0;
      if (matches.length !== 1 || matches[0].site !== undefined) {
        sequence.length = 0;
        continue;
      }
      const end = span.offset + span.value.length;
      sequence.push({ index: matches[0].index, offset: span.offset, end });
      if (sequence.length > count) sequence.shift();
      if (
        sequence.length === count &&
        end - sequence[0].offset <= citationWidth &&
        new Set(sequence.map((s) => s.index)).size === count
      )
        return [{ ...row, jointQuote: row.doc.text.slice(sequence[0].offset, end) }];
    }
  }
  return [];
}

export function result(row: Candidate, plan: QueryPlan, width: number): Ranked {
  return {
    sourceId: row.doc.id,
    hits: row.matched.size,
    score: row.score,
    snippet: row.jointQuote ?? passage(row, plan, width),
  };
}
