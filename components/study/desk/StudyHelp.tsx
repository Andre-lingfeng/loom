import { LoomMark } from "../Threadscape";
import { openWorkspace, pausedMessage } from "@/lib/kb/workspace";
import { getPoint, undo } from "@/lib/kb/checkpoint";
import type { Workspace } from "./useWorkspace";

export function Recovery({
  initialError,
  setInitialError,
}: Pick<Workspace, "initialError" | "setInitialError">) {
  const paused = initialError === pausedMessage;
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
            <button
              className="lm-primary"
              onClick={async () => {
                try {
                  await openWorkspace({ resume: true, study: true });
                  window.location.reload();
                } catch (e) {
                  setInitialError((e as Error).message);
                }
              }}
            >
              重新迁移
            </button>
            <button
              className="lm-outline"
              onClick={async () => {
                try {
                  const previous = await getPoint();
                  if (!previous) throw new Error("还原点不存在");
                  await undo("last", previous.at);
                  window.location.reload();
                } catch (e) {
                  setInitialError((e as Error).message);
                }
              }}
            >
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
      <article>
        <h3>查找并引用素材</h3>
        <p>
          在素材库里输入原文中的字词。标题、正文优先显示，收藏理由和标签单列。点素材可切换匹配位置，按段引用。只点「加入对照」会保留原有引用。「已引用」统计能从正式判断定位到的有效引用，包含历史版本。
        </p>
      </article>
      <article>
        <h3>选段与逐句核对</h3>
        <p>
          新导入的文字 PDF
          可以按页查找。长文会按研究问题选择一处连续片段，找不到明确位置时先展示开头。展开「核对发送内容」可换段。云端问答和简报会在本机标出待核对的句子。点「发送并核对」会单独调用模型，发送范围可提前查看。模型意见不会自动写入判断。
        </p>
      </article>
      <article>
        <h3>研究回顾</h3>
        <p>
          点「暂不判断」可以记下待补的证据。有已存判断时，先点「修改判断」。从左侧打开「研究回顾」，检查失效引用、主动补入的材料和本机正文匹配。忽略只隐藏该版本的提示。结束回顾后可在「已结束」恢复。在来源详情下方可查看引用过它的判断。
        </p>
      </article>
      <article>
        <h3>从一个问题开始</h3>
        <p>
          点击「新建研究」，从共享素材库中检索。点「添加素材」可以粘贴文字、读取网页、导入
          Word、PDF、文本文件或图片。点「调整素材」可以自行选取来源，也可以在素材库中查看全文。
        </p>
      </article>
      <article>
        <h3>怎样理解对照图</h3>
        <p>
          两张示例卡各以本研究的对照组耗时为
          100。条形长度表示相对耗时。两项研究使用不同的任务和样本，条形不能跨卡比较绝对时间。点「查看研究依据」可核对论文。
        </p>
      </article>
      <article>
        <h3>按需使用云端模型</h3>
        <p>
          在「云端分析」中选择关系与冲突、问答或简报。展开「核对发送内容」查看本次材料，点运行按钮后才会发送。云端重算只分析当前对照素材。结果在切换问题、更改素材或刷新页面时清除。AI
          结果不会写入你的判断。
        </p>
      </article>
      <article>
        <h3>选择判断依据</h3>
        <p>
          在「核对证据」中对照两份材料并记录理由。勾选「同时引用到判断草稿」可带入两处原文，核对记录会随笔记导出。点编号引用对应卡片的摘录，或在详情里逐段选择。每份素材可选一段，点已选摘录能核对上下文。证据不足时可先标为待补。「复制并附出处」只复制这次保存的问题、判断和已选摘录。导出研究笔记会包含草稿、历史及所有当前对照素材的摘要。
        </p>
      </article>
      <article>
        <h3>数据和快捷键</h3>
        <p>
          研究台与经典工作台在同一浏览器站点共享素材，已归档材料不参与新研究。清除网站数据前，请从「数据与备份」导出完整备份。⌘
          或 Ctrl + K 查找研究，⌘ 或 Ctrl + Enter 保存判断。
        </p>
      </article>
    </div>
  );
}
