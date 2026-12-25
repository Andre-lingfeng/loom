import { guide } from "../guide";
import { LoomMark } from "../Threadscape";
import type { Workspace } from "./useWorkspace";

export function Recovery({
  initialError,
  recover,
  paused,
}: Pick<Workspace, "initialError" | "recover" | "paused">) {
  return (
    <main className="loom-desk lm-rescue">
      <section>
        <LoomMark />
        <h1>{paused ? "已回退到迁移前" : "本机数据未载入"}</h1>
        <p>
          {paused
            ? "旧版原始数据已恢复。重新合并后即可继续使用共享素材库。"
            : initialError + "。原数据已保留，本页已停止写入。"}
        </p>
        {paused ? (
          <>
            <button className="lm-primary" onClick={() => recover("resume")}>
              重新迁移
            </button>
            <button className="lm-outline" onClick={() => recover("undo")}>
              撤销回退
            </button>
          </>
        ) : (
          <button className="lm-outline" onClick={() => window.location.reload()}>
            重新读取
          </button>
        )}
      </section>
    </main>
  );
}

export function StudyHelp() {
  return (
    <div className="lm-log">
      <a className="lm-outline" href="/guide" target="_blank" rel="noopener noreferrer">
        打开完整版使用手册 ↗
      </a>
      {guide.map((chapter) => (
        <article key={chapter.id}>
          <h3>{chapter.title}</h3>
          <p>{chapter.lead}</p>
        </article>
      ))}
    </div>
  );
}
