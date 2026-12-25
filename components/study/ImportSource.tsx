"use client";
import { Check, FileUp, ImageIcon, Link2, LoaderCircle, Type, ScanText } from "lucide-react";
import { documentAccept } from "@/lib/kb/importing/documents";
import { FileBatch } from "./intake/FileBatch";
import { useSourceIntake, type IntakeOptions } from "./intake/useSourceIntake";

const options = [
  { id: "text", name: "粘贴", icon: Type },
  { id: "file", name: "文件", icon: FileUp },
  { id: "url", name: "网页", icon: Link2 },
  { id: "image", name: "图片", icon: ImageIcon },
] as const;

export function ImportSource(props: IntakeOptions) {
  const {
    localFile,
    kind,
    title,
    setTitle,
    url,
    setUrl,
    body,
    editBody,
    intent,
    setIntent,
    batch,
    error,
    busy,
    hint,
    setHint,
    attach,
    setAttach,
    image,
    visionName,
    missingVisionKey,
    reset,
    files,
    fetchUrl,
    transcribe,
    save,
  } = useSourceIntake(props);
  if (batch) return <FileBatch entries={batch} add={props.add} reset={() => reset("file")} />;
  return (
    <form
      className="lm-import"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        files(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="lm-switch lm-file-tabs" role="group" aria-label="导入方式">
        {options
          .filter((tab) => !localFile || tab.id === "file" || tab.id === "text")
          .map((tab) => (
            <button
              type="button"
              key={tab.id}
              disabled={!!busy}
              aria-pressed={kind === tab.id}
              onClick={() => {
                if (
                  tab.id !== kind &&
                  (!(body || image || title || url) ||
                    window.confirm("切换方式会清空当前素材内容，继续吗？"))
                )
                  reset(tab.id);
              }}
            >
              <tab.icon size={15} />
              {tab.name}
            </button>
          ))}
      </div>
      {(kind === "file" || kind === "image") && (
        <label className="lm-drop">
          {image ? <img src={image.thumb} alt="待导入的图片" /> : <FileUp size={22} />}
          <b>{kind === "image" ? "选择图片或拖到这里" : "选择文件或拖到这里"}</b>
          <span>
            {kind === "image"
              ? "JPG、PNG 或 WebP · 仅在本机生成缩略图"
              : "Word (.docx)、PDF、TXT、Markdown · 可多选，仅本机读取"}
          </span>
          <input
            type="file"
            disabled={!!busy}
            multiple={kind === "file"}
            accept={kind === "image" ? "image/jpeg,image/png,image/webp" : documentAccept}
            onChange={(e) => {
              files(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </label>
      )}
      {kind === "url" && (
        <>
          <label>
            网页地址
            <input
              type="url"
              required
              value={url}
              disabled={!!busy}
              placeholder="https://"
              onChange={(e) => {
                setUrl(e.target.value);
                if (hint) setHint("来源地址已修改，正文保持原样。请核对或重新提取。");
              }}
            />
          </label>
          <div className="lm-fetch">
            <p>点击后由服务器读取网址。请勿填写带有登录令牌的链接，也可手动粘贴正文。</p>
            <button
              type="button"
              className="lm-outline"
              disabled={!!busy || !url.trim()}
              onClick={fetchUrl}
            >
              提取网页正文
            </button>
          </div>
        </>
      )}
      {image && (
        <div className="lm-fetch">
          <p>
            {missingVisionKey ? (
              "视觉模型使用独立地址，请先在经典工作台填写对应密钥，或手动输入正文。"
            ) : (
              <>可手动填写正文。点击识别后会将压缩图片发送给{visionName}，可能计费。</>
            )}
          </p>
          <button
            type="button"
            className="lm-outline"
            disabled={!!busy || missingVisionKey}
            onClick={transcribe}
          >
            <ScanText size={15} />
            识别文字
          </button>
        </div>
      )}
      {busy && (
        <p role="status" className="lm-fetch">
          <LoaderCircle size={15} className="lm-spin" />
          {busy}
        </p>
      )}
      {hint && <p className="lm-ingest-note">{hint}</p>}
      <label>
        标题
        <input
          required
          disabled={!!busy}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          data-focus
          maxLength={180}
          placeholder="给素材起个名字"
        />
      </label>
      <label>
        素材正文
        <textarea
          required
          disabled={!!busy}
          value={body}
          onChange={(e) => editBody(e.target.value)}
          rows={5}
          placeholder="粘贴原文、读书笔记或访谈摘录…"
        />
      </label>
      {body && <small>{body.length.toLocaleString("zh-CN")} 字 · 可在保存前编辑</small>}
      {kind !== "url" && (
        <label>
          来源链接（选填）
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
          />
        </label>
      )}
      <label>
        收藏理由（选填）
        <input
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
          placeholder="准备在哪个问题上用到它？"
        />
      </label>
      <label className="lm-tick">
        <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
        加入当前研究
      </label>
      {error && (
        <p role="alert" className="lm-cloud-error">
          {error}
        </p>
      )}
      <div className="lm-actions">
        <span>保存至本机素材库</span>
        <button className="lm-primary" disabled={!!busy}>
          <Check size={16} />
          保存素材
        </button>
      </div>
    </form>
  );
}
