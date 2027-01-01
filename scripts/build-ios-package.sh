#!/usr/bin/env bash
# 在 Linux / macOS 上同步 WebAssets、重新生成 Xcode 工程并打包 iOS 工程源码 zip
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -p "require('$ROOT/package.json').version")"
TRIAL="$(node -e "try{const s=require('fs').readFileSync('$ROOT/src/renderer/channel.js','utf8');console.log(/trial\s*:\s*true/.test(s)?'1':'0')}catch(e){console.log('0')}")"
TRIAL_SUFFIX=""
if [ "$TRIAL" = "1" ]; then TRIAL_SUFFIX="-trial"; fi
IOS="$ROOT/platforms/ios"
DIST="$ROOT/dist"

echo "[build-ios] 同步 Web 界面资源 → platforms/ios/MoyunLauncher/WebAssets"
rm -rf "$IOS/MoyunLauncher/WebAssets"
cp -R "$ROOT/src/renderer" "$IOS/MoyunLauncher/WebAssets"

echo "[build-ios] 重新生成 Xcode 工程（xcodeproj gem）"
ruby "$ROOT/scripts/gen-ios-project.rb"

rm -rf "$IOS/build"
ZIP="$DIST/YunzhaoXiyue-${VERSION}${TRIAL_SUFFIX}-ios-xcode-project.zip"
rm -f "$ZIP"
(cd "$ROOT/platforms" && zip -r -q -6 "$ZIP" ios \
  -x "ios/build/*" -x "ios/MoyunLauncher.xcodeproj/xcuserdata/*" -x "ios/MoyunLauncher.xcodeproj/project.xcworkspace/xcuserdata/*" -x "*.DS_Store")
echo "[build-ios] 完成：$ZIP ($(du -h "$ZIP" | cut -f1))"
