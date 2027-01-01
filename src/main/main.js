'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, protocol, session } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawnSync } = require('child_process');

const { Store } = require('./core/store');
const { randomId, ensureDir } = require('./core/util');
const auth = require('./core/auth');
const versionCore = require('./core/version');
const javaCore = require('./core/java');
const { launchGame } = require('./core/launcher');
const contentCore = require('./core/content');
const resourcesCore = require('./core/resources');
const mirrors = require('./core/mirrors');
const updater = require('./core/updater');
const terracottaCore = require('./core/terracotta');
const { XiyueService, normalizeHttpUrl: normalizeXiyueUrl } = require('./core/xiyuedian');

function readAppVersion() {
  if (process.env.YUNZHAO_HOTFIX_VERSION) return String(process.env.YUNZHAO_HOTFIX_VERSION).trim();
  try {
    const v = require('../../package.json').version;
    if (v) return String(v).trim();
  } catch (_) { /* ignore */ }
  return '1.8.0';
}
const APP_VERSION = readAppVersion();
const BUILTIN_VERSION = process.env.YUNZHAO_BUILTIN_VERSION || APP_VERSION;
const ACTIVE_VERSION = process.env.YUNZHAO_HOTFIX_VERSION || APP_VERSION;
const BRAND_NAME = '云昭·曦月';
const isDev = !app.isPackaged;

// ---------------------------------------------------------------------------
// Paths & data dir (supports portable mode via portable.txt next to the exe)
// ---------------------------------------------------------------------------
app.setName(BRAND_NAME);
let dataDir = null;
let portableMode = false;

function resolveDataDir() {
  const exeDir = path.dirname(app.getPath('exe'));
  const portableFlag = path.join(exeDir, 'portable.txt');
  if (app.isPackaged && fs.existsSync(portableFlag)) {
    portableMode = true;
    return path.join(exeDir, 'data');
  }
  const appData = app.getPath('appData');
  return path.join(appData, 'MoyunLauncher');
}

dataDir = resolveDataDir();
app.setPath('userData', dataDir);

let store = null;
let mainWindow = null;
let manifestCache = null;
const detailCache = new Map();
const fabricCache = new Map();
const forgeCache = new Map();
const installJobs = new Map();
let activeLaunch = null;
let terracottaSvc = null;
let xiyueSvc = null;

function getTerracotta() {
  if (!terracottaSvc) {
    terracottaSvc = new terracottaCore.TerracottaService({
      dataDir,
      resourcesPath: app.isPackaged ? process.resourcesPath : '',
      rootDir: path.join(__dirname, '..', '..'),
      platform: process.platform,
      arch: process.arch,
    });
  }
  return terracottaSvc;
}

/** 版本隔离：返回当前选中版本的有效内容/运行目录（saves、mods、config 等） */
function effectiveContentDir(settings = store.get()) {
  return versionCore.resolveRunDir({
    gameDir: settings.gameDir,
    versionId: settings.selectedVersionId,
    isolation: Boolean(settings.versionIsolation),
  });
}

function bundledRuntimeDirs() {
  const key = javaCore.platformRuntimeKey();
  const dirs = [];
  if (app.isPackaged) {
    dirs.push(path.join(process.resourcesPath, 'runtime', key));
    dirs.push(path.join(process.resourcesPath, 'runtime'));
  } else {
    dirs.push(path.join(__dirname, '..', '..', 'runtime', key));
    dirs.push(path.join(__dirname, '..', '..', 'runtime'));
  }
  return dirs;
}

function appInfo() {
  return {
    name: BRAND_NAME,
    version: ACTIVE_VERSION,
    builtinVersion: BUILTIN_VERSION,
    hotfixVersion: process.env.YUNZHAO_HOTFIX_VERSION || '',
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    portable: portableMode,
    dataDir,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  };
}

// ---------------------------------------------------------------------------
// 曦月殿自定义协议（需在 app ready 之前声明特权）
// ---------------------------------------------------------------------------
protocol.registerSchemesAsPrivileged([{
  scheme: 'xiyue',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
}, {
  scheme: 'moyunmusic',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
}]);

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
function resolveWindowIcon() {
  // 始终优先使用当前运行版本（含热更新目录）自带的软件图标，热更新后窗口/任务栏图标随之刷新
  const candidates = [
    path.join(__dirname, '..', 'renderer', 'assets', 'icons', 'icon-512.png'),
    path.join(__dirname, '..', 'renderer', 'assets', 'icons', 'icon-192.png'),
  ];
  if (app.isPackaged) candidates.push(path.join(process.resourcesPath, 'icon.png'));
  candidates.push(path.join(__dirname, '..', '..', 'build', 'icon.png'));
  for (const p of candidates) { try { if (fs.existsSync(p)) return p; } catch { /* ignore */ } }
  return undefined;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1260,
    height: 820,
    minWidth: 980,
    minHeight: 650,
    frame: false,
    show: false,
    backgroundColor: '#f3eee2',
    title: BRAND_NAME,
    icon: resolveWindowIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
  mainWindow.on('maximize', () => sendWindowState());
  mainWindow.on('unmaximize', () => sendWindowState());
  mainWindow.on('closed', () => { mainWindow = null; });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  if (process.env.MOYUN_DEVTOOLS === '1') {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

function sendWindowState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('window:state', { maximized: mainWindow.isMaximized() });
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, payload) => {
    try {
      const data = await fn(payload || {});
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        error: (err && err.message) || String(err),
        code: (err && err.code) || null,
      };
    }
  });
}

function emitToRenderer(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

function cleanManifest(m) {
  return {
    latest: m.latest,
    versions: (m.versions || []).map((v) => ({
      id: v.id,
      type: v.type,
      url: v.url,
      time: v.time,
      releaseTime: v.releaseTime,
      sha1: v.sha1,
      complianceLevel: v.complianceLevel,
    })),
  };
}

async function getManifest(force = false) {
  const cacheFile = path.join(dataDir, 'cache', 'manifest-v2.json');
  const now = Date.now();
  if (!force && manifestCache && now - manifestCache.fetchedAt < 20 * 60 * 1000) {
    return { ...manifestCache.manifest, cached: true, fetchedAt: manifestCache.fetchedAt };
  }
  if (!force) {
    try {
      const disk = JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
      if (disk && disk.manifest && disk.fetchedAt && now - disk.fetchedAt < 6 * 60 * 60 * 1000) {
        manifestCache = disk;
        return { ...disk.manifest, cached: true, fetchedAt: disk.fetchedAt };
      }
    } catch { /* fetch fresh */ }
  }
  try {
    const router = await mirrors.createRouter(store.get(), { force: Boolean(force) });
    const fresh = cleanManifest(await versionCore.fetchManifest(versionCore.ENDPOINTS.manifest, { router }));
    const source = router.describe();
    manifestCache = { manifest: fresh, fetchedAt: now };
    await ensureDir(path.dirname(cacheFile));
    await fsp.writeFile(cacheFile, JSON.stringify(manifestCache)).catch(() => {});
    return { ...fresh, cached: false, fetchedAt: now, source };
  } catch (err) {
    // Fall back to stale disk cache if network fails.
    try {
      const disk = JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
      if (disk && disk.manifest) {
        manifestCache = disk;
        return { ...disk.manifest, cached: true, stale: true, error: err.message, fetchedAt: disk.fetchedAt };
      }
    } catch { /* no cache */ }
    throw new Error(`无法连接版本清单（${mirrors.SOURCE_LABELS[mirrors.normalizeConfig(store.get()).source] || '下载源'}）：${err.message}`);
  }
}

async function fetchManifestFresh() {
  if (manifestCache) return manifestCache.manifest;
  const m = await getManifest(false);
  return manifestCache ? manifestCache.manifest : m;
}

function scaleProgress(prefix, p, from, to) {
  const pct = p && typeof p.percent === 'number' ? Math.max(0, Math.min(100, p.percent)) : 0;
  return {
    ...prefix,
    ...p,
    percent: from + (pct / 100) * (to - from),
  };
}

function startInstallJob({ versionId, kind, gameVersion, loaderVersion, includeAssets, versionName, jobId: presetJobId }) {
  const aliasLabel = versionName == null ? '' : String(versionName);
  const jobId = presetJobId || randomId(10);
  const controller = new AbortController();
  const settings = store.get();
  const gameDir = settings.gameDir;
  const concurrency = Number(settings.concurrency) || 16;
  const threads = Number(settings.downloadThreads) || 4;
  const job = { jobId, controller, versionId: versionId || null, kind, startedAt: Date.now(), cancelled: false };
  installJobs.set(jobId, job);

  const send = (p) => emitToRenderer('install:progress', { jobId, versionId: versionId || gameVersion, kind, ...p });
  const baseMeta = { jobId, versionId: versionId || gameVersion, kind };

  (async () => {
    try {
      const router = await mirrors.createRouter(settings, { force: true });
      const sourceInfo = router.describe();
      baseMeta.sourceInfo = sourceInfo;
      if (sourceInfo.activeMirrors.length) {
        send({
          ...baseMeta,
          phase: 'meta',
          message: `下载源：${sourceInfo.activeLabel}${sourceInfo.fallbackReason ? `（${sourceInfo.fallbackReason}）` : ''}`,
          percent: 1,
        });
      } else if (sourceInfo.fallbackReason) {
        send({ ...baseMeta, phase: 'meta', message: sourceInfo.fallbackReason, percent: 1 });
      }
      if (kind === 'fabric') {
        await ensureDir(gameDir);
        send({ ...baseMeta, phase: 'meta', message: `准备安装 Fabric ${loaderVersion} · Minecraft ${gameVersion}…`, percent: 1 });
        const installed = await versionCore.listInstalledVersions(gameDir);
        const hasBase = installed.some((v) => v.id === gameVersion);
        let needBase = !hasBase;
        if (hasBase && includeAssets) {
          try {
            const meta = JSON.parse(await fsp.readFile(path.join(versionCore.versionDirOf(gameDir, gameVersion), '.moyun.json'), 'utf8'));
            if (!meta.includeAssets) needBase = true;
          } catch { needBase = false; }
        }
        if (needBase) {
          await versionCore.installVersion(gameVersion, {
            gameDir,
            includeAssets,
            concurrency,
            threads,
            router,
            signal: controller.signal,
            onProgress: (p) => send(scaleProgress(baseMeta, p, 1, 38)),
          });
        } else {
          send({ ...baseMeta, phase: 'core', message: `原版 ${gameVersion} 已就绪，跳过下载`, percent: 38 });
        }
        const fabricRes = await versionCore.installFabricProfile(gameVersion, loaderVersion, {
          gameDir,
          concurrency,
          threads,
          router,
          signal: controller.signal,
          onProgress: (p) => send(scaleProgress(baseMeta, p, 40, 97)),
        });
        store.update({ selectedVersionId: fabricRes.id, lastInstalledVersionId: fabricRes.id });
        if (aliasLabel.trim()) store.setVersionAlias(fabricRes.id, aliasLabel);
        send({ ...baseMeta, phase: 'done', message: `Fabric ${loaderVersion} 安装完成`, percent: 100, done: true, installedId: fabricRes.id });
      } else if (kind === 'forge') {
        await ensureDir(gameDir);
        send({ ...baseMeta, phase: 'meta', message: `准备安装 Forge ${loaderVersion} · Minecraft ${gameVersion}…`, percent: 2 });
        const forgeRes = await versionCore.installForgeProfile(gameVersion, loaderVersion, {
          gameDir,
          includeAssets,
          concurrency,
          threads,
          router,
          signal: controller.signal,
          dataDir,
          bundledDirs: bundledRuntimeDirs(),
          settings,
          manifest: manifestCache ? manifestCache.manifest : null,
          cacheDir: path.join(dataDir, 'cache', 'forge'),
          onProgress: (p) => send({
            ...baseMeta,
            phase: p.phase || 'forge',
            message: p.message || '',
            percent: typeof p.percent === 'number' ? p.percent : 0,
            ...(p.files != null ? { files: p.files } : {}),
            ...(p.totalFiles != null ? { totalFiles: p.totalFiles } : {}),
          }),
        });
        store.update({ selectedVersionId: forgeRes.id, lastInstalledVersionId: forgeRes.id });
        if (aliasLabel.trim()) store.setVersionAlias(forgeRes.id, aliasLabel);
        send({ ...baseMeta, phase: 'done', message: `Forge ${loaderVersion} 安装完成`, percent: 100, done: true, installedId: forgeRes.id });
      } else {
        await ensureDir(gameDir);
        const res = await versionCore.installVersion(versionId, {
          gameDir,
          includeAssets,
          concurrency,
          threads,
          router,
          signal: controller.signal,
          onProgress: (p) => send(scaleProgress(baseMeta, p, 0, 98)),
        });
        store.update({ selectedVersionId: versionId, lastInstalledVersionId: versionId });
        if (aliasLabel.trim()) store.setVersionAlias(res.id, aliasLabel);
        send({ ...baseMeta, phase: 'done', message: `${versionId} 安装完成`, percent: 100, done: true, installedId: res.id });
      }
    } catch (err) {
      const cancelled = controller.signal.aborted || /已取消/.test(err.message || '');
      send({
        ...baseMeta,
        phase: cancelled ? 'cancelled' : 'error',
        message: cancelled ? '已取消安装' : (err.message || '安装失败'),
        error: cancelled ? null : (err.message || String(err)),
        done: true,
        cancelled,
        percent: 0,
      });
    } finally {
      installJobs.delete(jobId);
    }
  })();

  return { jobId };
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
handle('app:info', async () => appInfo());

handle('window:action', async ({ action }) => {
  if (!mainWindow) return { ok: false };
  if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else if (action === 'close') mainWindow.close();
  return { maximized: mainWindow ? mainWindow.isMaximized() : false };
});

handle('settings:get', async () => store.get());

handle('settings:update', async (patch) => {
  const before = store.get().gameDir;
  const updated = store.update(patch || {});
  if (updated.gameDir !== before) {
    ensureDir(updated.gameDir).catch(() => {});
  }
  return updated;
});

// --- Download sources ---
handle('downloads:probe', async () => mirrors.probeAll(store.get()));

// --- Accounts ---
handle('accounts:addOffline', async ({ name }) => {
  const account = auth.makeOfflineAccount(name);
  store.addAccount(account);
  return { account, settings: store.get() };
});

handle('accounts:remove', async ({ id }) => {
  store.removeAccount(id);
  return { settings: store.get() };
});

handle('accounts:setActive', async ({ id }) => {
  const account = store.setActiveAccount(id);
  return { account, settings: store.get() };
});

handle('accounts:msStart', async ({ clientId }) => {
  const cid = String(clientId || store.get().microsoftClientId || '').trim();
  if (!cid) throw new Error('请先填写 Azure 应用（客户端）ID');
  const result = await auth.startMicrosoftDeviceCode(cid);
  store.update({ microsoftClientId: cid });
  return result;
});

handle('accounts:msPoll', async ({ clientId, deviceCode }) => {
  if (!clientId || !deviceCode) throw new Error('缺少设备码参数');
  const res = await auth.pollMicrosoftDeviceCode(clientId, deviceCode);
  if (res.pending) return res;
  store.addAccount(res.account);
  return { pending: false, account: res.account, settings: store.get() };
});

// --- Versions ---
handle('versions:manifest', async ({ force } = {}) => getManifest(Boolean(force)));

handle('versions:detail', async ({ id }) => {
  if (!id) throw new Error('缺少版本 ID');
  if (detailCache.has(id)) return { ...detailCache.get(id), cached: true };
  const manifest = await fetchManifestFresh();
  const meta = manifest.versions.find((v) => v.id === id);
  if (!meta) throw new Error(`版本清单中不存在 ${id}`);
  const router = await mirrors.createRouter(store.get());
  const detail = await versionCore.fetchVersionDetail(meta, { router });
  detailCache.set(id, detail);
  return detail;
});

handle('versions:list', async () => {
  const settings = store.get();
  const versions = (await versionCore.listInstalledVersions(settings.gameDir)).map((v) => ({
    ...v,
    alias: store.getVersionAlias(v.id) || '',
  }));
  return {
    gameDir: settings.gameDir,
    versions,
    aliases: store.get().versionAliases || {},
    versionIsolation: Boolean(settings.versionIsolation),
    selectedVersionId: settings.selectedVersionId || '',
    effectiveGameDir: effectiveContentDir(settings),
  };
});

handle('versions:install', async ({ versionId, includeAssets, versionName }) => {
  if (!versionId) throw new Error('缺少版本 ID');
  const settings = store.get();
  if (!settings.gameDir) throw new Error('请先在设置中选择游戏目录');
  const assets = includeAssets == null ? Boolean(settings.includeAssets) : Boolean(includeAssets);
  return startInstallJob({ versionId, kind: 'vanilla', includeAssets: assets, versionName });
});

handle('versions:installFabric', async ({ gameVersion, loaderVersion, includeAssets, versionName }) => {
  if (!gameVersion || !loaderVersion) throw new Error('缺少游戏版本或加载器版本');
  const settings = store.get();
  if (!settings.gameDir) throw new Error('请先在设置中选择游戏目录');
  const assets = includeAssets == null ? Boolean(settings.includeAssets) : Boolean(includeAssets);
  return startInstallJob({ kind: 'fabric', gameVersion, loaderVersion, includeAssets: assets, versionName });
});

handle('versions:installForge', async ({ gameVersion, loaderVersion, includeAssets, versionName }) => {
  if (!gameVersion || !loaderVersion) throw new Error('缺少游戏版本或 Forge 加载器版本');
  const settings = store.get();
  if (!settings.gameDir) throw new Error('请先在设置中选择游戏目录');
  const assets = includeAssets == null ? Boolean(settings.includeAssets) : Boolean(includeAssets);
  return startInstallJob({ kind: 'forge', gameVersion, loaderVersion, includeAssets: assets, versionName });
});

handle('versions:rename', async ({ versionId, name }) => {
  versionCore.assertSafeId(versionId);
  const gameDir = store.get().gameDir;
  const dir = versionCore.versionDirOf(gameDir, versionId);
  if (!fs.existsSync(dir)) throw new Error('版本不存在');
  const aliases = store.setVersionAlias(versionId, name);
  return { versionId, alias: aliases[versionId] || '', aliases };
});

handle('versions:forgeLoaders', async ({ gameVersion }) => {
  if (!gameVersion) throw new Error('缺少游戏版本');
  if (forgeCache.has(gameVersion)) return forgeCache.get(gameVersion);
  const router = await mirrors.createRouter(store.get());
  const loaders = await versionCore.fetchForgeLoaderVersions(gameVersion, { router });
  if (!loaders.length) throw new Error(`暂未找到 Minecraft ${gameVersion} 对应的 Forge 版本`);
  const payload = { gameVersion, loaders };
  forgeCache.set(gameVersion, payload);
  return payload;
});

handle('install:cancel', async ({ jobId }) => {
  const job = installJobs.get(jobId);
  if (!job) return { cancelled: false };
  job.cancelled = true;
  job.controller.abort();
  return { cancelled: true };
});

handle('versions:delete', async ({ id }) => {
  versionCore.assertSafeId(id);
  const gameDir = store.get().gameDir;
  const dir = versionCore.versionDirOf(gameDir, id);
  if (!fs.existsSync(dir)) throw new Error('版本目录不存在');
  const settings = store.get();
  if (activeLaunch && activeLaunch.versionId === id) throw new Error('该版本正在运行，无法删除');
  await fsp.rm(dir, { recursive: true, force: true });
  store.setVersionAlias(id, '');
  if (settings.selectedVersionId === id) {
    const remaining = await versionCore.listInstalledVersions(gameDir);
    store.update({ selectedVersionId: remaining[0]?.id || null });
  }
  return { deleted: id, settings: store.get() };
});

handle('versions:openDir', async ({ id } = {}) => {
  let dir;
  if (id) dir = versionCore.versionDirOf(store.get().gameDir, id);
  else dir = store.get().gameDir;
  await ensureDir(dir);
  const err = await shell.openPath(dir);
  if (err) throw new Error(err);
  return { path: dir };
});

handle('versions:fabricLoaders', async ({ gameVersion }) => {
  if (!gameVersion) throw new Error('缺少游戏版本');
  if (fabricCache.has(gameVersion)) return fabricCache.get(gameVersion);
  const router = await mirrors.createRouter(store.get());
  const loaders = await versionCore.fetchFabricLoaderVersions(gameVersion, { router });
  fabricCache.set(gameVersion, loaders);
  return loaders;
});

// --- Launch ---
function activeGameFile() { return path.join(dataDir, 'active-game.json'); }
function readActiveGameRecord() {
  try { return JSON.parse(fs.readFileSync(activeGameFile(), 'utf8')) || null; } catch { return null; }
}
function writeActiveGameRecord(rec) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(activeGameFile(), JSON.stringify({ pid: rec.pid, versionId: rec.versionId, startedAt: rec.startedAt, logFile: rec.logFile || '' }));
  } catch { /* ignore */ }
}
function clearActiveGameRecord(pid) {
  try {
    const rec = readActiveGameRecord();
    if (!rec || !pid || Number(rec.pid) === Number(pid)) fs.rmSync(activeGameFile(), { force: true });
  } catch { /* ignore */ }
}
function pidAlive(pid) {
  const n = Number(pid);
  if (!n || n <= 0) return false;
  try { process.kill(n, 0); return true; }
  catch (err) { return Boolean(err && err.code === 'EPERM'); }
}
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function killPidTree(pid) {
  const n = Number(pid);
  if (!n || !pidAlive(n)) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(n), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      try { process.kill(-n, 'SIGTERM'); } catch { /* ignore */ }
      try { process.kill(n, 'SIGTERM'); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  if (process.platform === 'win32') return;
  const t = setTimeout(() => {
    if (!pidAlive(n)) return;
    try { process.kill(-n, 'SIGKILL'); } catch { /* ignore */ }
    try { process.kill(n, 'SIGKILL'); } catch { /* ignore */ }
  }, 1200);
  if (t.unref) t.unref();
}
function finalizeLaunch(rec, exit) {
  if (!rec || rec.finished) return;
  rec.finished = true;
  const durationMs = exit && exit.durationMs != null ? exit.durationMs : Math.max(0, Date.now() - (rec.startedAt || Date.now()));
  if (activeLaunch === rec) activeLaunch = null;
  clearActiveGameRecord(rec.pid);
  const normal = rec.stopping || (exit && exit.code === 0);
  emitToRenderer('launch:event', {
    state: normal ? 'exited' : 'crashed',
    versionId: rec.versionId,
    code: exit ? exit.code : 0,
    signal: exit ? exit.signal : null,
    durationMs,
    logFile: (exit && exit.logFile) || rec.logFile || '',
    error: (exit && exit.error) || null,
    tail: ((exit && exit.tail) || []).slice(-10),
  });
}
let externalWatchTimer = null;
function ensureExternalWatch() {
  if (externalWatchTimer) return;
  externalWatchTimer = setInterval(() => {
    if (!activeLaunch || !activeLaunch.external) return;
    if (pidAlive(activeLaunch.pid)) return;
    finalizeLaunch(activeLaunch, { code: 0, signal: null });
  }, 2000);
  if (externalWatchTimer.unref) externalWatchTimer.unref();
}
function recoverActiveLaunch() {
  const rec = readActiveGameRecord();
  if (!rec) return;
  if (pidAlive(rec.pid)) {
    activeLaunch = { versionId: rec.versionId, pid: rec.pid, startedAt: rec.startedAt || Date.now(), logFile: rec.logFile || '', external: true, finished: false };
    ensureExternalWatch();
  } else {
    clearActiveGameRecord(rec.pid);
  }
}
async function stopActiveLaunch() {
  const rec = activeLaunch;
  if (!rec) return { stopped: false };
  rec.stopping = true;
  killPidTree(rec.pid);
  for (let i = 0; i < 30; i += 1) {
    if (!pidAlive(rec.pid)) break;
    await sleep(100);
  }
  if (pidAlive(rec.pid)) { rec.stopping = false; return { stopped: false, message: '未能结束游戏进程，请稍候重试' }; }
  if (rec.external) finalizeLaunch(rec, { code: 0, signal: null });
  return { stopped: true, pid: rec.pid, versionId: rec.versionId };
}

handle('versions:status', async () => {
  if (!activeLaunch) return { running: false };
  if (!pidAlive(activeLaunch.pid)) {
    finalizeLaunch(activeLaunch, { code: 0, signal: null });
    return { running: false };
  }
  return { running: true, versionId: activeLaunch.versionId, pid: activeLaunch.pid, startedAt: activeLaunch.startedAt, logFile: activeLaunch.logFile || '' };
});

handle('versions:stop', async () => stopActiveLaunch());

handle('versions:launch', async ({ versionId }) => {
  if (activeLaunch) throw new Error(`《${activeLaunch.versionId}》正在运行中，请先关闭游戏`);
  if (!versionId) throw new Error('请先选择一个版本');
  const settings = store.get();
  if (!settings.gameDir) throw new Error('请先在设置中选择游戏目录');

  let account = store.getActiveAccount();
  if (!account) {
    account = store.addAccount(auth.makeOfflineAccount('墨客'));
  }
  if (account.type === 'microsoft') {
    try {
      const refreshed = await auth.refreshMicrosoftAccount(account);
      if (refreshed !== account) {
        account = refreshed;
        store.replaceAccount(account);
      }
    } catch (err) {
      emitToRenderer('launch:event', { state: 'error', versionId, message: `微软登录已过期：${err.message}` });
      throw err;
    }
  }

  emitToRenderer('launch:event', { state: 'preparing', versionId, message: '正在准备启动…', percent: 0 });

  const logBuffer = [];
  let logTimer = null;
  const flushLogs = () => {
    if (!logBuffer.length) return;
    const lines = logBuffer.splice(0, logBuffer.length);
    emitToRenderer('launch:event', { state: 'log', versionId, lines });
  };
  const queueLog = ({ stream, line }) => {
    logBuffer.push({ stream, line });
    if (logBuffer.length >= 40) flushLogs();
    else if (!logTimer) logTimer = setTimeout(() => { logTimer = null; flushLogs(); }, 90);
  };

  try {
    const info = await launchGame({
      gameDir: settings.gameDir,
      versionId,
      account,
      settings,
      dataDir,
      bundledDirs: bundledRuntimeDirs(),
      allowJavaDownload: true,
      autoRepair: true,
      // 文件齐全时不再启动前强制测速全部镜像（旧逻辑每次启动最多白等 7 秒）；只有缺文件补全时才探测。
      getRouter: () => mirrors.createRouter(settings, { force: true }),
      onProgress: (p) => emitToRenderer('launch:event', { state: 'preparing', versionId, ...p }),
      onLog: queueLog,
      onSpawn: (launched) => {
        const rec = { info: launched, versionId, pid: launched.pid, startedAt: launched.startedAt, logFile: launched.logFile || '', finished: false, stopping: false };
        activeLaunch = rec;
        writeActiveGameRecord(rec);
        emitToRenderer('launch:event', {
          state: 'running',
          versionId,
          pid: launched.pid,
          java: launched.java,
          logFile: launched.logFile,
        });
      },
    });
    store.update({ selectedVersionId: versionId });
    info.done.then((exit) => {
      flushLogs();
      const rec = activeLaunch && activeLaunch.pid === info.pid ? activeLaunch : { versionId, pid: info.pid, startedAt: Date.now(), finished: false };
      finalizeLaunch(rec, exit);
    });
    return { started: true, pid: info.pid };
  } catch (err) {
    flushLogs();
    emitToRenderer('launch:event', {
      state: 'error',
      versionId,
      message: err.message || String(err),
      code: err.code || null,
      missing: err.code === 'MISSING_FILES' && Array.isArray(err.missing) ? err.missing.map((m) => m.name).slice(0, 8) : undefined,
    });
    throw err;
  }
});

// --- Java ---
handle('java:detect', async () => {
  const list = await javaCore.detectJava({
    settings: store.get(),
    bundledDirs: bundledRuntimeDirs(),
    dataDir,
  });
  return { list };
});

// --- Content ---
handle('content:list', async ({ kind }) => {
  const settings = store.get();
  const dir = effectiveContentDir(settings);
  const items = await contentCore.listContent(dir, kind);
  return { kind, items, gameDir: dir, rootDir: settings.gameDir, isolated: Boolean(settings.versionIsolation) && dir !== settings.gameDir };
});

handle('content:toggle', async ({ kind, name }) => {
  const res = await contentCore.toggleContent(effectiveContentDir(), kind, name);
  return res;
});

handle('content:delete', async ({ kind, name }) => {
  return contentCore.deleteContent(effectiveContentDir(), kind, name);
});

handle('content:openDir', async ({ kind }) => {
  const dir = contentCore.kindDir(effectiveContentDir(), kind);
  await ensureDir(dir);
  const err = await shell.openPath(dir);
  if (err) throw new Error(err);
  return { path: dir };
});

handle('content:import', async ({ kind }) => {
  if (!contentCore.KINDS[kind]) throw new Error('未知的内容类型');
  const def = contentCore.KINDS[kind];
  let result;
  if (kind === 'saves') {
    result = await dialog.showOpenDialog(mainWindow, {
      title: '选择要导入的存档文件夹',
      properties: ['openDirectory', 'multiSelections'],
    });
  } else if (kind === 'mods') {
    result = await dialog.showOpenDialog(mainWindow, {
      title: '选择模组文件（.jar / .zip）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '模组文件', extensions: ['jar', 'zip'] }],
    });
  } else {
    result = await dialog.showOpenDialog(mainWindow, {
      title: `选择${def.label}（.zip）`,
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: `${def.label}压缩包`, extensions: ['zip'] }],
    });
  }
  if (result.canceled || !result.filePaths.length) return { added: [], skipped: [], canceled: true };
  const res = await contentCore.importContent(effectiveContentDir(), kind, result.filePaths);
  return { ...res, canceled: false };
});

// --- 在线资源寻源（Modrinth：模组 / 资源包 / 光影包） ---
handle('resources:search', async (payload) => resourcesCore.searchResources(payload || {}));

handle('resources:versions', async ({ projectId, kind, gameVersion, loader } = {}) => {
  const versions = await resourcesCore.listProjectVersions({ projectId, kind, gameVersion, loader });
  return { projectId, kind, versions };
});

handle('resources:install', async ({ kind, projectId, versionId, gameVersion, loader, requestId } = {}) => {
  const result = await resourcesCore.installResource({
    gameDir: effectiveContentDir(),
    kind,
    projectId,
    versionId,
    gameVersion,
    loader,
    requestId: requestId || '',
    threads: Number(store.get().downloadThreads) || 4,
    onProgress: (p) => emitToRenderer('resources:progress', p),
  });
  return result;
});

// --- 更新与热更新 ---
function updateInfoPayload() {
  const settings = store.get();
  const defaultUpdateUrl = updater.DEFAULT_UPDATE_URL || '';
  return {
    currentVersion: ACTIVE_VERSION,
    builtinVersion: BUILTIN_VERSION,
    hotfixVersion: process.env.YUNZHAO_HOTFIX_VERSION || '',
    updateUrl: settings.updateUrl || '',
    defaultUpdateUrl,
    effectiveUpdateUrl: settings.updateUrl || defaultUpdateUrl,
    autoUpdate: settings.autoUpdate !== false,
    hotfix: updater.getHotfixInfo(dataDir, BUILTIN_VERSION),
    dataDir,
    platform: process.platform,
  };
}

handle('updates:info', async () => updateInfoPayload());

handle('updates:check', async ({ updateUrl } = {}) => {
  let url = updateUrl;
  if (url == null || (typeof url === 'string' && !url.trim())) url = store.get().updateUrl || '';
  if (!String(url || '').trim()) url = updater.DEFAULT_UPDATE_URL || '';
  const res = await updater.checkForUpdate({ currentVersion: ACTIVE_VERSION, updateUrl: url });
  return { ...res, info: updateInfoPayload() };
});

handle('updates:apply', async ({ manifest } = {}) => {
  if (!manifest || !manifest.version) throw new Error('缺少更新清单，请先检查更新');
  if (!manifest.zipUrl) throw new Error('更新清单缺少更新包地址（zipUrl）');
  const res = await updater.applyUpdate({
    dataDir,
    manifest,
    currentVersion: ACTIVE_VERSION,
    onProgress: (p) => emitToRenderer('updates:progress', p),
  });
  return { ...res, info: updateInfoPayload() };
});

handle('updates:restart', async ({ delay = 250 } = {}) => {
  setTimeout(() => {
    try {
      app.relaunch();
    } catch { /* ignore */ }
    app.exit(0);
  }, Math.max(0, Number(delay) || 0));
  return { restarting: true };
});

handle('updates:clear', async () => {
  // 热更新目录可能正被当前进程加载，清除后需重启回内置版本
  const hotfix = await updater.clearHotfix(dataDir);
  return { ...updateInfoPayload(), hotfix };
});

handle('game:openDir', async () => {
  const dir = effectiveContentDir();
  await ensureDir(dir);
  const err = await shell.openPath(dir);
  if (err) throw new Error(err);
  return { path: dir };
});

// --- 版本隔离 ---
handle('isolation:info', async () => {
  const settings = store.get();
  const enabled = Boolean(settings.versionIsolation);
  const versionId = settings.selectedVersionId || '';
  const runDir = versionCore.resolveRunDir({ gameDir: settings.gameDir, versionId, isolation: enabled });
  return {
    enabled,
    versionId,
    gameDir: settings.gameDir,
    runDir,
    isolated: Boolean(enabled && versionId && runDir !== path.resolve(settings.gameDir)),
  };
});

handle('isolation:migrate', async ({ versionId } = {}) => {
  const settings = store.get();
  if (!settings.gameDir) throw new Error('请先在设置中选择游戏目录');
  const id = versionId || settings.selectedVersionId;
  if (!id) throw new Error('请先选中一个已安装的版本');
  return versionCore.migrateContentToIsolation(settings.gameDir, id);
});

// --- 陶瓦联机（Terracotta） ---
handle('net:info', async () => getTerracotta().info());
handle('net:state', async () => getTerracotta().getState());
handle('net:create', async ({ player, room, publicNodes } = {}) => getTerracotta().createRoom({ player, room, publicNodes }));
handle('net:join', async ({ room, player, publicNodes } = {}) => getTerracotta().joinRoom({ room, player, publicNodes }));
handle('net:reset', async () => getTerracotta().reset());
handle('net:stop', async () => getTerracotta().stop());
handle('net:logs', async () => ({ text: await getTerracotta().logsText() }));

// --- Dialogs & shell ---
handle('dialog:selectDirectory', async ({ title, current } = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: title || '选择文件夹',
    defaultPath: current && fs.existsSync(current) ? current : undefined,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths.length) return { canceled: true };
  return { canceled: false, path: result.filePaths[0] };
});

handle('dialog:selectJava', async ({ current } = {}) => {
  const isWin = process.platform === 'win32';
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择 Java 可执行文件',
    defaultPath: current || undefined,
    properties: ['openFile'],
    filters: isWin ? [{ name: 'Java 可执行文件', extensions: ['exe'] }] : [],
  });
  if (result.canceled || !result.filePaths.length) return { canceled: true };
  const picked = result.filePaths[0];
  const info = await javaCore.probeJava(picked, 'custom');
  if (!info) throw new Error('所选文件不是有效的 Java 可执行文件');
  return { canceled: false, path: picked, info };
});

// ---------------------------------------------------------------------------
// 高山流水 · 在线乐库代理（仅放行网易云音乐公开接口，规避渲染层跨域限制）
// ---------------------------------------------------------------------------
const MUSIC_API_HOSTS = new Set(['music.163.com', 'interface.music.163.com']);
handle('music:api', async ({ url } = {}) => {
  let u;
  try { u = new URL(String(url || '')); } catch { throw new Error('无效的音乐接口地址'); }
  if (u.protocol !== 'https:' || !MUSIC_API_HOSTS.has(u.hostname)) throw new Error('不支持的音乐接口来源');
  let res;
  try {
    res = await fetch(u.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        'Referer': 'https://music.163.com/',
        'Accept': 'application/json, text/plain, */*',
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new Error('音乐接口连接失败，请检查网络后重试');
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`音乐接口返回 ${res.status}`);
  try { return JSON.parse(text); } catch { throw new Error('音乐接口返回了无法解析的内容'); }
});

// ---------------------------------------------------------------------------
// 高山流水 · 在线搜谱 / 曲谱图代理（仅放行公开曲谱、搜索与曲库域名）
// ---------------------------------------------------------------------------
const SHEET_HOST_SUFFIXES = [
  'jianpu.space', 'bing.com', 'bitmidi.com', 'jianpu.cn', 'jianpujia.com', 'cangqiang.com.cn',
  'milianshe.cn', 'lupipi.com', 'soujianpu.com', 'cnjpw.net', 'xinyuepu.com', 'qupu.wang',
  'jianpuw.com', 'gepuwang.net', 'gangqinpu.com', 'tan8.com', '91qupu.com',
];
function isSheetHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (!h || h === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':')) return false;
  return SHEET_HOST_SUFFIXES.some((d) => h === d || h.endsWith('.' + d));
}
handle('sheet:fetch', async ({ url, binary = false } = {}) => {
  let u;
  try { u = new URL(String(url || '')); } catch { throw new Error('无效的曲谱地址'); }
  if (!/^https?:$/.test(u.protocol) || !isSheetHost(u.hostname)) throw new Error('不支持的曲谱来源：' + u.hostname);
  let res;
  try {
    res = await fetch(u.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        'Accept': binary ? 'image/avif,image/webp,image/*,*/*;q=0.8' : 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(14000),
    });
  } catch (err) {
    throw new Error('曲谱网站连接失败，请检查网络后重试');
  }
  if (!res.ok) throw new Error(`曲谱网站返回 ${res.status}`);
  const contentType = String(res.headers.get('content-type') || '');
  if (binary) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 6 * 1024 * 1024) throw new Error('曲谱图片过大');
    return { ok: true, url: res.url, status: res.status, contentType, base64: buf.toString('base64') };
  }
  const text = await res.text();
  if (text.length > 2600000) throw new Error('曲谱页面过大');
  return { ok: true, url: res.url, status: res.status, contentType, text };
});

const MUSIC_STREAM_HOST = /(^|\.)(music\.126\.net|music\.163\.com)$/i;
function musicProxyUrl(httpsUrl) {
  return 'moyunmusic://stream?u=' + encodeURIComponent(httpsUrl);
}

// 音频流代理：主进程代取音频字节（支持 Range 断点/拖动），规避渲染层跨域与证书差异
async function handleMusicStream(request) {
  try {
    const u = new URL(request.url);
    const target = u.searchParams.get('u') || '';
    let parsed;
    try { parsed = new URL(target); } catch { return new Response('bad url', { status: 400 }); }
    if (parsed.protocol !== 'https:' || !MUSIC_STREAM_HOST.test(parsed.hostname)) return new Response('forbidden', { status: 403 });
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      'Referer': 'https://music.163.com/',
      'Accept': '*/*',
    };
    const range = request.headers.get('range');
    if (range) headers.Range = range;
    let upstream;
    try {
      upstream = await fetch(parsed.toString(), { headers, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    } catch (err) {
      return new Response('upstream failed', { status: 502 });
    }
    if (!upstream.ok && upstream.status !== 206) return new Response('upstream ' + upstream.status, { status: 502 });
    const outHeaders = new Headers();
    for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      const v = upstream.headers.get(k);
      if (v) outHeaders.set(k, v);
    }
    if (!outHeaders.get('content-type')) outHeaders.set('content-type', 'audio/mpeg');
    outHeaders.set('cache-control', 'no-store');
    const status = upstream.status === 206 ? 206 : 200;
    return new Response(upstream.body, { status, headers: outHeaders });
  } catch (err) {
    return new Response('proxy error', { status: 500 });
  }
}

// 解析可播放的音频直链（统一升级为 https，规避 302 落到 http 的混合内容拦截）
async function resolveMusicTrack(id) {
  const sid = String(id == null ? '' : id).replace(/[^0-9]/g, '').slice(0, 16);
  if (!sid) throw new Error('无效的曲目编号');
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
    'Referer': 'https://music.163.com/',
    'Accept': '*/*',
  };
  try {
    const r = await fetch('https://music.163.com/api/song/enhance/player/url?ids=%5B' + sid + '%5D&br=128000', { headers, signal: AbortSignal.timeout(12000) });
    const j = await r.json();
    const item = j && j.data && j.data[0];
    if (item && item.url) {
      const httpsUrl = String(item.url).replace(/^http:\/\//, 'https://');
      return { url: httpsUrl, playUrl: musicProxyUrl(httpsUrl), playable: true };
    }
    if (item) return { url: null, playable: false, vip: item.fee === 1 || item.fee === 4 || item.code === -110 };
  } catch (_) { /* 换外链兜底 */ }
  try {
    const r = await fetch('https://music.163.com/song/media/outer/url?id=' + sid + '.mp3', { headers, redirect: 'manual', signal: AbortSignal.timeout(12000) });
    const loc = r.headers.get('location') || '';
    if (loc && !/\/404/.test(loc)) {
      const httpsUrl = loc.replace(/^http:\/\//, 'https://');
      return { url: httpsUrl, playUrl: musicProxyUrl(httpsUrl), playable: true };
    }
  } catch (_) { /* ignore */ }
  return { url: null, playable: false, vip: false };
}
handle('music:resolve', async ({ id } = {}) => resolveMusicTrack(id));

// 音乐下载：保存到系统「音乐 / 云昭·曦月音乐」目录（失败则退回下载目录）
function sanitizeMusicFilenamePart(v, maxLen) {
  return String(v == null ? '' : v)
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, maxLen || 80)
    .trim();
}
function musicDownloadRoot() {
  try { const p = app.getPath('music'); if (p) return p; } catch (_) { /* ignore */ }
  try { const p = app.getPath('downloads'); if (p) return p; } catch (_) { /* ignore */ }
  try { return app.getPath('home'); } catch (_) { return process.cwd(); }
}
async function uniqueMusicPath(dir, baseName) {
  let candidate = path.join(dir, baseName + '.mp3');
  let seq = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, baseName + ' (' + seq + ').mp3');
    seq += 1;
    if (seq > 999) break;
  }
  return candidate;
}
handle('music:download', async ({ id, name, artist } = {}) => {
  const sid = String(id == null ? '' : id).replace(/[^0-9]/g, '').slice(0, 16);
  if (!sid) throw new Error('无效的曲目编号');
  const track = await resolveMusicTrack(sid);
  if (!track || !track.url || track.playable === false) {
    throw new Error(track && track.vip ? '该曲目为会员专享，暂时无法下载' : '该曲目受版权限制，暂时无法下载');
  }
  let audioUrl;
  try { audioUrl = new URL(track.url); } catch (_) { throw new Error('音频地址无效'); }
  if (audioUrl.protocol !== 'https:' || !MUSIC_STREAM_HOST.test(audioUrl.hostname)) throw new Error('音频来源不受支持');
  let res;
  try {
    res = await fetch(audioUrl.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        'Referer': 'https://music.163.com/',
        'Accept': '*/*',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(60000),
    });
  } catch (_) { throw new Error('音频连接失败，请检查网络后重试'); }
  if (!res.ok) throw new Error('音频下载失败（HTTP ' + res.status + '）');
  const ctype = String(res.headers.get('content-type') || '');
  if (/text\/html|application\/json/i.test(ctype)) throw new Error('该曲目受版权限制，无法下载');
  let buf;
  try { buf = Buffer.from(await res.arrayBuffer()); } catch (_) { throw new Error('音频读取失败'); }
  if (!buf || buf.length < 10000) throw new Error('音频文件无效（可能为会员专享或版权限制）');
  const dir = path.join(musicDownloadRoot(), '云昭·曦月音乐');
  await fsp.mkdir(dir, { recursive: true });
  const safeName = sanitizeMusicFilenamePart(name, 60) || ('曲目_' + sid);
  const safeArtist = sanitizeMusicFilenamePart(artist, 36);
  const baseName = safeArtist && safeArtist !== '佚名' ? (safeName + ' - ' + safeArtist) : safeName;
  const dest = await uniqueMusicPath(dir, baseName);
  await fsp.writeFile(dest, buf);
  return { ok: true, path: dest, dir, file: path.basename(dest), bytes: buf.length };
});

handle('shell:openExternal', async ({ url }) => {
  let parsed;
  try { parsed = new URL(String(url)); } catch { throw new Error('无效的链接'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('仅支持打开 http/https 链接');
  await shell.openExternal(parsed.toString());
  return { ok: true };
});

// ---------------------------------------------------------------------------
// 曦月殿（内嵌游戏《中国古代模拟器》）
// ---------------------------------------------------------------------------
handle('xiyue:status', async () => xiyueSvc.status());

handle('xiyue:install', async ({ jobId, zipPath, url } = {}) => {
  if (!xiyueSvc) throw new Error('曦月殿服务尚未就绪');
  return xiyueSvc.install({ jobId, zipPath, url });
});

handle('xiyue:cancel', async ({ jobId } = {}) => (xiyueSvc ? xiyueSvc.cancel(jobId) : { cancelled: false }));

handle('xiyue:pickZip', async () => {
  const base = xiyueSvc ? xiyueSvc.baseDir : dataDir;
  await ensureDir(path.join(base, 'import')).catch(() => {});
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择曦月殿离线内容包（xiyuedian-pack-1.0.0.zip）',
    defaultPath: app.getPath('downloads'),
    properties: ['openFile'],
    filters: [{ name: '曦月殿内容包 (*.zip)', extensions: ['zip'] }],
  });
  if (result.canceled || !result.filePaths.length) return { canceled: true };
  return { canceled: false, path: result.filePaths[0] };
});

handle('xiyue:verify', async () => (xiyueSvc ? xiyueSvc.verify() : { installed: false, ok: false, reason: '服务未就绪' }));

handle('xiyue:remove', async ({ keepCache } = {}) => {
  if (!xiyueSvc) throw new Error('曦月殿服务尚未就绪');
  return xiyueSvc.remove({ keepCache: keepCache !== false });
});

handle('xiyue:clearCache', async () => {
  if (!xiyueSvc) throw new Error('曦月殿服务尚未就绪');
  return xiyueSvc.clearCache();
});

handle('xiyue:openDir', async ({ which } = {}) => {
  if (!xiyueSvc) throw new Error('曦月殿服务尚未就绪');
  const target = which === 'pack' ? xiyueSvc.packDir : which === 'download' ? xiyueSvc.downloadDir : xiyueSvc.baseDir;
  await ensureDir(target).catch(() => {});
  const err = await shell.openPath(target);
  if (err) throw new Error(`无法打开目录：${err}`);
  return { ok: true, path: target };
});

handle('xiyue:setUrl', async ({ url } = {}) => {
  const raw = String(url == null ? '' : url).trim();
  const clean = raw ? normalizeXiyueUrl(raw) : '';
  if (raw && !clean) throw new Error('请输入以 http:// 或 https:// 开头的有效下载地址');
  store.update({ xiyuedianUrl: clean });
  return xiyueSvc.status();
});

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    store = new Store(dataDir);
    store.ensureDirs();
    if (!store.get().accounts.length) {
      store.addAccount(auth.makeOfflineAccount('墨客'));
    }
    xiyueSvc = new XiyueService({
      dataDir,
      projectRoot: app.isPackaged ? path.dirname(app.getPath('exe')) : path.join(__dirname, '..', '..'),
      exeDir: path.dirname(app.getPath('exe')),
      downloadsDir: (() => { try { return app.getPath('downloads'); } catch { return ''; } })(),
      getSettings: () => store.get(),
    });
    xiyueSvc.onProgress = (payload) => emitToRenderer('xiyue:progress', payload);
    protocol.handle('xiyue', (request) => xiyueSvc.respondProtocol(request));
    protocol.handle('moyunmusic', (request) => handleMusicStream(request));
    // 高山流水·钢琴录音导出 WAV：直接落到系统「下载」目录，不弹保存框
    try {
      session.defaultSession.on('will-download', (_event, item) => {
        try {
          const name = String(item.getFilename() || '录音.wav').replace(/[\\/:*?"<>|]/g, '_');
          const dir = app.getPath('downloads');
          fs.mkdirSync(dir, { recursive: true });
          item.setSavePath(path.join(dir, name));
        } catch (_) { /* 使用默认下载行为 */ }
      });
    } catch (_) { /* ignore */ }
    // Ensure game dir exists quietly on first run (ignore failures).
    ensureDir(store.get().gameDir).catch(() => {});
    recoverActiveLaunch();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    // 关闭启动器不影响游戏：游戏进程以 detached 方式启动并直接写日志文件，这里只解除引用、绝不 kill。
    if (activeLaunch && activeLaunch.info) {
      try { activeLaunch.info?.child?.unref?.(); } catch { /* ignore */ }
    }
    if (terracottaSvc) {
      try { terracottaSvc.proc?.kill(); } catch { /* ignore */ }
    }
  });

  app.on('window-all-closed', () => {
    if (activeLaunch && activeLaunch.info && activeLaunch.info.child) {
      try { activeLaunch.info.child.unref(); } catch { /* ignore */ }
    }
    if (process.platform !== 'darwin') app.quit();
  });
}

process.on('uncaughtException', (err) => {
  try {
    fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
    fs.appendFileSync(path.join(dataDir, 'logs', 'main-error.log'), `[${new Date().toISOString()}] ${err.stack || err}\n`);
  } catch { /* ignore */ }
});