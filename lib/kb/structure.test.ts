import test from "node:test";
import assert from "node:assert/strict";
import { markdownTitle, paragraphAt, paragraphLabel, structureOf, textParts } from "./structure.ts";
import { anchorAt, resolveAnchor, excerptsFor } from "./anchors.ts";
import type { Source } from "./types.ts";
const sample = (text: string): Source => ({
  text,
  id: "doc",
  title: "资料",
  kind: "file",
  format: "markdown",
  createdAt: 1,
  openedAt: 1,
  tags: [],
  summary: "",
});

test("Markdown 单换行、重复文字和跨段选择共享原文坐标", () => {
  const doc = sample("# 札记\r\n## 到站\r\n 同一句。 \r\n## 返程\r\n 同一句。 \r\n 尾声。");
  const index = structureOf(doc),
    last = doc.text.lastIndexOf("同一句");
  assert.equal(index.parts.length, 6);
  assert.equal(paragraphAt(doc, last), 5);
  assert.equal(index.parts[index.indexAt(last)].section, "返程");
  assert.equal(paragraphLabel(doc, last, doc.text.length), "第 5–6 段");
  const ref = anchorAt(doc, last, last + 4);
  assert.equal(resolveAnchor(ref, [doc])?.quote, "同一句。");
  assert.match(resolveAnchor(ref, [doc])!.label, /第 5 段/);
  assert.equal(structureOf(doc), index);
  doc.text += "\n修改";
  assert.notEqual(structureOf(doc), index);
  assert.equal(resolveAnchor(ref, [doc]), null);
});

test("标题与目录跳过代码、元数据、缩进与注释", () => {
  const text =
    "---\n# 配置\n---\n<!--\n# 隐藏内容\n-->\n~~~md\n# 测试样本\n~~~\n    # 缩进代码\n**实际标题**\n===\n\n## 正文\n原话";
  assert.equal(markdownTitle(text), "实际标题");
  assert.deepEqual(
    structureOf(sample(text)).outline.map((p) => p.heading),
    ["实际标题", "正文"],
  );
});
test("长段落换块仍属同段，不把表情拆成两半", () => {
  const text = "甲".repeat(449) + "🌱" + "乙".repeat(451) + "。\r\n\r\n下一段。";
  const parts = textParts(text);
  assert.equal(parts.length, 4);
  assert.deepEqual(
    parts.map((p) => p.paragraph),
    [1, 1, 1, 2],
  );
  for (const { start, end } of parts) assert.ok(text.slice(start, end).isWellFormed());
  assert.equal(parts.map((p) => text.slice(p.start, p.end)).join(""), text.replaceAll("\r\n", ""));
});
test("Word 中文章节可导航，句子和小数不生成标题", () => {
  const index = structureOf({
    text: "一、如何观察？\n\n1. 方法\n\n平均为 1.2。\n\n2.5 米",
    format: "docx",
  });
  assert.deepEqual(
    index.outline.map((p) => p.heading),
    ["一、如何观察？", "1. 方法"],
  );
  assert.equal(index.parts[2].section, "1. 方法");
});

test("手选摘录优先，过期引用不被新推荐偷换", () => {
  const doc = sample("旧段落。\n新段落。");
  const manual = anchorAt(doc, 0, 4);
  const suggested = anchorAt(doc, 5, 9);
  assert.equal(excerptsFor([doc], [suggested], []).get(doc.id)?.quote, "新段落。");
  assert.equal(excerptsFor([doc], [suggested], [manual]).get(doc.id)?.quote, "旧段落。");
  doc.text = "已改动。\n新段落。";
  assert.equal(excerptsFor([doc], [anchorAt(doc, 5, 9)], [manual]).size, 0);
});
