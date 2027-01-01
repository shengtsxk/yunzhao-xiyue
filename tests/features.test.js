'use strict';

/* 1.2.0 新功能单元测试：Forge 解析 / 版本别名 / 热更新 / 热更新引导 / 云泽摇杆布局 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const {
  parseForgeMetadata,
  parseForgePromotions,
} = require('../src/main/core/version');
const { Store, sanitizeVersionLabel, sanitizeUpdateUrl, sanitizeVersionAliases } = require('../src/main/core/store');
const updater = require('../src/main/core/updater');
const bootstrap = require('../bootstrap');
const { validateLayout } = require('../scripts/validate-control-layout');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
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
    local.writeUInt32LE(crc32(buf), 14);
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
    central.writeUInt32LE(crc32(buf), 16);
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

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

test('Forge：promotions 与 maven-metadata 解析', () => {
  const promos = {
    '26.4.1-latest': '68.0.2',
    '26.4.1-recommended': '68.0.1',
    '26.4-recommended': '67.0.0',
    '1.21.1-recommended': '52.0.2',
  };
  const list = parseForgePromotions(promos, '26.4.1');
  assert.equal(list.length, 2);
  const latest = list.find((x) => x.version === '68.0.2');
  const recommended = list.find((x) => x.version === '68.0.1');
  assert.equal(latest.latest, true);
  assert.equal(latest.recommended, false);
  assert.equal(recommended.recommended, true);

  const xml = `<?xml version="1.0"?><metadata><versioning><versions>
    <version>26.4.1-68.0.2</version>
    <version>26.4.1-68.0.1</version>
    <version>26.4.1-68.0.0</version>
    <version>26.4-67.0.0</version>
    <version>1.21.1-52.0.2</version>
    <version>26.4.1-68.0.2-sources</version>
  </versions></versioning></metadata>`;
  const vers = parseForgeMetadata(xml, '26.4.1');
  assert.deepEqual(vers, ['68.0.2', '68.0.1', '68.0.0']);
});

test('设置：版本别名清洗 / 更新地址校验 / Store 持久化', () => {
  assert.equal(sanitizeVersionLabel('  我的 整合包\u0000  '), '我的 整合包');
  assert.equal(Array.from(sanitizeVersionLabel('长'.repeat(60))).length, 32);
  assert.equal(sanitizeVersionLabel('   '), '');
  assert.deepEqual(sanitizeVersionAliases({ a: ' 别名 ', b: '', ' ': 'x' }), { a: '别名' });
  assert.equal(sanitizeUpdateUrl('example.com/update/latest.json'), 'https://example.com/update/latest.json');
  assert.equal(sanitizeUpdateUrl('http://mirror.local/latest.json'), 'http://mirror.local/latest.json');
  assert.equal(sanitizeUpdateUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeUpdateUrl('ftp://example.com/a.json'), '');

  const dir = tmpDir('yz-store-');
  const store = new Store(dir);
  assert.equal(store.get().updateUrl, '');
  assert.deepEqual(store.get().versionAliases, {});
  store.update({ updateUrl: 'https://example.com/releases/latest.json' });
  store.setVersionAlias('26.4.1-forge-68.0.2', '机械动力整合');
  assert.equal(store.getVersionAlias('26.4.1-forge-68.0.2'), '机械动力整合');
  store.setVersionAlias('26.4.1-forge-68.0.2', '   ');
  assert.equal(store.getVersionAlias('26.4.1-forge-68.0.2'), '');
  store.setVersionAlias('a', '别名A');
  const reloaded = new Store(dir);
  assert.equal(reloaded.get().updateUrl, 'https://example.com/releases/latest.json');
  assert.equal(reloaded.getVersionAlias('a'), '别名A');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('热更新：版本比较 / 清单地址 / 清单规范化', () => {
  assert.equal(updater.compareVersions('1.2.1', '1.2.0'), 1);
  assert.equal(updater.compareVersions('v1.2.0', '1.2'), 0);
  assert.equal(updater.compareVersions('1.2.0-beta.1', '1.2.0'), -1);
  assert.equal(updater.resolveManifestUrl('https://mirror.example.com/yz/'), 'https://mirror.example.com/yz/latest.json');
  assert.equal(updater.resolveManifestUrl('https://mirror.example.com/yz/latest.json'), 'https://mirror.example.com/yz/latest.json');
  assert.equal(updater.resolveManifestUrl('mirror.example.com/yz'), 'https://mirror.example.com/yz/latest.json');
  assert.equal(updater.resolveManifestUrl(''), '');
  const m = updater.normalizeManifest({ version: 'v1.2.1', zipUrl: 'hotfix.zip', sha256: 'A'.repeat(64), notes: ['a', 'b'] }, 'https://cdn.example.com/yz/latest.json');
  assert.equal(m.version, '1.2.1');
  assert.equal(m.zipUrl, 'https://cdn.example.com/yz/hotfix.zip');
  assert.equal(m.sha256, 'a'.repeat(64));
  assert.equal(m.notes, 'a\nb');
});

test('热更新：本地 HTTP 检查 → 下载校验 → 激活 → 引导加载 → 清除', async () => {
  const webRoot = tmpDir('yz-hotfix-web-');
  const dataDir = tmpDir('yz-hotfix-data-');
  const appRoot = tmpDir('yz-hotfix-app-');
  fs.mkdirSync(path.join(appRoot, 'src', 'main'), { recursive: true });
  fs.writeFileSync(path.join(appRoot, 'src', 'main', 'main.js'), '// builtin');
  fs.writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({ version: '1.2.0' }));

  const zipBuf = makeStoredZip([
    { name: 'package.json', data: JSON.stringify({ version: '1.2.1' }) },
    { name: 'src/main/main.js', data: '// hotfix 1.2.1' },
    { name: 'src/main/preload.js', data: '// preload' },
    { name: 'src/renderer/index.html', data: '<!-- hotfix ui -->' },
  ]);
  const sha = crypto.createHash('sha256').update(zipBuf).digest('hex');
  fs.writeFileSync(path.join(webRoot, 'hotfix.zip'), zipBuf);
  const manifest = { version: '1.2.1', zipUrl: 'hotfix.zip', sha256: sha, size: zipBuf.length, notes: '测试热更' };
  fs.writeFileSync(path.join(webRoot, 'latest.json'), JSON.stringify(manifest));

  const server = http.createServer((req, res) => {
    const name = req.url === '/hotfix.zip' ? 'hotfix.zip' : req.url === '/latest.json' ? 'latest.json' : null;
    if (!name) { res.statusCode = 404; res.end('no'); return; }
    const buf = fs.readFileSync(path.join(webRoot, name));
    res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'application/zip');
    res.setHeader('Content-Length', buf.length);
    res.end(buf);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const check = await updater.checkForUpdate({ currentVersion: '1.2.0', updateUrl: `${base}/latest.json` });
    assert.equal(check.hasUpdate, true);
    assert.equal(check.latestVersion, '1.2.1');
    assert.equal(check.manifest.zipUrl, `${base}/hotfix.zip`);
    assert.equal(check.manifest.sha256, sha);

    // 不高于当前版本 → 无更新
    const checkSame = await updater.checkForUpdate({ currentVersion: '1.2.1', updateUrl: `${base}/latest.json` });
    assert.equal(checkSame.hasUpdate, false);

    const badDir = path.join(webRoot, 'bad');
    fs.mkdirSync(badDir, { recursive: true });
    const badManifest = { ...manifest, sha256: '0'.repeat(64) };
    const applied = await updater.applyUpdate({ dataDir, manifest: { ...check.manifest, zipUrl: null, ...badManifest, zipUrl: `${base}/hotfix.zip` }, currentVersion: '1.2.0' });
    assert.fail(`校验失败时不应成功：${applied && applied.version}`);
  } catch (err) {
    assert.match(String(err.message || err), /SHA-256/);
  }

  try {
    // 正确包激活
    const goodManifest = updater.normalizeManifest(manifest, `${base}/latest.json`);
    const res = await updater.applyUpdate({ dataDir, manifest: goodManifest, currentVersion: '1.2.0' });
    assert.equal(res.version, '1.2.1');
    assert.equal(res.verified, true);
    const info = updater.getHotfixInfo(dataDir, '1.2.0');
    assert.equal(info.active, true);
    assert.equal(info.hotfixVersion, '1.2.1');
    assert.equal(info.activeVersion, '1.2.1');

    // bootstrap 引导：v1.2.1 热更新高于内置 1.2.0，应加载热更新入口
    const plan = bootstrap.resolveEntry({ appRoot, dataDir, builtinVersion: '1.2.0' });
    assert.equal(plan.reason, 'hotfix');
    assert.equal(plan.hotfixVersion, '1.2.1');
    assert.ok(plan.entry.endsWith(path.join('hotfix', 'current', 'src', 'main', 'main.js')));
    // 内置升到同版本后不再加载旧热更新
    const planNewerBuiltin = bootstrap.resolveEntry({ appRoot, dataDir, builtinVersion: '1.2.1' });
    assert.equal(planNewerBuiltin.reason, 'not-newer');
    assert.equal(planNewerBuiltin.entry, path.join(appRoot, 'src', 'main', 'main.js'));

    // 清除热更新后 GUI / bootstrap 都回退内置
    const cleared = await updater.clearHotfix(dataDir);
    assert.equal(cleared.active, false);
    const planCleared = bootstrap.resolveEntry({ appRoot, dataDir, builtinVersion: '1.2.0' });
    assert.equal(planCleared.reason, 'builtin');
  } finally {
    server.close();
  }

  // 引导：版本不一致 / 入口不完整 / 元数据缺失
  const data2 = tmpDir('yz-hotfix-data2-');
  for (const [label, mutate, reason] of [
    ['incomplete', (dir) => fs.rmSync(path.join(dir, 'src', 'renderer', 'index.html')), 'incomplete'],
    ['version-mismatch', (dir) => fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '9.9.9' })), 'version-mismatch'],
    ['bad-meta', (dir) => fs.writeFileSync(path.join(dir, '..', 'meta.json'), '{broken'), 'bad-meta'],
  ]) {
    fs.rmSync(path.join(data2, 'hotfix'), { recursive: true, force: true });
    const cur = path.join(data2, 'hotfix', 'current');
    fs.mkdirSync(path.join(cur, 'src', 'main'), { recursive: true });
    fs.mkdirSync(path.join(cur, 'src', 'renderer'), { recursive: true });
    fs.writeFileSync(path.join(cur, 'package.json'), JSON.stringify({ version: '1.2.1' }));
    fs.writeFileSync(path.join(cur, 'src', 'main', 'main.js'), '// hotfix');
    fs.writeFileSync(path.join(cur, 'src', 'main', 'preload.js'), '// preload');
    fs.writeFileSync(path.join(cur, 'src', 'renderer', 'index.html'), '<!-- hotfix -->');
    fs.writeFileSync(path.join(data2, 'hotfix', 'meta.json'), JSON.stringify({ activeVersion: '1.2.1' }));
    mutate(cur);
    const p = bootstrap.resolveEntry({ appRoot, dataDir: data2, builtinVersion: '1.2.0' });
    assert.equal(p.reason, reason, label);
  }

  // 恶意/异常 ZIP 拒绝
  const evil = makeStoredZip([{ name: '../evil.txt', data: 'x' }]);
  assert.throws(() => updater.inspectZip(evil), /非法路径/);
  fs.rmSync(webRoot, { recursive: true, force: true });
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(data2, { recursive: true, force: true });
  fs.rmSync(appRoot, { recursive: true, force: true });
});

test('云泽摇杆：Pojav v8 布局通过校验，且能拦截不合格布局', () => {
  const file = path.join(__dirname, '..', 'platforms', 'android', 'control', 'yunze-joystick.json');
  const layout = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(validateLayout(layout), []);
  assert.equal(layout.version, 8);
  assert.equal(layout.mJoystickDataList.length, 1);
  assert.equal(layout.mJoystickDataList[0].name, '云泽摇杆');
  assert.ok(layout.mJoystickDataList[0].opacity <= 0.5);
  assert.equal(layout.mJoystickDataList[0].absolute, true);
  assert.equal(layout.mControlDataList.length, 7);
  const keys = layout.mControlDataList.map((c) => c.keycodes[0]);
  assert.deepEqual(keys.sort((a, b) => a - b), [-4, -3, -2, -1, 32, 69, 340].sort((a, b) => a - b));
  assert.ok(!layout.mControlDataList.some((c) => /debug|chat|tab|3rd/i.test(c.name)));

  // 反例：恢复默认不透明度 / 塞回 Debug 键 / 尺寸为 0 都应被拦下
  const opaque = JSON.parse(JSON.stringify(layout));
  opaque.mJoystickDataList[0].opacity = 1;
  assert.ok(validateLayout(opaque).some((e) => e.includes('透明度')));
  const withDebug = JSON.parse(JSON.stringify(layout));
  withDebug.mControlDataList.push({ ...withDebug.mControlDataList[0], name: 'Debug', keycodes: [292, 0, 0, 0] });
  assert.ok(validateLayout(withDebug).some((e) => e.includes('应移除') || e.includes('非预期')));
  const zero = JSON.parse(JSON.stringify(layout));
  zero.mJoystickDataList[0].width = 0;
  assert.ok(validateLayout(zero).length > 0);
});