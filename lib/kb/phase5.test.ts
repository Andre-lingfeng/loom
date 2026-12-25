import { test } from "node:test";
import assert from "node:assert/strict";
import { claimRows, verifyClaim, warning } from "./claims.ts";
import { prepareCloud, parseCloud, bindWindows, quoteRange } from "./study-cloud.ts";
import { fromQuote } from "./review.ts";
import { joinPages, validPages, pdfLabel } from "./pdf-pages.ts";
import { resolveAnchor, anchorAt, formatRef } from "./anchors.ts";
import { validateRecords } from "./backup.ts";
import { suggestEvidence } from "./study.ts";
import { answerQuery } from "./answer.ts";
import type { Source } from "./types.ts";
const source = (title: string, text: string): Source => ({
  title,
  id: "private-" + title,
  text,
  kind: "file",
  tags: ["PRIVATE"],
  intent: "PRIVATE",
  summary: "PRIVATE",
  openedAt: 1,
  createdAt: 1,
});
const q = "潮汐观测峰值是多少？";
const prefix = "PRIVATE。".repeat(170);
const a = source("甲", prefix + "\n\n潮汐观测峰值为  9.24 米。");
const b = source("乙", prefix + "\n\n潮汐观测峰值为  5.13 米。");

test("三种云端预览选中长文后段且不外发偏移、本地字段或其余正文", () => {
  for (const task of ["answer", "relations", "studyBrief"] as const) {
    const { input, windows } = prepareCloud(task, [a, b], q);
    assert.doesNotMatch(JSON.stringify(input), /private-|intent|tags|start|end|pageStarts/);
    assert.equal("question" in input, task !== "relations");
    for (const [i, doc] of input.sources.entries()) {
      const { start, end, mode } = windows[i];
      assert.equal(mode, "match");
      assert.ok(start > 520 && doc.text.length <= (task === "relations" ? 520 : 900));
      const raw = [a, b][i].text.slice(start, end);
      assert.equal(doc.text, task === "relations" ? raw.replace(/\s+/g, " ") : raw);
      assert.match(doc.text, /观测峰值/);
    }
  }
});
test("重复原话使用本次选段偏移，跨行折叠后仍能找回两侧原文和正式核对引文", () => {
  const same = "观测最高水位为 \n  5.13 米。";
  const doc = source("重复", same + prefix + same);
  const offset = doc.text.lastIndexOf(same);
  const { input, windows } = prepareCloud("relations", [doc, a], q, [offset]);
  const data = {
    relations: [
      {
        source: "doc-1",
        target: "doc-2",
        kind: "related",
        reason: "同主题",
        evidence: ["最高水位为 5.13 米", "观测峰值为 9.24 米"],
      },
    ],
  };
  const result = bindWindows(
    { ...parseCloud("relations", input, data), via: "test", tokens: 0, at: 1 },
    [doc, a],
    windows,
  );
  assert.ok(result.task === "relations");
  const pair = result.pairs[0];
  const anchor = fromQuote(doc, pair.evidence?.[0], pair.windows?.[0])!;
  assert.equal(anchor.start, offset + 2);
  assert.equal(resolveAnchor(anchor, [doc])?.quote, "最高水位为 \n  5.13 米");
  assert.equal(quoteRange(doc.text, "观测最高水位", { start: 0, end: doc.text.length }), undefined);
  assert.throws(() => prepareCloud("relations", [a, b], q, [-1]));
});
test("跨边界截断的否定词、数字和无关问题不会得到虚假的定位", () => {
  assert.equal(quoteRange("不能提前入场。", "提前入场", { start: 2, end: 7 }), undefined);
  assert.equal(quoteRange("下降了10%", "下降了10", { start: 0, end: 5 }), undefined);
  assert.equal(prepareCloud("answer", [a], "完全无关的其他内容").windows[0].mode, "start");
});
test("新导入 PDF 跨空页引用保留实际页序，正文或页码改变会令旧引用失效", () => {
  const item = { ...a, ...joinPages(["首段🐈\n\n次段  ", " ", "  尾页内容"]) };
  const start = item.text.indexOf("尾页内容");
  assert.equal(validPages(item.text, item.pageStarts), true);
  assert.equal(pdfLabel(item.pageStarts, 0, item.text.length), "PDF 第 1–3 页");
  validateRecords([item], []);
  const ref = anchorAt(item, start, item.text.length);
  assert.match(formatRef(ref, [item], 1), /PDF 第 3 页 · 第 3 段/);
  assert.equal(resolveAnchor(ref, [{ ...item, pageStarts: undefined }]), null);
  for (const pageStarts of [
    [{ page: 0, start: 0 }],
    [{ page: 2, start: 1 }],
    [
      { page: 2, start: 0 },
      { page: 1, start },
    ],
    [
      { page: 1, start: 0 },
      { page: 3, start: 5 },
    ],
  ]) {
    assert.throws(() => validateRecords([{ ...item, pageStarts }], []));
  }
});
test("并列对象少一个、同文时段交叉、同名旧归档，均不能拼成依据", () => {
  const docs = [
    source("枫桥校区 · 夏季", "停车费 5 元。"),
    source("月湖校区 · 秋季", "停车费 9 元。"),
  ];
  const q = "夏季枫桥校区和月湖校区停车费分别多少元？";
  assert.deepEqual(suggestEvidence(q, docs), []);
  const other = source("月湖校区 · 夏季", "停车费 8 元。");
  assert.deepEqual(suggestEvidence(q, docs.concat({ ...other, absorbedBy: docs[1].id })), []);
  assert.deepEqual(suggestEvidence(q, docs.concat(other)), [docs[0].id, other.id]);
  const both = source("收费表", "枫桥校区夏季停车费 5 元。月湖校区秋季停车费 9 元。");
  assert.equal(answerQuery("月湖校区夏季停车费多少元？", [both]).empty, true);
});
test("不同领域的近似比例不会因同主题而混选", () => {
  const docs = [
    source("运输损耗", "运输损耗减少了 26%。"),
    source("运输损耗记录", "运输损耗减少了 75%。"),
  ];
  assert.deepEqual(suggestEvidence("运输损耗减少了两成多的是哪条？", docs), [docs[0].id]);
});
test("逐句划分保留小数与句尾多引用，缺少引用、越界数字、反向描述分开提醒", () => {
  const rows = claimRows("增加 9.24 米。[1][2] 另一组没有证据。增加 9.2 米[1]。", [a, b]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].indices, [0, 1]);
  assert.equal(rows[0].flag, "");
  assert.match(rows[1].flag, /没有标明/);
  assert.match(rows[2].flag, /9.2/);
  assert.match(warning("下降 19%", ["上升 19%"]), /方向/);
  assert.match(warning("所有团队均提效", ["部分团队提效"]), /范围/);
  assert.match(warning("成本增加 19%", ["成本增加 119%"]), /数字/);
});
test("云端核查须有唯一原话，错引、剪掉否定词或伪造数字不能显示支持", () => {
  const quote = "平均耗时增加 19%";
  const docs = [
    source("试验", "内容".repeat(300) + quote + "。"),
    source("另一组", "并非显著提升速度。"),
  ];
  const data = { verdict: "supported", reason: "直接引用", evidence: [{ source: 1, quote }] };
  assert.equal(verifyClaim(quote, docs, data).verdict, "supported");
  assert.equal(verifyClaim("平均耗时增加 29%", docs, data).verdict, "insufficient");
  assert.equal(verifyClaim("平均耗时减少 19%", docs, data).verdict, "insufficient");
  assert.equal(
    verifyClaim("资料不足", docs, { ...data, verdict: "insufficient", evidence: [] }).verdict,
    "insufficient",
  );
  for (const evidence of [
    [],
    [{ source: 3, quote }],
    [{ source: 2, quote }],
    [{ source: 2, quote: "显著提升速度" }],
    [{ source: 1, quote: "平均耗时增加 1" }],
  ]) {
    assert.throws(() => verifyClaim(quote, docs, { ...data, evidence }));
  }
  assert.throws(() => verifyClaim(quote, [source("重复", quote + quote)], data));
});
test("地名中的和不会切开，多种季度写法和问句前缀应指向同一份材料", () => {
  const docs = [
    source("六和医院 · 春季", "门诊每周三停诊。"),
    source("和美医院 · 春季", "门诊每周四停诊。"),
    source("美医院 · 春季", "门诊每周五停诊。"),
  ];
  for (const [i, place] of ["六和医院", "和美医院", "美医院"].entries()) {
    assert.deepEqual(suggestEvidence(place + "春季门诊什么时候停诊？", docs), [docs[i].id]);
  }
  const rates = [
    source("北岸分店 · 2025 年第二季度", "停车费 7 元。"),
    source("北岸分店 · 2025 年第一季度", "停车费 8 元。"),
  ];
  for (const quarter of ["Q2", "第二季度", "第2季度"]) {
    assert.deepEqual(
      suggestEvidence("请告诉我北岸分店2025年" + quarter + "停车费多少元？", rates),
      [rates[0].id],
    );
  }
});
test("数字相同但单位或数量级改变，不能直接判支持", () => {
  for (const bad of ["开支 30 元", "占比 30%", "共 30 万人"]) assert.ok(warning(bad, ["共 30 人"]));
  assert.equal(warning("共 30 人", ["实际参与者为 30人"]), "");
});
