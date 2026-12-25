import assert from "node:assert/strict";
import { test } from "node:test";
import type { Source } from "../types.ts";
import { citationRows, rank } from "../retrieval.ts";
import { windows } from "./passages.ts";
import { phraseFeatures, nearby } from "./proximity.ts";

function source(id: string, text: string): Source {
  return {
    id,
    title: "便笺 " + id,
    text,
    kind: "file",
    createdAt: 0,
    openedAt: 0,
    tags: [],
    summary: "",
  };
}

test("重复比较同一对象，不能只命中两个修饰词", () => {
  const weather = source("a", "晴天的路线经过河滩，雨天的路线要绕开土坡。");
  const clothes = source("b", "晴天不必带伞，雨天要换靴子。");
  const q = "晴天的路线和雨天的路线有什么区别？";
  for (const docs of [
    [weather, clothes],
    [clothes, weather],
  ])
    assert.deepEqual(
      citationRows(q, docs).map((x) => x.sourceId),
      ["a"],
    );
});

test("主题相同却没有所问的量，拒绝用别的数字充数", () => {
  const notes = [source("a", "烘焙面包需要准备 350 克面粉，控制炉温。")];
  assert.equal(citationRows("烘焙面包要多少分钟？", notes).length, 0);
  assert.equal(citationRows("面包烘焙几小时？", notes).length, 0);
  assert.equal(
    citationRows("烘焙面包需要多少分钟？", [source("a", "烘焙面包需要二十分钟。")]).length,
    1,
  );
});

test("相邻两句提供不同要素时，保留原有换行和位置", () => {
  const text = "## 如何保存陶器？\r\n\r\n陶器保存应避免暴晒。\r\n还要保持湿度适宜。";
  const doc = source("a", text);
  const q = "陶器保存时，怎么避免暴晒、控制湿度？";
  for (const result of [rank(q, [doc]), citationRows(q, [doc])]) {
    assert.equal(result.length, 1);
    assert.equal(result[0].snippet, "陶器保存应避免暴晒。\r\n还要保持湿度适宜。");
    assert.ok(text.includes(result[0].snippet));
  }
});

test("短语分散在不同章节时不能叠加，单个高频词也只计一次", () => {
  const keys = phraseFeatures("春季花期修剪月季");
  const together = nearby(keys, "春季花期修剪月季");
  const apart = nearby(keys, "春季花期".repeat(100) + "远".repeat(200) + "修剪月季".repeat(100));
  assert.ok(together > apart);
  assert.equal(nearby(keys, "月季"), nearby(keys, "月季".repeat(50)));
  assert.ok(phraseFeatures("月季茶花桃花柳树芍药杏花苹果樱桃".repeat(50)).length <= 64);
});

test("长句、重复段和表情符号都只输出原文的连续片段", () => {
  const text = "  🌱绿荫满墙；\r\n".repeat(6) + "花🌿".repeat(160) + "\n\n  末尾";
  const parts = [...windows(text, 110)];
  assert.equal(parts.filter((part) => part === "🌱绿荫满墙；").length, 6);
  assert.equal(parts.at(-1), "末尾");
  for (const quote of parts) {
    assert.ok(text.includes(quote) && quote.length <= 110);
    assert.equal(quote, quote.toWellFormed());
  }
});
