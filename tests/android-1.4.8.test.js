'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TerracottaService } = require('../src/main/core/terracotta');

const ROOT = path.resolve(__dirname, '..');

test('陶瓦联机：组件未运行但仍有待用房间时，保持 host-scanning 与同一邀请码', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terra-rec-'));
  try {
    const svc = new TerracottaService({ dataDir: dir, binaryPath: path.join(ROOT, 'vendor', 'terracotta', 'linux-x64', 'terracotta'), platform: 'linux', arch: 'x64' });
    svc.pendingRoom = 'U/AAAA-BBBB-CCCC-DDDD';
    svc.desired = { mode: 'host', room: svc.pendingRoom, player: '墨客', publicNodes: [] };
    const st = await svc.getState();
    assert.equal(st.state, 'host-scanning');
    assert.equal(st.room, 'U/AAAA-BBBB-CCCC-DDDD');
    assert.equal(st.recovering, true);
    // 返回大厅后应真正回到 waiting 并清掉邀请码
    svc.desired = null;
    svc.pendingRoom = '';
    const idle = await svc.getState();
    assert.equal(idle.state, 'waiting');
    assert.equal(idle.room, undefined);
  } finally {
    svcClear(dir);
  }
  function svcClear(d) { fs.rmSync(d, { recursive: true, force: true }); }
});

test('安卓端：正确识别内置 PojavLauncher（net.kdt.pojavlaunch.debug）并原生下载热更新', () => {
  const java = fs.readFileSync(path.join(ROOT, 'platforms/android/src/com/inkverse/moyun/MainActivity.java'), 'utf8');
  assert.match(java, /BUNDLED_POJAV_PKG\s*=\s*"net\.kdt\.pojavlaunch\.debug"/);
  assert.match(java, /private String installedPojavPkg\(\)/);
  assert.match(java, /private String applyHotfixFromUrl\(/);
  assert.match(java, /private String httpGetText\(/);
  assert.match(java, /public String applyHotfixFromUrl\(String url, String version, String sha256\)/);
  assert.match(java, /public String fetchText\(String url\)/);
  assert.match(java, /isPojavPkg\(pkg\) && versionId/);

  const manifest = fs.readFileSync(path.join(ROOT, 'platforms/android/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:name="net\.kdt\.pojavlaunch\.debug"/);
  assert.match(manifest, /android:name="com\.tungsten\.fclauncher"/);

  const bridge = fs.readFileSync(path.join(ROOT, 'src/renderer/bridge.js'), 'utf8');
  assert.match(bridge, /androidNative\.applyHotfixFromUrl\(u, version, sha256\)/);
  assert.match(bridge, /androidNative\.fetchText\(candidate\)/);
  assert.match(bridge, /zipFallbackUrls/);

  const app = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
  assert.match(app, /pkg: 'net\.kdt\.pojavlaunch\.debug'/);
  assert.match(app, /pkg: 'com\.tungsten\.fclauncher'/);
  assert.match(app, /aliases: \['com\.tungsten\.fcl'\]/);
  assert.match(app, /await autoOpenMobileEngine\(heroNow\.id\);/);
});

test('桌面端热更新：更新清单支持 zipFallbackUrls 备用下载源', () => {
  const updater = require('../src/main/core/updater');
  const raw = {
    version: '1.4.8',
    zipUrl: 'https://gh-proxy.org/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/yunzhao-hotfix-1.4.8.zip',
    zipFallbackUrls: [
      'https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/yunzhao-hotfix-1.4.8.zip',
      'https://aka.doubaocdn.com/s/xNanBY8hL1',
    ],
    sha256: 'a'.repeat(64),
    size: 3666519,
    notes: ['测试'],
  };
  const m = updater.normalizeManifest(raw, 'https://gh-proxy.org/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json');
  assert.equal(m.version, '1.4.8');
  assert.ok(m.zipUrl.startsWith('https://gh-proxy.org/'));
  assert.equal(m.zipFallbackUrls.length, 2);
  assert.ok(m.zipFallbackUrls.includes('https://aka.doubaocdn.com/s/xNanBY8hL1'));
  assert.ok(!m.zipFallbackUrls.includes(m.zipUrl));
});
