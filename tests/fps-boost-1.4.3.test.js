'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { buildLaunchPlan } = require('../src/main/core/version');

function makeGame(dir) {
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
  fs.writeFileSync(path.join(gameDir, 'assets', 'indexes', 'legacy.json'), JSON.stringify({ objects: {} }));
  return { gameDir };
}

function planWith(settings) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-fps-'));
  try {
    const { gameDir } = makeGame(dir);
    return buildLaunchPlan({
      gameDir, versionId: '1.0.0', account: { name: 'T', uuid: '0', type: 'offline' },
      settings: { memory: 512, ...settings }, env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' }, platform: 'linux',
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('帧率优化调度：默认注入低延迟 G1 参数', () => {
  const plan = planWith({});
  assert.ok(plan.jvmArgs.includes('-XX:+UseG1GC'));
  assert.ok(plan.jvmArgs.includes('-XX:MaxGCPauseMillis=120'));
  assert.ok(plan.jvmArgs.includes('-XX:G1NewSizePercent=30'));
  assert.ok(plan.jvmArgs.includes('-XX:+UseStringDeduplication'));
});

test('帧率优化调度：可在设置中关闭', () => {
  const plan = planWith({ fpsBoost: false });
  assert.ok(!plan.jvmArgs.includes('-XX:+UseG1GC'));
  assert.ok(!plan.jvmArgs.includes('-XX:MaxGCPauseMillis=120'));
});

test('帧率优化调度：尊重用户显式选择的其它 GC 且不重复同名参数', () => {
  const plan = planWith({ jvmArgs: '-XX:+UseParallelGC -XX:MaxGCPauseMillis=50' });
  assert.ok(!plan.jvmArgs.includes('-XX:+UseG1GC'), '用户指定 ParallelGC 时不应强行追加 G1');
  assert.equal(plan.jvmArgs.filter((a) => a.startsWith('-XX:MaxGCPauseMillis')).length, 1, '同名参数不应重复注入');
});