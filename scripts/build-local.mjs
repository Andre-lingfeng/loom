/** Reuse the production workbench, but with no server or network permission.
 * Only pass source modules and public runtime assets into the bundle. Never
 * crawl the working directory for HTML, examples or browser data.
 */
import { build } from "esbuild";
import fs from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";

const target = resolve("out/loom-local.html");
const read = (file) => fs.readFileSync(file, "utf8");
const result = await build({
  entryPoints: ["scripts/local/entry.tsx"],
  outdir: "out",
  bundle: true,
  write: false,
  minify: true,
  metafile: true,
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  format: "iife",
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "eof",
  charset: "utf8",
});
const bundled = (extension) => result.outputFiles.find((f) => f.path.endsWith(extension))?.text;
const js = bundled(".js");
const css = bundled(".css");
if (!js || !css || /<\/script/i.test(js) || /<\/style/i.test(css))
  throw Error("无法安全嵌入前端代码");
const reset = "node_modules/tailwindcss/preflight.css";
const pdfWorker = "node_modules/pdfjs-dist/build/pdf.worker.mjs";
const worker = gzipSync(fs.readFileSync(pdfWorker), { level: 9 }).toString("base64");
const icon = Buffer.from(read("app/icon.svg")).toString("base64");

// Retain a copy of each bundled package's license, including the worker,
// the reset stylesheet and packages pulled in through transitive imports.
const notices = new Map();
const files = new Set([reset, pdfWorker]);
for (const out of Object.values(result.metafile.outputs)) {
  for (const [file, entry] of Object.entries(out.inputs))
    if (entry.bytesInOutput > 0) files.add(file);
}
for (const name of files) {
  if (!name.includes("node_modules/")) continue;
  let dir = dirname(resolve(name));
  while (dir !== dirname(dir)) {
    const pkg = join(dir, "package.json");
    if (fs.existsSync(pkg)) {
      const { name, version } = JSON.parse(read(pkg));
      if (name && version) break;
    }
    dir = dirname(dir);
  }
  const pkg = JSON.parse(read(join(dir, "package.json")));
  const id = pkg.name + " " + pkg.version;
  if (notices.has(id)) continue;
  const terms = fs
    .readdirSync(dir)
    .filter((f) => /^(?:license|licence|notice|copying)(?:\.(?:txt|md))?$/i.test(f));
  if (!terms.length || !["MIT", "ISC", "Apache-2.0", "BSD-3-Clause"].includes(pkg.license))
    throw Error("请核对依赖许可 " + id + " " + pkg.license);
  notices.set(
    id,
    [id + " (" + pkg.license + ")", ...terms.sort().map((f) => read(join(dir, f)))].join("\n"),
  );
}
const attribution = [
  "织识 Loom · 本地版使用的第三方组件",
  "PDF.js © Mozilla Foundation · 浏览器模块经打包和压缩，PDF worker 按原内容还原。",
  ...Array.from(notices.keys())
    .sort()
    .map((k) => notices.get(k)),
].join("\n\n");
const escaped = attribution
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;");
const scriptHash = createHash("sha256").update(js).digest("base64");
const policy =
  "default-src 'none'; script-src 'sha256-" +
  scriptHash +
  "' blob:; style-src 'unsafe-inline'; connect-src 'none'; img-src data: blob:; worker-src blob:; font-src data:; object-src 'none'; base-uri 'none'; form-action 'none'";
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>织识 Loom · 离线文件版</title>
<link rel="icon" href="data:image/svg+xml;base64,${icon}">
<style>${read(reset)}\n${css}
button:not(:disabled),summary{cursor:pointer}
body{background:#fbfbf8}
.loom-desk .lm-file-tabs{display:grid;grid-template-columns:1fr 1fr}
.loom-desk[data-runtime=file] .lm-version{color:var(--green)}
.loom-credits{font:12px/1.6 system-ui,sans-serif;padding:14px 5%;color:#53645b;background:#f2f4ef;border-top:1px solid #e1e6df}
.loom-credits pre{white-space:pre-wrap;overflow-wrap:anywhere}
</style></head>
<body><div id="loom"><p>正在打开本地研究台。请使用近期版本的 Chrome 或 Edge，并允许网站存储。</p></div>
<details class="loom-credits"><summary>离线文件版 · 第三方组件许可</summary><pre>${escaped}</pre></details>
<script type="application/octet-stream" id="pdf-worker">${worker}</script>
<script>${js}</script></body></html>`;
fs.mkdirSync(dirname(target), { recursive: true });
fs.writeFileSync(target, html);
console.log("离线文件已生成", target, Buffer.byteLength(html), "bytes");
console.log("已嵌入许可", Array.from(notices.keys()).sort().join(", "));
