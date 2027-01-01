# 第三方组件与许可声明

## 陶瓦联机 Terracotta

- 项目：Terracotta | 陶瓦联机（https://github.com/burningtnt/Terracotta）
- 版本：v0.4.2
- 作者与版权：© Burning_TNT 及贡献者
- 许可：GNU Affero General Public License v3.0 or later（附打包与 HTTP API 例外）
- 内置形式：
  - 桌面端：原样内置官方发布的未修改二进制（`resources/terracotta/terracotta` / `terracotta.exe` 与 `VCRUNTIME140.DLL`），通过 `--hmcl <portFile>` 集成模式启动，并经本地回环 HTTP API 交互。
  - Android 端：原样内置官方发布的未修改 arm64-v8a 原生库（`lib/arm64-v8a/libterracotta.so`）及其官方 Java 接入类 `net.burningtnt.terracotta.TerracottaAndroidAPI`（原样拷贝），通过系统 `VpnService` 与 JNI 接口交互。
- 本程序在「联机」界面明显位置标识了陶瓦联机的版权信息与项目链接；完整许可文本见 `vendor/terracotta/LICENSE`（桌面端同时随附于 `resources/terracotta/LICENSE`）。
- 陶瓦联机基于 EasyTier（https://github.com/EasyTier/EasyTier，Apache-2.0 / LGPL-3.0）开发；内置组件内已包含 EasyTier 运行时。

## 其他

- PojavLauncher（Android 内置离线引擎包）：GPL-3.0，仅原样作为离线安装包资产打包，不修改其代码。
- Electron：MIT License。
- 思源宋体 / 霞鹜文楷等界面字体：按其各自开源许可使用（见 `src/renderer/assets/fonts`）。
