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

test("中英文编号只约束对应的请求，不能拿相似型号补位", () => {
  const verify = ask({
    中站: "中站的运输车在周二换了电池。",
    登记册: "TR-13备用机每两个月清理一次滤网。",
    备忘: "TR-130主机每十天清理一次。",
  });
  verify("中站的运输车换了什么？TR-13备用机多久清理一次滤网？", {
    中站: "电池",
    登记册: "每两个月",
  });
  verify("TR-13备用机多久清理一次滤网？中站的运输车换了什么？", {
    中站: "电池",
    登记册: "每两个月",
  });
  assert.ok(
    !citationRows("中站的运输车换了什么？TR-13备用机多久清理一次滤网？", [
      entry("a", "中站", "中站的运输车在周二换了电池。"),
      entry("b", "其他", "TR-130备用机每两个月清理一次滤网。"),
    ]).some((t) => t.sourceId === "b"),
  );
});

test("数量贴近观察对象，具体价格、价格差和折扣分别核对", () => {
  const verify = ask({
    五月集市: "五月换书超过十本送卡片，卡片一共印了两百张。",
    购入单: "新款的纸杯比旧款每袋便宜四元。",
    售价说明: "茶叶成本最多占售价的三成。",
    原料: "换成小包装后，咖啡豆单价贵了两成。",
  });
  verify("新款的纸杯每袋多少钱？", {});
  verify("五月换书超过多少本送卡片，卡片印了多少张？茶叶成本最多占售价的多少？", {
    五月集市: "两百张",
    售价说明: "三成",
  });
  verify("换成小包装后咖啡豆单价贵了多少？茶叶成本最多占售价的多少？", {
    原料: "两成",
    售价说明: "三成",
  });
});

test("日期、场地编号与时长不能相互替代", () => {
  const verify = ask({
    巡检记录: "6月8日巡检上午九点在三号泊位集合。巡检持续一个小时。",
    行程: "6月8日巡检安排里说下午三点返程。",
    场地: "志愿讲解在江堤公园入口举行。",
  });
  verify("6月8日巡检几点在哪集合？志愿讲解在哪里举行？", {
    巡检记录: "九点在三号泊位集合",
    场地: "公园入口",
  });
  verify("巡检持续多久？", { 巡检记录: "一个小时" });
});

test("规则中的上限、日期、候选人和议价条件不能补足实际数据", () => {
  const verify = ask({
    培训: "7月23日的培训名额为二十人。上次培训有三人没来。",
    台灯: "台灯标价八十元，如果当面自取就便宜十元。",
    记录: "旧文件编号B-103的拍摄地点在东桥，7月8日完成翻拍。",
    帽子: "周六发给新成员遮阳帽，另发蓝色背心。",
  });
  verify("七月二十三日的培训实际有多少人参加？", {});
  verify("台灯最后成交价是多少？", {});
  verify("旧文件B-103的拍摄年份是什么？", {});
  verify("周六发给新成员的遮阳帽是什么颜色？", {});
});

test("不能拼接未确定的时间和另一个动作，也不能把待定单价与配件价格混淆", () => {
  const fee = entry("f", "账单", "九月的场地费是六百元。");
  for (const text of [
    "展厅开门时间未定，下午三点清洁。",
    "展厅开门时间待定。",
    "展厅几点开门待确认，晚上七点封账。",
  ]) {
    const docs = [entry("x", "展厅原计划七点", text), fee];
    assert.deepEqual(citationRows("展厅几点开门？", docs), []);
    assert.ok(
      !citationRows("展厅几点开门？九月场地费是多少？", docs).some((r) => r.sourceId === "x"),
    );
  }
  const posted = entry("q", "商店标价", "台灯价格待定，旁边的灯泡价格是六块钱。");
  assert.deepEqual(citationRows("商店的台灯价格是多少？", [posted]), []);
  assert.ok(citationRows("商店的灯泡价格是多少？", [posted]).length);
});

test("同单位错项不能计分，次数必须对应原来的动作", () => {
  const wrong = entry("x", "展台", "展台的海报印了两批，一共准备了五十张用于抽奖的门票。");
  const checkIn = entry("y", "志愿者值班", "志愿者九点到。");
  assert.ok(
    !citationRows("展台的海报一共印了多少张？志愿者几点到？", [wrong, checkIn]).some(
      (t) => t.sourceId === "x",
    ),
  );
  ask({ 维修: "本月工具房换锁三次。", 巡查: "本月工具房巡查两次，有两位登记员在场。" })(
    "本月工具房一共换了几次锁？",
    { 维修: "三次" },
  );
});

test("独立费用只接受对应的每笔金额，一张收据也要核对齐所有项目", () => {
  const q = "买相册、画纸和装框各花多少钱？这次布展由谁负责？";
  const collect = entry("a", "布展采购", "相册二十元，彩色画纸四十元，装框费七十五元。");
  const staff = entry("b", "策划组", "这次布展由小禾负责。");
  assert.equal(citationRows(q, [collect, staff]).length, 2);
  collect.text = "相册二十元，彩色画纸四十元，装框另算。";
  assert.ok(
    !citationRows(q, [collect, staff]).some((r) => r.sourceId === "a" && !r.unmatched?.length),
  );
});

test("多项列举可共用印制动词，不能跨句拼入别的数量", () => {
  const good = entry("g", "介绍页", "两场介绍页都印好，第一场八十张，第二场五十张。");
  const other = entry("w", "介绍页", "两场介绍页已经印好。抽奖券还剩八十张，门票发了五十张。");
  const results = citationRows("两场介绍页各印了多少张？", [good, other]);
  assert.deepEqual(
    results.map((r) => r.sourceId),
    ["g"],
  );
  assert.equal(results[0].snippet, good.text);
});
