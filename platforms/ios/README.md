# 云昭·曦月 · iOS 工程（Xcode）

这是与桌面端 / Android 共用同一套水墨界面资源的 **iOS 轻量版**工程：使用 `WKWebView` 承载 `WebAssets/` 中的页面，通过 `window.webkit.messageHandlers.inkNative` 提供原生 Toast、触感反馈、外链打开与分享；账户与偏好保存在 WKWebView 的本地存储中。

> **关于启动 Java 版的说明**：iOS 不允许应用携带 JIT 与任意运行时分发，且未内置 JVM / 图形转译层，因此 iOS 版与 Android 版一样定位为「随身轻量卷册」——可浏览版本与 Fabric 列表、管理离线账户与界面偏好，**不能直接在 iPhone / iPad 上下载或启动 Minecraft Java 版**。完整的下载、安装与启动请使用 Windows / Linux 桌面版。

## 为什么这里没有现成 .ipa

本工程的开发与打包环境是 Linux 云主机，没有 macOS 与 Xcode；Apple 工具链无法在 Linux 上编译、签名或生成 `.ipa`。因此交付的是**结构完整、已配置好的 Xcode 工程**（`MoyunLauncher.xcodeproj`），在任意 macOS + Xcode 15+ 上打开即可编译。

## 在 macOS 上构建

### 方式 A：Xcode 图形界面（推荐首次使用）

1. 将整个 `platforms/ios` 目录拷贝到 Mac（或解压 `dist/YunzhaoXiyue-1.2.0-ios-xcode-project.zip`）。
2. 双击 `MoyunLauncher.xcodeproj`。
3. 选中左侧项目 `MoyunLauncher` → Target `MoyunLauncher` → **Signing & Capabilities**：
   - 勾选 **Automatically manage signing**；
   - 选择你的 **Team**（个人 Apple ID 的免费 Personal Team 也可以真机调试，7 天有效；上架需付费开发者账号）；
   - 如 Bundle Identifier `com.inkverse.moyun` 已被占用，改成你自己的唯一标识（如 `com.yourname.moyun`）。
4. 连接 iPhone（或选择 iOS 模拟器）→ 点击 **Run**。
5. 真机首次运行需在 iPhone「设置 → 通用 → VPN 与设备管理」信任你的开发者证书。
6. 如需分发 / 上架：`Product → Archive` → `Distribute App`，按向导导出 IPA 或上传 App Store Connect。

### 方式 B：命令行导出 IPA

```bash
cd platforms/ios
DEVELOPMENT_TEAM=你的10位TeamID EXPORT_METHOD=development bash build-ipa.sh
# EXPORT_METHOD 可选 development / ad-hoc / app-store-connect
# 产物：build/ipa/MoyunLauncher.ipa
```

### 仅验证模拟器编译（不需要签名）

```bash
cd platforms/ios
xcodebuild -project MoyunLauncher.xcodeproj -scheme MoyunLauncher \
  -sdk iphonesimulator -configuration Debug build
```

## 工程结构

```
platforms/ios/
├── MoyunLauncher.xcodeproj/      # 由 scripts/gen-ios-project.rb 生成，含共享 Scheme
├── MoyunLauncher/
│   ├── AppDelegate.swift         # UIWindow + 根控制器
│   ├── ViewController.swift      # WKWebView 壳、inkNative 原生桥、Toast / 触感 / 外链 / 分享
│   ├── Info.plist                # 显示名「云昭·曦月」、UILaunchScreen（纸色 + 图标）等
│   ├── Assets.xcassets/          # AppIcon（含 1024 营销图，不透明）、LaunchLogo、LaunchBackground、AccentColor
│   └── WebAssets/                # 与桌面端同源的前端（folder reference 整目录拷入 bundle）
├── ExportOptions.plist.template
├── build-ipa.sh
└── README.md
```

## 更新界面资源

前端改动后，在任意系统重新同步资源并生成工程（需要 Ruby 与 `xcodeproj` gem：`gem install --user-install xcodeproj`）：

```bash
bash scripts/build-ios-package.sh
```

## 注意事项

- **最低系统**：iOS 14.0；支持 iPhone 与 iPad，支持竖屏与横屏。
- **数据与网络**：页面从 `Bundle.main/WebAssets/index.html` 加载，启动后会尝试从 Mojang / Fabric 官方接口读取版本清单；若设备无网络则自动回退到内置版本清单快照。所有请求均为 HTTPS，无第三方追踪。
- **安全区域**：`WKWebView` 约束在 `safeAreaLayoutGuide` 内，刘海屏与底部横条不会遮挡底部导航；顶部状态栏区域与页面底色一致（宣纸色）。
- **竖屏输入**：离线昵称输入框会触发系统键盘，WebView 会自动滚动到输入位置。
- **权限**：无任何敏感系统权限；触感使用 `UIImpactFeedbackGenerator`，不需要额外授权。
- **App Store 审核提示**：本应用定位为 Minecraft Java 版启动器的「移动轻量版 / 工具与浏览器」，不提供游戏下载；若以启动器名义上架，请如实描述移动端功能。不得使用 Mojang / Microsoft 官方图标或商标作为应用图标。
