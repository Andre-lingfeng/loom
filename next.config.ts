import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Only the isolated design preview opens on the new workbench.
  async rewrites() {
    return {
      beforeFiles:
        process.env.LOOM_STUDY_PREVIEW === "1" ? [{ source: "/", destination: "/study" }] : [],
      afterFiles: [],
      fallback: [],
    };
  },
  // 演示录屏时不要右下角的开发指示器
  devIndicators: false,
  // 父目录存在别的 lockfile，显式指定追踪根，避免 Next 误判工作区
  outputFileTracingRoot: process.cwd(),
  // 容器化部署（阿里云函数计算 / ECS）时产出 standalone 产物
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
};

export default nextConfig;
