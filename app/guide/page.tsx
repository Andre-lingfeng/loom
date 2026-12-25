import type { Metadata } from "next";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { LoomMark, Threadscape } from "@/components/study/Threadscape";
import { guide } from "@/components/study/guide";
import "./guide.css";

export const metadata: Metadata = {
  title: "使用手册 · 织识 Loom",
  description: "从一份原始笔记出发，完成资料检索、引文核对、判断与恢复。",
};

const chapters = [
  {
    title: "建立素材库",
    practice:
      "先用两份公开文档练习。导入后打开素材库，核对标题和末段是否齐全，再用「我的资料」创建自己的第一个问题。",
  },
  {
    title: "查找与核对原文",
    practice:
      "试着用同一个关键词找出两处不同段落。在第二处选中一句话，引用到草稿，再点编号回查。确认它回到你选的那一处。",
  },
  {
    title: "保存与复查判断",
    practice:
      "先写下你的判断适用于谁、什么任务和哪段时间。加入新的对照材料后再保存一次，到历史记录里比较两版各自依据的原文。",
  },
  {
    title: "备份与离线使用",
    practice:
      "导出一份完整备份。在没有重要数据的另一浏览器中试着导入，核对资料数量、判断版本和一条引文。核对成功后再清理旧设备。",
  },
];

export default function Guide() {
  return (
    <div className="loom-handbook" id="top">
      <header>
        <a href="/study">
          <LoomMark />
          织识 Loom
        </a>
        <a href="/study">
          <ArrowLeft size={16} />
          返回研究台
        </a>
      </header>
      <main>
        <div className="lh-title">
          <Threadscape />
          <span>织识 Loom · 网页版</span>
          <h1>使用手册</h1>
          <p>从导入第一份笔记，到保存一条有出处的判断。</p>
        </div>
        <div className="lh-inner">
          <aside>
            <nav aria-label="手册目录">
              <strong>目录</strong>
              {guide.map((chapter, i) => (
                <a key={chapter.id} href={"#" + chapter.id}>
                  <span>0{i + 1}</span>
                  {chapter.title}
                </a>
              ))}
              <span className="lh-print-hint">Ctrl / ⌘ + P 打印或另存为 PDF</span>
            </nav>
          </aside>
          <div className="lh-content">
            {chapters.map((unit, index) => (
              <section className="lh-unit" key={unit.title}>
                <div className="lh-sheet">
                  <Threadscape prefix={"sheet-" + index} />
                  <span>织识 Loom　 /　网页使用手册</span>
                  <strong>{unit.title}</strong>
                  <em>
                    0{index + 1}　/　0{chapters.length}
                  </em>
                </div>
                {guide.slice(index * 2, index * 2 + 2).map((chapter, i) => (
                  <article key={chapter.id} id={chapter.id}>
                    <h2>
                      <span>0{index * 2 + i + 1}</span>
                      {chapter.title}
                    </h2>
                    <p>{chapter.lead}</p>
                    <ul>
                      {chapter.tips.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  </article>
                ))}
                <div className="lh-exercise">
                  <strong>试一试</strong>
                  <p>{unit.practice}</p>
                </div>
              </section>
            ))}
            <footer>
              <a href="#top">回到顶部</a>
              <a href="/third-party-licenses.txt">第三方许可</a>
              <a href="/study">
                打开研究台
                <ArrowUpRight size={16} />
              </a>
            </footer>
          </div>
        </div>
      </main>
    </div>
  );
}
