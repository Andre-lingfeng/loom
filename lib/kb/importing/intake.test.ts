import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { documentXml } from "./docx.ts";
import { decodeText, formatOf, markdownTitle, readDocument } from "./documents.ts";
import { prepareFiles } from "./batch.ts";
import { fileItem, planImport } from "./plan.ts";
import { exampleBook } from "../study.ts";
import { validateRecords } from "../backup.ts";

const note = new File(["# 春游\n\n山路途中。"], "未命名.md");
const first = fileItem({ title: "第一份", text: "甲乙。", format: "markdown", hint: "" });
const second = fileItem({
  title: "第二份",
  text: "第 1 页\n\n第 2 页",
  format: "pdf",
  pageStarts: [
    { page: 1, start: 0 },
    { page: 2, start: 7 },
  ],
  hint: "",
});
let serial = 0;
const uid = () => "test-" + ++serial;
test("Word 只解压一个正文部件，拒绝压缩包伪装、超大正文及外部实体", () => {
  const zip = (s: string) =>
    zipSync({ "word/document.xml": strToU8(s), "word/comments.xml": strToU8("私有批注") });
  assert.equal(documentXml(zip("<w/>")), "<w/>");
  assert.throws(() => documentXml(zip("<!DOCTYPE body><body/>")));
  assert.throws(() => documentXml(strToU8("测试文档")));
  assert.throws(() => documentXml(zipSync({ "word/header.xml": strToU8("标题") })));
  assert.throws(() =>
    documentXml(zipSync({ "word/document.xml": new Uint8Array(12 * 1024 * 1024 + 1) })),
  );
});
test("标题读取避开元数据、代码示例与图示，正文及中文编码独立保留", async () => {
  assert.equal(
    markdownTitle("---\n# 隐藏\n---\n~~~sh\n# line\n~~~\n# **春游** 计划 ##\n"),
    "春游 计划",
  );
  assert.equal(markdownTitle("修订记录\n====="), "修订记录");
  assert.equal(markdownTitle("   ## 子标题"), "");
  const doc = await readDocument(note);
  assert.equal(doc.title, "春游");
  assert.equal((await readDocument(new File([note], "家庭计划.md"))).title, "家庭计划");
  assert.equal((await readDocument(new File([note], "未命名笔记_10038.md"))).title, "春游");
  assert.equal((await readDocument(new File([note], "Untitled (2).md"))).title, "春游");
  assert.equal((await readDocument(new File([note], "无标题展览.md"))).title, "无标题展览");
  assert.equal(doc.text, "# 春游\n\n山路途中。");
  assert.equal(decodeText(Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]).buffer), "中文");
  assert.equal(decodeText(Uint8Array.from([0xff, 0xfe, 0x2d, 0x4e]).buffer), "中");
  assert.throws(() => formatOf({ name: "legacy.doc", type: "application/msword" }));
  assert.throws(() => decodeText(Uint8Array.from([0, 1, 2]).buffer));
});
test("批量预检隔离坏文件与重复项，取消时不写入", async () => {
  const files = [note, new File(["x"], "bad.exe"), note, new File(["全新内容"], "next.txt")];
  const control = new AbortController();
  const entries = await prepareFiles(files, [], control.signal, () => {});
  assert.deepEqual(
    entries.map((r) => r.selected),
    [true, false, false, true],
  );
  assert.match(entries[2].error, /重复/);
  control.abort();
  await assert.rejects(prepareFiles(files, [], control.signal, () => {}));
  await assert.rejects(
    prepareFiles(Array(25).fill(note), [], new AbortController().signal, () => {}),
  );
});
test("批量写入计划可单独建研究，保留已有草稿且不会悄悄合并同名研究", () => {
  const original = exampleBook();
  original.studies[0].draft = "暂存";
  const frozen = structuredClone(original);
  const batch = planImport(
    original,
    [],
    [first, second, first],
    { kind: "study", question: " 新问题？ " },
    10,
    uid,
  );
  assert.equal(batch.count, 2);
  assert.equal(batch.book.studies[0].question, "新问题？");
  assert.deepEqual(
    batch.book.studies[0].ids,
    batch.sources!.map((s) => s.id),
  );
  assert.equal(batch.book.active, batch.book.studies[0].id);
  assert.equal(batch.book.studies[1].draft, "暂存");
  assert.deepEqual(original, frozen);
  validateRecords(batch.sources!, []);
  assert.throws(() =>
    planImport(
      original,
      [],
      [first],
      { kind: "study", question: original.studies[0].question },
      10,
      uid,
    ),
  );
  assert.throws(() => planImport(original, batch.sources!, [first], { kind: "library" }, 10, uid));
  const reuse = planImport(original, batch.sources!, [first], { kind: "attach" }, 12, uid);
  assert.equal(reuse.count, 0);
  assert.equal(reuse.sources, undefined);
  assert.ok(reuse.book.studies[0].ids.includes(batch.sources![0].id));
  assert.throws(() =>
    planImport(
      original,
      [{ ...batch.sources![0], absorbedBy: "old" }],
      [first],
      { kind: "attach" },
      12,
      uid,
    ),
  );
});
