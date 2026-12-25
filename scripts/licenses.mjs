// Keep browser builds and offline distribution under the same review policy.
// Read package notices verbatim. A package with no notice needs manual review.
import fs from "node:fs";
import { dirname, join, resolve } from "node:path";

const allow = new Set(["MIT", "ISC", "BSD-3-Clause", "Apache-2.0", "CC-BY-4.0"]);
const licenseFile = /^(?:license|licence|notice|copying)(?:\.(?:txt|md))?$/i;
const read = (name) => fs.readFileSync(name, "utf8");

function manifest(file) {
  let dir = dirname(resolve(file));
  while (dir !== dirname(dir)) {
    const path = join(dir, "package.json");
    if (fs.existsSync(path)) {
      const pkg = JSON.parse(read(path));
      if (pkg.name && pkg.version) return { dir, pkg };
    }
    dir = dirname(dir);
  }
  throw Error("无法定位第三方依赖 " + file);
}

export function noticesFor(files) {
  const result = new Map();
  for (const file of files) {
    if (!file.replaceAll("\\", "/").includes("node_modules/")) continue;
    const { dir, pkg } = manifest(file);
    const id = pkg.name + " " + pkg.version;
    if (result.has(id)) continue;
    const terms = fs
      .readdirSync(dir)
      .filter((f) => licenseFile.test(f))
      .sort()
      .map((f) => read(join(dir, f)));
    if (!allow.has(pkg.license) || !terms.length || terms.some((t) => !t.trim()))
      throw Error("请核对依赖许可 " + id + " " + pkg.license);
    const source = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    result.set(id, [id + " (" + pkg.license + ")", source, ...terms].filter(Boolean).join("\n"));
  }
  return new Map([...result].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

// pnpm keeps these dependencies next to the real package directory. Also
// handle flat installs or a package's own nested node_modules directory.
function usedBy(parent, name) {
  const dir = fs.realpathSync(join("node_modules", parent));
  for (const base of [join(dir, "node_modules"), dirname(dir), "node_modules"]) {
    const file = join(base, name, "package.json");
    if (fs.existsSync(file)) return file;
  }
  throw Error("依赖缺失 " + name);
}

export function webNotices() {
  const direct = Object.keys(JSON.parse(read("package.json")).dependencies);
  const files = [...direct, "tailwindcss"].map((name) =>
    join("node_modules", name, "package.json"),
  );
  files.push(usedBy("react-dom", "scheduler"));
  for (const name of ["@swc/helpers", "styled-jsx", "postcss", "caniuse-lite"])
    files.push(usedBy("next", name));
  const notices = noticesFor(files);
  const next = join("node_modules", "next", "dist", "compiled");
  const bundled = fs
    .readdirSync(next, { recursive: true })
    .filter((name) => licenseFile.test(name.split(/[\\/]/).at(-1)))
    .sort();
  if (!bundled.length) throw Error("请核对 Next.js 编译依赖许可");
  return [
    "织识 Loom · 网页版第三方组件与许可",
    "保留直接依赖与部分构建工具的声明，下方另列 Next.js 随包提供的组件声明。",
    "PDF.js © Mozilla Foundation · 浏览器模块经打包和压缩，PDF worker 保留原文件。",
    "@next/env 随 Next.js 分发，沿用 Next.js 的 MIT 声明。",
    "浏览器兼容数据来自 caniuse-lite，见 https://github.com/browserslist/caniuse-lite （CC BY 4.0）。",
    ...notices.values(),
    ...bundled.map(
      (name) => "Next.js · " + name.replaceAll("\\", "/") + "\n" + read(join(next, name)),
    ),
    "",
  ].join("\n\n");
}
