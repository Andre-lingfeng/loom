"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2, Upload } from "lucide-react";

import { capture } from "@/lib/kb/persistence";
import { restoreBackup, downloadBackup, reviewBackup } from "@/lib/kb/backup";
import type { BackupReview } from "@/lib/kb/backup";

export function BackupActions() {
  const snapshot = useRef<ReturnType<typeof capture> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [review, setReview] = useState<BackupReview | null>(null);
  const backup = review?.backup;

  useEffect(() => {
    try {
      const result = sessionStorage.getItem("loom.backup.notice");
      if (result) setNote(result);
      const timer = setTimeout(() => {
        try {
          sessionStorage.removeItem("loom.backup.notice");
        } catch {
          /* 可选提示 */
        }
      }, 0);
      return () => clearTimeout(timer);
    } catch {
      /* 不依赖会话存储完成恢复 */
    }
  }, []);

  const exportFile = () => {
    try {
      const counts = downloadBackup();
      setNote(
        `已导出 ${counts.sources} 条素材、${counts.conflicts} 条冲突、${counts.studies ?? 0} 项研究`,
      );
    } catch {
      setNote("无法导出，请检查本地数据和下载权限");
    }
  };

  const preview = async (file: File) => {
    setBusy(true);
    setNote("");
    try {
      snapshot.current = capture();
      setReview(reviewBackup(await file.text(), snapshot.current));
      dialog.current?.showModal();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "无法读取备份");
    } finally {
      setBusy(false);
    }
  };

  async function apply(mode: "merge" | "restore") {
    if (!backup || busy || !snapshot.current || !review?.[mode].allowed) return;
    if (
      mode === "restore" &&
      !window.confirm(
        "将替换本机素材和冲突。第 2 版备份还会替换研究记录。系统会先保存还原点，确认继续？",
      )
    )
      return;
    try {
      setBusy(true);
      const result = await restoreBackup(backup, mode, snapshot.current);
      const message =
        mode === "restore"
          ? "已完整恢复知识库"
          : `合并完成。新增 ${result.sources} 条素材，写入 ${result.conflicts} 条冲突，保留 ${result.kept} 条不同的本地判断。`;
      dialog.current?.close();
      try {
        sessionStorage.setItem("loom.backup.notice", message);
      } catch {
        /* optional */
      }
      window.location.reload();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "导入失败");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1">
      <button
        onClick={exportFile}
        className="flex items-center gap-1 px-1 py-1 text-xs text-white/60 hover:text-white"
      >
        <Download size={12} />
        导出备份
      </button>
      <button
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="flex items-center gap-1 px-1 py-1 text-xs text-white/60 hover:text-white disabled:opacity-50"
      >
        {busy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}导入备份
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void preview(file);
          event.target.value = "";
        }}
      />
      {note && !backup && (
        <p role="status" className="px-1 text-xs text-white/70">
          {note}
        </p>
      )}
      <dialog
        ref={dialog}
        onClose={() => setReview(null)}
        aria-label="选择导入方式"
        className="m-auto w-11/12 max-w-md rounded-2xl border border-white/10 bg-zinc-900 p-6 text-white backdrop:bg-black/70"
      >
        <h3 className="font-medium">导入知识库备份</h3>
        <p className="mt-2 text-sm text-white/70">
          备份含 {backup?.counts.sources} 条素材、{backup?.counts.conflicts} 条冲突、
          {backup?.counts.studies ?? 0}{" "}
          项研究。操作前会创建还原点，可在研究台「数据与备份」回退。模型设置保持不变。
        </p>
        <div className="mt-4 space-y-2">
          <button
            disabled={busy || !review?.merge.allowed}
            className="w-full rounded-xl disabled:opacity-70 bg-violet-400/15 p-3 text-left text-sm hover:bg-violet-400/25"
            onClick={() => apply("merge")}
          >
            合并导入
            <span className="mt-1 block text-xs text-white/70">
              {review &&
                (review.merge.allowed
                  ? `新增 ${review.merge.result.sources} 条素材、${review.merge.result.studies} 项研究。保留 ${review.merge.result.kept} 条不同的本机冲突判断。`
                  : review.merge.error)}
            </span>
          </button>
          <button
            disabled={busy || !review?.restore.allowed}
            className="w-full rounded-xl disabled:opacity-70 border border-white/10 p-3 text-left text-sm hover:bg-white/5"
            onClick={() => apply("restore")}
          >
            完整恢复
            <span className="mt-1 block text-xs text-white/70">
              {review && !review.restore.allowed
                ? review.restore.error
                : backup?.version === 1
                  ? "旧版备份保留本机研究，缺少所引材料时将停止。"
                  : "替换本机素材、判断和研究，建议先导出当前数据。"}
            </span>
          </button>
        </div>
        {note && (
          <p role="status" className="mt-3 text-xs text-amber-200">
            {note}
          </p>
        )}
        <div className="mt-5 flex justify-between text-xs">
          <button onClick={exportFile} className="text-violet-200">
            先导出当前数据
          </button>
          <button onClick={() => dialog.current?.close()}>取消</button>
        </div>
      </dialog>
    </div>
  );
}
