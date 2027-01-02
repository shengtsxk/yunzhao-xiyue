/* 云昭·曦月 · 跨端适配层
 * - Electron 桌面端：通过 preload 暴露的 inkBridge 调用真实启动内核
 * - 移动端（Android WebView / iOS WKWebView）：Android 内置离线 PojavLauncher 引擎包（一键安装）+ 精简半透明摇杆布局；iOS 仅作版本与更新说明
 * - 浏览器：演示模式（示例数据 + 完整交互演示）
 */
(function () {
  'use strict';

  const isElectron = Boolean(window.inkBridge && window.inkBridge.isElectron);
  const androidNative = window.InkNative || null;
  const iosNative = (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.inkNative) || null;
  const envPlatform = isElectron ? (window.inkBridge.platform || 'desktop') : androidNative ? 'android' : iosNative ? 'ios' : 'web';
  const mode = isElectron ? 'desktop' : (androidNative || iosNative) ? 'mobile' : 'demo';
  const isDesktopCore = mode === 'desktop';
  const isMobileApp = mode === 'mobile';

  const DEFAULT_UPDATE_URL = 'https://gh-proxy.org/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json';
  const DEFAULT_UPDATE_CANDIDATES = [DEFAULT_UPDATE_URL, 'https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json', 'https://ghproxy.net/https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json'];
  const TERRACOTTA_VERSION = '0.4.2';
  const TERRACOTTA_PROJECT_URL = 'https://github.com/burningtnt/Terracotta';
  const TERRACOTTA_ATTRIBUTION = '陶瓦联机 Terracotta © Burning_TNT 及贡献者 · AGPL-3.0-or-later · 基于 EasyTier';

  const fallbackManifest = window.__MOJANG_FALLBACK__ || { latest: { release: '26.4.1', snapshot: '26.4.1' }, versions: [] };

  function nativePost(action, payload) {
    if (androidNative) {
      try {
        if (action === 'toast') androidNative.toast(String(payload));
        else if (action === 'vibrate') androidNative.vibrate(Number(payload) || 12);
        else if (action === 'openExternal') androidNative.openExternal(String(payload));
        else if (action === 'share') androidNative.share(String(payload));
      } catch (_) { /* ignore */ }
    } else if (iosNative) {
      try { iosNative.postMessage({ action, payload }); } catch (_) { /* ignore */ }
    }
  }

  function limitedError() {
    const err = new Error(isMobileApp
      ? 'iOS 端不支持本地运行 Java 版引擎；Android 端请使用内置引擎完成下载与安装。'
      : '演示模式下不可用该操作，请使用桌面端。');
    err.code = isMobileApp ? 'MOBILE_LIMITED' : 'DEMO_LIMITED';
    return err;
  }

  // =========================================================================
  // Electron 桌面端
  // =========================================================================
  function createDesktopAdapter() {
    async function invoke(channel, payload) {
      const res = await window.inkBridge.invoke(channel, payload);
      if (!res) throw new Error('启动内核未响应');
      if (!res.ok) {
        const err = new Error(res.error || '操作失败');
        err.code = res.code || null;
        throw err;
      }
      return res.data;
    }
    return {
      mode,
      platform: envPlatform,
      isDesktopCore,
      isMobileApp,
      version: '1.8.0',
      appInfo: () => invoke('app:info'),
      windowAction: (action) => invoke('window:action', { action }),
      getSettings: () => invoke('settings:get'),
      updateSettings: (patch) => invoke('settings:update', patch),
      accounts: {
        addOffline: (name) => invoke('accounts:addOffline', { name }),
        remove: (id) => invoke('accounts:remove', { id }),
        setActive: (id) => invoke('accounts:setActive', { id }),
        msStart: (clientId) => invoke('accounts:msStart', { clientId }),
        msPoll: (clientId, deviceCode) => invoke('accounts:msPoll', { clientId, deviceCode }),
      },
      versions: {
        manifest: (force = false) => invoke('versions:manifest', { force }),
        detail: (id) => invoke('versions:detail', { id }),
        list: () => invoke('versions:list'),
        install: (versionId, includeAssets, versionName) => invoke('versions:install', { versionId, includeAssets, versionName }),
        installFabric: (gameVersion, loaderVersion, includeAssets, versionName) => invoke('versions:installFabric', { gameVersion, loaderVersion, includeAssets, versionName }),
        installForge: (gameVersion, loaderVersion, includeAssets, versionName) => invoke('versions:installForge', { gameVersion, loaderVersion, includeAssets, versionName }),
        forgeLoaders: (gameVersion) => invoke('versions:forgeLoaders', { gameVersion }),
        rename: (versionId, name) => invoke('versions:rename', { versionId, name }),
        cancelInstall: (jobId) => invoke('install:cancel', { jobId }),
        remove: (id) => invoke('versions:delete', { id }),
        openDir: (id) => invoke('versions:openDir', { id }),
        fabricLoaders: (gameVersion) => invoke('versions:fabricLoaders', { gameVersion }),
        launch: (versionId) => invoke('versions:launch', { versionId }),
        stop: () => invoke('versions:stop'),
        status: () => invoke('versions:status'),
      },
      java: {
        detect: () => invoke('java:detect'),
      },
      content: {
        list: (kind) => invoke('content:list', { kind }),
        importFiles: (kind) => invoke('content:import', { kind }),
        toggle: (kind, name) => invoke('content:toggle', { kind, name }),
        remove: (kind, name) => invoke('content:delete', { kind, name }),
        openDir: (kind) => invoke('content:openDir', { kind }),
      },
      resources: {
        search: (payload) => invoke('resources:search', payload),
        versions: (payload) => invoke('resources:versions', payload),
        install: (payload) => invoke('resources:install', payload),
      },
      openGameDir: () => invoke('game:openDir'),
      selectDirectory: (title, current) => invoke('dialog:selectDirectory', { title, current }),
      selectJava: (current) => invoke('dialog:selectJava', { current }),
      downloads: {
        probe: () => invoke('downloads:probe'),
      },
      updates: {
        info: () => invoke('updates:info'),
        check: (updateUrl) => invoke('updates:check', { updateUrl }),
        apply: (manifest) => invoke('updates:apply', { manifest }),
        restart: (delay = 300) => invoke('updates:restart', { delay }),
        clear: () => invoke('updates:clear'),
      },
      isolation: {
        info: () => invoke('isolation:info'),
        migrate: (versionId) => invoke('isolation:migrate', { versionId }),
      },
      net: {
        info: () => invoke('net:info'),
        state: () => invoke('net:state'),
        create: async (player, room) => ({ ok: true, state: await invoke('net:create', { player, room }) }),
        join: async (room, player) => ({ ok: true, state: await invoke('net:join', { room, player }) }),
        reset: async () => ({ ok: true, state: await invoke('net:reset') }),
        stop: () => invoke('net:stop'),
        logs: () => invoke('net:logs'),
      },
      xiyue: {
        status: () => invoke('xiyue:status'),
        install: (payload) => invoke('xiyue:install', payload || {}),
        cancel: (jobId) => invoke('xiyue:cancel', { jobId }),
        pickZip: () => invoke('xiyue:pickZip'),
        verify: () => invoke('xiyue:verify'),
        remove: (keepCache = true) => invoke('xiyue:remove', { keepCache }),
        clearCache: () => invoke('xiyue:clearCache'),
        openDir: (which) => invoke('xiyue:openDir', { which }),
        setUrl: (url) => invoke('xiyue:setUrl', { url }),
      },
      music: {
        api: (url) => invoke('music:api', { url }),
        resolve: (id) => invoke('music:resolve', { id }),
        download: (payload) => invoke('music:download', payload || {}),
      },
      sheet: {
        fetch: (url, opts) => invoke('sheet:fetch', { url, binary: !!(opts && opts.binary) }),
      },
      openExternal: (url) => invoke('shell:openExternal', { url }),
      on(event, cb) {
        const channel = event === 'install-progress' ? 'install:progress' : event === 'launch-event' ? 'launch:event' : event === 'window-state' ? 'window:state' : event === 'updates-progress' ? 'updates:progress' : event === 'resources-progress' ? 'resources:progress' : event === 'xiyue-progress' ? 'xiyue:progress' : event;
        return window.inkBridge.on(channel, cb);
      },
      haptic() {},
    };
  }

  // =========================================================================
  // 本地适配器（演示 / 移动端）
  // =========================================================================
  const STATE_KEY = 'moyun.launcher.state.v1';
  const MANIFEST_KEY = 'moyun.manifest.v2';
  const SNAPSHOT_MAX = 1900000;

  // Android 热更新会把页面从 file:///android_asset/www 切到 file:///.../files/hotfix/current/www，
  // 不同目录的 file:// 源在 WebView 中不保证共享 localStorage，因此用原生文件做一层状态快照。
  function androidRestoreSnapshot() {
    if (!androidNative || typeof androidNative.getStateSnapshot !== 'function') return;
    try {
      if (localStorage.getItem(STATE_KEY) != null) return;
      const raw = androidNative.getStateSnapshot();
      if (!raw) return;
      const snap = JSON.parse(raw);
      if (snap && typeof snap.state === 'string' && snap.state) localStorage.setItem(STATE_KEY, snap.state);
      if (snap && typeof snap.manifest === 'string' && snap.manifest && localStorage.getItem(MANIFEST_KEY) == null) localStorage.setItem(MANIFEST_KEY, snap.manifest);
    } catch (_) { /* ignore */ }
  }

  function androidPushSnapshot() {
    if (!androidNative || typeof androidNative.saveStateSnapshot !== 'function') return;
    try {
      const payload = JSON.stringify({
        state: localStorage.getItem(STATE_KEY) || '',
        manifest: localStorage.getItem(MANIFEST_KEY) || '',
      });
      if (payload.length <= SNAPSHOT_MAX) androidNative.saveStateSnapshot(payload);
    } catch (_) { /* ignore */ }
  }

  function pseudoUuid(text) {
    let h1 = 0xdeadbeef ^ text.length;
    let h2 = 0x41c6ce57 ^ text.length;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const hex = (n) => (n >>> 0).toString(16).padStart(8, '0');
    const raw = (hex(h1) + hex(h2) + hex(h1 ^ 0x5a5a5a5a) + hex(h2 ^ 0xa5a5a5a5)).slice(0, 32).split('');
    raw[12] = '3';
    raw[16] = ((parseInt(raw[16], 16) & 0x3) | 0x8).toString(16);
    const s = raw.join('');
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
  }

  function localOfflineAccount(name) {
    const clean = String(name || '').trim();
    if (!clean || clean.length > 16) throw new Error('昵称长度需为 1–16 个字符');
    const uuid = pseudoUuid(`OfflinePlayer:${clean}`);
    return { id: `offline:${uuid}`, type: 'offline', name: clean, uuid, accessToken: '0', createdAt: Date.now() };
  }

  function defaultLocalSettings() {
    const guest = localOfflineAccount('墨客');
    return {
      schema: 1,
      accounts: [guest],
      activeAccountId: guest.id,
      selectedVersionId: mode === 'demo' ? 'fabric-loader-0.20.1-26.4.1' : null,
      gameDir: isMobileApp ? '手机端 · 由运行引擎管理游戏目录' : 'C:/Users/Player/AppData/Roaming/.minecraft',
      memory: 4096,
      minMemory: 512,
      javaPath: '',
      jvmArgs: '',
    fpsBoost: true,
      width: 1280,
      height: 720,
      fullscreen: false,
      includeAssets: true,
      concurrency: 16,
      downloadThreads: 4,
      downloadSource: 'auto',
      customMirrorUrl: '',
      gameLanguage: 'zh_cn',
      updateUrl: '',
      autoUpdate: true,
      versionIsolation: false,
      versionAliases: {},
      microsoftClientId: '',
      theme: 'paper',
      reduceMotion: false,
    };
  }

  function makeDemoContent() {
    const day = 86400000;
    const now = Date.now();
    return {
      mods: [
        { name: 'inkwash-ui-1.3.0.jar', baseName: 'inkwash-ui-1.3.0.jar', kind: 'mods', isDir: false, enabled: true, sizeBytes: 2483200, mtime: now - day * 1.2, meta: { title: '墨韵界面', version: '1.3.0', description: '将宣纸色调与卷轴式菜单带入游戏（示例数据）', loader: 'Fabric' } },
        { name: 'distant-mountains-2.1.0.jar', baseName: 'distant-mountains-2.1.0.jar', kind: 'mods', isDir: false, enabled: true, sizeBytes: 5816320, mtime: now - day * 2.6, meta: { title: '远山云雾', version: '2.1.0', description: '远景渲染与柔和水墨雾效优化（示例数据）', loader: 'Fabric' } },
        { name: 'jade-bamboo-0.8.4.jar.disabled', baseName: 'jade-bamboo-0.8.4.jar', kind: 'mods', isDir: false, enabled: false, sizeBytes: 1245184, mtime: now - day * 4.1, meta: { title: '青竹音律', version: '0.8.4', description: '为竹林群系加入环境音与风声（示例数据）', loader: 'Fabric' } },
      ],
      resourcepacks: [
        { name: '宣纸山河·材质包.zip', baseName: '宣纸山河·材质包.zip', kind: 'resourcepacks', isDir: false, enabled: true, sizeBytes: 18432000, mtime: now - day * 3, meta: { description: '低饱和宣纸色材质，保留原版像素辨识度（示例数据）', format: 34 } },
        { name: '松烟墨·字体包.zip.disabled', baseName: '松烟墨·字体包.zip', kind: 'resourcepacks', isDir: false, enabled: false, sizeBytes: 6291456, mtime: now - day * 6, meta: { description: '文楷风格界面字体（示例数据）', format: 34 } },
      ],
      shaderpacks: [
        { name: '烟雨江南·光影.zip', baseName: '烟雨江南·光影.zip', kind: 'shaderpacks', isDir: false, enabled: true, sizeBytes: 9437184, mtime: now - day * 2, meta: {} },
      ],
      saves: [
        { name: '云栖竹径', baseName: '云栖竹径', kind: 'saves', isDir: true, enabled: true, sizeBytes: 48234496, mtime: now - day * 0.6, meta: {} },
        { name: '寒江独钓', baseName: '寒江独钓', kind: 'saves', isDir: true, enabled: true, sizeBytes: 31674368, mtime: now - day * 5, meta: {} },
      ],
    };
  }

  function makeDemoVersions() {
    const day = 86400000;
    return [
      { id: 'fabric-loader-0.20.1-26.4.1', type: 'release', inheritsFrom: '26.4.1', loader: 'Fabric', installedAt: new Date(Date.now() - day * 0.4).toISOString(), sizeBytes: 742391808, hasJar: false, releaseTime: '2026-12-17T14:36:40+00:00', javaMajor: 25 },
      { id: '26.4.1', type: 'release', inheritsFrom: null, loader: '原版', installedAt: new Date(Date.now() - day * 2.2).toISOString(), sizeBytes: 698351616, hasJar: true, releaseTime: '2026-12-17T14:36:40+00:00', javaMajor: 25 },
      { id: '26.4', type: 'release', inheritsFrom: null, loader: '原版', installedAt: new Date(Date.now() - day * 9).toISOString(), sizeBytes: 687194767, hasJar: true, releaseTime: '2026-12-08T15:04:10+00:00', javaMajor: 25 },
    ];
  }

  function loadLocalState() {
    const defaults = {
      settings: defaultLocalSettings(),
      versions: mode === 'demo' ? makeDemoVersions() : [],
      content: mode === 'demo' ? makeDemoContent() : { mods: [], resourcepacks: [], shaderpacks: [], saves: [] },
    };
    try {
      const raw = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
      if (raw && raw.settings) {
        return {
          settings: {
            ...defaults.settings,
            ...raw.settings,
            updateUrl: sanitizeUpdateUrlInput(raw.settings.updateUrl),
            versionAliases: (raw.settings.versionAliases && typeof raw.settings.versionAliases === 'object') ? { ...raw.settings.versionAliases } : {},
            accounts: raw.settings.accounts?.length ? raw.settings.accounts : defaults.settings.accounts,
          },
          versions: (Array.isArray(raw.versions) ? raw.versions : defaults.versions).map((v) => ({
            ...v,
            alias: raw.settings.versionAliases?.[v.id] || v.alias || '',
          })),
          content: raw.content && typeof raw.content === 'object' ? { ...defaults.content, ...raw.content } : defaults.content,
        };
      }
    } catch (_) { /* ignore */ }
    return defaults;
  }

  function javaMajorFor(id) {
    if (/^26\./.test(id) || /^(25|26)w/.test(id)) return 25;
    const m = String(id).match(/^1\.(\d+)(?:\.(\d+))?/);
    if (m) {
      const minor = Number(m[1]);
      const patch = Number(m[2] || 0);
      if (minor >= 20) return (minor === 20 && patch < 5) ? 17 : 21;
      if (minor >= 18) return 17;
      if (minor === 17) return 16;
      return 8;
    }
    if (/^2[0-9]\./.test(id)) return 25;
    return 21;
  }

  function localDetail(id) {
    const major = javaMajorFor(id);
    const isNewNaming = /^26\./.test(id);
    return {
      id,
      type: /snapshot|rc|pre|w/i.test(id) ? 'snapshot' : 'release',
      releaseTime: null,
      mainClass: 'net.minecraft.client.main.Main',
      javaVersion: { majorVersion: major, component: major === 25 ? 'java-runtime-epsilon' : '' },
      assetIndex: { id: isNewNaming ? '36' : '17', totalSize: isNewNaming ? 485393412 : 356000000, size: 500000 },
      clientSize: isNewNaming ? 42629497 : 26000000,
      librariesCount: isNewNaming ? 115 : 60,
      minimumLauncherVersion: 21,
    };
  }

  // -------------------------------------------------------------------------
  // 版本号 / 更新清单 / 版本别名 辅助（移动端与演示模式共用）
  // -------------------------------------------------------------------------
  function normalizeVer(v) {
    let x = String(v == null ? '' : v).trim();
    if (x.startsWith('v') || x.startsWith('V')) x = x.slice(1);
    return x;
  }
  function parseVer(v) {
    const m = /^(\d+(?:\.\d+){0,3})(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(normalizeVer(v));
    if (!m) return null;
    const nums = m[1].split('.').map(Number);
    while (nums.length < 4) nums.push(0);
    return { nums, pre: m[2] || '' };
  }
  function compareVer(a, b) {
    const pa = parseVer(a); const pb = parseVer(b);
    if (!pa || !pb) return normalizeVer(a) === normalizeVer(b) ? 0 : normalizeVer(a) > normalizeVer(b) ? 1 : -1;
    for (let i = 0; i < 4; i += 1) if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
    if (pa.pre === pb.pre) return 0;
    if (!pa.pre) return 1;
    if (!pb.pre) return -1;
    return pa.pre > pb.pre ? 1 : -1;
  }
  function resolveManifestUrl(raw) {
    let x = String(raw == null ? '' : raw).trim();
    if (!x) return '';
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(x)) x = `https://${x}`;
    let u;
    try { u = new URL(x); } catch (_) { return ''; }
    if (!/^https?:$/.test(u.protocol)) return '';
    if (!/\.json$/i.test(u.pathname)) u.pathname = `${u.pathname.replace(/\/+$/, '')}/latest.json`;
    u.hash = '';
    return u.toString();
  }
  function sanitizeAliasLabel(value) {
    const clean = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return Array.from(clean).slice(0, 32).join('').trim();
  }
  function sanitizeUpdateUrlInput(value) {
    let x = String(value == null ? '' : value).trim().slice(0, 1024);
    if (!x) return '';
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(x)) x = `https://${x}`;
    try { const u = new URL(x); return /^https?:$/.test(u.protocol) ? u.toString() : ''; } catch (_) { return ''; }
  }
  function fallbackForgeLoaders(gameVersion) {
    const known = { '26.4.1': ['68.0.2', '68.0.1', '68.0.0'], '26.4': ['67.0.8', '67.0.7'], '1.21.11': ['61.2.6'], '1.21.1': ['52.1.0'], '1.20.1': ['47.4.32', '47.4.31', '47.4.30'] };
    const list = known[gameVersion];
    if (!list) return [];
    return list.map((version, i) => ({ version, recommended: i === 0 && gameVersion !== '26.4.1', latest: i === 0 }));
  }

  // -------------------------------------------------------------------------
  // 在线资源（Modrinth）：移动端与演示模式共用（WebView / 浏览器直接联网请求）
  // -------------------------------------------------------------------------
  const RES_KINDS = {
    mods: { projectType: 'mod', exts: ['.jar'], dir: 'mods', label: '模组' },
    resourcepacks: { projectType: 'resourcepack', exts: ['.zip'], dir: 'resourcepacks', label: '资源包' },
    shaderpacks: { projectType: 'shader', exts: ['.zip'], dir: 'shaderpacks', label: '光影包' },
  };
  const RES_LOADERS = ['fabric', 'forge', 'neoforge', 'quilt'];
  const RES_SORTS = ['relevance', 'downloads', 'follows', 'newest', 'updated'];
  const RES_API_BASES = ['https://api.modrinth.com/v2', 'https://mod.mcimirror.top/modrinth/v2'];
  const RES_MOBILE_MAX_BYTES = 160 * 1024 * 1024;

  function resKindOf(kind) {
    const def = RES_KINDS[kind];
    if (!def) throw new Error(`未知的资源类型: ${kind}`);
    return def;
  }
  function resValidateGv(value) {
    const s = String(value == null ? '' : value).trim();
    if (s && !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,31}$/.test(s)) throw new Error('游戏版本格式不正确（示例：26.4.1 或 1.21.1）');
    return s;
  }
  function resValidateLd(value) {
    const s = String(value == null ? '' : value).trim().toLowerCase();
    if (s && !RES_LOADERS.includes(s)) throw new Error(`不支持的加载器: ${s}`);
    return s;
  }
  function resSanitizeFilename(name) {
    let base = String(name == null ? '' : name).replace(/\\/g, '/');
    base = base.slice(base.lastIndexOf('/') + 1);
    base = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').replace(/\s+/g, ' ').trim();
    base = base.replace(/^\.+/, '').replace(/[. ]+$/, '');
    if (!base) base = 'resource';
    const m = /^(.*?)(\.[A-Za-z0-9]+)$/.exec(base);
    const stem = m ? m[1] : base;
    const ext = m ? m[2] : '';
    if (Array.from(stem).length > 120) base = `${Array.from(stem).slice(0, 120).join('').trim() || 'resource'}${ext}`;
    return base === '.' || base === '..' ? 'resource' : base;
  }
  function resPickFile(version, kind) {
    const def = resKindOf(kind);
    const files = Array.isArray(version && version.files) ? version.files : [];
    const ok = files.filter((f) => {
      if (!f || !f.url) return false;
      let name = f.filename || '';
      if (!name) { try { name = decodeURIComponent(new URL(f.url).pathname); } catch (_) { name = ''; } }
      const lower = String(name).toLowerCase();
      return def.exts.some((e) => lower.endsWith(e));
    });
    if (!ok.length) return null;
    ok.sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)) || (Number(a.size) || 0) - (Number(b.size) || 0));
    return ok[0];
  }
  function resFilterVersions(kind, versions, gameVersion, loader) {
    resKindOf(kind);
    const out = (Array.isArray(versions) ? versions : []).filter((v) => {
      if (!v || !v.id) return false;
      if (gameVersion && Array.isArray(v.game_versions) && !v.game_versions.includes(gameVersion)) return false;
      if (kind === 'mods' && loader && Array.isArray(v.loaders) && !v.loaders.map((x) => String(x).toLowerCase()).includes(loader)) return false;
      return Boolean(resPickFile(v, kind));
    });
    out.sort((a, b) => String(b.date_published || '').localeCompare(String(a.date_published || '')));
    return out;
  }
  function resNormalizeHit(hit) {
    const cats = Array.isArray(hit.categories) ? hit.categories : [];
    return {
      id: String(hit.project_id || ''),
      slug: String(hit.slug || ''),
      title: String(hit.title || hit.slug || hit.project_id || '未命名'),
      author: String(hit.author || ''),
      description: String(hit.description || '').trim(),
      iconUrl: hit.icon_url || '',
      downloads: Number(hit.downloads) || 0,
      follows: Number(hit.follows) || 0,
      categories: cats.slice(0, 8),
      loaders: cats.filter((c) => RES_LOADERS.includes(String(c).toLowerCase())).slice(0, 4),
      versions: Array.isArray(hit.versions) ? hit.versions.slice(-6).reverse() : [],
      latestVersion: String(hit.latest_version || ''),
      dateModified: hit.date_modified || null,
      projectType: String(hit.project_type || ''),
      titleZh: '',
    };
  }
  function resModI18n() {
    try { return (typeof window !== 'undefined' && window.ModSearchI18n) || null; } catch (_) { return null; }
  }
  function resPlanQuery(q) {
    const m = resModI18n();
    if (m && typeof m.plan === 'function') {
      try { return m.plan(q); } catch (_) { /* fall through */ }
    }
    return { original: q, effectiveQuery: q, language: 'en', translated: false, matched: [], note: '' };
  }
  function resAnnotateHitI18n(hit) {
    try {
      const m = resModI18n();
      if (!hit || !m || typeof m.localizeProject !== 'function' || !hit.title) return hit;
      if (typeof m.hasZh === 'function' && m.hasZh(hit.title)) return hit;
      const loc = m.localizeProject({ title: hit.title, slug: hit.slug });
      if (loc && loc.zhName) hit.titleZh = loc.zhName;
    } catch (_) { /* 词表异常不影响检索 */ }
    return hit;
  }
  function resCompactVersion(v, kind) {
    const file = resPickFile(v, kind);
    const req = Array.isArray(v.dependencies) ? v.dependencies.filter((d) => d && d.dependency_type === 'required').length : 0;
    return {
      id: v.id,
      name: String(v.name || v.version_number || v.id),
      versionNumber: String(v.version_number || ''),
      versionType: String(v.version_type || ''),
      loaders: Array.isArray(v.loaders) ? v.loaders : [],
      gameVersions: Array.isArray(v.game_versions) ? v.game_versions.slice(0, 8) : [],
      datePublished: v.date_published || null,
      downloads: Number(v.downloads) || 0,
      fileName: file ? resSanitizeFilename(file.filename) : '',
      fileSize: file ? Number(file.size) || 0 : 0,
      requiredDependencies: req,
    };
  }
  async function resFetchJson(apiPath, params) {
    const qs = params && Object.keys(params).length ? `?${new URLSearchParams(params).toString()}` : '';
    let lastErr = null;
    for (const base of RES_API_BASES) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(`${base}${apiPath}${qs}`, { signal: controller.signal, headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        lastErr = err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(`无法连接 Modrinth 资源库：${lastErr && lastErr.message ? lastErr.message : '网络不可用'}`);
  }
  async function resFetchBytes(url, sizeHint, onProgress) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length')) || Number(sizeHint) || 0;
      if (total > RES_MOBILE_MAX_BYTES) throw new Error(`文件较大（${(total / 1048576).toFixed(1)} MB），手机端请改用电脑端下载后拷入手机`);
      if (!res.body || typeof res.body.getReader !== 'function') {
        const ab = await res.arrayBuffer();
        if (ab.byteLength > RES_MOBILE_MAX_BYTES) throw new Error('文件较大，手机端请改用电脑端下载');
        if (onProgress) onProgress(ab.byteLength, total || ab.byteLength);
        return new Uint8Array(ab);
      }
      const reader = res.body.getReader();
      const chunks = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        received += value.length;
        if (received > RES_MOBILE_MAX_BYTES) { try { await reader.cancel(); } catch (_) { /* ignore */ } throw new Error('文件较大，手机端请改用电脑端下载'); }
        chunks.push(value);
        if (onProgress) onProgress(received, total);
      }
      const out = new Uint8Array(received);
      let off = 0;
      for (const c of chunks) { out.set(c, off); off += c.length; }
      if (onProgress) onProgress(received, total || received);
      return out;
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('下载超时');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  async function resDigestHex(bytes, algo) {
    try {
      if (window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
        const buf = await window.crypto.subtle.digest(algo, bytes);
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_) { /* WebView 无 SubtleCrypto 时跳过哈希，仅做大小校验 */ }
    return '';
  }
  function resBytesToBase64(bytes) {
    let out = '';
    const step = 3 * 16384; // 3 的倍数，分块 base64 可直接拼接
    for (let i = 0; i < bytes.length; i += step) {
      const chunk = bytes.subarray(i, Math.min(bytes.length, i + step));
      let binary = '';
      for (let j = 0; j < chunk.length; j += 1) binary += String.fromCharCode(chunk[j]);
      out += btoa(binary);
    }
    return out;
  }

  function createLocalAdapter() {
    androidRestoreSnapshot();
    let state = loadLocalState();
    let manifestCache = null;
    let manifestAt = 0;
    const listeners = new Map();
    const jobs = new Map();
    let running = null;
    let runTimers = [];

    function save() {
      try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch (_) { /* ignore */ }
      androidPushSnapshot();
    }
    function emit(event, payload) {
      const set = listeners.get(event);
      if (!set) return;
      for (const cb of [...set]) {
        try { cb(payload); } catch (err) { console.error(err); }
      }
    }
    function on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
      return () => listeners.get(event)?.delete(cb);
    }
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const copy = (x) => JSON.parse(JSON.stringify(x));

    async function getManifest(force = false) {
      const cached = manifestCache || readManifestCache();
      if (!force && cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
        return { ...cached.manifest, cached: true, fetchedAt: cached.fetchedAt };
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5500);
        const res = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', { signal: controller.signal, cache: 'no-store' });
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const manifest = { latest: json.latest, versions: (json.versions || []).map((v) => ({ id: v.id, type: v.type, url: v.url, time: v.time, releaseTime: v.releaseTime })) };
        manifestCache = { manifest, fetchedAt: Date.now() };
        try { localStorage.setItem(MANIFEST_KEY, JSON.stringify(manifestCache)); } catch (_) { /* ignore */ }
        androidPushSnapshot();
        return { ...manifest, cached: false, fetchedAt: manifestCache.fetchedAt };
      } catch (err) {
        const use = cached || { manifest: fallbackManifest, fetchedAt: 0 };
        manifestCache = use;
        return { ...use.manifest, cached: true, offline: true, error: err.message };
      }
    }
    function readManifestCache() {
      try {
        const raw = JSON.parse(localStorage.getItem(MANIFEST_KEY) || 'null');
        if (raw && raw.manifest && Array.isArray(raw.manifest.versions) && raw.manifest.versions.length) return raw;
      } catch (_) { /* ignore */ }
      return null;
    }

    function simulateInstall(payload) {
      const jobId = `demo-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`;
      const kind = payload.kind;
      const targetId = kind === 'fabric'
        ? `fabric-loader-${payload.loaderVersion}-${payload.gameVersion}`
        : kind === 'forge'
          ? `${payload.gameVersion}-forge-${payload.loaderVersion}`
          : payload.versionId;
      const aliasLabel = sanitizeAliasLabel(payload.versionName || '');
      const totalMs = 4600;
      const startedAt = Date.now();
      const timer = setInterval(() => {
        const t = Math.min(1, (Date.now() - startedAt) / totalMs);
        const pct = Math.round(2 + 96 * (1 - Math.pow(1 - t, 1.25)));
        let phase = 'core';
        let message = '下载客户端与运行库…';
        if (kind === 'fabric') {
          phase = t < 0.35 ? 'core' : t < 0.5 ? 'meta' : 'fabric';
          message = t < 0.35 ? `下载 Minecraft ${payload.gameVersion} 原版文件…` : t < 0.5 ? '获取 Fabric 配置…' : '下载 Fabric 组件…';
        } else if (kind === 'forge') {
          phase = t < 0.3 ? 'core' : t < 0.48 ? 'forge-download' : 'forge';
          message = t < 0.3 ? `安装 Minecraft ${payload.gameVersion} 原版基础…` : t < 0.48 ? '下载 Forge 安装器…' : `安装 Forge ${payload.loaderVersion}（打补丁中）…`;
        } else if (t > 0.72) {
          phase = 'assets';
          message = '下载资源文件（声音、语言等）…';
        }
        if (t >= 1) {
          clearInterval(timer);
          jobs.delete(jobId);
          const baseId = kind === 'vanilla' ? targetId : payload.gameVersion;
          if (!state.versions.find((v) => v.id === baseId)) {
            state.versions.unshift({ id: baseId, type: 'release', inheritsFrom: null, loader: '原版', installedAt: new Date().toISOString(), sizeBytes: 712345678, hasJar: true, releaseTime: null, javaMajor: localDetail(baseId).javaVersion.majorVersion });
          }
          if (kind === 'fabric' || kind === 'forge') {
            if (!state.versions.find((v) => v.id === targetId)) {
              state.versions.unshift({ id: targetId, type: 'release', inheritsFrom: payload.gameVersion, loader: kind === 'fabric' ? 'Fabric' : 'Forge', installedAt: new Date().toISOString(), sizeBytes: kind === 'fabric' ? 742391808 : 831520768, hasJar: false, releaseTime: null, javaMajor: localDetail(payload.gameVersion).javaVersion.majorVersion });
            }
          }
          if (aliasLabel) {
            state.settings.versionAliases = { ...(state.settings.versionAliases || {}), [targetId]: aliasLabel };
            const tv = state.versions.find((v) => v.id === targetId);
            if (tv) tv.alias = aliasLabel;
          }
          state.settings.selectedVersionId = targetId;
          save();
          emit('install-progress', { jobId, kind, versionId: targetId, phase: 'done', message: `${targetId} 安装完成（演示）`, percent: 100, done: true, installedId: targetId });
          return;
        }
        emit('install-progress', {
          jobId, kind, versionId: targetId, phase, message, percent: pct,
          files: Math.round(t * 1240), totalFiles: 1240,
          bytesDone: Math.round(t * 498000000), bytesTotal: 498000000,
        });
      }, 90);
      jobs.set(jobId, { timer });
      emit('install-progress', { jobId, kind, versionId: targetId, phase: 'meta', message: '获取版本清单…', percent: 1, files: 0, totalFiles: 1240 });
      return { jobId };
    }

    function clearRun() {
      for (const t of runTimers) clearTimeout(t);
      runTimers = [];
    }

    // -----------------------------------------------------------------------
    // 在线资源（Modrinth）：搜索 / 版本列表 / 下载并导入
    // -----------------------------------------------------------------------
    async function localSearchResources(payload = {}) {
      const kind = payload.kind;
      const def = resKindOf(kind);
      const gv = resValidateGv(payload.gameVersion);
      const ld = resValidateLd(payload.loader);
      const sort = RES_SORTS.includes(payload.index) ? payload.index : 'relevance';
      const limit = Math.max(1, Math.min(24, Number(payload.limit) || 12));
      const offset = Math.max(0, Math.min(2000, Math.floor(Number(payload.offset) || 0)));
      const q = String(payload.query == null ? '' : payload.query).trim().slice(0, 100);
      // 中英文双语检索：中文模组名/分类词自动映射为英文检索词（与桌面端 resources.js 共用 ModSearchI18n 词表）
      const plan = resPlanQuery(q);
      const effectiveQuery = String(plan.effectiveQuery || q).trim().slice(0, 100);
      const facets = [[`project_type:${def.projectType}`]];
      if (gv) facets.push([`versions:${gv}`]);
      if (ld && kind === 'mods') facets.push([`categories:${ld}`]);
      const data = await resFetchJson('/search', {
        query: effectiveQuery, facets: JSON.stringify(facets), index: sort, limit: String(limit), offset: String(offset),
      });
      const hits = (Array.isArray(data && data.hits) ? data.hits : []).map(resNormalizeHit).map(resAnnotateHitI18n);
      const searchInfo = {
        input: q, effectiveQuery,
        language: plan.language || 'en',
        translated: Boolean(plan.translated),
        matched: Array.isArray(plan.matched) ? plan.matched : [],
        note: plan.note || '',
      };
      return { kind, query: q, effectiveQuery, searchInfo, gameVersion: gv, loader: ld, index: sort, offset, limit, totalHits: Number(data && data.total_hits) || hits.length, hits };
    }

    async function localResourceVersions(payload = {}) {
      const kind = payload.kind;
      resKindOf(kind);
      const projectId = String(payload.projectId || '').trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(projectId)) throw new Error('非法的项目 ID');
      const gv = resValidateGv(payload.gameVersion);
      const ld = resValidateLd(payload.loader);
      const params = {};
      if (gv) params.game_versions = JSON.stringify([gv]);
      if (kind === 'mods' && ld) params.loaders = JSON.stringify([ld]);
      const data = await resFetchJson(`/project/${encodeURIComponent(projectId)}/version`, params);
      const list = resFilterVersions(kind, Array.isArray(data) ? data : [], gv, ld);
      return { projectId, kind, versions: list.map((v) => resCompactVersion(v, kind)) };
    }

    async function localInstallResource(payload = {}) {
      const kind = payload.kind;
      const def = resKindOf(kind);
      if (iosNative) {
        const err = new Error('iOS 端不支持本地运行 Java 版，下载的资源无法导入游戏目录；请在电脑端使用。');
        err.code = 'IOS_RESOURCE_UNSUPPORTED';
        throw err;
      }
      const gv = resValidateGv(payload.gameVersion);
      const ld = resValidateLd(payload.loader);
      const requestId = String(payload.requestId || '');
      const emitP = (p) => emit('resources-progress', { requestId, kind, ...p });
      const isDemo = mode === 'demo';
      if (!isDemo && (!androidNative || typeof androidNative.saveDownloadedResource !== 'function')) {
        throw new Error('当前设备的下载保存能力不可用，请更新应用后重试');
      }
      emitP({ phase: 'resolve', message: '正在解析版本与前置依赖…', percent: 0 });

      const projectCache = new Map();
      async function getProj(id) {
        if (!projectCache.has(id)) projectCache.set(id, await resFetchJson(`/project/${encodeURIComponent(id)}`));
        return projectCache.get(id);
      }
      async function getVer(id) { return resFetchJson(`/version/${encodeURIComponent(id)}`); }
      async function projVersionsRaw(projectId, withLoader) {
        const params = {};
        if (gv) params.game_versions = JSON.stringify([gv]);
        if (kind === 'mods' && ld && withLoader !== false) params.loaders = JSON.stringify([ld]);
        const data = await resFetchJson(`/project/${encodeURIComponent(projectId)}/version`, params);
        return resFilterVersions(kind, Array.isArray(data) ? data : [], gv, withLoader === false ? '' : ld);
      }

      let root = null;
      if (payload.versionId) {
        const vid = String(payload.versionId).trim();
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(vid)) throw new Error('非法的版本 ID');
        root = await getVer(vid);
      } else if (payload.projectId) {
        const pid = String(payload.projectId).trim();
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(pid)) throw new Error('非法的项目 ID');
        const raw = await projVersionsRaw(pid, true);
        if (!raw.length) {
          const hint = gv ? `Minecraft ${gv}${kind === 'mods' && ld ? ` · ${ld}` : ''}` : '当前筛选条件';
          throw new Error(`未找到适配 ${hint} 的${def.label}版本，可尝试切换游戏版本或加载器`);
        }
        root = raw[0];
      } else {
        throw new Error('缺少要安装的资源版本');
      }

      const warnings = [];
      const installed = [];
      const mobileSaves = [];
      const seen = new Set();
      const queue = [{ version: root, dependency: false, depth: 0 }];

      while (queue.length) {
        const item = queue.shift();
        const v = item.version;
        if (!v || !v.id) continue;
        const pid = String(v.project_id || '');
        if (!pid) {
          if (item.dependency) { warnings.push({ projectId: '', title: v.name || v.id, message: '前置版本缺少项目信息' }); continue; }
          throw new Error('资源版本信息不完整（缺少 project_id）');
        }
        if (seen.has(pid)) continue;
        seen.add(pid);

        let project;
        try {
          project = await getProj(pid);
        } catch (err) {
          if (item.dependency) { warnings.push({ projectId: pid, title: pid, message: err.message }); continue; }
          throw err;
        }
        if (project.project_type && project.project_type !== def.projectType) {
          const msg = `项目类型不是${def.label}（${project.project_type}）`;
          if (item.dependency) { warnings.push({ projectId: pid, title: project.title || pid, message: msg }); continue; }
          throw new Error(msg);
        }
        const file = resPickFile(v, kind);
        if (!file) {
          const msg = `版本 ${v.version_number || v.name || v.id} 没有可安装的 ${def.exts.join(' / ')} 文件`;
          if (item.dependency) { warnings.push({ projectId: pid, title: project.title || pid, message: msg }); continue; }
          throw new Error(msg);
        }
        let rawName = file.filename || '';
        if (!rawName) { try { rawName = decodeURIComponent(new URL(file.url).pathname); } catch (_) { rawName = `${pid}-${v.version_number || v.id}${def.exts[0]}`; } }
        const filename = resSanitizeFilename(rawName);
        if (!def.exts.some((e) => filename.toLowerCase().endsWith(e))) throw new Error(`文件类型不符：${filename}`);
        const size = Number(file.size) || 0;
        const info = {
          projectId: pid, title: project.title || filename, versionId: v.id,
          versionNumber: v.version_number || v.name || '', filename, dependency: Boolean(item.dependency),
        };

        if (isDemo) {
          emitP({ phase: 'download', ...info, percent: 25, bytes: Math.round(size * 0.25), totalBytes: size });
          await sleep(180);
          emitP({ phase: 'download', ...info, percent: 88, bytes: Math.round(size * 0.88), totalBytes: size });
          await sleep(160);
          const list = state.content[kind] || [];
          const existing = list.find((x) => x.baseName === filename && x.enabled);
          if (!existing) {
            const meta = kind === 'mods'
              ? { title: project.title || filename, version: info.versionNumber, description: project.description || '来自 Modrinth（演示模式，未实际写入磁盘）', loader: (v.loaders && v.loaders[0]) || '' }
              : { description: project.description || '来自 Modrinth（演示模式，未实际写入磁盘）' };
            state.content[kind] = [{
              name: filename, baseName: filename, kind, isDir: false, enabled: true,
              sizeBytes: size || 1024 * 1024, mtime: Date.now(), meta,
            }, ...list];
            save();
          }
          installed.push({ ...info, path: `${def.dir}/${filename}`, sizeBytes: size, alreadyInstalled: Boolean(existing) });
          emitP({ phase: 'installed', ...info, percent: 100, alreadyInstalled: Boolean(existing) });
        } else {
          if (size > RES_MOBILE_MAX_BYTES) throw new Error(`文件较大（${(size / 1048576).toFixed(1)} MB），手机端请改用电脑端下载后拷入手机`);
          emitP({ phase: 'download', ...info, percent: 0, bytes: 0, totalBytes: size, message: `下载 ${filename}` });
          let bytes;
          try {
            bytes = await resFetchBytes(file.url, size, (received, total) => {
              emitP({ phase: 'download', ...info, percent: total ? Math.min(100, Math.round((received / total) * 100)) : 0, bytes: received, totalBytes: total || size });
            });
          } catch (err) {
            if (item.dependency) { warnings.push({ projectId: pid, title: project.title || pid, message: err.message }); continue; }
            throw err;
          }
          if (size && bytes.length !== size) {
            const msg = `文件大小不符（${bytes.length}/${size}）`;
            if (item.dependency) { warnings.push({ projectId: pid, title: project.title || pid, message: msg }); continue; }
            throw new Error(msg);
          }
          if (file.hashes && (file.hashes.sha1 || file.hashes.sha512)) {
            let badHash = '';
            try {
              if (file.hashes.sha1) {
                const h1 = await resDigestHex(bytes, 'SHA-1');
                if (h1 && h1 !== String(file.hashes.sha1).toLowerCase()) badHash = 'SHA-1 校验失败，文件可能已损坏';
              }
              if (!badHash && file.hashes.sha512) {
                const h512 = await resDigestHex(bytes, 'SHA-512');
                if (h512 && h512 !== String(file.hashes.sha512).toLowerCase()) badHash = 'SHA-512 校验失败，文件可能已损坏';
              }
            } catch (_) { badHash = ''; }
            if (badHash) {
              if (item.dependency) { warnings.push({ projectId: pid, title: project.title || pid, message: badHash }); continue; }
              throw new Error(badHash);
            }
          }
          let saveRes = {};
          try {
            saveRes = JSON.parse(androidNative.saveDownloadedResource(kind, filename, resBytesToBase64(bytes)) || '{}');
          } catch (err) {
            saveRes = { ok: false, error: String(err && err.message ? err.message : err) };
          }
          if (saveRes && saveRes.ok === false) {
            const msg = saveRes.error || '保存下载文件失败';
            if (item.dependency) { warnings.push({ projectId: pid, title: project.title || pid, message: msg }); continue; }
            throw new Error(msg);
          }
          mobileSaves.push({ filename, kind, path: saveRes.path || '', savedTo: saveRes.savedTo || '', direct: Boolean(saveRes.direct), message: saveRes.message || '' });
          installed.push({ ...info, path: saveRes.path || `${def.dir}/${filename}`, sizeBytes: bytes.length, alreadyInstalled: false });
          emitP({ phase: 'installed', ...info, percent: 100, bytes: bytes.length, totalBytes: bytes.length, alreadyInstalled: false, savedTo: saveRes.savedTo || '' });
        }

        if (kind === 'mods' && item.depth < 8 && Array.isArray(v.dependencies)) {
          for (const dep of v.dependencies) {
            if (!dep || dep.dependency_type !== 'required') continue;
            if (!dep.version_id && !dep.project_id) continue;
            if (dep.project_id && seen.has(String(dep.project_id))) continue;
            try {
              let dv = null;
              if (dep.version_id) dv = await getVer(String(dep.version_id));
              else if (dep.project_id) {
                let raw = await projVersionsRaw(dep.project_id, true);
                if (!raw.length && gv) raw = await projVersionsRaw(dep.project_id, false);
                dv = raw[0] || null;
              }
              if (!dv) { warnings.push({ projectId: dep.project_id || '', title: dep.project_id || dep.version_id || '前置', message: '未找到适配当前版本的前置依赖' }); continue; }
              if (dv.project_id && seen.has(String(dv.project_id))) continue;
              queue.push({ version: dv, dependency: true, depth: item.depth + 1 });
            } catch (err) {
              warnings.push({ projectId: dep.project_id || '', title: dep.project_id || dep.version_id || '前置', message: `解析前置失败：${err.message}` });
            }
          }
        }
      }

      const summary = {
        kind, installedCount: installed.length,
        downloadedCount: installed.filter((x) => !x.alreadyInstalled).length,
        installed, warnings,
      };
      if (!isDemo && mobileSaves.length) {
        const allDirect = mobileSaves.every((s) => s.direct);
        summary.mobile = {
          files: mobileSaves,
          savedTo: allDirect ? 'game' : 'downloads',
          direct: allDirect,
          paths: mobileSaves.map((s) => s.path).filter(Boolean),
          message: mobileSaves[0].message || '',
        };
      }
      emitP({
        phase: 'done', percent: 100, installedCount: summary.installedCount, downloadedCount: summary.downloadedCount, warnings: warnings.length,
        message: isDemo ? '演示模式：已完成模拟下载' : (summary.mobile && !summary.mobile.direct ? '已下载，等待移动到游戏目录' : '下载并导入完成'),
      });
      return summary;
    }

    const api = {
      mode,
      platform: envPlatform,
      isDesktopCore,
      isMobileApp,
      version: '1.8.0',
      appInfo: async () => {
        let version = '1.4.5';
        if (androidNative && typeof androidNative.getAppVersion === 'function') {
          try { const v = String(androidNative.getAppVersion() || '').trim(); if (v) version = v; } catch (_) { /* ignore */ }
        }
        let hotfixVersion = '';
        if (androidNative && typeof androidNative.getHotfixInfo === 'function') {
          try { const info = JSON.parse(androidNative.getHotfixInfo() || '{}'); if (info && info.active) hotfixVersion = String(info.version || ''); } catch (_) { /* ignore */ }
        }
        return {
          name: '云昭·曦月', version: hotfixVersion || version, builtinVersion: version, hotfixVersion,
          platform: envPlatform, arch: 'arm64', isPackaged: isMobileApp, portable: false, dataDir: '', mode,
        };
      },
      windowAction: async () => ({ maximized: false }),
      getSettings: async () => copy(state.settings),
      updateSettings: async (patch) => {
        const safe = { ...patch };
        delete safe.accounts; delete safe.activeAccountId;
        if (safe.memory != null) safe.memory = Math.max(512, Math.min(65536, Math.round(Number(safe.memory) || 4096)));
        if (safe.width != null) safe.width = Math.max(0, Math.min(7680, Math.round(Number(safe.width) || 0)));
        if (safe.height != null) safe.height = Math.max(0, Math.min(4320, Math.round(Number(safe.height) || 0)));
        if (safe.concurrency != null) safe.concurrency = Math.max(4, Math.min(32, Math.round(Number(safe.concurrency) || 16)));
        if (safe.downloadThreads != null) safe.downloadThreads = Math.max(1, Math.min(8, Math.round(Number(safe.downloadThreads) || 4)));
        if (safe.downloadSource != null) safe.downloadSource = ['auto', 'bmclapi', 'fastmcmirror', 'official', 'custom'].includes(String(safe.downloadSource)) ? String(safe.downloadSource) : 'auto';
        if (safe.customMirrorUrl != null) {
          let v = String(safe.customMirrorUrl || '').trim().slice(0, 512);
          if (v && !/^https?:\/\//i.test(v) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `https://${v}`;
          if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) && !/^https?:\/\//i.test(v)) v = '';
          safe.customMirrorUrl = v.replace(/\/+$/, '');
        }
        if (safe.gameLanguage != null) safe.gameLanguage = String(safe.gameLanguage).toLowerCase() === 'en_us' ? 'en_us' : 'zh_cn';
        if ('updateUrl' in safe) safe.updateUrl = sanitizeUpdateUrlInput(safe.updateUrl);
        if ('autoUpdate' in safe) safe.autoUpdate = Boolean(safe.autoUpdate);
        if ('versionIsolation' in safe) safe.versionIsolation = Boolean(safe.versionIsolation);
        delete safe.versionAliases;
        state.settings = { ...state.settings, ...safe };
        save();
        return copy(state.settings);
      },
      accounts: {
        addOffline: async (name) => {
          const account = localOfflineAccount(name);
          state.settings.accounts = [account, ...state.settings.accounts.filter((a) => !(a.type === account.type && a.name === account.name))];
          state.settings.activeAccountId = account.id;
          save();
          return { account: copy(account), settings: copy(state.settings) };
        },
        remove: async (id) => {
          state.settings.accounts = state.settings.accounts.filter((a) => a.id !== id);
          if (state.settings.activeAccountId === id) state.settings.activeAccountId = state.settings.accounts[0]?.id || null;
          save();
          return { settings: copy(state.settings) };
        },
        setActive: async (id) => {
          const acc = state.settings.accounts.find((a) => a.id === id);
          if (!acc) throw new Error('账户不存在');
          state.settings.activeAccountId = id;
          save();
          return { account: copy(acc), settings: copy(state.settings) };
        },
        msStart: async () => {
          const err = new Error(isMobileApp ? '微软正版登录需在桌面端完整内核中使用；当前可添加离线账户。' : '演示模式不连接微软账户，请在桌面端使用正版登录。');
          err.code = 'DESKTOP_ONLY';
          throw err;
        },
        msPoll: async () => { throw limitedError(); },
      },
      versions: {
        manifest: (force) => getManifest(force),
        detail: async (id) => localDetail(id),
        list: async () => ({ gameDir: state.settings.gameDir, versions: copy(state.versions) }),
        install: async (versionId, includeAssets, versionName) => {
          if (isMobileApp) throw limitedError();
          return simulateInstall({ kind: 'vanilla', versionId, includeAssets, versionName });
        },
        installFabric: async (gameVersion, loaderVersion, includeAssets, versionName) => {
          if (isMobileApp) throw limitedError();
          return simulateInstall({ kind: 'fabric', gameVersion, loaderVersion, includeAssets, versionName });
        },
        installForge: async (gameVersion, loaderVersion, includeAssets, versionName) => {
          if (isMobileApp) throw limitedError();
          return simulateInstall({ kind: 'forge', gameVersion, loaderVersion, includeAssets, versionName });
        },
        rename: async (versionId, name) => {
          const clean = sanitizeAliasLabel(name);
          const aliases = { ...(state.settings.versionAliases || {}) };
          if (clean) aliases[versionId] = clean; else delete aliases[versionId];
          state.settings.versionAliases = aliases;
          const v = state.versions.find((x) => x.id === versionId);
          if (v) v.alias = clean;
          save();
          return { versionId, alias: clean, aliases: copy(aliases) };
        },
        cancelInstall: async (jobId) => {
          const job = jobs.get(jobId);
          if (!job) return { cancelled: false };
          clearInterval(job.timer);
          jobs.delete(jobId);
          emit('install-progress', { jobId, phase: 'cancelled', message: '已取消安装', done: true, cancelled: true, percent: 0 });
          return { cancelled: true };
        },
        remove: async (id) => {
          state.versions = state.versions.filter((v) => v.id !== id);
          if (state.settings.selectedVersionId === id) state.settings.selectedVersionId = state.versions[0]?.id || null;
          save();
          return { deleted: id, settings: copy(state.settings) };
        },
        openDir: async () => { throw limitedError(); },
        fabricLoaders: async (gameVersion) => {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 6000);
            const res = await fetch(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(gameVersion)}`, { signal: controller.signal });
            clearTimeout(timer);
            if (!res.ok) throw new Error('bad status');
            const data = await res.json();
            if (Array.isArray(data) && data.length) return data.map((x) => ({ version: x.loader.version, stable: Boolean(x.loader.stable), maven: x.loader.maven }));
          } catch (_) { /* fallback */ }
          return [{ version: '0.20.1', stable: true }, { version: '0.19.3', stable: true }, { version: '0.18.4', stable: true }];
        },
        forgeLoaders: async (gameVersion) => {
          const merged = new Map();
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 6000);
            const res = await fetch('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json', { signal: controller.signal, cache: 'no-store' });
            const timer2 = setTimeout(() => controller.abort(), 7000);
            const mres = await fetch('https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml', { signal: controller.signal, cache: 'no-store' });
            clearTimeout(timer); clearTimeout(timer2);
            if (res.ok) {
              const data = await res.json();
              const promos = (data && data.promos) || data || {};
              for (const [k, v] of Object.entries(promos)) {
                if (!k.startsWith(gameVersion + '-')) continue;
                const ch = k.slice(gameVersion.length + 1);
                if (ch !== 'recommended' && ch !== 'latest') continue;
                const ver = String(v);
                if (!/^\d+(?:\.\d+)+$/.test(ver)) continue;
                const cur = merged.get(ver) || { version: ver, recommended: false, latest: false };
                cur[ch] = true; merged.set(ver, cur);
              }
            }
            if (mres.ok) {
              const xml = await mres.text();
              const re = /<version>\s*([^<\s]+)\s*<\/version>/g;
              let m;
              while ((m = re.exec(xml))) {
                const raw = m[1];
                if (!raw.startsWith(gameVersion + '-')) continue;
                const ver = raw.slice(gameVersion.length + 1);
                if (!/^\d+(?:\.\d+)+$/.test(ver)) continue;
                if (!merged.has(ver)) merged.set(ver, { version: ver, recommended: false, latest: false });
              }
            }
          } catch (_) { /* fallback below */ }
          if (merged.size) {
            const rank = (v) => (v.recommended ? 0 : v.latest ? 1 : 2);
            const cmp = (a, b) => { const pa = a.split('.').map(Number); const pb = b.split('.').map(Number); for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; } return 0; };
            return { gameVersion, loaders: [...merged.values()].sort((a, b) => rank(a) - rank(b) || cmp(b.version, a.version)) };
          }
          const fb = fallbackForgeLoaders(gameVersion);
          if (!fb.length) throw new Error(`暂未找到 Minecraft ${gameVersion} 对应的 Forge 版本`);
          return { gameVersion, loaders: fb };
        },
        launch: async (versionId) => {
          if (isMobileApp) throw limitedError();
          if (running) throw new Error('已有游戏正在运行（演示）');
          running = { versionId, stopped: false };
          const emitLaunch = (data) => emit('launch-event', { versionId, ...data });
          emitLaunch({ state: 'preparing', message: '正在准备启动…', percent: 4 });
          const steps = [
            [350, 16, '检查版本文件…'],
            [750, 34, '查找 Java 25 运行时…'],
            [1150, 52, '整理运行库…'],
            [1550, 72, '校验资源索引…'],
            [1950, 92, '正在启动游戏…'],
          ];
          for (const [delay, percent, message] of steps) {
            runTimers.push(setTimeout(() => { if (!running || running.stopped) return; emitLaunch({ state: 'preparing', message, percent }); }, delay));
          }
          runTimers.push(setTimeout(() => {
            if (!running || running.stopped) return;
            emitLaunch({ state: 'running', pid: 24680, logFile: '（演示模式）无需日志文件' });
            const lines = [
              '[main/INFO]: 正在启动 Minecraft 26.4.1（演示模式）',
              '[Render thread/INFO]: Setting user: 墨客',
              '[Render thread/INFO]: Backend library: LWJGL version 3.4.3',
              '[Render thread/INFO]: Reloading ResourceManager: vanilla, Fabric',
              '[Worker-ModernFix/INFO]: Loaded 12 mods（示例数据）',
              '[Render thread/INFO]: Sound engine started',
              '[Render thread/INFO]: Created: 1024x512x4 minecraft:textures/atlas/blocks.png',
              '[Render thread/INFO]: Narrator library for x64 successfully loaded',
            ];
            lines.forEach((line, i) => {
              runTimers.push(setTimeout(() => { if (running && !running.stopped) emitLaunch({ state: 'log', lines: [{ stream: i < 2 ? 'stdout' : 'stdout', line }] }); }, i * 260));
            });
          }, 2350));
          return { started: true, pid: 24680 };
        },
        stop: async () => {
          if (!running) return { stopped: false };
          clearRun();
          const v = running.versionId;
          running.stopped = true;
          running = null;
          setTimeout(() => emit('launch-event', { state: 'exited', versionId: v, code: 0, durationMs: 6200, logFile: '' }), 60);
          return { stopped: true };
        },
        status: async () => (running ? { running: true, versionId: running.versionId, pid: 24680, startedAt: Date.now() - 3000 } : { running: false }),
      },
      java: {
        detect: async () => ({ list: isMobileApp ? [] : [
          { path: 'runtime/temurin-25/bin/java', version: '25.0.5', major: 25, vendor: 'Eclipse Temurin', arch: '64', source: 'bundled' },
          { path: 'C:/Program Files/Eclipse Adoptium/jdk-21/bin/java.exe', version: '21.0.6', major: 21, vendor: 'Eclipse Temurin', arch: '64', source: 'auto' },
          { path: 'C:/Program Files/Java/jre8/bin/java.exe', version: '1.8.0_411', major: 8, vendor: 'Oracle JDK', arch: '64', source: 'auto' },
        ] }),
      },
      content: {
        list: async (kind) => ({ kind, items: copy(state.content[kind] || []), gameDir: state.settings.gameDir }),
        importFiles: async (kind) => {
          if (isMobileApp) throw limitedError();
          const defName = { mods: '示例模组-新入卷.jar', resourcepacks: '示例资源包.zip', shaderpacks: '示例光影.zip', saves: '示例存档' }[kind] || '示例文件';
          const item = { name: defName, baseName: defName, kind, isDir: kind === 'saves', enabled: true, sizeBytes: 3145728, mtime: Date.now(), meta: kind === 'mods' ? { title: '新入卷模组', version: '1.0.0', description: '演示模式导入的示例条目', loader: 'Fabric' } : {} };
          state.content[kind] = [item, ...(state.content[kind] || [])];
          save();
          return { added: [defName], skipped: [], canceled: false };
        },
        toggle: async (kind, name) => {
          const list = state.content[kind] || [];
          const item = list.find((x) => x.name === name);
          if (!item) throw new Error('文件不存在');
          const toName = name.endsWith('.disabled') ? name.slice(0, -9) : `${name}.disabled`;
          item.name = toName;
          item.enabled = !toName.endsWith('.disabled');
          save();
          return { name: toName, enabled: item.enabled };
        },
        remove: async (kind, name) => {
          state.content[kind] = (state.content[kind] || []).filter((x) => x.name !== name);
          save();
          return { ok: true };
        },
        openDir: async () => { throw limitedError(); },
      },
      resources: {
        search: (payload) => localSearchResources(payload),
        versions: (payload) => localResourceVersions(payload),
        install: (payload) => localInstallResource(payload),
      },
      downloads: {
        probe: async () => ({ results: [], supported: false, message: isMobileApp ? '镜像测速需在电脑端完整内核中使用' : '演示模式不发起测速，请在桌面端使用' }),
      },
      runtime: {
        list: async () => {
          if (androidNative && typeof androidNative.getEngines === 'function') {
            try {
              const raw = androidNative.getEngines();
              const parsed = JSON.parse(raw || '[]');
              return { platform: 'android', supported: true, installed: Array.isArray(parsed) ? parsed : [] };
            } catch (_) {
              return { platform: 'android', supported: true, installed: [] };
            }
          }
          if (iosNative) return { platform: 'ios', supported: false, installed: [] };
          return { platform: envPlatform, supported: false, installed: [] };
        },
        open: async (pkg, versionId) => {
          if (androidNative && typeof androidNative.openEngine === 'function') {
            let ok = false;
            try { ok = Boolean(androidNative.openEngine(String(pkg), String(versionId || ''))); } catch (_) { ok = false; }
            if (ok) return { ok: true };
            throw new Error('未能打开该运行引擎，请确认已安装后重试');
          }
          const err = new Error(iosNative ? 'iOS 不支持运行本地 Java 版引擎' : '当前环境不支持打开外部运行引擎');
          err.code = 'RUNTIME_UNSUPPORTED';
          throw err;
        },
        bundledInfo: async () => {
          if (androidNative && typeof androidNative.getBundledEngineInfo === 'function') {
            try { return JSON.parse(androidNative.getBundledEngineInfo() || '{}'); } catch (_) { return {}; }
          }
          return null;
        },
        installBundled: async () => {
          if (androidNative && typeof androidNative.installBundledEngine === 'function') {
            let raw = '';
            try { raw = androidNative.installBundledEngine(); } catch (err) { throw new Error(String(err && err.message ? err.message : err)); }
            let res = {};
            try { res = JSON.parse(raw || '{}'); } catch (_) { res = {}; }
            if (res && res.ok === false) throw new Error(res.error || '无法启动内置引擎安装');
            return res || { ok: true };
          }
          const err = new Error(iosNative ? 'iOS 不支持运行本地 Java 版引擎' : '当前环境不支持安装内置引擎');
          err.code = 'RUNTIME_UNSUPPORTED';
          throw err;
        },
        importJoystick: async () => {
          if (androidNative && typeof androidNative.importJoystickLayout === 'function') {
            let raw = '';
            try { raw = androidNative.importJoystickLayout(); } catch (err) { throw new Error(String(err && err.message ? err.message : err)); }
            let res = {};
            try { res = JSON.parse(raw || '{}'); } catch (_) { res = {}; }
            if (res && res.ok === false) throw new Error(res.error || '无法打开摇杆布局导入');
            return res || { ok: true };
          }
          const err = new Error(iosNative ? 'iOS 不支持安卓运行引擎的摇杆布局' : '当前环境不支持导入摇杆布局');
          err.code = 'RUNTIME_UNSUPPORTED';
          throw err;
        },
        joystickInfo: async () => {
          if (androidNative && typeof androidNative.getJoystickInfo === 'function') {
            try { return JSON.parse(androidNative.getJoystickInfo() || '{}'); } catch (_) { return {}; }
          }
          return null;
        },
        copy: async (text) => {
          const value = String(text == null ? '' : text);
          if (androidNative && typeof androidNative.copyText === 'function') {
            try { androidNative.copyText(value); return { ok: true }; } catch (_) { /* fall through */ }
          } else if (iosNative) {
            try { iosNative.postMessage({ action: 'copyText', payload: value }); return { ok: true }; } catch (_) { /* fall through */ }
          }
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(value); return { ok: true }; }
          } catch (_) { /* ignore */ }
          return { ok: false };
        },
      },
      updates: {
        info: async () => {
          let version = '1.4.5';
          if (androidNative && typeof androidNative.getAppVersion === 'function') {
            try { version = String(androidNative.getAppVersion() || '1.4.5'); } catch (_) { /* ignore */ }
          }
          let hotfix = { version: '', active: false };
          if (androidNative && typeof androidNative.getHotfixInfo === 'function') {
            try { hotfix = JSON.parse(androidNative.getHotfixInfo() || '{}') || hotfix; } catch (_) { /* ignore */ }
          }
          return {
            currentVersion: (hotfix && hotfix.active && hotfix.version) ? hotfix.version : version,
            builtinVersion: version,
            hotfixVersion: (hotfix && hotfix.active) ? String(hotfix.version || '') : '',
            updateUrl: state.settings.updateUrl || '',
            defaultUpdateUrl: DEFAULT_UPDATE_URL,
            effectiveUpdateUrl: state.settings.updateUrl || DEFAULT_UPDATE_URL,
            autoUpdate: state.settings.autoUpdate !== false,
            hotfix,
            platform: envPlatform,
          };
        },
        check: async (updateUrl) => {
          let urlInput = updateUrl == null || String(updateUrl).trim() === '' ? (state.settings.updateUrl || '') : updateUrl;
          if (!String(urlInput || '').trim()) urlInput = DEFAULT_UPDATE_URL;
          const manifestUrl = resolveManifestUrl(urlInput);
          let version = '1.4.5';
          if (androidNative && typeof androidNative.getAppVersion === 'function') {
            try { version = String(androidNative.getAppVersion() || '1.4.5'); } catch (_) { /* ignore */ }
          }
          let hotfix = null;
          if (androidNative && typeof androidNative.getHotfixInfo === 'function') {
            try { hotfix = JSON.parse(androidNative.getHotfixInfo() || '{}'); } catch (_) { hotfix = null; }
          }
          const currentVersion = (hotfix && hotfix.active && hotfix.version) ? hotfix.version : version;
          if (!manifestUrl) return { configured: false, currentVersion, latestVersion: '', hasUpdate: false, notes: '', zipUrl: '', sha256: '', size: 0, manifestUrl: '', checkedAt: new Date().toISOString() };
          const fetchCandidates = (manifestUrl === DEFAULT_UPDATE_URL || /raw\.githubusercontent\.com\/shengtsxk\/yunzhao-xiyue\//.test(manifestUrl)) ? DEFAULT_UPDATE_CANDIDATES : [manifestUrl];
          let raw = null;
          // Android 端优先用原生 HTTP 读取清单（绕过 WebView 跨域限制与中国大陆对 raw.githubusercontent 的封锁）。
          if (androidNative && typeof androidNative.fetchText === 'function') {
            let lastErr = null;
            for (const candidate of fetchCandidates) {
              try {
                const text = String(androidNative.fetchText(candidate) || '');
                if (!text) { lastErr = new Error('空响应'); continue; }
                const parsed = JSON.parse(text);
                if (parsed && typeof parsed === 'object') { raw = parsed; break; }
                lastErr = new Error('不是合法的 JSON');
              } catch (e) { lastErr = e; }
            }
            if (!raw) throw new Error(`无法获取更新清单：${lastErr && lastErr.message ? lastErr.message : '网络不可用'}`);
          } else {
            try {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 12000);
              let res = null; let lastErr = null;
              for (const candidate of fetchCandidates) {
                try { res = await fetch(candidate, { signal: controller.signal, cache: 'no-store', headers: { Accept: 'application/json' } }); if (res.ok) break; lastErr = new Error(`HTTP ${res.status}`); } catch (e) { lastErr = e; res = null; }
              }
              clearTimeout(timer);
              if (!res || !res.ok) throw (lastErr || new Error('HTTP ' + (res ? res.status : '网络不可用')));
              raw = await res.json();
            } catch (err) {
              throw new Error(`无法获取更新清单：${err && err.message ? err.message : err}`);
            }
          }
          if (!raw || typeof raw !== 'object') throw new Error('更新清单格式不正确');
          const latestVersion = normalizeVer(raw.version || raw.latest || '');
          if (!parseVer(latestVersion)) throw new Error('更新清单缺少合法的 version 字段');
          let zipUrl = '';
          const zipRaw = raw.zipUrl || raw.zip || raw.url || raw.downloadUrl || raw.package || '';
          if (zipRaw) { try { const z = new URL(zipRaw, manifestUrl); if (/^https?:$/.test(z.protocol)) zipUrl = z.toString(); } catch (_) { /* ignore */ } }
          const sha256 = String(raw.sha256 || '').trim().toLowerCase();
          const fallbackRaw = Array.isArray(raw.zipFallbackUrls) ? raw.zipFallbackUrls : (Array.isArray(raw.fallbackUrls) ? raw.fallbackUrls : []);
          const zipFallbackUrls = [];
          for (const item of fallbackRaw) {
            try {
              const z = new URL(String(item || ''), manifestUrl);
              if (/^https?:$/.test(z.protocol) && z.toString() !== zipUrl && !zipFallbackUrls.includes(z.toString())) zipFallbackUrls.push(z.toString());
            } catch (_) { /* ignore */ }
          }
          const notes = Array.isArray(raw.notes) ? raw.notes.join('\n') : String(raw.notes || raw.changelog || raw.description || '').slice(0, 4000);
          const manifest = { version: latestVersion, notes, zipUrl, zipFallbackUrls, sha256, size: Number(raw.size) > 0 ? Number(raw.size) : 0, minVersion: normalizeVer(raw.minVersion || ''), publishedAt: raw.publishedAt || null, manifestUrl };
          return {
            configured: true, currentVersion, latestVersion, hasUpdate: compareVer(latestVersion, currentVersion) > 0,
            notes, zipUrl, sha256, size: manifest.size, manifestUrl, checkedAt: new Date().toISOString(), manifest,
            info: await api.updates.info(),
          };
        },
        apply: async (manifest) => {
          if (!manifest || !manifest.zipUrl) throw new Error('更新清单缺少更新包地址（zipUrl）');
          if (iosNative) {
            const err = new Error('iOS 端仅支持检查更新，暂不支持应用内热更新；请获取新版安装包');
            err.code = 'IOS_HOTFIX_UNSUPPORTED';
            throw err;
          }
          if (!androidNative || (typeof androidNative.applyHotfix !== 'function' && typeof androidNative.applyHotfixFromUrl !== 'function')) throw limitedError();
          const version = String(manifest.version || '');
          const sha256 = String(manifest.sha256 || '').toLowerCase();
          // 候选下载地址：清单 zipUrl + zipFallbackUrls + 针对 GitHub 的自动镜像前缀
          const candidates = [];
          const pushUrl = (u) => { const v = String(u || '').trim(); if (/^https?:\/\//.test(v) && !candidates.includes(v)) candidates.push(v); };
          pushUrl(manifest.zipUrl);
          for (const u of Array.isArray(manifest.zipFallbackUrls) ? manifest.zipFallbackUrls : []) pushUrl(u);
          if (/^https:\/\/(raw\.githubusercontent\.com|github\.com)\//i.test(manifest.zipUrl)) {
            pushUrl('https://gh-proxy.org/' + manifest.zipUrl);
            pushUrl('https://ghproxy.net/' + manifest.zipUrl);
          }
          androidPushSnapshot();
          let lastError = '';
          // 首选原生下载：流式写入文件 + SHA-256 校验 + 直接解压应用，不经过 JS 大字符串桥接，也不受 WebView CORS 限制。
          if (typeof androidNative.applyHotfixFromUrl === 'function') {
            for (let i = 0; i < candidates.length; i += 1) {
              const u = candidates[i];
              emit('updates-progress', { phase: 'download', message: i === 0 ? '下载更新包…' : `主源失败，切换备用源（${i}/${candidates.length - 1}）…`, percent: 8 + i * 10 });
              let raw = '';
              try { raw = androidNative.applyHotfixFromUrl(u, version, sha256); }
              catch (err) { lastError = String(err && err.message ? err.message : err); continue; }
              let res = {};
              try { res = JSON.parse(raw || '{}'); } catch (_) { res = {}; }
              if (res && res.ok !== false) {
                emit('updates-progress', { phase: 'done', message: '热更新已生效，正在刷新界面…', percent: 100 });
                return { version, activeVersion: version, ...(res || {}) };
              }
              lastError = (res && (res.error || res.message)) || '热更新应用失败';
            }
            throw new Error(`热更新失败：${lastError || '所有下载源均不可用'}`);
          }
          emit('updates-progress', { phase: 'download', message: '下载更新包…', percent: 8 });
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 180000);
          let buf;
          try {
            const res = await fetch(manifest.zipUrl, { signal: controller.signal, cache: 'no-store' });
            clearTimeout(timer);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            buf = await res.arrayBuffer();
          } catch (err) {
            clearTimeout(timer);
            throw new Error(`下载更新包失败：${err && err.message ? err.message : err}`);
          }
          if (buf.byteLength > 96 * 1024 * 1024) throw new Error('更新包超过大小限制（96 MB）');
          emit('updates-progress', { phase: 'extract', message: '校验并应用热更新…', percent: 72 });
          const bytes = new Uint8Array(buf);
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
          }
          const b64 = btoa(binary);
          let raw = '';
          try { raw = androidNative.applyHotfix(b64, version); } catch (err) { throw new Error(String(err && err.message ? err.message : err)); }
          let res = {};
          try { res = JSON.parse(raw || '{}'); } catch (_) { res = {}; }
          if (res && res.ok === false) throw new Error(res.error || '热更新应用失败');
          emit('updates-progress', { phase: 'done', message: '热更新已生效，正在刷新界面…', percent: 100 });
          return { version, activeVersion: version, ...(res || {}) };
        },
        restart: async () => {
          if (androidNative && typeof androidNative.reloadApp === 'function') {
            try { androidNative.reloadApp(); return { restarting: true }; } catch (_) { /* ignore */ }
          }
          return { restarting: false };
        },
        clear: async () => {
          if (androidNative && typeof androidNative.clearHotfix === 'function') {
            let raw = '';
            try { raw = androidNative.clearHotfix(); } catch (err) { throw new Error(String(err && err.message ? err.message : err)); }
            let res = {};
            try { res = JSON.parse(raw || '{}'); } catch (_) { res = {}; }
            return { ...(await api.updates.info()), hotfix: res };
          }
          return api.updates.info();
        },
      },
      isolation: {
        info: async () => ({
          enabled: Boolean(state.settings.versionIsolation),
          versionId: state.settings.selectedVersionId || '',
          gameDir: state.settings.gameDir,
          runDir: state.settings.gameDir,
          isolated: false,
          supported: false,
          note: isMobileApp ? '手机端由 Pojav 运行引擎管理版本目录；版本隔离开关仅在桌面端完整内核中生效。' : '演示模式不实际启动游戏。',
        }),
        migrate: async () => ({ versionId: state.settings.selectedVersionId || '', target: '', copied: [], supported: false }),
      },
      net: {
        info: async () => {
          if (androidNative && typeof androidNative.netInfo === 'function') {
            try {
              const o = JSON.parse(androidNative.netInfo() || '{}') || {};
              return {
                ...o,
                supported: true,
                projectUrl: o.projectUrl || TERRACOTTA_PROJECT_URL,
                attribution: o.attribution || TERRACOTTA_ATTRIBUTION,
                version: o.version || TERRACOTTA_VERSION,
              };
            } catch (err) {
              return { available: false, supported: true, reason: `读取陶瓦联机组件失败：${err && err.message ? err.message : err}`, projectUrl: TERRACOTTA_PROJECT_URL, attribution: TERRACOTTA_ATTRIBUTION, version: TERRACOTTA_VERSION };
            }
          }
          return {
            available: false,
            supported: false,
            reason: iosNative
              ? 'iOS 受系统限制暂不支持陶瓦联机（无法运行 Java 版与建立 VPN 组网）；请在电脑或安卓设备上联机。'
              : '演示模式不会真正启动陶瓦联机组件，请在桌面端或 Android 端使用。',
            projectUrl: TERRACOTTA_PROJECT_URL,
            attribution: TERRACOTTA_ATTRIBUTION,
            version: TERRACOTTA_VERSION,
          };
        },
        state: async () => {
          if (androidNative && typeof androidNative.netState === 'function') {
            try { return JSON.parse(androidNative.netState() || '{}') || { state: 'waiting', index: 0 }; } catch (err) { return { state: 'unavailable', error: String(err && err.message ? err.message : err) }; }
          }
          return { state: 'unavailable', engineRunning: false };
        },
        create: async (player, room) => {
          if (androidNative && typeof androidNative.netCreate === 'function') {
            try { return JSON.parse(androidNative.netCreate(String(player || ''), String(room || '')) || '{}') || { ok: true }; } catch (err) { throw new Error(String(err && err.message ? err.message : err)); }
          }
          throw limitedError();
        },
        join: async (room, player) => {
          if (androidNative && typeof androidNative.netJoin === 'function') {
            try { return JSON.parse(androidNative.netJoin(String(room || ''), String(player || '')) || '{}') || { ok: true }; } catch (err) { throw new Error(String(err && err.message ? err.message : err)); }
          }
          throw limitedError();
        },
        reset: async () => {
          if (androidNative && typeof androidNative.netReset === 'function') {
            try { return JSON.parse(androidNative.netReset() || '{}') || { ok: true }; } catch (err) { throw new Error(String(err && err.message ? err.message : err)); }
          }
          return { ok: true };
        },
        stop: async () => {
          if (androidNative && typeof androidNative.netStop === 'function') {
            try { return JSON.parse(androidNative.netStop() || '{}') || { ok: true }; } catch (err) { return { ok: false, error: String(err && err.message ? err.message : err) }; }
          }
          return { ok: true };
        },
        logs: async () => {
          if (androidNative && typeof androidNative.netLogs === 'function') {
            try { return JSON.parse(androidNative.netLogs() || '{}') || { text: '' }; } catch (err) { return { text: '', error: String(err && err.message ? err.message : err) }; }
          }
          return { text: '' };
        },
      },
      xiyue: (() => {
        const supportedNative = Boolean((androidNative && typeof androidNative.xiyueStatus === 'function') || iosNative);
        const unsupported = {
          installed: false,
          supported: false,
          reason: mode === 'mobile' ? '当前移动端壳层未内置曦月殿下载模块。' : '演示模式下不可安装曦月殿，请在桌面端使用。',
          pack: { version: '1.0.0', fileName: 'xiyuedian-pack-1.0.0.zip', bytes: 0, minBytes: 1073741824 },
          urls: [],
        };
        if (!supportedNative) {
          return {
            status: async () => unsupported,
            install: async () => { throw new Error(mode === 'mobile' ? '当前移动端暂不支持曦月殿内容包安装。' : '演示模式下不可安装曦月殿，请在桌面端使用。'); },
            cancel: async () => ({ cancelled: false }),
            pickZip: async () => ({ canceled: true }),
            verify: async () => ({ installed: false, ok: false, reason: '不可用' }),
            remove: async () => { throw limitedError(); },
            clearCache: async () => { throw limitedError(); },
            openDir: async () => { throw limitedError(); },
            setUrl: async () => { throw limitedError(); },
          };
        }
        const jobWaiters = new Map();
        const iosPending = new Map();
        let iosSeq = 0;
        window.inkXiyueProgress = (payload) => {
          if (!payload) return;
          try { emit('xiyue-progress', payload); } catch (err) { console.error(err); }
          const jobId = payload.jobId || '';
          const w = jobWaiters.get(jobId);
          if (!w) return;
          if (payload.phase === 'done') { jobWaiters.delete(jobId); w.resolve(payload); }
          else if (payload.phase === 'error') { jobWaiters.delete(jobId); w.reject(new Error(payload.message || '安装失败')); }
          else if (payload.phase === 'cancelled') { jobWaiters.delete(jobId); w.reject(new Error('已取消安装')); }
        };
        window.inkXiyueReply = (id, json) => {
          const fn = iosPending.get(id);
          if (!fn) return;
          iosPending.delete(id);
          let data = null;
          try { data = typeof json === 'string' ? JSON.parse(json || '{}') : (json || {}); } catch (err) { data = { error: String(err && err.message ? err.message : err) }; }
          fn(data);
        };
        const parse = (raw) => {
          try { return typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {}); } catch (err) { return { error: String(err && err.message ? err.message : err) }; }
        };
        const androidCall = (method, args) => {
          try { return parse(androidNative[method].apply(androidNative, args || [])); } catch (err) { return { error: String(err && err.message ? err.message : err) }; }
        };
        const iosCall = (action, payload) => new Promise((resolve) => {
          const id = `xyreq-${++iosSeq}-${Date.now()}`;
          iosPending.set(id, resolve);
          nativePost(`xiyue:${action}`, Object.assign({ id }, payload || {}));
          setTimeout(() => { if (iosPending.has(id)) { iosPending.delete(id); resolve({ error: '曦月殿操作超时' }); } }, 30000);
        });
        const hasA = (m) => Boolean(androidNative && typeof androidNative[m] === 'function');
        const call = (action, payload, androidMethod, androidArgs) => {
          if (hasA(androidMethod)) return Promise.resolve(androidCall(androidMethod, androidArgs));
          return iosCall(action, payload);
        };
        return {
          status: async () => {
            if (hasA('xiyueStatus')) return androidCall('xiyueStatus');
            return await iosCall('status', {});
          },
          install: async (payload) => {
            const jobId = (payload && payload.jobId) || `xy-${Date.now().toString(36)}`;
            const url = (payload && payload.url) || '';
            const wait = new Promise((resolve, reject) => {
              jobWaiters.set(jobId, { resolve, reject });
              setTimeout(() => {
                if (jobWaiters.has(jobId)) { jobWaiters.delete(jobId); reject(new Error('安装超时，请检查网络后重试')); }
              }, 60 * 60 * 1000);
            });
            let started;
            if (hasA('xiyueInstall')) started = androidCall('xiyueInstall', [jobId, url]);
            else started = await iosCall('install', { jobId, url });
            if (!started || started.error || started.started === false) {
              jobWaiters.delete(jobId);
              throw new Error((started && (started.error || started.message)) || '无法开始安装曦月殿');
            }
            await wait;
            if (hasA('xiyueStatus')) return androidCall('xiyueStatus');
            return await iosCall('status', {});
          },
          cancel: async (jobId) => {
            if (hasA('xiyueCancel')) return androidCall('xiyueCancel', [jobId || '']);
            return await iosCall('cancel', { jobId: jobId || '' });
          },
          pickZip: async () => { throw new Error('手机端请直接点击「下载曦月殿」，支持断点续传'); },
          verify: async () => {
            const r = hasA('xiyueVerify') ? androidCall('xiyueVerify') : await iosCall('verify', {});
            if (r && r.error) throw new Error(r.error);
            return r;
          },
          remove: async (keepCache = true) => {
            const r = hasA('xiyueRemove') ? androidCall('xiyueRemove', [Boolean(keepCache)]) : await iosCall('remove', { keepCache: Boolean(keepCache) });
            if (r && r.error) throw new Error(r.error);
            return r;
          },
          clearCache: async () => {
            const r = hasA('xiyueClearCache') ? androidCall('xiyueClearCache') : await iosCall('clearCache', {});
            if (r && r.error) throw new Error(r.error);
            return r;
          },
          openDir: async () => {
            if (hasA('xiyueOpenDir')) { androidNative.xiyueOpenDir(); return { ok: true }; }
            const r = await iosCall('openDir', {});
            if (r && r.error) throw new Error(r.error);
            return r || { ok: true };
          },
          setUrl: async (url) => {
            const r = hasA('xiyueSetUrl') ? androidCall('xiyueSetUrl', [url || '']) : await iosCall('setUrl', { url: url || '' });
            if (r && r.error) throw new Error(r.error);
            return r;
          },
        };
      })(),
      music: (function () {
        const hasNativeFetch = androidNative && typeof androidNative.musicFetch === 'function';
        const hasNativeResolve = androidNative && typeof androidNative.musicResolve === 'function';
        const proxy = (url) => {
          if (androidNative && typeof androidNative.musicProxyUrl === 'function' && url) {
            try { const p = androidNative.musicProxyUrl(String(url)); if (p) return String(p); } catch (_) { /* ignore */ }
          }
          return url;
        };
        const api = {
          api: async (url) => {
            if (hasNativeFetch) {
              let raw = '';
              try { raw = androidNative.musicFetch(String(url)); } catch (err) { throw new Error(err && err.message ? err.message : '音乐接口请求失败'); }
              let parsed = {};
              try { parsed = JSON.parse(raw || '{}'); } catch (err) { throw new Error('音乐接口返回异常'); }
              if (parsed && parsed.error) throw new Error(String(parsed.error));
              return parsed;
            }
            const res = await fetch(url, { headers: { Accept: 'application/json, text/plain, */*' } });
            const text = await res.text();
            if (!res.ok) throw new Error('音乐接口返回 ' + res.status);
            try { return JSON.parse(text); } catch (err) { throw new Error('音乐接口返回异常'); }
          },
          proxy,
        };
        if (hasNativeResolve) {
          api.resolve = async (id) => {
            let raw = '';
            try { raw = androidNative.musicResolve(String(id)); } catch (err) { return {}; }
            let r = {};
            try { r = JSON.parse(raw || '{}'); } catch (err) { r = {}; }
            if (r && r.error) throw new Error(String(r.error));
            if (r && r.playable === false) return { playable: false };
            if (r && r.url) return { playUrl: proxy(String(r.url)) };
            return r || {};
          };
        }
        if (androidNative && typeof androidNative.musicDownload === 'function') {
          api.download = async (song) => {
            const payload = song || {};
            let raw = '';
            try {
              raw = androidNative.musicDownload(String(payload.id == null ? '' : payload.id), String(payload.name || ''), String(payload.artist || ''));
            } catch (err) {
              throw new Error(err && err.message ? err.message : '音乐下载失败');
            }
            let r = {};
            try { r = JSON.parse(raw || '{}'); } catch (err) { r = {}; }
            if (r && r.error) throw new Error(String(r.error));
            if (r && r.ok === false) throw new Error(r.error || '音乐下载失败');
            return r || { ok: false, error: '音乐下载失败' };
          };
        }
        return api;
      })(),
      sheet: {
        fetch: async (url, opts) => {
          const binary = !!(opts && opts.binary);
          if (androidNative && typeof androidNative.sheetFetch === 'function') {
            let raw = '';
            try { raw = androidNative.sheetFetch(String(url), binary); } catch (err) { throw new Error(err && err.message ? err.message : '曲谱请求失败'); }
            let parsed = {};
            try { parsed = JSON.parse(raw || '{}'); } catch (err) { throw new Error('曲谱接口返回异常'); }
            if (parsed && parsed.error) throw new Error(String(parsed.error));
            return parsed;
          }
          if (iosNative) {
            const r = await iosCall('sheetFetch', { url: String(url), binary });
            if (r && r.error) throw new Error(String(r.error));
            return r || { error: '曲谱接口未响应' };
          }
          try {
            const res = await fetch(url, { headers: binary ? {} : { Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' } });
            if (!res.ok) throw new Error('曲谱网站返回 ' + res.status);
            const contentType = res.headers.get('content-type') || '';
            if (binary) {
              const ab = await res.arrayBuffer();
              const bytes = new Uint8Array(ab); let bin = '';
              for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
              return { ok: true, url: res.url || url, contentType, base64: btoa(bin) };
            }
            const text = await res.text();
            return { ok: true, url: res.url || url, contentType, text };
          } catch (err) {
            throw new Error((err && err.message) || '当前平台不支持在线搜谱');
          }
        },
      },
      openGameDir: async () => { throw limitedError(); },
      selectDirectory: async () => { throw limitedError(); },
      selectJava: async () => { throw limitedError(); },
      openExternal: async (url) => {
        if (androidNative || iosNative) nativePost('openExternal', url);
        else window.open(url, '_blank', 'noopener');
        return { ok: true };
      },
      on,
      haptic(ms = 12) {
        if (androidNative || iosNative) nativePost('vibrate', ms);
      },
      nativePost,
    };
    return api;
  }

  const api = isElectron ? createDesktopAdapter() : createLocalAdapter();
  api.isElectron = isElectron;
  window.InkAPI = api;
})();