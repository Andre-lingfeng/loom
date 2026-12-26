import type { NextConfig } from "next";

// Only expose a validated source revision. No environment dump or model keys.
const ref = process.env.LOOM_BUILD_COMMIT ?? "";
if (ref && !/^[0-9a-f]{40}$/.test(ref)) {
  throw Error("LOOM_BUILD_COMMIT 需要完整的小写 Git 提交号");
}
const nextConfig: NextConfig = {
  env: { LOOM_BUILD_COMMIT: ref },
  poweredByHeader: false,
  // The public pages do not use on-demand regeneration. Keep the verified
  // standalone tree immutable, including on the first read of an HTML page.
  experimental: { isrFlushToDisk: false },
  // The only next/image assets are four small, local demo screenshots.
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
  reactStrictMode: true,
  serverExternalPackages: ["undici"],
  // 演示录屏时不要右下角的开发指示器
  devIndicators: false,
  // 父目录存在别的 lockfile，显式指定追踪根，避免 Next 误判工作区
  outputFileTracingRoot: process.cwd(),
  // 容器化部署（阿里云函数计算 / ECS）时产出 standalone 产物
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
};

export default nextConfig;
