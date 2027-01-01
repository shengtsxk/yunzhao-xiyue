'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { Readable } = require('stream');
const { pipeline, finished } = require('stream/promises');
const { once } = require('events');
const { spawn } = require('child_process');

const USER_AGENT = 'YunzhaoLauncher/1.4.5 (Minecraft Java Launcher)';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

async function sha1File(file, algorithm = 'sha1') {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function fetchJson(url, { retries = 3, timeout = 20000, headers = {}, urlCandidates } = {}) {
  const raw = Array.isArray(urlCandidates) && urlCandidates.length ? urlCandidates : [url];
  const candidates = [...new Set(raw.filter(Boolean))];
  if (!candidates.length) candidates.push(url);
  const totalAttempts = candidates.length === 1
    ? Math.max(1, retries + 1)
    : Math.max(candidates.length, Math.min(6, candidates.length * 2));
  let lastError;
  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    const target = candidates[attempt % candidates.length];
    try {
      const res = await fetch(target, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(timeout),
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} (${target})`);
      return await res.json();
    } catch (err) {
      lastError = err;
      if (attempt < totalAttempts - 1) await sleep(300 * (attempt + 1));
    }
  }
  throw lastError;
}

async function fetchText(url, { retries = 3, timeout = 20000, headers = {}, urlCandidates } = {}) {
  const raw = Array.isArray(urlCandidates) && urlCandidates.length ? urlCandidates : [url];
  const candidates = [...new Set(raw.filter(Boolean))];
  if (!candidates.length) candidates.push(url);
  const totalAttempts = candidates.length === 1
    ? Math.max(1, retries + 1)
    : Math.max(candidates.length, Math.min(6, candidates.length * 2));
  let lastError;
  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    const target = candidates[attempt % candidates.length];
    try {
      const res = await fetch(target, {
        headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...headers },
        signal: AbortSignal.timeout(timeout),
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} (${target})`);
      const text = await res.text();
      if (!text || !text.trim()) throw new Error(`空响应 (${target})`);
      return text;
    } catch (err) {
      lastError = err;
      if (attempt < totalAttempts - 1) await sleep(300 * (attempt + 1));
    }
  }
  throw lastError;
}

async function hashFileInto(file, hash) {
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', resolve);
  });
}

const SEGMENT_THRESHOLD = 2 * 1024 * 1024; // 2 MB 以上启用单文件分段并行
const DEFAULT_SEGMENTS = 4;
const MAX_SEGMENTS = 8;

function normalizeSegments(value, fallback = DEFAULT_SEGMENTS) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(MAX_SEGMENTS, n));
}

/**
 * 停滞看门狗：连接/响应头阶段与数据阶段分别计时，每收到一块数据就重置，
 * 避免大文件正常下载时被固定总超时误杀（旧版 60s 总超时会中断大文件）。
 */
function makeStallGuard(parentSignal, idleMs) {
  const ctrl = new AbortController();
  let timedOut = false;
  let timer = null;
  const onAbort = () => ctrl.abort(new Error('已取消'));
  if (parentSignal) {
    if (parentSignal.aborted) ctrl.abort(new Error('已取消'));
    else parentSignal.addEventListener('abort', onAbort, { once: true });
  }
  const arm = (ms = idleMs) => {
    clearTimeout(timer);
    if (ctrl.signal.aborted) return;
    timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort(new Error('网络停滞超时'));
    }, Math.max(1000, Number(ms) || 15000));
  };
  arm(idleMs);
  return {
    signal: ctrl.signal,
    arm,
    clear() {
      clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', onAbort);
    },
    get timedOut() { return timedOut; },
  };
}

function isCancelled(signal, err) {
  return (signal && signal.aborted) || /已取消|AbortError/i.test(String(err && (err.message || err.name) || ''));
}

function parseContentRange(value) {
  const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(String(value || '').trim());
  if (!m) return null;
  return { start: Number(m[1]), end: Number(m[2]), total: m[3] === '*' ? 0 : Number(m[3]) };
}

function cleanupSegmentFiles(part) {
  try {
    for (const name of fs.readdirSync(path.dirname(part))) {
      if (name.startsWith(`${path.basename(part)}.seg`)) {
        fs.rmSync(path.join(path.dirname(part), name), { force: true });
      }
    }
  } catch { /* ignore */ }
}

/**
 * 单文件分段并行下载（Range）。
 * 返回 null 表示服务器不支持 Range 或无法确定大小，由调用方回退单流下载。
 * 每段独立 .part.segN 文件，可断点续传；全部完成后按顺序拼接并整体校验 SHA1。
 */
async function trySegmentedDownload(candidates, dest, part, opts = {}) {
  const { sha1, size, segments = DEFAULT_SEGMENTS, retries = 3, timeout = 60000, signal, onProgress, headers = {} } = opts;
  const count = normalizeSegments(segments);
  if (count <= 1) return null;
  if (signal && signal.aborted) throw new Error('已取消');
  await ensureDir(path.dirname(dest));

  const probeHeaders = { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'identity', ...headers, Range: 'bytes=0-0' };
  let total = Number(size) || 0;
  let rangeOk = false;
  let lastErr = null;
  for (const target of candidates.slice(0, Math.max(2, candidates.length))) {
    if (signal && signal.aborted) throw new Error('已取消');
    const guard = makeStallGuard(signal, 15000);
    try {
      const res = await fetch(target, { headers: probeHeaders, signal: guard.signal, redirect: 'follow' });
      guard.arm(15000);
      if (res.status === 206) {
        const cr = parseContentRange(res.headers.get('content-range'));
        try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
        if (!cr || cr.start !== 0) throw new Error('服务端 Range 响应异常');
        const remote = cr.total || total;
        if (!remote) throw new Error('无法确定远端文件大小');
        if (size && remote !== size) throw new Error(`远端文件大小不符（${remote}/${size}）`);
        total = remote;
        rangeOk = true;
        guard.clear();
        break;
      }
      if (res.status === 200) {
        const len = Number(res.headers.get('content-length')) || 0;
        try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
        guard.clear();
        // 不支持 Range：放弃分段，交给单流下载
        return null;
      }
      try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
      throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      guard.clear();
      if (signal && signal.aborted) throw new Error('已取消');
      if (/Range 响应异常|大小不符|无法确定/.test(err.message || '')) { lastErr = err; continue; }
      lastErr = err;
    }
  }
  if (!rangeOk || !total) {
    if (lastErr && /大小不符/.test(lastErr.message || '')) throw lastErr;
    return null;
  }
  if (total < SEGMENT_THRESHOLD) return null;

  const segCount = Math.min(count, Math.max(1, Math.ceil(total / (512 * 1024))));
  if (segCount <= 1) return null;
  const chunkSize = Math.ceil(total / segCount);
  const segFiles = [];
  const processed = new Array(segCount).fill(0);
  const internal = new AbortController();
  const combined = signal ? AbortSignal.any([signal, internal.signal]) : internal.signal;
  let anyResumed = false;
  let unsupported = false;
  let cancelled = false;
  let fatal = null;
  let lastEmit = 0;
  let liveBytes = 0;

  for (let i = 0; i < segCount; i += 1) {
    const start = i * chunkSize;
    const end = Math.min(total - 1, start + chunkSize - 1);
    const segPath = `${part}.seg${i}`;
    segFiles.push({ path: segPath, start, end, len: end - start + 1 });
    try {
      const st = await fsp.stat(segPath);
      if (st.size > 0 && st.size <= segFiles[i].len) {
        processed[i] = st.size;
        if (st.size === segFiles[i].len) anyResumed = true;
      } else if (st.size > segFiles[i].len) {
        await fsp.rm(segPath, { force: true });
      }
    } catch { /* 新段 */ }
    liveBytes += processed[i];
  }

  const emit = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 120) return;
    lastEmit = now;
    const done = processed.reduce((a, b) => a + b, 0);
    if (onProgress) onProgress({ bytes: Math.min(total, done), total });
  };
  emit(true);

  const maxAttempts = Math.max(2, retries + 2);
  async function runSegment(i) {
    const seg = segFiles[i];
    let attempts = 0;
    let segErr = null;
    while (attempts < maxAttempts) {
      if (combined.aborted) {
        if (signal && signal.aborted) cancelled = true;
        return;
      }
      attempts += 1;
      let existing = 0;
      try { existing = (await fsp.stat(seg.path)).size; } catch { existing = 0; }
      if (existing > seg.len) { await fsp.rm(seg.path, { force: true }); existing = 0; }
      processed[i] = existing;
      if (existing === seg.len) { liveBytes += 0; emit(true); return; }
      anyResumed = anyResumed || existing > 0;
      const target = candidates[(attempts + i) % candidates.length];
      const guard = makeStallGuard(combined, timeout);
      let out = null;
      try {
        const reqHeaders = {
          'User-Agent': USER_AGENT,
          'Accept-Encoding': 'identity',
          ...headers,
          Range: `bytes=${seg.start + existing}-${seg.end}`,
        };
        const res = await fetch(target, { headers: reqHeaders, signal: guard.signal, redirect: 'follow' });
        guard.arm(timeout);
        if (res.status === 200) {
          try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
          unsupported = true;
          internal.abort();
          guard.clear();
          return;
        }
        if (res.status !== 206 || !res.body) {
          try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
          throw new Error(`HTTP ${res.status}`);
        }
        const cr = parseContentRange(res.headers.get('content-range'));
        if (!cr || cr.start !== seg.start + existing || (cr.total && cr.total !== total)) {
          try { await res.body.cancel(); } catch { /* ignore */ }
          throw new Error('分段响应范围异常');
        }
        const expected = seg.end - cr.start + 1;
        out = fs.createWriteStream(seg.path, { flags: existing > 0 ? 'a' : 'w' });
        out.on('error', () => {});
        const reader = res.body.getReader();
        let got = existing;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || !value.length) continue;
          if (got + value.length > seg.end + 1 - seg.start) throw new Error('分段数据超出预期大小');
          if (!out.write(Buffer.from(value))) await once(out, 'drain');
          got += value.length;
          processed[i] = got;
          guard.arm(timeout);
          emit();
        }
        await new Promise((resolve, reject) => {
          out.end(() => resolve());
          out.once('error', reject);
        });
        guard.clear();
        if (got - existing !== expected) throw new Error(`分段不完整（${got - existing}/${expected}）`);
        processed[i] = got;
        emit(true);
        return;
      } catch (err) {
        guard.clear();
        if (out) { try { out.destroy(); } catch { /* ignore */ } }
        if (unsupported) return;
        if (signal && signal.aborted) { cancelled = true; return; }
        if (combined.aborted && !internal.signal.aborted) { cancelled = true; return; }
        segErr = err;
        if (attempts < maxAttempts) await sleep(Math.min(2500, 350 * attempts) + Math.floor(Math.random() * 200));
      }
    }
    throw segErr || new Error('分段下载失败');
  }

  const results = await Promise.allSettled(segFiles.map((_, i) => runSegment(i)));
  const rejected = results.find((r) => r.status === 'rejected');
  if (cancelled || (signal && signal.aborted)) {
    throw new Error('已取消');
  }
  if (unsupported) {
    cleanupSegmentFiles(part);
    return null;
  }
  if (rejected) {
    // 网络重试耗尽：清理分段文件并回退单流（单流会尽力从头/续传）
    cleanupSegmentFiles(part);
    return null;
  }
  // 所有分段就绪：顺序拼接成 .part，同时计算 SHA1
  const hash = crypto.createHash('sha1');
  const out = fs.createWriteStream(part, { flags: 'w' });
  out.on('error', () => {});
  try {
    for (const seg of segFiles) {
      for await (const chunk of fs.createReadStream(seg.path)) {
        hash.update(chunk);
        if (!out.write(chunk)) await once(out, 'drain');
      }
    }
    await new Promise((resolve, reject) => { out.end(() => resolve()); out.once('error', reject); });
  } catch (err) {
    try { out.destroy(); } catch { /* ignore */ }
    await fsp.rm(part, { force: true }).catch(() => {});
    throw err;
  }
  const st = await fsp.stat(part);
  if (st.size !== total) {
    await fsp.rm(part, { force: true }).catch(() => {});
    cleanupSegmentFiles(part);
    throw new Error(`文件大小不符（${st.size}/${total}）`);
  }
  if (sha1) {
    const actual = hash.digest('hex');
    if (actual !== sha1) {
      await fsp.rm(part, { force: true }).catch(() => {});
      cleanupSegmentFiles(part);
      throw new Error(`SHA1 校验失败: ${path.basename(dest)}`);
    }
  }
  await fsp.rename(part, dest);
  cleanupSegmentFiles(part);
  if (onProgress) onProgress({ bytes: total, total });
  return { skipped: false, bytes: total, resumed: anyResumed, segmented: true };
}

/**
 * 下载单个文件：
 *  - urls：候选 URL 列表（镜像 → 官方回退），失败自动切换，分段下载时每段自动轮换镜像
 *  - 大文件（≥2MB）自动分段并行（默认 4 连接，可用 segments 调整），服务器不支持 Range 自动回退单流
 *  - 支持 .part 断点续传（单流与分段均可续传）
 *  - 超时采用“停滞看门狗”而非固定总时长，活跃的大文件不会被误杀
 *  - sha1 / size 校验通过后才原子改名为目标文件
 */
async function downloadFile(url, dest, opts = {}) {
  const {
    sha1,
    size,
    retries = 3,
    timeout = 60000,
    signal,
    onProgress,
    headers = {},
    skipIfExists = true,
    urls,
    segments = DEFAULT_SEGMENTS,
  } = opts;

  if (skipIfExists && (await exists(dest))) {
    if (!sha1) {
      if (size) {
        const st = await fsp.stat(dest);
        if (st.size === size) {
          if (onProgress) onProgress({ bytes: st.size, total: size });
          return { skipped: true, bytes: st.size };
        }
      } else {
        return { skipped: true };
      }
    } else {
      const actual = await sha1File(dest);
      if (actual === sha1) {
        if (onProgress) onProgress({ bytes: size || 0, total: size || 0 });
        return { skipped: true, bytes: size || 0 };
      }
    }
  }

  const rawCandidates = Array.isArray(urls) && urls.length ? urls : [url];
  const candidates = [...new Set(rawCandidates.filter(Boolean))];
  if (!candidates.length) candidates.push(url);
  const totalAttempts = candidates.length === 1
    ? Math.max(1, retries + 1)
    : Math.max(candidates.length, Math.min(8, candidates.length * 3));

  await ensureDir(path.dirname(dest));
  const part = `${dest}.part`;
  let lastError;

  // 优先尝试分段并行（仅大文件且服务器支持 Range）
  const wantSegments = normalizeSegments(segments);
  if (wantSegments > 1 && (!size || Number(size) >= SEGMENT_THRESHOLD)) {
    try {
      const segRes = await trySegmentedDownload(candidates, dest, part, {
        sha1, size, segments: wantSegments, retries, timeout, signal, onProgress, headers,
      });
      if (segRes) return segRes;
    } catch (err) {
      if (isCancelled(signal, err) || /SHA1 校验失败/.test(err.message || '')) throw err;
      lastError = err;
    }
  }

  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    const target = candidates[attempt % candidates.length];
    let guard = null;
    try {
      if (signal && signal.aborted) throw new Error('已取消');

      let existing = 0;
      try { existing = (await fsp.stat(part)).size; } catch { existing = 0; }
      if (size && existing > size) {
        await fsp.rm(part, { force: true });
        existing = 0;
      }
      if (size && existing === size) {
        if (!sha1) {
          await fsp.rename(part, dest);
          if (onProgress) onProgress({ bytes: size, total: size });
          return { skipped: false, bytes: size, resumed: true };
        }
        const whole = await sha1File(part);
        if (whole === sha1) {
          await fsp.rename(part, dest);
          if (onProgress) onProgress({ bytes: size, total: size });
          return { skipped: false, bytes: size, resumed: true };
        }
        await fsp.rm(part, { force: true });
        existing = 0;
      }

      const reqHeaders = { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'identity', ...headers };
      if (existing > 0) reqHeaders.Range = `bytes=${existing}-`;
      guard = makeStallGuard(signal, Math.min(timeout, 30000));
      const res = await fetch(target, { headers: reqHeaders, signal: guard.signal, redirect: 'follow' });
      guard.arm(timeout);

      let append = false;
      let offset = 0;
      let declaredTotal = size || 0;

      if (res.status === 206) {
        const cr = parseContentRange(res.headers.get('content-range'));
        if (!cr || cr.start !== existing) {
          try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
          if (existing > 0) await fsp.rm(part, { force: true });
          throw new Error('断点续传响应异常，将重新下载');
        }
        append = existing > 0;
        offset = existing;
        if (cr.total) declaredTotal = cr.total;
        if (size && declaredTotal && declaredTotal !== size) {
          try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
          await fsp.rm(part, { force: true });
          throw new Error(`远端文件大小不符（${declaredTotal}/${size}）`);
        }
      } else if (res.status === 200) {
        append = false;
        offset = 0;
        if (existing > 0) await fsp.rm(part, { force: true });
        const len = Number(res.headers.get('content-length'));
        if (len) declaredTotal = len;
        else declaredTotal = size || 0;
      } else if (res.status === 416 && existing > 0) {
        try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
        await fsp.rm(part, { force: true });
        throw new Error('HTTP 416，重新下载');
      } else if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }

      const hash = crypto.createHash('sha1');
      let bytes = offset;
      if (append) await hashFileInto(part, hash);
      const total = declaredTotal || (Number(res.headers.get('content-length')) + offset) || 0;
      const nodeStream = Readable.fromWeb(res.body);
      nodeStream.on('data', (chunk) => {
        bytes += chunk.length;
        hash.update(chunk);
        guard.arm(timeout);
        if (onProgress) onProgress({ bytes, total: total || bytes });
      });
      await pipeline(nodeStream, fs.createWriteStream(part, { flags: append ? 'a' : 'w' }));

      if (signal && signal.aborted) throw new Error('已取消');
      if (size && bytes !== size) {
        await fsp.rm(part, { force: true }).catch(() => {});
        throw new Error(`文件大小不符（${bytes}/${size}）`);
      }
      if (sha1) {
        const actual = hash.digest('hex');
        if (actual !== sha1) {
          await fsp.rm(part, { force: true }).catch(() => {});
          throw new Error(`SHA1 校验失败: ${path.basename(dest)}`);
        }
      }
      guard.clear();
      await fsp.rename(part, dest);
      return { skipped: false, bytes, resumed: offset > 0 };
    } catch (err) {
      if (guard) guard.clear();
      if (guard && guard.timedOut) err = new Error('网络停滞超时，将自动重试');
      lastError = err;
      if (signal && signal.aborted) throw new Error('已取消');
      if (attempt < totalAttempts - 1) await sleep(300 * (attempt + 1) + Math.floor(Math.random() * 250));
    }
  }
  throw lastError;
}

/**
 * Download many small/medium files with bounded concurrency.
 * item: { url, dest, sha1?, size?, label?, verify?: boolean, fatal?: boolean }
 */
async function downloadMany(items, opts = {}) {
  const { concurrency = 16, onProgress, signal, onItem, urlResolver, segments } = opts;
  const totalBytes = items.reduce((sum, it) => sum + (Number(it.size) || 0), 0);
  let doneBytes = 0;
  let doneFiles = 0;
  let failed = [];
  let next = 0;
  const inFlight = new Map(); // dest -> bytes

  const emit = () => {
    if (onProgress) {
      const live = [...inFlight.values()].reduce((a, b) => a + b, 0);
      onProgress({ doneFiles, totalFiles: items.length, bytes: doneBytes + live, totalBytes });
    }
  };

  // If files already exist, count them immediately so progress starts sensibly.
  async function probeExisting(it) {
    if (!(await exists(it.dest))) return false;
    if (it.verify && it.sha1) {
      try {
        if ((await sha1File(it.dest)) !== it.sha1) return false;
      } catch {
        return false;
      }
    } else if (it.size) {
      try {
        if ((await fsp.stat(it.dest)).size !== it.size) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  async function worker() {
    while (true) {
      if (signal && signal.aborted) throw new Error('已取消');
      const index = next;
      next += 1;
      if (index >= items.length) return;
      const it = items[index];
      try {
        const already = await probeExisting(it);
        if (already) {
          doneFiles += 1;
          doneBytes += Number(it.size) || 0;
          if (onItem) onItem(it, { skipped: true });
          emit();
          continue;
        }
        const resolvedUrls = typeof urlResolver === 'function' ? urlResolver(it) : it.urls;
        await downloadFile(it.url, it.dest, {
          sha1: it.verify ? it.sha1 : undefined,
          size: it.size,
          urls: resolvedUrls,
          signal,
          skipIfExists: false,
          timeout: 60000,
          segments,
          onProgress: ({ bytes }) => {
            inFlight.set(it.dest, bytes);
            emit();
          },
        });
        inFlight.delete(it.dest);
        doneFiles += 1;
        doneBytes += Number(it.size) || 0;
        if (onItem) onItem(it, { skipped: false });
        emit();
      } catch (err) {
        inFlight.delete(it.dest);
        failed.push({ item: it, error: err });
        if (it.fatal !== false) {
          // Keep going for other files so transient failures don't waste work;
          // caller decides from the failed list.
        }
        emit();
      }
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, items.length || 1)) }, () => worker());
  await Promise.all(workers);
  if (failed.length) {
    const first = failed[0];
    const err = new Error(`有 ${failed.length} 个文件下载失败：${first.item.label || first.item.url}（${first.error.message}）`);
    err.failures = failed;
    throw err;
  }
  return { files: items.length, bytes: doneBytes || totalBytes };
}

// ---------------------------------------------------------------------------
// Minimal ZIP reader (stored + deflate, no ZIP64)
// ---------------------------------------------------------------------------

function readZipEntries(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minPos; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('无效的 ZIP 文件');
  let total = buf.readUInt16LE(eocd + 10);
  let cdOffset = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdOffset === 0xffffffff) {
    // ZIP64 locator sits directly before EOCD
    const loc = eocd - 20;
    if (loc >= 0 && buf.readUInt32LE(loc) === 0x07064b50) {
      const z64 = Number(buf.readBigUInt64LE(loc + 8));
      if (z64 >= 0 && z64 + 56 <= buf.length && buf.readUInt32LE(z64) === 0x06064b50) {
        total = Number(buf.readBigUInt64LE(z64 + 32));
        cdOffset = Number(buf.readBigUInt64LE(z64 + 48));
      }
    }
  }
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < total; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP 中央目录损坏');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    let compSize = buf.readUInt32LE(p + 20);
    let uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const externalAttrs = buf.readUInt32LE(p + 38);
    let localOffset = buf.readUInt32LE(p + 42);
    const nameBuf = buf.subarray(p + 46, p + 46 + nameLen);
    const name = nameBuf.toString(flags & 0x800 ? 'utf8' : 'utf8');
    // parse ZIP64 extra when needed
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
      let ep = p + 46 + nameLen;
      const epEnd = ep + extraLen;
      while (ep + 4 <= epEnd) {
        const id = buf.readUInt16LE(ep);
        const len = buf.readUInt16LE(ep + 2);
        if (id === 0x0001) {
          let q = ep + 4;
          if (uncompSize === 0xffffffff) { uncompSize = Number(buf.readBigUInt64LE(q)); q += 8; }
          if (compSize === 0xffffffff) { compSize = Number(buf.readBigUInt64LE(q)); q += 8; }
          if (localOffset === 0xffffffff) { localOffset = Number(buf.readBigUInt64LE(q)); q += 8; }
        }
        ep += 4 + len;
      }
    }
    entries.push({
      name,
      method,
      crc,
      compSize,
      uncompSize,
      localOffset,
      mode: (externalAttrs >>> 16) & 0o177777,
      isDirectory: name.endsWith('/'),
      isSymlink: ((externalAttrs >>> 16) & 0o170000) === 0o120000,
      flags,
    });
    p += 46 + nameLen + extraLen + commentLen;
  }

  for (const entry of entries) {
    entry.read = () => {
      const lp = entry.localOffset;
      if (lp + 30 > buf.length || buf.readUInt32LE(lp) !== 0x04034b50) throw new Error(`ZIP 文件头损坏: ${entry.name}`);
      const nameLen = buf.readUInt16LE(lp + 26);
      const extraLen = buf.readUInt16LE(lp + 28);
      const dataStart = lp + 30 + nameLen + extraLen;
      const raw = buf.subarray(dataStart, dataStart + entry.compSize);
      if (entry.method === 0) return Buffer.from(raw);
      if (entry.method === 8) return zlib.inflateRawSync(raw);
      throw new Error(`不支持的 ZIP 压缩方式 ${entry.method}: ${entry.name}`);
    };
  }
  return entries;
}

function safeJoin(baseDir, relative) {
  const normalized = path.normalize(relative.replace(/\\/g, '/')).replace(/^([/\\])+/, '');
  const target = path.resolve(baseDir, normalized);
  const base = path.resolve(baseDir);
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error(`非法的压缩包路径: ${relative}`);
  }
  return target;
}

async function extractZipEntries(entries, destDir, { filter } = {}) {
  const base = path.resolve(destDir);
  await ensureDir(base);
  let count = 0;
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    if (filter && !filter(entry)) continue;
    const target = safeJoin(base, entry.name);
    if (entry.isSymlink) continue; // never materialize untrusted symlinks
    await ensureDir(path.dirname(target));
    const data = entry.read();
    await fsp.writeFile(target, data);
    if (process.platform !== 'win32' && entry.mode) {
      const perm = entry.mode & 0o777;
      if (perm) await fsp.chmod(target, perm).catch(() => {});
    }
    count += 1;
  }
  return count;
}

async function extractZip(zipPath, destDir, opts = {}) {
  const buf = await fsp.readFile(zipPath);
  return extractZipEntries(readZipEntries(buf), destDir, opts);
}

function readZipText(zipPath, targetName, maxBytes = 256 * 1024) {
  try {
    const buf = fs.readFileSync(zipPath);
    const entries = readZipEntries(buf);
    const e = entries.find((x) => x.name === targetName);
    if (!e || e.uncompSize > maxBytes) return null;
    return e.read().toString('utf8');
  } catch {
    return null;
  }
}

async function extractArchive(archive, destDir) {
  await ensureDir(destDir);
  if (/\.zip$/i.test(archive)) return extractZip(archive, destDir);
  if (/\.(tar\.gz|tgz)$/i.test(archive)) {
    await new Promise((resolve, reject) => {
      const child = spawn('tar', ['-xzf', archive, '-C', destDir], { stdio: ['ignore', 'pipe', 'pipe'] });
      let err = '';
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`解压失败 (tar ${code}): ${err.slice(0, 300)}`))));
    });
    return destDir;
  }
  throw new Error(`不支持的压缩格式: ${path.basename(archive)}`);
}

function formatBytes(n) {
  const num = Number(n) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 ** 2) return `${(num / 1024).toFixed(num < 10240 ? 1 : 0)} KB`;
  if (num < 1024 ** 3) return `${(num / 1024 ** 2).toFixed(num < 10485760 ? 1 : 0)} MB`;
  return `${(num / 1024 ** 3).toFixed(2)} GB`;
}

function randomId(len = 8) {
  return crypto.randomBytes(len).toString('hex').slice(0, len);
}

module.exports = {
  USER_AGENT,
  sleep,
  ensureDir,
  exists,
  sha1File,
  fetchJson,
  fetchText,
  downloadFile,
  downloadMany,
  normalizeSegments,
  SEGMENT_THRESHOLD,
  readZipEntries,
  extractZipEntries,
  extractZip,
  extractArchive,
  readZipText,
  formatBytes,
  randomId,
  safeJoin,
};