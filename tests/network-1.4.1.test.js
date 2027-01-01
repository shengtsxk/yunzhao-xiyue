'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const { downloadFile, downloadMany, normalizeSegments } = require('../src/main/core/util');
const updater = require('../src/main/core/updater');
const { Store, sanitizePatch } = require('../src/main/core/store');

function sha1(buf) { return crypto.createHash('sha1').update(buf).digest('hex'); }

function rangeServer(getPayload, opts = {}) {
  const requests = [];
  let inflight = 0;
  let maxInflight = 0;
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, range: req.headers.range || null });
    inflight += 1;
    maxInflight = Math.max(maxInflight, inflight);
    res.on('close', () => { inflight -= 1; });
    if (opts.ignoreRange) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(getPayload().length) });
      setTimeout(() => res.end(getPayload()), 10);
      return;
    }
    const payload = getPayload();
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    if (!m) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
      res.end(payload);
      return;
    }
    const start = Number(m[1]);
    const end = Math.min(payload.length - 1, Number(m[2]));
    const slice = payload.subarray(start, end + 1);
    res.writeHead(206, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(slice.length),
      'Content-Range': `bytes ${start}-${end}/${payload.length}`,
    });
    setTimeout(() => res.end(slice), opts.delayMs || 5);
  });
  return { server, requests, get maxInflight() { return maxInflight; } };
}

test('分段并行下载：3MB 文件拆成 4 段并发 Range 请求，拼接并 SHA1 校验通过', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yunzhao-seg-'));
  const payload = crypto.randomBytes(3 * 1024 * 1024 + 12345);
  const digest = sha1(payload);
  const srv = rangeServer(() => payload, { delayMs: 15 });
  await new Promise((r) => srv.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  try {
    const dest = path.join(dir, 'big.jar');
    const progress = [];
    const res = await downloadFile(`${base}/big.jar`, dest, {
      sha1: digest, size: payload.length, segments: 4, retries: 2,
      onProgress: (p) => progress.push({ ...p }),
    });
    assert.equal(res.segmented, true);
    assert.equal(res.bytes, payload.length);
    assert.deepEqual(await fsp.readFile(dest), payload);
    const ranged = srv.requests.filter((r) => r.range && !r.range.startsWith('bytes=0-0'));
    assert.equal(ranged.length, 4);
    assert.ok(ranged.some((r) => /^bytes=0-\d+$/.test(r.range)));
    assert.ok(srv.maxInflight >= 2, `应并发请求，实际最大并发 ${srv.maxInflight}`);
    assert.ok(progress.length >= 2 && progress.some((p) => p.bytes === payload.length));
    assert.equal(fs.existsSync(`${dest}.part`), false);
    assert.equal(fs.readdirSync(dir).filter((n) => n.includes('.seg')).length, 0);
  } finally {
    srv.server.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('分段续传：已有部分分段文件时从断点继续，且自动清理临时文件', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yunzhao-segresume-'));
  const payload = crypto.randomBytes(2 * 1024 * 1024 + 777);
  const digest = sha1(payload);
  const srv = rangeServer(() => payload, { delayMs: 5 });
  await new Promise((r) => srv.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  try {
    const dest = path.join(dir, 'resume.jar');
    const segCount = 4;
    const chunk = Math.ceil(payload.length / segCount);
    const pre = 20000;
    await fsp.writeFile(`${dest}.part.seg1`, payload.subarray(chunk, chunk + pre));
    const res = await downloadFile(`${base}/resume.jar`, dest, {
      sha1: digest, size: payload.length, segments: segCount, retries: 1,
    });
    assert.equal(res.segmented, true);
    assert.equal(res.resumed, true);
    assert.deepEqual(await fsp.readFile(dest), payload);
    const seg1Req = srv.requests.find((r) => {
      const m = /^bytes=(\d+)-(\d+)$/.exec(r.range || '');
      return m && Number(m[1]) === chunk + pre;
    });
    assert.ok(seg1Req, '第二段应从断点之后发起 Range 请求');
    assert.equal(fs.existsSync(`${dest}.part.seg1`), false);
  } finally {
    srv.server.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('服务器不支持 Range 时自动回退单流下载，文件仍完整', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yunzhao-norange-'));
  const payload = crypto.randomBytes(2 * 1024 * 1024 + 111);
  const digest = sha1(payload);
  const srv = rangeServer(() => payload, { ignoreRange: true });
  await new Promise((r) => srv.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  try {
    const dest = path.join(dir, 'fallback.jar');
    const res = await downloadFile(`${base}/fallback.jar`, dest, {
      sha1: digest, size: payload.length, segments: 4, retries: 1,
    });
    assert.ok(!res.segmented);
    assert.equal(res.bytes, payload.length);
    assert.deepEqual(await fsp.readFile(dest), payload);
  } finally {
    srv.server.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('downloadMany 透传 segments 并对大文件启用分段', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yunzhao-many-'));
  const payload = crypto.randomBytes(2 * 1024 * 1024 + 333);
  const srv = rangeServer(() => payload);
  await new Promise((r) => srv.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  try {
    const dest = path.join(dir, 'many.bin');
    await downloadMany([{ url: `${base}/many.bin`, dest, sha1: sha1(payload), size: payload.length, verify: true, label: 'big' }], {
      concurrency: 8, segments: 4,
    });
    assert.deepEqual(await fsp.readFile(dest), payload);
    const ranged = srv.requests.filter((r) => r.range && !r.range.startsWith('bytes=0-0'));
    assert.equal(ranged.length, 4);
  } finally {
    srv.server.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('设置：downloadThreads 默认 4，保存时限制在 1–8', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yunzhao-threads-'));
  try {
    const store = new Store(dir);
    assert.equal(store.get().downloadThreads, 4);
    assert.equal(store.update({ downloadThreads: 8 }).downloadThreads, 8);
    assert.equal(store.update({ downloadThreads: 99 }).downloadThreads, 8);
    assert.equal(store.update({ downloadThreads: 0 }).downloadThreads, 1);
    assert.equal(sanitizePatch({ downloadThreads: 6 }, { downloadThreads: 4 }).downloadThreads, 6);
    assert.equal(normalizeSegments(99), 8);
    assert.equal(normalizeSegments(1), 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('热更新：默认走 gh-proxy 镜像并带 raw / ghproxy.net 备用', () => {
  assert.match(updater.DEFAULT_UPDATE_URL, /^https:\/\/gh-proxy\.org\/https:\/\/raw\.githubusercontent\.com\/shengtsxk\/yunzhao-xiyue\/main\/launcher\/hotfix\/latest\.json$/);
  assert.deepEqual(updater.DEFAULT_UPDATE_CANDIDATES, [
    updater.DEFAULT_UPDATE_URL,
    'https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json',
    'https://ghproxy.net/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json',
  ]);
  assert.deepEqual(updater.buildMirrorCandidates('https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/yunzhao-hotfix-1.4.1.zip'), [
    'https://gh-proxy.org/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/yunzhao-hotfix-1.4.1.zip',
    'https://ghproxy.net/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/yunzhao-hotfix-1.4.1.zip',
    'https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/yunzhao-hotfix-1.4.1.zip',
  ]);
});
