'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const { evalRules, parseMavenName, getDefaultEnv } = require('../src/main/core/rules');
const { offlineUuid, makeOfflineAccount } = require('../src/main/core/auth');
const {
  resolveVersion,
  buildLaunchPlan,
  collectLibraries,
  installVersion,
  listInstalledVersions,
  splitCommandLine,
  fetchFabricLoaderVersions,
} = require('../src/main/core/version');
const { launchGame, prepareNatives } = require('../src/main/core/launcher');
const { ensureJava, parseJavaVersion, pickJava } = require('../src/main/core/java');
const { Store, sanitizePatch } = require('../src/main/core/store');
const content = require('../src/main/core/content');
const { readZipEntries, extractZip, downloadFile } = require('../src/main/core/util');
const mirrors = require('../src/main/core/mirrors');
const { ensureGameLanguage, normalizeGameLanguage } = require('../src/main/core/version');

function sha1(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex');
}

function makeStoredZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(buf.length, 18);
    local.writeUInt32LE(buf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(buf.length, 20);
    central.writeUInt32LE(buf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, buf);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + buf.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

test('规则评估：系统 / 架构 / 特性 与默认拒绝', () => {
  const ctx = { osName: 'windows', osArch: 'x64', osVersion: '10.0', features: { has_custom_resolution: true } };
  assert.equal(evalRules([], ctx), true);
  assert.equal(evalRules([{ action: 'allow', os: { name: 'windows' } }], ctx), true);
  assert.equal(evalRules([{ action: 'allow', os: { name: 'osx' } }], ctx), false);
  assert.equal(evalRules([{ action: 'allow' }, { action: 'disallow', os: { name: 'windows' } }], ctx), false);
  assert.equal(evalRules([{ action: 'disallow', os: { name: 'windows' } }, { action: 'allow' }], ctx), true);
  assert.equal(evalRules([{ action: 'allow', os: { name: 'windows', arch: 'arm64' } }], ctx), false);
  assert.equal(evalRules([{ action: 'allow', features: { has_custom_resolution: true } }], ctx), true);
  assert.equal(evalRules([{ action: 'allow', features: { is_demo_user: true } }], ctx), false);
});

test('Maven 坐标解析', () => {
  assert.deepEqual(parseMavenName('org.lwjgl:lwjgl:3.4.3:natives-linux'), {
    group: 'org.lwjgl', artifact: 'lwjgl', version: '3.4.3', classifier: 'natives-linux', ext: 'jar',
    path: 'org/lwjgl/lwjgl/3.4.3/lwjgl-3.4.3-natives-linux.jar', file: 'lwjgl-3.4.3-natives-linux.jar',
  });
  assert.equal(parseMavenName('a.b:c:1.0@zip').path, 'a/b/c/1.0/c-1.0.zip');
});

test('离线账户 UUID 稳定且符合 v3 规范', () => {
  const a = offlineUuid('Notch');
  const b = offlineUuid('Notch');
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(a, offlineUuid('Herobrine'));
  assert.throws(() => makeOfflineAccount(''));
  assert.throws(() => makeOfflineAccount('x'.repeat(17)));
  assert.equal(makeOfflineAccount('墨客').name, '墨客');
});

test('ZIP 读取与解压过滤', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'moyun-zip-'));
  const zipPath = path.join(dir, 'a.zip');
  await fsp.writeFile(zipPath, makeStoredZip([
    { name: 'native.so', data: 'ELF' },
    { name: 'META-INF/MANIFEST.MF', data: 'Manifest-Version: 1.0' },
    { name: 'dir/nested.txt', data: 'hey' },
  ]));
  const entries = readZipEntries(await fsp.readFile(zipPath));
  assert.equal(entries.length, 3);
  assert.equal(entries[0].read().toString(), 'ELF');
  const out = path.join(dir, 'out');
  const n = await extractZip(zipPath, out, { filter: (e) => !e.name.startsWith('META-INF/') });
  assert.equal(n, 2);
  assert.equal(await fsp.readFile(path.join(out, 'native.so'), 'utf8'), 'ELF');
  assert.equal(fs.existsSync(path.join(out, 'META-INF')), false);
  const evilZip = path.join(dir, 'evil.zip');
  await fsp.writeFile(evilZip, makeStoredZip([{ name: '../../evil.txt', data: 'x' }]));
  await assert.rejects(() => extractZip(evilZip, out), /非法的压缩包路径/);
  assert.equal(fs.existsSync(path.join(dir, '..', 'evil.txt')), false);
  await fsp.rm(dir, { recursive: true, force: true });
});

test('命令行拆分', () => {
  assert.deepEqual(splitCommandLine('-Xmx4G -Dfoo="a b" --flag'), ['-Xmx4G', '-Dfoo=a b', '--flag']);
});

test('解析 Java 版本输出', () => {
  assert.equal(parseJavaVersion('openjdk version "25.0.5" 2026-10-20\nOpenJDK 64-Bit Server VM').major, 25);
  assert.equal(parseJavaVersion('java version "1.8.0_411"\nJava(TM) SE').major, 8);
  assert.equal(parseJavaVersion('openjdk version "21" 2023-09-19\nEclipse Adoptium').vendor, 'Eclipse Temurin');
  assert.equal(parseJavaVersion('openjdk version "21.0.2" 2024-01-16 LTS\nOpenJDK 64-Bit Server VM').arch, '64');
});

test('Java 选择：优先精确主版本', () => {
  const list = [
    { path: '/a/java', major: 21, source: 'auto' },
    { path: '/b/java', major: 17, source: 'auto' },
    { path: '/c/java', major: 25, source: 'bundled' },
  ];
  assert.equal(pickJava(list, 21).path, '/a/java');
  assert.equal(pickJava(list, 25).path, '/c/java');
  assert.equal(pickJava(list, 17).path, '/b/java');
  assert.equal(pickJava(list, 8).path, '/b/java');
  assert.equal(pickJava([{ path: '/b/java', major: 17, source: 'auto' }], 21), null);
});

test('设置存储：脱敏、账户管理与持久化', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'moyun-store-'));
  const store = new Store(dir, { platform: 'linux' });
  assert.ok(store.get().memory >= 1024);
  store.update({ memory: 999999, accounts: ['hack'], theme: 'night', width: -5 });
  assert.equal(store.get().memory, 65536);
  assert.equal(store.get().theme, 'night');
  assert.equal(store.get().width, 0);
  assert.ok(!store.get().accounts.includes('hack'));
  const acc = makeOfflineAccount('墨客');
  store.addAccount(acc);
  assert.equal(store.getActiveAccount().name, '墨客');
  const reloaded = new Store(dir, { platform: 'linux' });
  assert.equal(reloaded.getActiveAccount().id, acc.id);
  assert.equal(reloaded.get().theme, 'night');
  assert.equal(sanitizePatch({ minMemory: 4096 }, { ...store.get(), memory: 2048 }).minMemory, 2048);
  await fsp.rm(dir, { recursive: true, force: true });
});

test('模拟安装 → 继承合并 → 启动参数与真实进程拉起（全链路）', async (t) => {
  const baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'moyun-e2e-'));
  const gameDir = path.join(baseDir, 'game');
  const dataDir = path.join(baseDir, 'data');

  const clientBuf = Buffer.from('fake-client-jar');
  const alphaBuf = Buffer.from('fake-alpha-jar');
  const childLibBuf = Buffer.from('fake-child-jar');
  const nativeBuf = makeStoredZip([
    { name: 'libtest.so', data: 'native-binary' },
    { name: 'META-INF/MANIFEST.MF', data: 'Manifest-Version: 1.0' },
  ]);
  const logBuf = Buffer.from('<Configuration/>');
  const assetContent = Buffer.from('hello sound');
  const assetHash = sha1(assetContent);
  const indexBuf = Buffer.from(JSON.stringify({ objects: { 'minecraft/sounds/test.ogg': { hash: assetHash, size: assetContent.length } } }));
  const logFile = { id: 'client-test.xml', url: '', sha1: sha1(logBuf), size: logBuf.length };

  const server = http.createServer((req, res) => {
    const routes = {
      '/manifest.json': Buffer.from(JSON.stringify({ latest: { release: '1.0.0' }, versions: [{ id: '1.0.0', type: 'release', url: `http://127.0.0.1:${port}/1.0.0.json` }] })),
      '/1.0.0.json': Buffer.from(JSON.stringify(versionJson())),
      '/client.jar': clientBuf,
      '/alpha.jar': alphaBuf,
      '/child.jar': childLibBuf,
      '/native-linux.jar': nativeBuf,
      '/log.xml': logBuf,
      '/index.json': indexBuf,
      [`/objects/${assetHash.slice(0, 2)}/${assetHash}`]: assetContent,
    };
    const body = routes[req.url];
    if (!body) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Length': body.length });
    res.end(body);
  });
  let port;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  logFile.url = `${base}/log.xml`;

  function versionJson() {
    return {
      id: '1.0.0',
      type: 'release',
      mainClass: 'com.example.Main',
      javaVersion: { component: 'java-runtime-test', majorVersion: 21 },
      assets: 'test-assets',
      assetIndex: { id: 'test-assets', url: `${base}/index.json`, sha1: sha1(indexBuf), size: indexBuf.length },
      downloads: { client: { url: `${base}/client.jar`, sha1: sha1(clientBuf), size: clientBuf.length } },
      logging: { client: { file: logFile, argument: '-Dlog4j.configurationFile=${path}', type: 'log4j2-xml' } },
      libraries: [
        { name: 'org.example:alpha:1.0', downloads: { artifact: { path: 'org/example/alpha/1.0/alpha-1.0.jar', url: `${base}/alpha.jar`, sha1: sha1(alphaBuf), size: alphaBuf.length } } },
        { name: 'org.example:native:1.0:natives-linux', rules: [{ action: 'allow', os: { name: 'linux' } }], downloads: { artifact: { path: 'org/example/native/1.0/native-1.0-natives-linux.jar', url: `${base}/native-linux.jar`, sha1: sha1(nativeBuf), size: nativeBuf.length } } },
        { name: 'org.example:native:1.0:natives-windows', rules: [{ action: 'allow', os: { name: 'windows' } }], downloads: { artifact: { path: 'org/example/native/1.0/native-1.0-natives-windows.jar', url: `${base}/not-found.jar`, sha1: '0', size: 1 } } },
        { name: 'org.example:mac-only:1.0', rules: [{ action: 'allow', os: { name: 'osx' } }], downloads: { artifact: { path: 'org/example/mac/1.0/mac-1.0.jar', url: `${base}/not-found2.jar`, sha1: '0', size: 1 } } },
      ],
      arguments: {
        game: [
          '--username', '${auth_player_name}', '--version', '${version_name}', '--gameDir', '${game_directory}',
          '--assetsDir', '${assets_root}', '--assetIndex', '${assets_index_name}', '--uuid', '${auth_uuid}',
          '--accessToken', '${auth_access_token}', '--clientId', '${clientid}', '--xuid', '${auth_xuid}',
          '--versionType', '${version_type}',
          { rules: [{ action: 'allow', features: { has_custom_resolution: true } }], value: ['--width', '${resolution_width}', '--height', '${resolution_height}'] },
        ],
        jvm: [
          { rules: [{ action: 'allow', os: { name: 'osx' } }], value: ['-XstartOnFirstThread'] },
          '-Djava.library.path=${natives_directory}', '-Dminecraft.launcher.brand=${launcher_name}', '-cp', '${classpath}',
        ],
      },
    };
  }

  try {
    const manifest = { latest: { release: '1.0.0' }, versions: [{ id: '1.0.0', type: 'release', url: `${base}/manifest.json` }] };
    // manifest version URL points to manifest itself; override manifestUrl so meta.url is the version json:
    const manifestForInstall = { latest: { release: '1.0.0' }, versions: [{ id: '1.0.0', type: 'release', url: `${base}/1.0.0.json` }] };
    assert.ok(manifest);

    let lastProgress = null;
    const res = await installVersion('1.0.0', {
      gameDir,
      includeAssets: true,
      manifestUrl: `${base}/manifest.json`,
      assetBaseUrl: `${base}/objects`,
      onProgress: (p) => { lastProgress = p; },
      env: { osName: 'linux', osArch: 'x64', osVersion: '6.0', arch: 'x64' },
    });
    assert.equal(res.id, '1.0.0');
    assert.equal(lastProgress.phase, 'done');
    assert.ok(fs.existsSync(path.join(gameDir, 'versions/1.0.0/1.0.0.jar')));
    assert.ok(fs.existsSync(path.join(gameDir, 'libraries/org/example/alpha/1.0/alpha-1.0.jar')));
    assert.ok(fs.existsSync(path.join(gameDir, 'libraries/org/example/native/1.0/native-1.0-natives-linux.jar')));
    assert.equal(fs.existsSync(path.join(gameDir, 'libraries/org/example/native/1.0/native-1.0-natives-windows.jar')), false);
    assert.ok(fs.existsSync(path.join(gameDir, 'assets/objects', assetHash.slice(0, 2), assetHash)));

    // child (Fabric-like) version
    const childDir = path.join(gameDir, 'versions', 'fabric-loader-0.1-1.0.0');
    await fsp.mkdir(childDir, { recursive: true });
    await fsp.writeFile(path.join(childDir, 'fabric-loader-0.1-1.0.0.json'), JSON.stringify({
      id: 'fabric-loader-0.1-1.0.0',
      inheritsFrom: '1.0.0',
      type: 'release',
      mainClass: 'com.example.FabricMain',
      libraries: [
        { name: 'org.example:alpha:1.0', downloads: { artifact: { path: 'org/example/alpha/1.0/alpha-1.0.jar', url: `${base}/alpha.jar`, sha1: sha1(alphaBuf), size: alphaBuf.length } } },
        { name: 'org.example:child:2.0', downloads: { artifact: { path: 'org/example/child/2.0/child-2.0.jar', url: `${base}/child.jar`, sha1: sha1(childLibBuf), size: childLibBuf.length } } },
      ],
    }));
    await fsp.mkdir(path.join(gameDir, 'libraries/org/example/child/2.0'), { recursive: true });
    await fsp.writeFile(path.join(gameDir, 'libraries/org/example/child/2.0/child-2.0.jar'), childLibBuf);

    const resolved = resolveVersion(gameDir, 'fabric-loader-0.1-1.0.0', { osName: 'linux', osArch: 'x64', osVersion: '6.0' });
    assert.equal(resolved.mainClass, 'com.example.FabricMain');
    assert.equal(resolved.jarId, '1.0.0');
    assert.equal(resolved.libraries.filter((l) => l.name.startsWith('org.example:alpha')).length, 1);
    assert.equal(resolved.libraries.filter((l) => l.name.startsWith('org.example:child')).length, 1);

    const account = makeOfflineAccount('墨客');
    const plan = buildLaunchPlan({
      gameDir,
      versionId: 'fabric-loader-0.1-1.0.0',
      account,
      settings: { memory: 3072, minMemory: 512, width: 1280, height: 720, jvmArgs: '-Dmoyun.test=1' },
      env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' },
      platform: 'linux',
    });
    assert.equal(plan.missing.length, 0);
    assert.equal(plan.javaMajor, 21);
    assert.equal(plan.mainClass, 'com.example.FabricMain');
    assert.equal(plan.classpath[plan.classpath.length - 1], path.join(gameDir, 'versions/1.0.0/1.0.0.jar'));
    assert.ok(plan.classpath.some((p) => p.endsWith('lwjgl-3.4.3-natives-linux.jar') || p.endsWith('native-1.0-natives-linux.jar')));
    assert.ok(!plan.classpath.some((p) => p.endsWith('native-1.0-natives-windows.jar')));
    assert.ok(plan.jvmArgs.includes('-Xmx3072M'));
    assert.ok(plan.jvmArgs.includes('-Dmoyun.test=1'));
    assert.ok(plan.jvmArgs.includes('-Dlog4j.configurationFile=' + path.join(gameDir, 'assets/log_configs/client-test.xml')));
    assert.ok(!plan.jvmArgs.includes('-XstartOnFirstThread'));
    const idxW = plan.gameArgs.indexOf('--width');
    assert.ok(idxW >= 0);
    assert.equal(plan.gameArgs[idxW + 1], '1280');
    assert.equal(plan.gameArgs[plan.gameArgs.indexOf('--username') + 1], '墨客');
    assert.equal(plan.gameArgs[plan.gameArgs.indexOf('--versionType') + 1], 'release');
    assert.equal(plan.gameArgs[plan.gameArgs.indexOf('--accessToken') + 1], '0');

    await prepareNatives(plan);
    assert.equal(await fsp.readFile(path.join(plan.nativesDir, 'libtest.so'), 'utf8'), 'native-binary');
    assert.equal(fs.existsSync(path.join(plan.nativesDir, 'META-INF')), false);

    const listed = await listInstalledVersions(gameDir);
    assert.deepEqual(listed.map((v) => v.id).sort(), ['1.0.0', 'fabric-loader-0.1-1.0.0']);
    assert.equal(listed.find((v) => v.id === 'fabric-loader-0.1-1.0.0').loader, 'Fabric');

    // Fake Java executable (Linux shell script)
    const binDir = path.join(baseDir, 'fakejdk', 'bin');
    await fsp.mkdir(binDir, { recursive: true });
    const argsFile = path.join(baseDir, 'args.txt');
    const javaPath = path.join(binDir, 'java');
    await fsp.writeFile(javaPath, `#!/bin/sh
if [ "$1" = "-version" ]; then
  echo 'openjdk version "25.0.5" 2026-10-20' >&2
  echo 'OpenJDK 64-Bit Server VM (build 25, mixed mode)' >&2
  exit 0
fi
printf '%s\\n' "$@" > "${argsFile}"
echo "Minecraft fake stdout"
echo "some stderr line" >&2
exit 0
`);
    await fsp.chmod(javaPath, 0o755);

    const logs = [];
    const progress = [];
    const launched = await launchGame({
      gameDir,
      versionId: 'fabric-loader-0.1-1.0.0',
      account,
      settings: { memory: 2048, width: 1280, height: 720, javaPath },
      dataDir,
      allowJavaDownload: false,
      autoRepair: false,
      env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' },
      platform: 'linux',
      onProgress: (p) => progress.push(p),
      onLog: (l) => logs.push(l.line),
    });
    assert.ok(launched.pid > 0);
    const exit = await launched.done;
    assert.equal(exit.code, 0, exit.error || 'fake game should exit 0');
    const passedArgs = (await fsp.readFile(argsFile, 'utf8')).trim().split('\n');
    assert.ok(passedArgs.includes('com.example.FabricMain'));
    assert.ok(passedArgs.includes('-Xmx2048M'));
    assert.ok(passedArgs.includes('--width'));
    assert.ok(passedArgs.includes('1280'));
    const cpArg = passedArgs[passedArgs.indexOf('-cp') + 1] || '';
    assert.ok(cpArg.split(':').includes(path.join(gameDir, 'versions/1.0.0/1.0.0.jar')));
    assert.ok(logs.some((l) => l.includes('Minecraft fake stdout')));
    assert.ok(fs.existsSync(launched.logFile));
    assert.equal(progress[progress.length - 1].phase, 'done');
    // 默认写入简体中文语言，并在日志里记录
    assert.match(await fsp.readFile(path.join(gameDir, 'options.txt'), 'utf8'), /(^|\n)lang:zh_cn(\n|$)/);
    assert.ok(logs.some((l) => l.includes('游戏语言') && l.includes('简体中文')));

    // Auto repair: remove a library and verify launch repairs it.
    await fsp.rm(path.join(gameDir, 'libraries/org/example/alpha/1.0/alpha-1.0.jar'));
    const launched2 = await launchGame({
      gameDir,
      versionId: '1.0.0',
      account,
      settings: { memory: 2048, javaPath },
      dataDir,
      allowJavaDownload: false,
      autoRepair: true,
      env: { osName: 'linux', osArch: 'x64', osVersion: '6.0' },
      platform: 'linux',
    });
    const exit2 = await launched2.done;
    assert.equal(exit2.code, 0);
    assert.ok(fs.existsSync(path.join(gameDir, 'libraries/org/example/alpha/1.0/alpha-1.0.jar')));
  } finally {
    server.close();
    await fsp.rm(baseDir, { recursive: true, force: true });
  }
});

test('内容管理：模组导入、启停与删除', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'moyun-content-'));
  const gameDir = path.join(dir, 'game');
  const modsDir = path.join(gameDir, 'mods');
  await fsp.mkdir(modsDir, { recursive: true });
  const src = path.join(dir, 'example.jar');
  const modJar = makeStoredZip([{ name: 'fabric.mod.json', data: JSON.stringify({ id: 'demo', name: '山水模组', version: '1.2.3', description: '§a测试模组' }) }]);
  await fsp.writeFile(src, modJar);
  const res = await content.importContent(gameDir, 'mods', [src, path.join(dir, 'not-a-mod.txt')]);
  assert.deepEqual(res.added, ['example.jar']);
  assert.equal(res.skipped.length, 1);
  let list = await content.listContent(gameDir, 'mods');
  assert.equal(list.length, 1);
  assert.equal(list[0].meta.title, '山水模组');
  assert.equal(list[0].meta.version, '1.2.3');
  assert.equal(list[0].meta.description, '测试模组');
  assert.equal(list[0].meta.loader, 'Fabric');
  assert.equal(list[0].enabled, true);
  const toggled = await content.toggleContent(gameDir, 'mods', 'example.jar');
  assert.equal(toggled.name, 'example.jar.disabled');
  list = await content.listContent(gameDir, 'mods');
  assert.equal(list[0].enabled, false);
  assert.equal(list[0].baseName, 'example.jar');
  assert.equal(list[0].meta.title, '山水模组');
  await assert.rejects(() => content.toggleContent(gameDir, 'mods', '../evil.jar'));
  await content.deleteContent(gameDir, 'mods', 'example.jar.disabled');
  assert.equal((await content.listContent(gameDir, 'mods')).length, 0);
  await fsp.rm(dir, { recursive: true, force: true });
});

test('下载源：配置归一化、URL 映射与镜像链', async () => {
  assert.equal(mirrors.normalizeSource('BMCLAPI'), 'bmclapi');
  assert.equal(mirrors.normalizeSource('unknown'), 'auto');
  assert.equal(mirrors.normalizeCustomBase('mirror.example.com/bmcl/'), 'https://mirror.example.com/bmcl');
  assert.equal(mirrors.normalizeCustomBase('ftp://x'), '');
  assert.equal(mirrors.normalizeConfig({ downloadSource: 'custom', customMirrorUrl: '' }).source, 'auto');
  assert.deepEqual(mirrors.buildChain({ source: 'auto' }), ['bmclapi', 'fastmcmirror', 'official']);
  assert.deepEqual(mirrors.buildChain({ source: 'bmclapi' }), ['bmclapi', 'official']);
  assert.deepEqual(mirrors.buildChain({ source: 'official' }), ['official']);
  assert.deepEqual(mirrors.buildChain({ source: 'custom', customBase: 'https://m.example/bmcl' }), ['custom', 'official']);

  assert.equal(
    mirrors.mapUrl('https://piston-meta.mojang.com/v1/packages/abc/26.4.1.json', 'bmclapi'),
    'https://bmclapi2.bangbang93.com/v1/packages/abc/26.4.1.json',
  );
  assert.equal(
    mirrors.mapUrl('https://piston-data.mojang.com/v1/objects/abc/client.jar', 'bmclapi'),
    'https://bmclapi2.bangbang93.com/v1/objects/abc/client.jar',
  );
  assert.equal(
    mirrors.mapUrl('https://libraries.minecraft.net/org/example/a.jar', 'bmclapi'),
    'https://bmclapi2.bangbang93.com/maven/org/example/a.jar',
  );
  assert.equal(
    mirrors.mapUrl('https://resources.download.minecraft.net/ab/abcdef', 'bmclapi'),
    'https://bmclapi2.bangbang93.com/assets/ab/abcdef',
  );
  assert.equal(
    mirrors.mapUrl('https://meta.fabricmc.net/v2/versions/loader/26.4.1', 'bmclapi'),
    'https://bmclapi2.bangbang93.com/fabric-meta/v2/versions/loader/26.4.1',
  );
  assert.equal(
    mirrors.mapUrl('https://maven.fabricmc.net/net/fabricmc/x.jar', 'custom', 'https://mirror.example.com/bmcl'),
    'https://mirror.example.com/bmcl/maven/net/fabricmc/x.jar',
  );
  assert.equal(
    mirrors.mapUrl('https://resources.download.minecraft.net/ab/cd', 'fastmcmirror'),
    'https://resources.fastmcmirror.org/ab/cd',
  );
  assert.equal(
    mirrors.mapUrl('https://api.adoptium.net/v3/assets/latest/25/hotspot', 'bmclapi'),
    'https://api.adoptium.net/v3/assets/latest/25/hotspot',
  );
  assert.equal(mirrors.mapUrl('https://resources.download.minecraft.net/ab/cd', 'official'), 'https://resources.download.minecraft.net/ab/cd');

  const off = await mirrors.resolveChain({ downloadSource: 'official' });
  assert.deepEqual(off.ids, ['official']);

  const router = await mirrors.createRouter({ downloadSource: 'official' });
  assert.deepEqual(router.candidates('https://libraries.minecraft.net/a/b.jar'), ['https://libraries.minecraft.net/a/b.jar']);
  assert.equal(router.describe().sourceLabel, 'Mojang 官方源');
});

test('下载：镜像失败自动切换，.part 断点续传与校验', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'moyun-resume-'));
  const payload = crypto.randomBytes(96 * 1024);
  const digest = sha1(payload);
  const requests = [];
  let mode = 'range';
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, range: req.headers.range || null });
    if (req.url === '/bad') {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('mirror down');
      return;
    }
    if (req.url === '/file' && mode === 'range' && req.headers.range) {
      const m = /^bytes=(\d+)-$/.exec(req.headers.range);
      const start = Number(m[1]);
      if (start >= payload.length) {
        res.writeHead(416, { 'Content-Range': `bytes */${payload.length}` });
        res.end();
        return;
      }
      const slice = payload.subarray(start);
      res.writeHead(206, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
      });
      res.end(slice);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
    res.end(payload);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // 1) 预先留下 20KB 的 .part，第一候选 503，第二候选支持 Range 续传
    const dest = path.join(dir, 'client.jar');
    await fsp.writeFile(`${dest}.part`, payload.subarray(0, 20000));
    const progress = [];
    const res = await downloadFile(`${base}/bad`, dest, {
      sha1: digest,
      size: payload.length,
      urls: [`${base}/bad`, `${base}/file`],
      retries: 2,
      onProgress: (p) => progress.push(p.bytes),
    });
    assert.equal(res.bytes, payload.length);
    assert.equal(res.resumed, true);
    assert.deepEqual(await fsp.readFile(dest), payload);
    assert.equal(fs.existsSync(`${dest}.part`), false);
    assert.ok(requests.some((r) => r.url === '/bad'));
    assert.ok(requests.some((r) => r.url === '/file' && r.range === 'bytes=20000-'));
    assert.ok(progress.some((b) => b > 20000 && b <= payload.length));

    // 2) 服务器忽略 Range（返回 200）时自动从头重下，仍能校验通过
    mode = 'ignore';
    requests.length = 0;
    const dest2 = path.join(dir, 'ignored.jar');
    await fsp.writeFile(`${dest2}.part`, Buffer.alloc(5000, 7));
    const res2 = await downloadFile(`${base}/file`, dest2, { sha1: digest, size: payload.length, urls: [`${base}/file`], retries: 1 });
    assert.equal(res2.bytes, payload.length);
    assert.deepEqual(await fsp.readFile(dest2), payload);
    assert.ok(requests.some((r) => r.url === '/file' && r.range === 'bytes=5000-'));

    // 3) 内容损坏（sha1 不匹配）会清掉 .part 并抛错
    const dest3 = path.join(dir, 'broken.jar');
    await assert.rejects(
      () => downloadFile(`${base}/file`, dest3, { sha1: '0'.repeat(40), size: payload.length, urls: [`${base}/file`], retries: 0 }),
      /SHA1 校验失败/,
    );
    assert.equal(fs.existsSync(`${dest3}.part`), false);
  } finally {
    server.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('游戏语言：默认简体中文，写入 options.txt 并保留其它设置', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'moyun-lang-'));
  assert.equal(normalizeGameLanguage(undefined), 'zh_cn');
  assert.equal(normalizeGameLanguage('en_US'), 'en_us');
  let info = ensureGameLanguage(dir, 'zh_cn');
  assert.equal(info.changed, true);
  assert.equal(await fsp.readFile(path.join(dir, 'options.txt'), 'utf8'), 'lang:zh_cn\n');
  info = ensureGameLanguage(dir, 'zh_cn');
  assert.equal(info.changed, false);
  await fsp.writeFile(path.join(dir, 'options.txt'), 'renderDistance:12\r\nlang:en_us\r\nsoundCategory_master:0.5\r\n', 'utf8');
  info = ensureGameLanguage(dir, 'zh_cn');
  assert.equal(info.changed, true);
  assert.equal(info.language, 'zh_cn');
  const text = await fsp.readFile(path.join(dir, 'options.txt'), 'utf8');
  assert.equal(text, 'renderDistance:12\nlang:zh_cn\nsoundCategory_master:0.5\n');
  ensureGameLanguage(dir, 'en_us');
  assert.match(await fsp.readFile(path.join(dir, 'options.txt'), 'utf8'), /\nlang:en_us\n/);
  await fsp.rm(dir, { recursive: true, force: true });

  const settings = sanitizePatch({
    downloadSource: 'BMCLAPI',
    customMirrorUrl: 'mirror.example.com/bmcl/',
    gameLanguage: 'en_US',
  }, { downloadSource: 'auto', customMirrorUrl: '', gameLanguage: 'zh_cn' });
  assert.equal(settings.downloadSource, 'bmclapi');
  assert.equal(settings.customMirrorUrl, 'https://mirror.example.com/bmcl');
  assert.equal(settings.gameLanguage, 'en_us');
  const bad = sanitizePatch({ downloadSource: 'evil', gameLanguage: 'fr_fr' }, { downloadSource: 'auto', gameLanguage: 'zh_cn' });
  assert.equal(bad.downloadSource, 'auto');
  assert.equal(bad.gameLanguage, 'zh_cn');
});

test('联网冒烟：Mojang 清单与 Fabric 元数据可读（网络不可用则跳过）', async (t) => {
  try {
    const { fetchManifest } = require('../src/main/core/version');
    const manifest = await fetchManifest();
    assert.ok(manifest.versions.length > 100);
    assert.ok(manifest.latest.release);
    const loaders = await fetchFabricLoaderVersions(manifest.latest.release);
    assert.ok(Array.isArray(loaders));
  } catch (err) {
    t.skip(`网络不可用: ${err.message}`);
  }
});