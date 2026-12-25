import type { Metadata } from "next";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { LoomMark, Threadscape } from "@/components/study/Threadscape";
import { guide } from "@/components/study/guide";
import "./guide.css";

export const metadata: Metadata = {
  title: "使用手册 · 织识 Loom",
  description: "从一份原始笔记出发，完成资料检索、引文核对、判断与恢复。",
};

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
            </nav>
          </aside>
          <div className="lh-content">
            {guide.map((chapter, i) => (
              <article key={chapter.id} id={chapter.id}>
                <h2>
                  <span>0{i + 1}</span>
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
            <footer>
              <a href="#top">回到顶部</a>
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
