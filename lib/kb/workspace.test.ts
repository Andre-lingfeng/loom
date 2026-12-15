import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { applyBackup, buildBackup, parseBackup } from "./backup.ts";
import { anchorAt, resolveAnchor } from "./anchors.ts";
import { capture, keys, persist, ensureCurrent } from "./persistence.ts";
import { planWorkspace, openWorkspace, pausedMessage } from "./workspace.ts";
import { dismiss, postpone } from "./revisit.ts";
import { exampleBook, type Notebook } from "./study.ts";
import { seedSources } from "./seed.ts";
import type { Source } from "./types.ts";

let failure = "";
beforeEach(() => {
  failure = "";
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (k === failure) throw Error("quota");
        values.set(k, v);
      },
      removeItem: (k: string) => values.delete(k),
    },
  });
});

const first: Source = {
  id: "u1",
  kind: "text",
  title: "记录",
  text: "一段实测记录。",
  summary: "实测",
  tags: ["实测"],
  createdAt: 1,
  openedAt: 2,
};
function previous() {
  const book = exampleBook();
  const s = book.studies[0];
  book.added = [first];
  s.ids = [first.id];
  s.draft = "保留草稿";
  s.starred = true;
  s.refs = [anchorAt(first, 2, 4)];
  s.history = [{ text: "此前的判断", at: 11, ids: s.ids, question: s.question, refs: s.refs }];
  return book;
}
function prepare() {
  const planned = planWorkspace({ ...capture(), book: JSON.stringify(previous()) });
  persist({ sources: planned.sources, book: planned.book, seed: 2 });
  return planned;
}

test("旧研究与经典版编号相同、正文不同，保留两份并重定位草稿和判断", () => {
  persist({ sources: [{ ...first, text: "另一次测量。" }], book: previous(), seed: 2 });
  const before = capture();
  const { sources, book, migrating } = planWorkspace(before);
  assert.deepEqual(capture(), before);
  assert.ok(migrating);
  assert.deepEqual(book.added, []);
  assert.equal(sources.filter((s) => s.title === first.title).length, 2);
  const study = book.studies[0];
  assert.notEqual(study.ids[0], "u1");
  for (const item of [study, ...study.history]) {
    assert.equal(item.ids[0], item.refs![0].sourceId);
    assert.equal(resolveAnchor(item.refs![0], sources)?.quote, "实测");
  }
  assert.equal(study.draft, "保留草稿");
  assert.ok(study.starred);
  persist({ book, sources, seed: 2 });
  const next = planWorkspace(capture());
  assert.equal(next.migrating, false);
  assert.equal(next.sources.length, sources.length);
});
test("同一份素材只存一次，损坏引文在迁移写入前被拦截", () => {
  const book = previous();
  persist({ sources: [first], book, seed: 2 });
  assert.equal(planWorkspace(capture()).sources.filter((s) => s.id === "u1").length, 1);
  book.studies[0].refs![0].start = 88;
  persist({ book });
  const before = capture();
  assert.throws(() => planWorkspace(before), /引用/);
  assert.deepEqual(capture(), before);
});
test("已清空的素材库不播种，首次进入研究台可完整备份", async () => {
  persist({ sources: [], seed: 2 });
  await openWorkspace({ study: true });
  const file = buildBackup();
  assert.equal(file.counts.sources, 0);
  assert.equal(file.counts.studies, 3);
  assert.ok(file.notebook?.studies.every((s) => !s.ids.length));
});
test("第二版备份往返后保留星标、判断、草稿与引用，无设置或凭据", () => {
  const { book, sources } = prepare();
  localStorage.setItem("loom.config.v1", '{"apiKey":"dummy-credential"}');
  const bytes = JSON.stringify(buildBackup());
  assert.ok(!bytes.includes("dummy-credential"));
  const file = parseBackup(JSON.stringify(parseBackup(bytes)));
  assert.equal(file.counts.judgments, 1);
  assert.equal(file.counts.studies, 3);
  persist({ book: null, sources: [] });
  applyBackup(file, "restore");
  assert.deepEqual(JSON.parse(capture().book!), JSON.parse(JSON.stringify(book)));
  assert.equal(JSON.parse(capture().sources!).length, sources.length);
  assert.equal(
    resolveAnchor(file.notebook!.studies[0].history[0].refs![0], file.sources)?.quote,
    "实测",
  );
  assert.throws(() => parseBackup(bytes.replace("保留草稿", "新草稿")), /校验/);
});
test("合并同一研究的不同版本，连续导入不产生重复副本", () => {
  const { book } = prepare();
  const older = parseBackup(JSON.stringify(buildBackup()));
  book.studies[0].draft = "新版草稿";
  persist({ book });
  assert.equal(applyBackup(older).studies, 1);
  assert.equal(applyBackup(older).studies, 0);
  const current = buildBackup().notebook!;
  assert.equal(current.studies.length, 4);
  assert.equal(current.studies[0].draft, "新版草稿");
  assert.equal(current.studies.at(-1)?.draft, "保留草稿");
});
test("第一版恢复保留研究，素材缺失或同 ID 更换内容时不写入", () => {
  const { sources } = prepare();
  const file = (items: Source[]) =>
    parseBackup(
      JSON.stringify({ format: "loom-backup", version: 1, sources: items, conflicts: [] }),
    );
  const before = capture();
  assert.throws(() => applyBackup(file(seedSources()), "restore"), /缺失/);
  assert.throws(
    () =>
      applyBackup(
        file(sources.map((s) => (s.id === "u1" ? { ...s, text: "换了内容" } : s))),
        "restore",
      ),
    /引用/,
  );
  assert.deepEqual(capture(), before);
  applyBackup(file(sources), "restore");
  assert.equal(capture().book, before.book);
});
test("并发改动、写入配额不足和迁移暂停均不覆盖本机原始记录", async () => {
  prepare();
  const prior = capture();
  persist({ conflicts: [] });
  assert.throws(() => ensureCurrent(prior), /刷新/);
  const before = capture();
  failure = keys.sources;
  assert.throws(
    () =>
      persist({ book: null, sources: [...seedSources(), { ...first, text: "大".repeat(5000) }] }),
    /未保存/,
  );
  assert.deepEqual(capture(), before);
  persist({ paused: true });
  const paused = capture();
  await assert.rejects(openWorkspace(), new RegExp(pausedMessage));
  assert.deepEqual(capture(), paused);
});
test("备份还原待补问题、忽略版本、维持原判日期与已结束状态，合并不重复", () => {
  const book: Notebook = prepare().book;
  const s = book.studies[0];
  s.history[0].confirmedAt = 23;
  book.studies[0] = { ...dismiss(postpone(s, 30, "团队维护记录"), first), closedAt: 50 };
  persist({ book });
  const bytes = JSON.stringify(buildBackup());
  const file = parseBackup(bytes);
  persist({ book: null, sources: [] });
  applyBackup(file, "restore");
  assert.deepEqual(JSON.parse(capture().book!), JSON.parse(JSON.stringify(book)));
  assert.equal(applyBackup(file, "merge").studies, 0);
  assert.throws(() => parseBackup(bytes.replace("团队维护记录", "篡改")), /校验/);
});
