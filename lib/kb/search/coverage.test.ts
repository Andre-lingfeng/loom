import { test } from "node:test";
import assert from "node:assert/strict";
import { citationRows } from "../retrieval.ts";
import type { Source } from "../types.ts";

function fixture(...notes: [string, string, string][]) {
  const sources: Source[] = notes.map(([id, title, text]) => ({
    id,
    title,
    text,
    kind: "text",
    createdAt: 0,
    openedAt: 0,
    tags: [],
    summary: "",
  }));
  return (question: string, expected: Record<string, string[]>) => {
    for (const docs of [sources, sources.toReversed()]) {
      const rows = citationRows(question, docs);
      assert.deepEqual(rows.map((r) => r.sourceId).sort(), Object.keys(expected).sort(), question);
      for (const { sourceId, snippet } of rows) {
        assert(
          snippet.length <= 120 && docs.find((d) => d.id === sourceId)!.text.includes(snippet),
        );
        for (const part of expected[sourceId])
          assert(snippet.includes(part), snippet + " / " + part);
      }
    }
  };
}

test("并列场次逐项取证，后一个独立问题不沿用场次", () => {
  const ask = fixture(
    [
      "show",
      "木刻展导览",
      "木刻展导览时间已定，第一场上午九点出发，第二场下午两点出发。散场后按常规办理。",
    ],
    ["return", "木刻展导览须知", "散场后，把耳机和挂牌交给接待员。"],
    ["other", "茶会", "第二场品茶时间是四点。"],
  );
  ask("木刻展导览第二场几点出发？散场后耳机和挂牌交给谁？", {
    show: ["第二场下午两点"],
    return: ["耳机和挂牌交给接待员"],
  });
  ask("木刻展导览第三场几点出发？散场后耳机和挂牌交给谁？", {});
  const incomplete = fixture(["one", "调试时间", "第一批时间待定，第二批下午五点开始。"]);
  incomplete("调试第一批几点开始？", {});
  incomplete("调试第二批几点开始？", { one: ["第二批下午五点"] });
});

test("同一时段比较两个对象，需要各自的两次观测，不能借用另一列或日期标题", () => {
  const east: [string, string, string] = [
    "e",
    "东岸水位",
    "七月三日，晴。河道水位为十二米。\n7月5日，阴。河道水位为十三米。",
  ];
  const west: [string, string, string] = [
    "w",
    "西岸水位",
    "河道水位，7月3日为十米，7月5日为十一米。",
  ];
  const q = "从7月3日到5日，东岸和西岸的河道水位各变化了多少？";
  fixture(east, west, ["x", "上游水位", "7月3日为五米，7月5日为四米。"])(q, {
    e: ["十二米", "十三米"],
    w: ["十米", "十一米"],
  });
  for (const partial of [
    "7月3日为十米。7月5日中止观测。",
    "7月3日为十米。7月5日有十一人。",
    "7月3日为十米。\n\n7月5日为十一米。",
  ]) {
    fixture(east, ["w", west[1], partial])(q, {});
  }
  fixture(east, ["w", west[1], "7月3日为十米。8月5日为十一米。"])(q, {});
});

test("量词不是比较对象，持续时间与效率指标分开", () => {
  const ask = fixture(
    ["a", "用电记录 · 甲机", "甲机通电后持续运行了五分钟。"],
    ["b", "用电记录 · 乙机", "一份工作单贴在机架上。乙机这次运行了三分钟。"],
    ["c", "用电说明", "每台电机附一份说明书，输出速度变慢了。"],
  );
  ask("两份用电记录，一份列甲机，一份列乙机。分别运行了多久？", { a: ["五分钟"], b: ["三分钟"] });
  ask("核对甲机和乙机各自的运行时长。", { a: ["五分钟"], b: ["三分钟"] });
});

test("缺证时不拿别的费用、日期或无关的持续时间补位", () => {
  const ask = fixture(
    ["t", "冰雕展须知", "冰雕展借用头盔的押金为 30 元。十月二日结冰。"],
    ["c", "活动安排", "以后看活动笔记，两天就能学会。"],
  );
  ask("冰雕展收多少清洁费？", {});
  ask("冰雕展最早融化的是几月几日？", {});
  ask("冰雕冷藏以后，活动笔记说可以保存多少天？", {});
});

test("替换关系保留有原始量的基准记录，金额或别的项目不能填补", () => {
  const ask = fixture(
    ["a", "石版画 · 底色", "标准底色一共用五十毫升蓝墨。"],
    ["b", "石版画 · 深色", "深色底色用十毫升紫墨替换等量的蓝墨。"],
    ["c", "彩铅画练习", "需要一百毫升蓝墨。"],
  );
  ask("画石版画深色底色，已经加了紫墨，还需要多少蓝墨？", {
    a: ["五十毫升蓝墨"],
    b: ["十毫升紫墨"],
  });
});

test("英文检索保留单词边界与连续原文", () => {
  const ask = fixture(
    ["a", "Atlas", "Atlas logs retain five samples."],
    ["b", "AtlasPlus", "AtlasPlus logs retain two samples."],
  );
  ask("Atlas logs", { a: ["Atlas logs"] });
});

test("并列记录不能重新继承已由正文更正的日期，也不能混入另一活动的条款", () => {
  const ask = fixture(
    ["x", "拓印活动5月1日第二批名册", "5月2日第一批上午十点开始，第二批下午三点开始。"],
    ["y", "陶艺课材料", "下课后耳机和雨伞交给前台。"],
  );
  ask("拓印活动5月1日第二批几点开始？", {});
  ask("拓印活动第二批几点开始？下课后耳机和雨伞交给谁？", {});
  ask("拓印活动第一批和第二批各几点开始？", { x: ["十点", "三点"] });
});

test("单独的年份不能证明时长，相邻事件日期不能代答", () => {
  const ask = fixture(
    ["x", "漆器工序", "2024 年公布了漆器干燥工序。"],
    ["y", "旧城墙展览", "6月4日布置。开放日期未定。"],
    ["z", "植物标本展览", "标本展览在7月1日开幕。"],
  );
  ask("漆器干燥工序需要多久？", {});
  ask("旧城墙展览开放的是几月几日？", {});
  ask("植物标本展览开幕的是几月几日？", { z: ["7月1日开幕"] });
});

test("同单位的另一种物料不可充数，不在多个基准之间猜测", () => {
  fixture(["x", "石版画", "只用了六毫升红墨。"], ["y", "水彩画", "总共用八毫升蓝墨。"])(
    "深色石版画需要多少蓝墨？",
    {},
  );
  fixture(
    ["x", "石版画·基础", "底色需要五十毫升蓝墨。"],
    ["y", "石版画·标准", "底色需要六十毫升蓝墨。"],
    ["z", "石版画·深色", "深色底色用十毫升紫墨替换等量的蓝墨。"],
  )("石版画深色底色加了紫墨，还需要多少蓝墨？", {});
});

test("引文保留计量前提和相邻限定，不截取另一段的说明", () => {
  const ask = fixture(
    ["x", "山谷徒步补给", "每队安排三组队员。每组携带两升饮用水。\n\n别的路线按人数分配。"],
    ["y", "山谷徒步路线", "补给表格还没有填完，请各组回去准备。"],
  );
  ask("山谷徒步补给，每队三组队员总共要带多少饮用水？", { x: ["三组队员", "两升饮用水"] });
});
