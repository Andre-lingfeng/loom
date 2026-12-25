import { normalize } from "../retrieval-terms.ts";
import type { Candidate, Ranked } from "./types.ts";
import type { QueryPlan } from "./query.ts";
const quantitative = /\d+(?:\.\d+)?\s*(?:%|倍|分钟|小时|秒|人|位|个|件|元|天|万|亿)/;
const outcome = /实测|观察到|实际|发现|结果|表明|导致|反而|结论|影响|证明/;
// 在原文上切有重叠的窗口。NFKC 与空白折叠会改变下标，归一化后的下标不能用来截原文。
export function* windows(text: string, width: number) {
  for (const sentence of text.split(/(?<=[。！？；\n])/u)) {
    const s = sentence.trim();
    if (!s) continue;
    const end = Math.max(0, s.length - width);
    for (let start = 0; ; start = Math.min(end, start + Math.floor(width / 2))) {
      const from = start + Number(/[\uDC00-\uDFFF]/.test(s[start]));
      const to = start + width - Number(/[\uD800-\uDBFF]/.test(s[start + width - 1]));
      const value = s.slice(from, to).trim();
      if (value) yield value;
      if (start === end) break;
    }
  }
}

// 评分与展示分离：引用一定是原文里的连续片段，不能把同义词当成原话。
function passage(
  row: Candidate,
  numeric: boolean,
  width: number,
  wants: RegExp[],
  query: string,
): string {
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
  let best = "";
  let bestScore = -1;
  const namesInTitle = new Set(
    [...row.matched].filter(
      (t) => t.kind === "name" && !/^\d/.test(t.raw) && t.pattern.test(row.title),
    ),
  );
  for (const raw of windows(row.doc.text, width)) {
    if (row.scope && !row.scope(raw).length) continue;
    const s = normalize(raw);
    let score = 0;
    for (const t of row.matched) {
      const hit = t.pattern.exec(s);
      if (!hit) continue;
      // 标题已说明对象，片段更应突出被问到的细节。
      const repeated = namesInTitle.has(t) && (numeric || row.matched.size > 1);
      score += t.weight * (hit[0] === t.raw ? 1 : 0.8) * (repeated ? 0.35 : 1);
    }
    for (const expectation of wants) if (expectation.test(s)) score += 4;
    if (numeric && quantitative.test(s)) score += 1.2;
    if (outcome.test(s)) score += numeric ? 1.5 : 0.35;
    // Prefer evidence about the requested aspect over bibliographic metadata
    // or a passing product mention. These are ranking cues, not truth labels.
    if (!bibliographic && /(?:等人|《.{8,}》).{0,45}(?:提交|发表|修订|接收)/u.test(s)) score -= 2.5;
    if (combining && /随机|任务是|对照试验/.test(s)) score += 8;
    if (design && /随机|任务[是为]|实验设计|研究方法|问卷|访谈|样本|参与者|招募|设计了/.test(s))
      score += 3;
    if (reason && /原因|解释|归因|障碍|瓶颈|问题在于|主要是因为/.test(s)) score += 3.2;
    if (mechanism && /方案|做法|定义|定位是|旨在|原理|用于|先.{1,18}再/.test(s)) score += 2;
    if (score > bestScore) {
      best = raw;
      bestScore = score;
    }
  }
  return best;
}

export function result(row: Candidate, plan: QueryPlan, width: number): Ranked {
  const { q, numeric, wants } = plan;
  return {
    sourceId: row.doc.id,
    hits: row.matched.size,
    score: row.score,
    snippet: passage(row, numeric, width, wants, q),
  };
}
