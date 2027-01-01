'use strict';

/**
 * 云昭·曦月启动入口（热更新引导）：
 *  1. 先读取内置 package.json 版本；
 *  2. 若数据目录 hotfix/current 存在且版本高于内置版本、入口完整，则优先加载热更新代码；
 *  3. 热更新加载失败自动回退内置版本，保证启动器不会被一次坏更新打不开。
 *
 * 热更目录结构（需与桌面端相同的数据目录，例如：
 *   Windows: %APPDATA%\MoyunLauncher\hotfix\current
 *   Linux:   ~/.config/MoyunLauncher/hotfix\current 或便携 data/hotfix/current）：
 *   src/main/main.js、src/main/preload.js、src/renderer/index.html 等完整应用源码。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const BUILTIN_ENTRY = path.join(__dirname, 'src', 'main', 'main.js');

function normalizeVersion(v) {
  let s = String(v || '').trim();
  if (s.startsWith('v') || s.startsWith('V')) s = s.slice(1);
  return s;
}

function parseVersion(v) {
  const m = /^(\d+(?:\.\d+){0,3})(?:-([0-9A-Za-z.-]+))?$/.exec(normalizeVersion(v));
  if (!m) return null;
  const nums = m[1].split('.').map(Number);
  while (nums.length < 4) nums.push(0);
  return { nums, pre: m[2] || '' };
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 4; i += 1) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

function resolveDataDir() {
  try {
    const { app } = require('electron');
    let exeDir = '';
    try { exeDir = path.dirname(app.getPath('exe')); } catch { /* ignore */ }
    if (app.isPackaged && exeDir) {
      try {
        if (fs.existsSync(path.join(exeDir, 'portable.txt'))) return path.join(exeDir, 'data');
      } catch { /* ignore */ }
    }
    try { return path.join(app.getPath('appData'), 'MoyunLauncher'); } catch { /* ignore */ }
  } catch { /* 非 Electron 环境（测试） */ }
  if (process.env.YUNZHAO_DATA_DIR) return process.env.YUNZHAO_DATA_DIR;
  return path.join(os.homedir(), '.moyun-launcher-data');
}

function appendLog(dataDir, line) {
  try {
    const dir = path.join(dataDir, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'hotfix.log'), `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch { /* ignore */ }
}

function readBuiltinVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    return normalizeVersion(pkg.version || '');
  } catch {
    return '';
  }
}

/**
 * 选择要加载的入口；返回 { entry, hotfixVersion, dataDir, builtinVersion }
 * 纯函数便于测试（不在这里 require 入口）。
 */
function isTrialBuild(appRoot = __dirname) {
  try { return fs.existsSync(path.join(appRoot, 'trial.flag')); } catch { return false; }
}

function resolveEntry({ appRoot = __dirname, dataDir = resolveDataDir(), builtinVersion = readBuiltinVersion() } = {}) {
  const builtinEntry = path.join(appRoot, 'src', 'main', 'main.js');
  const result = { entry: builtinEntry, hotfixVersion: '', dataDir, builtinVersion, reason: 'builtin' };
  // 体验服：始终加载安装包内置版本，忽略本地残留热更目录
  if (isTrialBuild(appRoot)) return { ...result, reason: 'trial' };
  try {
    const hotfixRoot = path.join(dataDir, 'hotfix');
    const metaFile = path.join(hotfixRoot, 'meta.json');
    const currentDir = path.join(hotfixRoot, 'current');
    if (!fs.existsSync(metaFile)) return result;
    let meta;
    try {
      meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    } catch {
      return { ...result, reason: 'bad-meta' };
    }
    const version = normalizeVersion(meta && meta.activeVersion);
    if (!parseVersion(version)) return { ...result, reason: 'bad-meta' };
    if (builtinVersion && compareVersions(version, builtinVersion) <= 0) return { ...result, reason: 'not-newer' };
    const candidate = path.join(currentDir, 'src', 'main', 'main.js');
    const preload = path.join(currentDir, 'src', 'main', 'preload.js');
    const renderer = path.join(currentDir, 'src', 'renderer', 'index.html');
    if (!fs.existsSync(candidate) || !fs.existsSync(preload) || !fs.existsSync(renderer)) {
      return { ...result, reason: 'incomplete' };
    }
    const pkgFile = path.join(currentDir, 'package.json');
    if (fs.existsSync(pkgFile)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
        if (pkg.version && compareVersions(normalizeVersion(pkg.version), version) !== 0) {
          return { ...result, reason: 'version-mismatch' };
        }
      } catch { /* ignore malformed optional package.json */ }
    }
    return { entry: candidate, hotfixVersion: version, dataDir, builtinVersion, reason: 'hotfix' };
  } catch (err) {
    return { ...result, reason: `error:${err.message}` };
  }
}

function start() {
  const plan = resolveEntry();
  if (plan.builtinVersion) process.env.YUNZHAO_BUILTIN_VERSION = plan.builtinVersion;
  if (plan.hotfixVersion) {
    process.env.YUNZHAO_HOTFIX_VERSION = plan.hotfixVersion;
    process.env.YUNZHAO_HOTFIX_DIR = path.dirname(path.dirname(path.dirname(plan.entry)));
  }
  try {
    require(plan.entry);
    if (plan.hotfixVersion) appendLog(plan.dataDir, `已加载热更新 ${plan.hotfixVersion}（内置 ${plan.builtinVersion}）`);
  } catch (err) {
    if (!plan.hotfixVersion) throw err;
    appendLog(plan.dataDir, `热更新 ${plan.hotfixVersion} 加载失败，回退内置版本：${err && err.stack ? err.stack : err}`);
    delete process.env.YUNZHAO_HOTFIX_VERSION;
    delete process.env.YUNZHAO_HOTFIX_DIR;
    require(BUILTIN_ENTRY);
  }
}

// Electron 45 的主进程入口不以 require.main === module 暴露；在 Electron 运行时中同样自动启动
if (require.main === module || process.versions.electron) start();

module.exports = { resolveEntry, resolveDataDir, compareVersions, parseVersion, readBuiltinVersion };
