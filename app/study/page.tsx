import type { Metadata, Viewport } from "next";
import { StudyDesk } from "@/components/study/StudyDesk";
import "./study.css";
import "./cloud.css";
import "./library.css";
import "./imports.css";
import "./review.css";
import "./revisit.css";
import "./catalog.css";
import "./research.css";
import "./reader.css";

export const metadata: Metadata = {
  title: "织识 Loom · 研究台",
  description: "带着问题阅读证据，对照研究条件，留下自己的判断。",
};
export const viewport: Viewport = { themeColor: "rgb(250 249 245)" };

export default function StudyPage() {
  return <StudyDesk />;
}
