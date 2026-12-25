#!/usr/bin/env bash
# 在目标项目内执行只读核对。只输出校验值、文件数量与版本，不访问凭据。
set -euo pipefail
export LC_ALL=C
cd "${1:-.}"
for dir in app components lib; do
  test -d "$dir" || { echo "缺少源码目录 $dir" >&2; exit 1; }
done
list_sources() {
  find app components lib -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.css' \) ! -name '*.test.ts' -print0 | sort -z
}
count=$(list_sources | tr -cd '\0' | wc -c)
test "$count" -gt 0
source_hash=$(list_sources | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
config_hash=$(sha256sum package.json pnpm-lock.yaml pnpm-workspace.yaml next.config.ts postcss.config.mjs tsconfig.json | sha256sum | cut -d' ' -f1)
printf 'files=%s\nsource=%s\nconfig=%s\n' "$count" "$source_hash" "$config_hash"
if test -d .git || test -f .git; then
  git rev-parse --verify HEAD
fi
if test -f .next/BUILD_ID; then
  printf 'build_id_hash='
  sha256sum .next/BUILD_ID | cut -d' ' -f1
fi
