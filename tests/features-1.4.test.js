'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const updater = require('../src/main/core/updater');
const { Store } = require('../src/main/core/store');
const versionCore = require('../src/main/core/version');
const { findBinary, parsePortFile, TerracottaService, TERRACOTTA_VERSION } = require('../src/main/core/terracotta');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('1.4.0 默认设置：自动热更新默认开启、版本隔离默认关闭、更新地址留空即走 GitHub 默认清单', () => {
  const dir = tmpDir('yunzhao-store-');
  try {
    const store = new Store(dir);
    const s = store.get();
    assert.equal(s.updateUrl, '');
    assert.equal(s.autoUpdate, true);
    assert.equal(s.versionIsolation, false);
    assert.equal(updater.DEFAULT_UPDATE_URL, 'https://gh-proxy.org/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json');
    assert.equal(updater.DEFAULT_UPDATE_CANDIDATES.length, 3);
    const saved = store.update({ versionIsolation: true, autoUpdate: false });
    assert.equal(saved.versionIsolation, true);
    assert.equal(saved.autoUpdate, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('版本隔离（HMCL 式）：运行目录切到 versions/<id>，内容与配置独立而 libraries/assets 仍共享；迁移合并不覆盖', () => {
  const dir = tmpDir('yunzhao-iso-');
  try {
    const gameDir = path.join(dir, '.minecraft');
    fs.mkdirSync(path.join(gameDir, 'versions', '1.20.1'), { recursive: true });
    fs.mkdirSync(path.join(gameDir, 'libraries', 'a'), { recursive: true });
    fs.mkdirSync(path.join(gameDir, 'assets', 'indexes'), { recursive: true });
    fs.mkdirSync(path.join(gameDir, 'saves', '旧世界', 'region'), { recursive: true });
    fs.mkdirSync(path.join(gameDir, 'mods'), { recursive: true });
    fs.writeFileSync(path.join(gameDir, 'saves', '旧世界', 'level.dat'), 'root-level');
    fs.writeFileSync(path.join(gameDir, 'mods', 'a.jar'), 'mod-a');
    fs.writeFileSync(path.join(gameDir, 'options.txt'), 'lang:zh_cn\n');
    fs.writeFileSync(path.join(gameDir, 'versions', '1.20.1', '1.20.1.json'), JSON.stringify({
      id: '1.20.1', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [],
      arguments: { game: ['--gameDir', '${game_directory}'], jvm: [] },
    }));

    assert.equal(versionCore.resolveRunDir({ gameDir, versionId: '1.20.1', isolation: false }), path.resolve(gameDir));
    const iso = versionCore.resolveRunDir({ gameDir, versionId: '1.20.1', isolation: true });
    assert.equal(iso, path.join(path.resolve(gameDir), 'versions', '1.20.1'));

    // 启动计划：--gameDir 指向隔离目录，libraries/assets 解析仍基于共享根目录
    const basePlan = {
      gameDir,
      versionId: '1.20.1',
      account: { name: '墨客', uuid: '00000000-0000-3000-8000-000000000001', accessToken: '0' },
      settings: { memory: 2048 },
      env: { javaPath: process.execPath },
      platform: 'linux',
    };
    const sharedPlan = versionCore.buildLaunchPlan(basePlan);
    assert.equal(sharedPlan.gameArgs[sharedPlan.gameArgs.indexOf('--gameDir') + 1], path.resolve(gameDir));
    assert.equal(sharedPlan.isolated, false);
    const isolatedPlan = versionCore.buildLaunchPlan({ ...basePlan, runGameDir: iso });
    assert.equal(isolatedPlan.gameArgs[isolatedPlan.gameArgs.indexOf('--gameDir') + 1], iso);
    assert.equal(isolatedPlan.runGameDir, iso);
    assert.equal(isolatedPlan.isolated, true);
    assert.equal(isolatedPlan.gameDir, path.resolve(gameDir));
    assert.equal(isolatedPlan.assetsRoot, path.join(path.resolve(gameDir), 'assets'));

    // 迁移：把共享目录已有内容复制到版本隔离目录
    const first = versionCore.migrateContentToIsolation(gameDir, '1.20.1');
    assert.ok(first.copied.includes('saves'));
    assert.ok(first.copied.includes('mods'));
    assert.ok(first.copied.includes('options.txt'));
    assert.equal(fs.readFileSync(path.join(iso, 'saves', '旧世界', 'level.dat'), 'utf8'), 'root-level');
    assert.equal(fs.readFileSync(path.join(iso, 'mods', 'a.jar'), 'utf8'), 'mod-a');
    assert.equal(fs.readFileSync(path.join(iso, 'options.txt'), 'utf8').includes('zh_cn'), true);
    // 隔离目录里已存在的同名文件在重复迁移时不被覆盖
    fs.writeFileSync(path.join(iso, 'mods', 'a.jar'), 'mod-in-iso');
    fs.writeFileSync(path.join(gameDir, 'mods', 'a.jar'), 'root-changed');
    fs.writeFileSync(path.join(gameDir, 'mods', 'b.jar'), 'mod-b');
    const second = versionCore.migrateContentToIsolation(gameDir, '1.20.1');
    assert.equal(fs.readFileSync(path.join(iso, 'mods', 'a.jar'), 'utf8'), 'mod-in-iso');
    assert.equal(fs.readFileSync(path.join(iso, 'mods', 'b.jar'), 'utf8'), 'mod-b');
    assert.ok(second.copied.includes(path.join('mods', 'b.jar')));
    // libraries / assets 不会被复制进隔离目录
    assert.equal(fs.existsSync(path.join(iso, 'libraries')), false);
    assert.equal(fs.existsSync(path.join(iso, 'assets')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('陶瓦联机：定位内置官方组件并校验版本与端口文件', () => {
  const b = findBinary({ platform: 'linux', arch: 'x64', rootDir: ROOT });
  assert.equal(b.available, true);
  assert.equal(b.version, TERRACOTTA_VERSION);
  assert.equal(b.version, '0.4.2');
  assert.ok(fs.existsSync(b.path));
  const win = findBinary({ platform: 'win32', arch: 'x64', rootDir: ROOT });
  assert.equal(win.available, true);
  assert.ok(fs.existsSync(path.join(path.dirname(win.path), 'VCRUNTIME140.DLL')));
  const none = findBinary({ platform: 'plan9', arch: 'mips', rootDir: ROOT });
  assert.equal(none.available, false);

  const dir = tmpDir('yunzhao-port-');
  try {
    const pf = path.join(dir, 'p.json');
    fs.writeFileSync(pf, '{"port":64931}');
    assert.equal(parsePortFile(pf), 64931);
    fs.writeFileSync(pf, '{"port":0}');
    assert.equal(parsePortFile(pf), 0);
    fs.writeFileSync(pf, 'not json');
    assert.equal(parsePortFile(pf), 0);
    assert.equal(parsePortFile(path.join(dir, 'missing.json')), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('陶瓦联机：真实官方二进制启动 / 待机 / 创建房间扫描 / 重置 / 无效房间码 / 停止', async () => {
  const dataDir = tmpDir('yunzhao-terra-');
  const svc = new TerracottaService({ dataDir, rootDir: ROOT });
  try {
    const info = svc.info();
    if (!info.available) return; // 非内置平台跳过真实进程验证
    assert.match(info.projectUrl, /github\.com\/burningtnt\/Terracotta/);
    assert.match(info.attribution, /AGPL-3\.0/);
    await svc.start();
    const idle = await svc.getState();
    assert.equal(idle.state, 'waiting');
    assert.equal(idle.engineRunning, true);

    const scanning = await svc.createRoom({ player: '墨客' });
    assert.equal(scanning.state, 'host-scanning');

    const reset = await svc.reset();
    assert.equal(reset.state, 'waiting');

    await assert.rejects(() => svc.joinRoom({ room: '', player: '客' }), (err) => err.code === 'INVALID_ROOM');
    await assert.rejects(() => svc.joinRoom({ room: 'not-a-valid-room', player: '客' }), (err) => err.code === 'INVALID_ROOM');

    const logs = await svc.logsText();
    assert.equal(typeof logs, 'string');
    const stopped = await svc.stop();
    assert.equal(stopped.stopped, true);
    const after = await svc.getState();
    assert.equal(after.state, 'waiting');
    assert.equal(after.engineRunning, false);
  } finally {
    await svc.stop().catch(() => {});
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('版本隔离启动：launchGame 使用 versions/<id> 作为 cwd 与 --gameDir，并在隔离目录写入中文语言', async () => {
  const { launchGame } = require('../src/main/core/launcher');
  const dir = tmpDir('yunzhao-iso-launch-');
  try {
    const gameDir = path.join(dir, 'game');
    const dataDir = path.join(dir, 'data');
    const vdir = path.join(gameDir, 'versions', '1.0.0');
    fs.mkdirSync(vdir, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(vdir, '1.0.0.json'), JSON.stringify({
      id: '1.0.0', type: 'release', mainClass: 'demo.Main', javaVersion: { majorVersion: 8 }, libraries: [],
      arguments: { game: ['--gameDir', '${game_directory}', '--username', '${auth_player_name}'], jvm: [] },
    }));
    fs.writeFileSync(path.join(vdir, '1.0.0.jar'), '');
    fs.mkdirSync(path.join(gameDir, 'assets', 'indexes'), { recursive: true });
    fs.writeFileSync(path.join(gameDir, 'assets', 'indexes', 'legacy.json'), '{}');
    const outFile = path.join(dir, 'out.txt');
    const javaPath = path.join(dir, 'java');
    fs.writeFileSync(javaPath, `#!/bin/sh
if [ "$1" = "-version" ]; then
  echo 'openjdk version "17.0.9" 2023-10-17' >&2
  exit 0
fi
{ echo "CWD=$PWD"; printf 'ARG=%s\\n' "$@"; } > "${outFile}"
exit 0
`);
    fs.chmodSync(javaPath, 0o755);
    const launched = await launchGame({
      gameDir,
      versionId: '1.0.0',
      account: { name: '墨客', uuid: '00000000-0000-3000-8000-000000000001', accessToken: '0', type: 'offline' },
      settings: { memory: 1024, javaPath, versionIsolation: true, gameLanguage: 'zh_cn' },
      dataDir,
      allowJavaDownload: false,
      autoRepair: false,
      env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' },
      platform: 'linux',
    });
    const exit = await launched.done;
    assert.equal(exit.code, 0, exit.error || 'fake game should exit 0');
    const out = fs.readFileSync(outFile, 'utf8');
    assert.ok(out.includes(`CWD=${vdir}`), out);
    assert.ok(out.includes(`ARG=--gameDir\nARG=${vdir}`), out);
    assert.match(fs.readFileSync(path.join(vdir, 'options.txt'), 'utf8'), /(^|\n)lang:zh_cn(\n|$)/);
    assert.equal(fs.existsSync(path.join(gameDir, 'options.txt')), false);
    assert.equal(launched.plan.runGameDir, vdir);
    assert.equal(launched.plan.isolated, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
