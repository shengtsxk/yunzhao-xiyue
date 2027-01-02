#!/usr/bin/env bash
# 云昭·曦月 · Android 构建脚本（不依赖 Gradle，直接使用 Android SDK build-tools 35）
# 内置离线 PojavLauncher 引擎包（assets/engine）与「云泽摇杆」布局（assets/control），无需联网下载引擎
# 依赖：JDK 11+、Android SDK platform android-35 与 build-tools 35.0.0（默认位于 /tmp/build-deps/sdk，可用 ANDROID_SDK_ROOT 覆盖）
set -euo pipefail

# 若构建机未安装 javac，则优先使用构建缓存中的 JDK 21
JDK_HOME="${MOYUN_JDK:-/tmp/build-deps/jdk21}"
if [ -x "$JDK_HOME/bin/javac" ]; then
  export JAVA_HOME="$JDK_HOME"
  export PATH="$JDK_HOME/bin:$PATH"
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
A="$ROOT/platforms/android"
SDK="${ANDROID_SDK_ROOT:-/tmp/build-deps/sdk}"
BT="$SDK/build-tools/35.0.0"
ANDROID_JAR="$SDK/platforms/android-35/android.jar"
BUILD="$A/build"
DIST="$ROOT/dist"
VERSION="$(node -p "require('$ROOT/package.json').version")"
TRIAL="$(node -e "try{const s=require('fs').readFileSync('$ROOT/src/renderer/channel.js','utf8');console.log(/trial\s*:\s*true/.test(s)?'1':'0')}catch(e){console.log('0')}")"
TRIAL_SUFFIX=""
if [ "$TRIAL" = "1" ]; then TRIAL_SUFFIX="-trial"; fi
VERSION_CODE=37
APK_NAME="YunzhaoXiyue-${VERSION}${TRIAL_SUFFIX}-android.apk"
KEYSTORE="${MOYUN_KEYSTORE:-$A/keystore/moyun-release.p12}"
KS_PASS="${MOYUN_KEYSTORE_PASS:-moyun2026}"
KS_ALIAS="moyun"

for f in "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner" "$ANDROID_JAR"; do
  if [ ! -e "$f" ]; then echo "缺少 Android SDK 组件：$f" >&2; exit 1; fi
done

echo "[build-android] 同步 Web 界面资源到 assets/www"
rm -rf "$A/assets/www"
mkdir -p "$A/assets" "$A/assets/engine" "$A/assets/control"
if [ "$TRIAL" = "1" ]; then printf 'trial\n' > "$A/assets/trial.flag"; else rm -f "$A/assets/trial.flag"; fi
cp -R "$ROOT/src/renderer" "$A/assets/www"
# 移除不需要随包分发的源映射或缓存
find "$A/assets/www" -name "*.map" -delete 2>/dev/null || true

# 旧版 Android System WebView（Chrome 49–55）不支持 async/await 与可选链，整页脚本会直接 SyntaxError 白屏：
# 这里对 Android 产物单独转译成 ES5 并注入 regenerator-runtime，源码与桌面端不受影响。
if ! NODE_PATH="${MOYUN_BABEL_NODE_MODULES:-/opt/runtime/nodejs/node_modules}" node "$ROOT/scripts/transpile-android-www.js" "$A/assets/www"; then
  echo "[build-android] 警告：未找到 Babel，Android 包将保留现代语法（仅兼容新版 WebView）" >&2
fi

echo "[build-android] 同步内置引擎与云泽摇杆布局"
ENGINE_APK="$A/engine/PojavLauncher.apk"
if [ ! -f "$ENGINE_APK" ]; then echo "缺少内置引擎包：$ENGINE_APK" >&2; exit 1; fi
cp -f "$ENGINE_APK" "$A/assets/engine/PojavLauncher.apk"
cp -f "$A/control/yunze-joystick.json" "$A/assets/control/yunze-joystick.json"
node "$ROOT/scripts/validate-control-layout.js"

# 陶瓦联机（Terracotta）官方未修改的 Android arm64-v8a 原生库：打包为 lib/arm64-v8a/libterracotta.so
TERRA_SO="$A/engine/terracotta/libterracotta.so"
if [ ! -f "$TERRA_SO" ]; then echo "缺少陶瓦联机原生库：$TERRA_SO" >&2; exit 1; fi

rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/classes" "$BUILD/dex" "$DIST"

echo "[build-android] aapt2 compile"
"$BT/aapt2" compile --dir "$A/res" -o "$BUILD/res.zip"

echo "[build-android] aapt2 link"
"$BT/aapt2" link \
  -o "$BUILD/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$A/AndroidManifest.xml" \
  -A "$A/assets" \
  --java "$BUILD/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION" \
  -0 apk \
  --auto-add-overlay \
  "$BUILD/res.zip"

echo "[build-android] javac"
find "$A/src" "$BUILD/gen" -name '*.java' > "$BUILD/sources.txt"
javac -encoding UTF-8 -source 8 -target 8 -Xlint:-options \
  -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR" \
  -d "$BUILD/classes" @"$BUILD/sources.txt"

echo "[build-android] d8 → classes.dex"
find "$BUILD/classes" -name '*.class' > "$BUILD/classes.txt"
"$BT/d8" --release --lib "$ANDROID_JAR" --min-api 24 --output "$BUILD/dex" @"$BUILD/classes.txt"

echo "[build-android] 打包 classes.dex 与陶瓦联机原生库"
( cd "$BUILD/dex" && zip -q -j "$BUILD/unsigned.apk" classes.dex )
mkdir -p "$BUILD/lib/arm64-v8a"
cp -f "$TERRA_SO" "$BUILD/lib/arm64-v8a/libterracotta.so"
( cd "$BUILD" && zip -q -0 "$BUILD/unsigned.apk" lib/arm64-v8a/libterracotta.so )
# -P 16：同时满足 Android 15 的 16 KB 页对齐要求（旧版 zipalign 不支持该参数时自动回退）
if "$BT/zipalign" -h 2>&1 | grep -q -- '-P <pagesize_kb>'; then
  "$BT/zipalign" -P 16 -p -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"
else
  "$BT/zipalign" -p -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"
fi

if [ ! -f "$KEYSTORE" ]; then
  echo "[build-android] 生成开发用签名密钥：$KEYSTORE"
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" -storetype PKCS12 \
    -alias "$KS_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=Yunzhao Xiyue Launcher, OU=InkVerse Studio, O=InkVerse Studio, L=Meizhou, ST=Guangdong, C=CN" >/dev/null 2>&1
fi

echo "[build-android] apksigner 签名"
"$BT/apksigner" sign \
  --ks "$KEYSTORE" --ks-type PKCS12 --ks-key-alias "$KS_ALIAS" \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --min-sdk-version 24 \
  --out "$DIST/$APK_NAME" "$BUILD/aligned.apk"

echo "[build-android] 校验签名"
"$BT/apksigner" verify --verbose --print-certs "$DIST/$APK_NAME" | sed -n '1,14p'

echo "[build-android] 完成：$DIST/$APK_NAME ($(du -h "$DIST/$APK_NAME" | cut -f1))"
"$BT/aapt2" dump badging "$DIST/$APK_NAME" | sed -n '1,8p'
