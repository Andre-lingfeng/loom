"use client";
import { useLocalFile } from "./runtime";
import { useEffect, useRef, useState } from "react";
import { ArchiveRestore, Download, FolderInput, History, RotateCcw } from "lucide-react";
import { buildBackup, downloadBackup, parseBackup, restoreBackup } from "@/lib/kb/backup";
import type { BackupFile, ImportMode } from "@/lib/kb/backup";
import { getPoint, undo } from "@/lib/kb/checkpoint";
import type { Slot } from "@/lib/kb/checkpoint";

import type { RawState } from "@/lib/kb/persistence";

type PointInfo = { slot: Slot; label: string; at: number };
export function DataPanel({
  disabled,
  baseline,
}: {
  disabled: boolean;
  baseline: RawState | null;
}) {
  const localFile = useLocalFile();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [counts, setCounts] = useState<BackupFile["counts"]>();
  const [points, setPoints] = useState<PointInfo[]>([]);
  const [backup, setBackup] = useState<BackupFile>();
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    try {
      setCounts(buildBackup().counts);
    } catch (e) {
      setError((e as Error).message);
    }
    Promise.all(
      (["last", "migration"] as Slot[]).map(async (slot) => {
        const p = await getPoint(slot);
        return p ? { slot, label: p.label, at: p.at } : null;
      }),
    )
      .then((values) => setPoints(values.filter((p): p is PointInfo => !!p)))
      .catch(() => setError("还原点不可用，请检查浏览器存储权限。"));
  }, []);
  const summary = (c: BackupFile["counts"]) =>
    c.sources +
    " 条素材 · " +
    c.conflicts +
    " 条冲突 · " +
    (c.studies ?? 0) +
    " 项研究 · " +
    (c.judgments ?? 0) +
    " 条判断";
  async function action(doWork: () => Promise<unknown>) {
    if (busy) return;
    setError("");
    setNote("");
    setBusy(true);
    try {
      await doWork();
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  function apply(mode: ImportMode) {
    if (!backup || !baseline) return;
    if (
      mode === "restore" &&
      !window.confirm(
        backup.version === 1
          ? "将替换素材和冲突，保留本机研究。是否继续？"
          : "将替换当前全部素材、冲突和研究记录，包括草稿。是否继续？",
      )
    )
      return;
    void action(() => restoreBackup(backup, mode, baseline));
  }
  return (
    <div className="lm-data">
      <section>
        <b>此浏览器中的数据</b>
        <p>{counts ? summary(counts) : "正在检查…"}</p>
        <p>
          备份包含素材正文、图片缩略图、冲突处理记录、研究、草稿、待补证据、回顾状态、核对记录和历史引用。不含原文件、临时分析结果或模型设置。
        </p>
        <div className="lm-data-buttons">
          <button
            className="lm-primary"
            disabled={busy || !counts}
            onClick={() => {
              try {
                downloadBackup();
                setNote("已生成 JSON 备份，请妥善保管。");
                setError("");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <Download size={15} />
            导出完整备份
          </button>
          <button
            className="lm-outline"
            disabled={busy || disabled}
            onClick={() => file.current?.click()}
          >
            <FolderInput size={16} />
            导入备份
          </button>
          <input
            hidden
            type="file"
            accept=".json,application/json"
            ref={file}
            aria-label="选择备份文件"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setBusy(true);
              setError("");
              setBackup(undefined);
              setNote("");
              try {
                setBackup(parseBackup(await f.text()));
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>
      </section>
      {backup && (
        <section className="lm-review-backup">
          <b>待导入 · 第 {backup.version} 版备份</b>
          <p>{summary(backup.counts)}</p>
          <p>
            合并会保留本机冲突判断，同一研究的不同版本会分别保存。完整恢复将替换
            {backup.version === 1
              ? "素材和冲突，保留本机研究。若缺少被引用的材料会停止。"
              : "当前所有记录和草稿。"}
            操作前将自动建立还原点。
          </p>
          <div className="lm-data-buttons">
            <button
              disabled={disabled || busy}
              className="lm-primary"
              onClick={() => apply("merge")}
            >
              合并导入
            </button>
            <button
              disabled={disabled || busy}
              className="lm-outline"
              onClick={() => apply("restore")}
            >
              <ArchiveRestore size={15} />
              完整恢复
            </button>
            <button className="lm-inline" disabled={busy} onClick={() => setBackup(undefined)}>
              取消
            </button>
          </div>
        </section>
      )}
      {error && (
        <p className="lm-cloud-error" role="alert">
          {error}
        </p>
      )}
      {note && <p role="status">{note}</p>}
      <section>
        <b>
          <History size={16} /> 本机还原点
        </b>
        <p>保留迁移前和最近一次导入或回退前的数据。清除网站数据会一并清除还原点。</p>
        {!points.length && <p>暂无还原点。</p>}
        {points.map((p) => (
          <div className="lm-point" key={p.slot}>
            <div>
              {p.label}
              <small>{new Date(p.at).toLocaleString("zh-CN")}</small>
            </div>
            <button
              className="lm-outline"
              disabled={busy || disabled}
              onClick={() => {
                if (
                  !baseline ||
                  !window.confirm(
                    "将回到「" + p.label + "」。当前记录会另存为最近的还原点，确认回退？",
                  )
                )
                  return;
                void action(() => undo(p.slot, p.at, baseline));
              }}
            >
              <RotateCcw size={14} />
              回退
            </button>
          </div>
        ))}
      </section>
      {localFile ? (
        <p>移动或重命名 HTML 文件前，请先导出完整备份。浏览器可能按文件路径分开保存数据。</p>
      ) : (
        <a href="/kb">在经典工作台管理归档与冲突记录 →</a>
      )}
    </div>
  );
}
