import assert from "node:assert/strict";
import { test } from "node:test";
import { claimRows, verifyClaim, warning } from "./claims.ts";
import { seedSources } from "./seed.ts";

const sample = seedSources().find((s) => s.id === "s8")!;
const actual =
  "METR 的随机对照试验中，16 位有中等 AI 使用经验的开发者在平均熟悉 5 年的成熟开源项目里完成 246 个任务，实测完成任务时间增加了 19%。";

test("原始示例中的预测、实测和末尾局限分开判断", () => {
  const [row] = claimRows(actual + "[1]", [sample]);
  assert.equal(row.flag, "");
  assert.match(warning(actual.replace("增加", "缩短"), [sample.text]), /方向/);
  assert.match(warning(actual.replace("19%", "119%"), [sample.text]), /数字/);
  assert.equal(
    warning("实测完成任务时间增加了 19%", [
      "实测完成任务时间增加了 19%",
      "无法完全排除实验设计的影响。",
    ]),
    "",
  );
});

test("同一选段可以有不同方向，不能把预测的变化方向移到实测结果上", () => {
  const text = "预估耗时缩短 24%，实际耗时增加 19%，但无法排除选择偏差。";
  assert.equal(warning("实际耗时增加 19%。", [text]), "");
  assert.match(warning("实际耗时缩短 19%。", [text]), /方向/);
  assert.match(warning("预估耗时增加 24%。", [text]), /方向/);
  assert.match(
    warning("甲站候车时间增加19%", ["甲站候车时间减少19%，乙站候车时间增加19%。"]),
    /方向/,
  );
  assert.equal(warning("乙站候车时间增加19%", ["甲站候车时间减少19%，乙站候车时间增加19%。"]), "");
});

test("无关段落不得掩盖同一指标的否定、单位或扩大范围", () => {
  const docs = ["工厂复检未通过。另一组实验通过。", "门店成本增加 9.24 元。没有记录客流。"];
  assert.match(warning("工厂复检通过", docs), /否定/);
  assert.equal(warning("工厂复检未通过", docs), "");
  assert.equal(warning("门店成本增加 9.24 元", docs), "");
  assert.match(warning("门店成本增加 9.24 万元", docs), /单位/);
  assert.match(warning("所有门店成本增加 9.24 元", docs), /范围/);
  assert.match(warning("样品合格", ["被测样品不合格。"]), /否定/);
  assert.match(warning("允许通行", ["不允许通行。"]), /否定/);
  assert.match(warning("未通过检测", ["通过检测。"]), /否定/);
});

test("云端支持意见与实测方向相反时仍被降级，独立局限句不再触发降级", () => {
  const quote = "预测耗时减少 24%，实测耗时增加 19%。无法确认原因。";
  const docs = [{ title: "记录", text: quote }];
  const raw = { verdict: "supported", reason: "有原文", evidence: [{ source: 1, quote }] };
  assert.equal(verifyClaim("实测耗时增加 19%", docs, raw).verdict, "supported");
  assert.equal(verifyClaim("实测耗时减少 19%", docs, raw).verdict, "insufficient");
});

test("说明证据局限与扩大范围分开检查，局限句仍会检查关键事实", () => {
  const docs = ["实际工作日耗时为 8 分钟。本次调查未统计周末。"];
  assert.equal(
    warning("实际工作日耗时为 8 分钟，未统计周末，因此无法据此推断周末耗时。", docs),
    "",
  );
  assert.equal(warning("尚无证据证明所有时段都适用。", docs), "");
  assert.match(warning("调查统计周末", docs), /否定/);
  assert.match(warning("所有时段耗时均为 8 分钟。", docs), /范围/);
});

test("目标阈值不改变实测方向，否定同一阈值时仍须提醒", () => {
  const docs = ["六月目标是不超过 8 分钟。六月实测为 9 分钟。"];
  assert.equal(warning("实测值超过 8 分钟，未达到目标。", docs), "");
  assert.match(warning("六月目标是超过 8 分钟。", docs), /否定/);
  assert.equal(warning("且尚无实测结果。", ["尚无七月实测结果。"]), "");
});

test("同一数字只出现在目标或自评中，不能当作已测得的结果", () => {
  const docs = ["7 月平均耗时的目标是 6 分钟。尚无七月实测结果。"];
  assert.ok(warning("7 月的实际耗时是 6 分钟。", docs));
  assert.equal(warning("目标是 6 分钟，不能当作六月实测。", docs), "");
  assert.ok(warning("实测耗时缩短 20%。", ["自评耗时缩短 20%，实测耗时增加 19%。"]));
  assert.ok(
    warning("自评耗时缩短 20% 而实测耗时缩短 20%。", ["自评耗时缩短 20% 而实测耗时增加 19%。"]),
  );
  assert.ok(warning("所有人都通过。", ["未能证明所有人都通过。"]));
});

test("核对英文原文中的实测增减与自评，不能把相反方向的中文句子放行", () => {
  const lines = [
    "Developers estimate that allowing AI reduced completion time by 20%. Surprisingly, we find that allowing AI actually increases completion time by 19%.",
  ];
  assert.equal(warning("实测耗时增加 19%。", lines), "");
  assert.match(warning("实测耗时缩短 19%。", lines), /方向/);
  assert.ok(warning("实测耗时缩短 20%。", lines));
  assert.equal(warning("自评耗时缩短 20%。", lines), "");
  assert.match(warning("上升", ["下降"]), /方向/);
});

test("材料缺项允许不同措辞或并列列举，不能把相反断言放行", () => {
  const docs = ["尚无七月实测结果。尚无下月数据。"];
  assert.equal(warning("现有材料缺少该站七月实测结果。", docs), "");
  assert.equal(warning("材料未包含原始记录、四舍五入前均值和下月数据。", docs), "");
  assert.match(warning("七月已有实测结果。", docs), /否定/);
  assert.match(warning("材料包含下月数据。", docs), /否定/);
  assert.match(warning("缺少样本量，但七月已有实测结果。", docs), /否定/);
});

test("非长期与不是长期含义一致，不同条件与同一代码库不矛盾", () => {
  const docs = ["被试不是长期维护同一代码库的资深开发者。"];
  assert.equal(warning("两项研究的任务条件与被试条件不同。", docs), "");
  assert.equal(warning("被试是非长期维护同一代码库的开发者。", docs), "");
  assert.match(warning("被试是长期维护同一代码库的开发者。", docs), /否定/);
  assert.match(warning("两项研究的条件不同。", ["两项研究的条件相同。"]), /否定/);
});

test("仅从同一条原文的同单位起止值复算差额，并保留本机算式", () => {
  const source = "工作日平均候车时间从 12 分钟缩短至 8 分钟。";
  const rise = "均值从 9 分钟增加至 11 分钟。";
  const rows = claimRows(
    "工作日平均候车时间从12分钟缩短至8分钟，缩短4分钟[1]；均值从9分钟增加至11分钟，增加2分钟[2]。",
    [
      { title: "甲", text: source },
      { title: "乙", text: rise },
    ],
  );
  assert.deepEqual(
    rows.map((row) => row.flag),
    ["", ""],
  );
  assert.deepEqual(
    rows.map((row) => row.calculation),
    ["12 − 8 = 4 分钟", "11 − 9 = 2 分钟"],
  );
  assert.equal(
    warning("费用由0.3元降至0.1元，共减少了0.2元。", ["费用由 0.3 元降至 0.1 元。"]),
    "",
  );
  assert.ok(warning("共缩短4分钟。", [source]));
  assert.ok(warning("工作日从12分钟缩短至8分钟，缩短4分钟。", ["起点12分钟。", "终点8分钟。"]));
  assert.ok(warning("工作日从12分钟缩短至8分钟，缩短4分钟，人数为400人。", [source]));
});

test("其他材料有相同数字时仍检查算错、方向写反、单位混用和比例", () => {
  const docs = ["平均耗时从12分钟缩短至8分钟。对照组用时5分钟，费用4元。"];
  assert.match(warning("从12分钟缩短至8分钟，缩短5分钟。", docs), /差值/);
  assert.match(warning("从12分钟缩短至8分钟，增加4分钟。", docs), /方向/);
  assert.match(warning("从12分钟缩短至8分钟，缩短4元。", docs), /单位/);
  assert.ok(warning("从12%下降至8%，下降4%。", ["从12%下降至8%。"]));
  assert.ok(warning("从12分钟缩短至8分钟，缩短4分钟。", []));
  const raw = { verdict: "supported", reason: "已引用", evidence: [{ source: 1, quote: docs[0] }] };
  const sources = [{ title: "甲", text: docs[0] }];
  assert.equal(verifyClaim("从12分钟缩短至8分钟，缩短4分钟。", sources, raw).verdict, "supported");
  assert.equal(
    verifyClaim("从12分钟缩短至8分钟，缩短5分钟。", sources, raw).verdict,
    "insufficient",
  );
});

test("逐句核对按行识别句首标注，不把下一句的来源带回上一句", () => {
  const docs = [
    { title: "甲", text: "甲站 7.5 米。" },
    { title: "乙", text: "乙站 4 米。" },
    { title: "丙", text: "丙站 3 米。" },
  ];
  const rows = claimRows(
    " [1] 甲站 7.5 米。[2] 乙站 4 米。\n[1][2] 两站有记录。没有来源。\n丙站 3 米。[3] 仍需核对。",
    docs,
  );
  assert.deepEqual(
    rows.map((r) => r.indices),
    [[0], [1], [0, 1], [], [2], []],
  );
  assert.equal(rows[0].sentence, "甲站 7.5 米。");
  assert.equal(rows[1].flag, "");
  assert.match(rows[3].flag, /没有标明/);
  assert.match(rows[5].flag, /没有标明/);
  const swapped = claimRows("[1] 甲站 4 米。[2] 乙站 7.5 米。", docs);
  assert.equal(swapped.length, 2);
  assert.ok(swapped.every((r) => r.flag.includes("数字")));
});

test("句首标注的末尾引用仍保留，分号后无出处的分句不自动继承", () => {
  const docs = [sample, sample, sample];
  const rows = claimRows(
    "[1] 样本数量明确；还缺其他任务。[2] 另一项实验。[3]\n[1]\n孤立编号不跨行。",
    docs,
  );
  assert.deepEqual(
    rows.map((r) => r.indices),
    [[0], [], [1, 2], []],
  );
  assert.match(rows[1].flag, /没有标明/);
  assert.match(rows[3].flag, /没有标明/);
});

test("未披露不意味着未发生，明确的资料边界和保留意见不应误报", () => {
  const record = "公示材料没有公布验收结果。";
  const rawStatement = "海报没有公布验收结果，所以这项目标没有对应的实测数据。";
  assert.match(warning(rawStatement, [record]), /未披露/);
  assert.match(warning("本学期没有开展过调查。", ["学院没有公开本学期的调查数据。"]), /未披露/);
  assert.match(warning("从未进行验收。", ["项目简报未披露验收结果。"]), /未披露/);
  for (const s of [
    "海报没有公布验收结果。",
    "所给材料中没有对应的实测数据。",
    "不能据此推断没有实测数据。",
    "尚无法确认是否开展调查。",
    "未披露不能说明不存在实测结果。",
  ]) {
    assert.doesNotMatch(warning(s, [record]), /未披露/);
  }
  assert.equal(warning("今年没有开展调查。", ["监测中心未公布历史数据。今年没有开展调查。"]), "");
  assert.equal(
    verifyClaim(rawStatement, [{ title: "记录", text: record }], {
      verdict: "supported",
      reason: "据公示材料",
      evidence: [{ source: 1, quote: record }],
    }).verdict,
    "insufficient",
  );
});
