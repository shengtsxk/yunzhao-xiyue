'use strict';

/**
 * 热更新核心（纯 Node，无 Electron 依赖，便于单元测试）：
 *  - 检查更新：读取更新地址对应的 latest.json 清单
 *  - 下载更新包：流式下载 + SHA-256 校验 + 大小限制
 *  - 纯 JS 安全解压：拒绝路径穿越、符号链接、加密条目与超大压缩包
 *  - 激活与回滚：data/hotfix/current 目录切换，bootstrap.js 优先加载
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const {
  ensureDir,
  exists,
  fetchJson,
  downloadFile,
  readZipEntries,
  extractZipEntries,
  safeJoin,
} = require('./util');

const MAX_ZIP_BYTES = 96 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 220 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 1200;
const HOTFIX_SUBDIR = 'hotfix';
// 默认热更清单：托管在 GitHub 仓库 shengtsxk/yunzhao-xiyue 的 launcher/hotfix 目录（main 分支）。
// 国内优先走 gh-proxy.org 镜像，同时保留 raw 与 ghproxy.net 备用；自定义地址仍按原样访问。
const GITHUB_UPDATE_URL = 'https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json';
const DEFAULT_UPDATE_URL = `https://gh-proxy.org/${GITHUB_UPDATE_URL}`;
const DEFAULT_UPDATE_CANDIDATES = [
  DEFAULT_UPDATE_URL,
  GITHUB_UPDATE_URL,
  `https://ghproxy.net/${GITHUB_UPDATE_URL}`,
];

function buildMirrorCandidates(url) {
  const value = String(url || '').trim();
  if (!value) return [];
  let bare = value;
  for (const prefix of ['https://gh-proxy.org/', 'https://ghproxy.net/']) {
    if (bare.startsWith(prefix)) bare = bare.slice(prefix.length);
  }
  const list = [];
  if (/^https:\/\/(raw\.githubusercontent\.com|github\.com)\//i.test(bare)) {
    list.push(`https://gh-proxy.org/${bare}`, `https://ghproxy.net/${bare}`, bare);
  } else {
    list.push(value);
  }
  return [...new Set(list)];
}

function normalizeVersion(value) {
  let v = String(value == null ? '' : value).trim();
  if (v.startsWith('v') || v.startsWith('V')) v = v.slice(1);
  return v;
}

function parseVersion(value) {
  const v = normalizeVersion(value);
  const m = /^(\d+(?:\.\d+){0,3})(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(v);
  if (!m) return null;
  const nums = m[1].split('.').map((n) => Number(n));
  while (nums.length < 4) nums.push(0);
  return { nums, pre: m[2] || '', raw: v };
}

/** 比较两个版本号：a>b 返回 1，a<b 返回 -1，相等返回 0 */
function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) {
    const sa = normalizeVersion(a);
    const sb = normalizeVersion(b);
    return sa === sb ? 0 : sa > sb ? 1 : -1;
  }
  for (let i = 0; i < 4; i += 1) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1; // 正式版高于预发布版
  if (!pb.pre) return -1;
  const sa = pa.pre.split('.');
  const sb = pb.pre.split('.');
  const n = Math.max(sa.length, sb.length);
  for (let i = 0; i < n; i += 1) {
    const x = sa[i];
    const y = sb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) {
      const d = Number(x) - Number(y);
      if (d) return d > 0 ? 1 : -1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

/**
 * 更新地址支持两种写法：
 *  - 基址：https://example.com/hotfix/  → 自动补 latest.json
 *  - 完整清单地址：https://example.com/hotfix/latest.json
 */
function resolveManifestUrl(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return '';
  let candidate = raw;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = `https://${candidate}`;
  let u;
  try {
    u = new URL(candidate);
  } catch {
    return '';
  }
  if (!/^https?:$/.test(u.protocol)) return '';
  if (!/\.json$/i.test(u.pathname)) {
    u.pathname = `${u.pathname.replace(/\/+$/, '')}/latest.json`;
  }
  u.hash = '';
  return u.toString();
}

function resolveZipUrl(raw, manifestUrl) {
  const value = String(raw || '').trim();
  if (!value) return '';
  try {
    const u = new URL(value, manifestUrl);
    if (!/^https?:$/.test(u.protocol)) return '';
    return u.toString();
  } catch {
    return '';
  }
}

function normalizeManifest(raw, manifestUrl) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('更新清单格式不正确（应为 JSON 对象）');
  const version = normalizeVersion(raw.version || raw.latest || '');
  if (!parseVersion(version)) throw new Error('更新清单缺少合法的 version 字段');
  const zipRaw = raw.zipUrl || raw.zip || raw.url || raw.downloadUrl || raw.package || '';
  const zipUrl = resolveZipUrl(zipRaw, manifestUrl);
  const fallbackRaw = Array.isArray(raw.zipFallbackUrls) ? raw.zipFallbackUrls : (Array.isArray(raw.fallbackUrls) ? raw.fallbackUrls : []);
  const zipFallbackUrls = [];
  for (const item of fallbackRaw) {
    const u = resolveZipUrl(item, manifestUrl);
    if (u && u !== zipUrl && !zipFallbackUrls.includes(u)) zipFallbackUrls.push(u);
  }
  const sha256 = String(raw.sha256 || '').trim().toLowerCase();
  if (sha256 && !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('更新清单的 sha256 格式不正确');
  const notes = Array.isArray(raw.notes)
    ? raw.notes.map((x) => String(x)).join('\n')
    : String(raw.notes || raw.changelog || raw.description || '').slice(0, 4000);
  return {
    version,
    notes,
    zipUrl,
    zipFallbackUrls,
    sha256,
    size: Number(raw.size) > 0 ? Number(raw.size) : 0,
    minVersion: normalizeVersion(raw.minVersion || ''),
    publishedAt: raw.publishedAt || raw.date || null,
    manifestUrl,
  };
}

async function fetchManifest(updateUrl, { timeout = 12000, retries = 1 } = {}) {
  const manifestUrl = resolveManifestUrl(updateUrl);
  if (!manifestUrl) {
    const err = new Error('尚未配置更新地址');
    err.code = 'NO_UPDATE_URL';
    throw err;
  }
  const candidates = manifestUrl === DEFAULT_UPDATE_URL || manifestUrl === GITHUB_UPDATE_URL
    ? DEFAULT_UPDATE_CANDIDATES
    : buildMirrorCandidates(manifestUrl);
  const raw = await fetchJson(manifestUrl, { timeout, retries, urlCandidates: candidates });
  return normalizeManifest(raw, manifestUrl);
}

/**
 * 检查更新。未配置更新地址时返回 configured:false（不视为错误）。
 */
async function checkForUpdate({ currentVersion, updateUrl, timeout = 12000, retries = 1 } = {}) {
  const manifestUrl = resolveManifestUrl(updateUrl);
  const current = normalizeVersion(currentVersion);
  if (!manifestUrl) {
    return {
      configured: false,
      currentVersion: current,
      latestVersion: '',
      hasUpdate: false,
      notes: '',
      zipUrl: '',
      sha256: '',
      size: 0,
      manifestUrl: '',
      checkedAt: new Date().toISOString(),
    };
  }
  const manifest = await fetchManifest(updateUrl, { timeout, retries });
  const hasUpdate = compareVersions(manifest.version, current) > 0;
  let tooOld = false;
  if (manifest.minVersion && parseVersion(manifest.minVersion)) {
    tooOld = compareVersions(current, manifest.minVersion) < 0;
  }
  return {
    configured: true,
    currentVersion: current,
    latestVersion: manifest.version,
    hasUpdate,
    tooOld,
    notes: manifest.notes,
    zipUrl: manifest.zipUrl,
    sha256: manifest.sha256,
    size: manifest.size,
    minVersion: manifest.minVersion,
    publishedAt: manifest.publishedAt,
    manifestUrl,
    checkedAt: new Date().toISOString(),
    manifest,
  };
}

async function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function downloadToFile(url, dest, { sha256 = '', size = 0, onProgress = () => {}, signal, maxBytes = MAX_ZIP_BYTES } = {}) {
  await ensureDir(path.dirname(dest));
  const candidates = buildMirrorCandidates(url);
  let lastPercent = 0;
  const res = await downloadFile(url, dest, {
    urls: candidates,
    size: Number(size) || undefined,
    segments: 4,
    retries: 2,
    timeout: 45000,
    signal,
    skipIfExists: false,
    onProgress: ({ bytes, total }) => {
      const tot = total || size || 0;
      const pct = tot ? Math.min(99, Math.round((bytes / tot) * 100)) : 0;
      lastPercent = pct;
      onProgress({ phase: 'download', bytes, totalBytes: tot, percent: pct });
    },
  });
  if (res.bytes > maxBytes) {
    await fsp.unlink(dest).catch(() => {});
    throw new Error(`更新包过大（${(res.bytes / 1048576).toFixed(1)} MB），已拒绝`);
  }
  let digest = '';
  if (sha256) {
    digest = await sha256File(dest);
    if (digest !== sha256) {
      await fsp.unlink(dest).catch(() => {});
      throw new Error('更新包校验失败（SHA-256 不匹配），已丢弃');
    }
  }
  onProgress({ phase: 'download', bytes: res.bytes, totalBytes: res.bytes, percent: 100 });
  return { digest, bytes: res.bytes };
}

function inspectZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('更新包不是有效的 ZIP 文件');
  if (buf.length > MAX_ZIP_BYTES) throw new Error('更新包超过大小限制');
  const entries = readZipEntries(buf);
  if (entries.length > MAX_ZIP_ENTRIES) throw new Error('更新包内文件数量过多');
  let total = 0;
  for (const e of entries) {
    if (e.flags & 0x1) throw new Error(`更新包含加密条目：${e.name}`);
    if (e.isSymlink) throw new Error(`更新包不允许包含符号链接：${e.name}`);
    const clean = String(e.name || '').replace(/\\/g, '/');
    if (!clean) continue;
    if (clean.startsWith('/') || /^[A-Za-z]:/.test(clean) || clean.split('/').includes('..')) {
      throw new Error(`更新包含非法路径：${e.name}`);
    }
    total += Number(e.uncompSize) || 0;
    if (total > MAX_UNCOMPRESSED_BYTES) throw new Error('更新包解压后体积超过限制');
  }
  return { entries, totalUncompressed: total };
}

async function rimraf(target) {
  try {
    await fsp.rm(target, { recursive: true, force: true });
  } catch { /* ignore */ }
}

function resolvePayloadRoot(dir) {
  if (fs.existsSync(path.join(dir, 'src', 'main', 'main.js'))) return dir;
  let names = [];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch { /* ignore */ }
  if (names.length === 1) {
    const nested = path.join(dir, names[0]);
    if (fs.existsSync(path.join(nested, 'src', 'main', 'main.js'))) return nested;
  }
  const err = new Error('更新包内容不完整：缺少 src/main/main.js');
  err.code = 'BAD_HOTFIX_PACKAGE';
  throw err;
}

function readHotfixMeta(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, HOTFIX_SUBDIR, 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** 读取当前热更新状态；active 仅在版本高于内置版本且文件完整时为 true */
function getHotfixInfo(dataDir, builtinVersion = '') {
  const meta = readHotfixMeta(dataDir);
  const currentDir = path.join(dataDir, HOTFIX_SUBDIR, 'current');
  const version = meta && meta.activeVersion ? normalizeVersion(meta.activeVersion) : '';
  const valid = Boolean(
    version
    && parseVersion(version)
    && fs.existsSync(path.join(currentDir, 'src', 'main', 'main.js'))
    && fs.existsSync(path.join(currentDir, 'src', 'renderer', 'index.html'))
  );
  let active = false;
  if (valid && builtinVersion) {
    if (parseVersion(builtinVersion)) active = compareVersions(version, builtinVersion) > 0;
    else active = true;
  } else {
    active = valid;
  }
  return {
    builtinVersion: normalizeVersion(builtinVersion || ''),
    hotfixVersion: version,
    active,
    activeVersion: active ? version : normalizeVersion(builtinVersion || ''),
    previousVersion: meta && meta.previousVersion ? normalizeVersion(meta.previousVersion) : '',
    activatedAt: meta && meta.activatedAt ? meta.activatedAt : null,
    dir: active ? currentDir : '',
  };
}

/**
 * 下载并激活热更新包。
 * manifest 可以来自 checkForUpdate 返回的 manifest 字段，也可手动给出 {version, zipUrl, sha256}。
 */
async function applyUpdate({ dataDir, manifest, currentVersion = '', onProgress = () => {}, signal } = {}) {
  if (!dataDir) throw new Error('缺少数据目录');
  if (!manifest || !manifest.version) throw new Error('缺少更新清单');
  const version = normalizeVersion(manifest.version);
  if (!parseVersion(version)) throw new Error('更新版本号不合法');
  if (!manifest.zipUrl) {
    const err = new Error('更新清单中没有可用的更新包地址（zipUrl）');
    err.code = 'NO_PACKAGE_URL';
    throw err;
  }
  const root = path.join(dataDir, HOTFIX_SUBDIR);
  const downloadsDir = path.join(root, 'downloads');
  await ensureDir(downloadsDir);
  const safeVer = version.replace(/[^0-9A-Za-z._-]/g, '_');
  const zipPath = path.join(downloadsDir, `hotfix-${safeVer}.zip`);

  onProgress({ phase: 'prepare', message: '准备下载更新包…', percent: 1 });
  let cachedOk = false;
  if (await exists(zipPath)) {
    if (manifest.sha256) {
      cachedOk = (await sha256File(zipPath).catch(() => '')) === manifest.sha256;
    } else {
      const st = await fsp.stat(zipPath).catch(() => null);
      cachedOk = Boolean(st && st.size > 100 && st.size <= MAX_ZIP_BYTES);
    }
  }
  if (!cachedOk) {
    const candidates = [];
    const push = (u) => { const v = String(u || '').trim(); if (v && !candidates.includes(v)) candidates.push(v); };
    push(manifest.zipUrl);
    for (const u of Array.isArray(manifest.zipFallbackUrls) ? manifest.zipFallbackUrls : []) push(u);
    for (const u of buildMirrorCandidates(manifest.zipUrl)) push(u);
    let lastErr = null;
    for (let i = 0; i < candidates.length; i += 1) {
      try {
        await downloadToFile(candidates[i], zipPath, {
          sha256: manifest.sha256 || '',
          size: manifest.size || 0,
          signal,
          onProgress: (p) => onProgress({
            phase: 'download',
            message: i === 0 ? `下载更新包 ${p.percent}%` : `主下载源失败，切换备用源（${i}）… ${p.percent}%`,
            percent: 2 + Math.min(1, (p.percent || 0) / 100) * 68,
            bytes: p.bytes,
            totalBytes: p.totalBytes,
          }),
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        await fsp.rm(zipPath, { force: true }).catch(() => {});
      }
    }
    if (lastErr) throw new Error(`下载更新包失败（已尝试 ${candidates.length} 个下载源）：${lastErr.message || lastErr}`);
  } else {
    onProgress({ phase: 'download', message: '已复用校验通过的更新包', percent: 70 });
  }

  onProgress({ phase: 'extract', message: '校验并解压更新包…', percent: 74 });
  const buf = await fsp.readFile(zipPath);
  if (buf.length > MAX_ZIP_BYTES) throw new Error('更新包超过大小限制');
  if (manifest.sha256) {
    const digest = crypto.createHash('sha256').update(buf).digest('hex');
    if (digest !== manifest.sha256) throw new Error('更新包校验失败（SHA-256 不匹配），已丢弃');
  }
  const { entries } = inspectZip(buf);
  const staging = path.join(root, `staging-${Date.now()}-${process.pid}`);
  await rimraf(staging);
  await ensureDir(staging);
  try {
    await extractZipEntries(entries, staging);
    // 再确认解压产物全部位于 staging 内（双保险）
    const payload = resolvePayloadRoot(staging);
    const pkgFile = path.join(payload, 'package.json');
    if (fs.existsSync(pkgFile)) {
      try {
        const pkg = JSON.parse(await fsp.readFile(pkgFile, 'utf8'));
        if (pkg.version && compareVersions(normalizeVersion(pkg.version), version) !== 0) {
          throw new Error(`更新包版本（${pkg.version}）与清单版本（${version}）不一致`);
        }
      } catch (err) {
        if (String(err.message || '').includes('不一致')) throw err;
      }
    }
    if (!fs.existsSync(path.join(payload, 'src', 'main', 'main.js')) || !fs.existsSync(path.join(payload, 'src', 'renderer', 'index.html'))) {
      throw new Error('更新包缺少主进程或界面文件');
    }
    await fsp.writeFile(path.join(payload, '.hotfix.json'), JSON.stringify({
      version,
      fromVersion: normalizeVersion(currentVersion),
      appliedAt: new Date().toISOString(),
    }, null, 2));

    onProgress({ phase: 'activate', message: '切换到新版本…', percent: 92 });
    const currentDir = path.join(root, 'current');
    const prevDir = path.join(root, 'previous');
    const oldMeta = readHotfixMeta(dataDir);
    await rimraf(prevDir);
    if (await exists(currentDir)) {
      await fsp.rename(currentDir, prevDir);
    }
    try {
      await fsp.rename(payload, currentDir);
    } catch (err) {
      // 回滚
      if (await exists(prevDir)) await fsp.rename(prevDir, currentDir).catch(() => {});
      throw err;
    }
    const meta = {
      activeVersion: version,
      previousVersion: (oldMeta && oldMeta.activeVersion) || '',
      fromVersion: normalizeVersion(currentVersion),
      activatedAt: new Date().toISOString(),
    };
    const metaTmp = path.join(root, `meta.json.tmp-${process.pid}`);
    await fsp.writeFile(metaTmp, JSON.stringify(meta, null, 2));
    await fsp.rename(metaTmp, path.join(root, 'meta.json'));
    await rimraf(staging);
    onProgress({ phase: 'done', message: '热更新已就绪', percent: 100 });
    return {
      version,
      activeVersion: version,
      dir: currentDir,
      previousVersion: meta.previousVersion,
      verified: Boolean(manifest.sha256),
    };
  } catch (err) {
    await rimraf(staging);
    throw err;
  }
}

/** 清除热更新并恢复内置版本 */
async function clearHotfix(dataDir) {
  const root = path.join(dataDir, HOTFIX_SUBDIR);
  await rimraf(path.join(root, 'current'));
  await rimraf(path.join(root, 'previous'));
  await rimraf(path.join(root, 'meta.json'));
  try {
    for (const name of await fsp.readdir(root)) {
      if (name.startsWith('staging-')) await rimraf(path.join(root, name));
    }
  } catch { /* ignore */ }
  return getHotfixInfo(dataDir);
}

module.exports = {
  MAX_ZIP_BYTES,
  MAX_UNCOMPRESSED_BYTES,
  DEFAULT_UPDATE_URL,
  DEFAULT_UPDATE_CANDIDATES,
  buildMirrorCandidates,
  normalizeVersion,
  parseVersion,
  compareVersions,
  resolveManifestUrl,
  resolveZipUrl,
  normalizeManifest,
  fetchManifest,
  checkForUpdate,
  sha256File,
  inspectZip,
  resolvePayloadRoot,
  getHotfixInfo,
  applyUpdate,
  clearHotfix,
  safeJoin,
};
