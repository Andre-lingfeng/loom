import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuery } from "../answer.ts";
import { suggestEvidence } from "../study.ts";
import type { Source } from "../types.ts";

function note(id: string, title: string, text: string): Source {
  return { id, title, text, kind: "text", createdAt: 0, openedAt: 0, tags: [], summary: "" };
}

function expectSources(docs: Source[], question: string, expected: Record<string, string>) {
  const expectedIds = Object.keys(expected).sort();
  for (const list of [docs, [...docs].reverse()]) {
    const { citations } = answerQuery(question, list);
    assert.deepEqual(citations.map((c) => c.sourceId).sort(), expectedIds, question);
    assert.deepEqual(suggestEvidence(question, list).sort(), expectedIds, question);
    for (const c of citations) {
      const source = docs.find((d) => d.id === c.sourceId)!;
      assert(source.text.includes(c.snippet), c.snippet);
      assert(c.snippet.includes(expected[c.sourceId]), question + " · " + c.snippet);
    }
  }
}

test("同区域、同期间区分预算与实付，否定或缺失记录不能当实付", () => {
  const docs = [
    note("p", "中区车间 · 清单", "东区车间 2024 年冬季的电线预算 350 元，尚无实付记录。"),
    note("a", "中区车间 · 结算", "东区车间 2024 年冬季的电线实付 317 元。"),
    note("b", "西区车间 · 结算", "西区车间 2024 年冬季的电线实付 402 元。"),
  ];
  expectSources(docs, "2024 年冬季东区车间电线的预算是多少元？", { p: "350" });
  expectSources(docs, "2024 年冬季东区车间的电线实际付了多少元？", { a: "317" });
  expectSources([docs[0], docs[2]], "2024 年冬季东区车间的电线实际付了多少元？", {});
  expectSources(docs, "2024 年冬季西区车间电线预算是多少？", {});
});

test("跨月比较绑定每一月的口径，不用邻近月份或金额中的同一个数字代替", () => {
  const docs = [
    note("plan", "松林餐厅 · 通知", "松林餐厅四月目标为 28 克。"),
    note("observed", "松林餐厅 · 记录", "松林餐厅 3 月实测为 31 克。"),
    note("other", "松林餐厅 · 记录", "松林餐厅 4 月实测为 30 克。"),
    note("stray", "松林餐厅 · 记录", "松林餐厅十二月实测为 2 克。"),
  ];
  expectSources(docs, "松林餐厅三月的实测值和 04 月的目标分别为多少克？", {
    observed: "31",
    plan: "28",
  });
  expectSources(docs, "松林餐厅 2 月的实测值为多少克？", {});
  expectSources(docs, "松林餐厅 4 月的实测值和三月的目标分别为多少克？", {});
  expectSources(docs, "松林餐厅12月实测多少克？", { stray: "2 克" });
});

test("同一通告有不同日期的结果时只返回对应原句", () => {
  const docs = [
    note("minutes", "夏雨餐厅 · 称量", "夏雨餐厅一月实测 62 克。夏雨餐厅十一月实测 29 克。"),
  ];
  expectSources(docs, "夏雨餐厅 01 月实测多少克？", { minutes: "62" });
  expectSources(docs, "夏雨餐厅 11 月实测多少克？", { minutes: "29" });
  expectSources(docs, "索桥餐厅 1 月实测多少克？", {});
});

test("并列请求保留独立地点，重复报道同一家不能补齐另一家", () => {
  const docs = [
    note("p", "朝露餐厅 · 指标", "朝露餐厅十二月目标为 20 克。"),
    note("a", "朝露餐厅 · 记录", "朝露餐厅六月实测为 45 克。"),
    note("b", "云朵餐厅 · 记录", "云朵餐厅六月实测为 40 克。"),
  ];
  const question = "列出两家餐厅 6 月的实测值，并说明朝露餐厅年末的目标。";
  expectSources(docs, question, { a: "45", b: "40", p: "20" });
  expectSources(
    [...docs.slice(0, 2), note("dup", "朝露餐厅 · 新闻", "朝露餐厅六月实测结果为 45 克。")],
    question,
    {},
  );
  expectSources(docs, "朝露和云朵两家餐厅六月实测分别是多少克？", { a: "45", b: "40" });
  expectSources(docs, "朝露和金钟两家餐厅六月实测分别是多少克？", {});
});

test("泛费用、借用动作及其他器材的押金都不是所问物品的押金", () => {
  const docs = [
    note("c", "器材借用", "借用麦克风的押金为 50 元。"),
    note("r", "帐篷租赁", "借用帐篷的费用为 60 元。"),
  ];
  expectSources(docs, "借用帐篷的押金是多少元？", {});
  expectSources(docs, "借用收音机的押金是多少元？", {});
  expectSources(docs, "借用麦克风的押金是多少元？", { c: "50" });
});

test("明确的物品和主体不能由同年同地的其他设备与组织顶替", () => {
  const docs = [
    note("shop", "西区工坊 · 费用", "西区工坊 2024 年春季的复印机耗材实付 300 元。"),
    note("club", "器材借还", "2024 年 4 月起，摄影社成员可借投影仪，最长 2 天。"),
  ];
  expectSources(docs, "2024 年春季西区工坊的打印机耗材实付多少元？", {});
  expectSources(docs, "2024 年春季西区工坊的复印机耗材实付多少元？", { shop: "300" });
  expectSources(docs, "2024 年春季西区工坊有多少成员？", {});
  expectSources(docs, "2024 年 4 月起摄影社成员借投影仪最多几天？", { club: "2 天" });
  expectSources(docs, "2024 年 4 月起摄影社成员借自行车最多几天？", {});
  expectSources(docs, "2024 年 4 月起足球社成员借投影仪最多几天？", {});
  expectSources(docs, "2024 年茶艺培训的时间是什么？", {});
});

test("一句说明排除样本的文字不能代替该时段的数值", () => {
  const docs = [
    note("note", "拂晓餐厅 · 周报", "工作日实测 20 克。不含周末样本。"),
    note("second", "晨光餐厅 · 周报", "工作日实测 24 克。"),
    note("goal", "拂晓餐厅 · 海报", "目标 19 克。"),
  ];
  expectSources(docs, "拂晓餐厅周末是多少克？", {});
  expectSources(docs, "两家餐厅实测多少克？", { note: "20", second: "24" });
  expectSources(docs, "拂晓餐厅工作日是多少克？", { note: "20" });
});

test("仅有通用动词重合不能让跨领域资料进入回答", () => {
  const docs = [note("article", "水文记录", "水坝建成后控制泄流时段。")];
  expectSources(docs, "纤维染色怎样控制温度？", {});
});

test("别处公告标题中的年份不能遮住所问地点正文中的同一年份", () => {
  const docs = [
    note("other", "2024 年 · 海豚馆", "海豚馆 2024 年寒假每周一闭馆。"),
    note("asked", "鹭岛馆 · 公告", "鹭岛馆 2024 年寒假每周五闭馆。"),
  ];
  expectSources(docs, "2024 年寒假鹭岛馆每周哪一天闭馆？", { asked: "周五" });
});

test("问退还手续时不凭空增加金额要求", () => {
  const docs = [note("policy", "露营装备借用", "帐篷押金在器材归还后原路退回。")];
  expectSources(docs, "帐篷押金怎样退回？", { policy: "原路" });
  expectSources(docs, "帐篷押金是多少元？", {});
});
