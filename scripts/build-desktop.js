#!/usr/bin/env node
'use strict';
/**
 * 云昭·曦月 桌面端构建脚本
 * 用法：node scripts/build-desktop.js <linux-x64|win32-x64>
 * 产物：dist/YunzhaoXiyue-<version>-<platform>-*.{zip,tar.gz}
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PKG = require(path.join(ROOT, 'package.json'));
const VERSION = PKG.version;
const DIST = path.join(ROOT, 'dist');
const BUILD = path.join(ROOT, 'build');
const DEPS = process.env.MOYUN_DEPS || '/tmp/build-deps';
const ELECTRON_VERSION = PKG.devDependencies.electron.replace(/^[^\d]*/, '');
function isTrialChannel() {
  try {
    const s = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'channel.js'), 'utf8');
    return /trial\s*:\s*true/.test(s);
  } catch { return false; }
}
const TRIAL = isTrialChannel();
const SUFFIX = TRIAL ? '-trial' : '';

const TARGETS = {
  'linux-x64': {
    electronName: 'yunzhao-xiyue',
    runtimeKey: 'linux-x64',
    outputName: `YunzhaoXiyue-${VERSION}${SUFFIX}-linux-x64`,
    archive: `YunzhaoXiyue-${VERSION}${SUFFIX}-linux-x64.tar.gz`,
  },
  'win32-x64': {
    electronName: '云昭·曦月.exe',
    runtimeKey: 'win32-x64',
    outputName: `YunzhaoXiyue-${VERSION}${SUFFIX}-win-x64`,
    archive: `YunzhaoXiyue-${VERSION}${SUFFIX}-win-x64-portable.zip`,
  },
};

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: opts.quiet ? ['ignore', 'ignore', 'inherit'] : 'inherit', cwd: opts.cwd || ROOT, env: process.env });
  if (res.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited with ${res.status}`);
}
function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }

async function copyFiltered(src, dst, filter) {
  const st = await fsp.stat(src);
  if (st.isDirectory()) {
    if (filter && !filter(src, null, true)) return;
    await fsp.mkdir(dst, { recursive: true });
    for (const name of await fsp.readdir(src)) {
      const s = path.join(src, name);
      const d = path.join(dst, name);
      if (filter && !filter(s, name, false)) continue;
      await copyFiltered(s, d, filter);
    }
  } else {
    await fsp.mkdir(path.dirname(dst), { recursive: true });
    await fsp.copyFile(src, dst);
    const mode = st.mode & 0o777;
    if (mode & 0o111) await fsp.chmod(dst, mode);
  }
}

const KEEP_LOCALES = new Set(['zh-CN.pak', 'zh-TW.pak', 'en-US.pak']);

async function pruneLocales(stageDir) {
  const dir = path.join(stageDir, 'locales');
  let entries = [];
  try { entries = await fsp.readdir(dir); } catch { return; }
  for (const f of entries) if (!KEEP_LOCALES.has(f)) await fsp.rm(path.join(dir, f), { force: true });
}

async function prepareAppResources(stageDir) {
  const resDir = path.join(stageDir, 'resources');
  ensureDir(resDir);
  rmrf(path.join(resDir, 'default_app.asar'));
  const appDir = path.join(resDir, 'app');
  rmrf(appDir);
  ensureDir(appDir);

  // minimal package.json for the packaged app (no dev deps needed at runtime)
  const appPkg = {
    name: PKG.name, productName: PKG.productName, version: VERSION,
    description: PKG.description, main: PKG.main, author: PKG.author, license: PKG.license,
  };
  await fsp.writeFile(path.join(appDir, 'package.json'), JSON.stringify(appPkg, null, 2) + '\n');
  await copyFiltered(path.join(ROOT, 'src', 'main'), path.join(appDir, 'src', 'main'));
  await copyFiltered(path.join(ROOT, 'src', 'renderer'), path.join(appDir, 'src', 'renderer'));
  await fsp.copyFile(path.join(ROOT, 'bootstrap.js'), path.join(appDir, 'bootstrap.js'));
  if (TRIAL) await fsp.writeFile(path.join(appDir, 'trial.flag'), 'trial\n');
  // preload lives at src/main/preload.js; renderer referenced from main.js as ../renderer
  await fsp.copyFile(path.join(BUILD, 'icon.png'), path.join(resDir, 'icon.png'));
}

async function bundleTerracotta(stageDir, target) {
  const srcDir = path.join(ROOT, 'vendor', 'terracotta', target.runtimeKey);
  const dstDir = path.join(stageDir, 'resources', 'terracotta');
  rmrf(dstDir);
  ensureDir(dstDir);
  const exeName = target.runtimeKey === 'win32-x64' ? 'terracotta.exe' : 'terracotta';
  const exeSrc = path.join(srcDir, exeName);
  if (!fs.existsSync(exeSrc)) throw new Error(`缺少陶瓦联机组件：${exeSrc}`);
  await fsp.copyFile(exeSrc, path.join(dstDir, exeName));
  if (exeName === 'terracotta') await fsp.chmod(path.join(dstDir, exeName), 0o755);
  if (target.runtimeKey === 'win32-x64') {
    const dll = path.join(srcDir, 'VCRUNTIME140.DLL');
    if (fs.existsSync(dll)) await fsp.copyFile(dll, path.join(dstDir, 'VCRUNTIME140.DLL'));
  }
  const lic = path.join(ROOT, 'vendor', 'terracotta', 'LICENSE');
  if (fs.existsSync(lic)) await fsp.copyFile(lic, path.join(dstDir, 'LICENSE'));
  const notices = path.join(ROOT, 'THIRD_PARTY_NOTICES.md');
  if (fs.existsSync(notices)) await fsp.copyFile(notices, path.join(dstDir, 'THIRD_PARTY_NOTICES.md'));
}

async function extractRuntime(stageDir, target) {
  const key = target.runtimeKey;
  const dst = path.join(stageDir, 'resources', 'runtime', key);
  rmrf(dst);
  ensureDir(dst);
  if (key === 'linux-x64') {
    const archive = path.join(DEPS, 'jre-linux.tar.gz');
    if (!fs.existsSync(archive)) throw new Error(`缺少 JRE 归档：${archive}`);
    run('tar', ['-xzf', archive, '-C', dst, '--strip-components=1']);
  } else if (key === 'win32-x64') {
    const archive = path.join(DEPS, 'jre-windows.zip');
    if (!fs.existsSync(archive)) throw new Error(`缺少 JRE 归档：${archive}`);
    const tmp = path.join(os.tmpdir(), `moyun-jre-win-${process.pid}`);
    rmrf(tmp); ensureDir(tmp);
    run('unzip', ['-q', archive, '-d', tmp]);
    const entries = (await fsp.readdir(tmp, { withFileTypes: true })).filter((e) => e.isDirectory());
    const top = entries[0] ? path.join(tmp, entries[0].name) : tmp;
    await copyFiltered(top, dst);
    rmrf(tmp);
  }
  // sanity
  const exe = key === 'win32-x64' ? path.join(dst, 'bin', 'java.exe') : path.join(dst, 'bin', 'java');
  if (!fs.existsSync(exe)) throw new Error(`JRE 解压后缺少可执行文件：${exe}`);
}

async function buildLinux(target) {
  const stageDir = path.join(DIST, target.outputName);
  rmrf(stageDir); ensureDir(stageDir);
  const electronSrc = path.join(ROOT, 'node_modules', 'electron', 'dist');
  await copyFiltered(electronSrc, stageDir, (src, name) => {
    if (name === 'electron') return false; // renamed below
    return true;
  });
  await fsp.copyFile(path.join(electronSrc, 'electron'), path.join(stageDir, target.electronName));
  await fsp.chmod(path.join(stageDir, target.electronName), 0o755);
  await prepareAppResources(stageDir);
  await extractRuntime(stageDir, target);
  await bundleTerracotta(stageDir, target);
  await pruneLocales(stageDir);
  await fsp.writeFile(path.join(stageDir, 'portable.txt'), '将本文件保留在此处，云昭·曦月会使用同目录下的 data 文件夹保存配置、存档与运行时。\n', 'utf8');
  // 软件图标放到目录根，桌面环境（.desktop 的 Icon=icon）与文件管理器可直接显示最新图标
  await fsp.copyFile(path.join(BUILD, 'icon.png'), path.join(stageDir, 'icon.png'));
  const wrapper = `#!/usr/bin/env bash\n# 云昭·曦月 Linux 启动脚本（附带 --no-sandbox 以兼容未配置 SUID 沙箱的发行版）\nDIR="$(cd "$(dirname "$0")" && pwd)"\nexec "$DIR/yunzhao-xiyue" --no-sandbox "$@"\n`;
  await fsp.writeFile(path.join(stageDir, 'start.sh'), wrapper, { mode: 0o755 });
  await fsp.chmod(path.join(stageDir, 'start.sh'), 0o755);
  await fsp.writeFile(path.join(stageDir, '云昭·曦月.desktop'), `[Desktop Entry]\nType=Application\nName=云昭·曦月\nName[en]=Yunzhao Xiyue\nComment=水墨风 Minecraft Java 版启动器\nExec=sh -c 'cd "$(dirname "%k")" && ./start.sh'\nIcon=icon\nStartupWMClass=yunzhao-xiyue\nTerminal=false\nCategories=Game;\n`, 'utf8');
  const guide = `云昭·曦月 · Linux x64 便携版 v${VERSION}\n\n1. 解压后进入目录，双击或在终端执行：bash start.sh\n2. 本目录已内置 Temurin JRE 25（resources/runtime/linux-x64），无需额外安装 Java。\n3. 本目录的 portable.txt 会让配置、游戏运行时与缓存保存在 ./data 中；首次启动会自动生成。\n4. 若桌面图标未显示，可直接运行 start.sh 或为 yunzhao-xiyue 创建快捷方式。\n5. 首次进入需要联网获取版本清单；默认下载源为“智能 · 国内镜像优先”（BMCLAPI → FastMCMirror → Mojang 官方），镜像不可用时自动回退官方，可在“案头”切换下载源或点“镜像测速”。\n6. 支持原版 / Fabric / Forge 安装，安装时可自定义版本别名；启动前会写入 options.txt 的游戏语言，默认简体中文（zh_cn），可在“案头 → 游戏语言”改为 English。\n7. 热更新：默认从 GitHub 仓库 shengtsxk/yunzhao-xiyue 的 launcher/hotfix/latest.json 自动检查并热更新；可在“案头 → 更新与热更新”填写自定义地址或关闭自动更新。\n8. 联机：左侧“联机”内置陶瓦联机 Terracotta v0.4.2（© Burning_TNT 及贡献者，AGPL-3.0，基于 EasyTier）。房主进入存档后「对局域网开放」，再点「创建房间」把房间码发给好友；好友启动游戏到主菜单后输入房间码加入。\n9. 版本隔离：在“案头 → 版本隔离”开启后，每个版本的存档 / 模组 / 配置 / 资源包 / 光影独立存放在 versions/<版本>/ 下，可一键把现有内容合并复制到当前版本。\n`;
  await fsp.writeFile(path.join(stageDir, '使用说明.txt'), guide, 'utf8');
  const archivePath = path.join(DIST, target.archive);
  rmrf(archivePath);
  run('tar', ['-czf', archivePath, '-C', DIST, target.outputName]);
  return { stageDir, archivePath };
}

async function patchWindowsExe(exePath) {
  const ResEdit = require('resedit');
  const PELib = require('pe-library');
  const data = await fsp.readFile(exePath);
  const exe = PELib.NtExecutable.from(data, { ignoreCert: true });
  const res = PELib.NtExecutableResource.from(exe);
  const iconFile = ResEdit.Data.IconFile.from(await fsp.readFile(path.join(BUILD, 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  for (const g of groups) {
    const lang = g.lang || 1033;
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, lang, iconFile.icons.map((item) => item.data));
  }
  const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = vis[0] || ResEdit.Resource.VersionInfo.createEmpty();
  const vparts = VERSION.split('.').map((n) => Number(n) || 0);
  while (vparts.length < 4) vparts.push(0);
  vi.setFileVersion(vparts[0], vparts[1], vparts[2], vparts[3], 1033);
  vi.setProductVersion(vparts[0], vparts[1], vparts[2], vparts[3], 1033);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    CompanyName: 'InkVerse Studio',
    FileDescription: '云昭·曦月 · 水墨风 Minecraft Java 版启动器',
    FileVersion: `${VERSION}.0`,
    InternalName: 'YunzhaoXiyue',
    LegalCopyright: 'Copyright (C) 2026 InkVerse Studio. MIT License.',
    OriginalFilename: '云昭·曦月.exe',
    ProductName: '云昭·曦月',
    ProductVersion: `${VERSION}.0`,
    Comments: '云昭映墨 · 曦月同辉',
  });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  const out = Buffer.from(exe.generate());
  await fsp.writeFile(exePath, out);
}

async function buildWindows(target) {
  const stageDir = path.join(DIST, target.outputName);
  rmrf(stageDir); ensureDir(stageDir);
  const electronSrc = path.join(DEPS, 'win-dist');
  if (!fs.existsSync(path.join(electronSrc, 'electron.exe'))) {
    const zip = path.join(DEPS, `electron-v${ELECTRON_VERSION}-win32-x64.zip`);
    if (!fs.existsSync(zip)) throw new Error(`缺少 Windows Electron 包：${zip}`);
    ensureDir(electronSrc);
    run('unzip', ['-q', zip, '-d', electronSrc]);
  }
  await copyFiltered(electronSrc, stageDir, (src, name) => name !== 'electron.exe');
  const exePath = path.join(stageDir, target.electronName);
  await fsp.copyFile(path.join(electronSrc, 'electron.exe'), exePath);
  await patchWindowsExe(exePath);
  await prepareAppResources(stageDir);
  await extractRuntime(stageDir, target);
  await bundleTerracotta(stageDir, target);
  await pruneLocales(stageDir);
  await fsp.writeFile(path.join(stageDir, 'portable.txt'), '保留本文件即为便携模式：配置、游戏数据与下载的运行时将保存在同目录的 data 文件夹中。\r\n', 'utf8');
  const guide = `云昭·曦月 · Windows x64 便携版 v${VERSION}\r\n\r\n1. 解压整个文件夹（不要只复制 exe），双击“云昭·曦月.exe”即可运行。\r\n2. 本目录已内置 Temurin JRE 25（resources\\runtime\\win32-x64），无需另行安装 Java。\r\n3. portable.txt 表示便携模式：账户、设置、游戏与数据都保存在同目录 data 文件夹，可整体拷到 U 盘。\r\n4. 首次启动会获取版本清单；默认下载源为“智能 · 国内镜像优先”（BMCLAPI → FastMCMirror → Mojang 官方），镜像不可用时自动回退官方，可在“案头”切换下载源或点“镜像测速”；未安装任何版本时请进入“寻源”选择版本并“落墨安装”。\r\n5. 寻源支持原版 / Fabric / Forge，安装时可自定义版本名称（如“FTB 整合包”），版本卷册里也能随时重命名，原版 ID 会保留显示。\r\n6. 进入游戏默认使用简体中文：每次启动前会把 options.txt 的 lang 写为 zh_cn，可在“案头 → 游戏语言”改为 English。\r\n7. 热更新：默认从 GitHub 仓库 shengtsxk/yunzhao-xiyue 的 launcher/hotfix/latest.json 自动检查并热更新；可在“案头 → 更新与热更新”填写自定义地址或关闭自动更新。\r\n8. 若要使用微软正版登录，请在“案头”填写自己的 Azure 应用客户端 ID（公共客户端），然后按设备码提示授权。\r\n9. 联机：左侧“联机”内置陶瓦联机 Terracotta v0.4.2（© Burning_TNT 及贡献者，AGPL-3.0，基于 EasyTier）。房主进入存档后「对局域网开放」，再点“创建房间”把房间码发给好友；好友启动游戏到主菜单后输入房间码加入。\r\n10. 版本隔离：在“案头 → 版本隔离”开启后，每个版本的存档 / 模组 / 配置 / 资源包 / 光影独立存放在 versions\\<版本>\\ 下，可一键把现有内容合并复制到当前版本。\r\n11. Windows 10/11 x64 可直接运行；如被 SmartScreen 提示，请选择“更多信息 → 仍要运行”（本程序未购买代码签名证书）。\r\n`;
  await fsp.writeFile(path.join(stageDir, '使用说明.txt'), '\uFEFF' + guide, 'utf8');
  const archivePath = path.join(DIST, target.archive);
  rmrf(archivePath);
  run('zip', ['-r', '-q', '-6', archivePath, target.outputName], { cwd: DIST });
  return { stageDir, archivePath };
}

async function main() {
  const arg = process.argv[2];
  if (!arg || !TARGETS[arg]) {
    console.error('用法：node scripts/build-desktop.js <linux-x64|win32-x64>');
    process.exit(1);
  }
  ensureDir(DIST);
  const target = TARGETS[arg];
  console.log(`[build-desktop] 开始构建 ${arg} v${VERSION}（Electron ${ELECTRON_VERSION}）`);
  const started = Date.now();
  const res = arg === 'linux-x64' ? await buildLinux(target) : await buildWindows(target);
  const size = fs.statSync(res.archivePath).size;
  console.log(`[build-desktop] 完成：${path.relative(ROOT, res.archivePath)}（${(size / 1048576).toFixed(1)} MB，用时 ${((Date.now() - started) / 1000).toFixed(1)}s）`);
}
main().catch((err) => { console.error('[build-desktop] 失败：', err); process.exit(1); });
