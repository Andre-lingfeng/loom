import { test } from "node:test";
import assert from "node:assert/strict";
import { protectResearch } from "./protect.ts";
import { initialBook } from "./workspace-plan.ts";
import { seedSources } from "../seed.ts";
import { anchorAt } from "../anchors.ts";
import { postpone } from "../revisit.ts";

test("经典版删除素材时，同步清理闲置选材，保留草稿、待补说明与历史判据", () => {
  const sources = seedSources(),
    picked = sources.find((s) => s.id === "s7")!;
  const drop = { sources: sources.filter((s) => s !== picked) };
  const book = initialBook(sources);
  const raw = JSON.stringify(book);
  assert.deepEqual(protectResearch(drop, sources, raw).book!.studies[0].ids, ["s8"]);
  assert.equal(JSON.stringify(book), raw);
  const current = book.studies[0];
  for (const guarded of [
    { ...current, draft: "未完成的说明" },
    postpone(current, 1, "等待确认时间"),
    { ...current, refs: [anchorAt(picked, 0, 3)] },
    {
      ...current,
      ids: ["s8"],
      history: [{ at: 1, question: current.question, ids: current.ids, text: "已保存" }],
    },
  ]) {
    const state = JSON.stringify({ ...book, studies: [guarded] });
    assert.throws(() => protectResearch(drop, sources, state), /已保留/);
    assert.ok(!("book" in drop));
  }
});
test("只改收藏理由或访问日期不重写研究，PDF 页码、正文或标题不同必须重新检查", () => {
  const source = {
    ...seedSources().find((s) => s.id === "s7")!,
    kind: "file" as const,
    format: "pdf" as const,
    pageStarts: [{ page: 1, start: 0 }],
  };
  const book = initialBook([source]);
  book.studies[0].ids = [source.id];
  book.studies[0].draft = "尚未提交";
  const raw = JSON.stringify(book);
  const meta = { sources: [{ ...source, intent: "重新核对", openedAt: 30 }] };
  assert.equal(protectResearch(meta, [source], raw), meta);
  for (const edit of [
    { pageStarts: [{ page: 3, start: 0 }] },
    { text: "已改写" },
    { title: "新标题" },
  ])
    assert.throws(
      () => protectResearch({ sources: [{ ...source, ...edit }] }, [source], raw),
      /已保留/,
    );
});
