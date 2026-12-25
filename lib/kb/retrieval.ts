import { calendar, scopeFor } from "./scope.ts";
import { canonicalUrl } from "./source-url.ts";
import { normalize, termsFor } from "./retrieval-terms.ts";
import type { Term } from "./retrieval-terms.ts";
import type { Source } from "./types";

type Document = Pick<Source, "id" | "title" | "text">;

export interface Ranked {
  sourceId: string;
  score: number;
  /** 命中的不同查询概念数；同一概念的多个变体只计一次。 */
  hits: number;
  snippet: string;
}

type Candidate = {
  doc: Document;
  title: string;
  body: string;
  scope?: (text: string) => number[];
  groups: Set<number>;
  matched: Set<Term>;
  focus: Set<Term>;
  score: number;
};

const compare =
  /分别|分开|各有|同时成立|另一(?:篇|项|个)|相比|比较|是否保留|理由保留|对比|相互|一致吗|相反|取舍|差异|区别|还是|替代|取代|互补|对照看|不同|各自|不再需要|还需不需要|还需要|还要不要|有必要|怎么选|如何选|代替|替换|能否省去|[和与跟].{1,30}(?:谁|哪个|哪种|哪一个)更|\bvs\b/;
const quantitative = /\d+(?:\.\d+)?\s*(?:%|倍|分钟|小时|秒|人|位|个|件|元|天|万|亿)/;
const outcome = /实测|观察到|实际|发现|结果|表明|导致|反而|结论|影响|证明/;
const numericQuestion =
  /多少|几[年天份个家人项]|效果|影响|结论|证据|样本|反例|反证|反方|比例|预测|预估|预期|实测|增幅|降幅|变化|时间|多久|多长|多大/;
const core = (t: Term) => t.kind !== "soft" && t.kind !== "metric";

// 仅对问答使用：问题明确要求某个量时，不能拿只有主题名的段落充数。
const facets: [RegExp, RegExp][] = [
  [/品牌|牌子|厂牌/, /品牌|牌子|厂牌/],
  [/成本|花费/, /成本|花费|费用|\d+\s*(?:元|美元)|免费|价格/],
  [
    /多少钱|多少元|价格|月费|费用|收费|计费|报价|定价|资费|售价|价钱|贵不贵|月租|订阅费/,
    /价格|成本为|月费|资费|免费|收费|定价|报价|费用|售价|付费|计费|[$¥€]|\d\s*(?:元|美元)/,
  ],
  [
    /多少人|几个?人|多少位|多少名|几位|多少个?参与者|多少个?开发者/,
    /\d+\s*(?:名|人|位)|[一二三四五六七八九十百千万两]+(?:人|名|位)/,
  ],
  [/哪年|哪一年|发表日期|发布日期|提交日期|几月/, /(?:19|20)\d\d年?|\d{1,2}月/],
  [
    /何时|什么时候/,
    /(?:19|20)\d\d年?|\d{1,2}月|周[一二三四五六日天末]|星期|工作日|\d{1,2}:\d\d|[一二三四五六七八九十两\d]点/,
  ],
  [/漏洞|安全性|安全隐患|信息安全/, /漏洞|安全|风险|攻击/],
  [/缺陷|错误率|bug\b/, /缺陷|错误率|出错|故障率|\bbugs?\b/],
  [/怎么分组|如何分组|如何随机|按什么.{0,8}随机|抽签/, /分组|随机|抽签|对照组|实验组|试验组/],
  [
    /怎么评|如何评|评测方法|评价指标/,
    /指标|测量|实验|测验|测试|准确率|精度|召回率|结果|得分|任务|分数|效果/,
  ],
  [/复杂度/, /复杂度|\bo\s*\(/],
  [/显存|内存|硬件配置/, /显存|内存|硬件配置|\d\s*[gmk]b\b/],
  [/年龄|岁数|多大年纪/, /年龄|岁数|\d+\s*岁/],
  [/国籍|哪些国家|哪个国家|哪个地区|来自哪/, /国籍|地区|来自|国家|国别/],
  [/代码质量|可靠性指标|维护成本/, /代码质量|可靠性指标|维护成本|缺陷率/],
  [/星标数|多少星|多少个?star\b/, /星标|收藏数|\d+[k万]?\s*stars?\b|\d+\s*星/],
  [/签字|审批|签的字|签署|批了|账号数|席位数/, /签字|批准|审批|签署|账号|席位/],
  [/许可证|授权条款|版权条款/, /许可证|授权条款|版权条款|licen[cs]e\b/],
];

function candidates(query: string, docs: Document[], answering: boolean) {
  const q = calendar(query.slice(0, 512));
  // “公司把…接到…” describes an actor, not a request for business metrics.
  const search = /模型|上下文/.test(q) ? q.replace(/全文(?!输入)/g, "全文输入") : q;
  const terms = termsFor(search).filter(
    (t) =>
      t.raw !== "人的" &&
      !(/^(公司|企业)$/.test(t.raw) && /(?:公司|企业)(?:把|将|想把|需要把)/.test(q)),
  );
  const approx = q.match(/([一二两三四五六七八九])成(多|左右|上下)?(?!本|功|果|就|绩|员|立|熟)/);
  const percent = approx
    ? "一二三四五六七八九".indexOf(approx[1].replace("两", "二")) * 10 + 10
    : 0;
  const anchors = terms.filter(core);
  const names = anchors.filter((t) => t.kind === "name");
  const metrics = terms.some((t) => t.kind === "metric");
  const entities = names.filter((t) => !/^\d/.test(t.raw));
  const subjects = entities.length + anchors.filter((t) => t.kind === "topic").length;
  const scope = scopeFor(q);
  const comparing =
    (scope?.count ?? 0) > 1 ||
    compare.test(q) ||
    (subjects > 1 && /和|与|、|以及|跟|各自|分别|&/.test(q));
  const multiPart = comparing || (names.length >= 2 && /另一|两(?:次|者|项|篇)/.test(q));
  const numeric = metrics || numericQuestion.test(q);
  const wants = facets.filter(([request]) => request.test(q)).map(([, expectation]) => expectation);
  const empty = {
    groupCount: scope?.count,
    rows: [] as Candidate[],
    comparing,
    numeric,
    metrics,
    wants,
  };
  if (!terms.length || !docs.length) return empty;
  const ai = terms.find((t) => t.kind === "soft" && t.pattern.test("ai"));
  if (answering && !anchors.length && !(ai && metrics)) return empty;

  const lengths = docs.map((d) => d.text.length);
  const avg = Math.max(1, lengths.reduce((a, b) => a + b, 0) / docs.length);
  const rows: Candidate[] = docs.map((doc) => ({
    doc,
    title: normalize(doc.title),
    body: normalize(doc.text),
    scope: scope?.forTitle(doc.title),
    groups: new Set(),
    matched: new Set(),
    focus: new Set(),
    score: 0,
  }));

  // 按词项统计 DF；标题加权、正文 TF 饱和、轻量长度归一。每个概念最多数 4 次。
  const searchable = new Set<Term>();
  const titledNames = new Set<Term>();
  for (const term of terms) {
    const matched: { row: Candidate; tf: number }[] = [];
    const find = new RegExp(term.pattern.source, "gu");
    for (const row of rows) {
      let count = 0;
      let direct = false;
      find.lastIndex = 0;
      for (let i = 0; i < 4; i++) {
        const hit = find.exec(row.body);
        if (!hit) break;
        count++;
        direct ||= hit[0] === term.raw;
      }
      const title = term.pattern.exec(row.title);
      if (!title && !count) continue;
      if (title && entities.includes(term)) titledNames.add(term);
      direct ||= title?.[0] === term.raw;
      const length = 0.7 + 0.3 * (row.body.length / avg);
      const tf = (count / length + (title ? 3 : 0)) * (direct ? 1 : 0.8);
      matched.push({ row, tf });
      row.matched.add(term);
      if (core(term)) row.focus.add(term);
    }
    if (!matched.length) continue;
    searchable.add(term);
    const idf = Math.log1p((docs.length - matched.length + 0.5) / (matched.length + 0.5));
    for (const { row, tf } of matched) {
      row.score += term.weight * (0.35 + idf) * ((tf * 2.2) / (tf + 1.2));
    }
  }

  if (anchors.length && !anchors.some((t) => searchable.has(t))) return empty;
  if (answering && names.some((t) => !searchable.has(t))) return empty;

  // 跨材料比较按主题并集召回。单项问答优先该名称的主文，抑制结尾顺带提及的其它文章。
  const supported = anchors.filter((t) => searchable.has(t));
  const named = names.filter((t) => searchable.has(t));
  const topics = supported.filter((t) => t.kind === "topic");
  // “分别”也可能只问同一项研究的几个数。存在一篇覆盖所有主体的主文时，
  // 不用其他文章仅仅提到的普通词为这项研究作证。
  const primary = rows.filter(
    (r) =>
      names.length &&
      names.some((t) => t.pattern.test(r.title)) &&
      topics.every((t) => r.focus.has(t)) &&
      names.every((t) => r.focus.has(t)),
  );
  const singleStudy =
    answering &&
    primary.length === 1 &&
    titledNames.size <= 1 &&
    (!multiPart || !/相互|互补|另一|对照看/.test(q));
  const versions = names.filter((t) => /^\d+\.\d+$/.test(t.raw));
  const compareVersions = versions.length > 1 && /比|对比|相比|差距|分别/.test(q);
  const mixed = multiPart && topics.length + names.length >= 2 && !singleStudy;
  // A generic “两种 X” asks for a distinction. When a source actually
  // enumerates the alternatives, prefer it over a passing mention of one X.
  const category =
    !named.length &&
    supported.find((t) => q.includes("两种" + t.raw) || q.includes("两类" + t.raw));
  const enumerates = (row: Candidate) =>
    category &&
    row.focus.has(category) &&
    (row.body.split(category.raw, 3).length === 3 ||
      /两种|两类|分为|分别为|包括|另一种|另一类/.test(row.body));
  const pool = rows.filter((row) => {
    if (singleStudy && row !== primary[0]) return false;
    if (answering && approx && !(comparing && subjects > 1) && !row.body.includes(approx[0])) {
      const nearby = [...row.body.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].some((m) =>
        approx[2] === "多"
          ? +m[1] > percent && +m[1] < percent + 10
          : Math.abs(+m[1] - percent) <= 5,
      );
      if (!nearby) return false;
    }
    // A mention of several version numbers does not measure the difference between them.
    if (
      answering &&
      compareVersions &&
      !/[0-9]\.[0-9]+.{0,30}(?:比|对比|相比|对照|分别|优于|落后|差距|vs)/.test(row.body)
    )
      return false;
    if (!row.matched.size || (anchors.length && !row.focus.size)) return false;
    if (answering && !row.body) return false;
    if (!mixed && ai && metrics && !named.length && !row.matched.has(ai)) return false;
    if (!named.length && !comparing && topics.length && !topics.some((t) => row.focus.has(t)))
      return false;
    if (answering && mixed && row.focus.size === 1 && [...row.focus][0].kind === "word")
      return false;
    if (
      answering &&
      comparing &&
      entities.length > 1 &&
      !topics.length &&
      titledNames.size === entities.length &&
      !entities.some((t) => t.pattern.test(row.title)) &&
      entities.filter((t) => row.focus.has(t)).length < 2
    )
      return false;
    if (!comparing && named.some((t) => !row.matched.has(t))) return false;
    if (
      answering &&
      named.length &&
      !comparing &&
      named.some((t) => titledNames.has(t) && !t.pattern.test(row.title))
    )
      return false;
    if (
      (answering || ai) &&
      metrics &&
      !mixed &&
      !terms.some((t) => t.kind === "metric" && row.matched.has(t))
    )
      return false;
    if (
      answering &&
      wants.some((evidence) => !evidence.test(row.body) && !evidence.test(row.title))
    )
      return false;
    // 单个普通词与其他关键内容无交集时宁缺毋滥。
    if (
      answering &&
      !named.length &&
      !comparing &&
      row.focus.size === 1 &&
      supported.length >= 3 &&
      [...row.focus][0]?.kind === "word" &&
      ![...row.focus][0].pattern.test(row.title)
    )
      return false;
    if (row.scope) {
      for (const chunk of windows(row.doc.text, answering ? 120 : 110)) {
        for (const group of row.scope(chunk)) row.groups.add(group);
      }
      if (!row.groups.size) return false;
    }
    return true;
  });
  const classified = answering && category && pool.some(enumerates);
  const bestCoverage = pool.reduce((m, r) => Math.max(m, r.focus.size), 0);
  const ranked = pool.filter((row) => {
    if (classified && !enumerates(row)) return false;
    const coverage = row.focus.size / Math.max(1, supported.length);
    row.score *= 0.55 + 0.45 * coverage;
    return comparing || row.focus.size >= Math.ceil(bestCoverage * 0.6);
  });
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      b.focus.size - a.focus.size ||
      (a.title < b.title
        ? -1
        : a.title > b.title
          ? 1
          : a.body < b.body
            ? -1
            : a.body > b.body
              ? 1
              : 0),
  );
  return { rows: ranked, comparing, numeric, metrics, wants, groupCount: scope?.count };
}

// 在原文上切有重叠的窗口。NFKC 与空白折叠会改变下标，归一化后的下标不能用来截原文。
function* windows(text: string, width: number) {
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

function result(
  row: Candidate,
  numeric: boolean,
  width: number,
  wants: RegExp[],
  query: string,
): Ranked {
  return {
    sourceId: row.doc.id,
    hits: row.matched.size,
    score: row.score,
    snippet: passage(row, numeric, width, wants, query.slice(0, 512)),
  };
}

export function rank(query: string, docs: Document[]): Ranked[] {
  const { rows, numeric, wants } = candidates(query, docs, false);
  return rows.map((row) => result(row, numeric, 110, wants, query));
}

// 仅用于在候选中给不同方向留位置，不生成“冲突”结论。
// 方向不唯一时返回 0；实测结果与预测并列时优先实测。
function direction(row: Candidate): number {
  const observed = row.body.match(/(?:实测|实际耗时|测得)[^。；]{0,90}/)?.[0];
  const s = observed ?? row.title + " " + row.body;
  const faster =
    /(?:耗时|用时|时间|工时|时长)(?:同比|平均|明显|显著)?(?:减少|降低|缩短|下降|更短)|(?:效率|速度|生产力)(?:提高|提升|上升|更高)|变快|更快|快了|省时/.test(
      s,
    );
  const slower =
    /(?:耗时|用时|时间|工时|时长)(?:同比|平均|明显|显著)?(?:增加|上升|延长|变长|更长)|(?:效率|速度|生产力)(?:下降|降低|更低)|变慢|更慢|慢了|拖慢/.test(
      s,
    );
  return Number(faster) - Number(slower);
}

export function citationRows(query: string, sources: Source[]): Ranked[] {
  const { rows, comparing, numeric, metrics, wants, groupCount } = candidates(query, sources, true);
  if (!rows.length) return [];
  const byId = new Map(sources.map((s) => [s.id, s]));
  const selected: Candidate[] = [];
  const seenText = new Set<string>();
  const urls = new Set<string>();
  const limit = comparing && /两(?:步|项研究|篇文章|份报告|组实验)/.test(query) ? 2 : 3;
  const add = (row: Candidate) => {
    const url = canonicalUrl(byId.get(row.doc.id)?.url);
    if (url && urls.has(url)) return;
    if (!seenText.has(row.body) && !selected.some((s) => s.doc.id === row.doc.id)) {
      selected.push(row);
      seenText.add(row.body);
      if (url) urls.add(url);
    }
  };
  if (groupCount && groupCount > 1) {
    if (groupCount > 3) return [];
    for (let group = 0; group < groupCount; group++) {
      const before = selected.length;
      for (const row of rows) {
        if (row.groups.has(group)) add(row);
        if (selected.length > before) break;
      }
      if (selected.length === before) return [];
      const row = selected.at(-1)!;
      const matches = row.scope!;
      row.scope = (text) => matches(text).filter((i) => i === group);
    }
    return selected.map((row) => result(row, numeric, 120, wants, query));
  }
  add(rows[0]);

  // 比较问题让独立主题有机会进入前三；其余只保留有竞争力的候选。
  if (comparing) {
    // 另一篇综述可能提到所有名字，不能因此挤走被点名的原文。
    for (const row of rows) {
      if (selected.length >= limit) break;
      if (
        [...row.focus].some(
          (t) =>
            t.kind === "name" &&
            t.pattern.test(row.title) &&
            !selected.some((s) => t.pattern.test(s.title)),
        )
      )
        add(row);
    }
    // In descending score order, remember stronger single-subject matches
    // that include a concrete modifier. Avoid an extra scan for every title.
    const specific = new Map<Term, number>();
    // 标题直接命中的主题，不能被同时提到几个主题的综述挤掉。
    for (const row of rows) {
      if (selected.length >= limit) break;
      if (
        [...row.focus].some(
          (t) =>
            t.kind === "topic" &&
            t.pattern.test(row.title) &&
            !selected.some((s) => t.pattern.test(s.title)) &&
            (specific.get(t) ?? 0) <= row.focus.size,
        )
      )
        add(row);
      const focus = [...row.focus];
      const topics = focus.filter((t) => t.kind === "topic");
      if (topics.length === 1 && focus.some((t) => t.kind === "word")) {
        const topic = topics[0];
        if ((specific.get(topic) ?? 0) < focus.length) specific.set(topic, focus.length);
      }
    }
    for (const row of rows) {
      if (selected.length >= limit) break;
      if (
        [...row.focus].some(
          (t) =>
            !selected.some((s) => s.focus.has(t)) &&
            (t.kind !== "word" || row.focus.size > 1 || row.score >= rows[0].score * 0.35),
        )
      )
        add(row);
    }
  }
  if (metrics && !comparing && selected.length < limit) {
    // 首条也可能是中性综述。在有足够相关度的候选中各取方向最明确的一条。
    let faster: Candidate | undefined;
    let slower: Candidate | undefined;
    for (const row of rows) {
      if (row.score < rows[0].score * 0.22) break;
      const sign = direction(row);
      if (sign === 1) faster ??= row;
      if (sign === -1) slower ??= row;
      if (faster && slower) {
        if (!selected.some((s) => direction(s) === 1)) add(faster);
        if (selected.length < limit && !selected.some((s) => direction(s) === -1)) add(slower);
        break;
      }
    }
  }
  for (const row of rows) {
    if (selected.length >= limit) break;
    if (row.score >= rows[0].score * (comparing ? 0.4 : 0.42)) add(row);
  }

  // 只扩一跳，且必须仍有主题关联。保留已登记的一对，最多 4 个出处。
  for (const row of selected.slice()) {
    const links = byId.get(row.doc.id)?.disputesWith;
    if (!links?.length) continue;
    for (const other of rows) {
      if (selected.length >= 4) break;
      if (links.includes(other.doc.id)) add(other);
    }
  }
  return selected.map((row) => result(row, numeric, 120, wants, query));
}
