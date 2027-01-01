'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const {
  fetchJson,
  fetchText,
  exists,
  ensureDir,
  downloadMany,
  downloadFile,
  sha1File,
} = require('./util');
const {
  getDefaultEnv,
  evalRules,
  parseMavenName,
  mavenKey,
} = require('./rules');
const { ensureJava } = require('./java');

const ENDPOINTS = {
  manifest: 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json',
  resources: 'https://resources.download.minecraft.net',
  fabricMeta: 'https://meta.fabricmc.net/v2',
  fabricMaven: 'https://maven.fabricmc.net/',
  forgeMaven: 'https://maven.minecraftforge.net/',
  forgePromotions: 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json',
  libraries: 'https://libraries.minecraft.net/',
};

function fetchJsonVia(router, url, opts = {}) {
  return fetchJson(url, {
    ...opts,
    urlCandidates: router && typeof router.candidates === 'function' ? router.candidates(url) : undefined,
  });
}

const GAME_LANGUAGES = {
  zh_cn: '简体中文',
  en_us: 'English',
};

function normalizeGameLanguage(value) {
  return String(value || '').toLowerCase() === 'en_us' ? 'en_us' : 'zh_cn';
}

/**
 * 启动前写入 options.txt 的 lang 字段，保证默认进入游戏为简体中文。
 * 保留文件内其它设置，只替换（或补上）lang: 这一行。
 */
function ensureGameLanguage(gameDir, language = 'zh_cn') {
  const lang = normalizeGameLanguage(language);
  const file = path.join(gameDir, 'options.txt');
  let original = null;
  try {
    original = fs.readFileSync(file, 'utf8');
  } catch { /* 首次启动尚无 options.txt */ }
  const hadBom = Boolean(original && original.charCodeAt(0) === 0xFEFF);
  let text = original ? original.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n') : '';
  const lines = text ? text.split('\n') : [];
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  let found = false;
  const next = lines.map((line) => {
    if (/^lang:/.test(line)) {
      found = true;
      return `lang:${lang}`;
    }
    return line;
  });
  if (!found) next.push(`lang:${lang}`);
  const output = next.join('\n') + '\n';
  const changed = original !== output;
  if (changed) {
    fs.mkdirSync(gameDir, { recursive: true });
    fs.writeFileSync(file, output, 'utf8');
  }
  return { path: file, language: lang, label: GAME_LANGUAGES[lang], changed, hadBom };
}

const LAUNCHER_NAME = 'moyun-launcher';
const LAUNCHER_VERSION = '1.4.5';

function assertSafeId(id) {
  if (!id || typeof id !== 'string' || /[\\/:*?"<>|]/.test(id) || id === '.' || id === '..' || id.includes('..')) {
    throw new Error(`非法的版本名称: ${id}`);
  }
  return id;
}

function versionDirOf(gameDir, id) {
  assertSafeId(id);
  return path.join(gameDir, 'versions', id);
}

// ---------------------------------------------------------------------------
// 版本隔离（类 HMCL）：共享 libraries / assets / versions，存档、模组、配置等
// 按版本独立存放在 versions/<versionId>/ 下，与 HMCL「版本隔离」目录布局一致。
// ---------------------------------------------------------------------------
const ISOLATION_CONTENT_ITEMS = [
  'saves',
  'mods',
  'config',
  'resourcepacks',
  'shaderpacks',
  'screenshots',
  'options.txt',
  'optionsof.txt',
  'optionsshaders.txt',
  'servers.dat',
];

/** 计算某个版本实际运行时的 --gameDir：开启隔离且指定版本时指向 versions/<id>/ */
function resolveRunDir({ gameDir, versionId, isolation = false } = {}) {
  if (!gameDir) return '';
  const root = path.resolve(gameDir);
  if (!isolation || !versionId) return root;
  return versionDirOf(root, versionId);
}

function dirExists(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function copyTreeMerge(src, dst, copied) {
  if (!fs.existsSync(dst)) {
    fs.cpSync(src, dst, { recursive: true, force: false, errorOnExist: false });
    copied.push(path.basename(src));
    return;
  }
  const st = fs.statSync(src);
  if (!st.isDirectory()) return; // 已存在同名文件：不覆盖
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (!fs.existsSync(d)) {
      fs.cpSync(s, d, { recursive: true, force: false, errorOnExist: false });
      copied.push(path.relative(path.dirname(dst), d));
    } else if (fs.statSync(s).isDirectory() && dirExists(d)) {
      copyTreeMerge(s, d, copied);
    }
  }
}

/**
 * 把共享目录中已有的存档、模组、配置、资源包、光影包与设置合并复制到版本的隔离目录。
 * 已存在的同名文件不覆盖，可安全重复调用。
 */
function migrateContentToIsolation(gameDir, versionId) {
  const root = path.resolve(gameDir);
  const target = versionDirOf(root, versionId);
  fs.mkdirSync(target, { recursive: true });
  const copied = [];
  for (const item of ISOLATION_CONTENT_ITEMS) {
    const src = path.join(root, item);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(target, item);
    if (!fs.existsSync(dst)) {
      fs.cpSync(src, dst, { recursive: true, force: false, errorOnExist: false });
      copied.push(item);
    } else if (dirExists(src) && dirExists(dst)) {
      copyTreeMerge(src, dst, copied);
    }
  }
  return { versionId, target, copied };
}

function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readVersionJson(gameDir, id) {
  const dir = versionDirOf(gameDir, id);
  const direct = path.join(dir, `${id}.json`);
  if (fs.existsSync(direct)) return readJsonFile(direct);
  if (fs.existsSync(dir)) {
    const any = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.json'));
    if (any) return readJsonFile(path.join(dir, any));
  }
  throw new Error(`未找到版本 ${id} 的 JSON，可能尚未安装`);
}

/**
 * Resolve a version and any inheritsFrom chain (e.g. Fabric / Forge / NeoForge).
 */
function resolveVersion(gameDir, versionId, env = getDefaultEnv()) {
  const chain = [];
  const seen = new Set();
  let cursor = versionId;
  while (cursor) {
    assertSafeId(cursor);
    if (seen.has(cursor)) throw new Error(`版本继承出现循环: ${chain.join(' -> ')} -> ${cursor}`);
    seen.add(cursor);
    const json = readVersionJson(gameDir, cursor);
    chain.push({ id: cursor, json });
    cursor = json.inheritsFrom || null;
  }

  const rootId = chain[chain.length - 1].id;
  const merged = {
    id: versionId,
    type: 'release',
    mainClass: null,
    assets: null,
    assetIndex: null,
    downloads: {},
    logging: {},
    javaVersion: null,
    minimumLauncherVersion: 0,
    releaseTime: null,
    libraries: [],
    arguments: null,
    minecraftArguments: null,
    jarId: rootId,
  };

  const allLibs = [];
  for (const { id, json } of chain.reverse()) {
    // reverse => root first, child last
    if (json.mainClass) merged.mainClass = json.mainClass;
    if (json.type) merged.type = json.type;
    if (json.assets) merged.assets = json.assets;
    if (json.assetIndex) merged.assetIndex = json.assetIndex;
    if (json.downloads) merged.downloads = { ...merged.downloads, ...json.downloads };
    if (json.logging) merged.logging = { ...merged.logging, ...json.logging };
    if (json.javaVersion) merged.javaVersion = json.javaVersion;
    if (json.minimumLauncherVersion != null) merged.minimumLauncherVersion = json.minimumLauncherVersion;
    if (json.releaseTime) merged.releaseTime = json.releaseTime;
    if (json.jar) merged.jarId = json.jar;
    if (id !== versionId && json.jar) merged.jarId = json.jar;
    if (Array.isArray(json.libraries)) allLibs.push(...json.libraries);
    if (json.arguments) {
      merged.arguments = merged.arguments || { game: [], jvm: [] };
      merged.arguments.game.push(...(json.arguments.game || []));
      merged.arguments.jvm.push(...(json.arguments.jvm || []));
    }
    if (typeof json.minecraftArguments === 'string') merged.minecraftArguments = json.minecraftArguments;
  }

  // Child version libraries override parent libraries with the same Maven key.
  const byKey = new Map();
  for (const lib of allLibs) {
    if (!lib || !lib.name) continue;
    const key = lib.name.includes(':') ? mavenKey(lib.name) : lib.name;
    if (byKey.has(key)) byKey.delete(key);
    byKey.set(key, lib);
  }
  merged.libraries = [...byKey.values()];
  merged._chain = chain.map((c) => c.id);
  merged._gameDir = gameDir;

  if (versionId !== rootId) {
    // Modded child without explicit jar: prefer its own jar if present, else root jar.
    const explicit = chain.some((c) => c.json.jar);
    if (!explicit) {
      const ownJar = path.join(versionDirOf(gameDir, versionId), `${versionId}.jar`);
      merged.jarId = fs.existsSync(ownJar) ? versionId : rootId;
    }
  } else {
    merged.jarId = versionId;
  }
  return merged;
}

function isNativeLibrary(lib, maven) {
  if (maven.classifier && maven.classifier.startsWith('natives-')) return true;
  if (/^natives-/.test(maven.artifact || '')) return true;
  return false;
}

/**
 * Collect classpath artifacts, native jars and required downloads that pass OS rules.
 */
function collectLibraries(resolved, ctx) {
  const classpath = [];
  const nativeJars = [];
  const seenCp = new Set();
  const seenNative = new Set();

  for (const lib of resolved.libraries) {
    if (!evalRules(lib.rules, ctx)) continue;
    const maven = parseMavenName(lib.name);
    const artifact = lib.downloads && lib.downloads.artifact;
    const baseUrl = (lib.url || ENDPOINTS.libraries).replace(/\/?$/, '/');
    const nativeEntry = isNativeLibrary(lib, maven);

    let cpArt = null;
    if (artifact) {
      if (artifact.url) {
        cpArt = {
          name: lib.name,
          path: artifact.path || maven.path,
          url: artifact.url,
          sha1: artifact.sha1,
          size: artifact.size,
          verify: true,
        };
      } else if (artifact.path) {
        // Forge 1.20.2+ / 26.x 安装器在本地生成的补丁产物（如 forge-*-client.jar，含 .forge_patched_minecraft），
        // 版本 JSON 里 url 为空、只能由安装器生成：必须照样放进 classpath，否则 bootstrap 会报
        // “Could not find .forge_patched_minecraft in classloader” 并退出 code=1。
        cpArt = {
          name: lib.name,
          path: artifact.path,
          url: '',
          sha1: artifact.sha1,
          size: artifact.size,
          verify: false,
          local: true,
        };
      }
    } else if (lib.name) {
      cpArt = {
        name: lib.name,
        path: maven.path,
        url: baseUrl + maven.path,
        sha1: lib.sha1,
        size: lib.size,
        verify: Boolean(lib.sha1),
      };
    }

    if (cpArt && !seenCp.has(cpArt.path)) {
      seenCp.add(cpArt.path);
      classpath.push(cpArt);
    }
    if (nativeEntry && cpArt) {
      if (!seenNative.has(cpArt.path)) {
        seenNative.add(cpArt.path);
        nativeJars.push({ ...cpArt, legacy: false });
      }
    }

    // Legacy natives: base library with `natives` map pointing at downloads.classifiers.
    if (lib.natives && lib.natives[ctx.osName]) {
      let classifier = lib.natives[ctx.osName];
      if (classifier.includes('${arch}')) {
        const bits = ctx.arch === 'ia32' || ctx.osArch === 'x86' ? '32' : '64';
        classifier = classifier.replace(/\$\{arch\}/g, bits);
      }
      const cls = lib.downloads && lib.downloads.classifiers && lib.downloads.classifiers[classifier];
      if (cls && cls.url) {
        const p = cls.path || `${maven.path.replace(/\.jar$/, '')}-${classifier}.jar`;
        if (!seenNative.has(p)) {
          seenNative.add(p);
          nativeJars.push({
            name: `${lib.name}:${classifier}`,
            path: p,
            url: cls.url,
            sha1: cls.sha1,
            size: cls.size,
            verify: true,
            legacy: true,
          });
        }
      }
    }
  }

  return { classpath, nativeJars };
}

function substitute(value, vars) {
  if (typeof value !== 'string') return value;
  return value.replace(/\$\{([^}]+)\}/g, (_, key) => {
    const v = vars[key];
    return v === undefined || v === null ? '' : String(v);
  });
}

function flattenArgEntry(entry, ctx) {
  if (typeof entry === 'string') return [entry];
  if (entry && typeof entry === 'object') {
    if (entry.rules && !evalRules(entry.rules, ctx)) return [];
    const value = entry.value;
    if (Array.isArray(value)) return value.flatMap((v) => (typeof v === 'string' ? [v] : []));
    if (typeof value === 'string') return [value];
  }
  return [];
}

function splitCommandLine(str) {
  const out = [];
  let cur = '';
  let quote = null;
  let has = false;
  for (const ch of String(str || '')) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) {
        out.push(cur);
        cur = '';
        has = false;
      }
    } else {
      cur += ch;
    }
  }
  if (cur || has) out.push(cur);
  return out;
}

function versionJavaMajor(versionJson) {
  return (versionJson && versionJson.javaVersion && Number(versionJson.javaVersion.majorVersion)) || 8;
}

/**
 * Build a complete, verified launch plan. Throws MISSING_FILES with details if
 * libraries/client jar or the asset index are missing.
 */
function planJavaMajorFallback(resolved) {
  const n = Number(resolved && resolved.javaVersion && resolved.javaVersion.majorVersion);
  return Number.isFinite(n) && n > 0 ? n : 17;
}

function buildLaunchPlan({
  gameDir,
  runGameDir = '',
  versionId,
  account,
  settings = {},
  env = getDefaultEnv(),
  platform = process.platform,
  launcherName = LAUNCHER_NAME,
  launcherVersion = LAUNCHER_VERSION,
  dataDir = '',
}) {
  const resolved = resolveVersion(gameDir, versionId, env);
  const width = Number(settings.width) || 0;
  const height = Number(settings.height) || 0;
  const features = {
    is_demo_user: false,
    has_custom_resolution: width > 0 && height > 0,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  };
  const ctx = { ...env, features };
  const { classpath, nativeJars } = collectLibraries(resolved, ctx);

  const gamePath = path.resolve(gameDir);
  // 版本隔离时 --gameDir / cwd / options.txt 均指向独立的运行目录；libraries、assets、versions 仍共享
  const runPath = path.resolve(runGameDir || gamePath);
  const assetsRoot = path.join(gamePath, 'assets');
  const nativesDir = path.join(versionDirOf(gamePath, versionId), 'natives');
  const cpPaths = classpath.map((c) => path.join(gamePath, 'libraries', c.path));
  const clientJar = path.join(versionDirOf(gamePath, resolved.jarId), `${resolved.jarId}.jar`);
  const fullClasspath = [...cpPaths, clientJar];
  const sep = platform === 'win32' ? ';' : ':';

  const assetIndexId = (resolved.assetIndex && resolved.assetIndex.id) || resolved.assets || 'legacy';
  const accessToken = (account && account.accessToken) || '0';
  const uuid = (account && account.uuid) || '00000000000000000000000000000000';
  const playerName = (account && account.name) || 'Player';
  const vars = {
    auth_player_name: playerName,
    version_name: versionId,
    game_directory: runPath,
    assets_root: assetsRoot,
    game_assets: assetsRoot,
    assets_index_name: assetIndexId,
    auth_uuid: uuid,
    auth_access_token: accessToken,
    auth_session: `token:${accessToken}:${uuid}`,
    clientid: 'moyun-launcher',
    auth_xuid: (account && account.xuid) || '0',
    user_type: account && account.type === 'microsoft' ? 'msa' : 'legacy',
    user_properties: '{}',
    version_type: resolved.type || 'release',
    natives_directory: nativesDir,
    launcher_name: launcherName,
    launcher_version: launcherVersion,
    classpath: fullClasspath.join(sep),
    classpath_separator: sep,
    library_directory: path.join(gamePath, 'libraries'),
    resolution_width: width || 854,
    resolution_height: height || 480,
    quickPlayPath: '',
    quickPlaySingleplayer: '',
    quickPlayMultiplayer: '',
    quickPlayRealms: '',
  };

  // --- JVM arguments ---
  const jvm = [];
  const maxMemory = Math.max(512, Number(settings.memory) || 2048);
  const minMemory = Math.min(maxMemory, Math.max(256, Number(settings.minMemory) || 512));
  jvm.push(`-Xms${minMemory}M`, `-Xmx${maxMemory}M`);

  // Log4j config (if provided by the version JSON)
  const logFile = resolved.logging && resolved.logging.client && resolved.logging.client.file;
  if (logFile && logFile.id) {
    const logPath = path.join(assetsRoot, 'log_configs', logFile.id);
    vars.logging_config = logPath;
  }

  let versionJvm = [];
  if (resolved.arguments && Array.isArray(resolved.arguments.jvm)) {
    versionJvm = resolved.arguments.jvm.flatMap((e) => flattenArgEntry(e, ctx));
  } else {
    versionJvm = ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'];
  }

  const userJvm = splitCommandLine(settings.jvmArgs || '');
  // 帧率优化调度：为 MC 的 G1 收集器设置更短的停顿目标与新生代占比，降低跑图/切维度时的 GC 卡顿。
  // 仅注入用户没有显式指定的参数；fpsBoost 缺省开启，可在设置中关闭。
  const javaMajorForPerf = versionJavaMajor(resolved) || planJavaMajorFallback(resolved);
  if (settings.fpsBoost !== false) {
    const perf = [];

    // 1) 低延迟 GC 调度（Aikar 风格，全部为 HotSpot 标准/实验参数，Java 8–25 通用）
    const gcArgs = [
      '-XX:+UseG1GC',
      '-XX:+ParallelRefProcEnabled',
      '-XX:MaxGCPauseMillis=120',
      '-XX:+DisableExplicitGC',
      '-XX:+UnlockExperimentalVMOptions',
      '-XX:G1NewSizePercent=30',
      '-XX:G1MaxNewSizePercent=45',
      '-XX:G1HeapRegionSize=8M',
      '-XX:G1ReservePercent=20',
      '-XX:G1HeapWastePercent=5',
      '-XX:G1MixedGCCountTarget=4',
      '-XX:InitiatingHeapOccupancyPercent=15',
      '-XX:G1MixedGCLiveThresholdPercent=90',
      '-XX:SurvivorRatio=32',
      '-XX:MaxTenuringThreshold=1',
      '-XX:+PerfDisableSharedMem',
    ];
    if (javaMajorForPerf >= 8) gcArgs.push('-XX:+UseStringDeduplication');
    // 显式指定 GC 的用户参数：尊重用户选择，不再强行追加 G1 参数
    const userChoseGc = userJvm.some((a) => /^-XX:\+Use(Serial|Parallel|Z|Shenandoah|Epsilon)GC$/.test(a));
    if (!userChoseGc) {
      for (const a of gcArgs) {
        // 用户/版本 JSON 已写过同名参数则跳过，避免重复与冲突
        const key = a.replace(/=.*$/, '').replace(/^\+/, '').replace(/^-/, '');
        if (!userJvm.some((u) => u.split('=')[0].replace(/^[-+]/, '') === key.split('=')[0].replace(/^[-+]/, ''))) {
          perf.push(a);
        }
      }
    }
    jvm.push(...perf);
  }

  const combinedJvmRaw = [...versionJvm];
  const hasLogArg = combinedJvmRaw.some((a) => a.includes('log4j.configurationFile'));
  if (vars.logging_config && !hasLogArg) {
    combinedJvmRaw.unshift('-Dlog4j.configurationFile=${logging_config}');
  }
  const processedJvm = combinedJvmRaw.map((a) => substitute(a, vars));
  const hasCp = processedJvm.some((a) => a === '-cp' || a === '-classpath');
  if (!hasCp) {
    processedJvm.unshift('-Djava.library.path=${natives_directory}');
    processedJvm.push('-cp', '${classpath}');
  }
  const processedJvm2 = processedJvm.map((a) => substitute(a, vars));
  jvm.push(...userJvm, ...processedJvm2);

  // --- Game arguments ---
  let gameRaw = [];
  if (resolved.arguments && Array.isArray(resolved.arguments.game)) {
    gameRaw = resolved.arguments.game.flatMap((e) => flattenArgEntry(e, ctx));
  } else if (resolved.minecraftArguments) {
    gameRaw = splitCommandLine(resolved.minecraftArguments);
  } else {
    gameRaw = [
      '--username', '${auth_player_name}',
      '--version', '${version_name}',
      '--gameDir', '${game_directory}',
      '--assetsDir', '${assets_root}',
      '--assetIndex', '${assets_index_name}',
      '--uuid', '${auth_uuid}',
      '--accessToken', '${auth_access_token}',
      '--userType', '${user_type}',
      '--versionType', '${version_type}',
    ];
  }
  let game = gameRaw.map((a) => substitute(a, vars));
  if (settings.fullscreen && !game.includes('--fullscreen')) game.push('--fullscreen');
  if (features.has_custom_resolution && !game.includes('--width')) {
    game.push('--width', String(width), '--height', String(height));
  }
  if (!game.includes('--userProperties')) game.push('--userProperties', '{}');

  const mainClass = resolved.mainClass || 'net.minecraft.client.main.Main';

  // --- Verify local files ---
  const missing = [];
  const checkedLibPaths = new Set();
  for (const c of [...classpath, ...nativeJars]) {
    const p = path.join(gamePath, 'libraries', c.path);
    if (checkedLibPaths.has(p)) continue;
    checkedLibPaths.add(p);
    if (fs.existsSync(p)) continue;
    if (c.url) missing.push({ type: 'library', name: c.name, path: p, url: c.url, sha1: c.sha1, size: c.size });
    else missing.push({ type: 'local', name: c.name, path: p, url: '', sha1: c.sha1 || '', size: c.size || 0, local: true });
  }
  if (!fs.existsSync(clientJar)) {
    missing.push({ type: 'client', name: resolved.jarId, path: clientJar, url: resolved.downloads?.client?.url });
  }
  const assetIndexPath = path.join(assetsRoot, 'indexes', `${assetIndexId}.json`);
  if (!fs.existsSync(assetIndexPath)) {
    missing.push({ type: 'assetIndex', name: assetIndexId, path: assetIndexPath, url: resolved.assetIndex?.url });
  }
  const logPath = logFile && logFile.id ? path.join(assetsRoot, 'log_configs', logFile.id) : null;
  if (logPath && !fs.existsSync(logPath)) {
    missing.push({ type: 'logConfig', name: logFile.id, path: logPath, url: logFile.url, sha1: logFile.sha1, size: logFile.size });
  }
  // Modern Minecraft needs the indexed asset objects (textures, fonts, sounds, languages).
  // 启动加速：校验几千个资源对象存在性很费时。把结果按「索引文件 mtime/size + 各 hash 前缀目录 mtime」
  // 缓存到 dataDir；后续启动只需检查 256 个前缀目录的时间戳（任一变化就自动重新全量校验）。
  if (resolved.assetIndex && fs.existsSync(assetIndexPath)) {
    const objectsRoot = path.join(assetsRoot, 'objects');
    const cacheFile = dataDir ? path.join(dataDir, 'cache', 'launch-assets.json') : '';
    const cacheKey = `${gamePath}|${assetIndexId}`;
    let cache = null;
    let idxStat = null;
    try { idxStat = fs.statSync(assetIndexPath); } catch { /* ignore */ }
    if (cacheFile && idxStat) {
      try {
        const all = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
        const rec = all && all[cacheKey];
        if (rec && rec.indexMtimeMs === idxStat.mtimeMs && rec.indexSize === idxStat.size && rec.prefixes && typeof rec.prefixes === 'object') {
          let unchanged = true;
          for (const [prefix, mtime] of Object.entries(rec.prefixes)) {
            try {
              if (fs.statSync(path.join(objectsRoot, prefix)).mtimeMs !== mtime) { unchanged = false; break; }
            } catch { unchanged = false; break; }
          }
          if (unchanged) cache = all;
        }
      } catch { /* 缓存不存在或损坏时全量校验 */ }
    }
    if (!cache) {
      let assetMissing = 0;
      try {
        const assetIndexJson = JSON.parse(fs.readFileSync(assetIndexPath, 'utf8'));
        const objects = assetIndexJson && assetIndexJson.objects ? Object.values(assetIndexJson.objects) : [];
        const base = String(ENDPOINTS.resources).replace(/\/$/, '');
        const seenHashes = new Set();
        const prefixMtimes = {};
        for (const info of objects) {
          const hash = info && info.hash ? String(info.hash) : null;
          if (!hash || seenHashes.has(hash)) continue;
          seenHashes.add(hash);
          const prefix = hash.slice(0, 2);
          if (!(prefix in prefixMtimes)) {
            try { prefixMtimes[prefix] = fs.statSync(path.join(objectsRoot, prefix)).mtimeMs; }
            catch { prefixMtimes[prefix] = -1; }
          }
          const dest = path.join(objectsRoot, prefix, hash);
          if (!fs.existsSync(dest)) {
            assetMissing += 1;
            missing.push({
              type: 'asset',
              name: `资源 ${hash.slice(0, 10)}…`,
              path: dest,
              url: `${base}/${prefix}/${hash}`,
              sha1: hash,
              size: info.size || 0,
            });
          }
        }
        // 只有全部齐全且每个前缀目录都存在时才写缓存；缺过文件就老老实实每次全量查。
        if (cacheFile && idxStat && assetMissing === 0 && Object.values(prefixMtimes).every((m) => m >= 0)) {
          try {
            fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
            let all = {};
            try { all = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) || {}; } catch { all = {}; }
            all[cacheKey] = { indexMtimeMs: idxStat.mtimeMs, indexSize: idxStat.size, prefixes: prefixMtimes, checkedAt: Date.now() };
            fs.writeFileSync(cacheFile, JSON.stringify(all));
          } catch { /* 写缓存失败不影响启动 */ }
        }
      } catch { /* 资产索引损坏时由启动阶段其它错误反馈 */ }
    }
  }

  const plan = {
    versionId,
    resolvedId: resolved.id,
    jarId: resolved.jarId,
    mainClass,
    javaMajor: versionJavaMajor(resolved),
    javaComponent: resolved.javaVersion?.component || null,
    type: resolved.type,
    gameDir: gamePath,
    runGameDir: runPath,
    isolated: runPath !== gamePath,
    assetsRoot,
    assetIndexId,
    nativesDir,
    classpath: fullClasspath,
    classpathEntries: classpath,
    nativeJars,
    missing,
    jvmArgs: jvm,
    gameArgs: game,
    args: [...jvm, mainClass, ...game],
    releaseTime: resolved.releaseTime,
    resolved,
  };
  return plan;
}

function assertPlanReady(plan) {
  if (plan.missing.length) {
    const hasLocal = plan.missing.some((m) => m.local || !m.url);
    const err = new Error(hasLocal
      ? `版本文件不完整（缺少 ${plan.missing.length} 项，其中包含 Forge/加载器安装器本地生成的补丁文件），请删除该版本后重新安装 Forge`
      : `版本文件不完整（缺少 ${plan.missing.length} 项），请补全或重新安装`);
    err.code = 'MISSING_FILES';
    err.missing = plan.missing;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Manifest / detail helpers
// ---------------------------------------------------------------------------

async function fetchManifest(url = ENDPOINTS.manifest, opts = {}) {
  return fetchJsonVia(opts.router, url, { timeout: 20000 });
}

async function fetchVersionDetail(versionMeta, opts = {}) {
  const json = await fetchJsonVia(opts.router, versionMeta.url, { timeout: 20000 });
  return {
    id: json.id,
    type: json.type,
    releaseTime: json.releaseTime,
    time: json.time,
    mainClass: json.mainClass,
    javaVersion: json.javaVersion || { majorVersion: 8 },
    assetIndex: json.assetIndex || null,
    clientSize: json.downloads?.client?.size || 0,
    librariesCount: (json.libraries || []).length,
    minimumLauncherVersion: json.minimumLauncherVersion || 0,
  };
}

/**
 * Install a vanilla version from Mojang metadata into gameDir.
 */
async function installVersion(versionId, opts = {}) {
  const {
    gameDir,
    includeAssets = true,
    concurrency = 16,
    threads = 4,
    signal,
    onProgress = () => {},
    env = getDefaultEnv(),
    router = null,
  } = opts;
  await ensureDir(gameDir);
  assertSafeId(versionId);
  onProgress({ phase: 'meta', message: '获取版本清单…', percent: 1 });
  const manifest = opts.manifest || await fetchManifest(opts.manifestUrl, { router });
  const meta = manifest.versions.find((v) => v.id === versionId);
  if (!meta) throw new Error(`版本清单中不存在 ${versionId}`);
  const json = await fetchJsonVia(router, meta.url, { timeout: 20000 });
  if (json.id !== versionId) throw new Error('版本元数据 ID 不匹配');

  const vdir = versionDirOf(gameDir, versionId);
  await ensureDir(vdir);
  const jsonPath = path.join(vdir, `${versionId}.json`);
  await fsp.writeFile(jsonPath, JSON.stringify(json, null, 2));

  // Download tasks: client jar + libraries + logging + asset index
  const features = {
    is_demo_user: false,
    has_custom_resolution: false,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  };
  const ctx = { ...env, features };
  const { classpath, nativeJars } = collectLibraries({ libraries: json.libraries || [] }, ctx);

  const files = [];
  const client = json.downloads && json.downloads.client;
  if (client && client.url) {
    files.push({
      url: client.url,
      dest: path.join(vdir, `${versionId}.jar`),
      sha1: client.sha1,
      size: client.size,
      label: '客户端主程序',
      verify: true,
      group: 'client',
    });
  }
  const libSeen = new Set();
  for (const lib of [...classpath, ...nativeJars]) {
    if (libSeen.has(lib.path)) continue;
    libSeen.add(lib.path);
    if (!lib.url) continue;
    files.push({
      url: lib.url,
      dest: path.join(gameDir, 'libraries', lib.path),
      sha1: lib.sha1,
      size: lib.size,
      label: lib.path,
      verify: Boolean(lib.sha1),
      group: 'libs',
    });
  }
  const logFile = json.logging && json.logging.client && json.logging.client.file;
  if (logFile && logFile.url) {
    files.push({
      url: logFile.url,
      dest: path.join(gameDir, 'assets', 'log_configs', logFile.id),
      sha1: logFile.sha1,
      size: logFile.size,
      label: '日志配置',
      verify: true,
      group: 'meta',
    });
  }
  let assetIndexJson = null;
  if (json.assetIndex && json.assetIndex.url) {
    files.push({
      url: json.assetIndex.url,
      dest: path.join(gameDir, 'assets', 'indexes', `${json.assetIndex.id}.json`),
      sha1: json.assetIndex.sha1,
      size: json.assetIndex.size,
      label: '资源索引',
      verify: true,
      group: 'meta',
    });
    assetIndexJson = await fetchJsonVia(router, json.assetIndex.url, { timeout: 30000 });
  }

  // Asset objects
  const assetFiles = [];
  const assetBase = String(opts.assetBaseUrl || ENDPOINTS.resources).replace(/\/$/, '');
  if (includeAssets && assetIndexJson && assetIndexJson.objects) {
    const seen = new Set();
    for (const info of Object.values(assetIndexJson.objects)) {
      if (!info || !info.hash || seen.has(info.hash)) continue;
      seen.add(info.hash);
      const prefix = info.hash.slice(0, 2);
      assetFiles.push({
        url: `${assetBase}/${prefix}/${info.hash}`,
        dest: path.join(gameDir, 'assets', 'objects', prefix, info.hash),
        sha1: info.hash,
        size: info.size,
        label: `资源 ${info.hash.slice(0, 8)}`,
        verify: false,
        group: 'assets',
      });
    }
  }

  const totalFiles = files.length + assetFiles.length;
  const coreWeight = 0.35; // core files count 35% of progress, assets 65%
  const coreBytes = files.reduce((s, f) => s + (f.size || 0), 0);
  const assetBytes = assetFiles.reduce((s, f) => s + (f.size || 0), 0);

  let lastEmit = 0;
  const report = (phase, message, extra = {}) => {
    const now = Date.now();
    if (phase !== 'done' && now - lastEmit < 120) return;
    lastEmit = now;
    onProgress({ phase, message, ...extra });
  };

  // Core files (client, libraries, meta) first, then assets.
  report('core', '下载客户端与运行库…', { percent: 2, files: 0, totalFiles });
  const urlResolver = router && typeof router.candidates === 'function' ? (it) => router.candidates(it.url) : undefined;
  await downloadMany(files, {
    concurrency,
    segments: threads,
    signal,
    urlResolver,
    onProgress: ({ doneFiles, totalFiles: t, bytes, totalBytes }) => {
      const frac = t ? Math.min(1, bytes / Math.max(1, totalBytes || coreBytes || 1)) : 1;
      report('core', `下载客户端与运行库  ${doneFiles}/${t}`, {
        percent: 2 + frac * 38,
        files: doneFiles,
        totalFiles,
        bytesDone: bytes,
        bytesTotal: totalBytes || coreBytes,
      });
    },
  });

  if (assetFiles.length) {
    report('assets', '下载资源文件（声音、语言等）…', { percent: 41, files: files.length, totalFiles });
    await downloadMany(assetFiles, {
      concurrency: Math.max(concurrency, 16),
      segments: threads,
      signal,
      urlResolver,
      onProgress: ({ doneFiles, totalFiles: t, bytes, totalBytes }) => {
        const frac = t ? Math.min(1, bytes / Math.max(1, totalBytes || assetBytes || 1)) : 1;
        report('assets', `下载资源文件  ${doneFiles}/${t}`, {
          percent: 41 + frac * 57,
          files: files.length + doneFiles,
          totalFiles,
          bytesDone: (coreBytes || 0) + bytes,
          bytesTotal: (coreBytes || 0) + (totalBytes || assetBytes),
        });
      },
    });
  } else if (!includeAssets) {
    report('assets', '已跳过完整资源下载（可在启动器中重新补全）', { percent: 80, files: files.length, totalFiles });
  }

  const metaPath = path.join(vdir, '.moyun.json');
  await fsp.writeFile(metaPath, JSON.stringify({
    id: versionId,
    installedAt: new Date().toISOString(),
    includeAssets,
    releaseTime: json.releaseTime || meta.releaseTime,
  }, null, 2));

  report('done', '安装完成', { percent: 100, files: totalFiles, totalFiles });
  return { id: versionId, path: vdir, includeAssets, totalFiles, javaMajor: versionJavaMajor(json) };
}

/**
 * Repair missing core files for an installed vanilla version.
 */
async function repairMissing(plan, opts = {}) {
  const { gameDir, concurrency = 16, threads = 4, signal, onProgress = () => {}, router = null } = opts;
  const items = plan.missing.filter((m) => m.url).map((m) => ({
    url: m.url,
    dest: m.path,
    sha1: m.sha1,
    size: m.size,
    label: m.name,
    verify: Boolean(m.sha1),
  }));
  if (!items.length) return;
  const urlResolver = router && typeof router.candidates === 'function' ? (it) => router.candidates(it.url) : undefined;
  await downloadMany(items, { concurrency, segments: threads, signal, onProgress, urlResolver });
}

// ---------------------------------------------------------------------------
// Fabric
// ---------------------------------------------------------------------------

async function fetchFabricLoaderVersions(gameVersion, opts = {}) {
  const router = opts.router || null;
  const url = `${ENDPOINTS.fabricMeta}/versions/loader/${encodeURIComponent(gameVersion)}`;
  const data = await fetchJsonVia(router, url, { timeout: 20000 });
  return (Array.isArray(data) ? data : []).map((item) => ({
    version: item.loader.version,
    stable: Boolean(item.loader.stable),
    maven: item.loader.maven,
  }));
}

async function installFabricProfile(gameVersion, loaderVersion, opts = {}) {
  const { gameDir, concurrency = 16, threads = 4, signal, onProgress = () => {}, router = null } = opts;
  onProgress({ phase: 'meta', message: '获取 Fabric 配置…', percent: 42 });
  const url = `${ENDPOINTS.fabricMeta}/versions/loader/${encodeURIComponent(gameVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`;
  const profile = await fetchJsonVia(router, url, { timeout: 20000 });
  const id = assertSafeId(profile.id || `fabric-loader-${loaderVersion}-${gameVersion}`);
  const vdir = versionDirOf(gameDir, id);
  await ensureDir(vdir);
  await fsp.writeFile(path.join(vdir, `${id}.json`), JSON.stringify(profile, null, 2));

  const files = [];
  for (const lib of profile.libraries || []) {
    if (!lib || !lib.name) continue;
    const maven = parseMavenName(lib.name);
    const artifact = lib.downloads && lib.downloads.artifact;
    if (artifact && artifact.url) {
      files.push({
        url: artifact.url,
        dest: path.join(gameDir, 'libraries', artifact.path || maven.path),
        sha1: artifact.sha1,
        size: artifact.size,
        label: maven.file,
        verify: Boolean(artifact.sha1),
      });
    } else {
      const base = (lib.url || ENDPOINTS.fabricMaven).replace(/\/?$/, '/');
      files.push({
        url: base + maven.path,
        dest: path.join(gameDir, 'libraries', maven.path),
        sha1: lib.sha1,
        size: lib.size,
        label: maven.file,
        verify: Boolean(lib.sha1),
      });
    }
  }
  const urlResolver = router && typeof router.candidates === 'function' ? (it) => router.candidates(it.url) : undefined;
  await downloadMany(files, {
    concurrency,
    segments: threads,
    signal,
    urlResolver,
    onProgress: ({ doneFiles, totalFiles, bytes, totalBytes }) => {
      const frac = totalFiles ? doneFiles / totalFiles : 1;
      onProgress({
        phase: 'fabric',
        message: `下载 Fabric 组件  ${doneFiles}/${totalFiles}`,
        percent: 42 + Math.min(1, bytes / Math.max(1, totalBytes || 1)) * 55,
        files: doneFiles + 1,
        totalFiles: totalFiles + 1,
      });
    },
  });
  await fsp.writeFile(path.join(vdir, '.moyun.json'), JSON.stringify({
    id,
    loader: 'fabric',
    loaderVersion,
    gameVersion,
    installedAt: new Date().toISOString(),
  }, null, 2));
  return { id, gameVersion, loaderVersion };
}

// ---------------------------------------------------------------------------
// Forge
// ---------------------------------------------------------------------------

function fetchTextVia(router, url, opts = {}) {
  return fetchText(url, {
    ...opts,
    urlCandidates: router && typeof router.candidates === 'function' ? router.candidates(url) : undefined,
  });
}

function compareDotted(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => Number(x) || 0);
  const pb = String(b).split(/[.-]/).map((x) => Number(x) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function forgePrefix(gameVersion) {
  return `${gameVersion}-`;
}

/** 从 maven-metadata.xml 中提取某个 Minecraft 版本对应的 Forge 加载器版本 */
function parseForgeMetadata(xml, gameVersion) {
  const prefix = forgePrefix(gameVersion);
  const out = new Set();
  const re = /<version>\s*([^<\s]+)\s*<\/version>/g;
  let m;
  while ((m = re.exec(String(xml || '')))) {
    const raw = m[1];
    if (!raw.startsWith(prefix)) continue;
    const ver = raw.slice(prefix.length);
    if (/^\d+(?:\.\d+)+$/.test(ver)) out.add(ver);
  }
  return [...out].sort((a, b) => compareDotted(b, a));
}

/** 从 promotions_slim.json 中提取某个 Minecraft 版本的 recommended / latest 标记 */
function parseForgePromotions(promos, gameVersion) {
  const map = new Map();
  for (const [k, v] of Object.entries(promos || {})) {
    if (!k.startsWith(forgePrefix(gameVersion))) continue;
    const ver = String(v || '');
    if (!/^\d+(?:\.\d+)+$/.test(ver)) continue;
    const channel = k.slice(forgePrefix(gameVersion).length);
    if (channel !== 'recommended' && channel !== 'latest') continue;
    const cur = map.get(ver) || { version: ver, recommended: false, latest: false };
    cur[channel] = true;
    map.set(ver, cur);
  }
  return [...map.values()];
}

async function fetchForgeLoaderVersions(gameVersion, opts = {}) {
  const router = opts.router || null;
  const merged = new Map();
  const errors = [];
  try {
    const data = await fetchJsonVia(router, ENDPOINTS.forgePromotions, { timeout: 15000 });
    const promos = (data && data.promos) || data || {};
    for (const item of parseForgePromotions(promos, gameVersion)) merged.set(item.version, { ...item });
  } catch (err) {
    errors.push(err);
  }
  try {
    const xml = await fetchTextVia(router, `${ENDPOINTS.forgeMaven}net/minecraftforge/forge/maven-metadata.xml`, { timeout: 20000 });
    for (const ver of parseForgeMetadata(xml, gameVersion)) {
      const cur = merged.get(ver) || { version: ver, recommended: false, latest: false };
      merged.set(ver, cur);
    }
  } catch (err) {
    errors.push(err);
  }
  if (!merged.size) {
    if (errors.length === 2) throw errors[0];
    return [];
  }
  const rank = (v) => (v.recommended ? 0 : v.latest ? 1 : 2);
  return [...merged.values()].sort((a, b) => rank(a) - rank(b) || compareDotted(b.version, a.version));
}

function cleanInstallerLine(line) {
  return String(line || '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/\r/g, '')
    .trim();
}

function runProcess(javaPath, args, { cwd, signal, extraEnv, onLine }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(javaPath, args, {
        cwd,
        env: { ...process.env, ...(extraEnv || {}) },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      reject(err);
      return;
    }
    const tail = [];
    const push = (chunk) => {
      const text = chunk.toString('utf8');
      for (const raw of text.split(/\r?\n/)) {
        const line = cleanInstallerLine(raw);
        if (!line) continue;
        tail.push(line);
        if (tail.length > 60) tail.shift();
        if (onLine) onLine(line);
      }
    };
    child.stdout.on('data', push);
    child.stderr.on('data', push);
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    child.on('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (aborted) {
        const err = new Error('已取消安装');
        err.code = 'ABORTED';
        reject(err);
        return;
      }
      resolve({ code, tail });
    });
  });
}

async function findForgeInstalledVersion(gameDir, gameVersion, loaderVersion, installedBefore) {
  const versionsRoot = path.join(gameDir, 'versions');
  let dirs = [];
  try {
    dirs = await fsp.readdir(versionsRoot, { withFileTypes: true });
  } catch { /* ignore */ }
  const candidates = [];
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    if (installedBefore.has(d.name)) continue;
    const id = d.name;
    let json;
    try {
      json = JSON.parse(await fsp.readFile(path.join(versionsRoot, id, `${id}.json`), 'utf8'));
    } catch { continue; }
    const hay = `${id} ${json.mainClass || ''}`.toLowerCase();
    if (!hay.includes('forge')) continue;
    if (json.inheritsFrom && json.inheritsFrom !== gameVersion) continue;
    const exact = id.toLowerCase().includes(`forge-${loaderVersion}`.toLowerCase()) || id.toLowerCase().includes(`${loaderVersion}-`.toLowerCase());
    candidates.push({ id, exact });
  }
  candidates.sort((a, b) => Number(b.exact) - Number(a.exact));
  return candidates[0]?.id || null;
}

/**
 * 安装 Forge 客户端：
 *  - 若原版基础版本尚未安装，先用本启动器自动安装原版；
 *  - 自动准备对应 Java（Forge 26.x 需要 Java 25）；
 *  - 下载官方 installer 并执行 --installClient，产出可被本启动器直接启动的 Forge 版本。
 */
async function installForgeProfile(gameVersion, loaderVersion, opts = {}) {
  const {
    gameDir,
    concurrency = 16,
    signal,
    onProgress = () => {},
    router = null,
    includeAssets = true,
    dataDir = null,
    bundledDirs = [],
    settings = {},
    manifest = null,
    platform = process.platform,
    arch = process.arch,
    cacheDir = null,
    extraEnv = null,
    javaPath: presetJavaPath = null,
    extraJvmTrust = false,
  } = opts;
  const gv = assertSafeId(gameVersion);
  if (!/^[0-9A-Za-z._-]+$/.test(String(loaderVersion || ''))) throw new Error('Forge 加载器版本号不合法');
  await ensureDir(gameDir);

  const expectedId = `${gv}-forge-${loaderVersion}`;
  const expectedDir = versionDirOf(gameDir, expectedId);
  if (await exists(path.join(expectedDir, `${expectedId}.json`))) {
    if (!(await exists(path.join(expectedDir, '.moyun.json')))) {
      await fsp.writeFile(path.join(expectedDir, '.moyun.json'), JSON.stringify({
        id: expectedId, loader: 'Forge', loaderVersion, gameVersion: gv, forgeVersion: `${gv}-${loaderVersion}`, installedAt: new Date().toISOString(),
      }, null, 2));
    }
    onProgress({ phase: 'done', message: 'Forge 版本已存在', percent: 100 });
    return { id: expectedId, gameVersion: gv, loaderVersion, loader: 'Forge', alreadyInstalled: true };
  }

  // 1) 基础原版
  const baseDir = versionDirOf(gameDir, gv);
  const baseJsonFile = path.join(baseDir, `${gv}.json`);
  if (!(await exists(baseJsonFile))) {
    onProgress({ phase: 'meta', message: `先安装原版 Minecraft ${gv}…`, percent: 2 });
    await installVersion(gv, {
      gameDir,
      includeAssets,
      concurrency,
      threads: Number(opts.threads) || 4,
      signal,
      router,
      manifest,
      onProgress: (p) => {
        const pct = Number(p?.percent) || 0;
        onProgress({
          phase: 'base',
          message: p?.message ? `原版基础 · ${p.message}` : '正在安装原版基础…',
          percent: 2 + Math.min(1, pct / 100) * 26,
          files: p?.files ? p.files + 1 : undefined,
          totalFiles: p?.totalFiles ? p.totalFiles + 1 : undefined,
        });
      },
    });
  } else {
    onProgress({ phase: 'meta', message: '已检测到原版基础，继续安装 Forge…', percent: 28 });
  }
  let baseJson;
  try {
    baseJson = JSON.parse(await fsp.readFile(baseJsonFile, 'utf8'));
  } catch {
    throw new Error(`原版版本文件损坏：${gv}`);
  }
  const javaMajor = versionJavaMajor(baseJson);

  // 2) Java 运行时
  let java;
  if (presetJavaPath) {
    java = { path: presetJavaPath, major: javaMajor };
  } else {
    onProgress({ phase: 'java', message: `准备 Java ${javaMajor}+ 运行时…`, percent: 30 });
    const ensured = await ensureJava(javaMajor, {
      dataDir,
      bundledDirs,
      settings,
      router,
      signal,
      platform,
      arch,
      onProgress: (p) => {
        onProgress({ phase: 'java', message: p?.message || '准备 Java 运行时…', percent: 30 + (Number(p?.percent) || 0) * 0.08 });
      },
    });
    java = ensured.java;
  }

  // 3) Forge 安装器要求游戏目录存在 launcher_profiles.json
  const profilesFile = path.join(gameDir, 'launcher_profiles.json');
  if (!(await exists(profilesFile))) {
    await fsp.writeFile(profilesFile, JSON.stringify({ profiles: {}, settings: {}, version: 3 }, null, 2));
  }

  // 4) 下载安装器
  const combo = `${gv}-${loaderVersion}`;
  const fileName = `forge-${combo}-installer.jar`;
  const downloadDir = cacheDir || path.join(gameDir, '.moyun-cache', 'forge');
  await ensureDir(downloadDir);
  const installerPath = path.join(downloadDir, fileName);
  const officialUrl = `${ENDPOINTS.forgeMaven}net/minecraftforge/forge/${combo}/${fileName}`;
  let needDownload = true;
  try {
    const st = await fsp.stat(installerPath);
    if (st.size > 200 * 1024) needDownload = false;
  } catch { /* ignore */ }
  if (needDownload) {
    const urls = router && typeof router.candidates === 'function' ? router.candidates(officialUrl) : [officialUrl];
    await downloadFile(officialUrl, installerPath, {
      urls,
      timeout: 60000,
      signal,
      retries: 2,
      segments: Number(opts.threads) || 4,
      onProgress: (p) => {
        const frac = p?.totalBytes ? Math.min(1, (p.bytes || 0) / p.totalBytes) : 0;
        onProgress({ phase: 'forge-download', message: `下载 Forge 安装器 ${Math.round(frac * 100)}%`, percent: 38 + frac * 6 });
      },
    });
  }
  onProgress({ phase: 'forge', message: '正在安装 Forge（首次需打补丁，约 1–2 分钟）…', percent: 45 });

  // 5) 执行 installer
  const before = new Set();
  try {
    for (const d of await fsp.readdir(path.join(gameDir, 'versions'), { withFileTypes: true })) before.add(d.name);
  } catch { /* ignore */ }
  let lineCount = 0;
  const runEnv = { ...(extraEnv || {}) };
  if (extraJvmTrust) {
    // 仅用于测试环境注入受信任证书，正常用户环境不需要
    const trust = process.env.MOYUN_TEST_JAVA_TRUSTSTORE;
    if (trust) runEnv.JAVA_TOOL_OPTIONS = `-Djavax.net.ssl.trustStore=${trust} -Djavax.net.ssl.trustStorePassword=changeit -Djavax.net.ssl.trustStoreType=PKCS12`;
  }
  const result = await runProcess(java.path || java, ['-jar', installerPath, '--installClient', gameDir], {
    cwd: gameDir,
    signal,
    extraEnv: runEnv,
    onLine: (line) => {
      lineCount += 1;
      const percent = 48 + Math.min(1, lineCount / 900) * 42;
      const short = line.length > 86 ? `${line.slice(0, 83)}…` : line;
      onProgress({ phase: 'forge', message: `Forge · ${short}`, percent });
    },
  });
  if (result.code !== 0) {
    const tailText = result.tail.slice(-8).join('\n');
    const err = new Error(`Forge 安装器执行失败（退出码 ${result.code}）${tailText ? `：${tailText}` : ''}`);
    err.code = 'FORGE_INSTALL_FAILED';
    err.log = result.tail;
    throw err;
  }

  // 6) 校验产物
  onProgress({ phase: 'verify', message: '校对 Forge 版本文件…', percent: 94 });
  let installedId = expectedId;
  if (!(await exists(path.join(versionDirOf(gameDir, installedId), `${installedId}.json`)))) {
    installedId = await findForgeInstalledVersion(gameDir, gv, loaderVersion, new Set());
  }
  if (!installedId) {
    const err = new Error('Forge 安装器已结束，但未找到生成的 Forge 版本，请检查磁盘空间或查看日志');
    err.code = 'FORGE_NOT_FOUND';
    err.log = result.tail;
    throw err;
  }
  const silent = installedId !== expectedId;
  const vdir = versionDirOf(gameDir, installedId);
  const metaFile = path.join(vdir, '.moyun.json');
  if (!(await exists(metaFile)) || silent) {
    await fsp.writeFile(metaFile, JSON.stringify({
      id: installedId,
      loader: 'Forge',
      loaderVersion,
      gameVersion: gv,
      forgeVersion: combo,
      installedAt: new Date().toISOString(),
    }, null, 2));
  }
  // 清理安装器（节省用户磁盘；失败时保留以便排查）
  try { await fsp.unlink(installerPath); } catch { /* ignore */ }
  onProgress({ phase: 'done', message: 'Forge 安装完成', percent: 100 });
  return { id: installedId, gameVersion: gv, loaderVersion, loader: 'Forge' };
}

// ---------------------------------------------------------------------------
// Installed version scanning
// ---------------------------------------------------------------------------

async function dirSize(dir) {
  let sum = 0;
  async function walk(d) {
    let entries;
    try {
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) {
        try {
          sum += (await fsp.stat(p)).size;
        } catch { /* ignore */ }
      }
    }
  }
  await walk(dir);
  return sum;
}

function detectLoader(id, json) {
  const hay = `${id} ${json.inheritsFrom || ''} ${(json.libraries || []).map((l) => l.name).join(' ')}`.toLowerCase();
  if (hay.includes('fabric')) return 'Fabric';
  if (hay.includes('neoforge')) return 'NeoForge';
  if (hay.includes('forge')) return 'Forge';
  if (hay.includes('quilt')) return 'Quilt';
  return '原版';
}

async function listInstalledVersions(gameDir) {
  const versionsRoot = path.join(gameDir, 'versions');
  let dirs;
  try {
    dirs = await fsp.readdir(versionsRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const dir = path.join(versionsRoot, d.name);
    let jsonFile = path.join(dir, `${d.name}.json`);
    if (!fs.existsSync(jsonFile)) {
      const any = (await fsp.readdir(dir).catch(() => [])).find((f) => f.toLowerCase().endsWith('.json'));
      if (!any) continue;
      jsonFile = path.join(dir, any);
    }
    let json;
    try {
      json = JSON.parse(await fsp.readFile(jsonFile, 'utf8'));
    } catch {
      continue;
    }
    const st = await fsp.stat(jsonFile);
    let meta = {};
    try {
      meta = JSON.parse(await fsp.readFile(path.join(dir, '.moyun.json'), 'utf8'));
    } catch { /* optional */ }
    const hasJar = await exists(path.join(dir, `${d.name}.jar`));
    const sizeBytes = await dirSize(dir);
    out.push({
      id: d.name,
      type: json.type || 'release',
      inheritsFrom: json.inheritsFrom || null,
      loader: detectLoader(d.name, json),
      installedAt: meta.installedAt || st.mtime.toISOString(),
      sizeBytes,
      hasJar,
      releaseTime: json.releaseTime || meta.releaseTime || null,
      javaMajor: versionJavaMajor(json),
    });
  }
  out.sort((a, b) => String(b.installedAt).localeCompare(String(a.installedAt)));
  return out;
}

module.exports = {
  optimizedPerfArgs: (javaMajor = 17) => { const out = ['-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=120', '-XX:+DisableExplicitGC', '-XX:+UnlockExperimentalVMOptions', '-XX:G1NewSizePercent=30', '-XX:G1MaxNewSizePercent=45', '-XX:G1HeapRegionSize=8M', '-XX:G1ReservePercent=20', '-XX:G1HeapWastePercent=5', '-XX:G1MixedGCCountTarget=4', '-XX:InitiatingHeapOccupancyPercent=15', '-XX:G1MixedGCLiveThresholdPercent=90', '-XX:SurvivorRatio=32', '-XX:MaxTenuringThreshold=1', '-XX:+PerfDisableSharedMem']; if (javaMajor >= 8) out.push('-XX:+UseStringDeduplication'); return out; },
  ENDPOINTS,
  LAUNCHER_NAME,
  LAUNCHER_VERSION,
  assertSafeId,
  versionDirOf,
  ISOLATION_CONTENT_ITEMS,
  resolveRunDir,
  migrateContentToIsolation,
  readVersionJson,
  resolveVersion,
  collectLibraries,
  buildLaunchPlan,
  assertPlanReady,
  fetchManifest,
  fetchVersionDetail,
  installVersion,
  repairMissing,
  fetchFabricLoaderVersions,
  installFabricProfile,
  fetchForgeLoaderVersions,
  parseForgeMetadata,
  parseForgePromotions,
  installForgeProfile,
  fetchTextVia,
  listInstalledVersions,
  versionJavaMajor,
  splitCommandLine,
  detectLoader,
  dirSize,
  GAME_LANGUAGES,
  normalizeGameLanguage,
  ensureGameLanguage,
  fetchJsonVia,
};