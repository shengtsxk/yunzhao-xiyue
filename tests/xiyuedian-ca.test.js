'use strict';
// 《中国古代模拟器》（曦月殿 2.0）结构与页面/联机/CSP/版本断言
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const game = fs.readFileSync(path.join(root, 'src/renderer/xiyuedian-game.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('曦月殿已移除全部旧角色，改为中国古代模拟器', () => {
  for (const old of ['云裳', '墨影忍传', '墨刃', '白羽', '赤霞', '忍者']) {
    assert.equal(game.includes(old), false, `game should not contain ${old}`);
    assert.equal(app.includes(old), false, `app should not contain ${old}`);
  }
  assert.match(game, /window\.XiyueGame = \{/);
  assert.match(game, /title: '中国古代模拟器'/);
  assert.match(game, /mount\(container, opts\)/);
  assert.match(app, /中国古代模拟器/);
});

test('剧本模式：六个朝代剧本、胜利目标与沙盘操作齐全', () => {
  for (const s of ['横扫六合', '凿空西域', '开元盛世', '靖康烽烟', '永乐盛景', '汉末三国']) assert.match(game, new RegExp(s));
  assert.match(game, /id: 'sanguo', dyn: '汉', title: '汉末三国'/);
  assert.match(game, /branchOf: 'han', tag: '汉末分支'/);
  assert.match(game, /胜利目标/);
  assert.doesNotMatch(game, /行动点|行动力/);
  assert.match(game, /实时自由 · 无回合/);
  assert.equal(game.includes('结束本回合'), false);
  assert.match(game, /劝农/);
  assert.match(game, /施政/);
  assert.match(game, /scCheck\(G\)/);
  assert.match(game, /localStorage\.setItem\(STORAGE_KEY/);
});

test('争雄模式：匹配、房间码、自由指挥与六种政策', () => {
  assert.match(game, /快速匹配/);
  assert.match(game, /创建房间/);
  assert.match(game, /加入房间/);
  assert.match(game, /房间码/);
  assert.match(game, /applyOrder\(/);
  assert.match(game, /focusTarget\(/);
  for (const p of ['征兵令', '火攻', '箭雨', '伏兵', '固守', '急行军']) assert.match(game, new RegExp(p));
  for (const st of ['猛攻', '奇谋', '坚守']) assert.match(game, new RegExp(st));
  assert.match(game, /wss:\/\/broker\.emqx\.io:8084\/mqtt/);
  assert.match(game, /ws:\/\/broker\.emqx\.io:8083\/mqtt/);
});

test('曦月殿已开放：入口直通《中国古代模拟器》，可进入并返回启动器', () => {
  assert.match(html, /data-route="xiyuedian"[\s\S]{0,200}<b>曦月殿<\/b>/);
  assert.match(app, /xiyuedian: \{ title: '曦月殿'/);
  assert.match(app, /<h2 class="wait-title">曦月殿<\/h2>/);
  assert.match(app, /data-action="xiyue-play">\$\{icon\('play'\)\}进入曦月殿 · 开始游玩/);
  assert.match(app, /case 'xiyue-close-game'/);
  assert.match(html, /id="xy-layer-exit"/);
  assert.match(app, /window\.XiyueGame\.mount\(layer, \{/);
  assert.match(app, /layer\.classList\.add\('open'\)/);
  assert.match(app, /layer\.classList\.remove\('open'\)/);
});

test('CSP 允许 WebSocket 联机中继、本机代理与线上音频，版本递增到 1.8.5', () => {
  assert.match(html, /connect-src 'self' https: http: ws: wss: xiyue:/);
  assert.match(html, /media-src 'self' blob: https: http:\/\/127\.0\.0\.1:\* moyunmusic: xiyue:/);
  assert.equal(pkg.version, '1.8.5');
});

test('高山流水 1.6.5：88 键虚拟钢琴、在线曲库歌词、简谱乐谱、录音与左上角小音碟', () => {
  const gs = fs.readFileSync(path.join(root, 'src/renderer/gaoshan.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const bridge = fs.readFileSync(path.join(root, 'src/renderer/bridge.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  // 导航与页面
  assert.match(html, /data-route="gaoshan"/);
  assert.match(html, /<script src="gaoshan\.js"><\/script>/);
  assert.match(app, /gaoshan: \{ title: '高山流水'/);
  assert.match(app, /window\.Gaoshan\.mount/);
  // 88 键：A0(21) - C8(108)
  assert.match(gs, /MIDI_MIN = 21, MIDI_MAX = 108/);
  assert.match(gs, /电脑键盘/);
  assert.match(gs, /class="gs-key gs-key-white"/);
  // 音色与合成
  for (const t of ['piano', 'guqin', 'guzheng', 'chime']) assert.match(gs, new RegExp(t + ':'));
  assert.match(gs, /createConvolver/);
  // 在线曲库与歌词
  assert.match(gs, /music\.163\.com\/api\/search\/get\/web/);
  assert.match(gs, /api\/song\/lyric/);
  assert.match(gs, /parseLrc/);
  assert.match(gs, /gs-lyric-line/);
  assert.match(main, /handle\('music:api'/);
  assert.match(main, /handle\('music:resolve'/);
  assert.match(main, /protocol\.handle\('moyunmusic'/);
  assert.match(main, /scheme: 'moyunmusic'/);
  assert.match(main, /MUSIC_API_HOSTS/);
  assert.match(preload, /'music:api'/);
  assert.match(bridge, /music: \{/);
  // 小音碟（左上角快捷入口）
  assert.match(html, /id="gs-float-disc"/);
  assert.match(gs, /data-gs="disc-toggle"/);
  assert.match(gs, /gs-mini-disc/);
  // 乐谱（简谱 + 示范高亮）
  for (const sc of ['高山流水', '梅花三弄', '阳关三叠', '平沙落雁', '茉莉花']) assert.match(gs, new RegExp(sc));
  assert.match(gs, /gs-jp-token/);
  assert.match(gs, /示范演奏/);
  // 录音 / 回放 / WAV
  assert.match(gs, /startRecording/);
  assert.match(gs, /replayRecording/);
  assert.match(gs, /exportRecordingWav/);
  assert.match(gs, /encodeWav/);
  assert.match(gs, /audio\/wav/);
  // 样式
  assert.match(css, /\.gs-piano-scroll/);
  assert.match(css, /\.gs-mini-disc/);
  assert.match(css, /\.gs-float-disc/);
  assert.match(css, /\.wait-title/);
  // 版本
  assert.match(fs.readFileSync(path.join(root, 'scripts/build-android.sh'), 'utf8'), /VERSION_CODE=37/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/gen-ios-project.rb'), 'utf8'), /CURRENT_PROJECT_VERSION'\] = '32'/);
});

test('剧本模式为 3D 华夏沙盘，争雄模式为华夏全图且开局资源相同', () => {
  assert.match(game, /class SandTable3D/);
  assert.match(game, /getContext\('webgl'/);
  assert.match(game, /CHINA_OUTLINE/);
  assert.match(game, /拖动平移 · 滚轮缩放/);
  assert.match(game, /双指捏合 · 放大入城景/);
  assert.match(game, /ensureScene3D/);
  assert.match(game, /BATTLE_BASE_A = \{ nx: 0\.11, ny: 0\.36/);
  assert.match(game, /BATTLE_BASE_B = \{ nx: 0\.72, ny: 0\.65/);
  assert.match(game, /bmNearestWalkable/);
  assert.match(game, /bmRiverSlow/);
  assert.match(game, /公平开局：双方兵力 12 队、军令 6、营帐 1500、开局据城/);
  // 三种风格数值完全拉平
  assert.equal((game.match(/atk: 1, point: 1, cost: 0, fx: 1, baseHp: 1, dmgTaken: 1/g) || []).length, 3);
  assert.match(game, /version: '2\.4\.2'/);
});

test('中国古代模拟器 2.2：337 城、100 政策六类、36 计、17 朝剧本与全屏兵法', () => {
  // 城市数据
  const m = game.match(/const CITIES = (\[.*?\]);/s);
  assert.ok(m, 'CITIES array');
  const cities = JSON.parse(m[1]);
  assert.ok(cities.length >= 900, `cities ${cities.length}`);
  for (const c of cities) assert.equal(c.length, 8);
  const major = cities.filter((c) => c[7] === 1);
  assert.ok(major.length >= 320, `major ${major.length}`);
  const totalArea = major.reduce((a, c) => a + c[6], 0);
  assert.ok(totalArea > 8e12 && totalArea < 1.1e13, '陆地面积（平方米）量级正确');
  assert.ok(cities.every((c) => c[6] % 1 === 0), '面积精确到平方米（整数）');
  for (const name of ['西安', '香港', '澳门', '台北', '乌鲁木齐', '三亚', '哈尔滨', '昆山', '义乌', '神木']) assert.ok(cities.some((c) => c[0] === name), name);
  // 政策 100 条、六大类
  for (const cat of ['政治', '经济', '文化', '外交', '基本国策', '军事']) assert.match(game, new RegExp("name: '" + cat + "'"));
  const polCount = (game.match(/P\('(pol|eco|cul|dip|base|mil)',/g) || []).length;
  assert.equal(polCount, 100, `policy count ${polCount}`);
  // 36 计 + 偷袭
  assert.match(game, /const STRATAGEM_RAW = \[/);
  assert.equal((game.match(/^    \['[\u4e00-\u9fa5]{2,6}', [0-5], 1\.\d+, '/gm) || []).length, 36);
  assert.match(game, /const SURPRISE = \{ id: 'surprise', name: '偷袭'/);
  // 17 剧本
  assert.match(game, /id: 'xia', dyn: '夏'/);
  assert.match(game, /id: 'shang', dyn: '商'/);
  assert.match(game, /id: 'qing', dyn: '清'/);
  assert.match(game, /SCENARIOS\.length/);
  // 新系统关键词
  for (const k of ['黄金', '白银', '民心', '征兵', '税收', '吸引力', '影响力', '综合实力', '科技', '结盟', '民变', '造反', '修桥', '修兵营', '修补给', '招安', '离间', '宣战', '中立诸侯', '三十六计', '暗渡陈仓', 'openStrat', 'judgeBattleStrat', 'fmtArea']) assert.match(game, new RegExp(k));
  assert.match(game, /function scDiploAction/);
  assert.match(game, /function scApplyEff/);
  assert.match(game, /function fmtArea\(/);
  assert.match(game, /union = |结盟/);
  // 争雄偷袭与胜仗兵法
  assert.match(game, /id: 'sneak', name: '偷袭'/);
  assert.match(game, /sneakA = 0; this\.sneakB = 0/);
  assert.match(game, /judgeBattleStrat/);
});

test('中国古代模拟器 2.3：顶部数据面板、全国 984 城、加强 AI、争雄全城争夺', () => {
  assert.match(game, /顶部数据面板 · 12 项国情数据/);
  assert.match(game, /胜 利 目 标/);
  // 争雄模式全中国城市与争夺
  assert.match(game, /battleCityPoints/);
  assert.match(game, /this\.cityOwner = new Uint8Array/);
  assert.match(game, /部队驻城即易帜，据城每 5 秒犒赏军令/);
  assert.match(game, /我军据城/);
  assert.match(game, /co: this\.cityOwner \? this\.cityOwner\.join/);
  assert.match(game, /this\.cityOwner\[order\[k\]\.i\] = k < half \? 1 : 2/);
  // AI 强化：协同多路进攻、修城、合纵
  assert.match(game, /协同进攻：按派系实力发动/);
  assert.match(game, /忌惮我方坐大/);
  assert.match(game, /合纵抗强/);
  assert.match(game, /growAI = 0\.065/);
});


test('1.6.2 / 游戏 2.4：全屏可拖拽缩放地图、城市可实际占领', () => {
  assert.match(game, /function drawScenario3DOverlay\(t, S, anchors\)/);
  assert.match(game, /cam\.tx = clamp\(cam\.tx - \(Math\.cos\(cam\.yaw\) \* dx/);
  assert.match(game, /scZoomAt\(toLocal\(ev\), inDir \? 0\.82 : 1\.20\)/);
  assert.match(game, /anchors\.cities = cityA/);
  assert.match(game, /function clickCity\(i\)/);
  assert.match(game, /function scCityAttack\(G, from, to, stratId, troops, opt\)/);
  assert.match(game, /S\.cGar\[to\] = Math\.max\(6 \* TROOP_SCALE, Math\.round\(att - loss\)\);\s*\n\s*S\.cOwn\[to\] = side;\s*\n\s*S\.regions\[riTo\]\.elite = 0; scClampElite\(S, riFrom\);/);
  assert.match(game, /function scCityFlipCheck\(S, ri\)/);
  assert.match(game, /AI 袭城/);
  assert.match(game, /S\.cOwn\[toC\] = fid/);
  // 城市状态随剧本初始化
  const m = game.match(/const cOwn = new Array\(CITIES\.length\);/);
  assert.ok(m);
  // 点击任意敌城 → 出现进攻按钮（不限相邻），再由按钮打开攻取弹窗
  assert.match(game, /S\.attackTarget = i; S\.attackPick = false;/);
  assert.match(game, /G\.modal = \{ t: 'cityAttack', from: S\.selCity, to: S\.attackTarget, strat: null, page: 0 \}/);
  assert.match(game, /点城池选兵或选目标，再按右下「进攻」· 不限远近/);
  assert.match(game, /function cityMarchCost\(S, from, to\)/);
});


test('1.6.3 / 游戏 2.4.1：全城统一古城贴图同尺寸、大地图铺满', () => {
  assert.match(game, /const CITY_SPRITE_B64 = '/);
  assert.match(game, /function citySpriteFor\(color\)/);
  assert.match(game, /function scCityIconSize\(cam\)/);
  // 所有城池同一尺寸同一贴图：不再按地级/县级区分大小
  assert.match(game, /const sp = citySpriteFor\(col\)/);
  assert.match(game, /cityDetailSpriteFor\(col\)/);
  assert.doesNotMatch(game, /const rad = c\[7\] \? 3\.4 : 2\.0/);
  assert.doesNotMatch(game, /全中国城市星点/);
  // 地图底座铺满、默认拉近
  assert.match(game, /gb\.box\(0, -0\.120, 0, 7\.4, 0\.11, 5\.2/);
  assert.match(game, /dist: 1\.92, tx: 0\.16/);
  // 内容包门槛仍 ≥1GB
  assert.match(fs.readFileSync(path.join(root, 'src/renderer/bridge.js'), 'utf8'), /minBytes: 1073741824/);
});


test('1.8.0 曦月殿：地图深度缩放后每城显示城景详图（长安俯瞰）', () => {
  assert.match(game, /const SC_CAM_MIN = 0\.18; const SC_CAM_MAX = 3\.9;/);
  assert.match(game, /const SC_DETAIL_NEAR = 0\.40; const SC_DETAIL_FULL = 0\.24;/);
  assert.match(game, /function scDetailK\(cam\)/);
  assert.match(game, /function scFollowTerrain\(cam\)/);
  assert.match(game, /function cityDetailSpriteFor\(color\)/);
  assert.match(game, /CITY_DETAIL\.src = 'assets\/xiyue\/city-detail\.jpg'/);
  assert.match(game, /CITY_VIEW\.src = 'assets\/xiyue\/changan\.jpg'/);
  assert.match(game, /G\.modal = \{ t: 'cityview', id: S\.selCity \}/);
  assert.match(game, /m\.t === 'cityview'/);
  assert.match(game, /addeventlistener\('touchstart'/i);
  const detail = path.join(root, 'src/renderer/assets/xiyue/city-detail.jpg');
  const view = path.join(root, 'src/renderer/assets/xiyue/changan.jpg');
  assert.ok(fs.existsSync(detail) && fs.statSync(detail).size > 100000);
  assert.ok(fs.existsSync(view) && fs.statSync(view).size > 100000);
});

test('1.8.0 曦月殿：各朝代专属历史舆图与城市标注', () => {
  assert.match(game, /const DYN_MAP_FILES = \{/);
  assert.match(game, /qin: 'qin', han: 'han', tang: 'suitang', song: 'song', ming: 'yuanmingqing', sanguo: 'sanguo'/);
  assert.match(game, /xia: 'chunqiu', shang: 'chunqiu', zhou: 'chunqiu', chunqiu: 'chunqiu', zhanguo: 'zhanguo'/);
  assert.match(game, /jin: 'jin', nanbei: 'nanbei', sui: 'suitang', wudai: 'song', yuan: 'yuanmingqing', qing: 'yuanmingqing'/);
  assert.match(game, /function ensureDynMap\(key\)/);
  assert.match(game, /assets\/xiyue\/maps\/\$\{key\}\.jpg/);
  assert.match(game, /function drawDynastyMapBase\(t, S\)/);
  assert.match(game, /G\.mapView = 'image'/);
  assert.match(game, /const nearDetail = G\.scenCam\.dist <= 0\.60;/);
  assert.match(game, /drawDynastyMapBase\(t, S\)/);
  assert.match(game, /const MAP_WARP_ANCHORS = \{/);
  assert.match(game, /function cityMapUV\(mapKey, nx, ny\)/);
  assert.match(game, /const uv = cityDisplayUV\(key, i, spreadK\)/);
  assert.match(game, /scMapProjectUV\(uv\.u, uv\.v\)/);
  assert.match(game, /const MAP_FIT = \(\(\) => \{/);
  assert.match(game, /const MAP_FRAME = \{/);
  assert.match(game, /'册', W - 28/);
  assert.match(game, /切换 3D 沙盘 \/ 朝代舆图/);
  for (const k of ['qin','han','sanguo','jin','nanbei','suitang','song','yuanmingqing','chunqiu','zhanguo']) {
    const p = path.join(root, 'src/renderer/assets/xiyue/maps', k + '.jpg');
    assert.ok(fs.existsSync(p) && fs.statSync(p).size > 200000, '缺少朝代地图：' + k);
  }
});

test('曦月殿 UI 优化：城市悬停签、进攻虚线、区域水印、图例、光标锚点缩放', () => {
  assert.match(game, /function scZoomAt\(p, factor\)/);
  assert.match(game, /canvas\.addEventListener\('wheel'/);
  assert.match(game, /canvas\.addEventListener\('dblclick'/);
  assert.match(game, /桌面端悬停：高亮最近城池并浮出信息签/);
  assert.match(game, /都 · \$\{capNm\}/);
  assert.match(game, /选中城池与可攻邻城：图标之上画金环、进攻虚线/);
  assert.match(game, /九域水墨地名水印/);
  assert.match(game, /图 例/);
  assert.match(game, /国库白银：/);
});

test('钢琴皮肤自定义：6 套预设 + 自定义 8 色配色盘 + 持久化 + 实时预览', () => {
  const gs = fs.readFileSync(path.join(root, 'src/renderer/gaoshan.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  assert.match(gs, /var PIANO_SKINS = \{/);
  for (const id of ['xuan', 'ebony', 'celadon', 'vermilion', 'moon', 'sakura']) assert.match(gs, new RegExp(id + ": \\{ name:"));
  for (const k of ['wTop', 'wBot', 'wPress', 'bTop', 'bBot', 'bPress', 'text', 'board']) assert.match(gs, new RegExp("'" + k + "'"));
  assert.match(gs, /data-gs="skin-toggle"/);
  assert.match(gs, /id="gs-skin-panel"/);
  assert.match(gs, /data-gs-skin=/);
  assert.match(gs, /function applyPianoSkin\(\)/);
  assert.match(gs, /function renderSkinPanel\(\)/);
  assert.match(gs, /function setPianoSkin\(id, silent\)/);
  assert.match(gs, /function randomPianoSkin\(\)/);
  assert.match(gs, /pianoSkin: 'moyun\.gs\.pianoSkin', pianoSkinCustom: 'moyun\.gs\.pianoSkinCustom'/);
  assert.match(gs, /--pk-w1/);
  assert.match(gs, /--pk-bp1/);
  assert.match(css, /\.gs-skin-panel/);
  assert.match(css, /\.gs-skin-presets/);
  assert.match(css, /\.gs-skin-editor/);
  assert.match(css, /var\(--pk-w1\)/);
  assert.match(css, /var\(--pk-board1\)/);
});

test('高山流水：在线音乐下载（当前曲目 + 列表按钮，桌面/安卓原生保存）', () => {
  const gs = fs.readFileSync(path.join(root, 'src/renderer/gaoshan.js'), 'utf8');
  assert.match(gs, /downloadSong\(song\)/);
  assert.match(gs, /fallbackDownloadSong\(song\)/);
  assert.match(gs, /id="gs-dl-current" data-gs="dl-current"/);
  assert.match(gs, /data-gs="dl-song"/);
  assert.match(gs, /api\.music\.download\(\{ id: song\.id, name: song\.name \|\| '', artist: song\.artist \|\| '' \}\)/);
  assert.match(gs, /moyun\.gs\.downloads/);
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  assert.match(main, /handle\('music:download'/);
  assert.match(main, /云昭·曦月音乐/);
  assert.match(main, /resolveMusicTrack\(sid\)/);
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  assert.match(preload, /'music:download'/);
  const bridge = fs.readFileSync(path.join(root, 'src/renderer/bridge.js'), 'utf8');
  assert.match(bridge, /download: \(payload\) => invoke\('music:download'/);
  assert.match(bridge, /androidNative\.musicDownload/);
  const activity = fs.readFileSync(path.join(root, 'platforms/android/src/com/inkverse/moyun/MainActivity.java'), 'utf8');
  assert.match(activity, /public String musicDownload\(String id, String name, String artist\)/);
  assert.match(activity, /musicDownloadFile\(MainActivity\.this, id, name, artist\)/);
  assert.match(activity, /云昭曦月音乐/);
});

test('争雄改版：与剧本同图同法、默认唐朝舆图、实时自由无回合、标注都城；新增国风音频', () => {
  assert.match(game, /function newDuelScenarioState\(hostName, guestName\)/);
  assert.match(game, /findTangScenarioIdx/);
  assert.match(game, /title: '争雄'/);
  assert.match(game, /与剧本同图同法：唐朝历史舆图/);
  assert.match(game, /仅改为实时联机/);
  assert.match(game, /无回合限制、无统帅\/将领类型/);
  assert.match(game, /G\.startDuelGame = function \(cfg\)/);
  assert.match(game, /G\.leaveDuel = function \(\)/);
  assert.match(game, /function duelPackWorld\(S, G\)/);
  assert.match(game, /function duelApplyWorld\(G, msg\)/);
  assert.match(game, /k: 'duelWorld'/);
  assert.match(game, /实时自由 · 无回合/);
  assert.match(game, /每年正月收税 · 行军可遭伏击/);
  assert.doesNotMatch(game, /行动点|行动力/);
  assert.match(game, /DS\.duelRt\.acc \+= dt/);
  assert.match(game, /正在寻找在线对手/);
  // 标注都城
  assert.match(game, /const CAPITALS_BY_SCENARIO = \{/);
  assert.match(game, /tang: \[\{ city: '西安', label: '长安' \}\]/);
  assert.match(game, /qin: \[\{ city: '咸阳', label: '咸阳' \}\]/);
  assert.match(game, /function capitalMapFor\(S\)/);
  assert.match(game, /都 · \$\{it\.cap\}/);
  // 音频：国风背景乐与音效
  assert.match(game, /WebAudio 实时合成/);
  assert.match(game, /const AUDIO_TRACKS = \[/);
  assert.match(game, /function audioTrackTick\(\)/);
  assert.match(game, /function audioLead\(dest, when, freq, dur, vol, inst\)/);
  assert.match(game, /function audioSfx\(kind\)/);
  assert.match(game, /G\.playSfx = audioSfx/);
  assert.match(game, /国风音乐/);
});

test('百策合一：全部政策合并为一册清单，类别色签区分、不再折叠分栏', () => {
  assert.match(game, /百策全部合为一册：不再按类别折叠分栏/);
  assert.match(game, /施 政 · 百策合一/);
  assert.match(game, /const per = 15;/);
  assert.match(game, /all\.sort\(\(a, b\) => \(a\.p\.cost - b\.p\.cost\)/);
  assert.match(game, /第 \$\{page \+ 1\} \/ \$\{pages\} 页/);
  assert.doesNotMatch(game, /百策已按「政治 · 经济 · 文化/);
});

test('势力疆域填色：按最近城池归属给整片陆地染上各势力颜色，动态更新并描边', () => {
  assert.match(game, /const LAND_UV_BY_GROUP = \{/);
  for (const g of ['A:', 'suitang:', 'zhanguo:', 'yuanmingqing:']) assert.ok(game.includes(g), `land polygon group ${g}`);
  assert.match(game, /function warpGroupFor\(mapKey\)/);
  assert.match(game, /function territoryGeo\(key\)/);
  assert.match(game, /function territoryOwnerSig\(S\)/);
  assert.match(game, /function territoryCanvasFor\(S, key\)/);
  assert.match(game, /function drawTerritoryWash\(S, key, iw, ih\)/);
  assert.match(game, /drawTerritoryWash\(S, key, iw, ih\);/);
  assert.match(game, /data\[q \+ 3\] = 88;/);
  assert.match(game, /data\[q \+ 3\] = 182;/);
  assert.match(game, /if \(owner === 'q'\) return '#2f7d5c';/);
  assert.match(game, /城池与所辖疆域同色/);
});

test('大征兵：每次征兵按兵源与国库一次征召大量兵员', () => {
  assert.match(game, /function scRecruitPlan\(S\)/);
  assert.match(game, /const afford = Math\.max\(0, Math\.floor\(Math\.min\(S\.gold \/ 12, S\.food \/ 0\.8\)\)\)/);
  assert.match(game, /const want = Math\.round\(\(avail \* 0\.0025 \+ 25 \* TROOP_SCALE\) \* \(1 \+ \(S\.mod && S\.mod\.recruit/);
  assert.match(game, /const add = Math\.max\(0, Math\.min\(avail, afford, want\)\)/);
  assert.match(game, /costG: Math\.round\(add \* 12\), costF: Math\.round\(add \* 0\.8\)/);
  assert.match(game, /大征兵：\$\{rid/);
  assert.match(game, /本次 \+\$\{fmtTroops\(rPlan\.add\)\}/);
});

test('自由实时决策：无回合制、年月日流转、慢节奏 AI、唐朝敌对势力、税率调整、桥梁显形与城标防重叠', () => {
  // 实时与纪年
  assert.match(game, /function scRealtimeFrame\(G, dt\)/);
  assert.match(game, /function scRealtimeIncomeTick\(G, S\)/);
  assert.match(game, /function scAiStep\(G, S\)/);
  assert.match(game, /const RT_DAY_SEC = 1\.5;/);
  assert.match(game, /function scAdvanceOneDay\(S\)/);
  assert.match(game, /function scDateStr\(S\)/);
  assert.match(game, /scDateStr\(S\)/);
  assert.match(game, /S\.rt\.aiNext = 7 \+ Math\.random\(\) \* 5/);
  assert.equal(game.includes("'结束本回合'"), false);
  // 唐朝敌对势力
  assert.match(game, /name: '安史叛军'/);
  assert.match(game, /name: '吐蕃'/);
  assert.match(game, /hostile: \['an', 'tubo'\]/);
  assert.match(game, /relations\[fid\]\.status = 'war'/);
  assert.match(game, /收复河北、辽东与陇右/);
  // 税率调整
  assert.match(game, /key: 'tax'/);
  assert.match(game, /m\.t === 'tax'/);
  assert.match(game, /税率调整 · 当前/);
  assert.match(game, /S\.taxRate = o\.r;/);
  // 非相邻进攻按钮与路途军费
  assert.match(game, /进 攻 \$\{ct\[0\]\}/);
  assert.match(game, /点击任意敌城（不限远近）/);
  assert.match(game, /S\.attackTarget = null/);
  assert.match(game, /const marchCost = cityMarchCost\(S, m\.from, m\.to\)/);
  // 城标防重叠
  assert.match(game, /function cityLayoutFor\(mapKey\)/);
  assert.match(game, /CITY_LAYOUT_CACHE/);
  assert.match(game, /const spreadK = clamp\(\(2\.6 - cam\.dist\) \/ 0\.5, 0, 1\)/);
  // 修的桥在地图上显示
  assert.match(game, /已修桥梁显形/);
  assert.match(game, /桥 Lv\.\$\{lv\}/);
  // 银两重定
  assert.match(game, /bridge: \{ name: '修桥', cost: 120 \* SILVER_SCALE, food: 30 \* FOOD_SCALE \}/);
  assert.match(game, /costG: Math\.round\(add \* 12\), costF: Math\.round\(add \* 0\.8\)/);
});

test('游戏音频 v2：五首国风配乐、音量与曲目面板、战事音效；钢琴皮肤上传；在线自动搜谱（简谱空间/BitMidi/网页曲谱）', () => {
  const gs = fs.readFileSync(path.join(root, 'src/renderer/gaoshan.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  // ---- 游戏音频：多曲目合成、音量、曲目切换、音效 ----
  assert.match(game, /name: '盛世·长安'/);
  assert.match(game, /name: '金戈·铁马'/);
  assert.match(game, /AUDIO_CFG_KEY = 'moyun\.ca\.audioCfg\.v2'/);
  assert.match(game, /function audioDesiredTrack\(\)/);
  assert.match(game, /function audioSetTrack\(id\)/);
  assert.match(game, /function audioSetVol\(kind, v\)/);
  assert.match(game, /function audioOpenPanel\(\)/);
  assert.match(game, /m\.t === 'audio'/);
  assert.match(game, /国风音律 · 游戏音频/);
  assert.match(game, /音效试听/);
  assert.match(game, /audioPlay|audioDrum\(|audioLead\(/);
  assert.match(game, /G\.audioSetTrack = audioSetTrack/);
  assert.match(game, /G\.audioGetState = /);
  for (const sfx of ['recruit', 'policy', 'tax', 'capture', 'lost', 'heal', 'march']) assert.match(game, new RegExp("'" + sfx + "'"));
  // 菜单与大厅也能打开音频面板（滚动循环绘制 drawModal）
  assert.match(game, /if \(G\.screen === 'menu'\) \{ drawMenu\(G\.time\); if \(G\.modal\) drawModal\(G\.time\); \}/);
  // ---- 钢琴自定义皮肤上传 ----
  assert.match(gs, /pianoSkinUpload: 'moyun\.gs\.pianoSkinUpload'/);
  assert.match(gs, /function sanitizeSkinUpload\(obj\)/);
  assert.match(gs, /function uploadSkinFile\(file\)/);
  assert.match(gs, /function paletteFromImageCanvas\(cv\)/);
  assert.match(gs, /function removeUploadedSkin\(\)/);
  assert.match(gs, /function cycleUploadOpacity\(\)/);
  assert.match(gs, /id="gs-skin-file"/);
  assert.match(gs, /data-gs="skin-upload-trigger"/);
  assert.match(gs, /data-gs="skin-upload-chip"/);
  assert.match(gs, /data-gs="skin-upload-del"/);
  assert.match(gs, /data-gs="skin-upload-opacity"/);
  assert.match(gs, /gs-skin-upload-box/);
  assert.match(gs, /has-skin-bg/);
  assert.match(css, /\.gs-skin-upload-box/);
  assert.match(css, /\.gs-piano-scroll\.has-skin-bg/);
  // ---- 在线自动搜谱 ----
  assert.match(gs, /id="gs-osearch"/);
  assert.match(gs, /id="gs-osearch-input"/);
  assert.match(gs, /data-gs="osearch"/);
  assert.match(gs, /function doOnlineSearch\(query\)/);
  assert.match(gs, /function renderOnlineSearch\(\)/);
  assert.match(gs, /async function loadOnlineResult\(item, auto, opts\)/);
  assert.match(gs, /async function jpSpaceSearch\(query\)/);
  assert.match(gs, /async function bitMidiSearch\(query\)/);
  assert.match(gs, /async function bingSheetSearch\(query\)/);
  assert.match(gs, /function jpNotationToScore\(rawText, item\)/);
  assert.match(gs, /function parseMidiToScore\(bytes, item\)/);
  assert.match(gs, /function extractScoreImageUrls\(html, baseUrl\)/);
  assert.match(gs, /async function loadJpSpaceItem\(item\)/);
  assert.match(gs, /async function loadMidiItem\(item\)/);
  assert.match(gs, /async function loadWebResult\(item\)/);
  assert.match(gs, /jianpu\.space\/zh-tw\/songList/);
  assert.match(gs, /bitmidi\.com\/uploads/);
  assert.match(gs, /data-gs="osearch-pick"/);
  assert.match(gs, /gs-osearch-viewer/);
  assert.match(css, /\.gs-osearch-item/);
  assert.match(css, /\.gs-osearch-viewer-img img/);
  // ---- 代理与原生桥 ----
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/main/preload.js'), 'utf8');
  const bridge = fs.readFileSync(path.join(root, 'src/renderer/bridge.js'), 'utf8');
  const java = fs.readFileSync(path.join(root, 'platforms/android/src/com/inkverse/moyun/MainActivity.java'), 'utf8');
  assert.match(main, /handle\('sheet:fetch'/);
  assert.match(main, /SHEET_HOST_SUFFIXES/);
  assert.match(preload, /'sheet:fetch'/);
  assert.match(bridge, /sheet: \{/);
  assert.match(bridge, /androidNative\.sheetFetch/);
  assert.match(java, /public String sheetFetch\(String url, boolean binary\)/);
  assert.match(java, /isSheetHost\(/);
  assert.match(java, /sheetOpen\(/);
  const swift = fs.readFileSync(path.join(root, 'platforms/ios/MoyunLauncher/ViewController.swift'), 'utf8');
  assert.match(swift, /case "sheetFetch":/);
  assert.match(swift, /static func isSheetHost/);
  assert.match(bridge, /iosCall\('sheetFetch'/);
});

test('剧本模式：势力选择、开始游戏、保存/读取/自动存档与多势力开局', () => {
  assert.match(game, /const PLAYER_FACTION_NAMES = \{/);
  assert.match(game, /function scPlayerFactionDefaultName\(def\)/);
  assert.match(game, /function scScenarioFactions\(def\)/);
  assert.match(game, /function scFactionPreview\(def, fid\)/);
  assert.match(game, /function newScenarioState\(idx, factionId\)/);
  assert.match(game, /choice = factionId/);
  assert.match(game, /factions\.oldp = \{ name: defaultName, aggr: 0\.32 \}/);
  assert.match(game, /playerFaction: choice, playerName/);
  assert.match(game, /relations\.oldp = \{ status: 'war', score: 8, napTurns: 0 \}/);
  // 势力选择界面 + 开始游戏按钮
  assert.match(game, /function drawFactionSelect\(t\)/);
  assert.match(game, /G\.screen === 'factionSelect'/);
  assert.match(game, /选择势力 · 开始/);
  assert.match(game, /'开始游戏'/);
  assert.match(game, /已选：\$\{selCh\.name\}/);
  assert.match(game, /G\.openScenario\(idxNow, fid\)/);
  assert.match(game, /G\.openScenario = function \(i, factionId\)/);
  // 存档系统
  assert.match(game, /SCENARIO_SAVE_KEY = 'moyun\.ca\.saves\.v1'/);
  assert.match(game, /const SAVE_SLOTS = \[/);
  assert.match(game, /function serializeScenario\(S\)/);
  assert.match(game, /function saveScenarioSlot\(key, S\)/);
  assert.match(game, /function restoreScenarioFromSave\(slot\)/);
  assert.match(game, /function loadScenarioSlot\(G, key\)/);
  assert.match(game, /function saveAutoScenario\(G, S, force\)/);
  assert.match(game, /function findLatestSaveForScenario\(scenId\)/);
  assert.match(game, /function deleteScenarioSlot\(key\)/);
  assert.match(game, /S\.rt\.dayAcc -= RT_DAY_SEC; guard \+= 1;\s+const prevY = S\.date \? S\.date\.y : null;\s+scAdvanceOneDay\(S\);\s+if \(prevY != null && S\.date && S\.date\.y !== prevY\) \{ scCollectAnnualTax\(G, S\); scYearlyOfficials\(G, S\); \}\s+scMarchTickDay\(G, S\);/);
  assert.match(game, /if \(!S\.duel && S\.date && \(S\.date\.d === 1 \|\| S\.date\.d === 11 \|\| S\.date\.d === 21\)\) saveAutoScenario\(G, S\);/);
  assert.match(game, /if \(m\.t === 'save'\)/);
  assert.match(game, /剧本存档/);
  assert.match(game, /覆盖保存/);
  assert.match(game, /保存到此/);
  assert.match(game, /存 \/ 读 档/);
  assert.match(game, /继续存档/);
  assert.match(game, /saveAutoScenario\(G, S\);\s+G\.scen = null; G\.modal = null; G\.setScreen\('scenarioSelect'\);/);
  assert.match(game, /G\.scen = newScenarioState\(G\.scenIdx, S\.playerFaction \|\| 'p'\)/);
  assert.match(game, /G\.debug = \{.*saveScenarioSlot, loadScenarioSlot/s);
});

test('可玩性优化：州域征伐大战、右侧征伐页签、随机事件与战斗后自动存档', () => {
  assert.match(game, /function strongestOwnRegionId\(S\)/);
  assert.match(game, /function warSourceId\(S\)/);
  assert.match(game, /function scRegionWinChance\(S, fromId, toId\)/);
  assert.match(game, /S\.targetRegion = id; S\.selCity = null; S\.attackTarget = null; S\.tab = 'war';/);
  assert.match(game, /\['war', '征伐'\]/);
  assert.match(game, /征 伐 · 州 域 大 战/);
  assert.match(game, /G\.modal = \{ t: 'attack', from: fromId, to: r\.id, strat: null, page: 0 \}/);
  assert.match(game, /征伐 \$\{trd\.name\}/);
  assert.match(game, /G\.modal = \{ t: 'attack', from: fromId, to: S\.targetRegion, strat: null, page: 0 \}/);
  assert.match(game, /S\.targetRegion = null; S\.attackTarget = null; S\.attackPick = false;/);
  assert.match(game, /S\.warFrom = toId; S\.selected = toId;/);
  assert.match(game, /panelOpen: false,/);
  assert.match(game, /tab: 'war',/);
  assert.match(game, /if \(!S\.duel && Math\.random\(\) < 0\.34\) \{\s+const ev = pick\(EVENTS\);\s+G\.modal = \{ t: 'event', ev: ev \};/);
  assert.match(game, /saveAutoScenario\(G, S, true\)/);
  assert.match(game, /点敌域「征伐」· 点敌城攻城/);
});

test('独立 GitHub 项目：云昭·曦月热更与发布地址指向 shengtsxk/yunzhao-xiyue', () => {
  const updater = fs.readFileSync(path.join(root, 'src/main/core/updater.js'), 'utf8');
  assert.match(updater, /raw\.githubusercontent\.com\/shengtsxk\/yunzhao-xiyue\/main\/launcher\/hotfix\/latest\.json/);
  const bridge = fs.readFileSync(path.join(root, 'src/renderer/bridge.js'), 'utf8');
  assert.match(bridge, /raw\.githubusercontent\.com\/shengtsxk\/yunzhao-xiyue\/main\/launcher\/hotfix\/latest\.json/);
  const sh = fs.readFileSync(path.join(root, 'scripts/deploy-hotfix-github.sh'), 'utf8');
  assert.match(sh, /REPO="shengtsxk\/yunzhao-xiyue"/);
});

test('1.6.4 / 游戏 2.4.2：加载界面与水墨过场动画', () => {
  // 加载界面 + 过场动画
  assert.match(game, /function drawLoading\(t\)/);
  assert.match(game, /function drawTransition\(t\)/);
  assert.match(game, /function startLoading\(o\)/);
  assert.match(game, /function startTransition\(o\)/);
  assert.match(game, /txt\(ctx, '载 入 中'/);
  assert.match(game, /\$\{Math\.round\(p \* 100\)\}%/);
  assert.match(game, /正在铺开华夏舆图，检阅九百八十四城/);
  assert.match(game, /正在穿越时空…/);
  assert.match(game, /争雄 · 天下大势/);
  assert.match(game, /if \(G\.loading \|\| G\.trans\) return;/);
});

test('更新推送图标 1.6.6：标题栏提示胶囊、案头红点与已更新提示', () => {
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  assert.match(html, /id="titlebar-update"/);
  assert.match(html, /id="mh-update"/);
  assert.match(html, /class="nav-dot" data-udot/);
  assert.match(html, /class="mnav-dot" data-udot/);
  assert.match(js, /function updatePushState\(\)/);
  assert.match(js, /moyun\.updatePush/);
  assert.match(js, /function renderUpdateBadge\(\)/);
  assert.match(js, /已更新至 v\$\{push\.version\}/);
  assert.match(js, /发现新版本 v\$\{up\.result\.latestVersion\}/);
  assert.match(js, /function openUpdateFromBadge\(\)/);
  assert.match(css, /\.titlebar-update\.applying svg/);
  assert.match(css, /\.mh-update-dot/);
});

test('高山流水 1.7.0：搜索历史/收藏/最近听过、歌词折叠、独立钢琴页、乐谱导入与跟谱、全局播放条与常驻小音碟', () => {
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const gs = fs.readFileSync(path.join(root, 'src/renderer/gaoshan.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  // 搜索历史 / 收藏 / 最近听过
  assert.match(gs, /moyun\.gs\.favs/);
  assert.match(gs, /moyun\.gs\.history/);
  assert.match(gs, /moyun\.gs\.searches/);
  assert.match(gs, /function toggleFav/);
  assert.match(gs, /function pushHistory/);
  assert.match(gs, /function rememberSearch/);
  assert.match(gs, /id="gs-search-hist"/);
  assert.match(gs, /data-tab="favs"/);
  assert.match(gs, /data-tab="history"/);
  assert.match(gs, /data-tab="searches"/);
  assert.match(gs, /gs-fav-btn/);
  // 小音碟全页面常驻 + 可点击
  assert.match(html, /id="gs-float-disc"/);
  assert.doesNotMatch(gs, /GS\.floatDisc\.hidden = true/);
  assert.match(gs, /if \(fd\) fd\.hidden = false/);
  assert.match(js, /window\.InkNavigate = navigate/);
  // 全局底部正在播放条
  assert.match(html, /id="gs-nowbar"/);
  assert.match(html, /id="gs-nowbar-lyric"/);
  assert.match(gs, /function updateNowBar/);
  assert.match(gs, /MP\.nowLyric/);
  assert.match(css, /\.gs-nowbar\b/);
  assert.match(gs, /gs-nowbar-on/);
  // 独立钢琴子页 + 新增音色/节拍器/和弦
  assert.match(gs, /data-subpage="hall"/);
  assert.match(gs, /data-subpage="piano"/);
  assert.match(gs, /data-subpage="score"/);
  assert.match(gs, /data-gs="subpage"/);
  assert.match(gs, /flute:/);
  assert.match(gs, /erhu:/);
  assert.match(gs, /function toggleMetronome/);
  assert.match(gs, /function playChord/);
  assert.match(gs, /keyWidth: 42/);
  // 歌词折叠 / 自动滚动
  assert.match(gs, /id="gs-lyrics-fold"/);
  assert.match(gs, /function toggleLyricsFold/);
  assert.match(gs, /moyun\.gs\.lyricsCollapsed/);
  assert.match(css, /\.gs-lyrics-card\.collapsed \.gs-lyrics/);
  // 乐谱导入 + 按乐谱演奏（跟谱）
  assert.match(gs, /function parseJianpu/);
  assert.match(gs, /id="gs-import-panel"/);
  assert.match(gs, /id="gs-score-file"/);
  assert.match(gs, /function importScoreText/);
  assert.match(gs, /function startFollow/);
  assert.match(gs, /function followOnNote/);
  assert.match(gs, /按乐谱演奏/);
  assert.match(css, /\.gs-follow-bar/);
  assert.match(css, /\.gs-key\.next-key/);
});

test('1.7.2：首页提供关闭游戏按钮，支持跨重启恢复运行中进程并结束进程树', () => {
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main/main.js'), 'utf8');
  assert.match(app, /id="btn-stop-game"[^>]*data-action="stop-launch"/);
  assert.match(app, /stopBtn\.disabled = !running/);
  assert.match(css, /\.btn-stop-game\s*\{/);
  assert.match(main, /active-game\.json/);
  assert.match(main, /taskkill/);
  assert.match(main, /recoverActiveLaunch\(\)/);
  assert.match(main, /resolveWindowIcon\(\)/);
});

test('1.7.3：安卓后台听歌前台服务、通知栏控制与网页端桥接', () => {
  const svc = fs.readFileSync(path.join(root, 'platforms/android/src/com/inkverse/moyun/MusicService.java'), 'utf8');
  const act = fs.readFileSync(path.join(root, 'platforms/android/src/com/inkverse/moyun/MainActivity.java'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'platforms/android/AndroidManifest.xml'), 'utf8');
  const gs = fs.readFileSync(path.join(root, 'src/renderer/gaoshan.js'), 'utf8');
  assert.match(svc, /startForeground\(NOTIF_ID, n, ServiceInfo\.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK\)/);
  assert.match(svc, /setShowActionsInCompactView/);
  assert.match(svc, /setWakeMode/);
  assert.match(manifest, /\.MusicService/);
  assert.match(manifest, /FOREGROUND_SERVICE_MEDIA_PLAYBACK/);
  assert.match(manifest, /POST_NOTIFICATIONS/);
  assert.match(act, /public String bgPlay\(String url, String title, String artist\)/);
  assert.match(act, /public String bgStatus\(\)/);
  assert.match(gs, /window\.__moyunBgEvent = handleBgEvent/);
  assert.match(gs, /bgPlay\(url, song\.name \|\| '', song\.artist \|\| ''\)/);
});


test('最新迭代：删除行动力，新增州域调兵，AI 都城失陷二选一（迁都或臣服）', () => {
  assert.doesNotMatch(game, /行动点|行动力/);
  assert.match(game, /实时自由 · 无回合 · 不限行动/);
  assert.match(game, /每年正月收税 · 行军可遭伏击/);
  // 调兵
  assert.match(game, /function scMoveTroops\(G, fromId, toId, amount\)/);
  assert.match(game, /l: '练兵', s: '精兵·攻防', k: 'elite'/);
  assert.doesNotMatch(game, /l: '调兵', s: '州域调遣', k: 'troop'/);
  assert.match(game, /m\.t === 'troop'/);
  assert.match(game, /调 兵 · 州 域 增 援/);
  assert.match(game, /本次将调 \$\{fmtTroops\(amount\)\} 人/);
  assert.match(game, /function warSourceId\(S\)/);
  // 都城与失陷
  assert.match(game, /function scInitCapitalsForState\(S\)/);
  assert.match(game, /function scBestRemainingCity\(S, fid, exclude\)/);
  assert.match(game, /function scHandleCapitalLosses\(G, S\)/);
  assert.match(game, /relocateChance = clamp\(0\.30 \+ remRegs\.length \* 0\.12/);
  assert.match(game, /choice = Math\.random\(\) < relocateChance \? 'relocate' : 'surrender'/);
  assert.match(game, /举国臣服！/);
  assert.match(game, /全部疆土与 \$\{remCities\.length\} 座城池尽归我军/);
  assert.match(game, /朝廷迁往/);
  assert.match(game, /S\.capitals\[fid\] = nc/);
  assert.match(game, /state\.capitals = scInitCapitalsForState\(state\)/);
  assert.match(game, /const capEvts = scHandleCapitalLosses\(G, S\)/);
  assert.match(game, /if \(!data\.capitals \|\| typeof data\.capitals !== 'object'\) data\.capitals = scInitCapitalsForState\(data\)/);
});

test('最新迭代：攻城疆域渐染、举国臣服自西向东渐红、城市间距再放大与总览全图', () => {
  // 一、疆域渐变动画引擎
  assert.match(game, /function scPushTerrAnim\(S, items, opt\)/);
  assert.match(game, /function scRegionTerrItems\(S, ri, owner\)/);
  assert.match(game, /function scPushRegionTerrAnim\(S, ri, owner, opt\)/);
  assert.match(game, /S\.terrAnimQueue\.push\(wave\)/);
  assert.match(game, /delay: it\.delay != null \? Math\.max\(0, it\.delay\) : \(waveSpan > 0 && maxX > minX \? \(\(CITIES\[it\.i\]\[3\] - minX\) \/ \(maxX - minX\)\) \* waveSpan : 0\)/);
  assert.match(game, /function scTerrAnimTick\(G, S\)/);
  assert.match(game, /function territoryAnimCanvasFor\(S, key\)/);
  assert.match(game, /const blocked = G && \(G\.stratBanner \|\| G\.modal \|\| G\.loading \|\| G\.trans\)/);
  assert.match(game, /if \(S\.terrAnimQueue\.length && !blocked\) \{/);
  assert.match(game, /const animCv = territoryAnimCanvasFor\(S, key\);\s*\n\s*const cv = animCv \|\| territoryCanvasFor\(S, key\);/);
  assert.match(game, /const e = p \* p \* \(3 - 2 \* p\);/);
  assert.match(game, /terrAnim: \{\}, terrAnimQueue: \[\]/);
  assert.match(game, /data\.terrAnim = \{\}; data\.terrAnimQueue = \[\];/);
  // 二、触发点：攻陷州域按城波次渐染；攻陷单城该城渐染；AI 袭城渐染；举国臣服按西→东大波次
  const idxRegPush = game.indexOf('if (riT >= 0) scPushRegionTerrAnim(S, riT, sideOwner, { dur: 1.05, waveSpan: 0.32 });');
  const idxRegSync = game.indexOf('to.owner = sideOwner; to.troops = remain; to.elite = 0; scClampElite(S, fromId); scSyncRegionCities(S, toId, sideOwner);');
  assert.ok(idxRegPush > 0 && idxRegSync > idxRegPush);
  assert.match(game, /scPushTerrAnim\(S, \[\{ i: to, from: ownerTo, to: side \}\], \{ dur: 1\.3, replace: true \}\);\s*\n\s*scPushMapFx\(G, \{ type: 'capture'[^\n]*\);\s*\n\s*S\.cGar\[to\] = Math\.max\(6 \* TROOP_SCALE, Math\.round\(att - loss\)\);\s*\n\s*S\.cOwn\[to\] = side;\s*\n\s*S\.regions\[riTo\]\.elite = 0; scClampElite\(S, riFrom\);/);
  assert.ok((game.match(/scPushTerrAnim\(S,/g) || []).length >= 4);
  assert.match(game, /scPushTerrAnim\(S, \[\{ i: to, from: ownerTo, to: side \}\], \{ dur: 1\.3, replace: true \}\)/);
  assert.match(game, /oldCities\.map\(\(i\) => \(\{ i, from: fid, to: 'p' \}\)\), \{ dur: 1\.15, waveSpan: 2\.15, replace: true \}/);
  assert.match(game, /if \(a && a\.from === fid && a\.to === 'p' && !oldCities\.includes\(Number\(k\)\)\) oldCities\.push\(Number\(k\)\);/);
  assert.match(game, /scPushRegionTerrAnim\(S, REGIONS\.findIndex\(\(r\) => r\.id === hot\.id\), fid, \{ dur: 1\.05, waveSpan: 0\.3 \}\);/);
  // 三、城市间隔再放大：SEP 0.82% -> 1.65%，CAP 12%，总览即启用，陆地滑动防入海，默认收起侧栏展全图
  assert.match(game, /const SEP = 0\.022; const SEP2 = SEP \* SEP; const CAP = 0\.15; const CAP2 = CAP \* CAP;/);
  assert.match(game, /for \(let iter = 0; iter < 220; iter \+= 1\) \{/);
  assert.match(game, /const landPolys = landPolygonsUV\(mapKey\);/);
  assert.match(game, /if \(curOn && !onLand\(nx, ny \/ ASP\)\) \{/);
  assert.match(game, /const spreadK = clamp\(\(2\.6 - cam\.dist\) \/ 0\.5, 0, 1\);/);
  assert.match(game, /selCity: null, panelOpen: false,/);
});

test('最新迭代：劝农兴商限一次、百万银两与数十万大军、岁税年征、GDP 面板、行军时间与伏击', () => {
  // 一、劝农/兴商每局仅一次
  assert.match(game, /if \(!S\.onceActs\) S\.onceActs = \{ farm: false, trade: false \};/);
  assert.match(game, /if \(S\.onceActs\.farm\) \{ G\.toast\('劝农每局仅可施行一次，本局已施行过'\); return; \}/);
  assert.match(game, /if \(S\.onceActs\.trade\) \{ G\.toast\('兴商每局仅可施行一次，本局已施行过'\); return; \}/);
  assert.match(game, /S\.onceActs\.farm = true;/);
  assert.match(game, /S\.onceActs\.trade = true;/);
  assert.match(game, /每局一次·粮草/);
  assert.match(game, /每局一次·白银/);
  assert.match(game, /本局已用/);
  assert.match(game, /onceActs: \{ farm: false, trade: false \}/);
  // 二、初始银两数十万~数百万、军队数万~数十万
  assert.match(game, /const SILVER_SCALE = 1000;/);
  assert.match(game, /const FOOD_SCALE = 1000;/);
  assert.match(game, /const TROOP_SCALE = 1000;/);
  assert.match(game, /gold: Math\.round\(def\.gold \* 2 \* SILVER_SCALE\)/);
  assert.match(game, /food: Math\.round\(def\.food \* FOOD_SCALE\)/);
  assert.match(game, /troops: Math\.round\(v\[1\] \* TROOP_SCALE\)/);
  assert.match(game, /Math\.max\(12 \* TROOP_SCALE, Math\.round\(ro\.troops \* 0\.5\)\)/);
  assert.match(game, /Math\.max\(6 \* TROOP_SCALE, Math\.round\(ro\.troops \* 0\.09\)\)/);
  assert.match(game, /def\.gold \* 2 \* SILVER_SCALE/);
  // 三、每年正月自动收一次税
  assert.match(game, /function scCollectAnnualTax\(G, S\)/);
  assert.match(game, /function scNextTaxYear\(S\)/);
  assert.match(game, /if \(prevY != null && S\.date && S\.date\.y !== prevY\) \{ scCollectAnnualTax\(G, S\); scYearlyOfficials\(G, S\); \}/);
  assert.match(game, /岁赋入库 · \$\{year < 0/);
  assert.match(game, /年税·可调/);
  assert.match(game, /每年正月岁首自动征收一次/);
  const incBlock = game.slice(game.indexOf('function scRealtimeIncomeTick(G, S)'), game.indexOf('function scRealtimeFrame(G, dt)'));
  assert.doesNotMatch(incBlock, /scTaxIncome\(S\)/);
  assert.match(incBlock, /const incG = Math\.round\(\(\(S\.mod\.goldTurn \|\| 0\) \* SILVER_SCALE\) \/ 10\);/);
  // 四、国民生产总值面板
  assert.match(game, /function scGDP\(S\)/);
  assert.match(game, /const agri = Math\.round\(c\.pop \* 0\.0068/);
  assert.match(game, /const craft = Math\.round\(c\.pop \* 0\.0027/);
  assert.match(game, /const commerce = Math\.round\(c\.pop \* 0\.0022/);
  assert.match(game, /m\.t === 'gdp'/);
  assert.match(game, /国 民 生 产 总 值/);
  assert.match(game, /l: '国民生产总值'/);
  assert.match(game, /gdp: g\.total/);
  // 五、行军时间：发兵先建行军队伍、按日推进、抵达才决战；AI 同样行军
  assert.match(game, /function scMarchDays\(dist, fromReg, speedMul\)/);
  assert.match(game, /function scStartRegionMarch\(G, S, side, fromId, toId, opt\)/);
  assert.match(game, /function scStartCityMarch\(G, S, side, fromCity, toCity, opt\)/);
  assert.match(game, /function scMarchTickDay\(G, S\)/);
  assert.match(game, /function scResolveMarch\(G, S, m\)/);
  assert.match(game, /function scResolveRegionMarch\(G, S, m\)/);
  assert.match(game, /function scResolveCityMarch\(G, S, m\)/);
  assert.match(game, /daysLeft: days, delayDays: 0/);
  assert.match(game, /const days = scMarchDays\(dist, from, sneak \? 1\.5 : 1\);/);
  assert.match(game, /scMarchTickDay\(G, S\);/);
  // 玩家区域/城市出征改为开拔行军，不再即时结算
  const idxPA = game.indexOf('function scPlayerAttack(G, fromId, toId, stratId, opt) {');
  const paBlock = game.slice(idxPA, idxPA + 2600);
  assert.match(paBlock, /scStartRegionMarch\(G, S, 'p', fromId, toId/);
  assert.match(game, /行军约 \$\{m\.totalDays\} 日/);
  assert.doesNotMatch(paBlock, /const res = scResolveAttack/);
  const idxCA = game.indexOf('function scCityAttack(G, from, to, stratId, troops, opt) {');
  const caBlock = game.slice(idxCA, idxCA + 3600);
  assert.match(caBlock, /scStartCityMarch\(G, S, 'p', from, to/);
  assert.match(game, /行军约 \$\{m\.totalDays\} 日/);
  assert.doesNotMatch(caBlock, /S\.cOwn\[to\] = 'p'/);
  // AI 实时进攻也走行军
  const idxAi = game.indexOf('function scAiStep(G, S) {');
  const aiBlock = game.slice(idxAi, game.indexOf('function scSpendAP(G, n)', idxAi));
  assert.match(aiBlock, /scStartRegionMarch\(G, S, fid, from\.id, toId/);
  assert.match(aiBlock, /scStartCityMarch\(G, S, fid, fromC, toC/);
  assert.doesNotMatch(aiBlock, /scResolveAttack\(S, from\.id/);
  // 六、行军可被伏击：自动伏击 + 玩家设伏 + 行军面板 + 地图标记
  assert.match(game, /function scMarchAmbushRisk\(S, m\)/);
  assert.match(game, /function scTryAutoAmbush\(G, S, m\)/);
  assert.match(game, /function scPlayerAmbush\(G, id\)/);
  assert.match(game, /行军遭伏击/);
  assert.match(game, /半道设伏/);
  assert.match(game, /function scAmbushCost\(\) \{ return 30 \* SILVER_SCALE; \}/);
  assert.match(game, /m\.t === 'marches'/);
  assert.match(game, /行 军 队 列/);
  assert.match(game, /设 伏/);
  assert.match(game, /function drawMarchOverlays\(t, S, anchors\)/);
  assert.match(game, /function drawMarchPill\(S\)/);
  assert.match(game, /伏击风险/);
  assert.match(game, /行军可遭伏击/);
  // 七、存档迁移与持久化
  assert.match(game, /data\.onceActs = Object\.assign\(\{ farm: false, trade: false \}, data\.onceActs \|\| \{\}\);/);
  assert.match(game, /data\.marches = Array\.isArray\(data\.marches\) \? data\.marches : \[\];/);
  assert.match(game, /const ECON_VER = 2;/);
  assert.match(game, /if \(!data\.econV\) \{/);
});

test('1.8.0 正式服：开启检查更新与热更新，曦月殿开放可玩', () => {
  const ch = fs.readFileSync(path.join(root, 'src/renderer/channel.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const boot = fs.readFileSync(path.join(root, 'bootstrap.js'), 'utf8');
  const act = fs.readFileSync(path.join(root, 'platforms/android/src/com/inkverse/moyun/MainActivity.java'), 'utf8');
  const bs = fs.readFileSync(path.join(root, 'scripts/build-desktop.js'), 'utf8');
  const bas = fs.readFileSync(path.join(root, 'scripts/build-android.sh'), 'utf8');
  assert.match(ch, /trial:\s*false/);
  assert.match(ch, /label:\s*'正式服'/);
  assert.match(ch, /updatesEnabled:\s*true/);
  assert.match(html, /<script src="channel\.js"><\/script>/);
  assert.doesNotMatch(html, /<b>敬请期待<\/b>|<span>敬请期待<\/span>/);
  assert.match(html, /<b>曦月殿<\/b>/);
  assert.match(app, /const IS_TRIAL = Boolean\(CHANNEL\.trial\)/);
  assert.match(app, /if \(IS_TRIAL\) return null;/);
  assert.match(app, /if \(!IS_TRIAL\) setTimeout\(\(\) => \{ autoCheckUpdates\(\); \}, 1800\);/);
  assert.match(app, /if \(IS_TRIAL\) \{ toast\(`\$\{CHANNEL_LABEL\}不检查、不推送更新`\); return; \}/);
  assert.match(app, /data-action="xiyue-play">\$\{icon\('play'\)\}进入曦月殿 · 开始游玩/);
  assert.match(app, /case 'xiyue-close-game'/);
  assert.match(boot, /if \(isTrialBuild\(appRoot\)\) return \{ \.\.\.result, reason: 'trial' \};/);
  assert.match(act, /private boolean isTrialBuild\(\)/);
  assert.match(act, /if \(isTrialBuild\(\)\) return null;/);
  assert.match(bs, /if \(TRIAL\) await fsp\.writeFile\(path\.join\(appDir, 'trial\.flag'\)/);
  assert.match(bas, /assets\/trial\.flag/);
});

test('最新迭代：城市调兵（任意城互调）、任意城出兵与可调出战兵力、政策/城市/调兵动画、面册丝滑收起', () => {
  // 一、城市调兵：任意己方城池之间即时调兵、留 1000 守军、动效/日志/自动存档
  assert.match(game, /function scMoveCityTroops\(G, fromCity, toCity, amount\)/);
  assert.match(game, /const maxMove = Math\.max\(0, Math\.floor\(\(S\.cGar\[fromCity\] \|\| 0\) - TROOP_SCALE\)\);/);
  assert.match(game, /S\.cGar\[fromCity\] -= amt; S\.cGar\[toCity\] = Math\.round\(\(S\.cGar\[toCity\] \|\| 0\) \+ amt\);/);
  assert.match(game, /const amt = Math\.max\(1, Math\.min\(maxMove, Math\.round\(Number\(amount\) \|\| 0\)\)\);/);
  assert.match(game, /scPushMapFx\(G, \{ type: 'move', fromCity, toCity, dur: 1\.4, color: '#3d6b5c' \}\);/);
  assert.match(game, /scPushMapFx\(G, \{ type: 'ripple', city: toCity, dur: 1\.2, color: '#d8b46a' \}\);/);
  // 二、调兵弹窗与任意城池选择器
  assert.match(game, /function scOpenCityMoveModal\(G, toCity\)/);
  assert.match(game, /btn\(ctx, \{ x: ex \+ 102, y: ey, w: 96, h: 60 \}, '练 兵'/);
  assert.match(game, /m\.t === 'cityMove'/);
  assert.match(game, /m\.t === 'cityPick'/);
  assert.match(game, /mode: 'moveSrc'/);
  assert.match(game, /mode: 'attackFrom'/);
  assert.match(game, /mode: 'regionAttackFrom'/);
  assert.match(game, /const PER = 36; const pages = Math\.max\(1, Math\.ceil\(cands\.length \/ PER\)\);/);
  assert.match(game, /filters\.forEach\(\(ft, i\) => \{/);
  assert.match(game, /p\.fromCity = it\.i; p\.from = REGIONS\[CITIES\[it\.i\]\[2\]\]\.id; p\.ratio = 0\.68;/);
  // 三、任意城池兵源出兵（州域行军支持 fromCity / troops）
  assert.match(game, /function scPlayerAttack\(G, fromId, toId, stratId, opt\)/);
  assert.match(game, /if \(fromCity != null\) \{\s*\n\s*if \(scCityOwner\(S, fromCity\) !== side\) return null;/);
  assert.match(game, /troops: attTroops, fromCity,/);
  assert.match(game, /if \(m\.fromCity != null && scCityOwner\(S, m\.fromCity\) === m\.side\) \{ S\.cGar\[m\.fromCity\] = \(S\.cGar\[m\.fromCity\] \|\| 0\) \+ back; return back; \}/);
  assert.match(game, /选择出兵城/);
  assert.match(game, /用州域兵/);
  // 四、进攻弹窗可调出战兵力：滑条十段 + ±5% + 快捷比例 + 更换兵源
  assert.match(game, /function scAttackAmount\(gar, ratio\)/);
  assert.match(game, /btn\(ctx, \{ x: 846, y: 112, w: 140, h: 28 \}, '更换出征城'/);
  assert.match(game, /btn\(ctx, \{ x: 854, y: 112, w: 132, h: 28 \}, '选择出兵城'/);
  assert.match(game, /for \(let k = 1; k <= 10; k \+= 1\) \{\s*\n\s*const segX = bx \+ \(k - 1\) \* \(bw \/ 10\);\s*\n\s*G\.hot\(segX, by3 - 6, bw \/ 10, bh \+ 12, \(\) => \{ m\.ratio = k === 10 \? 1 : k \/ 10; \}\);/);
  assert.match(game, /m\.ratio = clamp\(ratio - 0\.05, 0\.05, 1\);/);
  assert.match(game, /m\.ratio = clamp\(ratio \+ 0\.05, 0\.05, 1\);/);
  assert.match(game, /const presets = \[\['25%', 0\.25\], \['50%', 0\.5\], \['70%', 0\.7\], \['90%', 0\.9\], \['最大', 1\]\];/);
  assert.match(game, /scCityAttack\(G, m\.from, m\.to, m\.strat, att, \{ pincer: !!m\.pincer, extra: m\.extra \}\)/);
  assert.match(game, /scPlayerAttack\(G, m\.from, m\.to, m\.strat, \{ fromCity: srcCity, troops: att, pincer: !!m\.pincer \}\)/);
  // 五、城市/政策/调兵动画
  assert.match(game, /function scPushMapFx\(G, fx\)/);
  assert.match(game, /function drawMapFx\(t, S, anchors\)/);
  assert.match(game, /function drawPolicyFx\(t\)/);
  assert.match(game, /G\.policyFx = \{\s*\n\s*t0: G\.time \|\| 0, dur: 3\.0,/);
  assert.match(game, /drawPolicyFx\(G\.time\);/);
  assert.match(game, /drawMapFx\(t, S, anchors\);/);
  assert.match(game, /type: 'region'/);
  assert.match(game, /type: 'capture'/);
  assert.match(game, /const capPulse = 0\.5 \+ 0\.5 \* Math\.sin\(t \* 3\.4 \+ ci \* 0\.71\);/);
  assert.match(game, /ctx\.lineDashOffset = -t \* 9;/);
  assert.match(game, /选中城池呼吸扩散环/);
  assert.match(game, /新 政 颁 行/);
  assert.match(game, /G\.mapFx = \[\]; G\.policyFx = null;/);
  // 六、右侧面板丝滑收起/展开 + 热区随动
  assert.match(game, /const hox = G\._hotOffsetX \|\| 0; const hoy = G\._hotOffsetY \|\| 0;/);
  assert.match(game, /const pkRaw = clamp\(S\.panelAnim != null \? S\.panelAnim : \(S\.panelOpen === false \? 0 : 1\), 0, 1\);/);
  assert.match(game, /const pk = pkRaw \* pkRaw \* \(3 - 2 \* pkRaw\);/);
  assert.match(game, /const slideX = \(1 - pk\) \* \(PW \+ 30\);/);
  assert.match(game, /G\._hotOffsetX = \(G\._hotOffsetX \|\| 0\) \+ slideX;/);
  assert.match(game, /SP\.panelAnim \+= \(pTarget - SP\.panelAnim\) \* pStep;/);
  assert.match(game, /const pStep = 1 - Math\.exp\(-uiDt \* 15\);/);
  assert.match(game, /const tabA = clamp\(1 - pk \* 1\.35, 0, 1\);/);
});

test('最新迭代：修复选中城离屏崩 UI、城市设伏、都护府与武将系统', () => {
  // 一、修复：选中的我方城池离屏、敌城目标仍在屏内时，远距奔袭虚线不再空引用导致整帧中断
  assert.match(game, /if \(atkIdx >= 0 && ca\[atkIdx\] && ca\[sel\] && scCityOwner\(S, atkIdx\) !== 'p'\) \{\s*\n\s*const sa = ca\[sel\]; const ta = ca\[atkIdx\];/);
  // 二、城市设伏：状态/逻辑/显示/触发/清理
  assert.match(game, /protectorates: \{\}, cityAmbushes: \{\}, generals: \[\], generalPool: \[\],/);
  assert.match(game, /function scSetCityAmbush\(G, cityIdx\)/);
  assert.match(game, /function scTryCityAmbush\(G, S, m\)/);
  assert.match(game, /S\.cityAmbushes\[cityIdx\] = \{ baseChance, at: scDateStr\(S\) \};/);
  assert.match(game, /scTryCityAmbush\(G, S, m\);/);
  assert.match(game, /delete S\.cityAmbushes\[ci\];/);
  assert.match(game, /btn\(ctx, \{ x: ex \+ 134, y: ey, w: 64, h: 60 \}, hasAmb \? '已设伏' : '设 伏'/);
  assert.match(game, /scSetCityAmbush\(G, S\.selCity\);/);
  assert.match(game, /城市设伏标记：城头紫色「伏」字令旗，呼吸闪烁/);
  assert.match(game, /const bx = a\.x \+ Math\.max\(sz \* 0\.8, 14\) \+ 10; const by = a\.y - sz \* 0\.45;/);
  assert.match(game, /if \(S\.cityAmbushes\) for \(const ci of ids\) delete S\.cityAmbushes\[ci\];/);
  assert.match(game, /伏击成功！\$\{fac\}行军至\$\{cname\}城下中伏/);
  // 三、都护府：设立条件/费用/效果/地图匾额/存档
  assert.match(game, /function scProtectorateCost\(\) \{ return 60 \* 10 \* SILVER_SCALE; \}/);
  assert.match(game, /function scProtectorateDef\(S, rid\)/);
  assert.match(game, /function scIsBorderRegion\(S, rid\)/);
  assert.match(game, /function scFoundedProtectorate\(G, rid\)/);
  assert.match(game, /都护府须设于与敌接壤的边域州府/);
  assert.match(game, /S\.protectorates\[rid\] = \{ founded: scDateStr\(S\) \};/);
  assert.match(game, /if \(S\.protectorates && S\.protectorates\[rid\] && S\.regions\[rid\] && S\.regions\[rid\]\.owner === 'p'\) b \+= 0\.15;/);
  assert.match(game, /if \(defOwner === 'p'\) defBonus \*= 1 \+ scProtectorateDef\(S, toId\) \+ scGeneralRegionBonus\(S, toId\)\.def \+ \(scOfficialEffects\(S\)\.defMul \|\| 0\);/);
  assert.match(game, /if \(ownerTo === 'p'\) defMul \*= 1 \+ scProtectorateDef\(S, REGIONS\[riTo\]\.id\) \+ scGeneralCityBonus\(S, to\)\.def \+ \(scOfficialEffects\(S\)\.defMul \|\| 0\);/);
  assert.match(game, /S\.prestige = clamp\(S\.prestige \+ \(S\.mod\.prestigeTurn \+ \(offFx\.prestigeTurn \|\| 0\) \+ \(facFx\.prestigeTurn \|\| 0\) \+ nProt \+ \(S\.influence > 70 \? 1 : 0\)\) \/ 10, 0, 100\);/);
  assert.match(game, /都护府匾额：金褐描边题签 \+ 都护姓名/);
  assert.match(game, /btn\(ctx, \{ x: ex, y: ey, w: 96, h: 60 \}, '都护府'/);
  assert.match(game, /m\.t === 'protectorate'/);
  assert.match(game, /if \(!data\.protectorates \|\| typeof data\.protectorates !== 'object'\) data\.protectorates = \{\};/);
  // 四、武将：名册/初始/招揽/委任/加成/界面/存档
  assert.match(game, /const GENERAL_TRAITS = \{/);
  assert.match(game, /const GENERAL_ROSTER = \{/);
  assert.match(game, /tang: \[[\s\S]*?name: '李靖'[\s\S]*?name: '郭子仪'/);
  assert.match(game, /function scRosterForState\(S\)/);
  assert.match(game, /function scNormalizeGeneralState\(data\)/);
  assert.match(game, /scNormalizeGeneralState\(state\);/);
  assert.match(game, /function scGeneralPostBonus\(S, post\)/);
  assert.match(game, /function scGeneralCityBonus\(S, cityIdx\)/);
  assert.match(game, /function scGeneralRegionBonus\(S, rid\)/);
  assert.match(game, /function scRecruitGeneral\(G, gid\)/);
  assert.match(game, /function scAssignGeneral\(S, gid, type, id\)/);
  assert.match(game, /if \(side === 'p'\) atkMul \*= 1 \+ scGeneralCityBonus\(S, from\)\.atk \+ \(scOfficialEffects\(S\)\.atkMul \|\| 0\) \+ \(scFactionEffects\(S\)\.atkMul \|\| 0\);/);
  assert.match(game, /if \(isPlayer\) atkBonus \*= 1 \+ scGeneralRegionBonus\(S, fromId\)\.atk \+ \(scOfficialEffects\(S\)\.atkMul \|\| 0\) \+ \(scFactionEffects\(S\)\.atkMul \|\| 0\);/);
  assert.match(game, /atkMul \*= 1 \+ scGeneralCityBonus\(S, m\.from\)\.atk \+ \(scOfficialEffects\(S\)\.atkMul \|\| 0\) \+ \(scFactionEffects\(S\)\.atkMul \|\| 0\);/);
  assert.match(game, /attP \*= 1 \+ \(srcCity != null \? scGeneralCityBonus\(S, srcCity\)\.atk : scGeneralRegionBonus\(S, m\.from\)\.atk\) \+ \(scOfficialEffects\(S\)\.atkMul \|\| 0\) \+ \(scFactionEffects\(S\)\.atkMul \|\| 0\);/);
  assert.match(game, /m\.t === 'generals'/);
  assert.match(game, /武 将 府/);
  assert.match(game, /m\.t === 'genRegionPick'/);
  assert.match(game, /mode: 'genCity'/);
  assert.match(game, /const isGenCity = m\.mode === 'genCity';/);
  assert.match(game, /if \(isGenCity\) \{\n\s+genPick = Array\.isArray\(S\.generals\) \? S\.generals\.find\(\(g\) => g\.gid === m\.genGid\) : null;/);
  assert.match(game, /if \(scAssignGeneral\(S, m\.genGid, 'city', it\.i\)\)/);
  assert.match(game, /scNormalizeGeneralState\(data\);/);
  assert.match(game, /l: '将', small: false, fn: \(\) => \{ G\.modal = \{ t: 'generals', page: 0, rpage: 0 \}; \}/);
  assert.match(game, /const y = 248 \+ i \* 40; const sz = 38;/);
  assert.match(game, /else if \(g\.post && g\.post\.type === 'region'\) mg\.post = \{ type: 'region', id: String\(g\.post\.id\) \};/);
  assert.match(game, /都护 · \$\{rg \? rg\.name : '\?'\}/);
  assert.match(game, /scSetCityAmbush, scTryCityAmbush, scFoundedProtectorate, scProtectorateCost, scProtectorateDef, scIsBorderRegion, scAssignGeneral, scRecruitGeneral, scGeneralCityBonus, scGeneralRegionBonus, scGeneralCost/);
});

test('最新迭代 2027-01：威望与军队、六部归国家折叠、官员派别官位寿命抄家、汉末三国、偷袭上限、对战画面、三路设围/前后夹击、俘虏、天灾案件、势力题字、山脉与军心全民皆兵', () => {
  // 一、威望值与当前军队人数（州域驻军 + 城池守军）
  assert.match(game, /function scGrandTroops\(S\)/);
  assert.match(game, /S\.cGar\[i\] \|\| 0/);
  assert.match(game, /l: '威望'/);
  assert.match(game, /l: '军队', v: fmtTroops\(st\.grandTroops != null \? st\.grandTroops : st\.troops\)/);
  // 二、所有面板收入「国家」，点击栏目平滑展开（政策/经济/科技/军事/外交/政治）
  assert.match(game, /l: '国家', s: '政策·经济·军事', k: 'country'/);
  assert.match(game, /m\.t === 'country'/);
  assert.match(game, /m\._openAnim = clamp\(\(m\._openAnim \|\| 0\) \+ \(target - \(m\._openAnim \|\| 0\)\) \* \(1 - Math\.exp\(-dt \* 7\.2\)\), 0, 1\)/);
  for (const s of ["id: 'policy', name: '政策'", "id: 'economy', name: '经济'", "id: 'tech', name: '科技'", "id: 'military', name: '军事'", "id: 'diplo', name: '外交'", "id: 'politics', name: '政治'"]) assert.ok(game.includes(s), s);
  assert.match(game, /scDrawCountryModal\(m, cx\)/);
  assert.match(game, /政策 \/ 经济 \/ 科技 \/ 军事 \/ 外交 \/ 政治 尽归「国家」一册/);
  // 三、政治：大臣派别、7 官职任免、抄家、官员寿命与死亡、诸葛亮只在丞相生效
  assert.match(game, /const OFFICE_ORDER = \['chancellor', 'taiwei', 'yushidafu', 'dasinong', 'dahonglu', 'taichang', 'tingwei'\]/);
  for (const f of ['清流', '革新', '守旧', '军功']) assert.ok(game.includes(f), f);
  assert.match(game, /id: 'of_zhugeliang', name: '诸葛亮', age: 42, lifespan: 54, faction: 'qingliu', office: 'chancellor', wealth: 3, fx: \{ zhugeReform: 1, incomeMul: 0\.20, atkMul: 0\.20, moraleAdd: 10 \}/);
  assert.match(game, /desc: '任丞相时5年内将腐败降至10，之后永久小于10；收入\+20%；攻击力\+20%；民心\+10'/);
  assert.match(game, /if \(o\.office === oid && o\.fx\)/);
  assert.match(game, /function scOfficialEffects\(S\)/);
  assert.match(game, /function scAssignOfficial\(G, officeId, oid\)/);
  assert.match(game, /function scConfiscateOfficial\(G, oid\)/);
  assert.match(game, /function scYearlyOfficials\(G, S\)/);
  assert.match(game, /o\.alive = false; o\.deadReason = '病逝'/);
  assert.match(game, /m\.t === 'officials'/);
  assert.match(game, /m\.t === 'officePick'/);
  assert.match(game, /授 官/);
  assert.match(game, /抄 家/);
  assert.match(game, /官员任免 · 百官列传/);
  // 四、分支剧本「汉末三国」排在汉后，作为汉室分支
  assert.match(game, /id: 'sanguo', dyn: '汉', title: '汉末三国'/);
  assert.match(game, /branchOf: 'han', tag: '汉末分支'/);
  assert.match(game, /function scScenarioOrder\(\)/);
  assert.match(game, /汉室分支剧本/);
  // 五、偷袭：遇伏击率 -50%、行军速度 +50%、上限 5 万
  assert.match(game, /const SNEAK_MAX_TROOPS = 50 \* TROOP_SCALE;/);
  assert.match(game, /id: 'surprise', name: '偷袭'.*?sneak: true, maxTroops: 50 \* TROOP_SCALE/);
  assert.match(game, /遭伏击率 -50%，行军速度 \+50%，军队规模上限 5 万/);
  assert.match(game, /if \(m\.opts && m\.opts\.surprise\) risk \*= 0\.5;/);
  assert.match(game, /scMarchDays\(dist, from, sneak \? 1\.5 : 1\)/);
  assert.match(game, /偷袭军队规模上限 \$\{fmtTroops\(SNEAK_MAX_TROOPS\)\}（5 万）/);
  assert.match(game, /偷袭上限5万/);
  // 六、对战画面（仿无悔华夏全屏演出）+ 抵达先演后结
  assert.match(game, /function scStartNextBattle\(G\)/);
  assert.match(game, /function scQueueBattle\(G, S, m\)/);
  assert.match(game, /function drawBattleScene\(t\)/);
  assert.match(game, /if \(G\.battleAnim\) drawBattleScene\(G\.time\);/);
  assert.match(game, /if \(!S\.duel && !G\._skipBattleAnim && scInvolvesPlayer\(S, m\)\) \{ scQueueBattle\(G, S, m\); continue; \}/);
  assert.match(game, /const cx = W \/ 2;\s*\n\s*const p = clamp\(\(b\.t \|\| 0\) \/ \(b\.dur \|\| 2\.8\), 0, 1\);/);
  assert.match(game, /短兵鏖战/);
  assert.match(game, /两军列阵/);
  assert.match(game, /attName: scBattleSideName\(S, side\), defName: scBattleSideName\(S, defOwner\)/);
  // 七、三路设围 + 前后夹击
  assert.match(game, /function scEncircleCost\(\) \{ return 90 \* SILVER_SCALE; \}/);
  assert.match(game, /function scPlayerEncircle\(G, id\)/);
  assert.match(game, /三路设围需至少据有三处州域，方可合围/);
  assert.match(game, /折损 \$\{fmtTroops\(loss\)\} 人，延误 \$\{delay\} 日/);
  assert.match(game, /function scFindPincerPartner\(S, fromId, toId, mode\)/);
  assert.match(game, /m\.pincer = \{ kind: 'region', id: pp\.id, troops: take \}/);
  assert.match(game, /m\.pincer = \{ kind: 'city', id: pp\.id, troops: take \}/);
  assert.match(game, /if \(opts\.pincer\) atkBonus \*= 1\.15;/);
  assert.match(game, /btn\(ctx, \{ x: 620, y: 456, w: 170, h: 28 \}, pInfoA \? \(m\.pincer \? '前后夹击 ✓' : '前后夹击'\)/);
  assert.match(game, /btn\(ctx, \{ x: 864, y: y \+ 36, w: 104, h: 24 \}, '三路设围'/);
  assert.match(game, /scPlayerEncircle\(G, mc\.id\)/);
  // 八、俘虏功能与攻陷掠获
  assert.match(game, /function scAddPrisoners\(S, n\)/);
  assert.match(game, /function scRecruitPrisoners\(G\)/);
  assert.match(game, /function scRansomPrisoners\(G\)/);
  assert.match(game, /function scReleasePrisoners\(G\)/);
  assert.match(game, /function scLootCity\(S, ci, defGar\)/);
  assert.match(game, /function scLootRegion\(S, rid, defTroops\)/);
  assert.match(game, /掠获：白银 \$\{fmtSilver\(loot\.silver\)\} · 粮草 \$\{fmtFood\(loot\.food\)\} · 俘虏 \$\{fmtTroops\(loot\.prisoners\)\} 人/);
  assert.match(game, /俘虏处置/);
  // 九、天灾人祸与案件审理
  assert.match(game, /const CALAMITY_TEMPLATES = \[/);
  assert.match(game, /const CASE_TEMPLATES = \[/);
  assert.match(game, /function scTriggerCalamity\(G, S\)/);
  assert.match(game, /function scResolveCalamity\(G, relieve\)/);
  assert.match(game, /function scCanRelieveCalamity\(S, cal\)/);
  assert.match(game, /function scSpawnCase\(G, S, force\)/);
  assert.match(game, /function scApplyCaseOption\(G, caseId, idx\)/);
  assert.match(game, /m\.t === 'calamity'/);
  assert.match(game, /m\.t === 'court'/);
  assert.match(game, /案 件 审 理/);
  assert.match(game, /开仓赈灾/);
  assert.match(game, /scSpawnCase\(G, S\)/);
  assert.match(game, /scTriggerCalamity\(G, S\)/);
  // 十、地图显示势力名称 + 城市再隔开
  assert.match(game, /势力名称：按各势力所辖州域的重心在地图上题写势力大名（宣纸描边 \+ 势力色）/);
  assert.match(game, /ctx\.lineWidth = 5\.2; ctx\.lineJoin = 'round'; ctx\.strokeStyle = 'rgba\(250,244,230,\.92\)'; ctx\.strokeText\(fname, bx, by\);/);
  assert.match(game, /const SEP = 0\.022; const SEP2 = SEP \* SEP; const CAP = 0\.15; const CAP2 = CAP \* CAP;/);
  assert.match(game, /for \(let iter = 0; iter < 220; iter \+= 1\) \{/);
  // 十一、越过山脉损兵 + 行军提速
  assert.match(game, /const MOUNTAIN_CROSSINGS = \[/);
  for (const s of ['秦岭栈道', '岷山', '陇山', '崤山', '太行山', '巫山', '南岭', '武夷山', '燕山']) assert.ok(game.includes(s), s);
  assert.match(game, /function scMountainCross\(fromId, toId\)/);
  assert.match(game, /mountainLoss/);
  assert.match(game, /翻山损兵/);
  assert.match(game, /\$\{mc\.mountainLoss \? ' · 翻山损兵 ' \+ fmtTroops\(mc\.mountainLoss\) : ''\}/);
  // 十二、军心与逃兵、全民皆兵政策
  assert.match(game, /function scMonthlyDesertion\(G, S\)/);
  assert.match(game, /const rate = clamp\(\(50 - am\) \* 0\.0009, 0, 0\.06\);/);
  assert.match(game, /S\.armyMorale/);
  assert.match(game, /军心低落：每月约逃兵/);
  assert.match(game, /P\('mil', '全民皆兵', 320, '举国皆兵、众志成城：征兵 \+50%，军心 \+8，攻击 \+5%，民心 -3', \{ recruit: 0\.5, armyMorale: 8, atk: 0\.05, morale: -3 \}\)/);
  assert.match(game, /if \(e\.armyMorale\) S\.armyMorale = clamp\(\(Number\(S\.armyMorale\) \|\| 0\) \+ e\.armyMorale, 0, 100\);/);
});

test('2027-01 安史之乱分支：合理历史事件链按序触发、可玩安西都护府、可称帝', () => {
  // 一、分支剧本定义：挂在唐下、排在唐后，且保持 SCENARIOS 下标稳定（追加在末尾）
  assert.match(game, /id: 'anshi', dyn: '唐', title: '安史之乱', year: '公元 755 年', startDate: \{ y: 755, m: 12, d: 12 \}/);
  assert.match(game, /branchOf: 'tang', branchLabel: '唐室分支剧本', tag: '安史分支'/);
  assert.match(game, /canProclaimEmperor: true/);
  assert.match(game, /anshi: '大唐'/);
  assert.match(game, /anshi: 'suitang'/);
  assert.match(game, /anshi: \[\{ city: '西安', label: '长安' \}, \{ city: '北京', label: '范阳' \}, \{ city: '库车', label: '龟兹' \}\]/);
  // 排卷：通用 branchOf 紧跟对应本朝
  assert.match(game, /const rest = SCENARIOS\.map\(\(s, i\) => \(\{ s, i \}\)\)\.filter\(\(x\) => !x\.s\.branchOf\);/);
  assert.match(game, /while \(at < rest\.length && rest\[at\]\.s\.branchOf === s\.branchOf\) at \+= 1;/);
  assert.match(game, /分支剧本 · 安史之乱（置于数组末尾以保持既有存档下标稳定/);
  // 二、势力：唐、安史叛军、可玩的安西都护府（loyal 标记 + 角色/主事）
  assert.match(game, /an: \{ name: '安史叛军', aggr: 0\.62, ruler: '安禄山', role: '敌对割据' \}/);
  assert.match(game, /anxi: \{ name: '安西都护府', aggr: 0\.24, ruler: '封常清', role: '边防守府', loyal: true \}/);
  assert.match(game, /loyal: !!f\.loyal/);
  assert.match(game, /if \(f && f\.loyal && relations\[fid\] && relations\[fid\]\.status !== 'war'\) relations\[fid\] = \{ status: 'ally', score: 72, napTurns: 99 \};/);
  assert.match(game, /relations\.oldp = \{ status: 'ally', score: 72, napTurns: 99 \};/);
  assert.match(game, /if \(f && f\.loyal && fid !== choice && relations\[fid\]\) relations\[fid\] = \{ status: 'war', score: 10, napTurns: 0 \};/);
  assert.match(game, /忠诚藩屏|忠唐藩屏/);
  assert.match(game, /与【\$\{defaultName\}】结盟 · 共讨叛逆/);
  assert.match(game, /藩屏势力【\$\{selCh\.name\}】/);
  // 盟军 AI：玩家选安西都护府时，大唐 AI 主动讨伐安史叛军而不打盟友
  assert.match(game, /const loyalTangAlly = !!\(S\.def && S\.def\.id === 'anshi' && fid === 'oldp' && S\.playerFaction === 'anxi'\);/);
  assert.match(game, /if \(loyalTangAlly\) return o === 'an';/);
  assert.match(game, /if \(loyalTangAlly\) return;\s*\n\s*\/\/ 小股袭城/);
  // 三、事件链：7 回，日期严格递增、按 eventIdx 顺序触发
  const blockStart = game.indexOf("id: 'anshi', dyn: '唐'");
  const blockEnd = game.indexOf('const EVENTS = [', blockStart);
  const block = game.slice(blockStart, blockEnd);
  const dates = [...block.matchAll(/date: '([0-9]{3,4}-[0-9]{2}-[0-9]{2})'/g)].map((m) => m[1]);
  assert.equal(dates.length, 7, '安史之乱应有 7 回顺序事件');
  for (let i = 1; i < dates.length; i += 1) assert.ok(dates[i] > dates[i - 1], `事件日期须递增：${dates[i - 1]} < ${dates[i]}`);
  assert.match(block, /title: '范阳起兵'/);
  assert.match(block, /title: '东京陷落'/);
  assert.match(block, /title: '安禄山称帝'/);
  assert.match(block, /title: '潼关失守 · 马嵬驿'/);
  assert.match(block, /title: '灵武即位'/);
  assert.match(block, /title: '安禄山被弑'/);
  assert.match(block, /title: '回纥助唐 · 两京光复'/);
  assert.match(game, /function scScenarioEventTick\(G, S\)/);
  assert.match(game, /if \(S\.eventIdx >= list\.length\) return false;/);
  assert.match(game, /if \(!scEventDateReached\(S\.date, ev\.date\)\) return false;/);
  assert.match(game, /S\.eventIdx \+= 1;/);
  assert.match(game, /G\.modal = \{ t: 'scenarioEvent', evId: ev\.id, seq: S\.eventIdx, total: list\.length/);
  assert.match(game, /if \(!S\.duel && scScenarioEventTick\(G, S\)\) \{ S\.rt\.dayAcc = Math\.min\(S\.rt\.dayAcc, 0\.4\); return; \}/);
  assert.match(game, /function scParseEventDate\(d\)/);
  assert.match(game, /function scEventDateReached\(now, want\)/);
  assert.match(game, /S\.eventIdx \+= 1;\s*\n\s*S\.eventLog = Array\.isArray\(S\.eventLog\)/);
  assert.match(game, /data\.eventIdx = Number\.isFinite\(Number\(data\.eventIdx\)\) \? Number\(data\.eventIdx\) : 0;/);
  assert.match(game, /m\.t === 'scenarioEvent'/);
  assert.match(game, /function scDrawScenarioEventModal\(m, cx\)/);
  assert.ok(game.includes("第 ${m.seq || 1} / ${m.total || 1} 回 · ${m.title || '史事'}"));
  assert.match(game, /eventIdx: 0, eventLog: \[\], emperor: \{ active: false, dynasty: '', title: '', date: '' \}/);
  assert.match(game, /seal\(ctx, cx - 22, py \+ 18, '史', 44, C\.red\)/);
  // 四、称帝系统：条件、消耗、称号、加成、存档迁移、面板入口与模态
  assert.match(game, /function scProclaimReq\(S\)/);
  assert.match(game, /const ownXa = xa >= 0 && cOwn\[xa\] === 'p';/);
  assert.match(game, /const ownLy = ly >= 0 && cOwn\[ly\] === 'p';/);
  assert.match(game, /const prest = prestige >= 65;/);
  assert.match(game, /const cost = scWan\(80\);/);
  assert.match(game, /function scProclaimEmperor\(G, dynasty\)/);
  assert.match(game, /S\.playerName = dynasty;/);
  assert.match(game, /S\.emperor = \{ active: true, dynasty, title: dynasty \+ '皇帝', date: scDateStr\(S\)/);
  assert.match(game, /S\.prestige = clamp\(\(Number\(S\.prestige\) \|\| 0\) \+ 12, 0, 100\);/);
  assert.match(game, /S\.mod\.atk = \(S\.mod\.atk \|\| 0\) \+ 0\.05;/);
  assert.match(game, /S\.mod\.def = \(S\.mod\.def \|\| 0\) \+ 0\.05;/);
  assert.match(game, /S\.mod\.recruit = \(S\.mod\.recruit \|\| 0\) \+ 0\.06;/);
  assert.match(game, /catName: '开国大典'/);
  assert.match(game, /data\.emperor = Object\.assign\(\{ active: false, dynasty: '', title: '', date: '' \}, data\.emperor \|\| \{\}\);/);
  assert.match(game, /canProclaimEmperor\) \? ` · 皇位 \$\{S\.emperor && S\.emperor\.active \? S\.emperor\.title : '未称帝'\}` : ''/);
  assert.match(game, /btn\(ctx, \{ x: bx \+ 670, y: by \+ 136, w: 194, h: 32 \}, empActive \? `已称帝 · \$\{S\.emperor\.dynasty\}` : '登基称帝'/);
  assert.match(game, /G\.modal = \{ t: 'emperor', page: 0 \};/);
  assert.match(game, /m\.t === 'emperor'/);
  assert.match(game, /function scDrawEmperorModal\(m, cx\)/);
  assert.match(game, /const names = \['大唐', '大燕', '大齐', '大夏', '大周'\];/);
  assert.match(game, /择定国号 · 昭告天下/);
  assert.match(game, /登 基 称 帝/);
  assert.match(game, /\{ text: '登基称帝，昭告天下', check: \(S\) => !!\(S\.emperor && S\.emperor\.active\)/);
  assert.match(game, /scProclaimReq, scProclaimEmperor, scScenarioEventTick, scAnshiOwner/);
});

test('1.8.1 高山流水：按搜索的乐谱演奏——搜到即奏、内置热歌谱库、同名谱回退与跟谱跟弹', () => {
  const gs = fs.readFileSync(path.join(root, 'src/renderer/gaoshan.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  // 一、内置可演奏热谱库：热门搜索词无网也能按谱演奏
  assert.match(gs, /var SEARCHABLE_SCORES = \[/);
  for (const title of ['青花瓷', '小星星', '孤勇者', '稻香', '童年', '月亮代表我的心', '天空之城', '欢乐颂', '送别']) {
    assert.ok(gs.includes("title: '" + title + "'"), '缺少内置热谱：' + title);
  }
  assert.match(gs, /function localScoreSearch\(query\)/);
  assert.match(gs, /source: '内置热谱'/);
  assert.match(gs, /function loadLocalScoreItem\(item\)/);
  // 二、搜谱即奏：内置命中立即载入并示范演奏，在线结果后台补入
  assert.match(gs, /已命中内置热谱《' \+ local\[0\]\.title \+ '》，正在按搜索的乐谱演奏/);
  assert.match(gs, /loadOnlineResult\(local\[0\], true, \{ autoPlay: true \}\)/);
  assert.match(gs, /runOnlineSearch\(query\)\.then\(function \(got\)/);
  assert.match(gs, /function playSearchableScore\(\)/);
  assert.match(gs, /if \(opts\.follow\) startFollow\(\);/);
  assert.match(gs, /playSearchableScore\(\);/);
  assert.match(gs, /if \(opts\.autoPlay\) \{/);
  // 三、搜索面板「按搜索谱演奏」条：直接演奏 / 跟谱跟弹
  assert.match(gs, /id="gs-osearch-now"/);
  assert.match(gs, /function updateSearchNowBar\(\)/);
  assert.match(gs, /data-gs="osearch-now-play"/);
  assert.match(gs, /data-gs="osearch-now-follow"/);
  assert.match(gs, /按搜索谱演奏/);
  assert.match(gs, /data-gs="osearch-play"/);
  assert.match(css, /\.gs-osearch-now \{/);
  assert.match(css, /\.gs-osearch-now-btn\.is-primary \{/);
  assert.match(css, /\.gs-osearch-play \{/);
  // 四、网页曲谱图 → 自动寻找同名可演奏谱（以搜索词为准，避免误匹配）
  assert.match(gs, /async function findPlayableForTitle\(title\)/);
  assert.match(gs, /data-gs="osearch-play-alt"/);
  assert.match(gs, /st\.playableAlt/);
  assert.match(gs, /findPlayableForTitle\(cleanSheetTitle\(item\.title\)/);
  // 五、简谱空间载入重试、多语言路径回退与本地缓存
  assert.match(gs, /async function fetchJpSpaceSongHtml\(id\)/);
  assert.match(gs, /'https:\/\/jianpu\.space\/en\/songList\/' \+ id/);
  assert.match(gs, /moyun\.gs\.jpSong\./);
  assert.match(gs, /id=\["'\]jianpuOut\["'\]/);
  // 六、正式服隐藏体验服标识 + 版本号
  assert.match(css, /\.trial-chip\[hidden\] \{ display: none !important; \}/);
  assert.equal(pkg.version, '1.8.5');
});

test('1.8.2：都城补全、偷袭胜率、精兵/容兵/补给站、百官腐败异心与奸臣、谣言、废除调兵改他城合攻、安史长安失陷、威望腐败战力、诸葛亮五年之约、黄金量级与科举', () => {
  const game = fs.readFileSync(path.join(root, 'src/renderer/xiyuedian-game.js'), 'utf8');
  // 一、都城 bug：以 S.capitals 为权威并保证每个存活势力都有都城
  assert.match(game, /function capitalMapFor\(S\)/);
  assert.match(game, /以各势力当前实际都城为准（含迁都后的新都城）；每一方存活势力必有「都」题签/);
  assert.match(game, /function scEnsureCapitals\(S\)/);
  assert.match(game, /保证每一个尚有疆土的势力（含 AI 与玩家）都有一座现存都城，防止出现「对面没有都城」/);
  assert.match(game, /scEnsureCapitals\(S\);\n    scCourtMonthlyTick\(S\);/);
  assert.match(game, /scEnsureCapitals\(S\);\n    return best;/);
  // 二、偷袭提高胜率
  assert.match(game, /id: 'surprise', name: '偷袭', group: -1, groupName: '奇袭', mul: 1\.5, sneak: true, maxTroops: 50 \* TROOP_SCALE/);
  assert.match(game, /if \(opts\.surprise\) atkBonus \*= 1\.5;/);
  assert.match(game, /if \(opts\.surprise\) defBonus \*= 0\.72;/);
  assert.match(game, /if \(strat\.sneak\) atkMul \*= 1\.5;/);
  assert.match(game, /strat && strat\.sneak \? 0\.72 : 1/);
  // 三、精兵系统与每城容兵上限 + 兵营/补给站增益
  assert.match(game, /精兵系统：在已修兵营的州域将普通士卒练为精锐/);
  assert.match(game, /function scTrainElite\(G, rid\)/);
  assert.match(game, /function scCityCapacity\(S, i\)/);
  assert.match(game, /br \* 40000 \+ sup \* 20000/);
  assert.match(game, /function scRegionEliteRatio\(S, rid\)/);
  assert.match(game, /atkBonus \*= 1 \+ scRegionEliteRatio\(S, fromId\) \* 0\.35;/);
  assert.match(game, /defBonus \*= 1 \+ scRegionEliteRatio\(S, toId\) \* 0\.35;/);
  assert.match(game, /atkMul \*= 1 \+ scRegionEliteRatio\(S, riFrom\) \* 0\.35;/);
  assert.match(game, /defMul \*= 1 \+ scRegionEliteRatio\(S, riTo\) \* 0\.35;/);
  assert.match(game, /l: '练兵', s: '精兵·攻防', k: 'elite'/);
  assert.match(game, /function scFeedCities\(S, rid, amount\)/);
  assert.match(game, /if \(freeTo <= 0\)/);
  assert.match(game, /每城容兵 \+/);
  // 补给站：收入 +6%/级、行军提速、容兵 +2 万/级
  assert.match(game, /\(reg\.supply \|\| 0\) \* 0\.06 \+ \(reg\.barracks \|\| 0\) \* 0\.015/);
  assert.match(game, /d = Math\.max\(2, Math\.round\(d \* \(1 - Math\.min\(0\.25, \(Number\(fromReg\.supply\) \|\| 0\) \* 0\.08\)\)\)\);/);
  // 四、更多官员、腐败/异心与奸臣系统
  for (const nm of ['郭子仪', '李靖', '岳飞', '寇准', '姚崇', '于谦', '范仲淹', '苏轼', '沈括', '王阳明', '戚继光', '郑和']) assert.ok(game.includes("name: '" + nm + "'"), '缺少官员：' + nm);
  assert.match(game, /function scSeedOfficialVice\(d\)/);
  assert.match(game, /o\.corrupt = clamp\(Math\.round\(\(\(Number\(o\.corrupt\) \|\| 0\) \+ cd\) \* 100\) \/ 100, 0, 100\);/);
  assert.match(game, /o\.disloyal = clamp\(Math\.round\(\(\(Number\(o\.disloyal\) \|\| 0\) \+ dd\) \* 100\) \/ 100, 0, 100\);/);
  assert.match(game, /o\.traitor = \(o\.corrupt >= 60 && o\.disloyal >= 50\) \|\| o\.corrupt >= 85;/);
  assert.match(game, /奸臣窃据高位：侵蚀国用、败坏吏治、动摇军心民心/);
  assert.match(game, /txt\(ctx, '奸臣', x \+ w - 110, y \+ 24/);
  assert.match(game, /腐败 \$\{Math\.round\(Number\(o\.corrupt\) \|\| 0\)\}\/100 · 异心/);
  // 五、谣言传播
  assert.match(game, /function scSpreadRumor\(G, fid\)/);
  assert.match(game, /function scDrawRumorModal\(m, cx\)/);
  assert.match(game, /btn\(ctx, \{ x: bx \+ 484, y: by \+ 136, w: 180, h: 32 \}, '散布谣言'/);
  assert.match(game, /m\.t === 'rumor'/);
  assert.match(game, /敌国至多四处州域逃散 8%-15% 兵力、民变 \+18%/);
  // 六、删除底栏「调兵」，派兵进攻可调遣其他城池兵力
  assert.doesNotMatch(game, /l: '调兵', s: '州域调遣', k: 'troop'/);
  assert.doesNotMatch(game, /'调 兵'/);
  assert.match(game, /可同时调遣其他己方城池的兵力随军出征/);
  assert.match(game, /extraSources: extraList/);
  assert.match(game, /mode: 'attackExtra'/);
  assert.match(game, /调遣他城兵力 · 合兵助攻/);
  assert.match(game, /scCityAttack\(G, m\.from, m\.to, m\.strat, att, \{ pincer: !!m\.pincer, extra: m\.extra \}\)/);
  assert.match(game, /调遣他城兵力（已选 \+/);
  // 七、安史之乱第四回：潼关失陷 → 长安与关中归安史，大唐迁都
  assert.match(game, /gz\.owner = an; gz\.troops = Math\.max\(8 \* TROOP_SCALE, Math\.round\(\(Number\(gz\.troops\) \|\| 0\) \* 0\.85\)\); gz\.elite = 0;/);
  assert.match(game, /scSyncRegionCities\(S, 'guanzhong', an\);/);
  assert.match(game, /长安陷落，关中诸城尽归/);
  assert.match(game, /唐室西幸：大唐行在迁至/);
  assert.match(game, /灵武行在诏令勤王：巴蜀 \+6000/);
  // 八、威望影响战斗力 / 腐败每点 -1% 战斗力
  assert.match(game, /function scPrestigeCombatMul\(S\) \{ return clamp\(1 \+ \(\(Number\(S && S\.prestige\) \|\| 0\) - 50\) \* 0\.004, 0\.7, 1\.25\); \}/);
  assert.match(game, /function scCorruptionCombatMul\(S\) \{ return Math\.max\(0\.05, 1 - clamp\(Number\(S && S\.corruption\) \|\| 0, 0, 100\) \* 0\.01\); \}/);
  assert.match(game, /if \(isPlayer\) atkBonus \*= scPrestigeCombatMul\(S\) \* scCorruptionCombatMul\(S\);/);
  assert.match(game, /if \(defOwner === 'p'\) defBonus \*= scPrestigeCombatMul\(S\) \* scCorruptionCombatMul\(S\);/);
  assert.match(game, /atk \*= scPrestigeCombatMul\(S\) \* scCorruptionCombatMul\(S\) \* \(1 \+ scRegionEliteRatio\(S, fromId\) \* 0\.35\);/);
  assert.match(game, /威望影响战斗力（50 为基准，每点约±0\.4%）；腐败每 1 点减 1% 战斗力/);
  // 九、诸葛亮：任丞相 5 年内降到 10，之后永久小于 10
  assert.match(game, /fx: \{ zhugeReform: 1, incomeMul: 0\.20, atkMul: 0\.20, moraleAdd: 10 \}/);
  assert.match(game, /任丞相时5年内将腐败降至10，之后永久小于10；收入\+20%；攻击力\+20%；民心\+10/);
  assert.match(game, /S\.zhugeMonths = Math\.min\(60, Math\.round\(\(\(Number\(S\.zhugeMonths\) \|\| 0\) \+ 0\.1\) \* 1000\) \/ 1000\);/);
  assert.match(game, /if \(S\.zhugeLock \|\| \(scZhugeReformActive\(S\) && Number\(S\.zhugeMonths \|\| 0\) >= 60\)\) \{/);
  assert.match(game, /S\.corruption = Math\.min\(S\.corruption, 9\.9\);/);
  // 十、初始黄金与银两同量级 + 迁移
  assert.match(game, /goldOZ: Math\.round\(def\.gold \* 160\), goldV: 2/);
  assert.match(game, /function fmtGold\(n\)/);
  assert.match(game, /if \(data\.goldV !== 2\) \{/);
  assert.match(game, /v: fmtGold\(st\.goldOZ\)/);
  assert.match(game, /\['黄金储备', fmtGold\(S\.goldOZ\), C\.gold\]/);
  // 十一、特定朝代科举考试（隋唐宋明清）
  assert.match(game, /const KEJU_DYNS = \['隋', '唐', '宋', '明', '清'\];/);
  assert.match(game, /function scTakeKeju\(G\)/);
  assert.match(game, /function scDrawKejuModal\(m, cx\)/);
  assert.match(game, /function scDrawKejuResultModal\(m, cx\)/);
  assert.match(game, /科举三年一科：下一科在/);
  assert.match(game, /o\.origin === '科举'/);
  assert.match(game, /custom: true,/);
  assert.match(game, /kejuOk \? '科举取士' : '科举（此朝未设）'/);
  assert.match(game, /m\.t === 'keju'/);
  assert.match(game, /m\.t === 'kejuResult'/);
});

test('1.8.3 高山流水：可演奏谱库扩充到 50 首、任意网页结果均可匹配/自动编配演奏、音频解锁与跟谱提示音', () => {
  const gs = fs.readFileSync(path.join(root, 'src/renderer/gaoshan.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  // 一、内置热谱库扩充（50 首，含简繁别名），离线可演奏
  for (const title of ['晴天', '夜曲', '成都', '海阔天空', '演员', '平凡之路', '消愁', '小幸运', '七里香', '告白气球', '起风了', '光年之外', '后来', '遇见', '大鱼', '梁祝', '卡农', '致爱丽丝', '梦中的婚礼', '菊次郎的夏天', '千与千寻', '龙猫', '生日快乐', '友谊地久天长', '沧海一声笑', '上海滩']) {
    assert.ok(gs.includes("title: '" + title + "'"), '缺少内置可演奏曲目：' + title);
  }
  assert.ok((gs.match(/\bid: 'hot_/g) || []).length >= 50, '内置热谱应不少于 50 首');
  assert.ok(gs.includes("'告白氣球'"), '缺少简繁别名 告白氣球');
  assert.match(gs, /var pairs = '氣气 /);
  // 二、标题清洗 + 任意搜索结果均可演奏（网页曲谱图可匹配同名谱，匹配不到则自动编配示范）
  assert.match(gs, /function cleanSheetTitle\(title\)/);
  assert.match(gs, /function buildAutoScoreForTitle\(title\)/);
  assert.match(gs, /自动编配示范 · 暂无原曲数字简谱/);
  assert.match(gs, /var action = '<button type="button" class="gs-osearch-play" data-gs="osearch-play" data-key="' \+ esc\(r\.key\) \+ '"/);
  assert.match(gs, /var alt = st\.playableAlt \|\| await findPlayableForTitle\(cleaned\);/);
  assert.match(gs, /已生成「自动编配示范」并按谱演奏/);
  assert.match(gs, /if \(hit\) loadOnlineResult\(hit, false, \{ autoPlay: true \}\);/);
  assert.match(gs, /if \(GS\.onlineSearch\.busy\) \{ toast\('正在载入乐谱，请稍候…'\); return; \}/);
  // 三、音频解锁（自动播放被拦截时挂起并在下一次手势恢复演奏）+ 跟谱提示音
  assert.match(gs, /pendingDemo: null/);
  assert.match(gs, /function resumeAudio\(\)/);
  assert.match(gs, /function tryFlushPendingDemo\(\)/);
  assert.match(gs, /function unlockAudioFromGesture\(\)/);
  assert.match(gs, /function bindAudioUnlock\(\)/);
  assert.match(gs, /\['pointerdown', 'mousedown', 'touchstart', 'keydown'\]\.forEach/);
  assert.match(gs, /if \(ctx\.state !== 'running'\) \{/);
  assert.match(gs, /GS\.pendingDemo = \{ idx: GS\.scoreIdx, opts: opts \};/);
  assert.match(gs, /声音被系统拦截：请点击页面任意处或「▶ 演奏此谱」开启声音/);
  assert.match(gs, /function playGuideNote\(midi, vel\)/);
  assert.match(gs, /已播放提示音，按高亮琴键依次弹出乐谱/);
  assert.match(gs, /playGuideNote\(firstNote\.midi, 0\.52\)/);
  assert.match(gs, /playGuideNote\(nxt\.midi, 0\.34\)/);
  // 四、搜谱竞态保护：旧请求返回后不再覆盖新搜索
  assert.match(gs, /function staleLoad\(\) \{ return GS\.onlineSearch !== st/);
  assert.match(gs, /if \(staleLoad\(\)\) return;/);
  assert.match(gs, /if \(GS\.imported\.length > 60\) GS\.imported = GS\.imported\.slice\(-60\);/);
  assert.equal(pkg.version, '1.8.5');
});

test('1.8.4 曦月殿加载界面：白玉京白发剑客主视觉（已去水印调色）、Ken Burns 推镜、墨青渐层与冰蓝流金进度条', () => {
  const game = fs.readFileSync(path.join(root, 'src/renderer/xiyuedian-game.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const imgPath = path.join(root, 'src/renderer/assets/xiyue/loading-baiyujing.jpg');
  assert.ok(fs.existsSync(imgPath), '缺少曦月殿加载界面主视觉图片');
  assert.ok(fs.statSync(imgPath).size > 120000, '加载界面主视觉图片应清晰可用');
  assert.match(game, /const LOADING_BG = new Image\(\);/);
  assert.match(game, /LOADING_BG\.src = 'assets\/xiyue\/loading-baiyujing\.jpg';/);
  assert.match(game, /if \(LOADING_BG_OK\) \{/);
  assert.match(game, /const zoom = 1\.045 \+ easeIO\(p\) \* 0\.045;/);
  assert.match(game, /ctx\.drawImage\(LOADING_BG, dx, dy, dw, dh\);/);
  assert.match(game, /剑光扫过：一道极淡的斜向高光缓慢滑过画面/);
  assert.match(game, /顶部墨色压暗，左下与底部墨青渐层/);
  assert.match(game, /冰蓝与流金剑尘（缓缓上浮）/);
  assert.match(game, /曦 月 殿  ·  中 国 古 代 模 拟 器/);
  assert.match(game, /txt\(ctx, '中 国 古 代 模 拟 器', bx, H - 140, \{ size: 48, weight: 700, color: '#fff9ee' \}\);/);
  assert.match(game, /grd\.addColorStop\(0, '#6fb7e8'\); grd\.addColorStop\(0\.55, '#b9a45c'\); grd\.addColorStop\(1, '#f5dd9f'\);/);
  assert.match(game, /冰蓝→流金渐变 \+ 星芒游标/);
  assert.equal(pkg.version, '1.8.5');
});

test('1.8.5 启动器中英文模组搜索：中文名/分类自动翻译为英文检索词、英文查询补中文名、结果同屏展示中文常用名', () => {
  const modI18n = require(path.join(root, 'src/renderer/mod-search-i18n.js'));
  const resCore = fs.readFileSync(path.join(root, 'src/main/core/resources.js'), 'utf8');
  const bridge = fs.readFileSync(path.join(root, 'src/renderer/bridge.js'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'src/renderer/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/renderer/styles.css'), 'utf8');
  const htmlNow = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const pkgNow = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  // 一、中文名 → 英文检索词
  const cases = [
    ['钠', 'Sodium'], ['我的世界 钠 模组', 'Sodium'], ['钠附加', 'Sodium Extra'],
    ['机械动力', 'Create'], ['机械动力模组推荐', 'Create'], ['机械动力 蒸汽铁路', "Create: Steam 'n' Rails"],
    ['农夫乐事', "Farmer's Delight"], ['暮色森林模组', 'Twilight Forest'], ['物品管理器', 'Just Enough Items'],
    ['小地图', "Xaero's Minimap"], ['互补光影', 'Complementary Shaders'], ['光影', 'shader'],
    ['优化', 'optimization'], ['机械动力 addon', 'Create addon'], ['不存在的模组xyz', '不存在的模组xyz'],
  ];
  for (const [q, want] of cases) {
    const plan = modI18n.plan(q);
    assert.equal(plan.effectiveQuery, want, `${q} 应映射为 ${want}，实际 ${plan.effectiveQuery}`);
  }
  assert.match(modI18n.plan('钠').note, /钠 → Sodium/);
  assert.match(modI18n.plan('机械动力').note, /机械动力 → Create/);
  // 二、英文查询保留原词并补中文名；填充词 mod / minecraft 清理；整名 All the Mods 不误删
  const en = modI18n.plan('Sodium mod');
  assert.equal(en.effectiveQuery, 'Sodium');
  assert.match(en.note, /钠/);
  assert.equal(modI18n.plan('all the mods').effectiveQuery, 'all the mods');
  assert.equal(modI18n.plan('minecraft create').effectiveQuery, 'create');
  // 三、结果中文常用名
  assert.equal(modI18n.localizeProject({ title: 'Sodium', slug: 'sodium' }).zhName, '钠');
  assert.equal(modI18n.localizeProject({ title: 'Create: Steam \'n\' Rails', slug: 'create-steam-n-rails' }).zhName, '机械动力蒸汽铁路');
  assert.equal(modI18n.localizeProject({ title: 'Sodium Extra', slug: 'sodium-extra' }).zhName, '钠附加');
  // 四、桌面主进程 + 移动端 bridge 共用词表并回传 searchInfo
  assert.match(resCore, /require\('\.\.\/\.\.\/renderer\/mod-search-i18n\.js'\)/);
  assert.match(resCore, /const plan = modSearchI18n\.plan\(q\);/);
  assert.match(resCore, /params\.set\('query', effectiveQuery\);/);
  assert.match(resCore, /const searchInfo = \{/);
  assert.match(resCore, /effectiveQuery,/);
  assert.match(resCore, /titleZh: ''/);
  assert.match(resCore, /localizeProject\(\{ title: hit\.title, slug: hit\.slug \}\)/);
  assert.match(bridge, /window\.ModSearchI18n/);
  assert.match(bridge, /function resPlanQuery\(q\)/);
  assert.match(bridge, /function resAnnotateHitI18n\(hit\)/);
  assert.match(bridge, /query: effectiveQuery, facets:/);
  assert.match(bridge, /return \{ kind, query: q, effectiveQuery, searchInfo,/);
  // 五、页面脚本、UI 中文名徽标、翻译说明与中英文占位提示
  assert.match(htmlNow, /<script src="mod-search-i18n\.js"><\/script>\s*<script src="bridge\.js"><\/script>/);
  assert.match(js, /<span class="res-zh" title="中文常用名">\$\{esc\(hit\.titleZh\)\}<\/span>/);
  assert.match(js, /<span class="res-i18n-note">\$\{esc\(si\.note\)\}<\/span>/);
  assert.match(js, /搜索模组（中英文均可：钠 \/ sodium、机械动力 \/ create、暮色森林 \/ twilight forest）/);
  assert.match(js, /支持中文或英文关键词/);
  assert.match(css, /\.res-zh \{/);
  assert.match(css, /\.res-i18n-note \{/);
  assert.equal(pkgNow.version, '1.8.5');
});
