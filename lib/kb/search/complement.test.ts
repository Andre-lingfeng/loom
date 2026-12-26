import assert from "node:assert/strict";
import { test } from "node:test";
import { answerQuery } from "../answer.ts";
import { proposalsFor, resolveAnchor, previewAnchors, anchorAt, excerptsFor } from "../anchors.ts";
import { reviseResearch } from "../research.ts";
import { suggestEvidence, readBook, draftRefs } from "../study.ts";
import type { Source } from "../types.ts";

function note(id: string, title: string, text: string): Source {
  return { id, title, text, kind: "text", tags: [], summary: "", openedAt: 0, createdAt: 0 };
}

function check(query: string, sources: Source[], expected: Record<string, string>) {
  for (const order of [sources, [...sources].reverse()]) {
    const { citations } = answerQuery(query, order);
    const ids = citations.map((c) => c.sourceId);
    assert.deepEqual([...ids].sort(), Object.keys(expected).sort(), query);
    assert.deepEqual(suggestEvidence(query, order), ids);
    const picked = ids.map((id) => sources.find((d) => d.id === id)!);
    const proposals = proposalsFor(query, picked);
    for (const { sourceId, snippet } of citations) {
      const body = sources.find((s) => s.id === sourceId)!.text;
      assert.ok(body.includes(snippet) && snippet.length <= 120 && snippet.isWellFormed());
      assert.ok(snippet.includes(expected[sourceId]), snippet);
      const anchor = proposals.find((ref) => ref.sourceId === sourceId);
      assert.equal(anchor && resolveAnchor(anchor, picked)?.quote, snippet);
    }
  }
}

test("沿借用编号找归还记录，改动中间事实时跟着改选，签字时间不能当期限", () => {
  const q = "南站采访组领的是哪套录音器材？最晚几点归还，送到哪里？";
  const receipt = (kit: string) =>
    note("r", "外出安排", "南站采访组领走的是“" + kit + "”，上午八点我去签字。");
  const a = note("a", "松果三号 · 归还要求", "最迟下午四点送回大厅前台。");
  const b = note("b", "松果二号 · 归还要求", "最迟上午九点送回仓库。");
  const extra = note("c", "南站录音器材培训", "上午七点在车站对面集合。");
  check(q, [receipt("松果三号"), a, b, extra], { r: "松果三号", a: "四点送回大厅" });
  check(q, [receipt("松果二号"), a, b, extra], { r: "松果二号", b: "九点送回仓库" });
  check(q, [receipt("松果三号"), b, extra], {});
  check(q, [receipt("松果三号"), { ...a, supersededBy: "z" }, extra], {});
});

test("并列追问分配给各自的原句，不拿三篇相同主题的概述充数", () => {
  const list = [
    note("p", "社团招新 · 物料", "宣传单印了两百张，海报印了六十张。"),
    note("r", "社团招新 · 迎新", "签到台设在图书馆东侧入口。"),
    note("s", "社团招新 · 直播", "直播最晚下午三点结束。"),
    note("x", "社团招新 · 策划", "物料先放在礼堂，第二天再通知。"),
  ];
  check("社团招新的海报印了多少张，签到台在哪里，直播最晚几点结束？", list, {
    p: "六十张",
    r: "图书馆东侧",
    s: "三点结束",
  });
  check("社团招新时，签到台在哪里？直播最晚几点结束？", list.slice(0, 2), {});
});

test("同一篇已足够时不凑第二篇，时间和动作连续可复核", () => {
  const a = note("a", "编织班退课", "先填好退课申请。随后在周五下午三点前交到教务处。");
  const b = note("b", "编织班报名", "周六下午五点前交到社团。");
  check("编织班退课要先填什么申请，随后最晚几点交到哪里？", [a, b], { a: a.text });
});

test("明确要的是哪一类事实，无该字段时不推荐主题相似的材料", () => {
  const docs = [note("a", "小剧场演出记录", "演出持续了四十分钟。观众每人限领一张纪念票。")];
  check("小剧场演出最后的评分是多少分？", docs, {});
  check("小剧场演出一共发出了多少张纪念票？", docs, {});
  check("小剧场演出几点开场？", docs, {});
});

test("预览只记位置，刷新后按原文定位。不会代替人工选段，过期或重复的原话不猜位置", () => {
  const q = "值班表在哪里？";
  const src = note("a", "值班表", "旧值班表在前台。新值班表在西门。");
  const second = { ...src, id: "b", text: "另一条无关记录。" };
  const rows = [{ sourceId: src.id, snippet: "新值班表在西门。", score: 1, hits: 1 }];
  const preview = previewAnchors(rows, [src, second], [src.id]);
  assert.equal(preview.length, 1);
  assert.deepEqual(previewAnchors(rows, [src, second], ["b"]), []);
  assert.deepEqual(previewAnchors(rows, [{ ...src, text: src.text.repeat(2) }], [src.id]), []);
  const raw = JSON.stringify({
    active: "q",
    studies: [{ id: "q", question: q, ids: [src.id], preview, history: [] }],
    added: [],
    shared: true,
  });
  assert.ok(!raw.includes("西门"));
  const [study] = readBook(raw).studies;
  assert.deepEqual(draftRefs(study), []);
  const proposed = proposalsFor(q, [src], study.preview);
  const clips = excerptsFor([src], proposed, []);
  assert.equal(clips.get(src.id)?.quote, rows[0].snippet);
  assert.equal(clips.get(src.id)?.chosen, false);
  assert.deepEqual(proposalsFor(q, [{ ...src, text: src.text + "更新了。" }], study.preview), []);
  const explicit = anchorAt(src, 0, 8);
  assert.equal(excerptsFor([src], proposed, [explicit]).get(src.id)?.ref, explicit);
  assert.equal(reviseResearch(study, "什么时候值班？", undefined, 20).preview, undefined);
});

test("相邻编号、同前缀的名字和高命中标题不构成同一个对象", () => {
  const q = "南站采访组领的是哪套录音器材？最晚几点归还，送到哪里？";
  for (const [key, near] of [
    ["MX-61", "MX-610"],
    ["MX-610", "MX-61"],
    ["2A-07", "2A-070"],
    ["S8", "S81"],
    ["R42", "R4"],
    ["青禾五号", "青禾十五号"],
    ["器材箱三号", "器材箱十三号"],
    ["栀子", "栀子花"],
  ]) {
    const source = note("s", "场务通知", "南站采访组领的是“" + key + "”，北站的还在等分配。");
    const yes = note("y", key + " · 还机", "最晚下午四点前送回大厅前台。");
    const no = note("n", near + " · 还机", "最晚中午十二点前送回一楼值班室。");
    const decoy = note("z", "南站采访组领录音器材", "发放时间为上午八点，在摄影棚外排队。");
    check(q, [source, no, yes, decoy], { s: key, y: "四点前送回" });
    check(q, [source, no, decoy], {});
  }
});

test("同一领取记录提到两组时，取被问到的那一组的编号", () => {
  const q = "美工组借的是哪套工具？最晚几点归还？";
  const a = note("a", "领取记录", "摄影组借走了“CP-4”，美工组借走了“BZ-7”。");
  const b = note("b", "CP-4 还件", "今晚八点前归还。");
  const c = note("c", "BZ-7 还件", "周日下午四点前归还。");
  check(q, [a, b, c], { a: "BZ-7", c: "四点前归还" });
  check(q, [a, b], {});
});

test("只改链接追踪参数不能增加独立来源，未选中的争议材料不影响选材", () => {
  const q = "水果拼盘用哪种梨？场务组的茶水台放在哪里？";
  const a = { ...note("a", "水果拼盘", "水果拼盘用雪梨。"), url: "https://example.org/log?a=1" };
  const b = {
    ...note("b", "场务组", "茶水台放在楼梯口。"),
    url: "https://example.org/log?a=1&utm_source=group",
  };
  const unrelated = { ...note("c", "灯泡采购", "灯泡已经寄出。"), disputesWith: ["d"] };
  assert.ok(answerQuery(q, [a, b, unrelated]).citations.length <= 1);
  check(q, [a, { ...b, url: "https://example.org/log?a=2" }, unrelated], {
    a: "雪梨",
    b: "楼梯口",
  });
});

test("讲座时间不应填补归还期限，命中的条件要在同一次操作里", () => {
  const q = "版画组借的是哪套设备？最晚几点归还？";
  const a = note("a", "领用记录", "版画组借走了“KT-20”。");
  const b = note("b", "KT-20 · 归还说明", "讲座上午八点开始。\n\n归还时间另行通知。");
  check(q, [a, b], {});
  check(q, [a, { ...b, text: "讲座上午八点开始。\n\n请在周五下午三点前归还。" }], {
    a: "KT-20",
    b: "三点前归还",
  });
});

test("调换两个独立问题的顺序或输入语音空格仍找齐原文", () => {
  const a = note("a", "团购清单", "本周的小米买了二十袋，全部收进冷库。");
  const b = note("b", "运输安排", "小货车周一只停在仓库西门。");
  const other = note("c", "小米试吃", "煮小米粥需要三十分钟。");
  for (const q of [
    "小米买了多少袋？周一小货车停在哪里？",
    "周一小货车停在哪里？小米买了多少袋？",
    "小米买了多少袋 周一小货车停在哪里",
  ])
    check(q, [a, b, other], { a: "二十袋", b: "仓库西门" });
});

test("被合并或取代的同编号通知不能为缺失的记录补位", () => {
  const q = "出版组领的是哪套相机？最晚几点归还？";
  const a = note("a", "物料分配", "出版组领的是“R-12”。");
  const b = note("b", "R-12 · 还件", "最晚晚上七点归还。");
  check(q, [a, { ...b, absorbedBy: "new" }], {});
  check(q, [a, { ...b, supersededBy: "new" }], {});
  check(q, [a, b], { a: "R-12", b: "七点归还" });
});
