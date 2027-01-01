'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { XiyueService, PACK, PRIMARY_PACK_URL, GITHUB_RELEASE_URL, MIRROR_PREFIXES } = require('../src/main/core/xiyuedian');

test('曦月殿下载源：国内 CDN 主源优先，GitHub Release 与镜像依次回退', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiyue-dl-'));
  try {
    const svc = new XiyueService({ dataDir: dir, getSettings: () => ({}) });
    const urls = svc.packUrls();
    assert.equal(PRIMARY_PACK_URL, 'https://aka.doubaocdn.com/s/w5mMhNd6HL');
    assert.equal(urls[0], PRIMARY_PACK_URL);
    assert.equal(urls[1], GITHUB_RELEASE_URL);
    assert.equal(urls[2], MIRROR_PREFIXES[0] + GITHUB_RELEASE_URL);
    assert.ok(urls.length >= 2 + MIRROR_PREFIXES.length);
    // 用户自定义地址优先于内置源
    const custom = new XiyueService({ dataDir: dir, getSettings: () => ({ xiyuedianUrl: 'https://example.com/pack.zip' }) });
    assert.equal(custom.packUrls()[0], 'https://example.com/pack.zip');
    assert.equal(custom.packUrls()[1], PRIMARY_PACK_URL);
    // 常量与内容包登记一致
    assert.equal(PACK.fileName, 'xiyuedian-pack-1.0.0.zip');
    assert.equal(PACK.bytes, 1755998154);
    assert.equal(PACK.fileCount, 123);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
