import assert from "node:assert/strict";
import test from "node:test";
import { backupFromSnapshot, parseBackup, type BackupFile } from "./format.ts";
import { planBackup, previewBackup } from "./plan.ts";
import { initialBook } from "../storage/workspace-plan.ts";
import { seedSources } from "../seed.ts";
import type { Source } from "../types.ts";

const iso = "2026-01-10T12:30:00Z";
function make(sources: Source[], draft?: string) {
  const book = initialBook(sources);
  book.studies[0].draft = draft;
  return backupFromSnapshot(
    {
      paused: null,
      book: JSON.stringify(book),
      seed: "2",
      sources: JSON.stringify(sources),
      conflicts: "[]",
      edges: null,
    },
    iso,
  );
}

test("纯函数预览与最终导入使用同一规则，合并不同草稿不改动输入或重复添加", () => {
  const base = seedSources();
  const extra = { ...base[0], id: "record", text: "观测记录" };
  const current = make(base, "我正在写的内容");
  const incoming = make([...base, extra], "此前的想法");
  const before = JSON.stringify([current, incoming]);
  const preview = previewBackup(current, incoming);
  assert.ok(preview.merge.allowed && preview.restore.allowed);
  const { changes, result } = planBackup(current, incoming, "merge");
  assert.deepEqual(preview.merge.result, result);
  assert.deepEqual([result.studies, result.sources, result.skipped], [1, 1, base.length]);
  assert.equal(changes.book?.studies[0].draft, "我正在写的内容");
  assert.equal(changes.book?.studies.at(-1)?.draft, "此前的想法");
  const merged: BackupFile = { ...current, sources: changes.sources, notebook: changes.book };
  const retry = planBackup(merged, incoming, "merge");
  assert.deepEqual(retry.changes.book, changes.book);
  assert.equal(retry.result.sources + retry.result.studies, 0);
  assert.equal(JSON.stringify([current, incoming]), before);
});

test("同编号异文阻止合并，但新版备份可以独立恢复，旧版无法顶替研究引用", () => {
  const original = seedSources();
  const current = make(original);
  const different = original.map((s) => (s.id === "s7" ? { ...s, text: "另一个版本" } : s));
  const incoming = make(different);
  const preview = previewBackup(current, incoming);
  assert.equal(preview.merge.allowed, false);
  assert.equal(preview.restore.allowed, true);
  const old = parseBackup(
    JSON.stringify({ format: "loom-backup", version: 1, sources: different, conflicts: [] }),
  );
  const blocked = previewBackup(current, old);
  assert.ok(!blocked.merge.allowed && !blocked.restore.allowed);
  assert.match(blocked.merge.error, /同一 ID/);
  assert.match(blocked.restore.error, /旧版备份/);
});

test("序列化只取数据字段，丢弃历史误带的凭据字段并核验校验值", () => {
  const [item] = seedSources();
  const snapshot = make([
    {
      ...item,
      ...{ apiKey: "unwanted", nested: { visionApiKey: "unwanted", password: "unwanted" } },
    },
  ]);
  const text = JSON.stringify(snapshot);
  assert.doesNotMatch(text, /unwanted/);
  assert.deepEqual(parseBackup(text), snapshot);
  assert.throws(() => parseBackup(text.replace(iso, "2026-01-11")), /校验/);
});
