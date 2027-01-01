'use strict';

/**
 * 曦月殿 · 内容包服务
 * - 启动器安装包内不携带内容包；用户点击「下载曦月殿」后才开始下载 / 校验 / 解压
 * - 支持断点续传（util.downloadFile 分段下载 + .part 续传）、SHA-1 与大小校验、离线包导入
 * - 通过 xiYue://pack/ 自定义协议向启动器内嵌游戏提供 4K 分层背景、过场视频、音乐与数据
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');

const { ensureDir, safeJoin, downloadFile, sleep } = require('./util');

const PACK = {
  version: '1.0.0',
  fileName: 'xiyuedian-pack-1.0.0.zip',
  bytes: 1755998154,
  sha1: '7c18a111293f1643b4f8278bee5cd00f57ef5c43',
  fileCount: 123,
  minBytes: 1024 * 1024 * 1024,
};

const GITHUB_RELEASE_URL = 'https://github.com/shengtsxk/yunzhao-xiyue/releases/download/xiyuedian-v1.0.0/xiyuedian-pack-1.0.0.zip';
// 国内 CDN 主源（支持 Range 断点续传，SHA-1 与 PACK.sha1 一致）
const PRIMARY_PACK_URL = 'https://aka.doubaocdn.com/s/w5mMhNd6HL';
const MIRROR_PREFIXES = [
  'https://ghfast.top/',
  'https://gh-proxy.com/',
  'https://ghproxy.net/',
  'https://mirror.ghproxy.com/',
];

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function httpError(message, code) {
  const err = new Error(message);
  if (code) err.code = code;
  return err;
}

function normalizeHttpUrl(raw) {
  const s = String(raw == null ? '' : raw).trim().slice(0, 1024);
  if (!s) return '';
  let candidate = s;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = `https://${candidate}`;
  try {
    const u = new URL(candidate);
    if (!/^https?:$/.test(u.protocol)) return '';
    return u.toString();
  } catch {
    return '';
  }
}

async function sha1Streaming(file, { signal, onProgress } = {}) {
  const hash = crypto.createHash('sha1');
  const stat = await fsp.stat(file);
  let done = 0;
  let last = 0;
  await new Promise((resolve, reject) => {
    const rs = fs.createReadStream(file);
    let settled = false;
    const fail = (e) => {
      if (settled) return;
      settled = true;
      try { rs.destroy(); } catch { /* ignore */ }
      reject(e);
    };
    const onAbort = () => fail(new Error('已取消'));
    if (signal) {
      if (signal.aborted) return fail(new Error('已取消'));
      signal.addEventListener('abort', onAbort, { once: true });
    }
    rs.on('data', (chunk) => {
      if (signal && signal.aborted) return fail(new Error('已取消'));
      hash.update(chunk);
      done += chunk.length;
      const now = Date.now();
      if (onProgress && now - last > 180) {
        last = now;
        onProgress({ bytes: done, total: stat.size });
      }
    });
    rs.on('error', fail);
    rs.on('end', () => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    });
  });
  if (onProgress) onProgress({ bytes: stat.size, total: stat.size });
  return { sha1: hash.digest('hex'), bytes: stat.size };
}

function validateExtracted(dir) {
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw httpError('内容包缺少 manifest.json', 'XIYUE_BAD_PACK');
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    throw httpError('内容包清单损坏', 'XIYUE_BAD_PACK');
  }
  if (!manifest || manifest.pack !== 'xiyuedian') throw httpError('不是曦月殿内容包', 'XIYUE_BAD_PACK');
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  if (!files.length) throw httpError('内容包清单为空', 'XIYUE_BAD_PACK');
  let total = 0;
  const missing = [];
  for (const f of files) {
    const rel = String(f.path || '').replace(/\\/g, '/');
    const full = safeJoin(dir, rel);
    let st;
    try {
      st = fs.statSync(full);
    } catch {
      missing.push(rel);
      continue;
    }
    if (!st.isFile() || (Number(f.bytes) > 0 && st.size !== Number(f.bytes))) {
      missing.push(rel);
    }
    total += st.size;
  }
  if (missing.length) {
    throw httpError(`内容包文件不完整（缺失或大小不符 ${missing.length} 个：${missing.slice(0, 3).join('、')}）`, 'XIYUE_BAD_PACK');
  }
  for (const req of ['data/game.json', 'assets/audio_meta.json']) {
    if (!fs.existsSync(path.join(dir, req))) throw httpError(`内容包缺少 ${req}`, 'XIYUE_BAD_PACK');
  }
  return { manifest, totalBytes: total, fileCount: files.length };
}

class XiyueService {
  constructor({ dataDir, projectRoot = '', exeDir = '', downloadsDir = '', getSettings = () => ({}), openDir = null }) {
    this.dataDir = dataDir;
    this.baseDir = path.join(dataDir, 'xiyuedian');
    this.packDir = path.join(this.baseDir, 'pack');
    this.markerPath = path.join(this.baseDir, 'installed.json');
    this.downloadDir = path.join(this.baseDir, 'download');
    this.downloadPath = path.join(this.downloadDir, PACK.fileName);
    this.importDir = path.join(this.baseDir, 'import');
    this.stagingRoot = path.join(this.baseDir, 'staging');
    this.projectRoot = projectRoot;
    this.exeDir = exeDir;
    this.downloadsDir = downloadsDir;
    this.getSettings = getSettings;
    this.openDir = openDir;
    this.onProgress = () => {};
    this.job = null;
  }

  packUrls() {
    const settings = this.getSettings() || {};
    const custom = normalizeHttpUrl(settings.xiyuedianUrl);
    const list = [];
    if (custom) list.push(custom);
    list.push(PRIMARY_PACK_URL);
    list.push(GITHUB_RELEASE_URL);
    for (const p of MIRROR_PREFIXES) list.push(p + GITHUB_RELEASE_URL);
    return [...new Set(list.filter(Boolean))];
  }

  localCandidates() {
    const dirs = [
      this.exeDir,
      this.importDir,
      this.downloadDir,
      this.downloadsDir,
      path.join(this.projectRoot, 'release'),
      path.join(this.projectRoot, 'xiyuedian', 'release'),
      path.join(this.projectRoot, 'moyun-launcher', 'release'),
    ].filter(Boolean);
    const out = [];
    for (const d of dirs) {
      const p = path.join(d, PACK.fileName);
      if (!out.includes(p) && fs.existsSync(p)) out.push(p);
    }
    return out;
  }

  readMarker() {
    try {
      const m = JSON.parse(fs.readFileSync(this.markerPath, 'utf8'));
      if (m && m.version === PACK.version && m.pack === 'xiyuedian') return m;
    } catch { /* ignore */ }
    return null;
  }

  isInstalledQuick() {
    const marker = this.readMarker();
    if (!marker) return null;
    if (!fs.existsSync(path.join(this.packDir, 'manifest.json')) || !fs.existsSync(path.join(this.packDir, 'data', 'game.json'))) return null;
    return marker;
  }

  inspectInstalled() {
    const marker = this.isInstalledQuick();
    if (!marker) return { installed: false, reason: '未安装' };
    try {
      const v = validateExtracted(this.packDir);
      return {
        installed: true,
        version: marker.version,
        installedAt: marker.installedAt || 0,
        fileCount: v.fileCount,
        totalBytes: v.totalBytes,
        packBytes: marker.packBytes || PACK.bytes,
        source: marker.source || '',
      };
    } catch (err) {
      return { installed: false, reason: err.message || '内容包校验失败' };
    }
  }

  async status() {
    const inst = this.inspectInstalled();
    let partialBytes = 0;
    try { partialBytes = (await fsp.stat(`${this.downloadPath}.part`)).size; } catch { partialBytes = 0; }
    let cachedBytes = 0;
    try { cachedBytes = (await fsp.stat(this.downloadPath)).size; } catch { cachedBytes = 0; }
    const locals = this.localCandidates();
    const localSizes = [];
    for (const p of locals) {
      try { localSizes.push({ path: p, bytes: (await fsp.stat(p)).size }); } catch { /* ignore */ }
    }
    const settings = this.getSettings() || {};
    return {
      ...inst,
      pack: { version: PACK.version, fileName: PACK.fileName, bytes: PACK.bytes, fileCount: PACK.fileCount, minBytes: PACK.minBytes },
      baseUrl: inst.installed ? 'xiyue://pack/' : '',
      downloadDir: this.downloadDir,
      packDir: this.packDir,
      partialBytes,
      cachedBytes,
      localCandidates: localSizes,
      urls: this.packUrls(),
      customUrl: normalizeHttpUrl(settings.xiyuedianUrl),
      defaultUrl: PRIMARY_PACK_URL,
      mirrorPrefixes: MIRROR_PREFIXES,
      busy: Boolean(this.job),
      jobId: this.job ? this.job.jobId : null,
      platform: process.platform,
    };
  }

  emit(payload) {
    try { this.onProgress({ ...payload, at: Date.now() }); } catch { /* ignore */ }
  }

  cancel(jobId) {
    if (!this.job) return { cancelled: false };
    if (jobId && this.job.jobId !== jobId) return { cancelled: false };
    this.job.cancelled = true;
    try { this.job.controller.abort(); } catch { /* ignore */ }
    if (this.job.child) {
      try { this.job.child.kill('SIGTERM'); } catch { /* ignore */ }
    }
    return { cancelled: true, jobId: this.job.jobId };
  }

  async _extract(zipPath, destDir, job) {
    await ensureDir(destDir);
    const platform = process.platform;
    let cmd;
    let args;
    if (platform === 'win32') {
      // Windows 10+ 自带 bsdtar，可直接解压 zip
      cmd = 'tar';
      args = ['-xf', zipPath, '-C', destDir];
    } else {
      cmd = 'unzip';
      args = ['-o', zipPath, '-d', destDir];
    }
    await new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        return reject(err);
      }
      job.child = child;
      let output = '';
      let lines = 0;
      const onData = (buf) => {
        const text = buf.toString('utf8');
        output = (output + text).slice(-4000);
        const matches = text.match(/inflating:|extracting:|x /g);
        if (matches) {
          lines += matches.length;
          const ratio = Math.min(1, lines / Math.max(1, PACK.fileCount)) * 0.65;
          this.emit({
            jobId: job.jobId,
            phase: 'extract',
            percent: 82 + ratio * 14,
            message: `正在解压内容包…（${Math.min(PACK.fileCount, lines)} / ${PACK.fileCount}）`,
          });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.on('error', (err) => {
        if (err && err.code === 'ENOENT' && platform !== 'win32') {
          const fb = spawn('tar', ['-xf', zipPath, '-C', destDir], { stdio: ['ignore', 'pipe', 'pipe'] });
          job.child = fb;
          fb.on('error', reject);
          fb.on('close', (code) => (code === 0 ? resolve() : reject(httpError(`解压失败，且系统缺少 unzip/tar 工具：${output.slice(-200)}`, 'XIYUE_EXTRACT'))));
          return;
        }
        reject(err);
      });
      child.on('close', (code) => {
        if (job.cancelled) return reject(httpError('已取消', 'XIYUE_CANCELLED'));
        if (code === 0) return resolve();
        reject(httpError(`解压失败（退出码 ${code}）：${output.slice(-300)}`, 'XIYUE_EXTRACT'));
      });
    });
  }

  async install({ jobId: presetJobId, zipPath: explicitZip, url: overrideUrl, sourceLabel } = {}) {
    if (this.job) throw httpError('曦月殿正在安装中，请稍候', 'XIYUE_BUSY');
    const jobId = presetJobId || `xy-${Date.now().toString(36)}`;
    const controller = new AbortController();
    const job = { jobId, controller, cancelled: false, child: null };
    this.job = job;
    const signal = controller.signal;
    const startedAt = Date.now();
    let lastBytes = 0;
    let lastTs = startedAt;
    let speed = 0;

    const emitDownload = (p) => {
      const now = Date.now();
      const bytes = Number(p.bytes) || 0;
      const total = Number(p.total) || PACK.bytes;
      if (now - lastTs >= 300) {
        const inst = Math.max(0.2, (now - lastTs) / 1000);
        const cur = Math.max(0, (bytes - lastBytes) / inst);
        speed = speed ? speed * 0.65 + cur * 0.35 : cur;
        lastBytes = bytes;
        lastTs = now;
      }
      const pct = total > 0 ? Math.min(80, 2 + (bytes / total) * 78) : 8;
      this.emit({
        jobId,
        phase: 'download',
        percent: pct,
        bytes,
        total,
        speed,
        message: `正在下载曦月殿内容包  ${(bytes / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB${speed ? ` · ${(speed / 1048576).toFixed(2)} MB/s` : ''}`,
      });
    };

    try {
      const settings = this.getSettings() || {};
      await ensureDir(this.baseDir);
      let zipFile = '';
      let source = sourceLabel || '';
      let needVerify = false;

      if (explicitZip) {
        zipFile = explicitZip;
        source = source || '本地导入';
        needVerify = true;
        if (!fs.existsSync(zipFile)) throw httpError('找不到选择的离线内容包文件', 'XIYUE_NO_FILE');
      } else {
        const local = this.localCandidates()[0];
        if (local) {
          zipFile = local;
          source = 'local:' + local;
          needVerify = true;
          this.emit({ jobId, phase: 'verify', percent: 2, message: '检测到本地离线内容包，正在校验完整性…' });
        }
      }

      if (needVerify) {
        const stat = await fsp.stat(zipFile);
        if (PACK.bytes && stat.size !== PACK.bytes) {
          throw httpError(`离线内容包大小不符（${stat.size} 字节，应为 ${PACK.bytes} 字节），请确认使用的是曦月殿 1.0.0 内容包`, 'XIYUE_BAD_SIZE');
        }
        let lastPct = -1;
        const res = await sha1Streaming(zipFile, {
          signal,
          onProgress: (p) => {
            const pct = 2 + (p.bytes / Math.max(1, p.total)) * 10;
            if (pct - lastPct >= 1.5) {
              lastPct = pct;
              this.emit({ jobId, phase: 'verify', percent: pct, bytes: p.bytes, total: p.total, message: `正在校验内容包  ${(p.bytes / 1048576).toFixed(1)} MB` });
            }
          },
        });
        if (PACK.sha1 && res.sha1 !== PACK.sha1) {
          throw httpError('内容包 SHA-1 校验失败，文件可能下载不完整或已损坏', 'XIYUE_BAD_SHA1');
        }
        if (PACK.bytes && res.bytes !== PACK.bytes) {
          throw httpError('内容包大小不符', 'XIYUE_BAD_SIZE');
        }
      } else {
        const urls = [];
        const push = (raw) => {
          const u = normalizeHttpUrl(raw);
          if (u && !urls.includes(u)) urls.push(u);
        };
        push(overrideUrl);
        for (const u of this.packUrls()) push(u);
        await ensureDir(this.downloadDir);
        // 已完整下载并校验过的缓存包
        let cacheOk = false;
        try {
          const st = await fsp.stat(this.downloadPath);
          if (!PACK.bytes || st.size === PACK.bytes) {
            const v = await sha1Streaming(this.downloadPath, { signal });
            if (!PACK.sha1 || v.sha1 === PACK.sha1) cacheOk = true;
            else await fsp.rm(this.downloadPath, { force: true }).catch(() => {});
          }
        } catch { /* no cache */ }
        if (cacheOk) {
          zipFile = this.downloadPath;
          source = 'cache';
          this.emit({ jobId, phase: 'verify', percent: 12, message: '已找到已下载的内容包，校验通过，准备解压…' });
        } else {
          this.emit({ jobId, phase: 'download', percent: 2, message: '正在连接最快的可用下载源…', bytes: 0, total: PACK.bytes });
          const threads = Math.max(4, Math.min(8, Number(settings.downloadThreads) || 4));
          await downloadFile(urls[0], this.downloadPath, {
            urls,
            size: PACK.bytes || undefined,
            sha1: PACK.sha1 || undefined,
            segments: threads,
            timeout: 45000,
            retries: 3,
            signal,
            skipIfExists: false,
            onProgress: emitDownload,
          });
          zipFile = this.downloadPath;
          source = urls[0];
          if (PACK.bytes) {
            const st = await fsp.stat(zipFile);
            if (st.size !== PACK.bytes) throw httpError(`下载完成但大小不符（${st.size}/${PACK.bytes}）`, 'XIYUE_BAD_SIZE');
          }
        }
      }

      if (signal.aborted) throw httpError('已取消', 'XIYUE_CANCELLED');
      this.emit({ jobId, phase: 'verify', percent: 80, message: '内容包校验通过，准备解压…' });

      // 解压到临时目录 → 校验文件清单与大小 → 原子替换
      const staging = path.join(this.stagingRoot, jobId);
      await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
      await this._extract(zipFile, staging, job);
      if (signal.aborted) throw httpError('已取消', 'XIYUE_CANCELLED');
      this.emit({ jobId, phase: 'validate', percent: 97, message: '正在核对内容包文件…' });
      const validated = validateExtracted(staging);
      if (validated.totalBytes < PACK.minBytes) {
        throw httpError(`内容包有效内容不足 1GB（${(validated.totalBytes / 1048576).toFixed(1)} MB）`, 'XIYUE_TOO_SMALL');
      }
      await fsp.rm(this.packDir, { recursive: true, force: true }).catch(() => {});
      await fsp.rename(staging, this.packDir);
      await fsp.rm(this.stagingRoot, { recursive: true, force: true }).catch(() => {});
      const marker = {
        pack: 'xiyuedian',
        version: PACK.version,
        installedAt: Date.now(),
        source,
        packBytes: PACK.bytes,
        fileCount: validated.fileCount,
        totalBytes: validated.totalBytes,
        sha1: PACK.sha1,
      };
      await fsp.writeFile(this.markerPath, JSON.stringify(marker, null, 2));
      this.emit({ jobId, phase: 'done', percent: 100, message: '曦月殿已就绪', source });
      await sleep(30);
      return await this.status();
    } catch (err) {
      const cancelled = job.cancelled || (signal && signal.aborted) || err.code === 'XIYUE_CANCELLED';
      const payload = {
        jobId,
        phase: cancelled ? 'cancelled' : 'error',
        percent: 0,
        message: cancelled ? '已取消安装' : (err.message || '安装失败'),
        code: err.code || null,
      };
      this.emit(payload);
      if (cancelled) {
        const e = httpError('已取消安装', 'XIYUE_CANCELLED');
        throw e;
      }
      throw err;
    } finally {
      if (this.job && this.job.jobId === jobId) this.job = null;
    }
  }

  async verify() {
    const marker = this.isInstalledQuick();
    if (!marker) return { installed: false, ok: false, reason: '未安装' };
    try {
      const v = validateExtracted(this.packDir);
      return { installed: true, ok: true, fileCount: v.fileCount, totalBytes: v.totalBytes, version: marker.version, installedAt: marker.installedAt };
    } catch (err) {
      return { installed: false, ok: false, reason: err.message };
    }
  }

  async remove({ keepCache = true } = {}) {
    if (this.job) throw httpError('正在安装中，无法卸载', 'XIYUE_BUSY');
    await fsp.rm(this.packDir, { recursive: true, force: true }).catch(() => {});
    await fsp.rm(this.markerPath, { force: true }).catch(() => {});
    await fsp.rm(this.stagingRoot, { recursive: true, force: true }).catch(() => {});
    return await this.status();
  }

  async clearCache() {
    if (this.job) throw httpError('正在安装中，无法清理缓存', 'XIYUE_BUSY');
    await fsp.rm(this.downloadPath, { force: true }).catch(() => {});
    await fsp.rm(`${this.downloadPath}.part`, { force: true }).catch(() => {});
    return await this.status();
  }

  importIntoDir() {
    return this.importDir;
  }

  /**
   * 处理 xiyue://pack/<path> 请求：支持 HEAD / GET / Range，供图片、音频与视频流式加载。
   */
  async respondProtocol(request) {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'pack') return new Response('Not Found', { status: 404 });
      const marker = this.isInstalledQuick();
      if (!marker) return new Response('曦月殿尚未安装', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      let rel = decodeURIComponent(url.pathname || '/');
      rel = rel.replace(/^\/+/, '');
      if (!rel) rel = 'manifest.json';
      let full;
      try {
        full = safeJoin(this.packDir, rel);
      } catch {
        return new Response('Bad Path', { status: 400 });
      }
      let st;
      try {
        st = await fsp.stat(full);
        if (!st.isFile()) throw new Error('not file');
      } catch {
        return new Response('Not Found', { status: 404 });
      }
      const headers = {
        'Content-Type': mimeOf(full),
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache',
      };
      const size = st.size;
      const range = request.headers.get('range') || request.headers.get('Range');
      const method = (request.method || 'GET').toUpperCase();
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (!m) return new Response('Range Not Satisfiable', { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
        let start;
        let end;
        if (m[1] === '' && m[2] !== '') {
          const tail = Number(m[2]);
          start = Math.max(0, size - tail);
          end = size - 1;
        } else {
          start = Number(m[1]);
          end = m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]));
        }
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
          return new Response('Range Not Satisfiable', { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
        }
        const len = end - start + 1;
        const resHeaders = { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(len) };
        if (method === 'HEAD') return new Response(null, { status: 206, headers: resHeaders });
        const nodeStream = fs.createReadStream(full, { start, end });
        return new Response(Readable.toWeb(nodeStream), { status: 206, headers: resHeaders });
      }
      const resHeaders = { ...headers, 'Content-Length': String(size) };
      if (method === 'HEAD') return new Response(null, { status: 200, headers: resHeaders });
      return new Response(Readable.toWeb(fs.createReadStream(full)), { status: 200, headers: resHeaders });
    } catch (err) {
      return new Response(`Error: ${err.message}`, { status: 500 });
    }
  }
}

module.exports = {
  XiyueService,
  PACK,
  PRIMARY_PACK_URL,
  GITHUB_RELEASE_URL,
  MIRROR_PREFIXES,
  normalizeHttpUrl,
  validateExtracted,
  sha1Streaming,
};