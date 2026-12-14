"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2, Upload } from "lucide-react";

import { applyBackup, downloadBackup, parseBackup } from "@/lib/kb/backup";
import type { BackupFile } from "@/lib/kb/backup";

export function BackupActions() {
  const inputRef = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [backup, setBackup] = useState<BackupFile | null>(null);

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
      setNote(`已导出 ${counts.sources} 条素材、${counts.conflicts} 条冲突`);
    } catch {
      setNote("无法导出，请检查本地数据和下载权限");
    }
  };

  const preview = async (file: File) => {
    setBusy(true);
    setNote("");
    try {
      setBackup(parseBackup(await file.text()));
      dialog.current?.showModal();
    } catch (error) {
      setNote(error instanceof Error ? error.message : "无法读取备份");
    } finally {
      setBusy(false);
    }
  };

  function apply(mode: "merge" | "restore") {
    if (!backup) return;
    if (
      mode === "restore" &&
      !window.confirm("完整恢复会替换本机所有素材和判断，无法撤销。已保存当前备份并确认继续？")
    )
      return;
    try {
      const result = applyBackup(backup, mode);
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
        onClose={() => setBackup(null)}
        aria-label="选择导入方式"
        className="m-auto w-11/12 max-w-md rounded-2xl border border-white/10 bg-zinc-900 p-6 text-white backdrop:bg-black/70"
      >
        <h3 className="font-medium">导入知识库备份</h3>
        <p className="mt-2 text-sm text-white/70">
          备份含 {backup?.counts.sources} 条素材、{backup?.counts.conflicts}{" "}
          条冲突。不会更改模型配置。
        </p>
        <div className="mt-4 space-y-2">
          <button
            className="w-full rounded-xl bg-violet-400/15 p-3 text-left text-sm hover:bg-violet-400/25"
            onClick={() => apply("merge")}
          >
            合并导入
            <span className="mt-1 block text-xs text-white/70">
              保留本机素材和已写的判断，补齐缺失的记录。
            </span>
          </button>
          <button
            className="w-full rounded-xl border border-white/10 p-3 text-left text-sm hover:bg-white/5"
            onClick={() => apply("restore")}
          >
            完整恢复
            <span className="mt-1 block text-xs text-white/70">
              用备份替换本机素材和判断。适合换设备，请先导出当前数据。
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
