import { test } from "node:test";
import assert from "node:assert/strict";
import { citationRows } from "../retrieval.ts";
import type { Source } from "../types.ts";

function ask(sources: Record<string, string>) {
  const docs: Source[] = Object.entries(sources).map(([title, text]) => ({
    id: title,
    title,
    text,
    summary: "",
    tags: [],
    kind: "text",
    openedAt: 0,
    createdAt: 0,
  }));
  return (q: string, expected: Record<string, string>) => {
    for (const items of [docs, docs.toReversed()]) {
      const rows = citationRows(q, items);
      assert.deepEqual(rows.map((r) => r.sourceId).sort(), Object.keys(expected).sort(), q);
      for (const row of rows)
        assert.ok(
          row.snippet.includes(expected[row.sourceId]) && row.snippet.length <= 120,
          row.snippet,
        );
    }
  };
}

test("独立问题各守自己的月份、日期和任务，不把两个日期绑定在同一篇", () => {
  const verify = ask({
    装台: "十月十二日布置展位，展板挂在西门。",
    花销: "十月的场地费是两千元。另计餐费。",
    访谈: "十月十二日的访谈只是彩排。",
  });
  verify("十月十二日布置展位时展板挂在哪里？十月的场地费是多少？", {
    装台: "西门",
    花销: "两千元",
  });
  verify("十月的场地费是多少？十月十二日布置展位时展板挂在哪里？", {
    装台: "西门",
    花销: "两千元",
  });
  verify("十一月的场地费是多少？十月十二日布置展位时展板挂在哪里？", {});
});

test("问报价单是否生效不要求列金额，近似主题不能代替另一个任务", () => {
  const verify = ask({
    运输流程: "更换承运人后，上周的报价单继续有效，发车时间需要重定。",
    入场流程: "开幕式的门口检票由田宁负责。",
    旧单: "上周的报价为五百元。",
  });
  verify("更换承运人后上周的报价单还有效吗？开幕式的门口检票由谁负责？", {
    运输流程: "继续有效",
    入场流程: "田宁",
  });
});

test("金额要有价款的语境，不把零件数、物块或耗时当作价款", () => {
  const verify = ask({
    宣传页: "彩印宣传页的报价，厚纸每张两块八，薄纸每张一块三。",
    制冰设备: "制冰机是采购二手的，买来花了两万五。",
    展板: "做展板花了三千小时，领了两块泡沫板。",
  });
  verify("彩印宣传页的厚纸和薄纸报价分别是多少？制冰机买来花了多少钱？", {
    宣传页: "两块八",
    制冰设备: "两万五",
  });
  verify("做展板花了多少钱？", {});
});

test("问已发生的结果，候选意见、未决定、计划和替代项都不能当成答案", () => {
  const verify = ask({
    讲座定稿: "开场曲还没定，编导倾向于第二首，最终要等彩排以后再定。",
    集训安排: "打算七月初开始集训，确切时间待定。",
    生效安排: "开场曲今天最终确定为第三首。",
  });
  verify("编导倾向第二首，最终定下的开场曲是哪一首？", { 生效安排: "第三首" });
  verify("集训实际是哪一天开始的？", {});
  ask({ 候选单: "开场曲还没定，编导倾向第二首。" })("开场曲最终定下的是哪一首？", {});
  ask({ 修理: "维修物料借用保证金准备退或转成维修费，还没决定。" })(
    "维修物料的保证金最后是退了还是转了？",
    {},
  );
});

test("相对差值不是实测尺寸，印数不是销售数，出示证件不能仅凭签名", () => {
  const verify = ask({
    规格: "货架比样品窄两米，低半米。",
    报刊: "学生报本周印了六百份，每人限领一份。",
    进门: "代办人要签字登记姓名和电话。",
  });
  verify("货架宽多少米？", {});
  verify("学生报本周一共卖出了多少份？", {});
  verify("代办人要出示什么证件？", {});
  ask({ 规格: "货架宽十米，比样品窄两米。" })("货架宽多少米？", { 规格: "宽十米" });
  ask({ 报刊: "学生报本周一共卖出了六十份，另外印了试读本。" })("学生报本周一共卖出了多少份？", {
    报刊: "六十份",
  });
});

test("两句同属一段材料时合并原文并保留连续位置", () => {
  const text = "桌椅的租金为六十元。另加的茶壶由阿元送到。";
  ask({ 备忘: text, 计划: "桌椅运输途中避免颠簸。" })("桌椅的租金是多少？另加的茶壶由谁送到？", {
    备忘: text,
  });
});

function entry(id: string, title: string, text: string): Source {
  return { id, title, text, summary: "", tags: [], kind: "text", openedAt: 0, createdAt: 0 };
}
test("改标题、改正文、删除、取消使用，同一对象不复用上次的结果", () => {
  const event = entry("e", "展台5月2日", "展台上午八点开放。");
  const more = entry("a", "接待", "展厅问讯处设在二号门。");
  const q = "5月2日展台几点开放？展厅问讯处设在哪里？";
  const run = () => citationRows(q, [event, more]);
  assert.equal(run().length, 2);
  event.title = "展台5月3日";
  assert.deepEqual(run(), []);
  event.title = "展台5月2日";
  event.text = "展台下午两点开放。";
  assert.equal(run().find((r) => r.sourceId === "e")?.snippet, event.text);
  event.absorbedBy = "t";
  assert.deepEqual(run(), []);
  delete event.absorbedBy;
  assert.equal(run().length, 2);
  assert.deepEqual(citationRows(q, [more]), []);
});

test("一部分数量没有写明单位时，展示有依据的两项并明示缺口", () => {
  const amounts = entry("p", "采购流水", "三月买画架花了九百元，松木八十，竹制七十。");
  const visit = entry("v", "参访计划", "八月的讲解活动在旧厂房举行。");
  const rows = citationRows(
    "三月买画架总共花了多少，松木和竹制各多少件？八月的讲解活动在哪里举行？",
    [amounts, visit],
  );
  assert.equal(rows.length, 2);
  assert.ok(rows[0].unmatched?.some((t) => t.includes("多少件")));
  assert.ok(!rows[0].matchedQuestion?.includes("多少件"));
});

test("日程未随原文给出、规则未明确例外时提示核对", () => {
  const note = entry("n", "午餐领用单", "今天午餐一共发出三十份。");
  assert.deepEqual(citationRows("周二午餐一共发出多少份？", [note]), []);
  note.title = "周二午餐领用单";
  assert.equal(citationRows("周二午餐一共发出多少份？", [note]).length, 1);
  const rule = entry("r", "领票细则", "九点之后不再办理换票，迟到的观众到服务台登记。");
  const rows = citationRows("如果观众迟到，九点之后还能换票吗？", [rule]);
  assert.equal(rows.length, 1);
  assert.ok(rows[0].unmatched?.some((t) => t.includes("例外")));
});
