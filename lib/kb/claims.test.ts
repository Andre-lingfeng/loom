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
