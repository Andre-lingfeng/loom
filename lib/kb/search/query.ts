import { phraseFeatures } from "./proximity.ts";
import { calendar, scopeFor } from "../scope.ts";
import { termsFor, type Term } from "../retrieval-terms.ts";
const compare =
  /分别|分开|各有|同时成立|另一(?:篇|项|个)|相比|比较|是否保留|理由保留|对比|相互|一致吗|相反|取舍|差异|区别|还是|替代|取代|互补|对照看|不同|各自|不再需要|还需不需要|还需要|还要不要|有必要|怎么选|如何选|代替|替换|能否省去|[和与跟].{1,30}(?:谁|哪个|哪种|哪一个)更|\bvs\b/;
const numericQuestion =
  /多少|几[年天份个家人项]|效果|影响|结论|证据|样本|反例|反证|反方|比例|预测|预估|预期|实测|增幅|降幅|变化|时间|多久|多长|多大/;
export const core = (t: Term) => t.kind !== "soft" && t.kind !== "metric";

// 仅对问答使用：问题明确要求某个量时，不能拿只有主题名的段落充数。
const measurements: [RegExp, RegExp][] = [
  [/多少克|几克/, /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*(?:克|g\b)/],
  [/多少天|几天/, /(?:\d+|[一二三四五六七八九十百两半]+)\s*(?:个工作日|天)/],
  [/多少(?:个)?分钟|几分钟/, /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*分钟/],
  [/多少(?:个)?小时|几小时/, /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*小时/],
  [
    /多少(?:公)?斤|多少千克/,
    /(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*(?:公斤|千克|斤|kg)/,
  ],
  [/百分之几|多少个百分点/, /\d+(?:\.\d+)?\s*(?:%|个百分点)|百分之[零一二三四五六七八九十百两\d]/],
  [
    /多少人|几个?人|多少位|多少名|几位|多少个?(?:参与者|开发者|成员)/,
    /\d+\s*(?:名|人|位)|[一二三四五六七八九十百千万两]+(?:人|名|位)/,
  ],
];
const facets: [RegExp, RegExp][] = [
  [/品牌|牌子|厂牌/, /品牌|牌子|厂牌/],
  [/成本|花费/, /成本|花费|费用|\d+\s*(?:元|美元)|免费|价格/],
  [
    /多少钱|多少元|价格|月费|费用|收费|计费|报价|定价|资费|售价|价钱|贵不贵|月租|订阅费/,
    /价格|成本为|月费|资费|免费|收费|定价|报价|费用|售价|付费|计费|[$¥€]|\d\s*(?:元|美元)/,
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

export function parseQuestion(query: string, answering = true) {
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
  const units = measurements
    .filter(([request]) => request.test(q))
    .map(([, expectation]) => expectation);
  const scope = scopeFor(q, answering ? { anchors, units } : undefined);
  const phrases = phraseFeatures(q);
  const multiple =
    /哪(?:家|个|种|一项)[^？。]{1,28}哪(?:家|个|种|一项)|两(?:篇|份|条)(?:笔记|材料|记录|报告|文章)?|几篇|多(?:份|篇)材料|哪些(?:笔记|文章)/.test(
      q,
    );
  const comparing =
    multiple ||
    (scope?.count ?? 0) > 1 ||
    compare.test(q) ||
    (subjects > 1 && /和|与|、|以及|跟|各自|分别|&/.test(q));
  const multiPart = comparing || (names.length >= 2 && /另一|两(?:次|者|项|篇)/.test(q));
  const numeric = metrics || numericQuestion.test(q);
  const wants = [
    ...units,
    ...facets.filter(([request]) => request.test(q)).map(([, expectation]) => expectation),
  ];
  return {
    q,
    terms,
    anchors,
    names,
    metrics,
    entities,
    subjects,
    scope,
    comparing,
    phrases,
    multiple,
    multiPart,
    numeric,
    wants,
    approx,
    percent,
  };
}
export type QueryPlan = ReturnType<typeof parseQuestion>;
