'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { ensureDir } = require('./util');
const mirrors = require('./mirrors');

function defaultGameDir(platform = process.platform) {
  const home = os.homedir();
  if (platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(appData, '.minecraft');
  }
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'minecraft');
  return path.join(home, '.minecraft');
}

function recommendedMemory(totalBytes = os.totalmem()) {
  const gb = totalBytes / (1024 ** 3);
  let mb = Math.round((gb * 0.35) / 512) * 512;
  mb = Math.max(2048, Math.min(8192, mb));
  return mb;
}

function createDefaultSettings(platform = process.platform) {
  return {
    schema: 1,
    accounts: [],
    activeAccountId: null,
    selectedVersionId: null,
    gameDir: defaultGameDir(platform),
    memory: recommendedMemory(),
    minMemory: 512,
    javaPath: '',
    jvmArgs: '',
    fpsBoost: true, // 帧率优化：低延迟 G1 调优参数 + 游戏进程高优先级
    width: 0,
    height: 0,
    fullscreen: false,
    includeAssets: true,
    concurrency: 16,
    downloadThreads: 4, // 单文件分段并行连接数（1 关闭，2–8 启用）
    downloadSource: 'auto',
    customMirrorUrl: '',
    gameLanguage: 'zh_cn',
    updateUrl: '', // 留空表示使用内置默认地址（shengtsxk/yunzhao-xiyue 热更清单）
    xiyuedianUrl: '', // 曦月殿内容包自定义下载地址（留空使用内置 GitHub Release + 国内镜像）
    autoUpdate: true,
    versionIsolation: false, // HMCL 式版本隔离：每个版本的存档/模组/配置独立存放在 versions/<id>/
    versionAliases: {},
    microsoftClientId: '',
    theme: 'paper',
    reduceMotion: false,
    lastInstalledVersionId: null,
  };
}

function clampInt(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

const MAX_ALIAS_LEN = 32;

/** 版本自定义名称：去控制字符、压缩空白、限长 32 字 */
function sanitizeVersionLabel(value) {
  const clean = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  return Array.from(clean).slice(0, MAX_ALIAS_LEN).join('').trim();
}

function sanitizeUpdateUrl(value) {
  const raw = String(value == null ? '' : value).trim().slice(0, 1024);
  if (!raw) return '';
  let candidate = raw;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = `https://${candidate}`;
  try {
    const u = new URL(candidate);
    if (!/^https?:$/.test(u.protocol)) return '';
    return u.toString();
  } catch {
    return '';
  }
}

function sanitizeVersionAliases(input, base = {}) {
  const out = { ...(base && typeof base === 'object' ? base : {}) };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  let count = 0;
  for (const [rawId, rawValue] of Object.entries(input)) {
    if (count > 400) break;
    const id = String(rawId || '').trim().slice(0, 200);
    if (!id) continue;
    const label = sanitizeVersionLabel(rawValue);
    if (label) {
      out[id] = label;
      count += 1;
    } else {
      delete out[id];
    }
  }
  return out;
}

function sanitizePatch(patch, current) {
  const out = { ...patch };
  if ('memory' in out) out.memory = clampInt(out.memory, 512, 65536, current.memory);
  if ('minMemory' in out) out.minMemory = clampInt(out.minMemory, 256, 8192, current.minMemory);
  if ('minMemory' in out || 'memory' in out) {
    const maxMem = out.memory ?? current.memory;
    const minMem = out.minMemory ?? current.minMemory;
    if (minMem > maxMem) {
      if ('minMemory' in out) out.minMemory = maxMem;
      else out.minMemory = Math.min(512, maxMem);
    }
  }
  if ('width' in out) out.width = clampInt(out.width, 0, 7680, current.width);
  if ('height' in out) out.height = clampInt(out.height, 0, 4320, current.height);
  if ('concurrency' in out) out.concurrency = clampInt(out.concurrency, 4, 32, current.concurrency);
  if ('downloadThreads' in out) out.downloadThreads = clampInt(out.downloadThreads, 1, 8, current.downloadThreads || 4);
  if ('fpsBoost' in out) out.fpsBoost = Boolean(out.fpsBoost);
  if ('fullscreen' in out) out.fullscreen = Boolean(out.fullscreen);
  if ('includeAssets' in out) out.includeAssets = Boolean(out.includeAssets);
  if ('reduceMotion' in out) out.reduceMotion = Boolean(out.reduceMotion);
  if ('autoUpdate' in out) out.autoUpdate = Boolean(out.autoUpdate);
  if ('versionIsolation' in out) out.versionIsolation = Boolean(out.versionIsolation);
  if ('theme' in out) out.theme = out.theme === 'night' ? 'night' : 'paper';
  if ('jvmArgs' in out) out.jvmArgs = String(out.jvmArgs || '').slice(0, 2000);
  if ('javaPath' in out) out.javaPath = String(out.javaPath || '').slice(0, 1024);
  if ('gameDir' in out) out.gameDir = String(out.gameDir || current.gameDir).slice(0, 1024);
  if ('downloadSource' in out) {
    const v = String(out.downloadSource || 'auto').trim().toLowerCase();
    out.downloadSource = ['auto', 'bmclapi', 'fastmcmirror', 'official', 'custom'].includes(v) ? v : 'auto';
  }
  if ('customMirrorUrl' in out) {
    out.customMirrorUrl = mirrors.normalizeCustomBase(String(out.customMirrorUrl || '').trim().slice(0, 512));
  }
  if ('gameLanguage' in out) {
    out.gameLanguage = String(out.gameLanguage || '').toLowerCase() === 'en_us' ? 'en_us' : 'zh_cn';
  }
  if ('microsoftClientId' in out) out.microsoftClientId = String(out.microsoftClientId || '').trim().slice(0, 64);
  if ('updateUrl' in out) out.updateUrl = sanitizeUpdateUrl(out.updateUrl);
  if ('xiyuedianUrl' in out) out.xiyuedianUrl = sanitizeUpdateUrl(out.xiyuedianUrl);
  if ('versionAliases' in out) out.versionAliases = sanitizeVersionAliases(out.versionAliases, current.versionAliases || {});
  // Never allow renderer patches to touch accounts / active account directly.
  delete out.accounts;
  delete out.activeAccountId;
  delete out.schema;
  return out;
}

class Store {
  constructor(dataDir, { platform = process.platform } = {}) {
    this.dataDir = dataDir;
    this.platform = platform;
    this.settingsPath = path.join(dataDir, 'settings.json');
    this.settings = createDefaultSettings(platform);
    this.load();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
      if (raw && typeof raw === 'object') {
        const merged = { ...createDefaultSettings(this.platform), ...raw };
        merged.accounts = Array.isArray(raw.accounts) ? raw.accounts.filter((a) => a && a.id && a.name) : [];
        merged.updateUrl = sanitizeUpdateUrl(merged.updateUrl);
        merged.xiyuedianUrl = sanitizeUpdateUrl(merged.xiyuedianUrl);
        merged.versionAliases = sanitizeVersionAliases(merged.versionAliases, {});
        this.settings = merged;
      }
    } catch { /* first run */ }
    return this.settings;
  }

  save() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.settingsPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(this.settings, null, 2), 'utf8');
    fs.renameSync(tmp, this.settingsPath);
  }

  get() {
    return this.settings;
  }

  update(patch = {}) {
    const safe = sanitizePatch(patch, this.settings);
    this.settings = { ...this.settings, ...safe };
    this.save();
    return this.settings;
  }

  setVersionAlias(id, label) {
    const key = String(id || '').trim();
    if (!key) throw new Error('缺少版本 ID');
    const clean = sanitizeVersionLabel(label);
    const aliases = { ...(this.settings.versionAliases || {}) };
    if (clean) aliases[key] = clean;
    else delete aliases[key];
    this.settings.versionAliases = sanitizeVersionAliases(aliases, {});
    this.save();
    return this.settings.versionAliases;
  }

  getVersionAlias(id) {
    return (this.settings.versionAliases || {})[id] || '';
  }

  getActiveAccount() {
    if (!this.settings.accounts.length) return null;
    return this.settings.accounts.find((a) => a.id === this.settings.activeAccountId) || this.settings.accounts[0] || null;
  }

  addAccount(account) {
    const accounts = this.settings.accounts.filter((a) => a.id !== account.id && !(a.type === account.type && a.name === account.name));
    accounts.unshift(account);
    this.settings.accounts = accounts;
    this.settings.activeAccountId = account.id;
    this.save();
    return account;
  }

  removeAccount(id) {
    this.settings.accounts = this.settings.accounts.filter((a) => a.id !== id);
    if (this.settings.activeAccountId === id) {
      this.settings.activeAccountId = this.settings.accounts[0]?.id || null;
    }
    this.save();
    return this.settings;
  }

  setActiveAccount(id) {
    if (!this.settings.accounts.some((a) => a.id === id)) throw new Error('账户不存在');
    this.settings.activeAccountId = id;
    this.save();
    return this.getActiveAccount();
  }

  replaceAccount(account) {
    this.settings.accounts = this.settings.accounts.map((a) => (a.id === account.id ? account : a));
    this.save();
    return account;
  }

  ensureDirs() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(path.join(this.dataDir, 'cache'), { recursive: true });
  }
}

module.exports = {
  Store,
  defaultGameDir,
  recommendedMemory,
  createDefaultSettings,
  sanitizePatch,
  sanitizeVersionLabel,
  sanitizeVersionAliases,
  sanitizeUpdateUrl,
};