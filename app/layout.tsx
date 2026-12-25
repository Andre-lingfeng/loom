import type { Metadata, Viewport } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "织识 Loom · 个人研究台",
  description:
    "整理自己的资料，围绕问题找原文、核对证据、留下可回看的判断。",
};

export const viewport: Viewport = {
  themeColor: "#fbfbf8",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
