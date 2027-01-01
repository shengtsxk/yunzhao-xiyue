#!/usr/bin/env bash
# 必须在 macOS + Xcode（建议 Xcode 15 及以上）中运行。
# 用法：DEVELOPMENT_TEAM=你的TeamID EXPORT_METHOD=development bash build-ipa.sh
# EXPORT_METHOD 可选：development / ad-hoc / app-store-connect
set -euo pipefail
cd "$(dirname "$0")"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "此脚本只能在安装了 Xcode 的 macOS 上运行。Linux 下仅能生成工程源码，无法编译 iOS 应用。" >&2
  exit 1
fi
TEAM_ID="${DEVELOPMENT_TEAM:-}"
METHOD="${EXPORT_METHOD:-development}"
if [ -z "$TEAM_ID" ]; then
  echo "缺少 DEVELOPMENT_TEAM。请先设置 Apple 开发者团队 ID（Xcode → Settings → Accounts 中可查看，10 位字符）。" >&2
  echo "也可以直接用 Xcode 打开 MoyunLauncher.xcodeproj（显示名「云昭·曦月」），在 Signing & Capabilities 选择团队后运行到真机。" >&2
  exit 1
fi

rm -rf build
mkdir -p build
echo "[ios] 归档 Release（自动签名，允许 Xcode 更新描述文件）"
xcodebuild -project MoyunLauncher.xcodeproj \
  -scheme MoyunLauncher \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath build/MoyunLauncher.xcarchive \
  -allowProvisioningUpdates \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  CODE_SIGN_STYLE=Automatic \
  archive

sed -e "s/__METHOD__/$METHOD/" -e "s/__TEAM_ID__/$TEAM_ID/" ExportOptions.plist.template > build/ExportOptions.plist
echo "[ios] 导出 IPA（method=$METHOD）"
xcodebuild -exportArchive \
  -archivePath build/MoyunLauncher.xcarchive \
  -exportOptionsPlist build/ExportOptions.plist \
  -exportPath build/ipa \
  -allowProvisioningUpdates

echo "[ios] 完成：build/ipa/"
ls -lh build/ipa 2>/dev/null || true
