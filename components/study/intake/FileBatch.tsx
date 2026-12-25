import { useState } from "react";
import { Check, ChevronDown, Files, ShieldCheck } from "lucide-react";
import type { Entry } from "@/lib/kb/importing/batch";
import { fileItem, type AddItems, type Destination } from "@/lib/kb/importing/plan";

export function FileBatch({
  entries,
  add,
  reset,
}: {
  entries: Entry[];
  add: AddItems;
  reset: () => void;
}) {
  const [rows, setRows] = useState(entries);
  const [destination, setDestination] = useState<Destination["kind"]>("library");
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const selected = rows.filter((r) => r.doc && r.selected);
  const failed = rows.filter((r) => !r.doc).length;
  const edit = (i: number, change: Partial<Entry>) => {
    setError("");
    setRows((old) => old.map((row, n) => (n === i ? { ...row, ...change } : row)));
  };
  return (
    <form
      className="lm-import lm-batch"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          add(
            selected.map((r) => fileItem(r.doc!)),
            destination === "study" ? { kind: "study", question } : { kind: destination },
          );
        } catch (e) {
          setError(e instanceof Error ? e.message : "未保存，请检查文件。");
        }
      }}
    >
      <div className="lm-batch-head">
        <div>
          <Files size={17} />
          <b>
            已选 {selected.length} / {rows.length} 份
          </b>
          {failed > 0 && <span>{failed} 份已跳过</span>}
        </div>
        <button type="button" className="lm-inline" onClick={reset}>
          重新选择
        </button>
      </div>
      <div className="lm-batch-list">
        {rows.map(({ filename, error, doc, selected }, i) => (
          <div className={"lm-batch-row" + (doc ? "" : " lm-skipped")} key={i}>
            <input
              aria-label={"选中 " + filename}
              type="checkbox"
              checked={selected}
              disabled={!doc}
              onChange={(e) => edit(i, { selected: e.target.checked })}
            />
            {doc ? (
              <details>
                <summary>
                  <span>
                    <strong>{doc.title || "请填写标题"}</strong>
                    <small>
                      {doc.format === "docx"
                        ? "Word"
                        : doc.format === "markdown"
                          ? "Markdown"
                          : doc.format.toUpperCase()}{" "}
                      · {doc.text.trim().length.toLocaleString("zh-CN")} 字
                    </small>
                  </span>
                  <ChevronDown size={15} />
                </summary>
                <p>{filename}</p>
                <label>
                  标题
                  <input
                    aria-label={"修改标题 " + filename}
                    maxLength={180}
                    value={doc.title}
                    onChange={(e) => edit(i, { doc: { ...doc, title: e.target.value } })}
                  />
                </label>
                <p className="lm-batch-extract">
                  {doc.text.slice(0, 280)}
                  {doc.text.length > 280 ? "…" : ""}
                </p>
              </details>
            ) : (
              <div>
                <strong>{filename}</strong>
                <p>{error}</p>
              </div>
            )}
          </div>
        ))}
      </div>
      <fieldset>
        <legend>保存后</legend>
        {(
          [
            ["library", "仅加入素材库"],
            ["attach", "加入当前研究"],
            ["study", "单独新建研究"],
          ] as const
        ).map(([id, label]) => (
          <label className="lm-tick" key={id}>
            <input
              type="radio"
              name="destination"
              value={id}
              checked={destination === id}
              onChange={() => setDestination(id)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {destination === "study" && (
        <label>
          研究问题
          <textarea
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={135}
            placeholder="只对照勾选的这组材料…"
          />
        </label>
      )}
      <p className="lm-batch-private">
        <ShieldCheck size={15} />
        在本机读取，只把勾选的素材保存在此浏览器。
      </p>
      {error && (
        <p className="lm-cloud-error" role="alert">
          {error}
        </p>
      )}
      <div className="lm-actions">
        <span>
          共 {selected.reduce((n, r) => n + r.doc!.text.trim().length, 0).toLocaleString("zh-CN")}{" "}
          字
        </span>
        <button
          className="lm-primary"
          disabled={
            !selected.length ||
            selected.some((r) => !r.doc!.title.trim()) ||
            (destination === "study" && !question.trim())
          }
        >
          <Check size={16} />
          保存 {selected.length} 份素材
        </button>
      </div>
    </form>
  );
}
