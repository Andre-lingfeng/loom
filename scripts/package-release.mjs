// Export only the reviewed Git tree. Outputs, local .env files and the old
// submission folder must never be collected from a developer's working copy.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const git = (...args) => execFileSync("git", args, { maxBuffer: 128 * 1024 * 1024 });
const revision = git("rev-parse", "--verify", "HEAD^{commit}").toString().trim();
if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error("请在完整的 Git 检出目录运行。");
if (git("status", "--porcelain", "--untracked-files=no").length) {
  throw new Error("当前有未提交的修改，请先确认要导出的版本。");
}
const name = "out/loom-source-" + revision.slice(0, 12) + ".zip";
const zip = git("archive", "--format=zip", revision);
mkdirSync("out", { recursive: true });
writeFileSync(name, zip);
console.log(createHash("sha256").update(zip).digest("hex"), name);
console.log("仅含本次提交的源码快照。完整历史请使用 Git 仓库，生产包请另行构建。");
