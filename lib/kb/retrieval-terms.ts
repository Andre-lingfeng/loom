/** 本地检索的词项；与图谱二元组、缺口检测的严格短语分离。 */
export type TermKind = "name" | "topic" | "word" | "metric" | "soft";
export interface Term {
  raw: string;
  kind: TermKind;
  pattern: RegExp;
  weight: number;
}

export const normalize = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();

// 每组只投一票。近义表达用于候选召回，不代表逻辑等价。
// 名称只收全称和缩写；不把厂商、人名、标题、年份或素材编号写成跳转规则。
const vocabulary: [TermKind, string][] = [
  ["soft", "ai|人工智能|智能助手|人工智慧|artificial intelligence"],
  [
    "topic",
    "编程|代码库|软件工程师|开发工程师|软件工程|开源开发|程序设计|写码|写代码|写程序|敲代码|撸代码|代码编写|代码生成|编码任务|软件开发|开发软件|程序开发|代码开发|开发者|开发人员|程序员|代码助手|码农|编写程序|编写代码|程式設計|寫程式|写程式|編程|開發者|程式設計師|software development|developer|developers|coding|programming|programmer|programmers",
  ],
  [
    "metric",
    "效率|提高效率|高效|提效|生产率|产出效率|生产力|节约时间|节约工时|省力|节约用时|花更多时间|多花时间|工作量|提升产出|节约人力|降低工时|快多少|慢多少|节省时间|省时间|省时|耗时|用时|耗费时间|所需时间|工时|完成时间|任务时间|少花时间|时长|速度|更快|更慢|变快|变慢|快了|慢了|拖慢|提速|加速|减速|省工|節省時間|生產力|耗時|productivity|efficiency|faster|slower|speedup|completion time",
  ],
  ["topic", "企业|公司|企业级|企業|enterprise"],
  ["topic", "试点|试行|试用项目|試點|pilot|pilots"],
  ["topic", "损益|盈利|经济效益|收入增长|投资回报|回报|回本|赚钱|回報|roi"],
  ["topic", "失败率|失败比例|失败占比|失敗率"],
  ["topic", "开源|開源|open source|open-source"],
  ["topic", "规范|接入规范|接口标准|技术规范|开放标准|specification"],
  ["topic", "接入|连接到|接到|接通|对接|接工具|互联|互通|连通|connect"],
  ["topic", "索引|外部索引|向量索引|向量库|向量数据库|vector index"],
  ["topic", "视频|录像|视频文件|video"],

  ["topic", "遗留系统|老系统|legacy system"],
  ["topic", "百科|维基百科|wikipedia"],
  ["topic", "数据源|資料來源|数据所在系统|data source|data sources"],
  ["topic", "协议|协议标准|協議|protocol"],
  ["name", "模型上下文协议|模型上下文協定|模型上下文協議|mcp|model context protocol"],
  [
    "name",
    "检索增强生成|检索增强式生成|檢索增強生成|rag|retrieval-augmented generation|retrieval augmented generation",
  ],
  [
    "topic",
    "长上下文|长文本|长文档|长输入|长文章|整份文件|全文输入|超长输入|整本|长文|长材料|超长文字|长序列|长窗口|整本书|長上下文|長文本|長文件|long context|long contexts|long-context",
  ],
  ["topic", "中间|中部|中段|居中|当中|中間|middle"],
  ["topic", "位置|摆放位置|信息位置|所在位置"],
  ["topic", "多模态|多模態|multimodal"],
  [
    "topic",
    "检索练习|提取练习|主动回忆|主动检索|回忆练习|自测|闭卷回忆|以测代学|檢索練習|retrieval practice|test-enhanced learning",
  ],
  ["topic", "反复阅读|重复阅读|翻来覆去看|重看|重读|反复看|反复读|重複閱讀|rereading"],
  [
    "topic",
    "检索|搜索|查找|定位文档|找不到|没找到|搜不到|查不到|查资料|搜资料|挑选段落|相关段落|检索器|檢索|搜尋|retrieval",
  ],
  ["topic", "知识管理|知识库管理|知識管理|knowledge management"],
  ["topic", "音乐|作曲|樂曲|音乐创作|音乐制作|music"],
  ["topic", "长期记忆|长期保持|长期记住|记得住|長期記憶"],
  ["soft", "预测|预估|预期|预测值|预计|預測|forecast"],
  ["soft", "实测|实测结果|实际结果|真实结果|實測"],
  ["topic", "受控实验|随机对照|对照实验|随机试验|对照试验|rct"],
  [
    "topic",
    "价格|报价|标价|单价|定价|售价|价钱|付费|收费|月费|费用|多少钱|多少元|订阅费|计费|价格表|price|pricing",
  ],
  ["topic", "token|tokens|词元|令牌"],
];

const stop = new Set(
  (
    "那个 这个 我们 你们 他们 到底 究竟 到底是 到底能 中的 的是 同一 有人 有没有 之前 已经 那篇 完成 一个 两个 同时 真的 其实 现在 当时 比如 这么 那么 " +
    "多少 几个 如何 为什么 怎么 怎么样 怎么办 怎样 哪些 哪个 哪种 哪一 什么 啥意思 多少人 谁的 是谁 " +
    "能否 不能 能不能 可不可以 是不是 是否 有没有 应该 有哪些 哪儿 它们 自己 这些 那些 哪一项 " +
    "使用 采用 利用 应用 辅助 支持 帮助 帮忙 借助 总结 请问 介绍 简述 解释 说明 提供 整理 根据 " +
    "可以 一下 一些 一个 一种 需要 相关 这里 主要 具体 大概 可能 发现 研究 论文 报告 文献 材料 素材 " +
    "有关 表明 结论 证据 结果 实验 试验 问题 有效 好不好 作用 影响 带来 比较 差异 区别 区分 " +
    "相比 对比 不同 相同 分别 相反 真实 一样 变化 替代 取代 直接 提高 提升 增加 减少 下降 一般 " +
    "总共 之间 以及 但是 因为 所以 假如 特别 还有 还是 非常 大家 你能 如果 关于 一篇 没有 各自 一致 相互 证明 这项 说说 有何 要用 值得 做到 会不会 有无 " +
    "is are the what how can i does have has did do with to by or of in for vs and improve improved impact affect assisted help on will 进行 哪年 哪月"
  ).split(/\s+/),
);

const weak = new Set(
  (
    "时间 任务 工具 团队 方法 场景 标准 技术 模型 系统 数据 用户 内容 项目 开发 过程 机器 " +
    "信息 方案 能力 资料 情况 观点 领域 表现 反而 工作 集成 公开 开始 生成 助手 实际 测试 数据量 " +
    "agent agents genai llm llms model models experiment experiments study studies tools tool"
  ).split(/\s+/),
);

const aliases = new Map<string, { kind: TermKind; forms: string[] }>();
for (const [kind, group] of vocabulary) {
  const forms = group.split("|");
  for (const form of forms) aliases.set(form, { kind, forms });
}

// 英文必须整词匹配，避免 AI 命中 mail、协议名命中更长的标识符；小数不拆开。
// 不把用户输入当正则执行。
function literal(token: string): string {
  // “检索练习”作为复合词单独处理，避免和检索系统混淆。
  if (token === "检索") return "检索(?!练习)";
  const escaped = token.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  if (/^\d/.test(token)) return "(?<![\\d.])" + escaped + "(?!\\d|\\.\\d)";
  return /^[a-z]/.test(token) ? "(?<![a-z0-9_])" + escaped + "(?![a-z0-9_])" : escaped;
}

const splitTokens = new RegExp(
  [...aliases.keys()]
    .sort((a, b) => b.length - a.length)
    .map(literal)
    .join("|") + "|[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*|\\d+(?:\\.\\d+)*%?",
  "gu",
);

const segmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("zh", { granularity: "word" })
    : undefined;
const boundary =
  /^[的和与吗呢为是或要让把了在给比于跟也而能会可到你我他有几该对用还真就更里上中下做以好较只去都哪等这那得怎啊请么]$/u;
const weights: Record<TermKind, number> = { name: 2, topic: 1.3, word: 1, metric: 0.8, soft: 0.23 };

// 只分词短查询。旧环境缺少 Intl.Segmenter 时按虚词边界保留整段，不做裸二字前缀回退。
export function termsFor(query: string): Term[] {
  const terms = new Map<string, Term>();
  const add = (raw: string) => {
    if (terms.size >= 24 || stop.has(raw) || (raw.length < 2 && !/^\d/.test(raw))) return;
    const group = aliases.get(raw);
    const kind = group?.kind ?? (weak.has(raw) ? "soft" : /^[a-z0-9]/.test(raw) ? "name" : "word");
    const forms = group?.forms ?? [raw];
    if (terms.has(forms[0])) return;
    terms.set(forms[0], {
      raw,
      kind,
      weight: weights[kind],
      pattern: new RegExp(forms.map(literal).join("|"), "u"),
    });
  };
  const segment = (chunk: string) => {
    for (const run of chunk.match(/\p{Script=Han}+/gu) ?? []) {
      if (segmenter) {
        // ICU 有时把专名或动宾词全拆成单字。仅合并相邻的实字，不跨虚词拼接。
        let pending = "";
        for (const { segment: token } of segmenter.segment(run)) {
          if (token.length === 1 && !boundary.test(token)) {
            pending += token;
          } else {
            if (pending) add(pending);
            pending = "";
            add(token);
          }
        }
        if (pending) add(pending);
      } else {
        for (const word of run.split(/[的和与吗呢为是或要让把了在给]/u)) add(word);
      }
    }
  };

  let next = 0;
  for (const match of query.matchAll(splitTokens)) {
    if (terms.size >= 24) break;
    segment(query.slice(next, match.index));
    add(match[0]);
    next = match.index! + match[0].length;
  }
  if (terms.size < 24) segment(query.slice(next));
  return [...terms.values()];
}
