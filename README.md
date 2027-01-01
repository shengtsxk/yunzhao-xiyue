# 云昭·曦月 · Yunzhao Xiyue Launcher

> 水墨风 Minecraft Java 版启动器（桌面端完整内核 / Android 内置离线引擎 + 云泽摇杆 / iOS 工程与说明）

> 版本 **1.4.3**（启动加速 / 关闭启动器不关游戏 / 手机自动开引擎）：① 启动提速——不再每次启动强制探测全部镜像（仅缺文件补全时才联网）、原生库解压加指纹缓存、资源完整性校验加前缀时间戳缓存、Java 探测命中主版本提前返回；② 关闭启动器不再结束游戏——游戏以独立进程（detached）启动并直接写日志文件，关闭窗口只解除引用，游戏继续运行；③ 手机端点「启动」自动打开已安装的 Pojav 引擎（Pojav 优先，其次 FCL）并带入版本，未安装时自动拉起内置引擎安装，装好返回后自动继续打开引擎。四端包与热更已重建为 1.4.3。
> 版本 **1.4.1**（下载加速与增强网络）：≥2 MB 文件自动 4 段并发 Range 下载（可设 1/4/6/8）、分段断点续传与失败轮换镜像、修复 60 秒总超时误杀改为停滞看门狗、镜像探测按实测吞吐排序、热更新默认走 gh-proxy.org 国内镜像并保留 raw/ghproxy.net 回退、安装界面显示实时下载速度。以下 1.4.0 说明作为功能基线保留。

> 版本 **1.4.0**（内部包名、签名密钥与数据目录沿用旧名 `MoyunLauncher` / `com.inkverse.moyun`，可直接覆盖升级，旧配置不丢）

云昭·曦月（原名「墨韵启动器」）参考 PCL2 的使用习惯、以水墨美学重绘界面。桌面端使用 Electron 承载**真实可用的启动核心**：Mojang 清单、国内镜像加速、断点续传、原版 / Fabric / Forge 安装、版本名称自定义、Java 自动获取、真实启动、默认简体中文、在线热更新与自动热更新、版本隔离、陶瓦联机，以及从 Modrinth 在线检索并下载导入模组 / 资源包 / 光影包。Android 端把官方 PojavLauncher 离线安装包、自制「云泽摇杆」控制布局与 **陶瓦联机原生组件（arm64-v8a）** 内置进 APK，一键唤起系统安装后即可开玩。iOS 受平台限制仅提供版本/更新检查、资源浏览与串流方案说明。

## 一、本次 1.4.0 更新

1. **自动热更新（默认指向你的 GitHub 仓库 `shengtsxk/yunzhao-xiyue`）**：
   - 默认更新清单：`https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json`（`src/main/core/updater.js` 导出 `DEFAULT_UPDATE_URL`，桌面端与 Android 桥接层共用同一地址）。更新地址留空即使用该默认地址；也可填写自建基址（自动补 `/latest.json`）或完整清单地址覆盖。
   - 「案头 → 更新与热更新」新增「**启动时自动热更新**」开关（默认开启）：启动器就绪约 1.8 秒后静默检查清单；发现版本号更高的新版时自动下载、校验 SHA-256 / 大小、解压激活，桌面端自动重启（若游戏正在运行则延迟提示），Android 端自动刷新 WebView。失败静默记录在更新卡片（如未部署时的 HTTP 404），不打扰启动。
   - 新增「立即重启以应用热更新」按钮；手动「检查更新」保持可用。
   - 打包 / 部署脚本：`scripts/pack-hotfix.js` 生成 `yunzhao-hotfix-<版本>.zip` + `latest.json`；新增 `scripts/deploy-hotfix-github.sh`（令牌或 `gh` 登录后把 `launcher/hotfix/` 推送到 `shengtsxk/yunzhao-xiyue` 的 `main` 分支）。
   - **部署状态（2026-12-29 已上线）**：`launcher/hotfix/latest.json` 与 `yunzhao-hotfix-1.4.0.zip` 已推送到 `shengtsxk/yunzhao-xiyue` 的 `main` 分支，raw 与 `gh-proxy.org` 国内镜像均返回 200；清单内 `zipUrl` 指向 `https://gh-proxy.org/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/yunzhao-hotfix-1.4.0.zip`。v1.3.0 与 v1.4.0 全部平台安装包已上传到 Releases（标签 `launcher-v1.3.0` / `launcher-v1.4.0`，设为预发布以免占用游戏版的 `releases/latest`）；国内加速下载页见仓库 `launcher/README.md`。国内部分网络直连 `raw.githubusercontent.com` 被重置时，在「案头 → 更新与热更新」把更新地址填为 `https://gh-proxy.org/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json` 即可。
2. **版本隔离（类 HMCL）**：
   - 设置页「游戏与运行」新增「版本隔离」开关（`settings.json` 的 `versionIsolation`，默认关闭）。开启后每个版本在 `<游戏目录>/versions/<版本ID>/` 下拥有独立的 `saves / mods / config / resourcepacks / shaderpacks / screenshots / options.txt / optionsof.txt / optionsshaders.txt / servers.dat`；`libraries / assets / versions` 本体仍共享，不重复占空间。
   - 启动时 `--gameDir`、进程 `cwd`、日志目录与「自动写入简体中文」都指向该版本的隔离目录。若开启时版本目录里已有内容，会弹窗询问是否把主目录现有存档 / 模组 / 配置迁移过来（合并复制，同名文件不覆盖、同名目录递归合并、可安全重复执行）。
   - 百宝阁的「已安装」管理、在线资源导入/删除、打开游戏目录都自动指向当前选中版本的有效目录，并在页面标注「（版本隔离）」。
3. **联机功能（陶瓦联机 Terracotta v0.4.2，基于 EasyTier）**：
   - 侧栏新增「联机」页：**创建房间**（房主在游戏里「对局域网开放」后点创建，启动器自动扫描局域网世界并生成房间码，如 `U/XXXX-XXXX-XXXX-XXXX`）、**加入房间**（粘贴好友房间码，打洞组网后显示直连地址）、**返回大厅 / 停止联机**、**查看组件日志**、复制房间码 / 直连地址、成员列表与 NAT 难度 / 异常中文提示；房间与直连地址同样可与 HMCL、PCL CE 等支持陶瓦的启动器互通。
   - 桌面端：`src/main/core/terracotta.js` 管理官方未修改二进制子进程（`--hmcl <portFile>`，`/state`、`/state/scanning`、`/state/guesting`、`/state/ide`、`/log`、`/panic`），按 `resources/terracotta/<exe>` → `vendor/terracotta/<平台>-<架构>/<exe>` 查找；Linux / Windows 便携包已内置对应官方二进制（Windows 含 `VCRUNTIME140.DLL`）。
   - Android 端：内置官方 arm64-v8a `libterracotta.so` 与原样 `TerracottaAndroidAPI.java`；新增 `TerracottaVpnService`（系统 VPN 授权弹窗 `VpnService.prepare` → `onActivityResult` → 初始化 → 自动继续暂存动作）、Wi‑Fi 组播锁与 `CHANGE_WIFI_MULTICAST_STATE` 权限，APK 以 16 KB 页对齐打包原生库。首次创建/加入房间会请求一次 VPN 授权，属正常流程。
   - iOS 不支持陶瓦组件，界面会如实说明并建议使用电脑端开房 / 串流。
   - 许可：原样分发官方未修改二进制 / 原生库，界面显著位置与 `THIRD_PARTY_NOTICES.md`、`vendor/terracotta/LICENSE` 均标注 AGPL-3.0-or-later（附打包与 HTTP API 例外）与项目主页。
4. **版本升级与重建**：桌面端 / Android / iOS / 桥接层统一 `1.4.0`；Android `versionCode 5`；iOS `CURRENT_PROJECT_VERSION 5`；同时修复 `bootstrap.js` 在 Electron 45 下 `require.main === module` 为 false 导致打包后未启动窗口的问题（现判断 `process.versions.electron`）。
5. **保留 1.3.0 及更早全部能力**：Modrinth 在线寻源、Forge 安装与版本别名、Android 内置 PojavLauncher 与云泽摇杆、默认中文（`options.txt` 写入 `lang: zh_cn`）。

## 二、交付成品（`dist/`）

| 平台 | 文件 | 大小 | 说明 |
|---|---|---|---|
| Windows x64 | `dist/YunzhaoXiyue-1.4.0-win-x64-portable.zip` | 约 205.9 MB | 便携版，解压后双击 `云昭·曦月.exe`；内置 Temurin JRE 25、`resources/terracotta/{terracotta.exe, VCRUNTIME140.DLL}`；`portable.txt` 开启同目录 `data/` 便携存储 |
| Linux x64 | `dist/YunzhaoXiyue-1.4.0-linux-x64.tar.gz` | 约 188.0 MB | 解压后运行 `bash start.sh`（已带 `--no-sandbox`）；内置 Temurin JRE 25、`resources/terracotta/terracotta` 与 `云昭·曦月.desktop` |
| Android | `dist/YunzhaoXiyue-1.4.0-android.apk` | 约 156.0 MB | `com.inkverse.moyun`，versionName 1.4.0 / versionCode 5，minSdk 24 / targetSdk 34，v2 + v3 签名；内置 PojavLauncher gladiolus 离线包 + 云泽摇杆 + 陶瓦 `libterracotta.so`（arm64-v8a，16 KB 对齐）+ `TerracottaVpnService` + 新版 Web 界面 |
| iOS | `dist/YunzhaoXiyue-1.4.0-ios-xcode-project.zip` | 约 2.6 MB | 完整 Xcode 工程（iOS 14+，`com.inkverse.moyun`，显示名「云昭·曦月」，`MARKETING_VERSION = 1.4.0` / `CURRENT_PROJECT_VERSION = 5`），需在 macOS + Xcode 15+ 中配置签名后编译 |
| GitHub 热更部署包 | `dist/YunzhaoXiyue-1.4.0-github-hotfix-deploy.zip` | 约 2.5 MB | 含 `launcher/hotfix/latest.json`、`yunzhao-hotfix-1.4.0.zip`、`deploy-hotfix-to-github.sh` 与《部署到GitHub说明.txt》：网页上传或 PAT 一键推送二选一 |

> 所有安装包与旧版使用同一把签名密钥（Android 覆盖安装保留数据）与同一数据目录（桌面便携 `data/` 或 `%APPDATA%\MoyunLauncher` / `~/.config/MoyunLauncher`）。

SHA-256（1.4.0）：

```
160cd4f29838acc9732a5df61dc651c496307ef68664706a52e2ce5aeae9a4a8  YunzhaoXiyue-1.4.0-android.apk
38e95b0c03fa3082607a9dc1f4083f2469cc0de1caa1892b913a338984a5e789  YunzhaoXiyue-1.4.0-linux-x64.tar.gz
7eb9e299d0c7041a5e69c6d112e9a6c1f7d05ad3099f5e47e4d369d3467e5caa  YunzhaoXiyue-1.4.0-win-x64-portable.zip
05fe74e8eb15fbee52d25a3ebf5336f30ba11758b4971b0e1f7723aa64d02ae4  YunzhaoXiyue-1.4.0-ios-xcode-project.zip
e085efb41a7dc553b644367280f98d4f9cca125ded619677c27e4ba20a8e6501  YunzhaoXiyue-1.4.0-github-hotfix-deploy.zip
```

## 三、自动热更新与 GitHub 部署

- **默认检查地址**：`https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json`（仓库 `https://github.com/shengtsxk/yunzhao-xiyue` 的 `main` 分支 `launcher/hotfix/` 目录）。设置页显示「当前生效地址」；清空更新地址即回默认。
- **自动流程**：启动 1.8 秒后 → 拉取 `latest.json` → 若 `version` 大于当前版本 → 下载 `zipUrl` → 校验大小与 SHA-256 → 解压到数据目录 `hotfix/` → 写入 `meta.json`（`activeVersion / fromVersion`）→ 桌面端 2.2 秒后 `app.relaunch()`，Android 端 1 秒后重载界面。`minVersion` 大于当前内置版本时提示「版本过旧」而不套用。
- **清单格式（`latest.json`）**：

```json
{
  "version": "1.4.0",
  "zipUrl": "https://gh-proxy.org/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/yunzhao-hotfix-1.4.0.zip",
  "sha256": "9bb2ba52d13712d62f751030fefc36034d54903e42dc4f68a208874b53693a70",
  "size": 2594878,
  "minVersion": "1.3.0",
  "publishedAt": "2026-12-29T06:29:55.405Z",
  "notes": ["新增陶瓦联机…", "新增版本隔离…", "自动热更新…"]
}
```

  - 热更包内含 `src/main`（桌面内核）、`src/renderer`（界面）、`www`（Android WebView 副本）与 `package.json`；只升级到**高于当前**的版本号，同版本不会重复覆盖。
  - 生成新版：`node scripts/pack-hotfix.js 1.4.1 --out build/hotfix --base-url https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix --notes "修复…|优化…"`。
- **部署到你的 GitHub（二选一即可）**：
  1. **网页上传（无需命令行）**：按 `dist/YunzhaoXiyue-1.4.0-github-hotfix-deploy.zip` 内《部署到GitHub说明.txt》，把 `launcher/hotfix/latest.json` 与 `yunzhao-hotfix-1.4.0.zip` 上传到 `shengtsxk/yunzhao-xiyue` 的 `launcher/hotfix/` 目录。
  2. **PAT 一键推送**：`GITHUB_TOKEN=ghp_xxx bash scripts/deploy-hotfix-github.sh build/hotfix`（脚本克隆仓库、提交并推送 `main`；Windows 用 Git Bash；独立版脚本在部署包内）。
  3. **已登录 gh**：`gh auth login` 后直接运行同一脚本。
  - 部署成功判据：浏览器打开 `latest.json` 返回 `version: "1.4.0"` 的 JSON；启动器「检查更新」提示「已是最新版本 1.4.0」（这一份是基线清单，等同版本不会触发覆盖安装；以后发布 1.4.1 起才会自动热更）。**已部署完成（2026-12-29）：raw 与 gh-proxy.org 镜像均返回 200，热更 zip SHA-256 校验通过。**

## 四、版本隔离与联机使用

- **版本隔离**：`案头 → 游戏与运行 → 版本隔离（类 HMCL）` 打开开关 → 若检测到当前版本对应目录已有内容，会弹窗询问「是否把当前主目录里已有的存档、模组、配置、资源包与光影合并复制到该版本目录」；确认后文件出现在 `<游戏目录>/versions/<版本ID>/`。关闭后回到共享主目录。移动端该开关禁用（由 PojavLauncher 自身管理）。
- **陶瓦联机**：
  - 房主：启动游戏进入存档 → `Esc → 对局域网开放 → 创建局域网世界` → 启动器「联机」页点「创建房间」→ 等待识别（首次 1–3 秒）→ 复制房间码发给好友。
  - 访客：启动游戏到主菜单 →「联机」页输入房间码点「加入房间」→ 等待打洞组网 → 记下直连地址 → 在「多人游戏」里进入出现的局域网世界，或「直接连接」输入直连地址。
  - 首次使用桌面端自动启动内置陶瓦组件；Android 首次使用会弹一次系统 VPN 授权；若所在网络 NAT 严格，界面会给出中文难度提示，可改用直连地址或换网络。房主退出存档后房间自动关闭。

## 五、移动端说明

### Android（1.4.0）

**先说清楚边界：Android 系统不允许普通应用把另一款应用静默装进本机，所以这里的「内置」= 离线引擎安装包内置在云昭 APK 里 + 一键唤起系统安装，不是把 JVM 编译进单个 APK。** 首次点「安装内置引擎」时系统会弹一次安装确认，用户点「安装」即可，之后无需再找引擎、无需联网下载引擎。

- 内置资产：`assets/engine/PojavLauncher.apk`（官方 gladiolus，154,187,535 字节）、`assets/control/yunze-joystick.json`、`lib/arm64-v8a/libterracotta.so`（7,767,544 字节，官方 terracotta-0.4.2-android-arm64v8a.so 原样改名，16 KB 页对齐 Stored）。PojavLauncher 为 GPL-3.0 开源项目，来源与许可见 `platforms/android/engine/README.txt`。
- 原生新增（`platforms/android/src/com/inkverse/moyun/`）：
  - `MainActivity.java`：`getAppVersion` / `getBundledEngineInfo` / `installBundledEngine`（`PackageInstaller` 会话 + `REQUEST_INSTALL_PACKAGES`）/ `openEngine(pkg, versionId)` / `getJoystickInfo` / `importJoystickLayout` / `getHotfixInfo` / `applyHotfix` / `clearHotfix` / `reloadApp` / `getStateSnapshot` / `saveStateSnapshot` / `saveDownloadedResource(kind, filename, base64)`；1.4.0 新增 `netInfo / netState / netCreate / netJoin / netReset / netStop / netLogs`，封装官方 `TerracottaAndroidAPI` 的异步初始化、VPN 授权暂存动作（`REQ_TALK_VPN = 4711`）与 Wi‑Fi 组播锁（`WifiManager.MulticastLock`）。
  - `TerracottaVpnService.java`：`VpnService` 子类，接收 `TerracottaAndroidAPI` 的 `getPendingVpnServiceRequest().startVpnService(builder)` 建立 tun；`onRevoke` 时重置联机状态。
  - `net/burningtnt/terracotta/TerracottaAndroidAPI.java`：官方 Java 接入类原样拷贝（含 `VpnServiceRequest / RuntimeContext / Metadata / RoomType` 等）。
  - `InstallResultReceiver.java`、`ControlProvider.java`：沿用 1.2.0/1.3.0（云泽摇杆导入、安装结果回传）。
- `AndroidManifest.xml`：新增 `CHANGE_WIFI_MULTICAST_STATE` 权限、`android:extractNativeLibs="true"`、`.TerracottaVpnService` 服务声明（`BIND_VPN_SERVICE` + `android.net.VpnService` intent-filter）。`build-android.sh` 使用 `zipalign -P 16 -p -f 4` 确保 16 KB 页对齐。
- **百宝阁在线寻源（Android 专属说明）**：检索 / 选版本 / 流式下载校验后交给 `saveDownloadedResource()`，优先写 Pojav 游戏目录，受 scoped storage 限制时回退系统 `Download/YunzhaoXiyue/<类别>/` 并弹窗给出目标移动路径（详见 1.3.0 说明，逻辑未变）。
- 使用步骤：首页/「在手机开玩」→「手机运行引擎」→ 安装内置引擎 → 启动 PojavLauncher（版本号自动带入）→ 导入摇杆布局 → 在 Pojav「控制设置」启用「云泽摇杆」；首次进引擎需按 Pojav 提示授予存储权限并下载 Java（26.x 选 Java 25）。
- 云泽摇杆校验：`node scripts/validate-control-layout.js` 通过（7 键 + 1 浮动摇杆，opacity 0.42，4 种横屏分辨率无重叠）。

### iOS

- 交付完整 Xcode 工程包，显示名「云昭·曦月」，工程/目标内部名仍为 `MoyunLauncher`；`MARKETING_VERSION = 1.4.0`、`CURRENT_PROJECT_VERSION = 5`。
- iPhone / iPad 禁止 JIT 与第三方 JVM，**不能本地启动 Minecraft Java 版**；App 内提供版本清单/账户/偏好、默认中文引导、检查更新说明与电脑串流方案（Moonlight / Steam Link / Parsec）。陶瓦联机在 iOS 端不可用，界面会说明。
- 构建机为 Linux，无 macOS/Xcode，未编译 `.ipa`；请在 Mac 上打开 `platforms/ios/MoyunLauncher.xcodeproj`，选择 Team 后运行或 Archive。

## 六、界面截图（1.4.0）

| 联机：房间已就绪（Linux 打包成品实跑） | 联机：大厅待机 |
|---|---|
| ![联机房间就绪](docs/screenshots/desktop-multiplayer.png) | ![联机大厅](docs/screenshots/desktop-multiplayer-lobby.png) |

| 版本隔离：迁移提示 | 更新与热更新：自动热更新与默认 GitHub 地址 |
|---|---|
| ![版本隔离](docs/screenshots/desktop-version-isolation.png) | ![更新与热更新](docs/screenshots/desktop-update.png) |

更多截图见 `docs/screenshots/`：`desktop-multiplayer-guest.png`（访客打洞中）、`desktop-resources.png`、`desktop-content.png`、`desktop-home.png`、`desktop-download.png`、`desktop-settings.png`、`mobile-android-*.png`、`theme-night.png`、`real-launch-minecraft.png`（1.1.0 真实拉起 Minecraft 26.4.1 标题界面）。其中 `desktop-update.png` 底部已裁掉未部署时的 404 提示；部署热更清单后该提示会消失。

## 七、测试与验证记录（2026-12-29）

| 项目 | 结果 |
|---|---|
| 单元测试 `node --test tests/*.test.js` | ✅ **26 项全部通过**（原 21 项全回归 + 新增 `tests/features-1.4.test.js` 5 项：默认设置/默认 GitHub 地址、版本隔离路径解析与迁移合并、`buildLaunchPlan` 隔离 gameDir、真实 Terracotta 进程 start/state/createRoom/reset/无效房间码/stop、`launchGame` 隔离 cwd/`--gameDir`/中文 options.txt） |
| 控制布局校验 | ✅ 7 键 + 1 浮动摇杆，opacity 0.42，4 种横屏无重叠 |
| 开发版自动热更新真实联调（Electron + Xvfb + CDP + 本地 HTTP 服务） | ✅ 用 `pack-hotfix.js 1.4.1` 打测试包并在本地 `http.server 8123` 托管，临时配置把更新地址指向本地；启动约 1.8 秒后自动拉取 `latest.json`、下载、校验、激活（`hotfix/meta.json` 写入 `activeVersion:1.4.1 / fromVersion:1.4.0`），自动重启后加载热更界面，`app:info` 返回 `version:1.4.1, builtinVersion:1.4.0, hotfixVersion:1.4.1`；清空地址后 `updates:check` 回退默认 GitHub 地址并如实返回 `HTTP 404 Not Found`（证明默认地址已指向 `shengtsxk/yunzhao-xiyue` 且尚未部署） |
| 版本隔离真实 UI 联调 | ✅ 临时游戏目录含 `versions/1.20.1/1.20.1.json`、`saves/旧世界/level.dat`、`mods/a.jar`、`options.txt`；点开关 → 弹窗显示《1.20.1》隔离与迁移说明 → 确认后内容出现在 `versions/1.20.1/{saves,mods,options.txt}`，`settings.json` 写入 `versionIsolation:true`，百宝阁显示「…/versions/1.20.1（版本隔离）」并列出 `a.jar` |
| 陶瓦联机真实进程实测 | ✅ 官方 v0.4.2 Linux 二进制 + 模拟组播 `[MOTD]…[AD]25565`：`/state` 从 `host-scanning` → `host-ok` 并生成真实房间码（`U/3003-SSYJ-KVBK-U6AE` 等），`/state/ide` 返回 `waiting`；坏房间码返回 400 → 界面提示「房间码格式不正确」 |
| Linux 1.4.0 打包成品真实运行（Xvfb） | ✅ 从 `dist/YunzhaoXiyue-1.4.0-linux-x64.tar.gz` 解压启动成功；进入「联机」点创建房间 → 组件被从包内 `resources/terracotta/terracotta` 找到并启动 → 模拟局域网世界广播后生成真实房间码 `U/JUJ3-ET95-5J8T-UH5V`、房主成员「墨客」、复制按钮与署名正常；设置页显示当前版本 v1.4.0、自动热更新「已开启」、默认 GitHub 地址与生效地址 |
| Android APK | ✅ 构建成功：`apksigner verify` v2 + v3，证书与 1.1.0–1.3.0 一致；versionCode 5 / versionName 1.4.0；`lib/arm64-v8a/libterracotta.so` 存在且 `zipalign -c -P 16` 通过；manifest 含 `CHANGE_WIFI_MULTICAST_STATE`、`extractNativeLibs=true`、`.TerracottaVpnService`（`BIND_VPN_SERVICE`）；`classes.dex` 含 `TerracottaAndroidAPI` 与 `TerracottaVpnService`；`assets/www/app.js` 含 13 处「陶瓦联机」、`index.html` 含 `data-route="multiplayer"`。⚠️ **未在实体 Android 设备或模拟器上实际安装/启动**（本环境无真机、无 KVM）：VPN 授权弹窗、Wi‑Fi 组播锁、arm64 原生库加载、联机打洞与直连均未真机验证 |
| Windows 便携版 | ✅ 已构建并通过 zip 清单校验（`云昭·曦月.exe`、`resources/terracotta/{terracotta.exe, VCRUNTIME140.DLL}`、最终 1.4.0 源码与前端、JRE 25）；⚠️ 构建机无 Windows/wine，未做运行测试，Windows 下陶瓦组件实际启动未验证 |
| iOS 工程包 | ✅ 已重新生成：显示名 云昭·曦月、MARKETING_VERSION 1.4.0、CURRENT_PROJECT_VERSION 5，WebAssets 为最终 1.4.0 前端；⚠️ 无 macOS/Xcode，未编译 |
| GitHub 热更与 Releases | ✅ **已上线（2026-12-29）**：热更清单/热更包已推送 `main:launcher/hotfix/`，raw 与 `gh-proxy.org` 镜像均 200，zip SHA-256 匹配；v1.3.0 与 v1.4.0 全平台包已上传 Releases（`launcher-v1.3.0`、`launcher-v1.4.0`，预发布标记，不占用游戏版 latest）；国内镜像下载页 `launcher/README.md` |

已知限制：
- **热更已上线**：同版本基线清单不会让 1.4.0 客户端重复更新，真正的在线修复请发 1.4.1+；国内直连 raw 不通时请把更新地址改为 `gh-proxy.org` 镜像清单。
- 桌面端热更新只能升级到**高于当前**的版本号；热更包不替换内置的陶瓦二进制与 Android 原生库，涉及这些的改动需重新发安装包。
- Android 陶瓦联机未真机运行；系统 VPN 授权、部分厂商后台限制与严格 NAT 可能影响打洞，界面已提供直连地址与中文排障提示；Android 端单文件下载上限 160 MB。
- 在线寻源依赖 Modrinth（`api.modrinth.com` / `cdn.modrinth.com`），不可达时界面提示失败可重试；资源包与光影包需在游戏内启用，光影需另装 Iris / Oculus。
- 微软正版登录需在设置页填写自己的 Azure 公共客户端 ID；国内镜像为第三方服务，不可用时自动回退官方源。
- 陶瓦联机基于第三方 P2P 打洞与公共节点中继，首次连接速度、NAT 严格程度与地区网络相关；房主退出存档后房间关闭。

## 八、构建与工程结构

```bash
npm install                       # Electron 45.8.2 + resedit
npm test                          # 26 项单元测试
npm run validate:joystick         # 校验云泽摇杆布局
npm run pack:linux                # dist/YunzhaoXiyue-<ver>-linux-x64.tar.gz
npm run pack:win                  # dist/YunzhaoXiyue-<ver>-win-x64-portable.zip
MOYUN_JDK=/path/to/jdk17 ANDROID_SDK_ROOT=/path/to/android-sdk npm run pack:android
npm run pack:ios                  # 需 xcodeproj gem（Linux 上只生成工程源码 zip）
node scripts/pack-hotfix.js 1.4.1 --out build/hotfix --base-url https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix --notes "修复…|优化…"
GITHUB_TOKEN=ghp_xxx bash scripts/deploy-hotfix-github.sh build/hotfix   # 推送到 shengtsxk/yunzhao-xiyue 的 main:launcher/hotfix/
```

```
moyun-launcher/
├── bootstrap.js                  热更新引导入口（package.json main，支持 hotfix 当前目录加载）
├── src/main/main.js              Electron 主进程：IPC、安装、Forge、别名、热更新、版本隔离、陶瓦联机、百宝阁资源
├── src/main/core/                真实启动核心：version / launcher / java / mirrors / store / updater / resources / terracotta
├── src/main/preload.js           contextBridge 白名单（含 updates:*、resources:*、isolation:*、net:*）
├── src/renderer/                 水墨界面（index.html / app.js / bridge.js / styles.css / assets/fonts）
├── platforms/android/            Android 工程：src（MainActivity / TerracottaVpnService / TerracottaAndroidAPI / ControlProvider / InstallResultReceiver）、engine/PojavLauncher.apk、engine/terracotta/libterracotta.so、control/yunze-joystick.json、keystore
├── platforms/ios/                iOS Xcode 工程源码（显示名 云昭·曦月）
├── vendor/terracotta/            桌面端陶瓦官方二进制（linux-x64 / win32-x64）+ LICENSE + THIRD_PARTY_NOTICES.md
├── scripts/                      build-desktop.js / build-android.sh / build-ios-package.sh / gen-ios-project.rb / pack-hotfix.js / deploy-hotfix-github.sh / validate-control-layout.js
├── tests/                        core.test.js + features.test.js + resources.test.js + features-1.4.test.js
├── build/hotfix/                 1.4.0 基线热更包与 latest.json（未推送）
├── docs/screenshots/             界面截图（含 1.4.0 联机、版本隔离、更新设置）
└── dist/                         四端 1.4.0 成品包 + GitHub 热更部署包
```

## 九、许可与声明

- 本项目代码：MIT License（见 `LICENSE`）。
- **陶瓦联机 Terracotta**：© Burning_TNT 及贡献者，GNU AGPL-3.0-or-later（附打包与 HTTP API 例外），原样内置官方未修改二进制 / 原生库，详见 `THIRD_PARTY_NOTICES.md` 与 `vendor/terracotta/LICENSE`；基于 EasyTier（Apache-2.0 / LGPL-3.0）。
- 内置的 PojavLauncher APK 为独立第三方开源软件（GPL-3.0），仅作为离线安装包原样随 Android 包分发；其著作权归 PojavLauncherTeam 及贡献者所有，详见 `platforms/android/engine/README.txt`。
- 模组、资源包与光影包元数据来自 Modrinth 公开 API，资源版权归各原作者所有，下载即表示同意对应项目页面所标注的许可协议；建议只下载标明允许自由使用的资源。
- Minecraft 为 Mojang Studios 的商标与作品，本项目与 Mojang / Microsoft 无关联；请使用正版账户与正版游戏资源。