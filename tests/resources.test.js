'use strict';

/* 1.3.0 新功能单元测试：Modrinth 资源检索 / 版本筛选 / 下载校验 / 前置依赖自动安装 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const resources = require('../src/main/core/resources');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}
function hash(algo, buf) {
  return crypto.createHash(algo).update(buf).digest('hex');
}
function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

test('资源工具函数：文件名净化 / facets 构造 / 版本文件选择', () => {
  assert.equal(resources.sanitizeFilename('../../evil.jar'), 'evil.jar');
  assert.equal(resources.sanitizeFilename('a/b\\c:d*e?.jar'), 'c_d_e_.jar');
  assert.equal(resources.sanitizeFilename('   ...  '), 'resource');
  assert.ok(resources.sanitizeFilename(`${'长'.repeat(200)}.jar`).endsWith('.jar'));
  assert.ok(Array.from(resources.sanitizeFilename(`${'长'.repeat(200)}.jar`)).length <= 126);

  assert.equal(resources.buildFacets('mods', '26.4.1', 'fabric'), JSON.stringify([['project_type:mod'], ['versions:26.4.1'], ['categories:fabric']]));
  assert.equal(resources.buildFacets('resourcepacks', '1.21.1', 'forge'), JSON.stringify([['project_type:resourcepack'], ['versions:1.21.1']]));
  assert.equal(resources.buildFacets('shaderpacks', '', ''), JSON.stringify([['project_type:shader']]));
  assert.throws(() => resources.buildFacets('saves', '', ''), /未知的资源类型/);
  assert.throws(() => resources.normalizeGameVersion('26.4.1"; drop'), /游戏版本格式/);
  assert.throws(() => resources.normalizeLoader('rift'), /不支持的加载器/);

  const version = {
    id: 'v1',
    files: [
      { filename: 'extra.zip', url: 'https://cdn.example/extra.zip', primary: false, size: 10 },
      { filename: 'mod.jar', url: 'https://cdn.example/mod.jar', primary: true, size: 20 },
      { filename: 'readme.txt', url: 'https://cdn.example/readme.txt', primary: true, size: 1 },
    ],
  };
  assert.equal(resources.pickVersionFile(version, 'mods').filename, 'mod.jar');
  assert.equal(resources.pickVersionFile(version, 'resourcepacks').filename, 'extra.zip');
  assert.equal(resources.pickVersionFile({ files: [{ filename: 'a.txt', url: 'https://x/a.txt' }] }, 'mods'), null);

  const filtered = resources.filterVersionsFor('mods', [
    { id: 'old', game_versions: ['1.21.1'], loaders: ['fabric'], files: [{ filename: 'a.jar', url: 'https://x/a.jar', size: 1 }], date_published: '2026-01-01' },
    { id: 'new', game_versions: ['26.4.1'], loaders: ['fabric', 'quilt'], files: [{ filename: 'b.jar', url: 'https://x/b.jar', size: 1 }], date_published: '2026-06-01' },
    { id: 'forge-only', game_versions: ['26.4.1'], loaders: ['forge'], files: [{ filename: 'c.jar', url: 'https://x/c.jar', size: 1 }], date_published: '2026-07-01' },
    { id: 'no-jar', game_versions: ['26.4.1'], loaders: ['fabric'], files: [{ filename: 'd.zip', url: 'https://x/d.zip', size: 1 }], date_published: '2026-08-01' },
  ], { gameVersion: '26.4.1', loader: 'fabric' });
  assert.deepEqual(filtered.map((v) => v.id), ['new']);
});

test('Modrinth 资源：搜索 / 版本列表 / 下载导入 / 前置依赖 / 校验失败回滚', async () => {
  const jarA = Buffer.from('fake-mod-a-2.0.0-jar-bytes');
  const jarB = Buffer.from('fake-dep-b-1.2.0-jar-bytes');
  const jarBad = Buffer.from('fake-bad-hash-jar-bytes');
  const pack = Buffer.from('fake-resource-pack-zip-bytes');
  const files = {
    '/files/mod-a-2.0.0.jar': { buf: jarA, type: 'application/java-archive' },
    '/files/dep-b-1.2.0.jar': { buf: jarB, type: 'application/java-archive' },
    '/files/bad-hash-1.0.jar': { buf: jarBad, type: 'application/java-archive' },
    '/files/ink-pack-1.0.zip': { buf: pack, type: 'application/zip' },
  };
  const downloadHits = new Map();
  const requests = [];
  let base = '';

  const fileMeta = (name, buf, opts = {}) => ({
    url: `${base}/files/${name}`,
    filename: name,
    primary: opts.primary !== false,
    size: buf.length,
    hashes: { sha1: hash('sha1', buf), sha512: opts.badSha512 ? '0'.repeat(128) : hash('sha512', buf) },
  });

  const projectA = { id: 'modA', slug: 'mod-a', project_type: 'mod', title: '水墨模组 A', icon_url: `${base}/icon.png` };
  const projectB = { id: 'depB', slug: 'dep-b', project_type: 'mod', title: 'Fabric 前置 B', icon_url: null };
  const projectPack = { id: 'packX', slug: 'ink-pack', project_type: 'resourcepack', title: '宣纸材质包', icon_url: null };
  const projectWrong = { id: 'wrongX', slug: 'wrong-x', project_type: 'resourcepack', title: '误当模组的材质包', icon_url: null };

  const versionA2 = {
    id: 'vA2', project_id: 'modA', name: '模组 A 2.0.0', version_number: '2.0.0', version_type: 'release',
    loaders: ['fabric'], game_versions: ['26.4.1'], date_published: '2026-12-01T00:00:00Z', downloads: 5000,
    files: [fileMeta('mod-a-2.0.0.jar', jarA)],
    dependencies: [
      { project_id: 'depB', dependency_type: 'required' },
      { project_id: 'optC', dependency_type: 'optional' },
    ],
  };
  const versionA1 = {
    id: 'vA1', project_id: 'modA', name: '模组 A 1.0.0', version_number: '1.0.0', version_type: 'release',
    loaders: ['fabric'], game_versions: ['1.21.1'], date_published: '2026-01-01T00:00:00Z', downloads: 900,
    files: [fileMeta('mod-a-1.0.0.jar', jarA)], dependencies: [],
  };
  const versionB1 = {
    id: 'vB1', project_id: 'depB', name: '前置 B 1.2.0', version_number: '1.2.0', version_type: 'release',
    loaders: ['fabric', 'quilt'], game_versions: ['26.4.1'], date_published: '2026-11-01T00:00:00Z', downloads: 12000,
    files: [fileMeta('dep-b-1.2.0.jar', jarB)], dependencies: [],
  };
  const versionPack = {
    id: 'vPack1', project_id: 'packX', name: '宣纸材质包 1.0', version_number: '1.0', version_type: 'release',
    loaders: ['minecraft'], game_versions: ['26.4.1'], date_published: '2026-10-01T00:00:00Z', downloads: 300,
    files: [fileMeta('ink-pack-1.0.zip', pack)], dependencies: [{ project_id: 'depB', dependency_type: 'required' }],
  };
  const versionBad = {
    id: 'vBad', project_id: 'depB', name: '坏包 1.0', version_number: '1.0', version_type: 'release',
    loaders: ['fabric'], game_versions: ['26.4.1'], date_published: '2026-12-02T00:00:00Z',
    files: [fileMeta('bad-hash-1.0.jar', jarBad, { badSha512: true })], dependencies: [],
  };
  const versionWrong = {
    id: 'vWrong', project_id: 'wrongX', name: '错类型', version_number: '1.0', version_type: 'release',
    loaders: ['fabric'], game_versions: ['26.4.1'], date_published: '2026-12-03T00:00:00Z',
    files: [fileMeta('ink-pack-1.0.zip', pack)], dependencies: [],
  };
  const versionsByProject = {
    modA: [versionA2, versionA1],
    depB: [versionB1],
    packX: [versionPack],
    wrongX: [versionWrong],
  };
  const versionsById = Object.fromEntries([versionA2, versionA1, versionB1, versionPack, versionBad, versionWrong].map((v) => [v.id, v]));
  const projectsById = { modA: projectA, depB: projectB, packX: projectPack, wrongX: projectWrong };

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    requests.push(u.pathname + u.search);
    const json = (obj, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (files[u.pathname]) {
      downloadHits.set(u.pathname, (downloadHits.get(u.pathname) || 0) + 1);
      const f = files[u.pathname];
      res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.buf.length });
      res.end(f.buf);
      return;
    }
    if (u.pathname === '/search') {
      if ((req.headers['user-agent'] || '').indexOf('YunzhaoLauncher') < 0) return json({ error: 'missing UA' }, 400);
      const facets = JSON.parse(u.searchParams.get('facets') || '[]');
      const flat = facets.flat();
      if (!flat.includes('project_type:mod')) return json({ error: 'bad facets' }, 400);
      return json({
        hits: [{
          project_id: 'modA', project_type: 'mod', slug: 'mod-a', title: '水墨模组 A', author: 'ink',
          description: '把山水带入世界', categories: ['fabric', 'decoration'], display_categories: ['fabric'],
          versions: ['26.4.1', '26.4'], downloads: 12345, follows: 66, icon_url: `${base}/icon.png`,
          date_modified: '2026-12-01T00:00:00Z', latest_version: 'vA2',
        }],
        total_hits: 1,
      });
    }
    let m = u.pathname.match(/^\/project\/([^/]+)\/version$/);
    if (m) {
      const list = versionsByProject[m[1]] || [];
      // 模拟服务端按 query 过滤，同时验证 query 编码
      const gv = JSON.parse(u.searchParams.get('game_versions') || 'null');
      const ld = JSON.parse(u.searchParams.get('loaders') || 'null');
      const out = list.filter((v) => (!gv || v.game_versions.some((x) => gv.includes(x))) && (!ld || v.loaders.some((x) => ld.includes(x))));
      return json(out);
    }
    m = u.pathname.match(/^\/project\/([^/]+)$/);
    if (m) return projectsById[m[1]] ? json(projectsById[m[1]]) : json({ error: 'not_found' }, 404);
    m = u.pathname.match(/^\/version\/([^/]+)$/);
    if (m) return versionsById[m[1]] ? json(versionsById[m[1]]) : json({ error: 'not_found' }, 404);
    res.writeHead(404);
    res.end('not found');
  });
  const port = await listen(server);
  base = `http://127.0.0.1:${port}`;
  // fileMeta 构造时 base 尚未监听，这里把相对路径补成完整 CDN 地址
  for (const v of Object.values(versionsById)) {
    for (const f of v.files) if (f.url.startsWith('/')) f.url = `${base}${f.url}`;
  }
  for (const p of Object.values(projectsById)) {
    if (p.icon_url && p.icon_url.startsWith('/')) p.icon_url = `${base}${p.icon_url}`;
  }
  const gameDir = tmpDir('yz-res-game-');
  resources._resetProjectCache();

  try {
    // 1) 搜索：验证 facets / 排序 / UA / 响应归一化
    const search = await resources.searchResources({ kind: 'mods', query: '水墨', gameVersion: '26.4.1', loader: 'fabric', index: 'downloads', limit: 5, offset: 0, apiBase: base });
    assert.equal(search.totalHits, 1);
    assert.equal(search.hits[0].title, '水墨模组 A');
    assert.equal(search.hits[0].id, 'modA');
    assert.deepEqual(search.hits[0].loaders, ['fabric']);
    assert.ok(search.hits[0].versions.includes('26.4.1'));
    const searchReq = requests.find((r) => r.startsWith('/search'));
    assert.ok(searchReq.includes('index=downloads'));
    assert.ok(decodeURIComponent(searchReq).includes('["project_type:mod"],["versions:26.4.1"],["categories:fabric"]'));

    // 2) 版本列表：过滤掉非 26.4.1、非 fabric 的版本，并带上文件名与前置数量
    const list = await resources.listProjectVersions({ projectId: 'modA', kind: 'mods', gameVersion: '26.4.1', loader: 'fabric', apiBase: base });
    assert.deepEqual(list.map((v) => v.id), ['vA2']);
    assert.equal(list[0].fileName, 'mod-a-2.0.0.jar');
    assert.equal(list[0].requiredDependencies, 1);
    const packList = await resources.listProjectVersions({ projectId: 'packX', kind: 'resourcepacks', gameVersion: '26.4.1', apiBase: base });
    assert.deepEqual(packList.map((v) => v.id), ['vPack1']);

    // 3) 下载并导入模组：自动安装必选前置 B，忽略可选前置；进度事件完整
    const events = [];
    const result = await resources.installResource({
      gameDir, kind: 'mods', projectId: 'modA', gameVersion: '26.4.1', loader: 'fabric', apiBase: base, requestId: 'req-1',
      onProgress: (p) => events.push(p),
    });
    assert.equal(result.installedCount, 2);
    assert.equal(result.downloadedCount, 2);
    assert.deepEqual(result.warnings, []);
    const byName = Object.fromEntries(result.installed.map((x) => [x.filename, x]));
    assert.ok(byName['mod-a-2.0.0.jar']);
    assert.equal(byName['mod-a-2.0.0.jar'].dependency, false);
    assert.equal(byName['mod-a-2.0.0.jar'].title, '水墨模组 A');
    assert.equal(byName['dep-b-1.2.0.jar'].dependency, true);
    assert.equal(byName['dep-b-1.2.0.jar'].title, 'Fabric 前置 B');
    assert.ok(!byName['opt-c.jar']);
    assert.deepEqual(fs.readdirSync(path.join(gameDir, 'mods')).sort(), ['dep-b-1.2.0.jar', 'mod-a-2.0.0.jar']);
    assert.deepEqual(fs.readFileSync(path.join(gameDir, 'mods', 'mod-a-2.0.0.jar')), jarA);
    assert.deepEqual(fs.readFileSync(path.join(gameDir, 'mods', 'dep-b-1.2.0.jar')), jarB);
    assert.ok(!fs.existsSync(path.join(gameDir, 'resourcepacks')));
    assert.ok(events.some((e) => e.phase === 'resolve'));
    assert.ok(events.every((e) => e.requestId === 'req-1'));
    assert.ok(events.some((e) => e.phase === 'download' && e.filename === 'mod-a-2.0.0.jar' && e.percent >= 0));
    assert.equal(events.filter((e) => e.phase === 'installed').length, 2);
    assert.equal(events[events.length - 1].phase, 'done');

    // 4) 再次安装：识别为已安装，不重复下载
    const hitsBefore = downloadHits.get('/files/mod-a-2.0.0.jar');
    const again = await resources.installResource({ gameDir, kind: 'mods', versionId: 'vA2', gameVersion: '26.4.1', loader: 'fabric', apiBase: base });
    assert.equal(again.installedCount, 2);
    assert.equal(again.downloadedCount, 0);
    assert.ok(again.installed.every((x) => x.alreadyInstalled));
    assert.equal(downloadHits.get('/files/mod-a-2.0.0.jar'), hitsBefore);

    // 5) 已停用的同名文件：重新下载启用版本，并移除 .disabled 副本
    fs.renameSync(path.join(gameDir, 'mods', 'mod-a-2.0.0.jar'), path.join(gameDir, 'mods', 'mod-a-2.0.0.jar.disabled'));
    const reenabled = await resources.installResource({ gameDir, kind: 'mods', versionId: 'vA2', gameVersion: '26.4.1', loader: 'fabric', apiBase: base });
    assert.equal(reenabled.downloadedCount, 1);
    assert.deepEqual(fs.readdirSync(path.join(gameDir, 'mods')).sort(), ['dep-b-1.2.0.jar', 'mod-a-2.0.0.jar']);

    // 6) 资源包：安装到 resourcepacks，且不会把模组前置装进来
    const packRes = await resources.installResource({ gameDir, kind: 'resourcepacks', projectId: 'packX', gameVersion: '26.4.1', apiBase: base });
    assert.equal(packRes.installedCount, 1);
    assert.deepEqual(fs.readdirSync(path.join(gameDir, 'resourcepacks')), ['ink-pack-1.0.zip']);
    assert.deepEqual(fs.readFileSync(path.join(gameDir, 'resourcepacks', 'ink-pack-1.0.zip')), pack);
    assert.deepEqual(fs.readdirSync(path.join(gameDir, 'mods')).sort(), ['dep-b-1.2.0.jar', 'mod-a-2.0.0.jar']);

    // 7) SHA-512 不匹配：拒绝落盘并清理临时文件
    await assert.rejects(
      resources.installResource({ gameDir, kind: 'mods', versionId: 'vBad', gameVersion: '26.4.1', loader: 'fabric', apiBase: base }),
      /SHA-512 校验失败/,
    );
    assert.ok(!fs.existsSync(path.join(gameDir, 'mods', 'bad-hash-1.0.jar')));
    const cacheDir = path.join(gameDir, '.yunzhao-cache', 'resources');
    if (fs.existsSync(cacheDir)) assert.deepEqual(fs.readdirSync(cacheDir), []);

    // 8) 项目类型不符：拒绝把资源包装进 mods
    await assert.rejects(
      resources.installResource({ gameDir, kind: 'mods', versionId: 'vWrong', gameVersion: '26.4.1', loader: 'fabric', apiBase: base }),
      /项目类型不是模组/,
    );

    // 9) 无适配版本：给出可读提示
    await assert.rejects(
      resources.installResource({ gameDir, kind: 'resourcepacks', projectId: 'packX', gameVersion: '1.0.0', apiBase: base }),
      /未找到适配 Minecraft 1\.0\.0 的资源包版本/,
    );
    await assert.rejects(
      resources.installResource({ gameDir, kind: 'mods', projectId: 'modA', gameVersion: '26.4.1', loader: 'forge', apiBase: base }),
      /未找到适配/,
    );

    // 10) 连接失败：错误信息包含 Modrinth 提示
    resources._resetProjectCache();
    await assert.rejects(
      resources.searchResources({ kind: 'mods', query: 'x', apiBase: 'http://127.0.0.1:1' }),
      /无法连接 Modrinth 资源库/,
    );
  } finally {
    server.close();
    fs.rmSync(gameDir, { recursive: true, force: true });
  }
});