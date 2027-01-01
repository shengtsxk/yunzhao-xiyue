#!/usr/bin/env bash
# 把云昭·曦月启动器的热更新包与 latest.json 部署到用户的 GitHub 仓库 shengtsxk/yunzhao-xiyue
# 目标位置：main 分支的 launcher/hotfix/ 目录，匿名可读地址为
#   https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json
#
# 用法：
#   GITHUB_TOKEN=<具有 repo 写权限的 PAT> bash scripts/deploy-hotfix-github.sh [热更产物目录]
# 也支持已登录的 GitHub CLI（gh auth login）：直接运行本脚本即可。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${1:-$ROOT/build/hotfix}"
REPO="shengtsxk/yunzhao-xiyue"
BRANCH="main"
DEST_SUBDIR="launcher/hotfix"

if [ ! -f "$OUT_DIR/latest.json" ]; then
  echo "找不到 $OUT_DIR/latest.json，请先运行：node scripts/pack-hotfix.js <版本> --out $OUT_DIR --base-url https://raw.githubusercontent.com/$REPO/$BRANCH/$DEST_SUBDIR" >&2
  exit 2
fi

AUTH_URL=""
if [ -n "${GITHUB_TOKEN:-}" ]; then
  AUTH_URL="https://x-access-token:${GITHUB_TOKEN}@github.com/${REPO}.git"
elif command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  AUTH_URL="https://github.com/${REPO}.git"
  export GH_TOKEN="$(gh auth token 2>/dev/null || true)"
else
  echo "✗ 未检测到可用的 GitHub 写凭据：GITHUB_TOKEN 为空，且 gh 未登录。" >&2
  echo "  请任选其一后重试：" >&2
  echo "    1) 在 https://github.com/settings/tokens 创建具有 repo 权限的 PAT，然后运行：" >&2
  echo "       GITHUB_TOKEN=ghp_xxx bash scripts/deploy-hotfix-github.sh \"$OUT_DIR\"" >&2
  echo "    2) 运行 gh auth login 登录后再执行本脚本。" >&2
  echo "    3) 手动把 $OUT_DIR 里的 latest.json 与 yunzhao-hotfix-*.zip 上传到仓库的 $DEST_SUBDIR 目录。" >&2
  exit 3
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
echo "[deploy] 克隆 $REPO ($BRANCH)…"
if ! git clone --depth 1 --branch "$BRANCH" "$AUTH_URL" "$TMP/repo" 2>"$TMP/clone.err"; then
  sed -E 's#x-access-token:[^@]+@#x-access-token:***@#g' "$TMP/clone.err" >&2
  exit 4
fi
mkdir -p "$TMP/repo/$DEST_SUBDIR"
cp -f "$OUT_DIR/latest.json" "$TMP/repo/$DEST_SUBDIR/latest.json"
for z in "$OUT_DIR"/yunzhao-hotfix-*.zip; do
  [ -f "$z" ] || continue
  cp -f "$z" "$TMP/repo/$DEST_SUBDIR/$(basename "$z")"
done
cd "$TMP/repo"
git config user.name "Yunzhao Launcher Bot"
git config user.email "launcher-bot@users.noreply.github.com"
git add "$DEST_SUBDIR"
if git diff --cached --quiet; then
  echo "[deploy] 仓库中已是相同内容，无需提交。"
else
  VER="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).version)" "$OUT_DIR/latest.json")"
  git commit -m "启动器热更新 v${VER}：发布 launcher/hotfix 清单与增量包"
  for attempt in 1 2 3; do
    if git push origin "HEAD:${BRANCH}" 2>"$TMP/push.err"; then
      echo "[deploy] 已推送到 https://github.com/${REPO}/tree/${BRANCH}/${DEST_SUBDIR}"
      exit 0
    fi
    echo "[deploy] 推送失败（第 $attempt 次），尝试 rebase 后重试…" >&2
    git pull --rebase origin "$BRANCH" >/dev/null 2>&1 || true
    sleep 2
  done
  sed -E 's#x-access-token:[^@]+@#x-access-token:***@#g' "$TMP/push.err" >&2
  echo "✗ 推送失败，请确认 PAT 对仓库 shengtsxk/yunzhao-xiyue 具有 Contents 写权限。" >&2
  exit 5
fi
