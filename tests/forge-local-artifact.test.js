'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { buildLaunchPlan, assertPlanReady } = require('../src/main/core/version');

function makeGame(dir) {
  const gameDir = path.join(dir, 'game');
  const baseDir = path.join(gameDir, 'versions', '1.0.0');
  const modDir = path.join(gameDir, 'versions', '1.0.0-forge-68.0.2');
  fs.mkdirSync(baseDir, { recursive: true });
  fs.mkdirSync(modDir, { recursive: true });
  fs.mkdirSync(path.join(gameDir, 'assets', 'indexes'), { recursive: true });
  fs.mkdirSync(path.join(gameDir, 'assets', 'log_configs'), { recursive: true });
  fs.writeFileSync(path.join(baseDir, '1.0.0.json'), JSON.stringify({
    id: '1.0.0', type: 'release', mainClass: 'demo.Main', javaVersion: { majorVersion: 25 }, libraries: [],
    assetIndex: { id: 'legacy', url: 'https://example.invalid/legacy.json' }, assets: 'legacy',
    logging: { client: { file: { id: 'demo.xml' }, url: 'https://example.invalid/demo.xml' } },
    arguments: { game: ['--gameDir', '${game_directory}'], jvm: [] },
  }));
  fs.writeFileSync(path.join(baseDir, '1.0.0.jar'), '');
  fs.writeFileSync(path.join(gameDir, 'assets', 'indexes', 'legacy.json'), JSON.stringify({ objects: {} }));
  fs.writeFileSync(path.join(gameDir, 'assets', 'log_configs', 'demo.xml'), '<xml/>');
  // 模拟 Forge 26.x：安装器本地生成 client 补丁 jar，downloads.artifact.url 为空字符串
  fs.writeFileSync(path.join(modDir, '1.0.0-forge-68.0.2.json'), JSON.stringify({
    id: '1.0.0-forge-68.0.2', inheritsFrom: '1.0.0', mainClass: 'net.minecraftforge.bootstrap.ForgeBootstrap',
    libraries: [
      { name: 'net.minecraftforge:forge:1.0.0-68.0.2:client', downloads: { artifact: {
        path: 'net/minecraftforge/forge/1.0.0-68.0.2/forge-1.0.0-68.0.2-client.jar', url: '', sha1: 'x', size: 1,
      } } },
    ],
    arguments: { jvm: [], game: [] },
  }));
  const clientJar = path.join(gameDir, 'libraries', 'net', 'minecraftforge', 'forge', '1.0.0-68.0.2', 'forge-1.0.0-68.0.2-client.jar');
  fs.mkdirSync(path.dirname(clientJar), { recursive: true });
  fs.writeFileSync(clientJar, 'patched');
  return { gameDir, clientJar };
}

function planFor(gameDir) {
  return buildLaunchPlan({
    gameDir, versionId: '1.0.0-forge-68.0.2', account: { name: 'T', uuid: '0', type: 'offline' },
    settings: { memory: 512 }, env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' }, platform: 'linux',
  });
}

test('Forge 本地补丁产物（url 为空的 client jar）必须进入 classpath', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-forge-local-'));
  try {
    const { gameDir, clientJar } = makeGame(dir);
    const plan = planFor(gameDir);
    assert.ok(plan.classpath.includes(clientJar), 'forge client jar 应出现在 classpath');
    assert.equal(plan.missing.length, 0, '本地补丁文件存在时不应报告缺失');
    assert.equal(plan.mainClass, 'net.minecraftforge.bootstrap.ForgeBootstrap');
    assert.doesNotThrow(() => assertPlanReady(plan));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Forge 本地补丁产物缺失时给出“重新安装 Forge”的明确错误', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-forge-local-'));
  try {
    const { gameDir, clientJar } = makeGame(dir);
    fs.unlinkSync(clientJar);
    const plan = planFor(gameDir);
    assert.equal(plan.missing.length, 1);
    assert.equal(plan.missing[0].local, true);
    assert.throws(() => assertPlanReady(plan), /重新安装 Forge/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});