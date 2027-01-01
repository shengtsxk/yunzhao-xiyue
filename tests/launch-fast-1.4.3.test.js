'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { buildLaunchPlan } = require('../src/main/core/version');
const { launchGame, prepareNatives } = require('../src/main/core/launcher');

function makeGame(dir, { withAsset = true } = {}) {
  const gameDir = path.join(dir, 'game');
  const vdir = path.join(gameDir, 'versions', '1.0.0');
  fs.mkdirSync(vdir, { recursive: true });
  fs.mkdirSync(path.join(gameDir, 'assets', 'indexes'), { recursive: true });
  fs.writeFileSync(path.join(vdir, '1.0.0.json'), JSON.stringify({
    id: '1.0.0', type: 'release', mainClass: 'demo.Main', javaVersion: { majorVersion: 17 }, libraries: [],
    assetIndex: { id: 'legacy', url: 'https://example.invalid/legacy.json' }, assets: 'legacy',
    arguments: { game: ['--gameDir', '${game_directory}'], jvm: [] },
  }));
  fs.writeFileSync(path.join(vdir, '1.0.0.jar'), '');
  const hash = 'ab' + '0'.repeat(38);
  fs.writeFileSync(path.join(gameDir, 'assets', 'indexes', 'legacy.json'), JSON.stringify({
    objects: { 'minecraft/lang/zh_cn.json': { hash, size: 1 } },
  }));
  const objDir = path.join(gameDir, 'assets', 'objects', 'ab');
  fs.mkdirSync(objDir, { recursive: true });
  if (withAsset) fs.writeFileSync(path.join(objDir, hash), 'x');
  return { gameDir, vdir, hash, objDir };
}

test('启动加速：原生库解压缓存命中后不再清空目录重解压', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-native-cache-'));
  try {
    const { gameDir, vdir } = makeGame(dir);
    const plan = buildLaunchPlan({
      gameDir, versionId: '1.0.0', account: { name: 'T', uuid: '0', type: 'offline' },
      settings: { memory: 512 }, env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' }, platform: 'linux',
    });
    await prepareNatives(plan);
    const marker = path.join(vdir, 'natives', '.moyun-natives.json');
    assert.ok(fs.existsSync(marker));
    const sentinel = path.join(plan.nativesDir, 'keep.txt');
    fs.writeFileSync(sentinel, 'cached');
    await prepareNatives(plan);
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'cached', '第二次应命中缓存，不清空目录');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('启动加速：资源完整性校验命中缓存，资源被删后能自动重新发现', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-asset-cache-'));
  try {
    const { gameDir, hash, objDir } = makeGame(dir);
    const dataDir = path.join(dir, 'data');
    const opts = {
      gameDir, versionId: '1.0.0', account: { name: 'T', uuid: '0', type: 'offline' },
      settings: { memory: 512 }, dataDir, env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' }, platform: 'linux',
    };
    const first = buildLaunchPlan(opts);
    assert.equal(first.missing.length, 0);
    const cacheFile = path.join(dataDir, 'cache', 'launch-assets.json');
    assert.ok(fs.existsSync(cacheFile), '首次校验后应写入缓存');
    const second = buildLaunchPlan(opts);
    assert.equal(second.missing.length, 0);
    // 删除一个资源对象（其 hash 前缀目录 mtime 会变化），必须重新全量校验并报告缺失
    const obj = path.join(objDir, hash);
    fs.unlinkSync(obj);
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(objDir, t, t);
    const third = buildLaunchPlan(opts);
    assert.equal(third.missing.filter((m) => m.type === 'asset').length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('启动加速：文件齐全时不调用镜像探测/下载，且游戏日志正常跟随', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-lazy-router-'));
  try {
    const { gameDir } = makeGame(dir);
    const dataDir = path.join(dir, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const javaPath = path.join(dir, 'java');
    fs.writeFileSync(javaPath, `#!/bin/sh
if [ "$1" = "-version" ]; then echo 'openjdk version "17.0.9" 2023-10-17' >&2; exit 0; fi
echo "LazyRouterGameStdout"
echo "LazyRouterGameStderr" >&2
exit 0
`);
    fs.chmodSync(javaPath, 0o755);
    let routerRequested = 0;
    const logs = [];
    const launched = await launchGame({
      gameDir, versionId: '1.0.0', account: { name: 'T', uuid: '0', type: 'offline' },
      settings: { memory: 512, javaPath }, dataDir, allowJavaDownload: false, autoRepair: true,
      getRouter: async () => { routerRequested += 1; return null; },
      env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' }, platform: 'linux',
      onLog: (l) => logs.push(l.line),
    });
    const exit = await launched.done;
    assert.equal(exit.code, 0, exit.error || 'fake game should exit 0');
    assert.equal(routerRequested, 0, '文件齐全时不应探测镜像');
    assert.ok(logs.some((l) => l.includes('LazyRouterGameStdout')), 'stdout 应被日志跟随读取');
    assert.ok(logs.some((l) => l.includes('LazyRouterGameStderr')), 'stderr 应被日志跟随读取');
    assert.ok(fs.existsSync(launched.logFile));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
