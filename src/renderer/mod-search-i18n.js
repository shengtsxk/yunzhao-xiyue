/* 云昭·曦月 · 中英文模组搜索（共享模块：Node 主进程 require，渲染进程/移动端 window.ModSearchI18n）
 * 将中文模组名/分类词映射为 Modrinth 可检索的英文关键词，并为英文结果补全常见中文名。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ModSearchI18n = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // type: mod / shader / resourcepack / category（category 仅用于查询翻译，不用于给命中项目加中文名）
  var ENTRIES = [
    { en: 'Sodium', zh: ['钠'] },
    { en: 'Sodium Extra', zh: ['钠附加', '钠扩展'] },
    { en: 'Lithium', zh: ['锂'] },
    { en: 'Phosphor', zh: ['磷'] },
    { en: 'FerriteCore', zh: ['铁氧体核心', '铁氧体'] },
    { en: 'ImmediatelyFast', zh: ['即时快速', '立即快速'] },
    { en: 'EntityCulling', zh: ['实体剔除'] },
    { en: 'More Culling', zh: ['更多剔除'] },
    { en: 'Iris Shaders', zh: ['鸢尾花光影', '彩虹光影', 'Iris光影'], type: 'shader' },
    { en: 'OptiFine', zh: ['高清修复'] },
    { en: 'Create', zh: ['机械动力', '创世'] },
    { en: "Create: Steam 'n' Rails", zh: ['机械动力蒸汽铁路', '蒸汽铁路', '机械动力铁路'] },
    { en: "Farmer's Delight", zh: ['农夫乐事'] },
    { en: 'AppleSkin', zh: ['苹果皮'] },
    { en: 'Just Enough Items', zh: ['物品管理器', '物品管理', 'JEI物品管理器'], aliases: ['JEI'] },
    { en: 'Roughly Enough Items', zh: ['粗略物品管理器', 'REI物品管理器'], aliases: ['REI'] },
    { en: 'EMI', zh: ['EMI管理器', '物品管理器EMI'] },
    { en: 'Jade', zh: ['玉', '翡翠'] },
    { en: 'JourneyMap', zh: ['旅行地图'] },
    { en: "Xaero's Minimap", zh: ['小地图', '艾罗小地图', 'Xaero小地图'], aliases: ['Xaero Minimap'] },
    { en: "Xaero's World Map", zh: ['世界地图', '艾罗世界地图'], aliases: ['Xaero World Map'] },
    { en: 'Twilight Forest', zh: ['暮色森林'] },
    { en: 'Biomes O\' Plenty', zh: ['超多生物群系'] },
    { en: 'Terralith', zh: ['地形改革'] },
    { en: 'Tectonic', zh: ['地壳'] },
    { en: 'Tinkers\' Construct', zh: ['匠魂'] },
    { en: 'Botania', zh: ['植物魔法'] },
    { en: 'Thaumcraft', zh: ['神秘时代'] },
    { en: 'Applied Energistics 2', zh: ['应用能源2', '应用能源', 'AE2'], aliases: ['AE2'] },
    { en: 'Refined Storage', zh: ['精致存储'] },
    { en: 'Mekanism', zh: ['通用机械'] },
    { en: 'Thermal Expansion', zh: ['热力膨胀'] },
    { en: 'Immersive Engineering', zh: ['沉浸工程'] },
    { en: 'Industrial Foregoing', zh: ['工业先锋'] },
    { en: 'Ender IO', zh: ['末影接口'] },
    { en: 'Storage Drawers', zh: ['存储抽屉'] },
    { en: 'Sophisticated Backpacks', zh: ['精致背包', '精妙背包'] },
    { en: 'Iron Chests', zh: ['更多箱子', '铁箱'] },
    { en: 'Comforts', zh: ['舒适'] },
    { en: 'Corpse', zh: ['尸体'] },
    { en: 'Curios', zh: ['饰品'] },
    { en: 'Trinkets', zh: ['饰品栏'] },
    { en: 'Architectury API', zh: ['架构API', '架构前置'] },
    { en: 'Fabric API', zh: ['Fabric前置', 'Fabric接口'] },
    { en: 'Cloth Config', zh: ['布料配置'] },
    { en: 'Mod Menu', zh: ['模组菜单'] },
    { en: 'Mouse Tweaks', zh: ['鼠标整理'] },
    { en: 'Inventory Tweaks', zh: ['物品栏整理'] },
    { en: 'Controlling', zh: ['按键控制'] },
    { en: 'Better Combat', zh: ['更好的战斗'] },
    { en: 'Epic Fight', zh: ['史诗战斗'] },
    { en: 'ParCool', zh: ['跑酷'] },
    { en: 'Waystones', zh: ['传送石碑', '传送石'] },
    { en: 'FTB Quests', zh: ['FTB任务'] },
    { en: 'Quark', zh: ['夸克'] },
    { en: 'Supplementaries', zh: ['附加装饰'] },
    { en: 'Alex\'s Mobs', zh: ['亚历克斯的生物'] },
    { en: 'Ice and Fire', zh: ['冰与火之歌', '冰与火'] },
    { en: 'L_Ender\'s Cataclysm', zh: ['灾变'] },
    { en: 'Born in Chaos', zh: ['混沌降生'] },
    { en: 'The Aether', zh: ['天境'] },
    { en: 'Blue Skies', zh: ['蓝天'] },
    { en: 'Ad Astra', zh: ['星际穿越'] },
    { en: 'Iron\'s Spells', zh: ['铁之咒语', '铁魔法'] },
    { en: 'Ars Nouveau', zh: ['新生魔艺'] },
    { en: 'Blood Magic', zh: ['血魔法'] },
    { en: 'Astral Sorcery', zh: ['星辉魔法'] },
    { en: 'Silent Gear', zh: ['寂静装备'] },
    { en: 'ProjectE', zh: ['等价交换'] },
    { en: 'Vein Mining', zh: ['连锁挖矿'] },
    { en: 'Carry On', zh: ['搬运'] },
    { en: 'Litematica', zh: ['投影'] },
    { en: 'MiniHUD', zh: ['迷你信息'] },
    { en: 'Tweakeroo', zh: ['微调'] },
    { en: 'Dynamic FPS', zh: ['动态帧率'] },
    { en: 'Enhanced Block Entities', zh: ['增强方块实体'] },
    { en: 'ModernFix', zh: ['现代修复'] },
    { en: 'Krypton', zh: ['氪'] },
    { en: 'Starlight', zh: ['星光'] },
    { en: 'Chunky', zh: ['区块预生成'] },
    { en: 'Spark', zh: ['火花'] },
    { en: 'Moonlight Lib', zh: ['月光前置', '月光库'] },
    { en: 'GeckoLib', zh: ['动画库'] },
    { en: 'Complementary Reimagined', zh: ['互补重制光影', '互补重制'], type: 'shader' },
    { en: 'Complementary Shaders', zh: ['互补光影', '互补'], type: 'shader' },
    { en: 'BSL Shaders', zh: ['BSL光影'], type: 'shader' },
    { en: 'Sildur\'s Vibrant Shaders', zh: ['Sildur光影', '西尔杜尔光影'], type: 'shader' },
    { en: 'SEUS PTGI', zh: ['SEUS光影', '西鲁斯光影'], type: 'shader' },
    { en: 'Rethinking Voxels', zh: ['重塑体素'], type: 'shader' },
    { en: 'Photon Shaders', zh: ['光子光影'], type: 'shader' },
    { en: 'Bliss Shaders', zh: ['极乐光影'], type: 'shader' },
    { en: 'Chocapic13', zh: ['巧克力光影'], type: 'shader' },
    { en: 'Faithful 32x', zh: ['忠实32', '原版高清32'], type: 'resourcepack' },
    { en: 'Faithful', zh: ['忠实'], type: 'resourcepack' },
    { en: 'Fresh Animations', zh: ['生动动画'], type: 'resourcepack' },
    { en: 'Bare Bones', zh: ['简朴材质', '裸骨'] },
    { en: 'Stay True', zh: ['保持真实'] },
    { en: 'Patrix', zh: ['帕特里克斯', '高清材质'] },
    { en: 'PureBDcraft', zh: ['纯BD工艺'] },
    { en: 'Better Leaves', zh: ['更好树叶'] },
    { en: 'Visual Vibrance', zh: ['视觉活力'] },
    { en: 'All the Mods', zh: ['全模组', 'ATM整合包'] },
    { en: 'RLCraft', zh: ['RLCraft'] },
    { en: 'Better Minecraft', zh: ['更好的我的世界'] },
    // —— 分类 / 功能关键词（仅翻译）——
    { en: 'optimization', zh: ['优化', '性能优化'], type: 'category' },
    { en: 'performance', zh: ['性能'], type: 'category' },
    { en: 'library', zh: ['前置', '库'], type: 'category' },
    { en: 'api', zh: ['接口'], type: 'category' },
    { en: 'utility', zh: ['实用', '工具'], type: 'category' },
    { en: 'adventure', zh: ['冒险'], type: 'category' },
    { en: 'magic', zh: ['魔法'], type: 'category' },
    { en: 'technology', zh: ['科技'], type: 'category' },
    { en: 'worldgen', zh: ['世界生成'], type: 'category' },
    { en: 'biomes', zh: ['生物群系', '群系'], type: 'category' },
    { en: 'structures', zh: ['建筑结构', '结构'], type: 'category' },
    { en: 'food', zh: ['食物'], type: 'category' },
    { en: 'farming', zh: ['农业', '种田'], type: 'category' },
    { en: 'decoration', zh: ['装饰'], type: 'category' },
    { en: 'building', zh: ['建筑'], type: 'category' },
    { en: 'storage', zh: ['存储'], type: 'category' },
    { en: 'inventory', zh: ['背包', '物品栏'], type: 'category' },
    { en: 'map', zh: ['地图'], type: 'category' },
    { en: 'shader', zh: ['光影'], type: 'category' },
    { en: 'resourcepack', zh: ['资源包'], type: 'category' },
    { en: 'modpack', zh: ['整合包'], type: 'category' },
    { en: 'multiplayer', zh: ['联机', '多人'], type: 'category' },
    { en: 'weapons', zh: ['武器'], type: 'category' },
    { en: 'combat', zh: ['战斗'], type: 'category' },
    { en: 'armor', zh: ['盔甲', '护甲'], type: 'category' },
    { en: 'tools', zh: ['工具'], type: 'category' },
    { en: 'machines', zh: ['机器'], type: 'category' },
    { en: 'automation', zh: ['自动化'], type: 'category' },
    { en: 'trains', zh: ['火车', '铁路'], type: 'category' },
    { en: 'furniture', zh: ['家具'], type: 'category' },
    { en: 'dragons', zh: ['龙'], type: 'category' },
    { en: 'bosses', zh: ['首领', 'boss'], type: 'category' },
    { en: 'mobs', zh: ['生物', '怪物'], type: 'category' },
    { en: 'animals', zh: ['动物'], type: 'category' },
    { en: 'difficulty', zh: ['难度'], type: 'category' },
    { en: 'survival', zh: ['生存'], type: 'category' },
    { en: 'redstone', zh: ['红石'], type: 'category' },
    { en: 'enchantment', zh: ['附魔'], type: 'category' },
    { en: 'potions', zh: ['药水'], type: 'category' },
    { en: 'quests', zh: ['任务'], type: 'category' },
    { en: 'addon', zh: ['附属', '附加', '扩展'], type: 'category' },
    { en: 'client', zh: ['客户端'], type: 'category' },
    { en: 'server', zh: ['服务器'], type: 'category' },
    { en: 'lighting', zh: ['光照'], type: 'category' },
    { en: 'quality of life', zh: ['便捷', '生活品质'], type: 'category' },
  ];

  var ZH_FILLERS = ['我的世界模组', '我的世界', '模组推荐', '模組推薦', '模组', '模組', '插件', '推荐', '推薦', '下载', '下載', '最新版', '最新', '中文版', '中文', 'minecraft模组', 'minecraft'];
  var EN_DROP_LAST = ['mod', 'mods', 'plugin', 'plugins'];
  var EN_STOP = ['minecraft', 'mc'];

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\s\u3000'’"“”`:：·・\-_/\\()（）【】\[\]《》〈〉,.!?！？、]+/g, '');
  }
  function hasZh(s) { return /[\u4e00-\u9fff]/.test(String(s || '')); }
  function cleanSpaces(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  function buildMaps() {
    var zhMap = Object.create(null);
    var enMap = Object.create(null);
    var projectEntries = [];
    ENTRIES.forEach(function (e) {
      var isCat = e.type === 'category';
      (e.zh || []).forEach(function (z) { var k = norm(z); if (k && !zhMap[k]) zhMap[k] = e; });
      var ens = [e.en].concat(e.aliases || []);
      ens.forEach(function (en) { var k = norm(en); if (k && !enMap[k]) enMap[k] = e; });
      if (!isCat) projectEntries.push(e);
    });
    projectEntries.sort(function (a, b) { return b.en.length - a.en.length; });
    return { zhMap: zhMap, enMap: enMap, projectEntries: projectEntries };
  }
  var MAPS = buildMaps();

  function toMatch(e) { return { en: e.en, zh: (e.zh && e.zh[0]) || e.en, type: e.type || 'mod' }; }

  function stripChineseFillers(text) {
    var out = String(text || '');
    var fillers = ZH_FILLERS.slice().sort(function (a, b) { return b.length - a.length; });
    fillers.forEach(function (f) {
      if (hasZh(f)) out = out.split(f).join(' ');
      else out = out.replace(new RegExp(f, 'ig'), ' ');
    });
    return out;
  }

  function translateChineseChunk(chunk) {
    var c = norm(chunk);
    var out = []; var matched = []; var fully = false;
    if (!c) return { out: out, matched: matched, fully: true };
    if (MAPS.zhMap[c]) return { out: [MAPS.zhMap[c].en], matched: [toMatch(MAPS.zhMap[c])], fully: true };
    var i = 0;
    while (i < c.length) {
      var found = null; var flen = 0;
      var maxLen = Math.min(12, c.length - i);
      for (var len = maxLen; len >= 1; len -= 1) {
        var sub = c.slice(i, i + len);
        if (len === 1 && !(i === 0 && c.length === 1)) continue; // 单字只允许整词精确命中，避免误伤
        if (MAPS.zhMap[sub]) { found = MAPS.zhMap[sub]; flen = len; break; }
      }
      if (found) { out.push(found.en); matched.push(toMatch(found)); i += flen; }
      else i += 1;
    }
    return { out: out, matched: matched, fully: out.length > 0 };
  }
  function uniqWords(list) {
    var seen = Object.create(null); var out = [];
    list.forEach(function (w) {
      w = cleanSpaces(w);
      if (!w) return;
      var k = w.toLowerCase();
      if (seen[k]) return; seen[k] = true; out.push(w);
    });
    return out;
  }
  function noteFor(planObj) {
    if (!planObj.matched || !planObj.matched.length) return '';
    var seen = Object.create(null);
    var parts = [];
    planObj.matched.forEach(function (m) {
      var k = m.en.toLowerCase();
      if (seen[k]) return; seen[k] = true;
      parts.push(m.zh + ' → ' + m.en);
    });
    if (!parts.length) return '';
    if (planObj.language === 'zh' || planObj.language === 'mixed') {
      return '中文关键词已翻译检索：' + parts.join('；');
    }
    return '英文关键词 · 中文：' + parts.join('；');
  }

  function plan(query) {
    var original = cleanSpaces(String(query == null ? '' : query)).slice(0, 100);
    var base = { original: original, effectiveQuery: original, language: 'en', translated: false, matched: [], note: '' };
    if (!original) return base;
    var zhDetected = hasZh(original);
    if (!zhDetected) {
      var exactEn = MAPS.enMap[norm(original)];
      var tokens = original.split(/\s+/).filter(Boolean);
      var cleaned = tokens.filter(function (t) { return EN_STOP.indexOf(t.toLowerCase()) === -1; });
      // 去掉末尾的 mod/mods/plugin 填充词（如 sodium mod → sodium）；但保留已收录的整名（如 All the Mods / Mod Menu）
      if (!exactEn && cleaned.length > 1 && EN_DROP_LAST.indexOf(cleaned[cleaned.length - 1].toLowerCase()) !== -1) cleaned = cleaned.slice(0, -1);
      if (!cleaned.length) cleaned = tokens;
      var effectiveEn = cleanSpaces(cleaned.join(' ')) || original;
      var matchedEn = [];
      if (exactEn) matchedEn.push(toMatch(exactEn));
      else {
        // 识别英文查询里的模组词（用于显示中文名，不改变英文检索词）
        var tmp = planEnMatch(original);
        matchedEn = tmp;
      }
      var pEn = { original: original, effectiveQuery: effectiveEn, language: 'en', translated: false, matched: matchedEn, note: '' };
      pEn.note = noteFor(pEn);
      return pEn;
    }
    // 中文或中英混合
    var stripped = stripChineseFillers(original);
    var latinTokens = (stripped.match(/[A-Za-z0-9][A-Za-z0-9'+.-]*/g) || [])
      .filter(function (t) { return EN_STOP.indexOf(t.toLowerCase()) === -1; });
    var zhChunks = stripped.match(/[\u4e00-\u9fff]+/g) || [];
    var enWords = []; var matched = [];
    zhChunks.forEach(function (chunk) {
      var r = translateChineseChunk(chunk);
      r.out.forEach(function (w) { enWords.push(w); });
      r.matched.forEach(function (m) { matched.push(m); });
    });
    latinTokens.forEach(function (t) { enWords.push(t); });
    // 若已命中更具体的整名（如 Create: Steam 'n' Rails），去掉其中被包含的短词（Create），避免重复堆叠
    var drop = Object.create(null);
    matched.forEach(function (m) {
      var lo = m.en.toLowerCase();
      matched.forEach(function (m2) {
        var lo2 = m2.en.toLowerCase();
        if (lo2.length > lo.length && lo2.indexOf(lo + ' ') === 0 || (lo2.length > lo.length && lo2.indexOf(lo + ':') === 0)) drop[lo] = true;
      });
    });
    enWords = enWords.filter(function (w) { return !drop[w.toLowerCase()]; });
    var uniq = uniqWords(enWords);
    var effectiveZh = cleanSpaces(uniq.join(' ')).slice(0, 100);
    var language = latinTokens.length ? 'mixed' : 'zh';
    if (!matched.length) {
      // 没有命中词典的中文词：保留原文交给 Modrinth 全文检索，避免只留下数字/英文残片
      effectiveZh = original;
    }
    if (!effectiveZh) effectiveZh = original;
    var pZh = { original: original, effectiveQuery: effectiveZh, language: language, translated: effectiveZh !== original, matched: matched, note: '' };
    pZh.note = noteFor(pZh);
    return pZh;
  }
  function planEnMatch(text) {
    var n = norm(text);
    var found = [];
    var t = String(text || '').toLowerCase();
    MAPS.projectEntries.forEach(function (e) {
      var keys = [e.en].concat(e.aliases || []);
      for (var i = 0; i < keys.length; i += 1) {
        var k = keys[i].toLowerCase();
        if (t === k || t.indexOf(k + ' ') === 0 || t.indexOf(k + ':') === 0 || t === norm(keys[i])) {
          if (!found.some(function (m) { return m.en === e.en; })) found.push(toMatch(e));
          break;
        }
      }
      if (norm(e.en) === n || (e.aliases || []).some(function (a) { return norm(a) === n; })) {
        if (!found.some(function (m) { return m.en === e.en; })) found.push(toMatch(e));
      }
    });
    return found.slice(0, 3);
  }

  // 为 Modrinth 命中项目补上常见中文名（titleZh），用于中英文结果同屏展示
  function localizeProject(hit) {
    if (!hit) return null;
    var title = String(hit.title || '');
    var slug = String(hit.slug || '');
    var nt = norm(title); var ns = norm(slug);
    // 1) slug / 标题完全等于词条英文名或别名
    for (var i = 0; i < MAPS.projectEntries.length; i += 1) {
      var e = MAPS.projectEntries[i];
      var keys = [e.en].concat(e.aliases || []);
      for (var j = 0; j < keys.length; j += 1) {
        var nk = norm(keys[j]);
        if (nk && (nk === ns || nk === nt)) return { enName: e.en, zhName: (e.zh && e.zh[0]) || '' };
      }
    }
    // 2) 标题以英文主名开头（如 Create: Steam 'n' Rails、Sodium Extra）
    for (var k = 0; k < MAPS.projectEntries.length; k += 1) {
      var e2 = MAPS.projectEntries[k];
      var enN = norm(e2.en);
      if (!enN || enN.length < 3) continue;
      if (nt.indexOf(enN) === 0 && (nt === enN || /^[a-z0-9]/i.test(title.slice(e2.en.length).trim().charAt(0) || 'x') || title.charAt(e2.en.length) === ' ' || title.charAt(e2.en.length) === ':' || title.charAt(e2.en.length) === '-')) {
        return { enName: e2.en, zhName: (e2.zh && e2.zh[0]) || '' };
      }
    }
    // 3) 标题包含中文别名（少数中文标题项目）
    for (var m = 0; m < MAPS.projectEntries.length; m += 1) {
      var e3 = MAPS.projectEntries[m];
      for (var z = 0; z < (e3.zh || []).length; z += 1) {
        if ((e3.zh[z] || '').length >= 2 && title.indexOf(e3.zh[z]) !== -1) return { enName: e3.en, zhName: e3.zh[0] };
      }
    }
    return null;
  }

  function describePlanError(q) { return ''; }

  return {
    plan: plan,
    localizeProject: localizeProject,
    hasZh: hasZh,
    norm: norm,
    entries: ENTRIES,
    dictionaryCount: ENTRIES.length,
  };
});
