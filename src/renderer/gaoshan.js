/* 云昭·曦月 · 高山流水 —— 88 键虚拟钢琴 / 在线曲库播放器 / 简谱乐谱 / 录音
 * 以独立模块挂载到启动器 #gs-root；AudioContext 合成钢琴音色，无需任何外部音频素材。
 */
(function () {
  'use strict';

  var MIDI_MIN = 21, MIDI_MAX = 108;
  var BLACK_PCS = [1, 3, 6, 8, 10];
  var PC_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var SCALE = [0, 2, 4, 5, 7, 9, 11];

  // 电脑键盘映射：键 -> 相对基准八度的半音偏移（下排 Z 起为基准八度，上排 Q 起高八度）
  var KEY_MAP = {
    z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11,
    ',': 12, l: 13, '.': 14, ';': 15, '/': 16,
    q: 12, '2': 13, w: 14, '3': 15, e: 16, r: 17, '5': 18, t: 19, '6': 20, y: 21, '7': 22, u: 23, i: 24, '9': 25, o: 26, '0': 27, p: 28,
  };
  // 键帽提示：下排为基准八度，上排为高八度
  var KEY_LABEL = { 0: 'Z', 1: 'S', 2: 'X', 3: 'D', 4: 'C', 5: 'V', 6: 'G', 7: 'B', 8: 'H', 9: 'N', 10: 'J', 11: 'M',
    12: 'Q', 13: '2', 14: 'W', 15: '3', 16: 'E', 17: 'R', 18: '5', 19: 'T', 20: '6', 21: 'Y', 22: '7', 23: 'U', 24: 'I' };

  // 音色规格：泛音列 + 包络
  var TIMBRES = {
    piano: {
      label: '钢琴', gain: 0.30, attack: 0.005, hold: 0.55, sustain: 0.20, release: 0.42,
      noise: { freq: 2600, gain: 0.05, dur: 0.028 },
      partials: [
        { ratio: 1, gain: 0.62, type: 'sine' },
        { ratio: 2, gain: 0.24, type: 'sine', decay: 1.3 },
        { ratio: 3, gain: 0.11, type: 'sine', decay: 0.85 },
        { ratio: 4, gain: 0.06, type: 'sine', decay: 0.55 },
        { ratio: 5, gain: 0.035, type: 'sine', decay: 0.38 },
        { ratio: 6.02, gain: 0.02, type: 'sine', decay: 0.25 },
      ],
    },
    guqin: {
      label: '古琴', gain: 0.34, attack: 0.003, hold: 0.9, sustain: 0.16, release: 0.55,
      noise: { freq: 900, gain: 0.10, dur: 0.035 },
      partials: [
        { ratio: 1, gain: 0.62, type: 'triangle' },
        { ratio: 2, gain: 0.2, type: 'sine', decay: 2.4 },
        { ratio: 3, gain: 0.09, type: 'sine', decay: 1.6 },
        { ratio: 4.02, gain: 0.045, type: 'sine', decay: 1.0 },
        { ratio: 5.05, gain: 0.025, type: 'sine', decay: 0.6 },
      ],
    },
    guzheng: {
      label: '古筝', gain: 0.32, attack: 0.002, hold: 0.5, sustain: 0.15, release: 0.3,
      noise: { freq: 2200, gain: 0.12, dur: 0.022 },
      partials: [
        { ratio: 1, gain: 0.55, type: 'triangle' },
        { ratio: 2, gain: 0.27, type: 'sine', decay: 1.7 },
        { ratio: 3, gain: 0.15, type: 'sine', decay: 1.2 },
        { ratio: 4.03, gain: 0.09, type: 'sine', decay: 0.85 },
        { ratio: 5.05, gain: 0.055, type: 'sine', decay: 0.55 },
        { ratio: 6.1, gain: 0.03, type: 'sine', decay: 0.35 },
      ],
    },
    chime: {
      label: '编钟', gain: 0.34, attack: 0.003, hold: 1.1, sustain: 0.24, release: 0.9,
      noise: null,
      partials: [
        { ratio: 1, gain: 0.5, type: 'sine', decay: 4.0 },
        { ratio: 2.02, gain: 0.24, type: 'sine', decay: 3.0 },
        { ratio: 2.76, gain: 0.2, type: 'sine', decay: 2.2 },
        { ratio: 5.4, gain: 0.11, type: 'sine', decay: 1.3 },
        { ratio: 8.93, gain: 0.05, type: 'sine', decay: 0.7 },
      ],
    },
    flute: {
      label: '竹笛', gain: 0.26, attack: 0.02, hold: 0.36, sustain: 0.3, release: 0.2,
      noise: { freq: 3600, gain: 0.2, dur: 0.06 },
      partials: [
        { ratio: 1, gain: 0.68, type: 'sine' },
        { ratio: 2, gain: 0.22, type: 'sine', decay: 1.4 },
        { ratio: 3, gain: 0.09, type: 'triangle', decay: 0.9 },
        { ratio: 4, gain: 0.035, type: 'sine', decay: 0.6 },
      ],
    },
    erhu: {
      label: '二胡', gain: 0.25, attack: 0.035, hold: 0.4, sustain: 0.28, release: 0.24,
      noise: { freq: 1400, gain: 0.05, dur: 0.05 },
      partials: [
        { ratio: 1, gain: 0.52, type: 'sawtooth' },
        { ratio: 2, gain: 0.28, type: 'triangle', decay: 1.5 },
        { ratio: 3, gain: 0.15, type: 'sine', decay: 1.0 },
        { ratio: 4.02, gain: 0.075, type: 'sine', decay: 0.7 },
      ],
    },
  };

  // 在线曲库推荐（网易云公开曲目 ID，接口不可用时兜底）
  var FALLBACK_SONGS = [
    { id: 303421, name: '高山流水', artist: '王昌元', album: '高山流水', dur: 345, fee: 8 },
    { id: 393690, name: '广陵散', artist: '华夏民族乐团', album: '古琴名曲', dur: 280, fee: 0 },
    { id: 463430469, name: '梅花三弄（古琴独奏）', artist: '赵晓霞古琴', album: '古琴', dur: 493, fee: 0 },
    { id: 88153, name: '阳关三叠', artist: '管平湖', album: '古琴', dur: 339, fee: 0 },
    { id: 88137, name: '平沙落雁', artist: '管平湖', album: '古琴', dur: 409, fee: 0 },
    { id: 1923807630, name: '高山流水', artist: '管平湖', album: '古琴', dur: 463, fee: 8 },
    { id: 396351, name: '春江花月夜', artist: '中央民族乐团', album: '民乐', dur: 513, fee: 0 },
    { id: 129492, name: '春江花月夜（琵琶）', artist: '刘德海', album: '琵琶', dur: 570, fee: 0 },
    { id: 60621, name: '二泉映月(二胡独奏)', artist: '阿炳', album: '民乐', dur: 495, fee: 0 },
    { id: 5271522, name: '赛马(二胡独奏)', artist: '闵惠芬', album: '民乐', dur: 99, fee: 8 },
    { id: 2669555835, name: '【古琴】天地缓缓', artist: '东韵Dongyun', album: '古琴', dur: 177, fee: 8 },
    { id: 2708824644, name: '青花瓷（海棠琉璃）古筝', artist: '天易', album: '古筝', dur: 107, fee: 8 },
  ];
  var QUICK_QUERIES = ['高山流水', '古琴', '古筝', '梅花三弄', '阳关三叠', '平沙落雁', '茉莉花', '笛子', '春江花月夜', '广陵散'];

  // 古曲简谱（degree 1-7；beats 拍数；oct 八度偏移：1 高八度 / -1 低八度）
  var BUILTIN_SCORES = [
    {
      id: 'gaoshan', title: '高山流水', sub: '古琴曲 · 伯牙鼓琴', key: '1=G', root: 55, tempo: 66, timbre: 'guqin',
      notes: [
        [5, 1], [6, 1], [1, 2, 1],
        [2, 1, 1], [3, 1, 1], [2, 1, 1], [1, 1, 1],
        [6, 1], [5, 1], [6, 1], [1, 1, 1],
        [5, 2], [0, 1], [3, 1],
        [5, 1], [6, 1], [1, 1, 1], [2, 1, 1],
        [3, 2, 1], [5, 1, 1], [3, 1, 1],
        [2, 1, 1], [1, 1, 1], [6, 1], [5, 1],
        [6, 2], [5, 2],
      ],
    },
    {
      id: 'meihua', title: '梅花三弄', sub: '古琴曲 · 桓伊', key: '1=F', root: 53, tempo: 72, timbre: 'guqin',
      notes: [
        [1, 1], [2, 1], [3, 1], [2, 1],
        [1, 1], [6, 1, -1], [5, 2, -1],
        [6, 1, -1], [1, 1], [2, 1], [1, 1],
        [6, 1, -1], [5, 1, -1], [5, 2, -1],
        [3, 1], [5, 1], [6, 1], [5, 1],
        [3, 1], [2, 1], [1, 2],
        [2, 1], [3, 1], [5, 1], [3, 1],
        [2, 1], [1, 1], [1, 2],
      ],
    },
    {
      id: 'yangguan', title: '阳关三叠', sub: '古琴曲 · 王维诗', key: '1=C', root: 48, tempo: 60, timbre: 'guqin',
      notes: [
        [3, 2], [5, 1], [6, 1],
        [1, 2, 1], [6, 1], [5, 1],
        [3, 1], [5, 1], [6, 1], [1, 1, 1],
        [2, 2, 1], [1, 2, 1],
        [6, 1], [5, 1], [3, 1], [5, 1],
        [6, 2], [5, 2],
        [3, 1], [5, 1], [6, 1], [5, 1],
        [3, 1], [2, 1], [1, 2],
      ],
    },
    {
      id: 'pingsha', title: '平沙落雁', sub: '古琴曲 · 选段', key: '1=D', root: 50, tempo: 58, timbre: 'guqin',
      notes: [
        [5, 2], [6, 1], [1, 1, 1],
        [2, 2, 1], [3, 1, 1], [2, 1, 1],
        [1, 1, 1], [6, 1], [5, 2],
        [3, 1], [5, 1], [6, 2],
        [1, 1, 1], [2, 1, 1], [3, 1, 1], [5, 1, 1],
        [3, 2, 1], [2, 2, 1],
        [1, 1, 1], [6, 1], [5, 1], [3, 1],
        [6, 2], [5, 2],
      ],
    },
    {
      id: 'moli', title: '茉莉花', sub: '江苏民歌', key: '1=C', root: 60, tempo: 88, timbre: 'guzheng',
      notes: [
        [3, 1], [3, 1], [5, 1], [6, 1],
        [1, 1, 1], [1, 1, 1], [6, 1], [5, 1],
        [5, 1], [6, 1], [5, 1], [3, 1],
        [3, 1], [2, 1], [3, 1], [5, 1],
        [5, 1], [6, 1], [1, 1, 1], [1, 1, 1],
        [6, 1], [5, 1], [5, 1], [6, 1],
        [5, 1], [3, 1], [3, 1], [5, 1],
        [2, 1], [3, 1], [1, 2],
      ],
    },
  ];
  var KEY_ROOTS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function keyRootOf(keyStr) {
    var m = /([A-Ga-g])\s*([#b♯♭]?)/.exec(String(keyStr || 'C'));
    if (!m) return 60;
    var base = KEY_ROOTS[m[1].toUpperCase()];
    if (base == null) return 60;
    if (m[2] === '#' || m[2] === '♯') base += 1;
    if (m[2] === 'b' || m[2] === '♭') base -= 1;
    return 48 + base;
  }
  function prepScore(sc) {
    sc.imported = Boolean(sc.imported);
    sc.sub = sc.sub || '导入简谱';
    sc.key = sc.key || '1=C';
    sc.root = Number(sc.root) || keyRootOf(sc.key);
    sc.tempo = Math.max(30, Math.min(220, Number(sc.tempo) || 72));
    sc.timbre = TIMBRES[sc.timbre] ? sc.timbre : 'piano';
    var t = 0;
    sc.timeline = sc.notes.map(function (tok, i) {
      var deg = Number(tok[0]) || 0, beats = Number(tok[1]) || 1, oct = Number(tok[2]) || 0;
      var midi = deg ? sc.root + SCALE[(deg - 1) % 7] + oct * 12 : null;
      var item = { i: i, deg: deg, beats: beats, oct: oct, midi: midi, t: t, dur: beats };
      t += beats;
      return item;
    });
    sc.totalBeats = t;
    sc.tokensHtml = buildScoreTokens(sc);
    return sc;
  }
  var SCORES = [];
  function rebuildScores() {
    var builtin = BUILTIN_SCORES.map(function (s) { s.imported = false; return prepScore(s); });
    var imported = (GS.imported || []).map(function (s) { s.imported = true; return prepScore(s); });
    SCORES = builtin.concat(imported);
  }

  // 解析导入简谱：支持「标题: / 调: 1=G / 速度: 88 / 音色: 古琴」等元信息行。
  // 音符写法：1–7（0 为休止），'-' 延长一拍，'_' 减半拍，'.' 附点，' 高八度（可叠写），, 低八度，| 为小节线可忽略。
  function parseJianpu(text) {
    var src = String(text || '').replace(/\r/g, '');
    if (!src.trim()) throw new Error('请粘贴或选择简谱文本');
    var meta = { title: '导入乐谱', sub: '导入简谱', key: '1=C', tempo: 72, timbre: 'piano' };
    var body = [];
    src.split('\n').forEach(function (line) {
      var s = line.trim();
      if (!s) return;
      var m;
      if ((m = s.match(/^(?:#|标题|曲名|title)\s*[:：]?\s*(.+)$/i))) { meta.title = m[1].trim().slice(0, 30); return; }
      if ((m = s.match(/^(?:副标题|说明|sub)\s*[:：]\s*(.+)$/i))) { meta.sub = m[1].trim().slice(0, 40); return; }
      if ((m = s.match(/^(?:调号?|key)\s*[:：]?\s*(?:1\s*=\s*)?([A-Ga-g][#b♯♭]?)/i))) { meta.key = '1=' + m[1].charAt(0).toUpperCase() + m[1].slice(1); return; }
      if ((m = s.match(/^1\s*=\s*([A-Ga-g][#b♯♭]?)/))) { meta.key = '1=' + m[1].charAt(0).toUpperCase() + m[1].slice(1); return; }
      if ((m = s.match(/^(?:速度|节拍|tempo|♩)\s*[:：=]?\s*(\d{2,3})/i))) { meta.tempo = Math.max(30, Math.min(220, Number(m[1]) || 72)); return; }
      if ((m = s.match(/^(?:音色|timbre)\s*[:：]\s*(.+)$/i))) {
        var tv = m[1].trim();
        Object.keys(TIMBRES).forEach(function (k) { if (tv.indexOf(TIMBRES[k].label) !== -1 || tv.toLowerCase() === k) meta.timbre = k; });
        return;
      }
      body.push(s);
    });
    meta.root = keyRootOf(meta.key);
    var notes = [];
    var chars = body.join(' ');
    var i = 0;
    while (i < chars.length) {
      var ch = chars[i];
      if (ch >= '0' && ch <= '7') {
        var deg = Number(ch);
        i++;
        var oct = 0, beats = 1, dot = false, halves = 0;
        while (i < chars.length) {
          var c2 = chars[i];
          if (c2 === "'" || c2 === '’' || c2 === '′') { oct++; i++; }
          else if (c2 === ',' || c2 === '，') { oct--; i++; }
          else if (c2 === '-') { beats += 1; i++; }
          else if (c2 === '_' || c2 === '／' || c2 === '/') { halves += 1; i++; }
          else if (c2 === '.') { dot = true; i++; }
          else break;
        }
        while (halves > 0) { beats /= 2; halves--; }
        if (dot) beats *= 1.5;
        notes.push([deg, beats, oct]);
        continue;
      }
      if (ch === '-') {
        if (notes.length) notes[notes.length - 1][1] += 1;
        i++; continue;
      }
      i++;
    }
    if (!notes.length) throw new Error('未识别到音符：请使用 1–7 数字（0 休止、- 延长、_ 半拍、\' 高八度、, 低八度）');
    var clean = notes.filter(function (n) { return n[0] >= 0 && n[0] <= 7; });
    return { id: '', title: meta.title, sub: meta.sub, key: meta.key, root: meta.root, tempo: meta.tempo, timbre: meta.timbre, notes: clean, imported: true };
  }

  function buildScoreTokens(sc) {
    var html = '';
    var bar = '';
    var acc = 0;
    var barNo = 0;
    function flushBar() {
      if (!bar) return;
      barNo++;
      html += '<span class="gs-bar">' + bar + '</span>';
      bar = '';
      acc = 0;
    }
    sc.timeline.forEach(function (n) {
      var inner = '';
      if (!n.deg) {
        inner += '<span class="gs-jp-num gs-jp-rest">0</span>';
        for (var k = 1; k < n.beats; k++) inner += '<span class="gs-jp-dash">—</span>';
      } else {
        var cls = 'gs-jp-num';
        if (n.beats < 1) cls += ' u';
        inner += '<span class="' + cls + '">' + n.deg + '</span>';
        if (n.beats < 1 && n.beats <= 0.25) inner += '<span class="gs-jp-ul2"></span>';
        if (n.oct > 0) inner += '<span class="gs-jp-dots hi">' + new Array(n.oct + 1).join('·') + '</span>';
        if (n.oct < 0) inner += '<span class="gs-jp-dots lo">' + new Array(-n.oct + 1).join('·') + '</span>';
        if (n.beats >= 2) {
          for (var j = 1; j < n.beats; j++) inner += '<span class="gs-jp-dash">—</span>';
        } else if (n.beats === 1.5) {
          inner += '<span class="gs-jp-aug">·</span>';
        }
      }
      bar += '<span class="gs-jp-token" data-ti="' + n.i + '">' + inner + '</span>';
      acc += n.beats;
      if (acc >= 4) flushBar();
    });
    flushBar();
    return html;
  }

  // =========================================================================
  // 全局状态
  // =========================================================================
  var api = window.InkAPI || null;
  var audioEl = null; // 在线音乐播放器（跨路由保活）

  var STORE_KEYS = {
    favs: 'moyun.gs.favs', history: 'moyun.gs.history', searches: 'moyun.gs.searches',
    scores: 'moyun.gs.scores', lyrics: 'moyun.gs.lyricsCollapsed', downloads: 'moyun.gs.downloads',
    pianoSkin: 'moyun.gs.pianoSkin', pianoSkinCustom: 'moyun.gs.pianoSkinCustom',
  };
  function readStore(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (_) { return fallback; }
  }
  function writeStore(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) { /* ignore */ }
  }

  // ---- 钢琴皮肤：6 套内置国风预设 + 自定义 8 色配色盘（本地持久化） ----
  var PIANO_SKINS = {
    xuan: { name: '宣纸古韵', desc: '暖白宣纸 × 朱砂按音', c: { wTop: '#fffdf7', wBot: '#e6dbc5', wPress: '#ecbda4', bTop: '#3d362f', bBot: '#110f0c', bPress: '#94402f', text: '#4f4133', board: '#e9e1d2' } },
    ebony: { name: '乌木玄漆', desc: '象牙白键 × 黑漆乌木', c: { wTop: '#ffffff', wBot: '#e4e4e2', wPress: '#c8a45c', bTop: '#2c2c2c', bBot: '#050505', bPress: '#9a7b3a', text: '#222222', board: '#242220' } },
    celadon: { name: '青瓷冰玉', desc: '天青釉色 × 碧玉按音', c: { wTop: '#f7fffb', wBot: '#cfe6dc', wPress: '#7fbfae', bTop: '#2f5b52', bBot: '#14322c', bPress: '#3f8f7d', text: '#2d4f46', board: '#d8eae2' } },
    vermilion: { name: '朱砂漆金', desc: '朱红琴台 × 泥金按音', c: { wTop: '#fff8ec', wBot: '#efd9b8', wPress: '#e05a3a', bTop: '#5a1a12', bBot: '#200806', bPress: '#c9a14a', text: '#5a2d1c', board: '#7a231a' } },
    moon: { name: '月夜霜蓝', desc: '霜蓝键面 × 鎏金按音', c: { wTop: '#f6fbff', wBot: '#c5d8ec', wPress: '#6f9ed6', bTop: '#1e2a44', bBot: '#0a1020', bPress: '#d6b25e', text: '#24364f', board: '#16233c' } },
    sakura: { name: '樱雪粉黛', desc: '樱粉键面 × 绛红按音', c: { wTop: '#fffafc', wBot: '#f6dce4', wPress: '#e58aa4', bTop: '#6b3d4c', bBot: '#2e161f', bPress: '#c65d7b', text: '#5b3340', board: '#f3e1e8' } },
  };
  var PIANO_SKIN_ORDER = ['xuan', 'ebony', 'celadon', 'vermilion', 'moon', 'sakura'];
  var PIANO_SKIN_FIELDS = [
    { k: 'wTop', l: '白键亮面' }, { k: 'wBot', l: '白键暗面' }, { k: 'wPress', l: '白键按音' }, { k: 'bTop', l: '黑键亮面' },
    { k: 'bBot', l: '黑键暗面' }, { k: 'bPress', l: '黑键按音' }, { k: 'text', l: '键帽字色' }, { k: 'board', l: '琴台底色' },
  ];
  function normalizeHex(v, fb) {
    var s = String(v == null ? '' : v).trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) return ('#' + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2) + s.charAt(3) + s.charAt(3)).toLowerCase();
    return fb;
  }
  function hexRgb(h) {
    var s = normalizeHex(h, '#000000');
    return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
  }
  function rgbHex(r, g, b) {
    function q(n) { var v = Math.max(0, Math.min(255, Math.round(n))); return (v < 16 ? '0' : '') + v.toString(16); }
    return '#' + q(r) + q(g) + q(b);
  }
  function mixHex(a, b, t) {
    var A = hexRgb(a); var B = hexRgb(b); var k = Math.max(0, Math.min(1, Number(t) || 0));
    return rgbHex(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k);
  }
  function rgbaHex(h, a) { var c = hexRgb(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function hslHex(h, s, l) {
    var H = ((h % 360) + 360) % 360 / 360; var S = s / 100; var L = l / 100;
    function hue(p, q, t) { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
    var r; var g; var b;
    if (S === 0) { r = g = b = L; } else {
      var q2 = L < 0.5 ? L * (1 + S) : L + S - L * S; var p2 = 2 * L - q2;
      r = hue(p2, q2, H + 1 / 3); g = hue(p2, q2, H); b = hue(p2, q2, H - 1 / 3);
    }
    return rgbHex(r * 255, g * 255, b * 255);
  }
  function sanitizeSkinPalette(obj) {
    var base = PIANO_SKINS.xuan.c; var out = {};
    Object.keys(base).forEach(function (k) { out[k] = normalizeHex(obj && obj[k], base[k]); });
    return out;
  }
  function customPalette() { return sanitizeSkinPalette(GS.skinCustom); }
  function activeSkinPalette() {
    if (GS.pianoSkin === 'custom') return customPalette();
    var sk = PIANO_SKINS[GS.pianoSkin] || PIANO_SKINS.xuan;
    return sk.c;
  }
  function skinCssVars(c) {
    var wTop = c.wTop; var wBot = c.wBot; var wPress = c.wPress; var bTop = c.bTop; var bBot = c.bBot; var bPress = c.bPress;
    return {
      '--pk-w1': wTop, '--pk-w2': mixHex(wTop, wBot, 0.55), '--pk-w3': wBot,
      '--pk-wp1': mixHex(wPress, '#ffffff', 0.24), '--pk-wp2': wPress, '--pk-wp3': mixHex(wPress, '#000000', 0.12),
      '--pk-b1': bTop, '--pk-b2': mixHex(bTop, bBot, 0.68), '--pk-b3': bBot,
      '--pk-bp1': bPress, '--pk-bp2': mixHex(bPress, '#000000', 0.26),
      '--pk-border': mixHex(wBot, '#2a1f14', 0.35),
      '--pk-text': c.text, '--pk-muted': mixHex(c.text, wBot, 0.48),
      '--pk-hint': mixHex(bTop, '#fff7e6', 0.82), '--pk-hint-on': mixHex(bPress, '#ffffff', 0.86),
      '--pk-glow': rgbaHex(bPress, 0.55), '--pk-glow-soft': rgbaHex(bPress, 0.26),
      '--pk-accent': mixHex(bPress, '#000000', 0.12),
      '--pk-next-w1': mixHex(wPress, '#ffffff', 0.58), '--pk-next-w2': mixHex(wPress, '#ffffff', 0.24),
      '--pk-next-b1': mixHex(bPress, '#000000', 0.02), '--pk-next-b2': mixHex(bPress, '#000000', 0.32),
      '--pk-board1': mixHex(c.board, '#ffffff', 0.30), '--pk-board2': mixHex(c.board, '#000000', 0.03),
      '--pk-board-border': mixHex(c.board, '#2a1f14', 0.22),
    };
  }
  function skinThumbVars(c) {
    return '--pk-w1:' + c.wTop + ';--pk-w2:' + c.wBot + ';--pk-wp1:' + mixHex(c.wPress, '#ffffff', 0.25) +
      ';--pk-b1:' + c.bTop + ';--pk-b2:' + c.bBot + ';--pk-bp1:' + c.bPress + ';--pk-board1:' + c.board +
      ';--pk-border:' + mixHex(c.wBot, '#2a1f14', 0.35) + ';';
  }
  function skinThumbHtml(c) {
    var esc = function (x) { return String(x).replace(/[&<>"]/g, function (m) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m]; }); };
    return '<span class="gs-skin-thumb" style="' + esc(skinThumbVars(c)) + '"><i class="tw"></i><i class="tw"></i><i class="tw"></i><i class="tw"></i><i class="tb b1"></i><i class="tb b2"></i><i class="tb b3"></i></span>';
  }

  var GS = {
    mounted: false, root: null, floatDisc: null, nowBar: null,
    ctx: null, bus: null, master: null, volume: 0.82,
    timbre: 'piano', kbBase: 48, kbVel: 0.8, keyWidth: 42,
    pianoSkin: (function () { var sk = readStore(STORE_KEYS.pianoSkin, 'xuan'); return (sk === 'custom' || PIANO_SKINS[sk]) ? sk : 'xuan'; })(),
    skinCustom: (function () { var cu = readStore(STORE_KEYS.pianoSkinCustom, null); return (cu && typeof cu === 'object') ? sanitizeSkinPalette(cu) : null; })(),
    skinPanelOpen: false,
    sustain: false, spaceDown: false,
    voices: new Map(), activeMidis: new Set(), sustained: new Set(),
    pointerNotes: new Map(), kbDown: new Map(),
    keyEls: new Map(), noteNameMap: {},
    rec: { on: false, t0: 0, events: [], open: new Map(), timer: 0 },
    recordings: [], recSeq: 0,
    replay: { id: null, timers: [], voices: [] },
    demo: { playing: false, raf: 0, voices: [], timers: [], startCtx: 0, beatSec: 0, endT: 0, activeIdx: -1 },
    scoreIdx: 0, scoreSpeed: 1, scoreImportOpen: false,
    panelTab: 'results',
    searchDone: false,
    subPage: 'hall',
    favs: readStore(STORE_KEYS.favs, []),
    history: readStore(STORE_KEYS.history, []),
    searches: readStore(STORE_KEYS.searches, []),
    imported: (function () {
      var arr = readStore(STORE_KEYS.scores, []);
      return Array.isArray(arr) ? arr.filter(function (sc) { return sc && sc.title && Array.isArray(sc.notes) && sc.notes.length; }) : [];
    })(),
    lyricsCollapsed: Boolean(readStore(STORE_KEYS.lyrics, false)),
    downloads: (function () { var d = readStore(STORE_KEYS.downloads, {}); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; })(),
    downloading: {},
    follow: { active: false, idx: 0, sc: null, done: 0, total: 0 },
    metro: { on: false, bpm: 88, timer: 0, beat: 0, next: 0 },
    chordTimers: [],
  };

  var MP = {
    results: [], queue: [], idx: -1, song: null,
    lyrics: [], lyricIdx: -1, nowLyric: '', mode: 'loop', playing: false,
    seeking: false, loadSeq: 0, fallbackTried: false,
    native: false, nativePos: 0, nativeDur: 0, nativeUrl: '',
  };

  // ---- 安卓后台听歌（原生前台服务 + MediaPlayer） ----
  function bgNative() {
    try {
      var n = window.InkNative;
      if (n && typeof n.bgPlay === 'function') return n;
    } catch (_) { /* ignore */ }
    return null;
  }
  function bgIsNative() { return Boolean(MP.native && bgNative()); }
  function parseBgStatus(raw) {
    try {
      if (raw && typeof raw === 'object') return raw;
      return JSON.parse(raw || '{}') || {};
    } catch (_) { return {}; }
  }
  function bgCurrentPos() {
    if (MP.native) return Number(MP.nativePos) || 0;
    return audioEl ? audioEl.currentTime || 0 : 0;
  }
  function bgCurrentDur() {
    if (MP.native) {
      if (MP.nativeDur && isFinite(MP.nativeDur) && MP.nativeDur > 0) return MP.nativeDur;
      return MP.song && MP.song.dur ? MP.song.dur : 0;
    }
    return audioEl && isFinite(audioEl.duration) ? audioEl.duration : (MP.song ? MP.song.dur : 0);
  }
  function persistCurrent() {
    try {
      writeStore('moyun.gs.current', { song: MP.song, queue: MP.queue.slice(0, 60), idx: MP.idx, mode: MP.mode, at: Date.now() });
    } catch (_) { /* ignore */ }
  }
  function restoreNativeSong(st) {
    var saved = readStore('moyun.gs.current', null);
    var song = null;
    if (saved && saved.song && saved.song.name === st.title) song = saved.song;
    if (!song && st.title) {
      song = { id: (saved && saved.song && saved.song.id) || 0, name: st.title, artist: st.artist || '', album: '', dur: Math.round((Number(st.duration) || 0) / 1000) };
    }
    MP.song = song;
    if (saved && saved.queue && saved.queue.length) {
      MP.queue = saved.queue;
      MP.idx = saved.idx != null ? saved.idx : -1;
      MP.mode = saved.mode || 'loop';
    } else if (song) {
      MP.queue = [song];
      MP.idx = 0;
    }
    if (song) {
      setNowPlayingUI(song);
      if (song.id) fetchLyrics(song, ++MP.loadSeq);
    }
  }
  function handleBgError() {
    if (!MP.song) return;
    var n = bgNative();
    if (!MP.fallbackTried && n) {
      MP.fallbackTried = true;
      var outer = 'https://music.163.com/song/media/outer/url?id=' + MP.song.id + '.mp3';
      if (api && api.music && typeof api.music.proxy === 'function') {
        try { var p = api.music.proxy(outer); if (p) outer = p; } catch (_) { /* ignore */ }
      }
      MP.native = true;
      MP.nativeUrl = outer;
      MP.nativePos = 0;
      MP.nativeDur = MP.song.dur || 0;
      MP.playing = true;
      try { n.bgPlay(outer, MP.song.name || '', MP.song.artist || ''); } catch (_) { /* ignore */ }
      syncPlayState();
      return;
    }
    MP.playing = false;
    MP.native = false;
    syncPlayState();
    setNowPlayingUI(MP.song);
    MP.failStreak = (MP.failStreak || 0) + 1;
    if (MP.queue.length > 1 && MP.failStreak < MP.queue.length) {
      toast('「' + MP.song.name + '」暂时无法播放，已自动切到下一首', 'error');
      playQueueAt((MP.idx + 1) % MP.queue.length);
    } else {
      MP.failStreak = 0;
      toast('无法播放「' + MP.song.name + '」（会员专享或版权限制），换一首免费曲目试试', 'error');
    }
  }
  function handleBgEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    var type = ev.type;
    if (type === 'state' || type === 'time') {
      if (MP.song) MP.native = true;
      MP.playing = Boolean(ev.playing);
      if (ev.position != null) MP.nativePos = (Number(ev.position) || 0) / 1000;
      if (ev.duration && Number(ev.duration) > 0) MP.nativeDur = Number(ev.duration) / 1000;
      if (type === 'state') {
        syncPlayState();
        syncAudioUI();
      } else {
        syncAudioUI();
        updateLyricAt(MP.nativePos);
      }
      return;
    }
    if (type === 'ended') { onAudioEnded(); return; }
    if (type === 'error') { handleBgError(); return; }
    if (type === 'prev') { queueShift(-1); return; }
    if (type === 'next') { queueShift(1); return; }
    if (type === 'stop') {
      if (MP.native) { MP.native = false; MP.playing = false; syncPlayState(); }
      return;
    }
  }
  window.__moyunBgEvent = handleBgEvent;
  function syncNativeNow() {
    var n = bgNative();
    if (!n) return;
    var st = parseBgStatus(n.bgStatus ? n.bgStatus() : '{}');
    if (st && st.active) {
      MP.native = true;
      MP.playing = Boolean(st.playing);
      MP.nativePos = (Number(st.position) || 0) / 1000;
      if (st.duration && Number(st.duration) > 0) MP.nativeDur = Number(st.duration) / 1000;
      if (!MP.song && st.title) restoreNativeSong(st);
      syncAudioUI();
      updateLyricAt(MP.nativePos);
      syncPlayState();
    } else if (MP.native) {
      MP.native = false;
      MP.playing = false;
      syncPlayState();
    }
  }
  window.__moyunBgSync = syncNativeNow;
  rebuildScores();

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function toast(msg, type) {
    if (typeof window.InkToast === 'function') { window.InkToast(msg, type); return; }
    console.log('[gaoshan]', msg);
  }
  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    var m = Math.floor(sec / 60), s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function midiName(m) { return PC_NAMES[m % 12] + (Math.floor(m / 12) - 1); }

  // =========================================================================
  // 音频引擎：合成音色 + 混响 + 压缩
  // =========================================================================
  function makeImpulse(ctx, seconds, decay) {
    var len = Math.floor(ctx.sampleRate * seconds);
    var buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  function ensureAudio() {
    if (GS.ctx) {
      if (GS.ctx.state === 'suspended') { try { GS.ctx.resume(); } catch (_) {} }
      return GS.ctx;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { toast('当前环境不支持 WebAudio，无法发声', 'error'); return null; }
    var ctx = new AC();
    var bus = ctx.createGain(); bus.gain.value = 1;
    var dry = ctx.createGain(); dry.gain.value = 0.9;
    var conv = ctx.createConvolver(); conv.buffer = makeImpulse(ctx, 2.0, 2.4);
    var wet = ctx.createGain(); wet.gain.value = 0.24;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 18; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.22;
    var master = ctx.createGain(); master.gain.value = GS.volume;
    bus.connect(dry); dry.connect(comp);
    bus.connect(conv); conv.connect(wet); wet.connect(comp);
    comp.connect(master); master.connect(ctx.destination);
    GS.ctx = ctx; GS.bus = bus; GS.master = master;
    return ctx;
  }
  function freqOf(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  var _noiseCache = null;
  function noiseBuffer(ctx) {
    if (_noiseCache && _noiseCache.ctx === ctx) return _noiseCache.buf;
    var len = Math.floor(ctx.sampleRate * 0.12);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    _noiseCache = { ctx: ctx, buf: buf };
    return buf;
  }

  // 创建一个发声体；返回 { release(tRel) }
  function buildVoice(actx, dest, midi, vel, timbre, t0, offline) {
    var spec = TIMBRES[timbre] || TIMBRES.piano;
    var f = freqOf(midi);
    var out = actx.createGain();
    var peak = Math.max(0.04, Math.min(1, vel)) * spec.gain;
    out.gain.setValueAtTime(0.0001, t0);
    out.gain.linearRampToValueAtTime(peak, t0 + spec.attack);
    out.gain.setTargetAtTime(peak * spec.sustain, t0 + spec.attack, spec.hold / 3);
    var oscs = [];
    spec.partials.forEach(function (p) {
      var osc = actx.createOscillator();
      osc.type = p.type || 'sine';
      osc.frequency.setValueAtTime(f * p.ratio, t0);
      var g = actx.createGain();
      g.gain.setValueAtTime(p.gain, t0);
      if (p.decay) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, p.gain * 0.02), t0 + p.decay);
      osc.connect(g); g.connect(out);
      osc.start(t0);
      oscs.push(osc);
    });
    if (spec.noise) {
      var src = actx.createBufferSource();
      src.buffer = noiseBuffer(actx);
      var nf = actx.createBiquadFilter();
      nf.type = 'bandpass'; nf.frequency.value = spec.noise.freq; nf.Q.value = 1.1;
      var ng = actx.createGain();
      ng.gain.setValueAtTime(spec.noise.gain * vel, t0);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + spec.noise.dur);
      src.connect(nf); nf.connect(ng); ng.connect(out);
      src.start(t0); src.stop(t0 + spec.noise.dur + 0.03);
    }
    out.connect(dest);
    var released = false;
    return {
      release: function (tRel) {
        if (released) return;
        released = true;
        var tr = Math.max(actx.currentTime, tRel || actx.currentTime);
        try {
          out.gain.cancelScheduledValues(tr);
          out.gain.setTargetAtTime(0.0001, tr, spec.release / 3);
          oscs.forEach(function (o) { try { o.stop(tr + spec.release * 1.7 + 0.06); } catch (_) {} });
          if (!offline) {
            var waitMs = Math.max(60, (tr - actx.currentTime + spec.release * 1.7 + 0.3) * 1000);
            setTimeout(function () { try { out.disconnect(); } catch (_) {} }, waitMs);
          }
        } catch (_) {}
      },
    };
  }

  // =========================================================================
  // 弹奏：noteOn / noteOff / 延音
  // =========================================================================
  function noteOn(midi, vel, source, timbreOverride) {
    if (midi == null || midi < MIDI_MIN || midi > MIDI_MAX) return;
    vel = vel == null ? 0.8 : Math.max(0.05, Math.min(1, vel));
    var ctx = ensureAudio();
    if (!ctx) return;
    if (GS.voices.has(midi)) releaseVoice(midi, 0.06);
    GS.sustained.delete(midi);
    var t = ctx.currentTime;
    var v = buildVoice(ctx, GS.bus, midi, vel, timbreOverride || GS.timbre, t, false);
    v.midi = midi;
    GS.voices.set(midi, v);
    GS.activeMidis.add(midi);
    if (source === 'user') recordNoteOn(midi, t, vel);
    paintKey(midi, true);
    rippleKey(midi);
    if (source === 'user') followOnNote(midi);
  }

  function releaseVoice(midi, releaseSec) {
    var v = GS.voices.get(midi);
    if (!v) return;
    GS.voices.delete(midi);
    var ctx = GS.ctx;
    var now = ctx ? ctx.currentTime : 0;
    v.release(now + (releaseSec || 0.02));
  }

  function noteOff(midi) {
    if (midi == null) return;
    if (!GS.activeMidis.has(midi)) return;
    GS.activeMidis.delete(midi);
    paintKey(midi, false);
    if (GS.sustain) {
      GS.sustained.add(midi);
      recordNoteOff(midi);
      return;
    }
    releaseVoice(midi, 0.04);
    recordNoteOff(midi);
  }

  function setSustain(on) {
    GS.sustain = Boolean(on);
    if (!GS.sustain) {
      GS.sustained.forEach(function (m) { releaseVoice(m, 0.06); });
      GS.sustained.clear();
    }
    var btn = GS.root && $('#gs-sustain-btn', GS.root);
    if (btn) {
      btn.textContent = '延音 ' + (GS.sustain ? '开' : '关');
      btn.classList.toggle('on', GS.sustain);
    }
  }

  // =========================================================================
  // 键盘 DOM 与交互
  // =========================================================================
  var pianoKeys = [];
  var whiteCount = 0;
  function buildKeyLayout() {
    var whiteIdx = 0;
    pianoKeys = [];
    for (var m = MIDI_MIN; m <= MIDI_MAX; m++) {
      var pc = m % 12;
      var black = BLACK_PCS.indexOf(pc) !== -1;
      var info;
      if (!black) { info = { midi: m, black: false, wi: whiteIdx }; whiteIdx++; }
      else info = { midi: m, black: true, wi: whiteIdx - 1 };
      pianoKeys.push(info);
    }
    whiteCount = whiteIdx;
  }

  function renderPiano() {
    var piano = GS.root && $('#gs-piano', GS.root);
    if (!piano) return;
    buildKeyLayout();
    var html = '';
    pianoKeys.forEach(function (k) {
      var name = midiName(k.midi);
      var pc = k.midi % 12;
      var isC = pc === 0;
      var label = isC ? '<span class="gs-key-name is-c">' + name + '</span>' : '';
      if (k.black) {
        html += '<div class="gs-key gs-key-black" data-midi="' + k.midi + '" role="button" aria-label="' + name + '">' +
          '<span class="gs-key-hint"></span></div>';
      } else {
        html += '<div class="gs-key gs-key-white" data-midi="' + k.midi + '" role="button" aria-label="' + name + '">' +
          '<span class="gs-key-hint"></span>' + label + '</div>';
      }
    });
    piano.innerHTML = html;
    GS.keyEls = new Map();
    $$('.gs-key', piano).forEach(function (el) { GS.keyEls.set(Number(el.dataset.midi), el); });
    relayoutPiano();
    refreshKeyHints();
    centerPiano(60);
  }

  function relayoutPiano() {
    var kw = GS.keyWidth;
    var kh = Math.round(Math.max(176, Math.min(220, kw * 4.6)));
    var bw = Math.round(kw * 0.62);
    var piano = GS.root && $('#gs-piano', GS.root);
    if (!piano) return;
    piano.style.width = (whiteCount * kw) + 'px';
    piano.style.height = kh + 'px';
    piano.style.setProperty('--kw', kw + 'px');
    pianoKeys.forEach(function (k) {
      var el = GS.keyEls.get(k.midi);
      if (!el) return;
      if (k.black) {
        el.style.left = ((k.wi + 1) * kw - Math.round(bw / 2)) + 'px';
        el.style.width = bw + 'px';
        el.style.height = Math.round(kh * 0.62) + 'px';
      } else {
        el.style.left = (k.wi * kw) + 'px';
        el.style.width = kw + 'px';
        el.style.height = kh + 'px';
      }
    });
  }

  function refreshKeyHints() {
    GS.keyEls.forEach(function (el, midi) {
      var hint = el.querySelector('.gs-key-hint');
      if (!hint) return;
      var off = midi - GS.kbBase;
      var label = KEY_MAP && KEY_LABEL[off];
      hint.textContent = label || '';
      el.classList.toggle('is-mapped', Boolean(label));
      el.classList.toggle('in-range', off >= 0 && off <= 28);
    });
    var octLabel = GS.root && $('#gs-oct-label', GS.root);
    if (octLabel) octLabel.textContent = '键位 ' + midiName(GS.kbBase) + ' – ' + midiName(GS.kbBase + 28);
  }

  // ---- 钢琴皮肤应用与面板渲染 ----
  function applyPianoSkin() {
    if (!GS.root) return;
    var scroller = $('#gs-piano-scroll', GS.root);
    if (!scroller) return;
    var pal = activeSkinPalette();
    var vars = skinCssVars(pal);
    Object.keys(vars).forEach(function (k) { scroller.style.setProperty(k, vars[k]); });
    scroller.dataset.skin = GS.pianoSkin;
    var piano = $('#gs-piano', GS.root);
    if (piano) piano.dataset.skin = GS.pianoSkin;
    var btn = $('#gs-skin-btn', GS.root);
    if (btn) { var nm = GS.pianoSkin === 'custom' ? '自定义' : (PIANO_SKINS[GS.pianoSkin] || PIANO_SKINS.xuan).name; btn.title = '钢琴皮肤：' + nm + '（点击换肤 / 自定义配色）'; }
  }
  function renderSkinPanel() {
    var host = GS.root && $('#gs-skin-panel', GS.root);
    if (!host) return;
    host.hidden = !GS.skinPanelOpen;
    var btn = $('#gs-skin-btn', GS.root);
    if (btn) btn.classList.toggle('on', GS.skinPanelOpen);
    if (!GS.skinPanelOpen) return;
    var cur = GS.pianoSkin;
    var html = '<div class="gs-skin-head"><div><b>钢琴皮肤</b><span>点选预设立即换肤 · 自定义配色自动保存在本机</span></div>' +
      '<button type="button" class="btn btn-sm" data-gs="skin-close">收起</button></div><div class="gs-skin-presets">';
    PIANO_SKIN_ORDER.forEach(function (id) {
      var sk = PIANO_SKINS[id];
      html += '<button type="button" class="gs-skin-chip' + (cur === id ? ' on' : '') + '" data-gs="skin" data-skin="' + id + '" title="' + sk.name + ' · ' + sk.desc + '">' +
        skinThumbHtml(sk.c) + '<b>' + sk.name + '</b></button>';
    });
    var cc = customPalette();
    html += '<button type="button" class="gs-skin-chip gs-skin-chip-custom' + (cur === 'custom' ? ' on' : '') + '" data-gs="skin-custom" title="自定义 · 自选 8 色配色盘"><span class="gs-skin-thumb-wrap" id="gs-skin-custom-thumb">' +
      skinThumbHtml(cc) + '</span><b>自定义</b></button></div>';
    if (cur === 'custom') {
      html += '<div class="gs-skin-editor">';
      PIANO_SKIN_FIELDS.forEach(function (f) {
        html += '<label class="gs-skin-color"><span>' + f.l + '</span><em class="gs-skin-hex" data-hex-for="' + f.k + '">' + cc[f.k] + '</em><input type="color" data-gs-skin="' + f.k + '" value="' + cc[f.k] + '" aria-label="' + f.l + '"></label>';
      });
      html += '</div><div class="gs-skin-editor-foot"><span class="gs-skin-tip">拖动取色器即时生效，当前配色已自动保存为「自定义」琴肤；下方琴键实时预览。</span>' +
        '<button type="button" class="btn btn-sm" data-gs="skin-random">✦ 随机国风配色</button>' +
        '<button type="button" class="btn btn-sm" data-gs="skin-reset">恢复默认宣纸</button></div>';
    } else {
      var sk2 = PIANO_SKINS[cur] || PIANO_SKINS.xuan;
      html += '<div class="gs-skin-editor-foot"><span class="gs-skin-tip">当前：' + sk2.name + ' · ' + sk2.desc + '。点「自定义」可调出 8 色配色盘（白键亮/暗/按音、黑键亮/暗/按音、键帽字色、琴台底色）。</span></div>';
    }
    host.innerHTML = html;
  }
  function setPianoSkin(id, silent) {
    if (id === 'custom') {
      if (!GS.skinCustom) {
        GS.skinCustom = sanitizeSkinPalette(activeSkinPalette());
        writeStore(STORE_KEYS.pianoSkinCustom, GS.skinCustom);
      }
      GS.pianoSkin = 'custom';
    } else if (PIANO_SKINS[id]) {
      GS.pianoSkin = id;
    } else return;
    writeStore(STORE_KEYS.pianoSkin, GS.pianoSkin);
    applyPianoSkin();
    renderSkinPanel();
    if (!silent) toast('琴肤切换：' + (GS.pianoSkin === 'custom' ? '自定义' : PIANO_SKINS[GS.pianoSkin].name));
  }
  function randomPianoSkin() {
    var h = Math.floor(Math.random() * 360);
    var h2 = (h + (Math.random() < 0.5 ? 155 : 28) + Math.floor(Math.random() * 36)) % 360;
    var h3 = (h + 180 + Math.floor(Math.random() * 50)) % 360;
    GS.skinCustom = sanitizeSkinPalette({
      wTop: hslHex(h, 52, 97), wBot: hslHex(h, 42, 86), wPress: hslHex(h2, 58, 62),
      bTop: hslHex(h3, 34, 27), bBot: hslHex(h3, 40, 10), bPress: hslHex(h2, 62, 48),
      text: hslHex(h, 36, 24), board: hslHex(h, 32, 82),
    });
    GS.pianoSkin = 'custom';
    writeStore(STORE_KEYS.pianoSkinCustom, GS.skinCustom);
    writeStore(STORE_KEYS.pianoSkin, 'custom');
    applyPianoSkin();
    renderSkinPanel();
    toast('已生成随机国风琴肤，可继续微调八色');
  }

  function centerPiano(midi) {
    var scroller = GS.root && $('#gs-piano-scroll', GS.root);
    var el = GS.keyEls.get(midi);
    if (!scroller || !el) return;
    var left = el.offsetLeft || 0;
    scroller.scrollLeft = Math.max(0, left - scroller.clientWidth * 0.45);
  }

  function paintKey(midi, on) {
    var el = GS.keyEls.get(midi);
    if (el) el.classList.toggle('is-down', Boolean(on));
  }

  function rippleKey(midi) {
    var el = GS.keyEls.get(midi);
    if (!el) return;
    el.classList.remove('is-ping');
    // 触发重排以重播动画
    void el.offsetWidth;
    el.classList.add('is-ping');
    setTimeout(function () { el.classList.remove('is-ping'); }, 420);
  }

  function velocityFromEvent(el, e) {
    try {
      var r = el.getBoundingClientRect();
      var ratio = r.height ? (e.clientY - r.top) / r.height : 0.7;
      ratio = Math.max(0.12, Math.min(1, ratio));
      var isBlack = el.classList.contains('gs-key-black');
      return isBlack ? 0.62 + ratio * 0.32 : 0.55 + ratio * 0.45;
    } catch (_) { return 0.78; }
  }

  function keyFromEvent(e) {
    var el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || !el.closest) return null;
    return el.closest('.gs-key');
  }

  function onPianoPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    var key = e.target && e.target.closest ? e.target.closest('.gs-key') : null;
    if (!key) return;
    e.preventDefault();
    var midi = Number(key.dataset.midi);
    var vel = velocityFromEvent(key, e);
    GS.pointerNotes.set(e.pointerId, midi);
    noteOn(midi, vel, 'user');
  }
  function onWindowPointerMove(e) {
    if (!GS.pointerNotes.has(e.pointerId)) return;
    var key = keyFromEvent(e);
    if (!key) return;
    var midi = Number(key.dataset.midi);
    var cur = GS.pointerNotes.get(e.pointerId);
    if (midi === cur) return;
    noteOff(cur);
    GS.pointerNotes.set(e.pointerId, midi);
    noteOn(midi, velocityFromEvent(key, e), 'user');
  }
  function onWindowPointerUp(e) {
    if (!GS.pointerNotes.has(e.pointerId)) return;
    var midi = GS.pointerNotes.get(e.pointerId);
    GS.pointerNotes.delete(e.pointerId);
    noteOff(midi);
  }

  function isTypingTarget(t) {
    if (!t || !t.tagName) return false;
    var tag = t.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  function onKeyDown(e) {
    if (!GS.mounted) return;
    if (isTypingTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var modal = document.getElementById('modal-root');
    if (modal && modal.childElementCount > 0) return;
    var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === ' ') {
      if (GS.spaceDown) { e.preventDefault(); return; }
      e.preventDefault();
      GS.spaceDown = true;
      setSustain(true);
      return;
    }
    if (k === '[') { e.preventDefault(); shiftOctave(-1); return; }
    if (k === ']') { e.preventDefault(); shiftOctave(1); return; }
    var off = KEY_MAP[k];
    if (off === undefined) return;
    e.preventDefault();
    if (e.repeat || GS.kbDown.has(k)) return;
    GS.kbDown.set(k, off);
    noteOn(GS.kbBase + off, GS.kbVel, 'user');
  }
  function onKeyUp(e) {
    if (!GS.mounted) return;
    var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === ' ') { if (GS.spaceDown) { GS.spaceDown = false; setSustain(false); } return; }
    if (GS.kbDown.has(k)) {
      var off = GS.kbDown.get(k);
      GS.kbDown.delete(k);
      noteOff(GS.kbBase + off);
    }
  }
  function shiftOctave(dir) {
    var next = GS.kbBase + dir * 12;
    if (next < 24) next = 24;
    if (next > 76) next = 76;
    if (next === GS.kbBase) return;
    GS.kbBase = next;
    refreshKeyHints();
    centerPiano(GS.kbBase + 12);
  }

  // =========================================================================
  // 录音（事件录制 -> 回放 / 离线渲染导出 WAV）
  // =========================================================================
  function recordNoteOn(midi, ctxTime, vel) {
    if (!GS.rec.on) return;
    var t = Math.max(0, ctxTime - GS.rec.t0);
    if (GS.rec.open.has(midi)) {
      var prev = GS.rec.open.get(midi);
      GS.rec.events.push({ t: prev.t, midi: midi, dur: Math.max(0.06, t - prev.t), vel: prev.vel });
      GS.rec.open.delete(midi);
    }
    GS.rec.open.set(midi, { t: t, vel: vel });
  }
  function recordNoteOff(midi) {
    if (!GS.rec.on) return;
    var o = GS.rec.open.get(midi);
    if (!o) return;
    var now = GS.ctx ? Math.max(0, GS.ctx.currentTime - GS.rec.t0) : o.t;
    GS.rec.events.push({ t: o.t, midi: midi, dur: Math.max(0.06, now - o.t), vel: o.vel });
    GS.rec.open.delete(midi);
  }
  function recElapsed() {
    if (!GS.rec.on || !GS.ctx) return 0;
    return Math.max(0, GS.ctx.currentTime - GS.rec.t0);
  }
  function startRecording() {
    var ctx = ensureAudio();
    if (!ctx) return;
    stopReplay();
    GS.rec.on = true;
    GS.rec.t0 = ctx.currentTime;
    GS.rec.events = [];
    GS.rec.open = new Map();
    var btn = GS.root && $('#gs-rec-btn', GS.root);
    if (btn) { btn.textContent = '■ 停止录音'; btn.classList.add('is-recording'); }
    var timeEl = GS.root && $('#gs-rec-time', GS.root);
    clearInterval(GS.rec.timer);
    GS.rec.timer = setInterval(function () {
      if (timeEl) timeEl.textContent = fmtTime(recElapsed());
    }, 200);
    toast('开始录音，弹奏吧');
  }
  function stopRecording() {
    if (!GS.rec.on) return;
    GS.rec.on = false;
    clearInterval(GS.rec.timer);
    var ctx = GS.ctx;
    var endT = ctx ? Math.max(0.1, ctx.currentTime - GS.rec.t0) : 0.1;
    GS.rec.open.forEach(function (o, midi) {
      GS.rec.events.push({ t: o.t, midi: midi, dur: Math.max(0.1, endT - o.t), vel: o.vel });
    });
    GS.rec.open.clear();
    var btn = GS.root && $('#gs-rec-btn', GS.root);
    if (btn) { btn.textContent = '● 开始录音'; btn.classList.remove('is-recording'); }
    var events = GS.rec.events.slice().sort(function (a, b) { return a.t - b.t; });
    if (!events.length) {
      toast('录音为空：还没有弹奏任何音符', 'error');
      return;
    }
    GS.recSeq++;
    var rec = {
      id: 'rec-' + Date.now() + '-' + GS.recSeq,
      name: '录音 ' + GS.recSeq,
      dur: Math.max(events[events.length - 1].t + events[events.length - 1].dur, endT),
      events: events,
      timbre: GS.timbre,
      at: Date.now(),
    };
    GS.recordings.unshift(rec);
    if (GS.recordings.length > 12) GS.recordings.pop();
    renderRecordings();
    toast('录音完成，可回放或导出 WAV');
  }

  function replayRecording(id) {
    if (GS.replay.id === id) { stopReplay(); return; }
    var rec = GS.recordings.find(function (r) { return r.id === id; });
    if (!rec) return;
    var ctx = ensureAudio();
    if (!ctx) return;
    stopReplay();
    GS.rec.on = false;
    var btn = GS.root && $('#gs-rec-btn', GS.root);
    if (btn) { btn.textContent = '● 开始录音'; btn.classList.remove('is-recording'); }
    GS.replay.id = id;
    var t0 = ctx.currentTime + 0.08;
    rec.events.forEach(function (ev) {
      var startMs = Math.max(0, (t0 + ev.t - ctx.currentTime) * 1000);
      var durMs = Math.max(40, ev.dur * 1000);
      var tm1 = setTimeout(function () {
        var v = buildVoice(ctx, GS.bus, ev.midi, ev.vel, rec.timbre, ctx.currentTime, false);
        v.midi = ev.midi;
        GS.replay.voices.push(v);
        paintKey(ev.midi, true);
        var tm2 = setTimeout(function () {
          v.release(ctx.currentTime + 0.01);
          paintKey(ev.midi, false);
        }, durMs);
        GS.replay.timers.push(tm2);
      }, startMs);
      GS.replay.timers.push(tm1);
    });
    var endTimer = setTimeout(function () {
      GS.replay.id = null;
      renderRecordings();
    }, (t0 - ctx.currentTime + rec.dur) * 1000 + 600);
    GS.replay.timers.push(endTimer);
    renderRecordings();
  }
  function stopReplay() {
    GS.replay.timers.forEach(function (t) { clearTimeout(t); });
    GS.replay.timers = [];
    GS.replay.voices.forEach(function (v) { try { v.release(GS.ctx ? GS.ctx.currentTime + 0.02 : 0); } catch (_) {} });
    GS.replay.voices = [];
    GS.replay.id = null;
    if (GS.root) {
      $$('.gs-key.is-down', GS.root).forEach(function (k) { if (!GS.activeMidis.has(Number(k.dataset.midi))) k.classList.remove('is-down'); });
      renderRecordings();
    }
  }
  function removeRecording(id) {
    if (GS.replay.id === id) stopReplay();
    GS.recordings = GS.recordings.filter(function (r) { return r.id !== id; });
    renderRecordings();
  }

  function encodeWav(buffer) {
    var numCh = buffer.numberOfChannels, sr = buffer.sampleRate, len = buffer.length;
    var bytes = 44 + len * numCh * 2;
    var ab = new ArrayBuffer(bytes);
    var view = new DataView(ab);
    function ws(off, s) { for (var i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); }
    ws(0, 'RIFF'); view.setUint32(4, bytes - 8, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, numCh, true);
    view.setUint32(24, sr, true); view.setUint32(28, sr * numCh * 2, true); view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true); ws(36, 'data'); view.setUint32(40, len * numCh * 2, true);
    var chans = [];
    for (var c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c));
    var off = 44;
    for (var i = 0; i < len; i++) {
      for (var ch = 0; ch < numCh; ch++) {
        var s = Math.max(-1, Math.min(1, chans[ch][i]));
        view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        off += 2;
      }
    }
    return ab;
  }

  function exportRecordingWav(id) {
    var rec = GS.recordings.find(function (r) { return r.id === id; });
    if (!rec) return;
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) { toast('当前环境不支持离线渲染 WAV', 'error'); return; }
    var sr = 44100;
    var total = Math.max(0.6, rec.dur + 2.2);
    var off = new OAC(2, Math.ceil(sr * total), sr);
    var bus = off.createGain(); bus.gain.value = 1;
    var dry = off.createGain(); dry.gain.value = 0.9;
    var conv = off.createConvolver(); conv.buffer = makeImpulse(off, 1.6, 2.2);
    var wet = off.createGain(); wet.gain.value = 0.2;
    var comp = off.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 18; comp.ratio.value = 3.5;
    bus.connect(dry); dry.connect(comp); bus.connect(conv); conv.connect(wet); wet.connect(comp); comp.connect(off.destination);
    rec.events.forEach(function (ev) {
      var start = 0.06 + ev.t;
      var v = buildVoice(off, bus, ev.midi, ev.vel, rec.timbre, start, true);
      v.release(start + Math.max(0.08, ev.dur));
    });
    toast('正在渲染 WAV…');
    off.startRendering().then(function (buf) {
      var ab = encodeWav(buf);
      var blob = new Blob([ab], { type: 'audio/wav' });
      var stamp = new Date();
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      var name = '高山流水-录音-' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) + '-' + pad(stamp.getHours()) + pad(stamp.getMinutes()) + pad(stamp.getSeconds()) + '.wav';
      downloadBlob(blob, name);
      toast('已导出 WAV：' + name);
    }).catch(function (err) {
      toast('WAV 渲染失败：' + (err && err.message ? err.message : err), 'error');
    });
  }
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { try { a.remove(); } catch (_) {} URL.revokeObjectURL(url); }, 5000);
  }

  function renderRecordings() {
    var host = GS.root && $('#gs-recordings', GS.root);
    if (!host) return;
    if (!GS.recordings.length) {
      host.innerHTML = '<p class="gs-rec-empty">尚无录音。点「开始录音」弹一段，回放、下载 WAV 都留在这里。</p>';
      return;
    }
    host.innerHTML = GS.recordings.map(function (r, i) {
      var isPlaying = GS.replay.id === r.id;
      var tb = TIMBRES[r.timbre] ? TIMBRES[r.timbre].label : '钢琴';
      return '<div class="gs-rec-item' + (isPlaying ? ' is-playing' : '') + '">' +
        '<span class="gs-rec-idx">' + (i < 9 ? '0' : '') + (i + 1) + '</span>' +
        '<div class="gs-rec-info"><b>' + esc(r.name) + '</b><span>' + fmtTime(r.dur) + ' · ' + tb + ' · ' + r.events.length + ' 个音</span></div>' +
        '<button class="gs-mini-btn" type="button" data-gs="rec-play" data-id="' + r.id + '">' + (isPlaying ? '■ 停止' : '▶ 回放') + '</button>' +
        '<button class="gs-mini-btn" type="button" data-gs="rec-wav" data-id="' + r.id + '">导出 WAV</button>' +
        '<button class="gs-mini-btn danger" type="button" data-gs="rec-del" data-id="' + r.id + '">删除</button>' +
        '</div>';
    }).join('');
  }

  // =========================================================================
  // 简谱乐谱：渲染 / 示范演奏
  // =========================================================================
  function renderScoreTabs() {
    var host = GS.root && $('#gs-score-tabs', GS.root);
    if (!host) return;
    host.innerHTML = SCORES.map(function (sc, i) {
      return '<button type="button" class="gs-score-tab' + (i === GS.scoreIdx ? ' on' : '') + '" data-gs="score-pick" data-idx="' + i + '">' + esc(sc.title) + (sc.imported ? '<i class="gs-score-imp">导入</i>' : '') + '</button>';
    }).join('');
  }
  function renderScore() {
    var sc = SCORES[GS.scoreIdx];
    if (!sc) return;
    var titleEl = GS.root && $('#gs-score-title', GS.root);
    if (titleEl) titleEl.textContent = sc.title;
    var metaEl = GS.root && $('#gs-score-meta', GS.root);
    if (metaEl) {
      metaEl.innerHTML = '<span class="gs-score-sub">' + esc(sc.sub) + '</span>' +
        '<span>' + esc(sc.key) + '</span><span>4/4</span><span>♩=' + sc.tempo + '</span>' +
        '<span>音色 ' + (TIMBRES[sc.timbre] ? TIMBRES[sc.timbre].label : '古琴') + '</span>' +
        '<span>' + (sc.totalBeats / 4) + ' 小节 · ' + sc.timeline.length + ' 音</span>';
    }
    var sheet = GS.root && $('#gs-sheet', GS.root);
    if (sheet) {
      sheet.innerHTML = sc.tokensHtml;
      sheet.scrollLeft = 0;
    }
    renderScoreTabs();
    updateImportDeleteBtn();
    GS.demo.activeIdx = -1;
  }
  function setScoreActive(idx) {
    var sheet = GS.root && $('#gs-sheet', GS.root);
    if (!sheet) return;
    if (GS.demo.activeIdx === idx) return;
    var prev = sheet.querySelector('.gs-jp-token.on');
    if (prev) prev.classList.remove('on');
    GS.demo.activeIdx = idx;
    if (idx < 0) return;
    var el = sheet.querySelector('.gs-jp-token[data-ti="' + idx + '"]');
    if (!el) return;
    el.classList.add('on');
    var wrap = GS.root && $('#gs-sheet-wrap', GS.root);
    if (wrap) {
      var left = el.offsetLeft - wrap.clientWidth / 2 + el.offsetWidth / 2;
      var max = Math.max(0, sheet.scrollWidth - wrap.clientWidth);
      var target = Math.max(0, Math.min(max, left));
      if (Math.abs(target - wrap.scrollLeft) > wrap.clientWidth * 0.25) wrap.scrollLeft = target;
    }
  }
  function stopScoreDemo(silent) {
    GS.demo.playing = false;
    if (GS.demo.raf) clearTimeout(GS.demo.raf);
    GS.demo.raf = 0;
    GS.demo.timers.forEach(function (t) { clearTimeout(t); });
    GS.demo.timers = [];
    GS.demo.voices.forEach(function (v) { try { v.release(GS.ctx ? GS.ctx.currentTime + 0.03 : 0); } catch (_) {} });
    GS.demo.voices = [];
    setScoreActive(-1);
    // 清除示范遗留的按键高亮
    GS.keyEls.forEach(function (el, midi) { if (!GS.activeMidis.has(midi)) el.classList.remove('is-down'); });
    var btn = GS.root && $('#gs-demo-btn', GS.root);
    if (btn) btn.textContent = '▶ 示范演奏';
    if (!silent && GS.root) {
      var bar = GS.root.querySelector('.gs-score-progress i');
      if (bar) bar.style.width = '0%';
    }
  }
  function playScoreDemo() {
    if (GS.demo.playing) { stopScoreDemo(); return; }
    var ctx = ensureAudio();
    if (!ctx) return;
    var sc = SCORES[GS.scoreIdx];
    if (!sc || !sc.timeline.length) return;
    stopReplay();
    stopScoreDemo(true);
    var beatSec = 60 / sc.tempo / GS.scoreSpeed;
    var lead = 0.18;
    var t0 = ctx.currentTime + lead;
    GS.demo.playing = true;
    GS.demo.startCtx = t0;
    GS.demo.beatSec = beatSec;
    GS.demo.endT = sc.totalBeats * beatSec;
    GS.demo.voices = [];
    GS.demo.timers = [];
    sc.timeline.forEach(function (n) {
      if (n.midi == null) return;
      var when = t0 + n.t * beatSec;
      var dur = n.dur * beatSec * 0.94;
      var v = buildVoice(ctx, GS.bus, n.midi, 0.7, sc.timbre, when, false);
      v.release(when + Math.max(0.12, dur));
      GS.demo.voices.push(v);
      var ms = Math.max(0, (when - ctx.currentTime) * 1000);
      GS.demo.timers.push(setTimeout(function () { paintKey(n.midi, true); rippleKey(n.midi); }, ms));
      GS.demo.timers.push(setTimeout(function () { paintKey(n.midi, false); }, ms + Math.max(80, dur * 1000)));
    });
    var btn = GS.root && $('#gs-demo-btn', GS.root);
    if (btn) btn.textContent = '■ 停止示范';
    var bar = GS.root && GS.root.querySelector('.gs-score-progress i');
    function loop() {
      if (!GS.demo.playing) return;
      var el = ctx.currentTime - GS.demo.startCtx;
      if (el >= 0) {
        var idx = -1;
        for (var i = 0; i < sc.timeline.length; i++) {
          var n = sc.timeline[i];
          if (el >= n.t * beatSec && el < (n.t + n.dur) * beatSec) { idx = n.i; break; }
          if (el < n.t * beatSec) break;
        }
        setScoreActive(idx);
        if (bar) bar.style.width = Math.min(100, (el / GS.demo.endT) * 100) + '%';
      }
      if (el >= GS.demo.endT + 0.7) { stopScoreDemo(); return; }
      GS.demo.raf = setTimeout(loop, 40);
    }
    loop();
  }

  // =========================================================================
  // 在线曲库播放器
  // =========================================================================
  function ensureAudioEl() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = 'auto';
    audioEl.volume = 0.8;
    audioEl.addEventListener('timeupdate', onAudioTime);
    audioEl.addEventListener('durationchange', function () { syncAudioUI(); });
    audioEl.addEventListener('loadedmetadata', function () { syncAudioUI(); });
    audioEl.addEventListener('play', function () { MP.playing = true; syncPlayState(); });
    audioEl.addEventListener('pause', function () { MP.playing = false; syncPlayState(); });
    audioEl.addEventListener('ended', onAudioEnded);
    audioEl.addEventListener('error', function () {
      if (!MP.song) return;
      if (!MP.fallbackTried) {
        MP.fallbackTried = true;
        var outer = 'https://music.163.com/song/media/outer/url?id=' + MP.song.id + '.mp3';
        if (api && api.music && typeof api.music.proxy === 'function') {
          try { var proxiedOuter = api.music.proxy(outer); if (proxiedOuter) outer = proxiedOuter; } catch (_) { /* ignore */ }
        }
        if (audioEl.src !== outer) {
          audioEl.src = outer;
          audioEl.load();
          var p = audioEl.play();
          if (p && p.catch) p.catch(function () {});
          return;
        }
      }
      MP.playing = false;
      syncPlayState();
      toast('该曲目无法播放（可能为会员专享或版权限制），试试其他曲目', 'error');
    });
    return audioEl;
  }

  function musicApi(url) {
    if (!api || !api.music || typeof api.music.api !== 'function') {
      return Promise.reject(new Error('当前环境未提供在线曲库接口'));
    }
    return api.music.api(url);
  }

  async function searchMusic(query, opts) {
    var q = String(query || '').trim();
    if (!q) { toast('请输入曲名或歌手'); return; }
    if (!(opts && opts.remember === false)) rememberSearch(q);
    MP.results = [];
    GS.panelTab = 'results';
    renderPanel();
    var host = GS.root && $('#gs-results', GS.root);
    if (host) host.innerHTML = '<p class="gs-list-msg">正在搜索「' + esc(q) + '」…</p>';
    try {
      var url = 'https://music.163.com/api/search/get/web?csrf_token=&s=' + encodeURIComponent(q) + '&type=1&offset=0&total=true&limit=24';
      var data = await musicApi(url);
      var songs = (data && data.result && data.result.songs) || [];
      MP.results = songs.map(function (s) {
        var fee = s.fee == null ? 0 : s.fee;
        return {
          id: s.id,
          name: s.name || '未命名',
          artist: (s.artists || []).map(function (a) { return a.name; }).filter(Boolean).join(' / ') || '佚名',
          album: (s.album && s.album.name) || '',
          dur: Math.round((s.duration || 0) / 1000),
          fee: fee,
          vip: fee === 1 || fee === 3 || fee === 4,
        };
      });
      // 免费曲目优先展示，会员专享曲目标记后置
      MP.results.sort(function (a, b) { return (a.vip ? 1 : 0) - (b.vip ? 1 : 0); });
      if (!MP.results.length) {
        if (host) host.innerHTML = '<p class="gs-list-msg">没有找到「' + esc(q) + '」的曲目，换个关键词试试。</p>';
      } else {
        renderResults();
      }
    } catch (err) {
      MP.results = FALLBACK_SONGS.slice();
      toast('在线曲库连接失败：' + (err && err.message ? err.message : err), 'error');
      renderResults(true);
    }
  }

  // ---- 搜索历史 / 收藏 / 最近听过 ----
  function isFav(id) { return GS.favs.some(function (s) { return s.id === id; }); }
  function persistFavs() { writeStore(STORE_KEYS.favs, GS.favs); }
  function toggleFav(song) {
    if (!song || song.id == null) return;
    var i = GS.favs.findIndex(function (s) { return s.id === song.id; });
    if (i === -1) { GS.favs.unshift(Object.assign({}, song)); toast('已收藏：' + song.name); }
    else { GS.favs.splice(i, 1); toast('已取消收藏：' + song.name); }
    persistFavs();
    renderFavButton();
    renderResults();
    renderPanel();
  }
  function pushHistory(song) {
    if (!song || song.id == null) return;
    GS.history = [Object.assign({}, song)].concat(GS.history.filter(function (s) { return s.id !== song.id; })).slice(0, 50);
    writeStore(STORE_KEYS.history, GS.history);
    renderPanel();
  }
  function rememberSearch(q) {
    q = String(q || '').trim();
    if (!q) return;
    GS.searches = [q].concat(GS.searches.filter(function (x) { return x !== q; })).slice(0, 15);
    writeStore(STORE_KEYS.searches, GS.searches);
    renderSearchHistory();
    renderPanel();
  }
  function renderSearchHistory() {
    var host = GS.root && $('#gs-search-hist', GS.root);
    if (!host) return;
    if (!GS.searches.length) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    host.innerHTML = '<span class="gs-hist-label">最近搜索</span>' + GS.searches.slice(0, 8).map(function (q) {
      return '<span class="gs-hist-chip"><button type="button" data-gs="search-hist" data-q="' + esc(q) + '">' + esc(q) + '</button><i data-gs="search-del" data-q="' + esc(q) + '" title="删除这条搜索">×</i></span>';
    }).join('') + '<button type="button" class="gs-hist-clear" data-gs="search-clear">清空</button>';
  }
  function listBySrc(src) {
    if (src === 'results') return MP.results;
    if (src === 'queue') return MP.queue;
    if (src === 'favs') return GS.favs;
    if (src === 'history') return GS.history;
    return [];
  }
  function songRow(s, i, src, on) {
    var fav = isFav(s.id);
    var no = on && MP.playing ? '♪' : (i + 1 < 10 ? '0' : '') + (i + 1);
    var go = on ? (MP.playing ? '播放中' : '已暂停') : (src === 'queue' ? '切歌' : '点播');
    return '<div class="gs-song' + (on ? ' on' : '') + '" data-gs="song" data-src="' + src + '" data-i="' + i + '">' +
      '<span class="gs-song-no">' + no + '</span>' +
      '<div class="gs-song-main"><b>' + esc(s.name) + (s.vip ? ' <i class="gs-vip">会员</i>' : '') + '</b><span>' + esc(s.artist) + (s.album ? ' · ' + esc(s.album) : '') + '</span></div>' +
      '<span class="gs-song-dur">' + fmtTime(s.dur) + '</span>' +
      (function () {
        var dl = Boolean(GS.downloads && GS.downloads[String(s.id)]);
        var busy = Boolean(GS.downloading && GS.downloading[s.id]);
        return '<button type="button" class="gs-dl-btn' + (dl ? ' on' : '') + (busy ? ' busy' : '') + '" data-gs="dl-song" data-id="' + s.id + '" data-src="' + src + '" data-i="' + i + '" title="' + (busy ? '正在下载…' : (dl ? '已下载 · 点击重新下载' : '下载到本地')) + '" aria-label="下载到本地">' + (busy ? '…' : (dl ? '✓' : '↓')) + '</button>';
      })() +
      '<button type="button" class="gs-fav-btn' + (fav ? ' on' : '') + '" data-gs="fav-toggle" data-id="' + s.id + '" data-src="' + src + '" data-i="' + i + '" title="' + (fav ? '取消收藏' : '收藏') + '" aria-label="' + (fav ? '取消收藏' : '收藏') + '">' + (fav ? '★' : '☆') + '</button>' +
      '<span class="gs-song-go">' + go + '</span>' +
      '</div>';
  }
  function renderResults(isFallback) {
    var host = GS.root && $('#gs-results', GS.root);
    if (!host) return;
    if (!MP.results.length) {
      host.innerHTML = '<p class="gs-list-msg">在上方输入曲名或点选曲风，即可畅听线上国风曲库。</p>';
      return;
    }
    host.innerHTML = (isFallback ? '<p class="gs-list-msg">在线曲库暂不可达，以下为「古曲精选」离线推荐：</p>' : '') +
      MP.results.map(function (s, i) {
        return songRow(s, i, 'results', Boolean(MP.song && MP.song.id === s.id));
      }).join('');
  }
  function renderQueue() {
    var host = GS.root && $('#gs-queue', GS.root);
    if (!host) return;
    if (!MP.queue.length) {
      host.innerHTML = '<p class="gs-list-msg">队列还是空的，去搜索一首听听。</p>';
      return;
    }
    host.innerHTML = MP.queue.map(function (s, i) {
      return songRow(s, i, 'queue', i === MP.idx);
    }).join('');
  }
  function renderFavs() {
    var host = GS.root && $('#gs-favs', GS.root);
    if (!host) return;
    if (!GS.favs.length) {
      host.innerHTML = '<p class="gs-list-msg">还没有收藏。点曲目右侧的 ☆ 即可收藏，常听的古曲会留在这里。</p>';
      return;
    }
    host.innerHTML = GS.favs.map(function (s, i) {
      return songRow(s, i, 'favs', Boolean(MP.song && MP.song.id === s.id));
    }).join('');
  }
  function renderHistory() {
    var host = GS.root && $('#gs-history', GS.root);
    if (!host) return;
    if (!GS.history.length) {
      host.innerHTML = '<p class="gs-list-msg">还没有听过的曲子。播放任意一首后，会自动记录在这里（最多 50 首）。</p>';
      return;
    }
    host.innerHTML = GS.history.map(function (s, i) {
      return songRow(s, i, 'history', Boolean(MP.song && MP.song.id === s.id));
    }).join('');
  }
  function renderSearches() {
    var host = GS.root && $('#gs-searches', GS.root);
    if (!host) return;
    if (!GS.searches.length) {
      host.innerHTML = '<p class="gs-list-msg">暂无搜索历史。</p>';
      return;
    }
    host.innerHTML = '<div class="gs-store-searches">' + GS.searches.map(function (q) {
      return '<span class="gs-store-chip"><button type="button" data-gs="search-hist" data-q="' + esc(q) + '">' + esc(q) + '</button><i data-gs="search-del" data-q="' + esc(q) + '" title="删除">×</i></span>';
    }).join('') + '</div><div class="gs-store-actions"><button type="button" class="btn btn-sm" data-gs="search-clear">清空搜索历史</button></div>';
  }
  function renderPanel() {
    var host = GS.root;
    if (!host) return;
    $$('.gs-panel-tabs button', host).forEach(function (b) { b.classList.toggle('on', b.dataset.tab === GS.panelTab); });
    var map = { results: '#gs-results', queue: '#gs-queue', favs: '#gs-favs', history: '#gs-history', searches: '#gs-searches' };
    Object.keys(map).forEach(function (k) { var el = $(map[k], host); if (el) el.hidden = GS.panelTab !== k; });
    var fc = $('#gs-fav-count', host); if (fc) fc.textContent = String(GS.favs.length);
    var qc = $('#gs-queue-count', host); if (qc) qc.textContent = String(MP.queue.length);
    var hc = $('#gs-hist-count', host); if (hc) hc.textContent = String(GS.history.length);
    if (GS.panelTab === 'results') renderResults();
    else if (GS.panelTab === 'queue') renderQueue();
    else if (GS.panelTab === 'favs') renderFavs();
    else if (GS.panelTab === 'history') renderHistory();
    else if (GS.panelTab === 'searches') renderSearches();
  }

  function renderChips() {
    var host = GS.root && $('#gs-chips', GS.root);
    if (!host) return;
    host.innerHTML = QUICK_QUERIES.map(function (q) {
      return '<button type="button" class="gs-chip" data-gs="chip" data-q="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('');
  }

  function renderFavButton() {
    if (!GS.root) return;
    var btn = $('#gs-fav-current', GS.root);
    if (!btn) return;
    var fav = Boolean(MP.song && isFav(MP.song.id));
    btn.textContent = fav ? '★ 已收藏' : '☆ 收藏';
    btn.classList.toggle('on', fav);
  }

  // ---- 音乐下载：桌面端存系统「音乐/云昭·曦月音乐」，安卓存应用音乐目录，其他端走浏览器下载 ----
  function isDownloaded(id) { return Boolean(GS.downloads && GS.downloads[String(id)]); }
  function persistDownloads() { writeStore(STORE_KEYS.downloads, GS.downloads); }
  function findSongById(id) {
    id = Number(id);
    var pools = [MP.song ? [MP.song] : [], MP.results, MP.queue, GS.favs, GS.history];
    for (var p = 0; p < pools.length; p += 1) {
      var arr = pools[p] || [];
      for (var i = 0; i < arr.length; i += 1) { if (arr[i] && Number(arr[i].id) === id) return arr[i]; }
    }
    return null;
  }
  function renderDownloadButton() {
    if (!GS.root) return;
    var btn = $('#gs-dl-current', GS.root);
    if (!btn) return;
    var s = MP.song;
    if (!s) { btn.textContent = '⬇ 下载'; btn.classList.remove('on'); btn.disabled = true; return; }
    var busy = Boolean(GS.downloading && GS.downloading[s.id]);
    var dl = isDownloaded(s.id);
    btn.disabled = busy;
    btn.textContent = busy ? '下载中…' : (dl ? '✓ 已下载' : '⬇ 下载');
    btn.title = busy ? '正在下载…' : (dl ? '已下载 · 点击可重新下载' : '下载当前曲目到本地');
    btn.classList.toggle('on', dl);
  }
  function sanitizeFileName(s) {
    return String(s == null ? '' : s).replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').trim();
  }
  async function fallbackDownloadSong(song) {
    var url = await resolveSongUrl(song.id);
    if (!url) throw new Error('该曲目为会员专享或受版权限制，无法下载');
    var res = await fetch(url);
    if (!res.ok) throw new Error('音频下载失败（HTTP ' + res.status + '）');
    var type = String(res.headers.get('content-type') || '');
    if (/text\/html|application\/json/i.test(type)) throw new Error('该曲目受版权限制，无法下载');
    var blob = await res.blob();
    if (!blob || blob.size < 10000) throw new Error('音频文件无效（可能为会员专享或版权限制）');
    var base = sanitizeFileName(song.name || '未命名');
    var artist = sanitizeFileName(song.artist || '');
    var fn = (artist && artist !== '佚名' ? (base + ' - ' + artist) : base) + '.mp3';
    downloadBlob(blob, fn);
    return { ok: true, path: '浏览器默认下载目录 / ' + fn, file: fn, bytes: blob.size };
  }
  async function downloadSong(song) {
    if (!song || song.id == null) { toast('未找到要下载的曲目', 'error'); return; }
    if (GS.downloading && GS.downloading[song.id]) { toast('正在下载《' + song.name + '》，请稍候…'); return; }
    if (song.vip) toast('正在尝试下载《' + song.name + '》…会员专享曲目可能无法下载');
    else toast('开始下载：《' + song.name + '》');
    GS.downloading[song.id] = true;
    renderDownloadButton();
    if (GS.root) {
      var curSong = MP.song;
      renderPanel();
      if (curSong && MP.song && curSong.id === MP.song.id) renderDownloadButton();
    }
    try {
      var r = null;
      if (api && api.music && typeof api.music.download === 'function') {
        r = await api.music.download({ id: song.id, name: song.name || '', artist: song.artist || '' });
      } else {
        r = await fallbackDownloadSong(song);
      }
      if (r && r.canceled) { toast('已取消下载'); return; }
      if (!r || r.ok === false || r.error) throw new Error((r && (r.error || r.message)) || '下载失败');
      GS.downloads[String(song.id)] = { path: r.path || '', file: r.file || ((song.name || '曲目') + '.mp3'), at: Date.now() };
      persistDownloads();
      var saved = r.path || r.file || '';
      toast('已下载《' + song.name + '》' + (saved ? '：' + saved : ''));
    } catch (err) {
      toast('下载失败：' + (err && err.message ? err.message : err), 'error');
    } finally {
      if (GS.downloading) delete GS.downloading[song.id];
      renderDownloadButton();
      renderPanel();
    }
  }
  function setNowPlayingUI(song) {
    var ch = song ? (song.name || '徵').replace(/[（(【\[].*$/, '').trim().charAt(0) || '徵' : '徵';
    var floatCore = GS.floatDisc && $('#gs-float-disc-core');
    if (floatCore) floatCore.textContent = ch;
    updateNowBar();
    if (!GS.root) return;
    var title = $('#gs-now-title', GS.root);
    var artist = $('#gs-now-artist', GS.root);
    var core = $('#gs-disc-core', GS.root);
    var cover = $('#gs-now-cover', GS.root);
    if (title) title.textContent = song ? song.name : '尚未选曲';
    if (artist) artist.textContent = song ? (song.artist + (song.album ? ' · ' + song.album : '')) : '在曲库搜索或点选推荐曲目';
    if (core) core.textContent = ch;
    if (cover) cover.querySelector('span').textContent = ch;
    renderFavButton();
    renderDownloadButton();
  }

  function syncAudioUI() {
    if (!GS.root) return;
    var dur = bgCurrentDur();
    var cur = bgCurrentPos();
    var seek = $('#gs-seek', GS.root);
    if (seek && !MP.seeking) seek.value = dur ? Math.round((cur / dur) * 1000) : 0;
    var curEl = $('#gs-cur-time', GS.root);
    var durEl = $('#gs-dur-time', GS.root);
    if (curEl) curEl.textContent = fmtTime(cur);
    if (durEl) durEl.textContent = fmtTime(dur);
  }

  function syncPlayState() {
    if (GS.floatDisc) GS.floatDisc.classList.toggle('is-playing', MP.playing);
    updateNowBar();
    if (!GS.root) return;
    var card = $('#gs-player', GS.root);
    if (card) card.classList.toggle('playing', MP.playing);
    var btn = $('#gs-play-btn', GS.root);
    if (btn) {
      btn.textContent = MP.playing ? '❚❚' : '▶';
      btn.setAttribute('aria-label', MP.playing ? '暂停' : '播放');
    }
    renderPanel();
    var floatToggle = $('#gs-disc-btn', GS.root);
    if (floatToggle) floatToggle.setAttribute('aria-pressed', MP.playing ? 'true' : 'false');
  }

  function onAudioTime() {
    var cur = bgCurrentPos();
    syncAudioUI();
    updateLyricAt(cur);
  }
  function onAudioEnded() {
    var nativePlayer = MP.native ? bgNative() : null;
    if (nativePlayer) {
      if (MP.mode === 'one' && MP.song) {
        MP.playing = true;
        try { nativePlayer.bgSeek(0); nativePlayer.bgResume(); } catch (_) { /* ignore */ }
        syncPlayState();
        return;
      }
      if (!MP.queue.length) { MP.playing = false; MP.native = false; try { nativePlayer.bgStop(); } catch (_) {} syncPlayState(); return; }
      if (MP.mode === 'order' && MP.idx >= MP.queue.length - 1) { MP.playing = false; MP.native = false; try { nativePlayer.bgStop(); } catch (_) {} syncPlayState(); return; }
      playQueueAt((MP.idx + 1) % MP.queue.length);
      return;
    }
    if (MP.mode === 'one' && MP.song) { audioEl.currentTime = 0; audioEl.play().catch(function () {}); return; }
    if (!MP.queue.length) { MP.playing = false; syncPlayState(); return; }
    if (MP.mode === 'order' && MP.idx >= MP.queue.length - 1) { MP.playing = false; syncPlayState(); return; }
    playQueueAt((MP.idx + 1) % MP.queue.length);
  }

  function parseLrc(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^((?:\[\d{1,2}:\d{1,2}(?:[.:]\d{1,3})?\])+)(.*)$/);
      if (!m) return;
      var content = m[2].trim();
      if (!content) return;
      var times = m[1].match(/\[\d{1,2}:\d{1,2}(?:[.:]\d{1,3})?\]/g) || [];
      times.forEach(function (ts) {
        var mm = ts.match(/\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/);
        if (!mm) return;
        var frac = mm[3] ? Number(('0.' + mm[3]).slice(0, 6)) : 0;
        out.push({ t: Number(mm[1]) * 60 + Number(mm[2]) + frac, text: content });
      });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  function writeLyricsEmpty(msg) {
    var host = GS.root && $('#gs-lyrics', GS.root);
    if (host) host.innerHTML = '<p class="gs-lyrics-empty">' + esc(msg) + '</p>';
  }

  function renderLyrics() {
    var host = GS.root && $('#gs-lyrics', GS.root);
    if (!host) return;
    if (!MP.lyrics.length) {
      writeLyricsEmpty('这首歌暂无歌词，静心赏曲吧。');
      return;
    }
    host.innerHTML = MP.lyrics.map(function (l, i) {
      return '<p class="gs-lyric-line" data-li="' + i + '"' + (l.t >= 0 ? ' data-t="' + l.t + '"' : '') + '>' + esc(l.text) + '</p>';
    }).join('');
    MP.lyricIdx = -1;
    host.scrollTop = 0;
    updateLyricAt(bgCurrentPos(), true);
  }

  function updateLyricAt(cur, force) {
    if (!MP.lyrics.length) {
      if (MP.nowLyric) { MP.nowLyric = ''; updateNowBar(); }
      return;
    }
    var idx = -1;
    for (var i = 0; i < MP.lyrics.length; i++) {
      var l = MP.lyrics[i];
      if (l.t < 0) { if (idx < 0) idx = i; continue; }
      if (cur + 0.25 >= l.t) idx = i; else break;
    }
    if (idx === MP.lyricIdx && !force) return;
    MP.lyricIdx = idx;
    MP.nowLyric = idx >= 0 && MP.lyrics[idx] ? MP.lyrics[idx].text : '';
    updateNowBar();
    if (!GS.root) return;
    var host = $('#gs-lyrics', GS.root);
    if (!host) return;
    $$('.gs-lyric-line', host).forEach(function (el, i) {
      el.classList.toggle('on', i === idx);
      el.classList.toggle('near', i === idx + 1);
    });
    if (GS.lyricsCollapsed) return; // 歌词折叠时不滚动
    var active = host.querySelector('.gs-lyric-line.on');
    if (active) {
      var top = active.offsetTop - host.clientHeight / 2 + active.offsetHeight / 2;
      try { host.scrollTo({ top: Math.max(0, top), behavior: force ? 'auto' : 'smooth' }); } catch (_) { host.scrollTop = Math.max(0, top); }
    }
  }

  // ---- 歌词折叠 ----
  function applyLyricsFold() {
    if (!GS.root) return;
    var card = $('.gs-lyrics-card', GS.root);
    var btn = $('#gs-lyrics-fold', GS.root);
    if (card) card.classList.toggle('collapsed', GS.lyricsCollapsed);
    if (btn) {
      btn.textContent = GS.lyricsCollapsed ? '展开歌词' : '收起歌词';
      btn.setAttribute('aria-expanded', GS.lyricsCollapsed ? 'false' : 'true');
    }
  }
  function toggleLyricsFold() {
    GS.lyricsCollapsed = !GS.lyricsCollapsed;
    writeStore(STORE_KEYS.lyrics, GS.lyricsCollapsed);
    applyLyricsFold();
    if (!GS.lyricsCollapsed) updateLyricAt(bgCurrentPos(), true);
  }

  async function fetchLyrics(song, seq) {
    MP.lyrics = []; MP.lyricIdx = -1; MP.nowLyric = '';
    updateNowBar();
    writeLyricsEmpty('歌词加载中…');
    try {
      var d = await musicApi('https://music.163.com/api/song/lyric?os=pc&id=' + song.id + '&lv=-1&kv=-1&tv=-1');
      if (seq !== MP.loadSeq) return;
      var lrc = (d && d.lrc && d.lrc.lyric) || '';
      var tlrc = (d && d.tlyric && d.tlyric.lyric) || '';
      MP.lyrics = parseLrc(lrc);
      if (!MP.lyrics.length && tlrc) MP.lyrics = parseLrc(tlrc);
      if (!MP.lyrics.length && lrc.trim()) {
        MP.lyrics = lrc.split(/\r?\n/).map(function (t) { return { t: -1, text: t.trim() }; }).filter(function (x) { return x.text; });
      }
      renderLyrics();
    } catch (err) {
      if (seq !== MP.loadSeq) return;
      MP.lyrics = [];
      writeLyricsEmpty('歌词加载失败（曲库接口暂不可达），不影响听曲。');
    }
  }

  async function resolveSongUrl(id) {
    // 桌面端：由主进程解析直链（无跨域限制、强制 https）
    if (api && api.music && typeof api.music.resolve === 'function') {
      try {
        var rr = await api.music.resolve(id);
        if (rr && rr.playUrl) return rr.playUrl;
        if (rr && rr.url) return rr.url;
        if (rr && rr.playable === false) return null;
      } catch (_) { /* 主进程解析失败时走通用接口 */ }
    }
    try {
      var d = await musicApi('https://music.163.com/api/song/enhance/player/url?ids=%5B' + id + '%5D&br=128000');
      var item = d && d.data && d.data[0];
      var url = item && item.url;
      if (url) return String(url).replace(/^http:\/\//, 'https://');
      // 接口明确返回无版权 / 会员专享（code -110 等），不再尝试外链，直接交由上层提示
      if (item) return null;
    } catch (_) { /* 接口不可达时回退到外链播放地址 */ }
    var outer = 'https://music.163.com/song/media/outer/url?id=' + id + '.mp3';
    if (api && api.music && typeof api.music.proxy === 'function') {
      try { var proxied = api.music.proxy(outer); if (proxied) outer = proxied; } catch (_) { /* ignore */ }
    }
    return outer;
  }

  async function playQueueAt(i) {
    if (i < 0 || i >= MP.queue.length) return;
    MP.idx = i;
    await startSong(MP.queue[i]);
  }

  async function startSong(song) {
    var el = ensureAudioEl();
    var seq = ++MP.loadSeq;
    MP.song = song;
    MP.fallbackTried = false;
    MP.lyrics = []; MP.lyricIdx = -1; MP.nowLyric = '';
    setNowPlayingUI(song);
    writeLyricsEmpty('歌词加载中…');
    var title = GS.root && $('#gs-now-title', GS.root);
    if (title) title.textContent = song.name + ' · 加载中…';
    try {
      var url = await resolveSongUrl(song.id);
      if (seq !== MP.loadSeq) return;
      if (!url) {
        var noPlay = new Error('VIP_ONLY');
        noPlay.vip = true;
        throw noPlay;
      }
      fetchLyrics(song, seq);
      var bg = bgNative();
      if (bg) {
        // 安卓：交给原生前台服务播放，锁屏/切到后台也能继续听，通知栏可控制
        try { if (el) { el.pause(); el.removeAttribute('src'); try { el.load(); } catch (_) {} } } catch (_) { /* ignore */ }
        MP.native = true;
        MP.nativeUrl = url;
        MP.nativePos = 0;
        MP.nativeDur = song.dur && song.dur > 0 ? song.dur : 0;
        MP.fallbackTried = false;
        var bgRes = {};
        try { bgRes = parseBgStatus(bg.bgPlay(url, song.name || '', song.artist || '')); } catch (_) { bgRes = {}; }
        if (bgRes && bgRes.error) throw new Error(String(bgRes.error));
        if (seq !== MP.loadSeq) return;
        MP.failStreak = 0;
        MP.playing = true;
        persistCurrent();
        pushHistory(song);
        setNowPlayingUI(song);
        syncAudioUI();
        syncPlayState();
        toast('正在播放：' + song.name + '（后台播放已开启）');
        return;
      }
      el.src = url;
      el.load();
      await el.play();
      if (seq !== MP.loadSeq) return;
      MP.failStreak = 0;
      persistCurrent();
      pushHistory(song);
      setNowPlayingUI(song);
      syncAudioUI();
      syncPlayState();
      toast('正在播放：' + song.name);
    } catch (err) {
      if (seq !== MP.loadSeq) return;
      MP.playing = false;
      syncPlayState();
      setNowPlayingUI(song);
      var isVip = Boolean(err && err.vip);
      // 自动顺延到下一首可播放的曲目（最多尝试整队一轮）
      MP.failStreak = (MP.failStreak || 0) + 1;
      if (MP.queue.length > 1 && MP.failStreak < MP.queue.length) {
        toast((isVip ? '「' + song.name + '」为会员专享，' : '「' + song.name + '」暂时无法播放，') + '已自动切到下一首', 'error');
        playQueueAt((MP.idx + 1) % MP.queue.length);
      } else {
        MP.failStreak = 0;
        toast('无法播放「' + song.name + '」（' + (isVip ? '会员专享' : '版权限制') + '），换一首免费曲目试试', 'error');
      }
    }
  }

  function pickSongFromList(src, i) {
    if (src === 'queue') { playQueueAt(i); return; }
    var song = listBySrc(src)[i];
    if (!song) return;
    var qi = MP.queue.findIndex(function (s) { return s.id === song.id; });
    if (qi === -1) { MP.queue.push(song); qi = MP.queue.length - 1; }
    MP.idx = qi;
    startSong(song);
  }

  function queueShift(dir) {
    if (!MP.queue.length) { toast('队列为空，先搜索一首歌吧'); return; }
    var next = MP.idx + dir;
    if (MP.mode === 'order') {
      if (next < 0 || next >= MP.queue.length) { toast('已到队列尽头'); return; }
    } else {
      next = (next + MP.queue.length) % MP.queue.length;
    }
    playQueueAt(next);
  }

  function togglePlay() {
    var el = ensureAudioEl();
    if (!MP.song) {
      // 没有选曲：从队列或推荐列表里选一首
      if (MP.queue.length) { playQueueAt(MP.idx >= 0 ? MP.idx : 0); return; }
      if (MP.results.length) { pickSongFromList('results', 0); return; }
      if (GS.favs.length) { pickSongFromList('favs', 0); return; }
      if (GS.history.length) { pickSongFromList('history', 0); return; }
      toast('先搜索或点选一首曲目');
      return;
    }
    if (MP.native) {
      var bn = bgNative();
      if (!bn) { MP.native = false; return; }
      var bst = parseBgStatus(bn.bgStatus ? bn.bgStatus() : '{}');
      if (!bst || !bst.active) { startSong(MP.song); return; }
      if (MP.playing) { try { bn.bgPause(); } catch (_) {} MP.playing = false; }
      else { try { bn.bgResume(); } catch (_) {} MP.playing = true; }
      syncPlayState();
      return;
    }
    if (el.paused) {
      if (!el.src) { startSong(MP.song); return; }
      el.play().catch(function () { startSong(MP.song); });
    } else {
      el.pause();
    }
  }

  function cycleMode() {
    MP.mode = MP.mode === 'loop' ? 'one' : MP.mode === 'one' ? 'order' : 'loop';
    var btn = GS.root && $('#gs-mode-btn', GS.root);
    if (btn) btn.textContent = MP.mode === 'loop' ? '列表循环' : MP.mode === 'one' ? '单曲循环' : '顺序播放';
    btn && btn.classList.toggle('on', MP.mode !== 'loop');
    toast('播放模式：' + (MP.mode === 'loop' ? '列表循环' : MP.mode === 'one' ? '单曲循环' : '顺序播放'));
  }

  function seekFraction(frac) {
    var dur = bgCurrentDur();
    if (!dur) return;
    var target = Math.max(0, Math.min(dur - 0.3, frac * dur));
    if (MP.native && bgNative()) {
      MP.nativePos = target;
      try { bgNative().bgSeek(Math.round(target * 1000)); } catch (_) { /* ignore */ }
      syncAudioUI();
      updateLyricAt(target);
      return;
    }
    var el = audioEl;
    if (!el) return;
    el.currentTime = target;
  }

  function seekBy(sec) {
    var dur = bgCurrentDur();
    var target = Math.max(0, Math.min(dur ? dur - 0.3 : 0, bgCurrentPos() + sec));
    if (MP.native && bgNative()) {
      MP.nativePos = target;
      try { bgNative().bgSeek(Math.round(target * 1000)); } catch (_) { /* ignore */ }
      syncAudioUI();
      updateLyricAt(target);
      return;
    }
    var el = audioEl;
    if (!el) return;
    el.currentTime = target;
  }

  // =========================================================================
  // 全局底部正在播放条 / 页面切换 / 乐谱导入 / 跟谱演奏 / 节拍器 / 和弦
  // =========================================================================
  function goGaoshan() {
    if (typeof window.InkNavigate === 'function') { try { window.InkNavigate('gaoshan'); return; } catch (_) {} }
    if (location.hash !== '#/gaoshan') location.hash = '#/gaoshan';
  }
  function updateNowBar() {
    var bar = GS.nowBar || document.getElementById('gs-nowbar');
    if (!bar) return;
    var show = Boolean(MP.song);
    bar.hidden = !show;
    if (document.body) document.body.classList.toggle('gs-nowbar-on', show);
    if (!show) return;
    var s = MP.song;
    var ch = (s.name || '徵').replace(/[（(【\[].*$/, '').trim().charAt(0) || '徵';
    var core = document.getElementById('gs-nowbar-core'); if (core) core.textContent = ch;
    var title = document.getElementById('gs-nowbar-title'); if (title) title.textContent = s.name;
    var artist = document.getElementById('gs-nowbar-artist'); if (artist) artist.textContent = s.artist || '';
    var ly = document.getElementById('gs-nowbar-lyric');
    if (ly) ly.textContent = MP.nowLyric || (MP.lyrics.length ? (MP.lyrics[0].text || '') : '纯音乐，请静心欣赏');
    var pb = document.getElementById('gs-nowbar-play'); if (pb) pb.textContent = MP.playing ? '❚❚' : '▶';
    var db = document.getElementById('gs-nowbar-disc'); if (db) db.classList.toggle('is-playing', MP.playing);
    var fdc = document.getElementById('gs-float-disc-core'); if (fdc) fdc.textContent = ch;
    if (GS.floatDisc) GS.floatDisc.classList.toggle('is-playing', MP.playing);
  }
  function bindNowBar() {
    var bar = document.getElementById('gs-nowbar');
    GS.nowBar = bar;
    if (!bar || bar.dataset.bound === '1') return;
    bar.dataset.bound = '1';
    bar.addEventListener('click', function (e) {
      var act = e.target.closest ? e.target.closest('[data-gsbar]') : null;
      if (!act) return;
      if (act.dataset.gsbar === 'toggle') { e.stopPropagation(); togglePlay(); return; }
      if (act.dataset.gsbar === 'open') goGaoshan();
    });
  }

  function renderSubPage() {
    if (!GS.root) return;
    $$('.gs-subpage', GS.root).forEach(function (el) { el.hidden = el.dataset.subpage !== GS.subPage; });
    $$('#gs-subnav button', GS.root).forEach(function (b) { b.classList.toggle('on', b.dataset.page === GS.subPage); });
    if (GS.subPage === 'piano') {
      relayoutPiano();
      var m = GS.follow.active && GS.follow.sc ? (GS.follow.sc.timeline[GS.follow.idx] || {}).midi : null;
      centerPiano(m == null ? GS.kbBase + 12 : m);
    } else if (GS.subPage === 'score') {
      renderScore();
    }
  }
  function setSubPage(page) {
    if (['hall', 'piano', 'score'].indexOf(page) === -1) return;
    if (page === GS.subPage && GS.root) { renderSubPage(); return; }
    GS.subPage = page;
    renderSubPage();
  }

  // ---- 乐谱导入 ----
  function setScoreImportOpen(open) {
    GS.scoreImportOpen = Boolean(open);
    if (!GS.root) return;
    var panel = $('#gs-import-panel', GS.root);
    if (panel) panel.hidden = !GS.scoreImportOpen;
    var btn = $('#gs-import-toggle', GS.root);
    if (btn) btn.classList.toggle('on', GS.scoreImportOpen);
  }
  function importScoreText(text) {
    var sc;
    try { sc = parseJianpu(text); } catch (err) { toast((err && err.message) || '简谱解析失败', 'error'); return null; }
    sc.id = 'imp-' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
    GS.imported.push(sc);
    writeStore(STORE_KEYS.scores, GS.imported);
    rebuildScores();
    GS.scoreIdx = SCORES.length - 1;
    stopScoreDemo(true); stopFollow(true);
    setScoreImportOpen(false);
    setSubPage('score');
    renderScore();
    toast('已导入乐谱：《' + sc.title + '》（' + sc.notes.length + ' 音）');
    return sc;
  }
  function deleteCurrentImported() {
    var sc = SCORES[GS.scoreIdx];
    if (!sc || !sc.imported) { toast('内置古曲不可删除'); return; }
    GS.imported = GS.imported.filter(function (x) { return x.id !== sc.id; });
    writeStore(STORE_KEYS.scores, GS.imported);
    rebuildScores();
    GS.scoreIdx = Math.max(0, Math.min(SCORES.length - 1, GS.scoreIdx - 1));
    stopScoreDemo(true); stopFollow(true);
    renderScore();
    toast('已删除导入乐谱：《' + sc.title + '》');
  }
  function updateImportDeleteBtn() {
    if (!GS.root) return;
    var sc = SCORES[GS.scoreIdx];
    var btn = $('#gs-import-del', GS.root);
    if (btn) btn.hidden = !(sc && sc.imported);
  }

  // ---- 跟谱演奏（按乐谱演奏：按高亮琴键依次弹对） ----
  function firstPlayableFrom(sc, start) {
    for (var i = Math.max(0, start || 0); i < sc.timeline.length; i++) { if (sc.timeline[i].midi != null) return i; }
    return -1;
  }
  function startFollow() {
    stopScoreDemo(true);
    stopReplay();
    var sc = SCORES[GS.scoreIdx];
    if (!sc || !sc.timeline.length) return;
    var total = sc.timeline.filter(function (n) { return n.midi != null; }).length;
    if (!total) { toast('这份乐谱没有可弹奏的音符'); return; }
    GS.follow = { active: true, idx: firstPlayableFrom(sc, 0), sc: sc, done: 0, total: total };
    setSubPage('piano');
    updateFollowUI();
    var btn = GS.root && $('#gs-follow-btn', GS.root);
    if (btn) { btn.textContent = '■ 退出跟谱'; btn.classList.add('on'); }
    toast('跟谱演奏开始：按高亮琴键依次弹出乐谱');
  }
  function stopFollow(silent) {
    GS.follow.active = false;
    GS.follow.idx = 0; GS.follow.sc = null; GS.follow.done = 0; GS.follow.total = 0;
    if (GS.root) {
      $$('.gs-jp-token.next, .gs-jp-token.done', GS.root).forEach(function (el) { el.classList.remove('next', 'done'); });
      GS.keyEls.forEach(function (el) { el.classList.remove('next-key'); });
      var bar = $('#gs-follow-bar', GS.root);
      if (bar) bar.hidden = true;
      var btn = $('#gs-follow-btn', GS.root);
      if (btn) { btn.textContent = '🎯 按乐谱演奏'; btn.classList.remove('on'); }
    }
    if (!silent) toast('已退出跟谱演奏');
  }
  function ensureKeyVisibleMidi(midi) {
    if (midi == null) return;
    var lo = GS.kbBase, hi = GS.kbBase + 24;
    if (midi < lo || midi > hi) {
      GS.kbBase = Math.max(24, Math.min(76, midi - 12));
      refreshKeyHints();
    }
    centerPiano(midi);
  }
  function updateFollowUI() {
    if (!GS.root) return;
    var f = GS.follow;
    var bar = $('#gs-follow-bar', GS.root);
    if (!f.active || !f.sc) { if (bar) bar.hidden = true; return; }
    var sc = f.sc;
    var sheet = $('#gs-sheet', GS.root);
    if (sheet) {
      $$('.gs-jp-token.next', sheet).forEach(function (el) { el.classList.remove('next'); });
      var el = sheet.querySelector('.gs-jp-token[data-ti="' + f.idx + '"]');
      if (el) el.classList.add('next');
    }
    GS.keyEls.forEach(function (el) { el.classList.remove('next-key'); });
    var n = sc.timeline[f.idx];
    if (n && n.midi != null) {
      var kel = GS.keyEls.get(n.midi);
      if (kel) kel.classList.add('next-key');
      ensureKeyVisibleMidi(n.midi);
    }
    if (bar) {
      bar.hidden = false;
      var txt = n ? ('请弹：' + n.deg + (n.oct > 0 ? ' 高八度' : n.oct < 0 ? ' 低八度' : '') + '（' + midiName(n.midi) + '）') : '演奏完成';
      bar.innerHTML = '<span class="gs-follow-tag">跟谱演奏</span><b id="gs-follow-now">' + esc(txt) + '</b><span class="gs-follow-prog">' + f.done + ' / ' + f.total + ' 音 · 《' + esc(sc.title) + '》</span><span class="gs-follow-msg" id="gs-follow-msg"></span><button type="button" class="btn btn-sm" data-gs="follow">退出跟谱</button>';
    }
  }
  function followOnNote(midi) {
    var f = GS.follow;
    if (!f.active || !f.sc) return;
    var n = f.sc.timeline[f.idx];
    if (!n || n.midi == null) return;
    if (midi === n.midi) {
      var sheet = GS.root && $('#gs-sheet', GS.root);
      var el = sheet && sheet.querySelector('.gs-jp-token[data-ti="' + f.idx + '"]');
      if (el) { el.classList.remove('next'); el.classList.add('done'); }
      f.done += 1;
      var next = firstPlayableFrom(f.sc, f.idx + 1);
      if (next === -1) {
        var title = f.sc.title;
        var total = f.total;
        stopFollow(true);
        toast('演奏完成 · 《' + title + '》共 ' + total + ' 音，妙哉！');
        return;
      }
      f.idx = next;
      updateFollowUI();
    } else if (GS.root) {
      var bar = $('#gs-follow-bar', GS.root);
      if (bar) {
        bar.classList.remove('wrong');
        void bar.offsetWidth;
        bar.classList.add('wrong');
        var msg = $('#gs-follow-msg', bar);
        if (msg) msg.textContent = '错音（弹的是 ' + midiName(midi) + '，看高亮琴键）';
        clearTimeout(bar._wt);
        bar._wt = setTimeout(function () { if (bar) { bar.classList.remove('wrong'); var m2 = $('#gs-follow-msg', bar); if (m2) m2.textContent = ''; } }, 1100);
      }
    }
  }

  // ---- 节拍器 ----
  function metroClick(beat) {
    var ctx = ensureAudio();
    if (!ctx) return;
    var t = ctx.currentTime;
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = beat % 4 === 0 ? 1320 : 880;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t + 0.08);
    if (GS.root) {
      var dot = $('#gs-metro-dot', GS.root);
      if (dot) { dot.classList.remove('beat'); void dot.offsetWidth; dot.classList.add('beat'); }
      var bl = $('#gs-metro-label', GS.root);
      if (bl) bl.textContent = '第 ' + ((beat % 4) + 1) + ' 拍';
    }
  }
  function stopMetronome() {
    GS.metro.on = false;
    if (GS.metro.timer) { clearTimeout(GS.metro.timer); GS.metro.timer = 0; }
    var btn = GS.root && $('#gs-metro-btn', GS.root);
    if (btn) { btn.textContent = '节拍器 关'; btn.classList.remove('on'); }
  }
  function metroLoop() {
    if (!GS.metro.on) return;
    var ms = 60000 / Math.max(40, Math.min(200, GS.metro.bpm));
    metroClick(GS.metro.beat);
    GS.metro.beat += 1;
    GS.metro.timer = setTimeout(metroLoop, ms);
  }
  function toggleMetronome() {
    if (GS.metro.on) { stopMetronome(); toast('节拍器已关闭'); return; }
    GS.metro.on = true; GS.metro.beat = 0;
    var btn = GS.root && $('#gs-metro-btn', GS.root);
    if (btn) { btn.textContent = '节拍器 开'; btn.classList.add('on'); }
    metroLoop();
    toast('节拍器：' + GS.metro.bpm + ' BPM');
  }
  function setMetronomeBpm(v) {
    GS.metro.bpm = Math.max(40, Math.min(200, Math.round(Number(v) || 88)));
    var lab = GS.root && $('#gs-metro-bpm-label', GS.root);
    if (lab) lab.textContent = GS.metro.bpm + ' BPM';
    if (GS.metro.on) {
      GS.metro.beat = 0;
      if (GS.metro.timer) clearTimeout(GS.metro.timer);
      metroLoop();
    }
  }

  // ---- 和弦快捷键 ----
  function playChord(str) {
    var offs = String(str || '').split(',').map(Number).filter(function (n) { return isFinite(n); });
    if (!offs.length) return;
    var base = GS.kbBase + 12;
    offs.forEach(function (off, i) {
      var midi = base + off;
      if (midi < MIDI_MIN || midi > MIDI_MAX) return;
      GS.chordTimers.push(setTimeout(function () {
        noteOn(midi, 0.72, 'user');
        GS.chordTimers.push(setTimeout(function () { noteOff(midi); }, 900));
      }, i * 35));
    });
  }
  function clearChordTimers() {
    GS.chordTimers.forEach(function (t) { clearTimeout(t); });
    GS.chordTimers = [];
  }

  // =========================================================================
  // 页面骨架
  // =========================================================================
  function pageHtml() {
    var sub = GS.subPage;
    return '' +
      '<div class="gs-page">' +
        '<div class="page-head gs-head">' +
          '<div>' +
            '<p class="eyebrow">高山流水 · 琴瑟乐厅</p>' +
            '<h2 class="page-title">高山流水<small>GAOSHAN LIUSHUI</small></h2>' +
            '<p class="page-desc">伯牙鼓琴，子期知音。线上国风曲库与逐句歌词、收藏与听歌历史、独立大钢琴、古曲与自导入简谱，尽在此间。</p>' +
          '</div>' +
        '</div>' +

        '<div class="gs-subnav" id="gs-subnav" role="tablist">' +
          '<button type="button" class="gs-subnav-btn' + (sub === 'hall' ? ' on' : '') + '" data-gs="subpage" data-page="hall">乐厅 · 曲库</button>' +
          '<button type="button" class="gs-subnav-btn' + (sub === 'piano' ? ' on' : '') + '" data-gs="subpage" data-page="piano">虚拟钢琴</button>' +
          '<button type="button" class="gs-subnav-btn' + (sub === 'score' ? ' on' : '') + '" data-gs="subpage" data-page="score">乐谱 · 简谱</button>' +
        '</div>' +

        // ===================== 乐厅（曲库 / 歌词 / 收藏 / 历史） =====================
        '<div class="gs-subpage" data-subpage="hall"' + (sub === 'hall' ? '' : ' hidden') + '>' +
        '<section class="gs-card gs-player-card" id="gs-player">' +
          '<button class="gs-mini-disc" id="gs-disc-btn" type="button" data-gs="disc-toggle" aria-label="小音碟 · 播放或暂停" title="小音碟 · 点击播放/暂停">' +
            '<span class="gs-disc-rot" id="gs-disc-rot"><span class="gs-disc-groove"></span><span class="gs-disc-core" id="gs-disc-core">徵</span></span>' +
            '<span class="gs-disc-arm"></span>' +
          '</button>' +
          '<div class="gs-player-head">' +
            '<div>' +
              '<p class="gs-eyebrow">ONLINE MUSIC · 在线乐厅</p>' +
              '<h3>琴韵 · 在线曲库</h3>' +
            '</div>' +
            '<div class="gs-search">' +
              '<input id="gs-search-input" type="search" placeholder="搜曲名 / 歌手，如：高山流水、古琴、茉莉花" autocomplete="off" spellcheck="false">' +
              '<button class="btn btn-sm btn-accent" type="button" data-gs="search">搜索</button>' +
            '</div>' +
          '</div>' +
          '<div class="gs-chips" id="gs-chips"></div>' +
          '<div class="gs-search-hist" id="gs-search-hist" hidden></div>' +
          '<div class="gs-player-body">' +
            '<div class="gs-now">' +
              '<div class="gs-now-top">' +
                '<div class="gs-now-cover" id="gs-now-cover"><span>徵</span></div>' +
                '<div class="gs-now-meta">' +
                  '<b id="gs-now-title">尚未选曲</b>' +
                  '<span id="gs-now-artist">在曲库搜索，或点选下方推荐曲目</span>' +
                '</div>' +
                '<button type="button" class="gs-fav-current" id="gs-fav-current" data-gs="fav-current" title="收藏当前曲目">☆ 收藏</button>' +
                '<button type="button" class="gs-fav-current gs-dl-current" id="gs-dl-current" data-gs="dl-current" title="下载当前曲目到本地">⬇ 下载</button>' +
              '</div>' +
              '<div class="gs-seek">' +
                '<span id="gs-cur-time">00:00</span>' +
                '<input id="gs-seek" type="range" min="0" max="1000" value="0" step="1" aria-label="播放进度">' +
                '<span id="gs-dur-time">00:00</span>' +
              '</div>' +
              '<div class="gs-controls">' +
                '<button type="button" class="gs-ctrl" data-gs="prev" aria-label="上一首" title="上一首">⏮</button>' +
                '<button type="button" class="gs-ctrl gs-ctrl-main" id="gs-play-btn" data-gs="toggle" aria-label="播放">▶</button>' +
                '<button type="button" class="gs-ctrl" data-gs="next" aria-label="下一首" title="下一首">⏭</button>' +
                '<button type="button" class="gs-ctrl gs-ctrl-text" id="gs-mode-btn" data-gs="mode" title="切换播放模式">列表循环</button>' +
                '<button type="button" class="gs-ctrl gs-ctrl-text" data-gs="back10" title="后退十秒">-10s</button>' +
                '<button type="button" class="gs-ctrl gs-ctrl-text" data-gs="fwd10" title="前进十秒">+10s</button>' +
              '</div>' +
              '<div class="gs-vol"><span>音量</span><input id="gs-vol" type="range" min="0" max="100" value="80" aria-label="音乐音量"><em id="gs-vol-label">80</em></div>' +
            '</div>' +
            '<div class="gs-lyrics-card" id="gs-lyrics-card">' +
              '<div class="gs-lyrics-head">' +
                '<span>歌 词</span>' +
                '<em id="gs-lyric-src">逐句自动滚动 · 点击跳转</em>' +
                '<button type="button" class="gs-lyrics-fold" id="gs-lyrics-fold" data-gs="lyrics-fold" aria-expanded="true">收起歌词</button>' +
              '</div>' +
              '<div class="gs-lyrics" id="gs-lyrics"><p class="gs-lyrics-empty">选一首歌，静心听词。</p></div>' +
            '</div>' +
          '</div>' +
          '<div class="gs-panel">' +
            '<div class="gs-panel-tabs">' +
              '<button type="button" class="on" data-gs="ptab" data-tab="results">搜索结果</button>' +
              '<button type="button" data-gs="ptab" data-tab="queue">播放队列 <i id="gs-queue-count">0</i></button>' +
              '<button type="button" data-gs="ptab" data-tab="favs">我的收藏 <i id="gs-fav-count">0</i></button>' +
              '<button type="button" data-gs="ptab" data-tab="history">最近听过 <i id="gs-hist-count">0</i></button>' +
              '<button type="button" data-gs="ptab" data-tab="searches">搜索历史</button>' +
            '</div>' +
            '<div class="gs-list" id="gs-results"><p class="gs-list-msg">在上方输入曲名或点选曲风，即可畅听线上国风曲库。</p></div>' +
            '<div class="gs-list" id="gs-queue" hidden><p class="gs-list-msg">队列还是空的，去搜索一首听听。</p></div>' +
            '<div class="gs-list" id="gs-favs" hidden><p class="gs-list-msg">还没有收藏。</p></div>' +
            '<div class="gs-list" id="gs-history" hidden><p class="gs-list-msg">还没有听过的曲子。</p></div>' +
            '<div class="gs-list" id="gs-searches" hidden><p class="gs-list-msg">暂无搜索历史。</p></div>' +
          '</div>' +
        '</section>' +
        '</div>' +

        // ===================== 虚拟钢琴（独立大页面） =====================
        '<div class="gs-subpage" data-subpage="piano"' + (sub === 'piano' ? '' : ' hidden') + '>' +
        '<section class="gs-card gs-piano-card gs-piano-standalone">' +
          '<div class="gs-piano-head">' +
            '<div>' +
              '<p class="gs-eyebrow">VIRTUAL PIANO · 八十八键 · 独立琴房</p>' +
              '<h3>虚拟钢琴</h3>' +
            '</div>' +
            '<div class="gs-piano-tools">' +
              '<div class="gs-seg gs-timbres" id="gs-timbres">' +
                '<button type="button" class="on" data-gs="timbre" data-timbre="piano">钢琴</button>' +
                '<button type="button" data-gs="timbre" data-timbre="guqin">古琴</button>' +
                '<button type="button" data-gs="timbre" data-timbre="guzheng">古筝</button>' +
                '<button type="button" data-gs="timbre" data-timbre="chime">编钟</button>' +
                '<button type="button" data-gs="timbre" data-timbre="flute">竹笛</button>' +
                '<button type="button" data-gs="timbre" data-timbre="erhu">二胡</button>' +
              '</div>' +
              '<div class="gs-tools-row">' +
                '<button class="btn btn-sm" type="button" data-gs="oct-down">◀ 低八度</button>' +
                '<span class="gs-oct-label" id="gs-oct-label">键位 C3 – E5</span>' +
                '<button class="btn btn-sm" type="button" data-gs="oct-up">高八度 ▶</button>' +
                '<button class="btn btn-sm" type="button" data-gs="sustain" id="gs-sustain-btn">延音 关</button>' +
                '<button class="btn btn-sm" type="button" data-gs="kw-minus">键窄</button>' +
                '<button class="btn btn-sm" type="button" data-gs="kw-plus">键宽</button>' +
                '<button class="btn btn-sm gs-skin-btn" type="button" id="gs-skin-btn" data-gs="skin-toggle" title="钢琴皮肤：预设换肤 / 自定义配色">🎨 琴肤</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="gs-skin-panel" id="gs-skin-panel" hidden></div>' +
          '<div class="gs-follow-bar" id="gs-follow-bar" hidden></div>' +
          '<div class="gs-piano-scroll" id="gs-piano-scroll">' +
            '<div class="gs-piano" id="gs-piano"></div>' +
          '</div>' +
          '<div class="gs-piano-extra">' +
            '<div class="gs-chord-pads" aria-label="和弦快捷键">' +
              '<span class="gs-extra-label">和弦</span>' +
              '<button type="button" class="gs-chord-btn" data-gs="chord" data-chord="0,4,7">C 宫</button>' +
              '<button type="button" class="gs-chord-btn" data-gs="chord" data-chord="2,5,9">Dm 商</button>' +
              '<button type="button" class="gs-chord-btn" data-gs="chord" data-chord="4,7,11">Em 角</button>' +
              '<button type="button" class="gs-chord-btn" data-gs="chord" data-chord="5,9,12">F 徵</button>' +
              '<button type="button" class="gs-chord-btn" data-gs="chord" data-chord="7,11,14">G 羽</button>' +
              '<button type="button" class="gs-chord-btn" data-gs="chord" data-chord="9,12,16">Am</button>' +
              '<button type="button" class="gs-chord-btn" data-gs="chord" data-chord="7,11,14,17">G7</button>' +
              '<button type="button" class="gs-chord-btn" data-gs="chord" data-chord="0,2,4,7,9">五声</button>' +
            '</div>' +
            '<div class="gs-metro">' +
              '<button type="button" class="btn btn-sm" id="gs-metro-btn" data-gs="metro">节拍器 关</button>' +
              '<i class="gs-metro-dot" id="gs-metro-dot"></i>' +
              '<label>速度 <input id="gs-metro-bpm" type="range" min="40" max="200" value="88" step="2" aria-label="节拍器速度"><span id="gs-metro-bpm-label">88 BPM</span></label>' +
              '<em id="gs-metro-label">第 1 拍</em>' +
            '</div>' +
          '</div>' +
          '<div class="gs-piano-foot">' +
            '<p class="gs-hint">鼠标 / 触屏可点按、滑动刮奏；电脑键盘 <b>Z S X D C V G B H N J M</b> 为当前中音区，<b>Q 2 W 3 E R 5 T 6 Y 7 U</b> 为高八度，<b>[ ]</b> 换八度，<b>空格</b> 延音。</p>' +
            '<div class="gs-rec-bar">' +
              '<button class="btn btn-accent" type="button" data-gs="rec" id="gs-rec-btn">● 开始录音</button>' +
              '<span class="gs-rec-time" id="gs-rec-time">00:00</span>' +
              '<span class="gs-rec-note">录音后可回放、导出 WAV</span>' +
            '</div>' +
          '</div>' +
          '<div class="gs-recordings" id="gs-recordings"></div>' +
        '</section>' +
        '</div>' +

        // ===================== 乐谱（古曲简谱 / 导入 / 示范 / 跟谱） =====================
        '<div class="gs-subpage" data-subpage="score"' + (sub === 'score' ? '' : ' hidden') + '>' +
        '<section class="gs-card gs-score-card">' +
          '<div class="gs-score-head">' +
            '<div>' +
              '<p class="gs-eyebrow">SCORE · 古曲简谱</p>' +
              '<h3>乐谱 · <span id="gs-score-title">高山流水</span></h3>' +
            '</div>' +
            '<div class="gs-score-actions">' +
              '<button class="btn btn-accent btn-sm" type="button" data-gs="demo" id="gs-demo-btn">▶ 示范演奏</button>' +
              '<button class="btn btn-sm" type="button" data-gs="demo-stop">停止</button>' +
              '<button class="btn btn-sm" type="button" data-gs="follow" id="gs-follow-btn">🎯 按乐谱演奏</button>' +
              '<button class="btn btn-sm" type="button" data-gs="import-toggle" id="gs-import-toggle">导入简谱</button>' +
              '<button class="btn btn-sm" type="button" data-gs="import-del" id="gs-import-del" hidden>删除导入谱</button>' +
              '<label class="gs-speed">速度 <input id="gs-score-speed" type="range" min="60" max="140" value="100" step="5" aria-label="示范速度"><span id="gs-score-speed-label">1.0×</span></label>' +
            '</div>' +
          '</div>' +
          '<div class="gs-score-tabs" id="gs-score-tabs"></div>' +
          '<div class="gs-score-meta" id="gs-score-meta"></div>' +
          '<div class="gs-score-progress"><i></i></div>' +
          '<div class="gs-sheet-wrap" id="gs-sheet-wrap"><div class="gs-sheet" id="gs-sheet"></div></div>' +
          '<div class="gs-import-panel" id="gs-import-panel" hidden>' +
            '<div class="gs-import-head"><b>导入简谱</b><span>支持粘贴文本或选择 .txt / .jianpu 文件；导入后保存在本机，可示范演奏与按乐谱跟弹。</span></div>' +
            '<textarea id="gs-import-text" class="gs-import-text" rows="6" spellcheck="false" placeholder="示例：\n标题: 沧海一声笑\n调: 1=G\n速度: 84\n音色: 古琴\n6 5 3 2 1 2 3 5 | 6 5 3 2 1 2 3 -"></textarea>' +
            '<div class="gs-import-actions">' +
              '<label class="gs-import-file"><input id="gs-score-file" type="file" accept=".txt,.jianpu,.jp,text/plain">选择简谱文件</label>' +
              '<button type="button" class="btn btn-accent btn-sm" data-gs="import-submit">解析并导入</button>' +
              '<button type="button" class="btn btn-sm" data-gs="import-cancel">取消</button>' +
              '<span class="gs-import-tip">写法：1–7 为音符，0 休止，- 延长一拍，_ 半拍，. 附点，\' 高八度（如 1\'），, 低八度（如 6,），| 为小节线；可用 标题:/调:/速度:/音色: 行设置元信息。</span>' +
            '</div>' +
          '</div>' +
          '<p class="gs-score-tip">简谱：1–7 为宫商角徵羽五声；数字上方圆点为高八度、下方为低八度；横线延长一拍，下划线为半拍。点「示范演奏」聆听并逐音高亮；点「按乐谱演奏」切到钢琴，跟着高亮琴键逐个弹对即可完成全曲。</p>' +
        '</section>' +
        '</div>' +
      '</div>';
  }

  // =========================================================================
  // 事件绑定
  // =========================================================================
  function bindRootEvents() {
    var root = GS.root;
    root.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-gs]') : null;
      if (!t) return;
      var act = t.dataset.gs;
      if (act === 'search') { doSearchFromInput(); return; }
      if (act === 'chip') { doSearch(t.dataset.q); return; }
      if (act === 'ptab') { GS.panelTab = t.dataset.tab; renderPanel(); return; }
      if (act === 'song') { pickSongFromList(t.dataset.src, Number(t.dataset.i)); return; }
      if (act === 'toggle' || act === 'disc-toggle') { togglePlay(); return; }
      if (act === 'prev') { queueShift(-1); return; }
      if (act === 'next') { queueShift(1); return; }
      if (act === 'mode') { cycleMode(); return; }
      if (act === 'back10') { seekBy(-10); return; }
      if (act === 'fwd10') { seekBy(10); return; }
      if (act === 'timbre') { setTimbre(t.dataset.timbre); return; }
      if (act === 'oct-down') { shiftOctave(-1); return; }
      if (act === 'oct-up') { shiftOctave(1); return; }
      if (act === 'sustain') { setSustain(!GS.sustain); return; }
      if (act === 'kw-minus') { setKeyWidth(GS.keyWidth - 3); return; }
      if (act === 'kw-plus') { setKeyWidth(GS.keyWidth + 3); return; }
      if (act === 'skin-toggle') { GS.skinPanelOpen = !GS.skinPanelOpen; renderSkinPanel(); return; }
      if (act === 'skin-close') { GS.skinPanelOpen = false; renderSkinPanel(); return; }
      if (act === 'skin') { setPianoSkin(t.dataset.skin); return; }
      if (act === 'skin-custom') { setPianoSkin('custom'); return; }
      if (act === 'skin-reset') { setPianoSkin('xuan'); return; }
      if (act === 'skin-random') { randomPianoSkin(); return; }
      if (act === 'rec') { if (GS.rec.on) stopRecording(); else startRecording(); return; }
      if (act === 'rec-play') { replayRecording(t.dataset.id); return; }
      if (act === 'rec-wav') { exportRecordingWav(t.dataset.id); return; }
      if (act === 'rec-del') { removeRecording(t.dataset.id); return; }
      if (act === 'score-pick') { pickScore(Number(t.dataset.idx)); return; }
      if (act === 'demo') { playScoreDemo(); return; }
      if (act === 'demo-stop') { stopScoreDemo(); return; }
      if (act === 'subpage') { setSubPage(t.dataset.page); return; }
      if (act === 'fav-toggle') {
        var arr = listBySrc(t.dataset.src);
        var s = arr[Number(t.dataset.i)];
        if (!s && t.dataset.id != null) {
          var fid = Number(t.dataset.id);
          s = GS.favs.filter(function (x) { return x.id === fid; })[0] || GS.history.filter(function (x) { return x.id === fid; })[0] || (MP.song && MP.song.id === fid ? MP.song : null);
        }
        toggleFav(s); return;
      }
      if (act === 'fav-current') { if (MP.song) toggleFav(MP.song); else toast('还没有播放中的曲目'); return; }
      if (act === 'dl-current') { if (MP.song) downloadSong(MP.song); else toast('还没有播放中的曲目'); return; }
      if (act === 'dl-song') {
        var dlSong = listBySrc(t.dataset.src)[Number(t.dataset.i)] || findSongById(t.dataset.id);
        if (dlSong) downloadSong(dlSong); else toast('未找到该曲目', 'error');
        return;
      }
      if (act === 'lyrics-fold') { toggleLyricsFold(); return; }
      if (act === 'search-hist') { doSearch(t.dataset.q); return; }
      if (act === 'search-del') {
        var dq = t.dataset.q;
        GS.searches = GS.searches.filter(function (x) { return x !== dq; });
        writeStore(STORE_KEYS.searches, GS.searches);
        renderSearchHistory(); renderPanel(); return;
      }
      if (act === 'search-clear') {
        GS.searches = [];
        writeStore(STORE_KEYS.searches, GS.searches);
        renderSearchHistory(); renderPanel(); toast('已清空搜索历史'); return;
      }
      if (act === 'follow') { if (GS.follow.active) stopFollow(); else startFollow(); return; }
      if (act === 'import-toggle') { setScoreImportOpen(!GS.scoreImportOpen); return; }
      if (act === 'import-cancel') { setScoreImportOpen(false); return; }
      if (act === 'import-submit') {
        var ta = $('#gs-import-text', root);
        importScoreText(ta ? ta.value : '');
        return;
      }
      if (act === 'import-del') { deleteCurrentImported(); return; }
      if (act === 'metro') { toggleMetronome(); return; }
      if (act === 'chord') { playChord(t.dataset.chord); return; }
    });
    root.addEventListener('input', function (e) {
      var el = e.target;
      if (!el) return;
      if (el.id === 'gs-seek') {
        MP.seeking = true;
        var dur = bgCurrentDur();
        var curEl = $('#gs-cur-time', root);
        if (curEl && dur) curEl.textContent = fmtTime((Number(el.value) / 1000) * dur);
        return;
      }
      if (el.id === 'gs-vol') {
        var v = Number(el.value);
        if (audioEl) audioEl.volume = Math.max(0, Math.min(1, v / 100));
        if (bgNative() && bgIsNative()) { try { bgNative().bgVolume(Math.max(0, Math.min(1, v / 100))); } catch (_) { /* ignore */ } }
        var lab = $('#gs-vol-label', root);
        if (lab) lab.textContent = String(v);
        return;
      }
      if (el.id === 'gs-score-speed') {
        GS.scoreSpeed = Number(el.value) / 100;
        var sl = $('#gs-score-speed-label', root);
        if (sl) sl.textContent = GS.scoreSpeed.toFixed(1) + '×';
        if (GS.demo.playing) { playScoreDemo(); playScoreDemo(); }
        return;
      }
      if (el.id === 'gs-metro-bpm') { setMetronomeBpm(el.value); return; }
      if (el.dataset && el.dataset.gsSkin) {
        if (!GS.skinCustom) GS.skinCustom = sanitizeSkinPalette(activeSkinPalette());
        var tk = el.dataset.gsSkin;
        if (Object.prototype.hasOwnProperty.call(GS.skinCustom, tk)) {
          GS.skinCustom[tk] = normalizeHex(el.value, GS.skinCustom[tk]);
          GS.pianoSkin = 'custom';
          writeStore(STORE_KEYS.pianoSkinCustom, GS.skinCustom);
          writeStore(STORE_KEYS.pianoSkin, 'custom');
          applyPianoSkin();
          var hexLab = $('[data-hex-for="' + tk + '"]', root);
          if (hexLab) hexLab.textContent = GS.skinCustom[tk];
          var cthumb = $('#gs-skin-custom-thumb', root);
          if (cthumb) cthumb.innerHTML = skinThumbHtml(GS.skinCustom);
          $$('.gs-skin-chip', root).forEach(function (ch) { ch.classList.toggle('on', ch.classList.contains('gs-skin-chip-custom')); });
        }
        return;
      }
    });
    root.addEventListener('change', function (e) {
      var el = e.target;
      if (!el) return;
      if (el.id === 'gs-seek') {
        MP.seeking = false;
        seekFraction(Number(el.value) / 1000);
        return;
      }
      if (el.id === 'gs-score-file') {
        var file = el.files && el.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          var text = String(reader.result || '');
          var ta = $('#gs-import-text', root);
          if (ta) ta.value = text;
          importScoreText(text);
          try { el.value = ''; } catch (_) {}
        };
        reader.readAsText(file, 'utf-8');
        return;
      }
    });
    root.addEventListener('keydown', function (e) {
      if (e.target && e.target.id === 'gs-search-input' && e.key === 'Enter') {
        e.preventDefault();
        doSearchFromInput();
      }
    });
    // 歌词点击跳转
    var lyricsHost = $('#gs-lyrics', root);
    if (lyricsHost) {
      lyricsHost.addEventListener('click', function (e) {
        var line = e.target.closest ? e.target.closest('.gs-lyric-line') : null;
        if (!line) return;
        var t = Number(line.dataset.t);
        if (!isFinite(t) || t < 0) return;
        if (MP.native && bgNative()) {
          var n = bgNative();
          var target = Math.max(0, t - 0.2);
          MP.nativePos = target;
          try { n.bgSeek(Math.round(target * 1000)); if (!MP.playing) { n.bgResume(); MP.playing = true; syncPlayState(); } } catch (_) { /* ignore */ }
          syncAudioUI(); updateLyricAt(target);
          return;
        }
        if (!audioEl) return;
        audioEl.currentTime = Math.max(0, t - 0.2);
        if (audioEl.paused) audioEl.play().catch(function () {});
      });
    }
    // 钢琴指针
    var piano = $('#gs-piano', root);
    if (piano) {
      piano.addEventListener('pointerdown', onPianoPointerDown);
      piano.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
  }

  function doSearchFromInput() {
    var input = GS.root && $('#gs-search-input', GS.root);
    doSearch(input ? input.value : '');
  }
  function doSearch(q) {
    var input = GS.root && $('#gs-search-input', GS.root);
    if (input && q) input.value = q;
    searchMusic(q);
  }

  function setTimbre(name, silent) {
    if (!TIMBRES[name]) return;
    GS.timbre = name;
    if (!GS.root) return;
    $$('#gs-timbres button', GS.root).forEach(function (b) { b.classList.toggle('on', b.dataset.timbre === name); });
    if (!silent) toast('音色切换：' + TIMBRES[name].label);
  }
  function setKeyWidth(w) {
    GS.keyWidth = Math.max(19, Math.min(56, w));
    relayoutPiano();
  }
  function pickScore(idx) {
    if (idx === GS.scoreIdx) return;
    stopScoreDemo(true);
    stopFollow(true);
    GS.scoreIdx = Math.max(0, Math.min(SCORES.length - 1, idx));
    renderScore();
  }

  // =========================================================================
  // 浮动小音碟（左上角快捷入口）
  // =========================================================================
  function bindFloatDisc() {
    var fd = document.getElementById('gs-float-disc');
    GS.floatDisc = fd;
    if (fd) fd.hidden = false; // 所有页面常驻可点击
    if (!fd || fd.dataset.bound === '1') return;
    fd.dataset.bound = '1';
    fd.addEventListener('click', function () {
      if (!GS.mounted) { goGaoshan(); return; } // 其他页面：点击进入高山流水
      setSubPage('hall');
      var player = document.getElementById('gs-player');
      if (player) {
        try {
          var top = player.getBoundingClientRect().top + window.scrollY - 88;
          window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        } catch (_) {}
      }
      player && player.classList.add('gs-flash');
      setTimeout(function () { player && player.classList.remove('gs-flash'); }, 700);
      if (MP.song) togglePlay();
    });
  }

  // =========================================================================
  // 生命周期
  // =========================================================================
  function mount(root) {
    if (!root) return;
    GS.root = root;
    GS.mounted = true;
    root.innerHTML = pageHtml();
    bindRootEvents();
    bindFloatDisc();
    bindNowBar();
    renderPiano();
    applyPianoSkin();
    renderSkinPanel();
    renderChips();
    renderSearchHistory();
    renderScore();
    renderRecordings();
    applyLyricsFold();
    setTimbre(GS.timbre, true);
    setSustain(GS.sustain);
    renderSubPage();
    setNowPlayingUI(MP.song);
    if (MP.lyrics.length) renderLyrics();
    syncAudioUI();
    renderPanel();
    syncPlayState();
    updateNowBar();
    syncNativeNow();
    var searchInput = $('#gs-search-input', root);
    if (searchInput && MP.lastQuery) searchInput.value = MP.lastQuery;
    if (GS.floatDisc) { GS.floatDisc.hidden = false; if (MP.song) $('#gs-float-disc-core').textContent = (MP.song.name || '徵').charAt(0); }
    // 首次进入自动拉取「古琴」精选
    if (!GS.searchDone) {
      GS.searchDone = true;
      MP.lastQuery = '古琴';
      if (searchInput) searchInput.value = '古琴';
      searchMusic('古琴', { remember: false });
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
  }

  function unmount() {
    if (!GS.mounted) return;
    GS.mounted = false;
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', onWindowPointerUp);
    window.removeEventListener('pointercancel', onWindowPointerUp);
    // 松开所有按住的琴键与延音，避免离页后余音不断（在线音乐继续播放）
    GS.pointerNotes.forEach(function (midi) { noteOff(midi); });
    GS.pointerNotes.clear();
    GS.kbDown.forEach(function (off, k) { noteOff(GS.kbBase + off); });
    GS.kbDown.clear();
    if (GS.spaceDown) { GS.spaceDown = false; setSustain(false); }
    GS.sustain = false;
    GS.sustained.forEach(function (m) { releaseVoice(m, 0.08); });
    GS.sustained.clear();
    stopScoreDemo(true);
    stopFollow(true);
    stopReplay();
    stopMetronome();
    clearChordTimers();
    // 不停止正在进行的录音（切页即停，防误录）
    if (GS.rec.on) stopRecording();
    // 小音碟在所有页面常驻（不隐藏），点击可回到高山流水
    GS.root = null;
    updateNowBar();
  }

  function focus() {
    if (!GS.mounted || !GS.root) return;
    var player = $('#gs-player', GS.root);
    if (player) {
      player.classList.add('gs-flash');
      setTimeout(function () { player.classList.remove('gs-flash'); }, 700);
    }
  }

  window.Gaoshan = {
    mount: mount,
    unmount: unmount,
    focus: focus,
    _debug: {
      state: GS, player: MP, get scores() { return SCORES; }, timbres: TIMBRES,
      noteOn: noteOn, noteOff: noteOff, setTimbre: setTimbre,
      search: searchMusic, playScoreDemo: playScoreDemo, stopScoreDemo: stopScoreDemo,
      startRecording: startRecording, stopRecording: stopRecording,
      exportRecordingWav: exportRecordingWav, pickScore: pickScore,
      parseLrc: parseLrc, parseJianpu: parseJianpu,
      importScoreText: importScoreText, deleteCurrentImported: deleteCurrentImported,
      toggleFav: toggleFav, toggleLyricsFold: toggleLyricsFold, setSubPage: setSubPage,
      startFollow: startFollow, stopFollow: stopFollow, followOnNote: followOnNote,
      toggleMetronome: toggleMetronome, setMetronomeBpm: setMetronomeBpm, playChord: playChord,
      updateNowBar: updateNowBar,
    },
  };

  // 在线播放器元素在模块加载时即创建，保证跨路由持续播放；小音碟与底部播放条全页面常驻
  ensureAudioEl();
  bindFloatDisc();
  bindNowBar();
  updateNowBar();
  // 若安卓后台服务仍在播放，重进页面/解锁后恢复曲目、歌词与播放状态
  syncNativeNow();
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) syncNativeNow();
  });
})();
