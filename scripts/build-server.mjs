// Prepare a Node server for the same platform. Build from a clean checkout and
// inject secrets only at runtime. Never put a user's .env files in this package.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";

const root = resolve(".next/standalone");
const envFile = (dir) =>
  readdirSync(dir).some((name) => /^\.env(?:\.|$)/.test(name) && name !== ".env.example");
if (envFile(".")) throw Error("请在无本地环境文件的独立源码目录构建，将模型配置留到运行时注入。");
execFileSync(process.execPath, ["scripts/copy-pdf-worker.mjs"], { stdio: "inherit" });
execFileSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  stdio: "inherit",
  env: { ...process.env, BUILD_STANDALONE: "1", NEXT_TELEMETRY_DISABLED: "1" },
});
if (!existsSync(join(root, "server.js")) || envFile(root))
  throw Error("服务端构建检查失败，请检查输出与环境文件。");
for (const name of ["public", ".next/static"]) {
  cpSync(name, join(root, name), { recursive: true, verbatimSymlinks: true });
}
console.log("运行 node .next/standalone/server.js 即可启动。");
