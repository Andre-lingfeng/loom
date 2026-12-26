import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuery } from "./answer.ts";
import { rank } from "./text.ts";
import { seedSources } from "./seed.ts";
import type { Source } from "./types.ts";

const question = "AI 编程到底能不能提高效率？";
const doc = (id: string, title: string, text: string, overrides: Partial<Source> = {}): Source => ({
  id,
  title,
  text,
  kind: "text",
  createdAt: 0,
  openedAt: 0,
  tags: [],
  summary: "",
  ...overrides,
});
const cite = (q: string, docs: Source[] = seedSources()) =>
  answerQuery(q, docs)
    .citations.map((c) => c.sourceId)
    .sort();

test("问题原样回归：库内排名和最终引文均有两项研究，摘录呈现两种实测结果", () => {
  const docs = seedSources();
  assert.deepEqual(
    rank(question, docs)
      .slice(0, 2)
      .map((r) => r.sourceId)
      .sort(),
    ["s7", "s8"],
  );
  const answer = answerQuery(question, docs);
  assert.deepEqual(cite(question), ["s7", "s8"]);
  assert.match(answer.citations.find((c) => c.sourceId === "s7")!.snippet, /耗时缩短约 55\.8%/);
  assert.match(answer.citations.find((c) => c.sourceId === "s8")!.snippet, /实测.*增加了 19%/);
  assert.doesNotMatch(answer.text, /已由你保留双方/);
  assert.deepEqual(
    answer.citations.map((c) => c.index),
    [1, 2],
  );
  for (const c of answer.citations)
    assert.ok(docs.find((d) => d.id === c.sourceId)!.text.includes(c.snippet));
});

test("改 ID、倒序、去标签和摘要，不依赖示例数据定位", () => {
  const docs = seedSources()
    .map((d, i) => doc("record-" + i, d.title, d.text))
    .reverse();
  for (const q of [
    "ＡＩ 輔助編程能節省時間嗎？",
    "写代码开智能助手会更快吗",
    "人工智能真的能帮程序员提效吗",
    "AI coding productivity",
  ]) {
    assert.deepEqual(cite(q, docs), ["record-6", "record-7"], q);
  }
});

test("限定到具体实验时，不把别的文章顺带提及的专名当成该实验", () => {
  assert.deepEqual(cite("METR 发现了什么？"), ["s8"]);
  assert.deepEqual(cite("Copilot 的受控实验用哪种语言？"), ["s7"]);
  assert.deepEqual(cite("为什么 METR 与 Copilot 结论不同？"), ["s7", "s8"]);
  assert.match(answerQuery("METR 一共有多少人？", seedSources()).text, /16 位/);
  assert.match(answerQuery("Copilot 的提效是多少？", seedSources()).text, /耗时缩短约 55\.8%/);
});

test("不同主题比较保留各自主文；单个主题问细节时不引入泛匹配", () => {
  assert.deepEqual(cite("MCP 与 RAG 各自解决什么问题？"), ["s2", "s3"]);
  assert.deepEqual(cite("RAG 和长上下文怎么选？"), ["s3", "s4", "s5"]);
  assert.deepEqual(cite("RAG 的两种记忆分别是什么？"), ["s3"]);
  assert.deepEqual(cite("检索练习为什么比重读有效？"), ["s6"]);
  assert.deepEqual(cite("模型上下文协议是什么？"), ["s2"]);
});

test("未知主题、仅问句骨架、缺失维度和未知实体应拒答，而不是用第一条兜底", () => {
  for (const q of [
    "",
    "？？？",
    "研究发现是什么",
    "用 AI 画图能不能提高效率？",
    "MCP 需要多少显存？",
    "Copilot 的订阅费是多少？",
    "AI 编程提高代码安全性吗？",
    "不存在的工具 Xyzzy 可以提高编程效率吗？",
  ]) {
    assert.deepEqual(answerQuery(q, seedSources()), { text: "", citations: [], empty: true }, q);
  }
  // The revised public summary provides the sample size. Keep testing
  // abstention on an excerpt that does not disclose participant numbers.
  assert.deepEqual(
    cite("Copilot 招了多少人？", [doc("x", "Copilot 研究", "参与者完成同一项编程任务。")]),
    [],
  );
  assert.match(answerQuery("Copilot 招了多少人？", seedSources()).text, /95 名开发者/);
  assert.deepEqual(rank(question, []), []);
});

test("英文整词、全角、小数和百分号边界；用户标点不是正则", () => {
  const docs = [
    doc("one", "SDK", "SDK 测试降低 5% 的开销。"),
    doc("two", "MySDK", "MySDK 测试降低了 15% 和 1.5% 的开销。"),
  ];
  assert.deepEqual(cite("ＳＤＫ", docs), ["one"]);
  assert.deepEqual(cite("5％", docs), ["one"]);
  assert.deepEqual(cite("1.5%", docs), ["two"]);
  assert.deepEqual(rank("AI", [doc("mail", "mail", "email 说明")]), []);
  assert.deepEqual(cite("[SDK](.*)?", docs), ["one"]);
});

test("多个同向候选不能挤掉另一方向，也不召回午睡和无 AI 的材料", () => {
  const docs = [
    doc("A", "AI 编程效率", "AI 编程让效率提高了 8%。"),
    doc("B", "AI 编程效率二", "AI 编程让效率提高了 9%。"),
    doc("C", "AI 编程效率三", "AI 编程让效率提高了 10%。"),
    doc("D", "维护日志", "开发者使用人工智能，实测完成任务时间增加了 11%。"),
    doc("E", "午睡改善效率", "午睡提升了效率。"),
    doc("F", "程序员工作效率", "程序员午睡后效率提高。"),
  ];
  const ids = cite(question, docs);
  assert.ok(ids.includes("D"));
  assert.ok(ids.some((id) => ["A", "B", "C"].includes(id)));
  assert.ok(!ids.includes("E") && !ids.includes("F"));
  assert.equal(ids.length, 3);
});

test("已登记的分歧只提示一次；不会拉入不相关、已取代或已合并条目", () => {
  const docs = [
    doc("a", "开窗通风", "开窗通风减少卧室异味。", { disputesWith: ["b", "c", "d", "e"] }),
    doc("b", "另一项开窗通风试验", "开窗通风加大噪音。", { disputesWith: ["a"] }),
    doc("c", "烘焙", "烤面包。"),
    doc("d", "开窗通风", "开窗通风记录一。", { absorbedBy: "a" }),
    doc("e", "开窗通风", "开窗通风记录二。", { supersededBy: "b" }),
  ];
  const result = answerQuery("开窗通风", docs);
  assert.deepEqual(cite("开窗通风", docs), ["a", "b"]);
  assert.equal(result.text.match(/↔/g)?.length, 1);
  assert.deepEqual(cite("开窗通风", docs.slice(-2)), []);
});

test("同文不同 ID 去重，调用不修改原数据", () => {
  const docs = [doc("a", "甜菜", "播种甜菜"), doc("b", "甜菜", "播种甜菜")];
  const snapshot = structuredClone(docs);
  assert.equal(cite("甜菜", docs).length, 1);
  assert.deepEqual(docs, snapshot);
});

test("超长单句的归一化下标不会造成错引，截断不拆代理对", () => {
  const text = "🍋".repeat(260) + " ".repeat(300) + "［Ｎｅｅｄｌｅ］ 记录" + "🧵".repeat(240);
  const docs = [doc("mark", "长记录", text)];
  const snippet = answerQuery("needle", docs).citations[0].snippet;
  assert.ok(snippet.includes("Ｎｅｅｄｌｅ") && text.includes(snippet));
  assert.ok(snippet.length <= 120);
  assert.doesNotMatch(snippet, /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
});

test("rank 返回稳定的分数、正的去重概念计数及无空白问答兜底", () => {
  const docs = [
    doc("a", "开发者日志", "编程时使用 AI 写代码，效率提高了。"),
    doc("b", "空资料", " "),
  ];
  const first = rank("写代码 编程 开发者", docs);
  assert.equal(first.length, 1);
  assert.equal(first[0].hits, 1);
  assert.ok(Number.isFinite(first[0].score) && first[0].score > 0);
  assert.equal(cite("空资料", docs).length, 0);
});

test("同一链接的跟踪参数不构成第二份证据，不同业务参数要保留", () => {
  const docs = [
    doc("p", "岸线测量", "岸线测量样本共 6 人。", {
      url: "https://example.org/s?id=1&utm_source=mail#p1",
    }),
    doc("q", "岸线测量", "岸线测量样本为 6 人。", { url: "https://example.org/s?id=1#p3" }),
    doc("r", "岸线测量", "岸线测量样本共 8 人。", { url: "https://example.org/s?id=2" }),
  ];
  const ids = cite("岸线测量", docs);
  assert.equal(ids.length, 2);
  assert.ok(ids.includes("r"));
});

test("非示例素材中仅匹配名称不回答缺失的量，具备原文可恢复", () => {
  const docs = [doc("z", "Orchid 试点", "Orchid 试点将配备专业人员。")];
  assert.deepEqual(cite("Orchid 试点预算费用是多少？", docs), []);
  assert.deepEqual(
    cite("Orchid 试点费用是多少？", [{ ...docs[0], text: "Orchid 试点费用为 350 元。" }]),
    ["z"],
  );
});

test("问设计时优先摘取试验分组，问发表时间时保留出处", () => {
  const docs = [
    doc(
      "local",
      "Zephyr 研究",
      "《Zephyr 研究》由研究员于 2022 年 8 月发表。\n\n实验设计为两个小组随机轮换，每周记录风速。\n\n最终结果是变化了 15%。",
    ),
  ];
  assert.match(answerQuery("Zephyr 是怎么分组的？", docs).citations[0].snippet, /随机轮换/);
  assert.match(answerQuery("Zephyr 研究是哪年发表的？", docs).citations[0].snippet, /2022/);
});
