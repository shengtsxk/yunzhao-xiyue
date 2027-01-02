/* 云昭·曦月 · 界面逻辑 */
(function () {
  'use strict';

  // 渠道（体验服 / 正式版）：体验服不检查更新、不推送更新图标、不自动热更新
  const CHANNEL = window.YUNZHAO_CHANNEL || { trial: false, label: '', updatesEnabled: true };
  const IS_TRIAL = Boolean(CHANNEL.trial) || CHANNEL.updatesEnabled === false;
  const CHANNEL_LABEL = CHANNEL.label || '体验服';

  const api = window.InkAPI;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const viewEl = $('#view');
  const mainEl = $('#main');
  const modalRoot = $('#modal-root');

  const ROUTES = {
    home: { title: '挥毫', mh: '挥毫 · 启动' },
    versions: { title: '藏卷', mh: '藏卷 · 版本' },
    download: { title: '寻源', mh: '寻源 · 下载' },
    content: { title: '百宝', mh: '百宝 · 内容' },
    multiplayer: { title: '联机', mh: '联机 · 陶瓦' },
    gaoshan: { title: '高山流水', mh: '高山流水 · 琴瑟乐厅' },
    xiyuedian: { title: '曦月殿', mh: '曦月殿 · 中国古代模拟器' },
    settings: { title: '案头', mh: '案头 · 设置' },
  };
  const TYPE_LABEL = { release: '正式版', snapshot: '快照', old_beta: '远古 Beta', old_alpha: '远古 Alpha' };
  const LOADER_SEAL = { 'Fabric': '织', 'Forge': '炉', 'NeoForge': '新', 'Quilt': '衾', '原版': '原' };
  const RES_LOADER_LABELS = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' };
  const RES_SORT_LABELS = { relevance: '相关度', downloads: '下载最多', follows: '收藏最多', newest: '最新发布', updated: '最近更新' };
  const RES_PROJECT_TYPES = { mods: 'mod', resourcepacks: 'resourcepack', shaderpacks: 'shader' };
  const DOWNLOAD_SOURCE_LABELS = {
    auto: '智能 · 国内镜像优先',
    bmclapi: 'BMCLAPI 镜像',
    fastmcmirror: 'FastMCMirror 镜像',
    official: 'Mojang 官方源',
    custom: '自定义镜像',
  };
  const MOBILE_ENGINES = [
    {
      pkg: 'net.kdt.pojavlaunch.debug',
      aliases: ['net.kdt.pojavlaunch'],
      name: 'PojavLauncher',
      desc: '内置离线安装包（约 147 MB），无需联网另找引擎；安装后由它承担 Java 运行时与 OpenGL 转译。',
      downloadUrl: 'https://github.com/PojavLauncherTeam/PojavLauncher/releases/latest/download/PojavLauncher.apk',
      downloadLabel: '下载 PojavLauncher APK',
      bundled: true,
    },
    {
      pkg: 'com.tungsten.fclauncher',
      aliases: ['com.tungsten.fcl'],
      name: 'Fold Craft Launcher (FCL)',
      desc: '界面现代、国内下载方便的 Java 版安卓启动器，内置运行环境与版本管理。',
      downloadUrl: 'https://fcl.miawa.cn/download',
      downloadLabel: '打开 FCL 下载页',
    },
  ];

  const state = {
    ready: false,
    route: 'home',
    appInfo: null,
    settings: null,
    manifest: null,
    manifestLoading: false,
    manifestError: null,
    installed: [],
    installedLoading: true,
    installedError: null,
    contentStats: { mods: 0, saves: 0 },
    verFilter: 'all',
    verSearch: '',
    dl: {
      tab: 'vanilla',
      filter: 'release',
      search: '',
      selectedId: null,
      detailCache: new Map(),
      detailLoading: new Set(),
      limit: 40,
      includeAssets: true,
      listScroll: 0,
      versionName: '',
    },
    fabric: {
      gameVersion: null,
      loaders: [],
      loader: null,
      loading: false,
      error: null,
      cache: new Map(),
      versionName: '',
    },
    forge: {
      gameVersion: null,
      loaders: [],
      loader: null,
      loading: false,
      error: null,
      cache: new Map(),
      versionName: '',
    },
    contentKind: 'mods',
    contentItems: [],
    contentCache: new Map(),
    contentLoading: false,
    contentError: null,
    contentView: 'installed',
    res: {
      kind: 'mods',
      query: '',
      gameVersion: '',
      loader: 'fabric',
      sort: 'relevance',
      offset: 0,
      limit: 12,
      loading: false,
      error: null,
      data: null,
      searched: false,
      reqSeq: 0,
      inited: false,
      installs: {},
      pending: {},
      versions: { projectId: '', title: '', loading: false, error: null, list: [] },
    },
    javaList: [],
    javaLoading: false,
    mirrorProbe: null,
    mirrorProbing: false,
    mobileEngines: [],
    mobileEnginesLoading: false,
    mobileBundled: null,
    joystickInfo: null,
    mobileBusy: '',
    mobileInstallMsg: '',
    mobileAutoVersion: '',
    updates: { info: null, checking: false, result: null, error: null, applying: false, progress: null, autoRunning: false, autoError: '', restartReady: '' },
    versionsMeta: null,
    net: { info: null, loadingInfo: false, error: '', player: '', roomInput: '', busy: '', state: null, lastKey: '', pollTimer: null, logsText: '', logsOpen: false, started: false, pendingRoom: '' },
    install: null,
    launch: { state: 'idle', versionId: null, message: '', percent: 0, logs: [], error: null, pid: null, showLog: false, exit: null, logFile: null },
    modal: null,
    ms: { phase: 'idle', clientId: '', device: null, error: null, timer: null, interval: 5 },
    lastRenderedRoute: null,
  };

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function icon(name, cls = '') {
    return `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }
  function vAlias(v) {
    if (!v) return '';
    return v.alias || (state.settings && state.settings.versionAliases && state.settings.versionAliases[v.id]) || '';
  }
  function vTitle(v) {
    return v ? (vAlias(v) || v.id) : '';
  }
  function versionTitleById(id) {
    const v = state.installed.find((x) => x.id === id);
    return vTitle(v) || id;
  }
  function fmtBytes(n) {
    const num = Number(n) || 0;
    if (num < 1024) return `${num} B`;
    if (num < 1048576) return `${(num / 1024).toFixed(num < 10240 ? 1 : 0)} KB`;
    if (num < 1073741824) return `${(num / 1048576).toFixed(num < 10485760 ? 1 : 0)} MB`;
    return `${(num / 1073741824).toFixed(2)} GB`;
  }
  function fmtCount(n) {
    const num = Number(n) || 0;
    if (num >= 100000000) return `${(num / 100000000).toFixed(1)} 亿`;
    if (num >= 10000) return `${(num / 10000).toFixed(num >= 100000 ? 0 : 1)} 万`;
    return String(num);
  }
  function fmtDate(iso, fallback = '未知') {
    if (!iso) return fallback;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return fallback;
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function fmtDateShort(iso) {
    if (!iso) return '未知日期';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '未知日期';
    return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  }
  function typeClass(type) {
    if (type === 'release') return 'release';
    if (type === 'snapshot') return 'snapshot';
    return 'old';
  }
  function typeLabel(type) {
    return TYPE_LABEL[type] || '远古版';
  }
  function loaderBadgeClass(loader) {
    const l = String(loader || '').toLowerCase();
    if (l.includes('fabric')) return 'fabric';
    if (l.includes('forge')) return 'forge';
    return 'old';
  }
  function sealChar(version) {
    const loader = version.loader || '原版';
    if (LOADER_SEAL[loader]) return LOADER_SEAL[loader];
    if (version.type === 'snapshot') return '影';
    return '原';
  }
  function accountOf(settings = state.settings) {
    if (!settings || !settings.accounts || !settings.accounts.length) return null;
    return settings.accounts.find((a) => a.id === settings.activeAccountId) || settings.accounts[0];
  }
  function firstChar(name) {
    const s = String(name || '客').trim();
    return s ? Array.from(s)[0].toUpperCase() : '客';
  }
  function selectedVersion() {
    if (!state.installed.length) return null;
    return state.installed.find((v) => v.id === state.settings.selectedVersionId) || state.installed[0];
  }
  function isCoreLike() {
    return api.isDesktopCore || api.mode === 'demo';
  }
  function titleOfPage(status) {
    const a = accountOf();
    return { a, status };
  }
  function formatMemory(mb) {
    if (mb >= 1024) {
      const gb = mb / 1024;
      return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
    }
    return `${mb} MB`;
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (_) { /* ignore */ }
    ta.remove();
  }

  function toast(message, type = 'info') {
    const root = $('#toasts');
    const el = document.createElement('div');
    el.className = `toast${type === 'error' ? ' error' : ''}`;
    el.innerHTML = `${icon(type === 'error' ? 'info' : 'check')}<span>${esc(message)}</span>`;
    root.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 280);
    }, 2700);
  }
  // 供同页独立模块（如高山流水）复用统一的提示条与路由跳转
  window.InkToast = toast;
  window.InkNavigate = navigate;

  function applyTheme() {
    if (!state.settings) return;
    const theme = state.settings.theme === 'night' ? 'night' : 'paper';
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.motion = state.settings.reduceMotion ? 'off' : 'on';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'night' ? '#101317' : '#f3eee2');
  }

  // -------------------------------------------------------------------------
  // Chrome (sidebar / titlebar / mobile header)
  // -------------------------------------------------------------------------
  function chromeStatus() {
    if (state.launch.state === 'preparing' || state.launch.state === 'running') {
      const pct = state.launch.state === 'preparing' ? ` ${Math.round(state.launch.percent || 0)}%` : '';
      const text = state.launch.state === 'running' ? `游戏运行中 · ${state.launch.versionId || ''}` : `正在研墨${pct}`;
      return { text, cls: 'busy' };
    }
    if (state.install && !state.install.done) {
      return { text: `安装 ${state.install.versionId || ''} · ${Math.round(state.install.percent || 0)}%`, cls: 'busy' };
    }
    if (api.isDesktopCore) return { text: '桌面内核 · 已就绪', cls: '' };
    if (api.mode === 'mobile') return { text: '移动端 · 内置引擎', cls: 'jade' };
    return { text: '演示模式 · 示例数据', cls: 'warn' };
  }

  function renderChrome() {
    if (!state.settings) return;
    applyTheme();
    const route = ROUTES[state.route] || ROUTES.home;
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.route === state.route));
    $$('.mnav-item').forEach((b) => b.classList.toggle('active', b.dataset.route === state.route));
    const tp = $('#titlebar-page');
    if (tp) tp.textContent = route.title;
    const mp = $('#mh-page');
    if (mp) mp.textContent = route.mh;
    const st = chromeStatus();
    const dot = $('#titlebar-status .status-dot');
    if (dot) dot.className = `status-dot ${st.cls}`;
    const stText = $('#titlebar-status-text');
    if (stText) stText.textContent = st.text;
    const a = accountOf();
    const name = a ? a.name : '未登录';
    const typeText = a ? (a.type === 'microsoft' ? '微软正版账户' : '离线账户') : '尚未选择账户';
    const sideName = $('#side-account-name');
    if (sideName) sideName.textContent = name;
    const sideType = $('#side-account-type');
    if (sideType) sideType.textContent = typeText;
    const sideAvatar = $('#side-avatar');
    if (sideAvatar) sideAvatar.textContent = firstChar(name);
    const mhAvatar = $('#mh-avatar');
    if (mhAvatar) mhAvatar.textContent = firstChar(name);
    const chip = $('#mh-mode-chip');
    if (chip) {
      chip.textContent = api.isDesktopCore ? '完整内核' : api.mode === 'mobile' ? '内置引擎' : '演示模式';
      chip.className = `mh-chip${api.isDesktopCore ? ' desktop' : ''}`;
    }
    document.title = `云昭·曦月 · ${route.mh}`;
    renderUpdateBadge();
  }

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------
  async function refreshInstalled() {
    state.installedLoading = true;
    try {
      const res = await api.versions.list();
      state.versionsMeta = {
        versionIsolation: Boolean(res.versionIsolation),
        effectiveGameDir: res.effectiveGameDir || res.gameDir || '',
        gameDir: res.gameDir || '',
      };
      if (res.aliases && state.settings) state.settings.versionAliases = res.aliases;
      state.installed = (res.versions || []).map((v) => ({
        ...v,
        alias: v.alias || (state.settings?.versionAliases?.[v.id]) || '',
      }));
      state.installedError = null;
      if (state.installed.length) {
        const sel = state.installed.find((v) => v.id === state.settings.selectedVersionId);
        if (!sel) {
          state.settings.selectedVersionId = state.installed[0].id;
          api.updateSettings({ selectedVersionId: state.installed[0].id }).catch(() => {});
        }
      }
    } catch (err) {
      state.installedError = err.message || String(err);
    } finally {
      state.installedLoading = false;
    }
  }

  async function loadStats() {
    if (api.mode === 'mobile') return;
    try {
      const [mods, saves] = await Promise.all([api.content.list('mods'), api.content.list('saves')]);
      state.contentStats = { mods: (mods.items || []).length, saves: (saves.items || []).length };
      state.contentCache.set('mods', mods.items || []);
      state.contentCache.set('saves', saves.items || []);
    } catch (_) { /* ignore */ }
  }

  async function ensureManifest(force = false) {
    if (state.manifestLoading) return;
    if (state.manifest && !force) return;
    state.manifestLoading = true;
    state.manifestError = null;
    if (state.route === 'home') patchHomeNews();
    if (state.route === 'download') patchDlList();
    try {
      const m = await api.versions.manifest(force);
      state.manifest = { latest: m.latest, versions: m.versions || [], cached: m.cached, offline: m.offline, fetchedAt: m.fetchedAt };
      if (m.offline) state.manifestError = '网络不可用，当前展示内置版本清单快照。';
      if (!state.dl.selectedId) {
        const first = defaultVanillaId();
        state.dl.selectedId = first;
        if (first) ensureDetail(first);
      }
      if (state.fabric.gameVersion == null) {
        state.fabric.gameVersion = m.latest?.release || state.installed[0]?.id || null;
      }
    } catch (err) {
      state.manifestError = err.message || String(err);
    } finally {
      state.manifestLoading = false;
    }
    if (state.route === 'home') patchHomeNews();
    if (state.route === 'download') {
      if (state.dl.tab === 'vanilla') {
        patchDlList();
        patchDlDetail();
        if (state.dl.selectedId && !state.manifestError) ensureDetail(state.dl.selectedId);
      } else {
        ensureFabricLoaders();
        render({ preserveScroll: true });
      }
    }
  }

  function defaultVanillaId() {
    const m = state.manifest;
    if (!m || !m.versions) return null;
    return (m.latest && m.latest.release) || (m.versions.find((v) => v.type === 'release') || m.versions[0] || {}).id || null;
  }

  async function ensureDetail(id) {
    if (!id) return;
    const cached = state.dl.detailCache.get(id);
    if (cached && cached.data) return;
    if (state.dl.detailLoading.has(id)) return;
    state.dl.detailLoading.add(id);
    try {
      const data = await api.versions.detail(id);
      state.dl.detailCache.set(id, { data });
    } catch (err) {
      state.dl.detailCache.set(id, { error: err.message || String(err) });
    } finally {
      state.dl.detailLoading.delete(id);
    }
    if (state.route === 'download' && state.dl.tab === 'vanilla' && state.dl.selectedId === id) {
      patchDlDetail();
    }
  }

  async function ensureJavaList() {
    if (state.javaLoading) return;
    state.javaLoading = true;
    try {
      const res = await api.java.detect();
      state.javaList = res.list || [];
    } catch (err) {
      state.javaList = [];
    } finally {
      state.javaLoading = false;
    }
    const el = $('#java-list');
    if (el) el.innerHTML = javaListHtml();
  }

  // -------------------------------------------------------------------------
  // Home
  // -------------------------------------------------------------------------
  function greetingText() {
    const h = new Date().getHours();
    if (h < 5) return '夜深了';
    if (h < 11) return '早上好';
    if (h < 13) return '午安';
    if (h < 18) return '下午好';
    return '晚上好';
  }
  function todayText() {
    const d = new Date();
    const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${week}`;
  }

  function homeHeroVersion() {
    const sel = selectedVersion();
    if (sel) {
      return {
        installed: true,
        version: sel,
        id: sel.id,
        title: vTitle(sel),
        type: sel.type || 'release',
        loader: sel.loader || '原版',
        desc: sel.loader === 'Fabric'
          ? '以 Fabric 为骨，模组为翼。轻装启程，去往属于自己的山河。'
          : (sel.loader === 'Forge' || sel.loader === 'NeoForge')
            ? '炉火已燃，模组已备。启程去看看新的天地。'
            : '原汁原味的方块世界，山高水长，慢慢走。',
        javaMajor: sel.javaMajor || null,
      };
    }
    const latest = state.manifest?.latest?.release || (state.manifest?.versions || []).find((v) => v.type === 'release')?.id || '26.4.1';
    return {
      installed: false,
      version: null,
      id: latest,
      title: latest,
      type: 'release',
      loader: '未安装',
      desc: '藏卷阁尚空。先去寻源阁请一卷回来，再落墨启程。',
      javaMajor: null,
    };
  }

  function homeNewsHtml() {
    const releases = state.manifest ? state.manifest.versions.filter((v) => v.type === 'release').slice(0, 3) : [];
    if (!releases.length) {
      return `<li class="news-item" style="cursor:default"><div class="news-item-info"><b>${state.manifestLoading ? '正在取回版本速递…' : '暂未取回版本速递'}</b><em>${state.manifestLoading ? '请稍候' : '打开寻源阁重试'}</em></div></li>`;
    }
    return releases.map((v) => `
      <li><button class="news-item" data-action="open-news" data-id="${esc(v.id)}">
        <span class="news-item-id">${esc(v.id)}</span>
        <span class="news-item-info"><b>Minecraft Java 正式版</b><em>${fmtDateShort(v.releaseTime)} · 点此查看</em></span>
        <span class="news-item-go">${icon('right')}</span>
      </button></li>`).join('');
  }

  function launchPanelHtml() {
    const l = state.launch;
    if (!l || l.state === 'idle') return '';
    const acc = accountOf();
    const logsHtml = l.showLog || l.state === 'error' || l.state === 'crashed'
      ? `<div class="launch-log" id="launch-log">${(l.logs.length ? l.logs.slice(-60) : [{ line: l.state === 'running' ? '游戏已启动，等待日志输出…' : (l.message || '等待启动…') }]).map((x) => `<div>${esc(x.line)}</div>`).join('')}${l.state === 'error' && l.error ? `<div style="color:var(--accent)">${esc(l.error)}</div>` : ''}${l.state === 'crashed' && l.exit ? `<div style="color:var(--accent)">进程退出 code=${esc(l.exit.code)}，可打开日志查看详情</div>` : ''}</div>`
      : '';
    if (l.state === 'preparing') {
      const pct = Math.max(0, Math.min(100, Math.round(l.percent || 0)));
      return `
        <div class="launch-panel-head">
          <div class="launch-panel-title">${icon('pen')}<span>${esc(l.message || '正在准备启动…')}</span></div>
          <div class="launch-panel-actions"><span class="num" style="font-size:20px;font-weight:600">${pct}%</span></div>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        ${logsHtml}`;
    }
    if (l.state === 'running') {
      return `
        <div class="launch-panel-head">
          <div class="launch-panel-title">${icon('gamepad')}<span>游戏运行中 · ${esc(l.versionId || '')}${acc ? ' · ' + esc(acc.name) : ''}</span></div>
          <div class="launch-panel-actions">
            <button class="btn btn-sm btn-ghost" data-action="toggle-log">${icon('scroll')}${l.showLog ? '收起日志' : '查看日志'}</button>
            <button class="btn btn-sm btn-danger" data-action="stop-launch">${icon('stop')}关闭游戏</button>
          </div>
        </div>
        ${logsHtml}`;
    }
    if (l.state === 'exited') {
      const secs = l.exit?.durationMs ? Math.max(1, Math.round(l.exit.durationMs / 1000)) : null;
      return `
        <div class="launch-panel-head">
          <div class="launch-panel-title">${icon('check-circle')}<span>已归卷 · ${esc(l.versionId || '')} 正常退出${secs ? `（历时 ${secs} 秒）` : ''}</span></div>
          <div class="launch-panel-actions"><button class="btn btn-sm btn-ghost" data-action="dismiss-launch">${icon('x')}收起</button></div>
        </div>`;
    }
    if (l.state === 'crashed') {
      return `
        <div class="launch-panel-head">
          <div class="launch-panel-title">${icon('info')}<span>游戏异常退出（code ${esc(l.exit?.code ?? '未知')}）</span></div>
          <div class="launch-panel-actions">
            <button class="btn btn-sm btn-ghost" data-action="toggle-log">${icon('scroll')}${l.showLog ? '收起日志' : '查看日志'}</button>
            <button class="btn btn-sm btn-ghost" data-action="dismiss-launch">收起</button>
          </div>
        </div>
        ${logsHtml}`;
    }
    if (l.state === 'error') {
      const missing = l.missing && l.missing.length ? `<div class="launch-log">${l.missing.map((m) => `<div>缺失：${esc(m)}</div>`).join('')}</div>` : '';
      return `
        <div class="launch-panel-head">
          <div class="launch-panel-title">${icon('info')}<span style="color:var(--accent)">${esc(l.error || l.message || '启动失败')}</span></div>
          <div class="launch-panel-actions"><button class="btn btn-sm btn-ghost" data-action="dismiss-launch">${icon('x')}收起</button></div>
        </div>
        ${missing}${logsHtml}`;
    }
    return '';
  }

  function downloadSourceLabel(value) {
    return DOWNLOAD_SOURCE_LABELS[value] || DOWNLOAD_SOURCE_LABELS.auto;
  }

  function downloadSourceHint(settings) {
    switch (settings.downloadSource) {
      case 'bmclapi': return '优先走 BMCLAPI 镜像，失败自动回退 Mojang 官方源。';
      case 'fastmcmirror': return '优先走 FastMCMirror 镜像，失败自动回退 Mojang 官方源。';
      case 'official': return '始终使用 Mojang 官方源（速度取决于本地国际网络）。';
      case 'custom': return '填写 BMCLAPI 兼容的镜像根地址，失败自动回退 Mojang 官方源。';
      case 'auto':
      default: return '默认：BMCLAPI → FastMCMirror → Mojang 官方源；自动跳过不可用镜像并回退官方。';
    }
  }

  function engineDefsWithState() {
    return MOBILE_ENGINES.map((def) => {
      const pkgs = [def.pkg, ...(def.aliases || [])];
      const hit = (state.mobileEngines || []).find((e) => pkgs.includes(e.pkg || e.packageName));
      return { ...def, installed: Boolean(hit), installedPkg: hit ? (hit.pkg || hit.packageName) : '', version: hit?.version || '' };
    });
  }

  async function refreshMobileEngines(opts = {}) {
    if (!api.isMobileApp) return;
    state.mobileEnginesLoading = true;
    try {
      const [res, bundled, joy] = await Promise.all([
        api.runtime?.list?.().catch(() => ({})),
        api.runtime?.bundledInfo?.().catch(() => null),
        api.runtime?.joystickInfo?.().catch(() => null),
      ]);
      state.mobileEngines = Array.isArray(res?.installed) ? res.installed : [];
      if (bundled && typeof bundled === 'object') state.mobileBundled = bundled;
      if (joy && typeof joy === 'object' && Object.keys(joy).length) state.joystickInfo = joy;
    } catch (_) {
      state.mobileEngines = [];
    }
    state.mobileEnginesLoading = false;
    if (opts.rerender) {
      if (state.modal && state.modal.type === 'mobile') renderModal();
      if (state.route === 'home') render({ preserveScroll: true });
    }
  }

  function pickInstalledMobileEngine() {
    const installed = state.mobileEngines || [];
    const pkgOf = (e) => e.pkg || e.packageName;
    return installed.find((e) => pkgOf(e) === 'net.kdt.pojavlaunch.debug')
      || installed.find((e) => pkgOf(e) === 'net.kdt.pojavlaunch')
      || installed.find((e) => pkgOf(e) === 'com.tungsten.fclauncher')
      || installed.find((e) => pkgOf(e) === 'com.tungsten.fcl')
      || installed[0] || null;
  }

  function engineDisplayName(pkg, fallback) {
    const p = String(pkg || '');
    if (p === 'net.kdt.pojavlaunch' || p === 'net.kdt.pojavlaunch.debug') return 'PojavLauncher';
    return fallback || '运行引擎';
  }

  async function openMobileEngineDirect(engine, versionId) {
    const pkg = engine.pkg || engine.packageName;
    await api.runtime.open(pkg, versionId || '');
    const label = engineDisplayName(pkg, engine.name);
    state.mobileInstallMsg = versionId ? `已自动打开 ${label}（带入版本 ${versionId}）` : `已自动打开 ${label}`;
    toast(versionId ? `已自动打开 ${label}（版本 ${versionId}）` : `已自动打开 ${label}`);
  }

  // 手机端：点「启动」不再只弹引擎选择页，优先自动打开已安装的引擎（Pojav 优先，其次 FCL）；
  // 未安装时自动拉起内置 PojavLauncher 安装，装好返回云昭后自动继续打开引擎。
  async function autoOpenMobileEngine(versionId) {
    if (state.mobileBusy) return false;
    await refreshMobileEngines();
    const engine = pickInstalledMobileEngine();
    if (engine) {
      state.mobileAutoVersion = '';
      try {
        await openMobileEngineDirect(engine, versionId);
        if (state.modal && state.modal.type === 'mobile') closeModal();
        return true;
      } catch (err) {
        state.mobileInstallMsg = err.message || '未能自动打开运行引擎，请重试或重新安装引擎';
        toast(state.mobileInstallMsg, 'error');
        openModal({ type: 'mobile', versionId });
        return false;
      }
    }
    state.mobileAutoVersion = versionId || '';
    state.mobileInstallMsg = '未检测到运行引擎，正在自动打开内置 PojavLauncher 安装…';
    openModal({ type: 'mobile', versionId });
    renderModal();
    await installBundledEngine();
    return false;
  }

  function armMobileAutoOpen(versionId) {
    if (!state.mobileAutoVersion) {
      state.mobileAutoVersion = versionId || state.dl.selectedId || state.manifest?.latest?.release || (typeof homeHeroVersion === 'function' ? homeHeroVersion().id : '') || '';
    }
  }

  async function resumePendingMobileAutoOpen() {
    if (!api.isMobileApp || !state.mobileAutoVersion || state.mobileBusy) return false;
    const versionId = state.mobileAutoVersion;
    await refreshMobileEngines();
    const engine = pickInstalledMobileEngine();
    if (!engine) return false;
    state.mobileAutoVersion = '';
    try {
      if (state.modal && state.modal.type === 'mobile') closeModal();
      await openMobileEngineDirect(engine, versionId);
      return true;
    } catch (err) {
      state.mobileInstallMsg = err.message || '未能自动打开运行引擎';
      toast(state.mobileInstallMsg, 'error');
      return false;
    }
  }

  async function installBundledEngine() {
    if (state.mobileBusy) return;
    state.mobileBusy = 'install';
    state.mobileInstallMsg = '';
    if (state.modal && state.modal.type === 'mobile') renderModal();
    try {
      const res = await api.runtime.installBundled();
      state.mobileBusy = '';
      state.mobileInstallMsg = (res && res.message) || '已打开系统安装确认，请按提示完成安装；装好后回到云昭会自动检测。';
      if (res && res.alreadyInstalled) {
        armMobileAutoOpen((state.modal && state.modal.versionId) || '');
        toast('内置引擎已安装，正在自动打开引擎…');
        refreshMobileEngines({ rerender: true }).then(() => resumePendingMobileAutoOpen());
        return;
      }
      if (res && res.needPermission) {
        toast('请先开启「允许安装未知应用」，返回后再点一次安装');
        refreshMobileEngines({ rerender: true });
        return;
      }
      toast('请按系统提示确认安装内置引擎');
    } catch (err) {
      state.mobileBusy = '';
      state.mobileInstallMsg = err.message || '无法启动内置引擎安装';
      toast(state.mobileInstallMsg, 'error');
    }
    if (state.modal && state.modal.type === 'mobile') renderModal();
    else if (state.route === 'home') render({ preserveScroll: true });
  }

  async function importJoystickLayout() {
    if (state.mobileBusy) return;
    const pojav = engineDefsWithState().find((e) => e.bundled);
    if (!pojav || !pojav.installed) {
      toast('请先安装内置 PojavLauncher 引擎，再导入云泽摇杆布局', 'error');
      return;
    }
    state.mobileBusy = 'joy';
    if (state.modal && state.modal.type === 'mobile') renderModal();
    try {
      const res = await api.runtime.importJoystick();
      state.mobileInstallMsg = (res && res.message) || '已打开 Pojav 导入页：名称已自动填好，直接点导入即可；之后到「控制设置」选择云泽摇杆。';
      state.joystickInfo = { ...(state.joystickInfo || {}), imported: true, name: (res && res.name) || '云泽摇杆' };
      toast('已打开摇杆布局导入页');
    } catch (err) {
      state.mobileInstallMsg = err.message || '导入摇杆布局失败';
      toast(state.mobileInstallMsg, 'error');
    }
    state.mobileBusy = '';
    if (state.modal && state.modal.type === 'mobile') renderModal();
  }

  function mirrorProbeHtml() {
    const probe = state.mirrorProbe;
    if (!probe) return '';
    if (probe.unsupported || probe.message && !(probe.results || []).length) {
      return `<div class="form-hint" style="margin-top:6px">${esc(probe.message || '当前环境不发起镜像测速')}</div>`;
    }
    const results = probe.results || [];
    if (!results.length) return '';
    return `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
      ${results.map((r) => `<span class="badge ${r.ok ? 'installed' : 'old'}" title="${esc(r.error || ('延迟 ' + r.latencyMs + ' ms'))}">${esc(r.label || r.id)} · ${r.ok ? Math.round(r.latencyMs) + ' ms' : esc(r.error || '不可用')}</span>`).join('')}
    </div>`;
  }

  async function runMirrorProbe() {
    if (state.mirrorProbing) return;
    if (!api.isDesktopCore || !api.downloads?.probe) {
      state.mirrorProbe = { results: [], unsupported: true, message: api.isMobileApp ? '镜像测速需在电脑端完整内核中使用' : '演示模式不发起真实测速，请在桌面端查看延迟' };
      if (state.route === 'settings') render({ preserveScroll: true });
      return;
    }
    state.mirrorProbing = true;
    if (state.route === 'settings') render({ preserveScroll: true });
    try {
      state.mirrorProbe = await api.downloads.probe();
      toast('镜像测速完成');
    } catch (err) {
      toast(err.message || '镜像测速失败', 'error');
    } finally {
      state.mirrorProbing = false;
      if (state.route === 'settings') render({ preserveScroll: true });
    }
  }

  function homeHtml() {
    const a = accountOf();
    const hero = homeHeroVersion();
    const st = state.launch.state;
    const busy = st === 'preparing' || st === 'running';
    const launchLabel = busy
      ? (st === 'running' ? '游戏运行中' : '正在研墨…')
      : api.isMobileApp ? '在手机开玩' : hero.installed ? '启动游戏' : '去寻一卷';
    const mobileInstalled = api.isMobileApp ? engineDefsWithState().filter((e) => e.installed).length : 0;
    const heroTitle = hero.title || hero.id;
    const panel = launchPanelHtml();
    return `
    <div class="page home-page">
      <div class="home-top">
        <div class="greeting">
          <p class="eyebrow">MOMENT · 此刻</p>
          <h2 class="greeting-line">${greetingText()}<span class="comma">，</span><span class="name">${esc(a ? a.name : '旅人')}</span></h2>
          <p class="greeting-sub">今日 <b>${todayText()}</b> · 宜开卷，宜远行</p>
        </div>
        <div class="home-top-actions">
          <span class="chip ${api.isDesktopCore ? 'jade' : 'gold'}">${icon(api.isDesktopCore ? 'monitor' : api.mode === 'mobile' ? 'mobile' : 'info')}${api.isDesktopCore ? '桌面完整内核' : api.mode === 'mobile' ? '移动端 · 内置引擎' : '演示模式'}</span>
          <button class="btn btn-sm btn-icon btn-ghost" data-action="account-modal" title="切换账户" aria-label="切换账户">${icon('user')}</button>
          <button class="btn btn-sm btn-icon btn-ghost" data-action="theme-toggle" title="切换宣纸 / 墨玉" aria-label="切换主题">${icon('leaf')}</button>
        </div>
      </div>

      <div class="home-grid">
        <section class="launch-stage">
          <div class="stage-head">
            <span class="stage-label">${hero.installed ? '当前卷册' : '当前卷册'} <em>CURRENT VOLUME</em></span>
            <span class="badge ${hero.installed ? typeClass(hero.type) : 'old'}">${hero.installed ? typeLabel(hero.type) : '待入卷'}</span>
          </div>
          <div class="stage-version${heroTitle.length > 14 ? ' compact' : ''}">
            <span class="version-big${heroTitle.length > 14 ? ' compact' : ''}">${esc(heroTitle)}</span>
            <span class="version-side">Minecraft Java Edition<br><b>${hero.installed ? esc(hero.loader) + (hero.version?.inheritsFrom ? ' · 承自 ' + esc(hero.version.inheritsFrom) : '') : '尚未安装 · 可前往寻源阁'}</b>${hero.installed && heroTitle !== hero.id ? `<br><span class="faint" style="font-size:11px">${esc(hero.id)}</span>` : ''}</span>
          </div>
          <p class="stage-desc">${esc(hero.desc)}</p>
          <div class="stage-actions">
            <button class="btn-launch${busy ? ' busy' : ''}" id="btn-launch" data-action="launch-main" aria-label="${launchLabel}">
              <svg class="brush-bg" viewBox="0 0 340 84" preserveAspectRatio="none" aria-hidden="true">
                <path class="brush-main" d="M24 38 C 44 17 92 12 164 15 C 232 18 296 10 318 27 C 334 39 331 53 312 60 C 282 70 214 64 148 68 C 82 72 36 68 17 55 C 9 49 13 44 24 38 Z"/>
                <path class="brush-hover" d="M24 38 C 44 17 92 12 164 15 C 232 18 296 10 318 27 C 334 39 331 53 312 60 C 282 70 214 64 148 68 C 82 72 36 68 17 55 C 9 49 13 44 24 38 Z"/>
                <path class="brush-bristle" d="M318 27 C 331 30 338 36 340 41 C 330 39 323 37 315 35 Z M316 55 C 327 55 336 56 342 58 C 330 61 321 62 310 63 Z M20 24 C 11 23 4 24 -2 27 C 8 29 16 31 22 33 Z"/>
              </svg>
              <span class="launch-text">${launchLabel}</span>
              ${busy ? '' : icon('right')}
            </button>
            ${api.isMobileApp ? '' : `<button class="btn btn-danger btn-stop-game${busy ? '' : ' is-idle'}" id="btn-stop-game" data-action="stop-launch" aria-label="关闭游戏" ${busy ? '' : 'disabled'} title="${busy ? '关闭正在运行的游戏' : '游戏未运行'}">${icon('stop')}<span>关闭游戏</span></button>`}
            <div class="stage-secondary">
              <button class="btn btn-ghost btn-sm" data-action="goto" data-route="versions">${icon('scroll')}藏卷阁${icon('right')}</button>
              <button class="btn btn-ghost btn-sm" data-action="open-game-dir">${icon('folder')}游戏目录</button>
              ${IS_TRIAL ? `<span class="trial-chip">${esc(CHANNEL_LABEL)} · 不推送更新</span>` : `<button class="btn btn-ghost btn-sm" data-action="check-update">${icon('refresh')}检查更新</button>`}
            </div>
          </div>
          <div class="launch-panel${panel ? '' : ' hidden'}" id="launch-panel">${panel}</div>
          <div class="stage-meta">
            <div class="meta-cell"><em>${icon('cpu')}内存分配</em><b class="num">${esc(state.settings.memory)} MB</b></div>
            <div class="meta-cell"><em>${icon('scroll')}运行环境</em><b>${api.isMobileApp ? '手机运行引擎' : (hero.installed && hero.javaMajor ? 'Java ' + hero.javaMajor + '+' : '按版本自动匹配')}</b></div>
            <div class="meta-cell"><em>${icon('user')}案前客</em><b>${esc(a ? a.name : '未选择')} · ${a && a.type === 'microsoft' ? '正版' : '离线'}</b></div>
          </div>
        </section>

        <aside class="home-side">
          ${api.isMobileApp ? `
          <button class="card account-card" data-action="mobile-runtime">
            <span class="avatar">引</span>
            <span class="account-card-text">
              <span class="account-card-name">手机运行引擎<span class="badge ${mobileInstalled ? 'installed' : 'old'}">${mobileInstalled ? `已装 ${mobileInstalled}` : '未安装'}</span></span>
              <span class="account-card-sub">内置 Pojav 离线包 + 云泽摇杆 · 一键安装与导入</span>
            </span>
            ${icon('right')}
          </button>` : ''}
          <button class="card account-card" data-action="account-modal">
            <span class="avatar">${esc(firstChar(a?.name))}</span>
            <span class="account-card-text">
              <span class="account-card-name">${esc(a ? a.name : '未选择账户')}<span class="badge ${a && a.type === 'microsoft' ? 'installed' : 'old'}">${a && a.type === 'microsoft' ? '正版' : '离线'}</span></span>
              <span class="account-card-sub">${a && a.type === 'microsoft' ? 'Microsoft / Xbox 正版账户' : '本地离线账户 · 点此切换'}</span>
            </span>
            ${icon('right')}
          </button>
          <div class="card stats-card">
            <div class="stat-cell"><b>${state.installed.length}</b><span>藏卷</span></div>
            <div class="stat-cell"><b>${state.contentStats.mods}</b><span>模组</span></div>
            <div class="stat-cell"><b>${state.contentStats.saves}</b><span>存档</span></div>
          </div>
          <div class="card news-card">
            <div class="card-head"><h3>版本速递</h3><span class="en">LATEST RELEASES</span></div>
            <ul id="home-news">${homeNewsHtml()}</ul>
            <button class="news-more" data-action="goto" data-route="download">前往寻源阁 ${icon('right')}</button>
          </div>
        </aside>
      </div>

      <section class="quote-card card">
        <span class="seal quote-seal">游</span>
        <div class="quote-text">
          <b>山重水复疑无路，柳暗花明又一村。</b>
          <span>卷首语 · 陆游《游山西村》 · 愿你翻过的每一座山，都有好风景</span>
        </div>
        <svg class="brush-deco" viewBox="0 0 140 36" aria-hidden="true"><path d="M4 22 C 26 8 58 6 88 12 C 108 16 126 14 136 18 C 124 26 102 28 78 26 C 52 24 24 30 4 22 Z" opacity=".8"/><path d="M96 24 C 108 26 120 26 132 24 C 118 31 106 32 92 30 Z" opacity=".5"/></svg>
      </section>
    </div>`;
  }

  function patchHomeNews() {
    const el = $('#home-news');
    if (el) el.innerHTML = homeNewsHtml();
  }

  function updateLaunchUI() {
    renderChrome();
    const panel = $('#launch-panel');
    if (panel) {
      const html = launchPanelHtml();
      panel.innerHTML = html;
      panel.classList.toggle('hidden', !html);
      const logEl = $('#launch-log');
      if (logEl) logEl.scrollTop = logEl.scrollHeight;
    }
    const btn = $('#btn-launch');
    if (btn) {
      const running = state.launch.state === 'preparing' || state.launch.state === 'running';
      const hero = homeHeroVersion();
      const label = running
        ? (state.launch.state === 'running' ? '游戏运行中' : '正在研墨…')
        : hero.installed ? '启动游戏' : '去寻一卷';
      btn.classList.toggle('busy', running);
      const txt = $('.launch-text', btn);
      if (txt) txt.textContent = label;
    }
    const stopBtn = $('#btn-stop-game');
    if (stopBtn) {
      const running = state.launch.state === 'preparing' || state.launch.state === 'running';
      stopBtn.disabled = !running;
      stopBtn.classList.toggle('is-idle', !running);
      stopBtn.title = running ? '关闭正在运行的游戏' : '游戏未运行';
    }
  }

  // -------------------------------------------------------------------------
  // Versions
  // -------------------------------------------------------------------------
  function filteredVersions() {
    const q = state.verSearch.trim().toLowerCase();
    return state.installed.filter((v) => {
      const isLoader = (v.loader || '原版') !== '原版';
      if (state.verFilter === 'vanilla' && isLoader) return false;
      if (state.verFilter === 'loader' && !isLoader) return false;
      if (q && !`${v.id} ${vTitle(v)} ${v.loader || ''} ${v.inheritsFrom || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function verListHtml() {
    const list = filteredVersions();
    if (state.installedLoading && !state.installed.length) {
      return `<div class="empty"><div class="empty-art">${icon('scroll')}</div><div class="empty-title">正在翻阅藏卷…</div></div>`;
    }
    if (state.installedError) {
      return `<div class="empty"><div class="empty-art">${icon('info')}</div><div class="empty-title">藏卷阁未能打开</div><div class="empty-desc">${esc(state.installedError)}</div><button class="btn btn-primary" data-action="refresh-versions">${icon('refresh')}重新翻阅</button></div>`;
    }
    if (!state.installed.length) {
      return `<div class="empty">
        <div class="empty-art">${icon('scroll')}</div>
        <div class="empty-title">卷阁尚空</div>
        <div class="empty-desc">还没有安装任何 Minecraft Java 版。去寻源阁请一卷原版，或添一件 Fabric / Forge 外衣，再回来落墨启程。</div>
        <button class="btn btn-accent" data-action="goto" data-route="download">${icon('cloud')}去寻一卷</button>
      </div>`;
    }
    if (!list.length) {
      return `<div class="empty"><div class="empty-art">${icon('search')}</div><div class="empty-title">未寻得此卷</div><div class="empty-desc">换个关键词，或清空筛选再看看。</div><button class="btn" data-action="clear-ver-search">清空筛选</button></div>`;
    }
    return list.map((v) => {
      const selected = state.settings.selectedVersionId === v.id;
      const runningHere = (state.launch.state === 'running' || state.launch.state === 'preparing') && state.launch.versionId === v.id;
      return `
      <article class="ver-card${selected ? ' selected' : ''}" data-action="select-version" data-id="${esc(v.id)}" role="button" tabindex="0">
        <div class="ver-seal loader-${esc(loaderBadgeClass(v.loader))}">${esc(sealChar(v))}</div>
        <div class="ver-main">
          <div class="ver-title-row">
            <span class="ver-id" title="${esc(v.id)}">${esc(vTitle(v))}</span>
            ${vAlias(v) ? `<span class="badge old ver-real-id" title="原始版本 ID">${esc(v.id)}</span>` : ''}
            <span class="badge ${typeClass(v.type)}">${typeLabel(v.type)}</span>
            <span class="badge ${loaderBadgeClass(v.loader)}">${esc(v.loader || '原版')}</span>
            ${selected ? `<span class="chip accent" style="height:22px;padding:0 8px;font-size:11px">当前藏卷</span>` : ''}
            ${runningHere ? `<span class="chip jade" style="height:22px;padding:0 8px;font-size:11px">运行中</span>` : ''}
          </div>
          <div class="ver-meta">
            ${v.inheritsFrom ? `<span>${icon('scroll')}承自 ${esc(v.inheritsFrom)}</span>` : ''}
            <span>${icon('clock')}${fmtDate(v.installedAt, '近期')}</span>
            <span>${icon('box')}${fmtBytes(v.sizeBytes)}</span>
            <span>${icon('cpu')}Java ${v.javaMajor || '自动'}+</span>
          </div>
        </div>
        <div class="ver-actions">
          <button class="btn btn-sm btn-primary" data-action="launch-version" data-id="${esc(v.id)}" ${runningHere ? 'disabled' : ''}>${icon('play')}${runningHere ? '运行中' : '启动'}</button>
          <button class="btn btn-sm btn-icon" data-action="rename-version" data-id="${esc(v.id)}" title="自定义版本名称" aria-label="自定义版本名称">${icon('pen')}</button>
          <button class="btn btn-sm btn-icon" data-action="open-version-dir" data-id="${esc(v.id)}" title="打开版本目录" aria-label="打开版本目录">${icon('folder')}</button>
          <button class="btn btn-sm btn-icon btn-danger" data-action="delete-version" data-id="${esc(v.id)}" title="删除版本" aria-label="删除版本">${icon('trash')}</button>
        </div>
      </article>`;
    }).join('');
  }

  function versionsHtml() {
    const total = state.installed.length;
    return `
    <div class="page versions-page">
      ${pageHead('VERSIONS · 藏卷阁', '藏卷', '版本管理', '一纸一卷，皆藏于此。管理已安装的原版、Fabric、Forge 与整合包，可自定义版本名称，随时落墨启程。', `
        <button class="btn btn-sm" data-action="refresh-versions">${icon('refresh')}刷新</button>
        <button class="btn btn-sm" data-action="open-game-dir">${icon('folder')}游戏目录</button>
        <button class="btn btn-sm btn-accent" data-action="goto" data-route="download">${icon('plus')}去寻源阁</button>
      `)}
      <div class="toolbar">
        <div class="toolbar-left">
          <div class="seg" id="ver-seg">
            <button class="seg-btn${state.verFilter === 'all' ? ' active' : ''}" data-action="ver-filter" data-value="all">全部</button>
            <button class="seg-btn${state.verFilter === 'vanilla' ? ' active' : ''}" data-action="ver-filter" data-value="vanilla">原版</button>
            <button class="seg-btn${state.verFilter === 'loader' ? ' active' : ''}" data-action="ver-filter" data-value="loader">模组加载器</button>
          </div>
          <div class="search-box">${icon('search')}<input class="input input-sm" id="ver-search" data-field="ver-search" placeholder="寻一卷，如 26.4.1 / Forge / 我的整合包" value="${esc(state.verSearch)}" autocomplete="off"></div>
        </div>
        <div class="toolbar-right"><span class="faint" style="font-size:12.5px">共藏 <b class="num" style="font-size:16px;font-weight:600;color:var(--ink)">${total}</b> 卷</span></div>
      </div>
      <div class="ver-list" id="ver-list">${verListHtml()}</div>
    </div>`;
  }

  function patchVerList() {
    const el = $('#ver-list');
    if (el) el.innerHTML = verListHtml();
  }

  // -------------------------------------------------------------------------
  // Download
  // -------------------------------------------------------------------------
  function filteredManifest() {
    const m = state.manifest;
    if (!m) return [];
    const q = state.dl.search.trim().toLowerCase();
    return m.versions.filter((v) => {
      if (state.dl.filter === 'release' && v.type !== 'release') return false;
      if (state.dl.filter === 'snapshot' && v.type !== 'snapshot') return false;
      if (state.dl.filter === 'old' && !String(v.type).startsWith('old')) return false;
      if (q && !v.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function isInstalled(id) {
    return state.installed.some((v) => v.id === id);
  }

  function dlListHtml() {
    if (!state.manifest) {
      if (state.manifestError) {
        return `<div class="empty" style="border:none;background:transparent"><div class="empty-art">${icon('cloud')}</div><div class="empty-title">未能取回版本清单</div><div class="empty-desc">${esc(state.manifestError)}</div><button class="btn btn-primary" data-action="retry-manifest">${icon('refresh')}重试</button></div>`;
      }
      return Array.from({ length: 6 }).map(() => `<div class="dl-row" style="pointer-events:none"><span class="dl-dot"></span><div class="dl-row-info"><div class="dl-row-id" style="opacity:.25">— — —</div><div class="dl-row-meta"><span style="display:inline-block;width:110px;height:10px;border-radius:4px;background:var(--nav-active)"></span></div></div></div>`).join('');
    }
    const list = filteredManifest();
    if (!list.length) {
      return `<div class="empty" style="border:none;background:transparent;padding:36px 10px"><div class="empty-art">${icon('search')}</div><div class="empty-title">未寻得此卷</div><div class="empty-desc">换个关键词，或切换版本类型再看看。</div></div>`;
    }
    const shown = list.slice(0, state.dl.limit);
    const rows = shown.map((v) => {
      const active = state.dl.selectedId === v.id;
      return `
      <button class="dl-row${active ? ' active' : ''}" data-action="dl-select" data-id="${esc(v.id)}">
        <span class="dl-dot ${typeClass(v.type)}"></span>
        <span class="dl-row-info">
          <span class="dl-row-id">${esc(v.id)}</span>
          <span class="dl-row-meta"><span>${typeLabel(v.type)}</span><span>·</span><span>${fmtDate(v.releaseTime, '')}</span></span>
        </span>
        <span class="dl-row-tail">${isInstalled(v.id) ? `<span class="badge installed">已装</span>` : ''}</span>
      </button>`;
    }).join('');
    const more = list.length > shown.length
      ? `<div class="dl-more"><button class="btn btn-sm" data-action="dl-more">展开更多（还有 ${list.length - shown.length} 卷）</button></div>`
      : `<div class="dl-more"><span class="faint" style="font-size:12px">已展示全部 ${list.length} 卷</span></div>`;
    return rows + more;
  }

  function jobProgressHtml() {
    const j = state.install;
    if (!j) return '';
    const pct = Math.max(0, Math.min(100, Math.round(j.percent || 0)));
    const isError = j.phase === 'error';
    const isCancelled = j.phase === 'cancelled';
    const isDone = j.phase === 'done';
    const title = j.kind === 'fabric'
      ? `Fabric ${j.loaderVersion || ''} · Minecraft ${j.gameVersion || ''}`
      : j.kind === 'forge'
        ? `Forge ${j.loaderVersion || ''} · Minecraft ${j.gameVersion || ''}`
        : `Minecraft ${j.versionId || ''}`;
    const stateLabel = isError ? ' failed' : isDone ? ' done' : '';
    const detail = [];
    if (j.totalFiles) detail.push(`文件 ${j.files || 0} / ${j.totalFiles}`);
    if (j.bytesTotal) detail.push(`${fmtBytes(j.bytesDone || 0)} / ${fmtBytes(j.bytesTotal)}`);
    if (!isDone && !isError && j.speed > 0) detail.push(`${fmtBytes(j.speed)}/s`);
    const message = isError ? (j.error || '安装失败') : (j.message || '准备安装…');
    return `
    <div class="progress-card">
      <div class="progress-head">
        <div class="progress-title">${icon(isError ? 'info' : isDone ? 'check-circle' : 'pen')}<span>${esc(isError ? '安装未成' : message)}</span></div>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="progress-pct">${pct}<small style="font-size:12px;font-weight:400;color:var(--ink-4)">%</small></span>
          ${j.done
            ? `<button class="btn btn-sm btn-icon btn-ghost" data-action="dl-dismiss-job" title="关闭" aria-label="关闭">${icon('x')}</button>`
            : `<button class="btn btn-sm btn-icon btn-ghost" data-action="dl-cancel" title="取消安装" aria-label="取消安装">${icon('x')}</button>`}
        </div>
      </div>
      <div class="progress-track"><div class="progress-fill${isError || isCancelled ? ' error' : ''}${isDone ? ' done' : ''}" style="width:${isDone ? 100 : pct}%"></div></div>
      <div class="progress-meta"><b>${esc(title)}</b><span>${esc(isError || isCancelled ? '' : detail.join(' · '))}</span></div>
    </div>`;
  }

  function dlDetailHtml() {
    const id = state.dl.selectedId;
    if (!id) {
      return `<div class="dl-detail card" id="dl-detail"><div class="empty" style="border:none;background:transparent"><div class="empty-art">${icon('cloud')}</div><div class="empty-title">请选一卷</div><div class="empty-desc">从左侧版本列表中挑选一个版本，查看详情并落墨安装。</div></div></div>`;
    }
    const meta = state.manifest?.versions.find((v) => v.id === id) || { id, type: 'release', releaseTime: null };
    const entry = state.dl.detailCache.get(id);
    const detail = entry?.data || null;
    const loading = !detail && !entry?.error;
    const installed = isInstalled(id);
    const javaText = detail ? `Java ${detail.javaVersion?.majorVersion || 8} 及以上` : (loading ? '读取中…' : '—');
    const clientText = detail ? fmtBytes(detail.clientSize) : (loading ? '读取中…' : '—');
    const assetsText = detail ? fmtBytes(detail.assetIndex?.totalSize) : (loading ? '读取中…' : '—');
    const libsText = detail ? `${detail.librariesCount} 个运行库` : (loading ? '读取中…' : '—');
    const include = state.dl.includeAssets;
    const jobBusy = Boolean(state.install && !state.install.done);
    return `
    <div class="dl-detail card" id="dl-detail">
      <div class="detail-top">
        <span class="eyebrow plain">SELECTED VOLUME</span>
        <span style="display:inline-flex;gap:6px">${installed ? '<span class="badge installed">已入卷</span>' : ''}<span class="badge ${typeClass(meta.type)}">${typeLabel(meta.type)}</span></span>
      </div>
      <div class="detail-version">${esc(id)}</div>
      <div class="detail-sub">Minecraft Java Edition · ${meta.releaseTime ? '发布于 ' + fmtDate(meta.releaseTime) : '正式版本'}</div>
      <div class="detail-grid">
        <div class="detail-item">${icon('cpu')}<div><em>JAVA 要求</em><b>${javaText}</b></div></div>
        <div class="detail-item">${icon('download')}<div><em>客户端</em><b>${clientText}</b></div></div>
        <div class="detail-item">${icon('cloud')}<div><em>完整资源</em><b>${assetsText}</b></div></div>
        <div class="detail-item">${icon('box')}<div><em>运行库</em><b>${libsText}</b></div></div>
      </div>
      ${entry?.error ? `<div class="alert error" style="margin-top:12px">${icon('info')}<div>读取版本详情失败：${esc(entry.error)} <button class="link-btn" data-action="dl-retry-detail">重试</button></div></div>` : ''}
      <div class="install-box">
        <div class="field">
          <label for="dl-version-name">版本名称（可选）</label>
          <input class="input input-sm" id="dl-version-name" data-field="dl-version-name" maxlength="32" placeholder="例如：生存主卷（留空则使用版本号 ${esc(id)}）" value="${esc(state.dl.versionName || '')}" autocomplete="off">
          <small>安装后显示在藏卷阁与首页，原始版本 ID 仍会保留，不影响模组兼容与启动。</small>
        </div>
        <label class="check-row">
          <input type="checkbox" data-dl-assets ${include ? 'checked' : ''}>
          <span class="check-box">${icon('check')}</span>
          <span>同时下载完整资源（声音、语言等）<small>约 460–485 MB（视版本而定）；暂不勾选可更快完成安装，缺少的资源会在启动前自动补全。</small></span>
        </label>
        <div class="install-actions">
          ${installed ? `<button class="btn btn-primary btn-lg" data-action="launch-version" data-id="${esc(id)}">${icon('play')}启动此卷</button>` : ''}
          <button class="btn ${installed ? '' : 'btn-accent'} btn-lg" data-action="dl-install" data-id="${esc(id)}" ${jobBusy ? 'disabled' : ''}>${icon(api.isMobileApp ? 'mobile' : 'download')}${jobBusy ? '正在安装…' : api.isMobileApp ? '手机开玩指引' : installed ? '重新安装' : '落墨安装'}</button>
        </div>
        <div class="install-note">落墨之处：${esc(state.settings.gameDir)}${api.isDesktopCore ? '' : (api.mode === 'mobile' ? ' · 手机端请通过内置运行引擎游玩，点「手机开玩指引」查看' : ' · 演示模式将模拟安装')}</div>
        <div id="job-progress" class="${state.install && state.install.kind === 'vanilla' ? '' : 'hidden'}">${state.install && state.install.kind === 'vanilla' ? jobProgressHtml() : ''}</div>
      </div>
    </div>`;
  }

  function dlVanillaHtml() {
    const filterChips = [['release', '正式版'], ['snapshot', '快照'], ['old', '远古版本'], ['all', '全部']].map(([val, label]) => `<button class="chip${state.dl.filter === val ? ' active' : ''}" data-action="dl-filter" data-value="${val}">${label}</button>`).join('');
    return `
    <div class="dl-layout">
      <section class="dl-panel card">
        <div class="dl-panel-head">
          <div class="dl-filters">${filterChips}</div>
          <div class="search-box" style="max-width:220px;min-width:150px">${icon('search')}<input class="input input-sm" data-field="dl-search" placeholder="搜索版本号…" value="${esc(state.dl.search)}" autocomplete="off"></div>
        </div>
        <div class="dl-list" id="dl-list">${dlListHtml()}</div>
      </section>
      ${dlDetailHtml()}
    </div>`;
  }

  function fabricGameOptions() {
    const map = new Map();
    if (state.manifest) {
      for (const v of state.manifest.versions) {
        if (v.type === 'release') map.set(v.id, { id: v.id, installed: isInstalled(v.id) });
        if (map.size >= 80) break;
      }
    }
    for (const v of state.installed) {
      if (!v.id.toLowerCase().includes('fabric') && !v.id.toLowerCase().includes('forge') && !map.has(v.id)) {
        map.set(v.id, { id: v.id, installed: true });
      } else if (map.has(v.id)) {
        map.get(v.id).installed = true;
      }
    }
    if (state.fabric.gameVersion) {
      if (!map.has(state.fabric.gameVersion)) map.set(state.fabric.gameVersion, { id: state.fabric.gameVersion, installed: isInstalled(state.fabric.gameVersion) });
      const cur = map.get(state.fabric.gameVersion);
      map.delete(state.fabric.gameVersion);
      return [cur, ...map.values()];
    }
    return [...map.values()];
  }

  function fabricPanelHtml() {
    const opts = fabricGameOptions();
    const gv = state.fabric.gameVersion;
    const loads = state.fabric.loaders;
    const loader = state.fabric.loader || '';
    const installedFabricId = gv && loader ? `fabric-loader-${loader}-${gv}` : null;
    const gameOptions = opts.map((o) => `<option value="${esc(o.id)}"${o.id === gv ? ' selected' : ''}>${esc(o.id)}${o.installed ? ' · 已安装原版' : ''}</option>`).join('');
    const loaderOptions = state.fabric.loading
      ? `<option value="">正在读取加载器列表…</option>`
      : loads.length
        ? loads.map((l) => `<option value="${esc(l.version)}"${l.version === loader ? ' selected' : ''}>${esc(l.version)}${l.stable ? ' · 稳定版' : ' · 测试版'}</option>`).join('')
        : `<option value="">暂无可用加载器</option>`;
    const jobBusy = Boolean(state.install && !state.install.done);
    const canInstall = Boolean(gv && loader && !state.fabric.loading && !jobBusy);
    return `
    <div class="fabric-panel" id="fabric-panel">
      <div class="fabric-hero card">
        <span class="seal seal-md">织</span>
        <div>
          <h3>Fabric · 为原版织一件轻衣</h3>
          <p>Fabric 是轻量、更新迅速的模组加载器。先装好对应原版，再覆上 Fabric 与模组，即可保留原版风味地启程。安装前会自动准备好原版文件。</p>
        </div>
      </div>
      <div class="fabric-form card">
        <div class="form-grid">
          <div class="field">
            <label for="fabric-game">Minecraft 游戏版本</label>
            <select class="select" id="fabric-game" data-role="fabric-game">${gameOptions || '<option value="">请先等待版本清单载入</option>'}</select>
            <small>选择要承载 Fabric 的原版版本。</small>
          </div>
          <div class="field">
            <label for="fabric-loader">Fabric Loader 版本</label>
            <select class="select" id="fabric-loader" data-role="fabric-loader" ${state.fabric.loading || !loads.length ? 'disabled' : ''}>${loaderOptions}</select>
            <small>${state.fabric.error ? esc(state.fabric.error) : (gv && !state.fabric.loading && !loads.length ? '该游戏版本暂无可用的 Fabric Loader。' : '通常选择带“稳定版”标记的最新版即可。')}</small>
          </div>
          <div class="field full">
            <label for="fabric-version-name">版本名称（可选）</label>
            <input class="input input-sm" id="fabric-version-name" data-field="fabric-version-name" maxlength="32" placeholder="例如：织梦整合包（留空则使用默认版本名）" value="${esc(state.fabric.versionName || '')}" autocomplete="off">
            <small>自定义名称只影响启动器里的显示，不会改写版本目录与加载器 ID。</small>
          </div>
        </div>
        <label class="check-row">
          <input type="checkbox" data-dl-assets ${state.dl.includeAssets ? 'checked' : ''}>
          <span class="check-box">${icon('check')}</span>
          <span>同时补全原版资源文件（声音、语言等）<small>若原版已完整安装则会自动跳过。</small></span>
        </label>
        <div class="install-actions">
          <button class="btn btn-accent btn-lg" data-action="fabric-install" ${canInstall ? '' : 'disabled'}>${icon('pen')}${state.fabric.loading ? '读取 Fabric 版本…' : '落墨织入 Fabric'}</button>
          ${installedFabricId && isInstalled(installedFabricId) ? `<button class="btn btn-lg btn-primary" data-action="launch-version" data-id="${esc(installedFabricId)}">${icon('play')}启动此版本</button>` : ''}
        </div>
        ${installedFabricId && isInstalled(installedFabricId) ? `<div class="alert jade">${icon('check-circle')}<div>已检测到 <strong>${esc(installedFabricId)}</strong> 藏在卷阁中，可直接启动或重新织入。</div></div>` : ''}
        <div id="job-progress" class="${state.install && state.install.kind === 'fabric' ? '' : 'hidden'}">${state.install && state.install.kind === 'fabric' ? jobProgressHtml() : ''}</div>
        <div class="fabric-steps">
          <div class="fabric-step"><em>STEP 01</em><b>备好原版 ${esc(gv || 'Minecraft')} 的客户端、运行库与资源索引。</b></div>
          <div class="fabric-step"><em>STEP 02</em><b>从 Fabric 官方元数据获取 Loader 配置与组件。</b></div>
          <div class="fabric-step"><em>STEP 03</em><b>生成独立版本卷，与其它版本互不打扰。</b></div>
        </div>
        <div class="alert">${icon('info')}<div>整合包 / NeoForge：可先用对应安装器装入当前游戏目录，再回到「藏卷」页刷新即可识别并启动；Forge 已支持在「Forge 加载器」页签一键安装。安装第三方模组时请确认其来源可信。</div></div>
      </div>
    </div>`;
  }

  function forgeGameOptions() {
    const map = new Map();
    if (state.manifest) {
      for (const v of state.manifest.versions) {
        if (v.type === 'release') map.set(v.id, { id: v.id, installed: isInstalled(v.id) });
        if (map.size >= 80) break;
      }
    }
    for (const v of state.installed) {
      const low = v.id.toLowerCase();
      if (!low.includes('fabric') && !low.includes('forge') && !low.includes('quilt') && !map.has(v.id)) {
        map.set(v.id, { id: v.id, installed: true });
      } else if (map.has(v.id)) {
        map.get(v.id).installed = true;
      }
    }
    if (state.forge.gameVersion) {
      if (!map.has(state.forge.gameVersion)) map.set(state.forge.gameVersion, { id: state.forge.gameVersion, installed: isInstalled(state.forge.gameVersion) });
      const cur = map.get(state.forge.gameVersion);
      map.delete(state.forge.gameVersion);
      return [cur, ...map.values()];
    }
    return [...map.values()];
  }

  function forgePanelHtml() {
    const opts = forgeGameOptions();
    const gv = state.forge.gameVersion;
    const loads = state.forge.loaders;
    const loader = state.forge.loader || '';
    const installedForgeId = gv && loader ? `${gv}-forge-${loader}` : null;
    const gameOptions = opts.map((o) => `<option value="${esc(o.id)}"${o.id === gv ? ' selected' : ''}>${esc(o.id)}${o.installed ? ' · 已安装原版' : ''}</option>`).join('');
    const loaderOptions = state.forge.loading
      ? `<option value="">正在读取 Forge 版本列表…</option>`
      : loads.length
        ? loads.map((l) => `<option value="${esc(l.version)}"${l.version === loader ? ' selected' : ''}>${esc(l.version)}${l.recommended ? ' · 推荐' : l.latest ? ' · 最新' : ''}</option>`).join('')
        : `<option value="">暂无可用 Forge 版本</option>`;
    const jobBusy = Boolean(state.install && !state.install.done);
    const canInstall = Boolean(gv && loader && !state.forge.loading && !jobBusy);
    const jobHere = state.install && state.install.kind === 'forge';
    return `
    <div class="fabric-panel" id="forge-panel">
      <div class="fabric-hero card">
        <span class="seal seal-md">炉</span>
        <div>
          <h3>Forge · 为原版燃起一炉模组之火</h3>
          <p>Forge 是历史最悠久、模组生态最庞大的加载器。选定游戏版本与 Forge 版本后，云昭会自动备好原版基础、匹配对应 Java、下载官方安装器并无头完成客户端安装，装完即可在藏卷阁看到 <b>${esc(gv || 'Minecraft')}-forge-版本号</b>。</p>
        </div>
      </div>
      <div class="fabric-form card">
        <div class="form-grid">
          <div class="field">
            <label for="forge-game">Minecraft 游戏版本</label>
            <select class="select" id="forge-game" data-role="forge-game">${gameOptions || '<option value="">请先等待版本清单载入</option>'}</select>
            <small>选择要承载 Forge 的原版版本（推荐正式版，如 26.4.1）。</small>
          </div>
          <div class="field">
            <label for="forge-loader">Forge 版本</label>
            <select class="select" id="forge-loader" data-role="forge-loader" ${state.forge.loading || !loads.length ? 'disabled' : ''}>${loaderOptions}</select>
            <small>${state.forge.error ? esc(state.forge.error) : (gv && !state.forge.loading && !loads.length ? '该游戏版本暂无可用的 Forge 版本。' : '优先显示官方推荐的稳定版；最新版通常也可用。')}</small>
          </div>
          <div class="field full">
            <label for="forge-version-name">版本名称（可选）</label>
            <input class="input input-sm" id="forge-version-name" data-field="forge-version-name" maxlength="32" placeholder="例如：炉火整合包（留空则使用默认版本名）" value="${esc(state.forge.versionName || '')}" autocomplete="off">
            <small>安装完成后可在藏卷阁随时重命名；原始版本 ID 会保留用于启动与模组识别。</small>
          </div>
        </div>
        <label class="check-row">
          <input type="checkbox" data-dl-assets ${state.dl.includeAssets ? 'checked' : ''}>
          <span class="check-box">${icon('check')}</span>
          <span>同时补全原版资源文件（声音、语言等）<small>若原版已完整安装则会自动跳过；缺少的资源在启动前也会补齐。</small></span>
        </label>
        <div class="install-actions">
          <button class="btn btn-accent btn-lg" data-action="forge-install" ${canInstall ? '' : 'disabled'}>${icon(api.isMobileApp ? 'mobile' : 'pen')}${state.forge.loading ? '读取 Forge 版本…' : (api.isMobileApp ? '手机开玩指引' : '落墨燃起 Forge')}</button>
          ${installedForgeId && isInstalled(installedForgeId) ? `<button class="btn btn-lg btn-primary" data-action="launch-version" data-id="${esc(installedForgeId)}">${icon('play')}启动此版本</button>` : ''}
        </div>
        ${installedForgeId && isInstalled(installedForgeId) ? `<div class="alert jade">${icon('check-circle')}<div>已检测到 <strong>${esc(installedForgeId)}</strong>（${esc(versionTitleById(installedForgeId))}）在藏卷阁中，可直接启动或重新安装。</div></div>` : ''}
        <div id="job-progress" class="${jobHere ? '' : 'hidden'}">${jobHere ? jobProgressHtml() : ''}</div>
        <div class="fabric-steps">
          <div class="fabric-step"><em>STEP 01</em><b>备好原版 ${esc(gv || 'Minecraft')} 基础文件，并准备对应版本的 Java 运行时。</b></div>
          <div class="fabric-step"><em>STEP 02</em><b>下载官方 Forge 安装器（自动走当前下载源 / 镜像），先运行 --installClient 打补丁。</b></div>
          <div class="fabric-step"><em>STEP 03</em><b>校验并登记安装产物，自动写入版本元数据并切换到新版本。</b></div>
        </div>
        <div class="alert">${icon('info')}<div>${api.isMobileApp ? '手机端无法在本机运行 Java 安装器：Forge 版本请在 PojavLauncher 引擎内安装；这里仍可查询版本号，点按钮查看手机开局步骤。' : 'Forge 官方安装器首次打补丁约需 1–2 分钟；安装日志会实时显示在进度条下方。安装完成后建议搭配与 Forge 版本匹配的模组（放入 .minecraft/mods）。'}</div></div>
      </div>
    </div>`;
  }

  function downloadHtml() {
    const tabs = `
      <div class="seg" id="dl-tabs">
        <button class="seg-btn${state.dl.tab === 'vanilla' ? ' active' : ''}" data-action="dl-tab" data-value="vanilla">原版版本</button>
        <button class="seg-btn${state.dl.tab === 'fabric' ? ' active' : ''}" data-action="dl-tab" data-value="fabric">Fabric 加载器</button>
        <button class="seg-btn${state.dl.tab === 'forge' ? ' active' : ''}" data-action="dl-tab" data-value="forge">Forge 加载器</button>
      </div>`;
    return `
    <div class="page download-page">
      ${pageHead('DOWNLOAD · 寻源阁', '寻源', '下载版本与加载器', '问渠那得清如许，为有源头活水来。从 Mojang、Fabric 与 Forge 官方源取回版本文件，落墨成卷；每个版本都可自定义名称。', tabs)}
      ${state.dl.tab === 'vanilla' ? dlVanillaHtml() : state.dl.tab === 'forge' ? forgePanelHtml() : fabricPanelHtml()}
    </div>`;
  }

  function patchDlList() {
    const el = $('#dl-list');
    if (el) {
      const sc = el.scrollTop;
      el.innerHTML = dlListHtml();
      el.scrollTop = sc;
    }
  }
  function patchDlDetail() {
    const el = $('#dl-detail');
    if (!el) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = dlDetailHtml();
    const next = wrap.firstElementChild;
    if (next) el.replaceWith(next);
  }
  function patchJobUI() {
    const el = $('#job-progress');
    if (!el) return;
    const show = state.install && state.dl.tab === state.install.kind && ['vanilla', 'fabric', 'forge'].includes(state.install.kind);
    el.innerHTML = show ? jobProgressHtml() : '';
    el.classList.toggle('hidden', !show);
  }

  async function ensureFabricLoaders(gameVersion) {
    if (!gameVersion) return;
    if (state.fabric.cache.has(gameVersion)) {
      const cached = state.fabric.cache.get(gameVersion);
      state.fabric.loaders = cached;
      if (!state.fabric.loader || !cached.some((l) => l.version === state.fabric.loader)) {
        state.fabric.loader = (cached.find((l) => l.stable) || cached[0])?.version || null;
      }
      state.fabric.error = null;
      if (state.route === 'download' && state.dl.tab === 'fabric') render({ preserveScroll: true });
      return;
    }
    state.fabric.loading = true;
    state.fabric.error = null;
    state.fabric.loaders = [];
    state.fabric.loader = null;
    if (state.route === 'download' && state.dl.tab === 'fabric') render({ preserveScroll: true });
    try {
      const list = await api.versions.fabricLoaders(gameVersion);
      state.fabric.cache.set(gameVersion, list || []);
      if (state.fabric.gameVersion === gameVersion) {
        state.fabric.loaders = list || [];
        state.fabric.loader = ((list || []).find((l) => l.stable) || (list || [])[0])?.version || null;
      }
    } catch (err) {
      if (state.fabric.gameVersion === gameVersion) state.fabric.error = err.message || '读取 Fabric 版本失败';
    } finally {
      if (state.fabric.gameVersion === gameVersion) state.fabric.loading = false;
      if (state.route === 'download' && state.dl.tab === 'fabric') render({ preserveScroll: true });
    }
  }

  async function ensureForgeLoaders(gameVersion) {
    if (!gameVersion) return;
    if (state.forge.cache.has(gameVersion)) {
      const cached = state.forge.cache.get(gameVersion);
      state.forge.loaders = cached;
      if (!state.forge.loader || !cached.some((l) => l.version === state.forge.loader)) {
        state.forge.loader = (cached.find((l) => l.recommended) || cached.find((l) => l.latest) || cached[0])?.version || null;
      }
      state.forge.error = null;
      if (state.route === 'download' && state.dl.tab === 'forge') render({ preserveScroll: true });
      return;
    }
    state.forge.loading = true;
    state.forge.error = null;
    state.forge.loaders = [];
    state.forge.loader = null;
    if (state.route === 'download' && state.dl.tab === 'forge') render({ preserveScroll: true });
    try {
      const res = await api.versions.forgeLoaders(gameVersion);
      const list = Array.isArray(res) ? res : (res && res.loaders) || [];
      state.forge.cache.set(gameVersion, list);
      if (state.forge.gameVersion === gameVersion) {
        state.forge.loaders = list;
        state.forge.loader = (list.find((l) => l.recommended) || list.find((l) => l.latest) || list[0])?.version || null;
      }
    } catch (err) {
      if (state.forge.gameVersion === gameVersion) state.forge.error = err.message || '读取 Forge 版本失败';
    } finally {
      if (state.forge.gameVersion === gameVersion) state.forge.loading = false;
      if (state.route === 'download' && state.dl.tab === 'forge') render({ preserveScroll: true });
    }
  }

  async function startVanillaInstall(versionId) {
    if (api.isMobileApp) { openModal({ type: 'mobile', versionId }); refreshMobileEngines({ rerender: true }); return; }
    if (state.install && !state.install.done) { toast('已有安装任务正在进行，请等待完成或先取消'); return; }
    const versionName = (state.dl.versionName || '').trim();
    state.install = { jobId: null, kind: 'vanilla', versionId, versionName, percent: 0, message: '正在准备安装…', phase: 'meta', files: 0, totalFiles: 0 };
    refreshJobUI();
    try {
      const res = await api.versions.install(versionId, state.dl.includeAssets, versionName || undefined);
      if (state.install && state.install.versionId === versionId) {
        state.install.jobId = res.jobId;
      }
      toast('已开始研墨，安装进展会显示在此处');
    } catch (err) {
      if (state.install) { state.install.done = true; state.install.phase = 'error'; state.install.error = err.message; state.install.message = '安装失败'; }
      refreshJobUI();
      handleActionError(err);
    }
  }

  async function startFabricInstall() {
    if (api.isMobileApp) { openModal({ type: 'mobile', versionId: state.fabric.gameVersion || undefined }); refreshMobileEngines({ rerender: true }); return; }
    if (state.install && !state.install.done) { toast('已有安装任务正在进行，请等待完成或先取消'); return; }
    const gameVersion = state.fabric.gameVersion;
    const loaderVersion = state.fabric.loader;
    if (!gameVersion || !loaderVersion) { toast('请先选择游戏版本与 Fabric Loader', 'error'); return; }
    const versionName = (state.fabric.versionName || '').trim();
    state.install = { jobId: null, kind: 'fabric', versionId: `Fabric ${loaderVersion} · ${gameVersion}`, gameVersion, loaderVersion, versionName, percent: 0, message: '正在准备织入 Fabric…', phase: 'meta', files: 0, totalFiles: 0 };
    refreshJobUI();
    try {
      const res = await api.versions.installFabric(gameVersion, loaderVersion, state.dl.includeAssets, versionName || undefined);
      if (state.install && state.install.kind === 'fabric') state.install.jobId = res.jobId;
      toast('已开始准备 Fabric');
    } catch (err) {
      if (state.install) { state.install.done = true; state.install.phase = 'error'; state.install.error = err.message; state.install.message = '安装失败'; }
      refreshJobUI();
      handleActionError(err);
    }
  }

  async function startForgeInstall() {
    if (api.isMobileApp) { openModal({ type: 'mobile', versionId: state.forge.gameVersion ? `${state.forge.gameVersion}-forge-${state.forge.loader || ''}` : undefined }); refreshMobileEngines({ rerender: true }); return; }
    if (state.install && !state.install.done) { toast('已有安装任务正在进行，请等待完成或先取消'); return; }
    const gameVersion = state.forge.gameVersion;
    const loaderVersion = state.forge.loader;
    if (!gameVersion || !loaderVersion) { toast('请先选择游戏版本与 Forge 版本', 'error'); return; }
    const versionName = (state.forge.versionName || '').trim();
    state.install = { jobId: null, kind: 'forge', versionId: `Forge ${loaderVersion} · ${gameVersion}`, gameVersion, loaderVersion, versionName, percent: 0, message: '正在准备安装 Forge…', phase: 'meta', files: 0, totalFiles: 0 };
    refreshJobUI();
    try {
      const res = await api.versions.installForge(gameVersion, loaderVersion, state.dl.includeAssets, versionName || undefined);
      if (state.install && state.install.kind === 'forge') state.install.jobId = res.jobId;
      toast('已开始准备 Forge，首次打补丁约需 1–2 分钟');
    } catch (err) {
      if (state.install) { state.install.done = true; state.install.phase = 'error'; state.install.error = err.message; state.install.message = '安装失败'; }
      refreshJobUI();
      handleActionError(err);
    }
  }

  function refreshJobUI() {
    renderChrome();
    patchJobUI();
  }

  async function cancelInstall() {
    if (!state.install || !state.install.jobId) return;
    try { await api.versions.cancelInstall(state.install.jobId); } catch (err) { toast(err.message, 'error'); }
  }

  async function finalizeInstall(job) {
    await refreshInstalled();
    try { state.settings = await api.updateSettings({}); } catch (_) { /* ignore */ }
    const installedId = job.installedId || (job.kind === 'fabric' ? `fabric-loader-${job.loaderVersion}-${job.gameVersion}` : job.kind === 'forge' ? `${job.gameVersion}-forge-${job.loaderVersion}` : job.versionId);
    const finished = state.installed.find((v) => v.id === installedId);
    toast(`安装完成：${finished ? vTitle(finished) : installedId}`);
    if (state.installed.some((v) => v.id === installedId)) {
      state.settings.selectedVersionId = installedId;
    }
    if (job.kind === 'vanilla') state.dl.versionName = '';
    if (job.kind === 'fabric') state.fabric.versionName = '';
    if (job.kind === 'forge') state.forge.versionName = '';
    renderChrome();
    if (state.route === 'download') {
      if (job.kind === 'vanilla' && state.dl.selectedId === job.versionId) {
        const cache = state.dl.detailCache.get(job.versionId)?.data;
        if (cache) state.dl.detailCache.set(job.versionId, { data: cache });
      }
      render({ preserveScroll: true });
    } else if (state.route === 'versions' || state.route === 'home') {
      render({ preserveScroll: true });
    }
    const jobId = job.jobId;
    setTimeout(() => {
      if (state.install && state.install.jobId === jobId && state.install.done) {
        state.install = null;
        refreshJobUI();
        if (state.route === 'download') patchDlList();
      }
    }, 5000);
  }

  // -------------------------------------------------------------------------
  // Content
  // -------------------------------------------------------------------------
  const CONTENT_META = {
    mods: { label: '模组', icon: 'box', emptyTitle: '卷中尚无模组', emptyDesc: '导入 .jar 模组文件，为世界添几分意趣。Fabric 模组可直接放入；Forge / NeoForge 请配合对应加载器版本使用。', btn: '导入模组' },
    resourcepacks: { label: '资源包', icon: 'leaf', emptyTitle: '尚无资源包', emptyDesc: '导入 .zip 资源包，换一套纸色与笔意。资源包可随时启用或停用，不必删除。', btn: '导入资源包' },
    shaderpacks: { label: '光影包', icon: 'cloud', emptyTitle: '尚无光影包', emptyDesc: '导入 .zip 光影包（需搭配 Iris / Oculus 等光影加载模组）。山光水色，由此不同。', btn: '导入光影包' },
    saves: { label: '存档', icon: 'scroll', emptyTitle: '尚无存档', emptyDesc: '导入世界存档文件夹，把走过的山河收进卷阁。导入存档时请选择包含 level.dat 的世界文件夹。', btn: '导入存档' },
  };

  function contentActions(kind) {
    const m = CONTENT_META[kind];
    const canDiscover = kind !== 'saves';
    return `
      ${canDiscover ? `<button class="btn btn-sm btn-accent" data-action="content-discover">${icon('cloud')}在线下载${m.label}</button>` : ''}
      <button class="btn btn-sm" data-action="content-import">${icon('upload')}${m.btn}</button>
      <button class="btn btn-sm" data-action="content-open-dir">${icon('folder')}打开文件夹</button>
      <button class="btn btn-sm btn-icon" data-action="content-refresh" title="刷新" aria-label="刷新">${icon('refresh')}</button>`;
  }

  function contentListHtml() {
    const kind = state.contentKind;
    const meta = CONTENT_META[kind];
    if (state.contentLoading && !state.contentItems.length) {
      return `<div class="empty"><div class="empty-art">${icon(meta.icon)}</div><div class="empty-title">正在翻开百宝阁…</div></div>`;
    }
    if (state.contentError) {
      return `<div class="alert error">${icon('info')}<div>${esc(state.contentError)}</div></div>`;
    }
    if (!state.contentItems.length) {
      return `<div class="empty">
        <div class="empty-art">${icon(meta.icon)}</div>
        <div class="empty-title">${meta.emptyTitle}</div>
        <div class="empty-desc">${meta.emptyDesc}</div>
        <div class="empty-actions">
          <button class="btn btn-accent" data-action="content-import">${icon('upload')}${meta.btn}</button>
          ${kind !== 'saves' ? `<button class="btn" data-action="content-discover">${icon('cloud')}在线下载${meta.label}</button>` : ''}
        </div>
      </div>`;
    }
    return state.contentItems.map((item) => {
      const title = item.meta?.title || item.baseName || item.name;
      const file = item.baseName && item.baseName !== title ? item.baseName : '';
      const desc = item.meta?.description || (kind === 'shaderpacks' ? '光影包 · 需在游戏内或光影加载模组中选择启用。' : '');
      const badges = [];
      if (item.meta?.loader) badges.push(`<span class="badge ${loaderBadgeClass(item.meta.loader)}">${esc(item.meta.loader)}</span>`);
      if (kind !== 'saves') badges.push(item.enabled ? `<span class="badge installed">已启用</span>` : `<span class="badge old">已停用</span>`);
      const iconName = kind === 'mods' ? 'box' : kind === 'resourcepacks' ? 'leaf' : kind === 'shaderpacks' ? 'cloud' : 'scroll';
      return `
      <article class="content-item${item.enabled ? '' : ' disabled'}">
        <div class="ci-icon">${icon(iconName)}</div>
        <div class="ci-main">
          <div class="ci-title-row"><span class="ci-title">${esc(title)}</span>${badges.join('')}</div>
          ${desc ? `<div class="ci-desc">${esc(desc)}</div>` : ''}
          <div class="ci-meta">
            ${file ? `<span>${esc(file)}</span>` : ''}
            ${item.meta?.version ? `<span>v${esc(item.meta.version)}</span>` : ''}
            <span>${fmtBytes(item.sizeBytes)}</span>
            <span>${fmtDate(new Date(item.mtime).toISOString(), '')}</span>
          </div>
        </div>
        <div class="ci-actions">
          ${kind !== 'saves' ? `<button class="ci-toggle${item.enabled ? ' on' : ''}" data-action="content-toggle" data-name="${esc(item.name)}">${icon(item.enabled ? 'check' : 'x')}${item.enabled ? '已启用' : '已停用'}</button>` : ''}
          <button class="btn btn-sm btn-icon btn-danger" data-action="content-delete" data-name="${esc(item.name)}" title="删除" aria-label="删除">${icon('trash')}</button>
        </div>
      </article>`;
    }).join('');
  }

  function contentHtml() {
    if (state.contentView === 'discover' && state.contentKind !== 'saves') return resourceDiscoverHtml();
    const meta = CONTENT_META[state.contentKind];
    const tabs = `<div class="seg" id="content-tabs">${Object.entries(CONTENT_META).map(([k, v]) => `<button class="seg-btn${state.contentKind === k ? ' active' : ''}" data-action="content-kind" data-value="${k}">${v.label}</button>`).join('')}</div>`;
    return `
    <div class="page content-page">
      ${pageHead('CONTENT · 百宝阁', '百宝', '模组 · 资源 · 光影 · 存档', '工欲善其事，必先利其器。把模组、材质、光影与旧日存档收进百宝阁，整理停当再启程。', contentActions(state.contentKind))}
      <div class="content-tabs">
        ${tabs}
        <span class="faint" style="font-size:12.5px">${esc(meta.label)} · 共 <b class="num" style="font-size:16px;font-weight:600;color:var(--ink)">${state.contentItems.length}</b> 件${api.isDesktopCore ? ' · ' + esc(state.versionsMeta?.effectiveGameDir || state.settings.gameDir) + (state.settings.versionIsolation ? '（版本隔离）' : '') : ''}</span>
      </div>
      <div class="content-list" id="content-list">${contentListHtml()}</div>
    </div>`;
  }

  // -------------------------------------------------------------------------
  // 在线寻源（Modrinth）：检索 / 版本选择 / 下载并导入
  // -------------------------------------------------------------------------
  function resLoaderBadgeClass(loader) {
    const s = String(loader || '').toLowerCase();
    if (s.includes('fabric') || s.includes('quilt')) return 'fabric';
    if (s.includes('forge')) return 'forge';
    return 'old';
  }

  function resourceGameVersionOptions() {
    const set = new Set();
    for (const v of state.installed || []) {
      if (v.inheritsFrom) set.add(v.inheritsFrom);
      const m = String(v.id || '').match(/^(\d+\.\d+(?:\.\d+)?|[0-9]{2}w\d{2}[a-z])/);
      if (m) set.add(m[1]);
    }
    if (state.res.gameVersion) set.add(state.res.gameVersion);
    for (const v of (state.manifest?.versions || []).filter((x) => x.type === 'release').slice(0, 24)) set.add(v.id);
    for (const v of ['26.4.1', '26.4', '1.21.11', '1.21.8', '1.21.1', '1.20.1']) set.add(v);
    return [...set].filter(Boolean).slice(0, 40);
  }

  function resourceBaseVersion() {
    const v = selectedVersion();
    if (v) {
      if (v.inheritsFrom) return v.inheritsFrom;
      const m = String(v.id || '').match(/^(\d+\.\d+(?:\.\d+)?|[0-9]{2}w\d{2}[a-z])/);
      if (m) return m[1];
    }
    return defaultVanillaId() || '26.4.1';
  }

  function resourceDefaultLoader() {
    const l = String(selectedVersion()?.loader || '').toLowerCase();
    if (l.includes('neoforge')) return 'neoforge';
    if (l.includes('forge')) return 'forge';
    if (l.includes('quilt')) return 'quilt';
    return 'fabric';
  }

  function ensureResourceDefaults() {
    const r = state.res;
    if (state.contentKind === 'saves') return;
    r.kind = state.contentKind;
    if (!r.inited) {
      r.gameVersion = resourceBaseVersion();
      r.loader = resourceDefaultLoader();
      r.inited = true;
    }
  }

  function resContextHtml() {
    const kind = state.contentKind;
    if (kind === 'saves') return '';
    const v = selectedVersion();
    const bits = [];
    if (api.platform === 'ios') {
      bits.push('iOS 端可以浏览 Modrinth，但受系统限制无法把资源导入本地游戏目录；请在电脑端下载使用');
    } else if (api.isMobileApp) {
      bits.push('Android 端会先尝试写入 PojavLauncher 游戏目录；若系统不允许，将保存到「下载/YunzhaoXiyue」并提示移动路径');
      bits.push('单个文件上限 160 MB，更大的资源请用电脑端下载');
    } else if (api.mode === 'demo') {
      bits.push('演示模式：检索与进度为真实界面演示，不会把文件写入本机磁盘');
    } else {
      const sep = String(state.settings.gameDir || '').includes('\\') ? '\\' : '/';
      bits.push(`下载后自动放入 <code>${esc(state.settings.gameDir)}${esc(sep)}${esc(kind)}</code>`);
      bits.push('自动校验 SHA-1 / SHA-512，已存在相同文件会跳过重复下载');
    }
    if (kind === 'mods') {
      bits.push('自动安装必选前置依赖（如 Fabric API）');
      if (v && String(v.loader || '原版') === '原版') bits.push('当前卷册是原版，装模组前请先安装 Fabric / Forge / NeoForge 加载器');
    } else if (kind === 'resourcepacks') {
      bits.push('导入后在游戏「选项 → 资源包」中启用');
    } else {
      bits.push('需搭配 Iris / Oculus 光影加载模组在游戏中选择启用');
    }
    return bits.map((b) => `<span>${b}</span>`).join('<i>·</i>');
  }

  function resStatusHtml(projectId) {
    const st = state.res.installs[projectId];
    if (!st) return '';
    if (st.phase === 'error') return `<div class="res-status error">${icon('info')}<span>${esc(st.message || '下载失败')}</span></div>`;
    if (st.phase === 'done' || st.phase === 'finishing') {
      if (st.phase === 'finishing') return `<div class="res-status">${icon('clock')}<span>收尾中…</span></div>`;
      const deps = st.deps ? ` · 含 ${st.deps} 个前置` : '';
      const warn = st.warnings ? ` · ${st.warnings} 个前置未装` : '';
      return `<div class="res-status ok">${icon('check-circle')}<span>${esc(st.message || '已导入')}${esc(deps)}${esc(warn)}</span></div>`;
    }
    const pct = Math.max(0, Math.min(100, Number(st.percent) || 0));
    let label;
    if (st.phase === 'resolve') label = '正在解析版本与前置依赖…';
    else if (st.phase === 'installed') label = `已写入 ${st.filename || ''}，准备下一项…`;
    else label = `${st.dependency ? '安装前置 ' : '下载 '}${st.filename || ''} ${pct}%`;
    return `<div class="res-progress-wrap"><div class="res-progress"><i style="width:${pct}%"></i></div><span class="res-progress-text">${esc(label)}</span></div>`;
  }

  function resPagerHtml(data) {
    const r = state.res;
    const total = Number(data.totalHits) || 0;
    const prev = Math.max(0, data.offset - r.limit);
    const next = data.offset + r.limit;
    const hasPrev = data.offset > 0;
    const hasNext = next < total;
    if (!hasPrev && !hasNext) return '';
    const dis = r.loading ? ' disabled' : '';
    return `<div class="res-pager">${hasPrev ? `<button class="btn btn-sm" data-action="res-page" data-offset="${prev}"${dis}>← 上一页</button>` : ''}${hasNext ? `<button class="btn btn-sm" data-action="res-page" data-offset="${next}"${dis}>下一页 →</button>` : ''}</div>`;
  }

  function resCardHtml(hit) {
    const st = state.res.installs[hit.id];
    const busy = Boolean(st && !['done', 'error'].includes(st.phase));
    const initial = firstChar(hit.title);
    const cats = (hit.categories || [])
      .filter((c) => !['fabric', 'forge', 'neoforge', 'quilt', 'minecraft'].includes(String(c).toLowerCase()))
      .slice(0, 3);
    const badges = [
      ...(hit.loaders || []).slice(0, 2).map((l) => `<span class="badge ${resLoaderBadgeClass(l)}">${esc(RES_LOADER_LABELS[l] || l)}</span>`),
      ...cats.map((c) => `<span class="res-cat">${esc(c)}</span>`),
    ];
    const versionsText = (hit.versions || []).length ? `适配 ${hit.versions.slice(0, 4).join(' / ')}` : '';
    return `
    <article class="res-item${busy ? ' busy' : ''}" data-res-id="${esc(hit.id)}">
      <div class="res-icon">
        <span class="res-icon-fallback">${esc(initial)}</span>
        ${hit.iconUrl ? `<img class="res-icon-img" src="${esc(hit.iconUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      </div>
      <div class="res-main">
        <div class="res-title-row">
          <span class="res-title">${esc(hit.title)}</span>
          ${hit.titleZh ? `<span class="res-zh" title="中文常用名">${esc(hit.titleZh)}</span>` : ''}
          ${badges.join('')}
        </div>
        <div class="res-meta">
          <span>${icon('user')}${esc(hit.author || '未知作者')}</span>
          <span>${icon('download')}${fmtCount(hit.downloads)} 次下载</span>
          ${hit.dateModified ? `<span>${icon('clock')}${esc(fmtDateShort(hit.dateModified))} 更新</span>` : ''}
        </div>
        ${hit.description ? `<div class="res-desc" title="${esc(hit.description)}">${esc(hit.description)}</div>` : ''}
        ${versionsText ? `<div class="res-versions-line">${icon('scroll')}${esc(versionsText)}</div>` : ''}
        <div class="res-status-holder">${resStatusHtml(hit.id)}</div>
      </div>
      <div class="res-actions">
        <button class="btn btn-accent btn-sm" data-action="res-install" data-id="${esc(hit.id)}" data-title="${esc(hit.title)}"${busy ? ' disabled' : ''}>${icon('download')}${busy ? '正在下载…' : '下载并导入'}</button>
        <button class="btn btn-sm" data-action="res-versions" data-id="${esc(hit.id)}" data-title="${esc(hit.title)}"${busy ? ' disabled' : ''}>${icon('scroll')}选版本</button>
      </div>
    </article>`;
  }

  function resResultsHtml() {
    const r = state.res;
    const meta = CONTENT_META[r.kind];
    if (r.loading && !r.data) {
      return `<div class="empty"><div class="empty-art">${icon('cloud')}</div><div class="empty-title">正在翻找 Modrinth 云阁…</div><div class="empty-desc">按「${esc(meta.label)}${r.gameVersion ? ` · ${esc(r.gameVersion)}` : ''}${r.kind === 'mods' && r.loader ? ` · ${esc(RES_LOADER_LABELS[r.loader] || r.loader)}` : ''}」检索中，请稍候。</div></div>`;
    }
    if (r.error) {
      return `<div class="alert error">${icon('info')}<div><b>检索失败：</b>${esc(r.error)}<div style="margin-top:8px"><button class="btn btn-sm" data-action="res-retry">${icon('refresh')}重试</button></div></div></div>`;
    }
    if (!r.data) {
      return `<div class="empty"><div class="empty-art">${icon('search')}</div><div class="empty-title">云阁寻宝</div><div class="empty-desc">输入关键词后按回车或点「检索」；也可以留空，直接看当前条件下最受欢迎的${esc(meta.label)}。</div></div>`;
    }
    const data = r.data;
    const total = Number(data.totalHits) || 0;
    const hits = data.hits || [];
    if (!hits.length) {
      const siEmpty = data.searchInfo || {};
      const noteEmpty = siEmpty.note ? `<div class="res-i18n-note" style="margin:6px auto 0">${esc(siEmpty.note)}</div>` : '';
      return `<div class="empty"><div class="empty-art">${icon('search')}</div><div class="empty-title">没有找到匹配的${esc(meta.label)}</div><div class="empty-desc">支持中文或英文关键词：${r.kind === 'mods' ? '如 钠 / sodium、机械动力 / create、暮色森林 / twilight forest、物品管理器 / jei' : r.kind === 'shaderpacks' ? '如 互补光影 / complementary、BSL / bsl、光子光影 / photon' : '如 生动动画 / fresh animations、忠实 / faithful、更好树叶 / better leaves'}；也可以切换游戏版本${r.kind === 'mods' ? ' / 加载器' : ''}${siEmpty.effectiveQuery && siEmpty.effectiveQuery !== siEmpty.input ? `；本次实际检索词「${esc(siEmpty.effectiveQuery)}」` : ''}。</div>${noteEmpty}<button class="btn btn-accent" data-action="res-retry">${icon('refresh')}重新检索</button></div>`;
    }
    const start = data.offset + 1;
    const end = Math.min(total, data.offset + hits.length);
    const loaderInfo = r.kind === 'mods' && r.loader ? ` · ${RES_LOADER_LABELS[r.loader] || r.loader}` : '';
    const si = data.searchInfo || {};
    const i18nNote = si.note ? `<span class="res-i18n-note">${esc(si.note)}</span>` : '';
    const effNote = si.effectiveQuery && si.input && si.effectiveQuery.toLowerCase() !== si.input.toLowerCase() ? `<span class="res-i18n-note">实际检索：${esc(si.effectiveQuery)}</span>` : '';
    return `
      <div class="res-results-head">
        <div><b class="num">${total}</b> 条结果 · 第 ${start}–${end} 条 <span class="faint">· ${esc(meta.label)}${r.gameVersion ? ` · Minecraft ${esc(r.gameVersion)}` : ''}${esc(loaderInfo)}</span>${r.loading ? '<span class="faint"> · 正在刷新…</span>' : ''}<div class="res-i18n-row">${i18nNote}${effNote}</div></div>
        ${resPagerHtml(data)}
      </div>
      <div class="res-list${r.loading ? ' is-loading' : ''}">${hits.map((h) => resCardHtml(h)).join('')}</div>
      <div class="res-pager res-pager-bottom">${resPagerHtml(data)}</div>`;
  }

  function resourceDiscoverHtml() {
    const kind = state.contentKind;
    const meta = CONTENT_META[kind];
    const r = state.res;
    const v = selectedVersion();
    const vLoader = v ? (v.loader || '原版') : '';
    const placeholder = kind === 'mods'
      ? '搜索模组（中英文均可：钠 / sodium、机械动力 / create、暮色森林 / twilight forest）'
      : kind === 'resourcepacks'
        ? '搜索资源包（中英文均可：生动动画 / Fresh Animations、忠实 / Faithful）'
        : '搜索光影包（中英文均可：互补光影 / Complementary、BSL、光子光影 / Photon）';
    const gvOptions = resourceGameVersionOptions().map((g) => `<option value="${esc(g)}"></option>`).join('');
    const loaderControl = kind === 'mods' ? `
      <label class="res-filter">
        <span>模组加载器</span>
        <select class="select input-sm" data-field="res-loader">
          ${Object.entries(RES_LOADER_LABELS).map(([val, label]) => `<option value="${val}"${r.loader === val ? ' selected' : ''}>${esc(label)}</option>`).join('')}
        </select>
      </label>` : `
      <div class="res-filter res-filter-note">
        <span>${kind === 'resourcepacks' ? '资源包' : '光影包'}适配</span>
        <b>按游戏版本自动匹配</b>
      </div>`;
    const sortOptions = Object.entries(RES_SORT_LABELS).map(([val, label]) => `<option value="${val}"${r.sort === val ? ' selected' : ''}>${esc(label)}</option>`).join('');
    return `
    <div class="page content-page">
      ${pageHead('CONTENT · 百宝阁 · 在线寻源', '寻源', `${meta.label} · 来自 Modrinth`, '从 Modrinth 检索模组、资源包与光影包，选好版本后一键下载并导入游戏目录；模组会自动校验哈希并安装必选前置依赖。', `
        <button class="btn btn-sm" data-action="content-back">← 返回百宝阁</button>
        <button class="btn btn-sm btn-icon" data-action="content-refresh" title="重新检索" aria-label="重新检索">${icon('refresh')}</button>`)}
      <div class="content-tabs">
        <div class="seg" id="content-tabs">${Object.entries(CONTENT_META).map(([k, v2]) => `<button class="seg-btn${state.contentKind === k ? ' active' : ''}" data-action="content-kind" data-value="${k}">${v2.label}</button>`).join('')}</div>
        <span class="faint res-scope">当前卷册：<b>${esc(v ? vTitle(v) : '未安装')}</b>${vLoader ? ` · ${esc(vLoader)}` : ''}${api.isDesktopCore ? ` · ${esc(state.settings.gameDir)}` : ''}</span>
      </div>
      <section class="res-panel card">
        <form class="res-search-row" data-form="res-search">
          <div class="search-box res-search-box">${icon('search')}<input class="input" data-field="res-query" value="${esc(r.query)}" placeholder="${esc(placeholder)}" maxlength="100" autocomplete="off" spellcheck="false"></div>
          <button class="btn btn-accent" type="submit">${icon('search')}检索</button>
        </form>
        <div class="res-filters">
          <label class="res-filter">
            <span>游戏版本</span>
            <input class="input input-sm" data-field="res-game" value="${esc(r.gameVersion)}" list="res-game-list" placeholder="26.4.1" maxlength="32" autocomplete="off" spellcheck="false">
            <datalist id="res-game-list">${gvOptions}</datalist>
          </label>
          ${loaderControl}
          <label class="res-filter">
            <span>排序</span>
            <select class="select input-sm" data-field="res-sort">${sortOptions}</select>
          </label>
          <div class="res-source-chip"><span class="badge installed">Modrinth</span><span class="badge old">SHA 校验</span><span class="badge old">自动装前置</span></div>
        </div>
        <div class="res-context">${resContextHtml()}</div>
      </section>
      <div id="res-results" class="res-results">${resResultsHtml()}</div>
    </div>`;
  }

  async function runResourceSearch(opts = {}) {
    const r = state.res;
    if (state.contentKind === 'saves') return;
    r.kind = state.contentKind;
    if (opts.offset != null) r.offset = Math.max(0, Number(opts.offset) || 0);
    if (r.data && r.data.kind !== r.kind) { r.data = null; r.searched = false; r.offset = 0; }
    const gv = String(r.gameVersion || '').trim();
    const seq = ++r.reqSeq;
    r.loading = true;
    r.error = null;
    if (state.route === 'content' && state.contentView === 'discover') render({ preserveScroll: true });
    try {
      const res = await api.resources.search({
        kind: r.kind, query: r.query, gameVersion: gv,
        loader: r.kind === 'mods' ? r.loader : '', index: r.sort,
        offset: r.offset, limit: r.limit,
      });
      if (seq !== r.reqSeq) return;
      r.data = res;
      r.searched = true;
      r.loading = false;
      r.error = null;
    } catch (err) {
      if (seq !== r.reqSeq) return;
      r.loading = false;
      r.error = err.message || String(err);
      r.data = null;
      r.searched = true;
    }
    if (state.route === 'content' && state.contentView === 'discover') render({ preserveScroll: true });
  }

  async function openResVersions(projectId, title) {
    state.res.versions = { projectId, title, loading: true, error: null, list: [] };
    openModal({ type: 'res-versions' });
    const r = state.res;
    const kind = r.kind;
    const gv = r.gameVersion;
    const ld = kind === 'mods' ? r.loader : '';
    try {
      const res = await api.resources.versions({ projectId, kind, gameVersion: gv, loader: ld });
      if (state.res.versions.projectId !== projectId) return;
      state.res.versions.list = res.versions || [];
      state.res.versions.loading = false;
    } catch (err) {
      if (state.res.versions.projectId !== projectId) return;
      state.res.versions.loading = false;
      state.res.versions.error = err.message || String(err);
    }
    if (state.modal && state.modal.type === 'res-versions') renderModal();
  }

  function updateResProgressDom(projectId) {
    if (state.route !== 'content' || state.contentView !== 'discover') return;
    const card = viewEl.querySelector(`.res-item[data-res-id="${String(projectId).replace(/["\\]/g, '')}"]`);
    if (!card) return;
    const holder = card.querySelector('.res-status-holder');
    if (holder) holder.innerHTML = resStatusHtml(projectId);
    const st = state.res.installs[projectId];
    const busy = Boolean(st && !['done', 'error'].includes(st.phase));
    const btn = card.querySelector('[data-action="res-install"]');
    if (btn) {
      btn.disabled = busy;
      btn.innerHTML = `${icon('download')}${busy ? '正在下载…' : '下载并导入'}`;
    }
    const vb = card.querySelector('[data-action="res-versions"]');
    if (vb) vb.disabled = busy;
    if (busy) card.classList.add('busy'); else card.classList.remove('busy');
  }

  async function startResourceInstall(projectId, title, versionId) {
    if (state.contentKind === 'saves') return;
    const r = state.res;
    const targetKey = projectId || versionId;
    if (!targetKey) return;
    const cur = r.installs[targetKey];
    if (cur && !['done', 'error'].includes(cur.phase)) return;
    const kind = r.kind;
    const gameVersion = r.gameVersion;
    const loader = kind === 'mods' ? r.loader : '';
    const requestId = `res-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    r.pending[requestId] = targetKey;
    r.installs[targetKey] = { requestId, phase: 'resolve', percent: 0, message: '准备下载…', title };
    updateResProgressDom(targetKey);
    if (state.route === 'content' && state.contentView === 'discover') render({ preserveScroll: true });
    try {
      const res = await api.resources.install({ kind, projectId: projectId || undefined, versionId: versionId || undefined, gameVersion, loader, requestId });
      delete r.pending[requestId];
      const installed = res.installed || [];
      const main = installed.find((x) => !x.dependency) || installed[0] || {};
      const deps = installed.filter((x) => x.dependency);
      const warnings = res.warnings || [];
      const mobile = res.mobile || null;
      const doneMsg = mobile && !mobile.direct ? `已下载到手机：${main.filename || title}` : (mobile && mobile.direct ? `已导入手机游戏目录：${main.filename || title}` : `已导入 ${main.filename || title}`);
      r.installs[targetKey] = { phase: 'done', percent: 100, requestId, message: doneMsg, deps: deps.length, warnings: warnings.length };
      api.content.list(kind).then((listRes) => {
        const items = listRes.items || [];
        state.contentCache.set(kind, items);
        if (state.contentKind === kind) state.contentItems = items;
        if (kind === 'mods') state.contentStats.mods = items.length;
      }).catch(() => {});
      if (mobile && !mobile.direct) {
        const files = mobile.files || [];
        const rows = files.map((f) => `<li><b>${esc(f.filename)}</b><br><span class="faint">${esc(f.path || '')}</span></li>`).join('');
        openModal({
          type: 'info',
          title: '资源已下载到手机',
          html: `<p>Android 不允许云昭直接写入 PojavLauncher 的私有游戏目录，文件已保存到系统下载目录：</p><ul class="res-mobile-list">${rows}</ul><p>请用系统文件管理器把它移动到 PojavLauncher 游戏目录的 <code>${esc(kind)}</code> 文件夹（通常在 <code>Android/data/net.kdt.pojavlaunch/files/.minecraft/${esc(kind)}</code>）。移动后再启动游戏即可生效。</p><p class="form-hint">${esc(mobile.message || '')}</p>`,
        });
      } else if (mobile && mobile.direct) {
        toast(doneMsg);
      } else {
        let msg = `已导入 ${main.filename || title}`;
        if (deps.length) msg += `，连同 ${deps.length} 个前置依赖`;
        if (warnings.length) msg += `（${warnings.length} 个前置未安装）`;
        toast(msg);
      }
      if (warnings.length) {
        const rows = warnings.map((w) => `<li><b>${esc(w.title || w.projectId || '前置')}</b>：${esc(w.message || '')}</li>`).join('');
        openModal({
          type: 'info',
          title: '部分前置依赖未安装',
          html: `<p>主资源已导入（${esc(main.filename || title)}），但以下前置依赖未能自动安装，可能导致游戏内无法正常加载：</p><ul class="res-mobile-list">${rows}</ul><p class="form-hint">可在本页按名称搜索这些前置并手动下载，或检查游戏版本与加载器是否匹配。</p>`,
        });
      }
    } catch (err) {
      delete r.pending[requestId];
      r.installs[targetKey] = { phase: 'error', requestId, message: err.message || String(err) };
      handleActionError(err);
    }
    updateResProgressDom(targetKey);
    if (state.route === 'content' && state.contentView === 'discover') render({ preserveScroll: true });
  }

  async function loadContent(kind, opts = {}) {
    state.contentKind = kind;
    const cached = state.contentCache.get(kind);
    if (cached && !opts.force) {
      state.contentItems = cached;
      state.contentLoading = false;
      state.contentError = null;
    } else {
      state.contentItems = [];
      state.contentLoading = true;
      state.contentError = null;
    }
    if (state.route === 'content') render({ preserveScroll: true });
    try {
      const res = await api.content.list(kind);
      const items = res.items || [];
      if (state.contentKind === kind) {
        state.contentItems = items;
        state.contentError = null;
        state.contentLoading = false;
        state.contentCache.set(kind, items);
        state.contentStats[kind === 'saves' ? 'saves' : kind === 'mods' ? 'mods' : 'other'] = items.length;
      }
      if (state.route === 'content') render({ preserveScroll: true });
    } catch (err) {
      if (state.contentKind === kind) {
        state.contentLoading = false;
        state.contentError = err.message || String(err);
        state.contentItems = [];
      }
      if (state.route === 'content') render({ preserveScroll: true });
    }
  }

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------
  function accountsListHtml() {
    const accounts = state.settings.accounts || [];
    if (!accounts.length) return `<div class="faint" style="font-size:12.5px;padding:6px 2px">尚无账户，添加一个离线昵称即可启程。</div>`;
    return accounts.map((a) => {
      const active = a.id === state.settings.activeAccountId;
      return `
      <div class="account-row${active ? ' active' : ''}" data-action="set-active-account" data-id="${esc(a.id)}" role="button" tabindex="0">
        <span class="avatar">${esc(firstChar(a.name))}</span>
        <span class="account-row-text"><b>${esc(a.name)}</b><em>${a.type === 'microsoft' ? 'Microsoft 正版' : '离线账户'} · ${esc(String(a.uuid || '').slice(0, 8))}…</em></span>
        ${active ? `<span class="badge installed">当前</span>` : ''}
        <button class="btn btn-sm btn-icon btn-ghost" data-action="remove-account" data-id="${esc(a.id)}" title="移除账户" aria-label="移除账户">${icon('trash')}</button>
      </div>`;
    }).join('');
  }

  function msBoxHtml() {
    const ms = state.ms;
    if (!api.isDesktopCore) {
      return `<div class="ms-box">
        <div class="ms-box-title">${icon('user')}微软正版登录</div>
        <div class="ms-box-desc">${api.mode === 'mobile'
          ? '移动端不直接连接微软登录；可在桌面端完成正版登录，或在手机运行引擎（PojavLauncher / FCL）内登录微软账户。当前离线账户与偏好可正常管理。'
          : '演示模式不连接微软账户；在 Windows / Linux 桌面端中，可填写 Azure 应用 ID 后通过设备码登录正版账户。'}</div>
      </div>`;
    }
    if (ms.phase === 'waiting' && ms.device) {
      const d = ms.device;
      return `<div class="ms-box" id="ms-box">
        <div class="ms-box-title">${icon('user')}微软正版登录 · 等待授权</div>
        <div class="device-code">
          <b>${esc(d.userCode)}</b>
          <button data-action="ms-copy-code" data-code="${esc(d.userCode)}">${icon('box')}复制设备码</button>
        </div>
        <div class="ms-box-desc">在浏览器中打开下方页面，输入上面的设备码并登录 Microsoft / Xbox 账户。授权完成后本页会自动继续。</div>
        <div class="inline-add">
          <button class="btn btn-primary" style="flex:1" data-action="ms-open-link" data-url="${esc(d.verificationUri)}">${icon('external')}打开授权页面</button>
          <button class="btn" data-action="ms-cancel">取消</button>
        </div>
        <div class="form-hint">设备码有效期约 ${Math.round((d.expiresIn || 900) / 60)} 分钟；请勿将此码告诉他人。</div>
      </div>`;
    }
    const disabled = ms.phase === 'starting';
    return `<div class="ms-box" id="ms-box">
      <div class="ms-box-title">${icon('user')}微软正版登录（设备码）</div>
      <div class="ms-box-desc">输入你自己的 Azure 应用（客户端）ID，获取设备码后在浏览器完成授权。正版账户可进入正版服务器；令牌仅保存在本机。</div>
      <div class="inline-add">
        <input class="input input-sm" id="ms-client-id" data-field="ms-client-id" placeholder="Azure 应用客户端 ID（UUID）" value="${esc(state.settings.microsoftClientId || ms.clientId || '')}" autocomplete="off" spellcheck="false">
        <button class="btn btn-sm" data-action="ms-start" ${disabled ? 'disabled' : ''}>${disabled ? '正在获取…' : '获取设备码'}</button>
      </div>
      ${ms.phase === 'error' && ms.error ? `<div class="form-error">${esc(ms.error)}</div>` : ''}
      <div class="form-hint">还没有 Azure 应用？可在 Azure 门户免费注册个人应用并启用「个人 Microsoft 账户」，将重定向 URI 设为公共客户端即可。此流程不会索取或保存你的密码。</div>
    </div>`;
  }

  function javaListHtml() {
    if (state.javaLoading) return `<div class="java-item"><span>正在识别本机 Java…</span></div>`;
    if (!state.javaList.length) return `<div class="java-item"><span>${api.isDesktopCore ? '未检测到可用 Java；启动时会自动下载 Eclipse Temurin JRE。' : '演示/移动端不扫描本机 Java。'}</span></div>`;
    return state.javaList.slice(0, 5).map((j) => {
      const src = { bundled: '内置', managed: '托管', custom: '自定义', auto: '自动' }[j.source] || '自动';
      return `<div class="java-item"><b>Java ${j.major}</b><span title="${esc(j.path)}">${esc(j.vendor)} ${esc(j.version)} · ${esc(j.path)}</span><em class="badge old" style="font-style:normal">${src}</em></div>`;
    }).join('');
  }

  // -------------------------------------------------------------------------
  // 更新与热更新
  // -------------------------------------------------------------------------
  async function loadUpdateInfo() {
    try {
      const info = await api.updates?.info?.();
      if (info) {
        state.updates.info = info;
        if (state.appInfo && info.builtinVersion) {
          state.appInfo.builtinVersion = info.builtinVersion;
          if (!info.hotfixVersion) state.appInfo.hotfixVersion = '';
        }
      }
    } catch (_) { /* ignore */ }
    return state.updates.info;
  }

  // ---- 更新推送图标：标题栏提示胶囊 + 侧栏/底栏「案头」红点 ----
  const UPDATE_PUSH_KEY = 'moyun.updatePush';
  function readUpdatePush() {
    try { return JSON.parse(localStorage.getItem(UPDATE_PUSH_KEY) || 'null'); } catch (_) { return null; }
  }
  function writeUpdatePush(v) {
    try {
      if (v) localStorage.setItem(UPDATE_PUSH_KEY, JSON.stringify(v));
      else localStorage.removeItem(UPDATE_PUSH_KEY);
    } catch (_) { /* ignore */ }
  }
  function rememberUpdatePush(version) {
    if (!version) return;
    writeUpdatePush({ version: String(version), at: Date.now(), dismissed: false });
  }
  function updatePushState() {
    if (IS_TRIAL) return null;
    const up = state.updates || {};
    if (up.applying) return { mode: 'applying', text: '正在热更新…', icon: 'refresh', dot: true };
    if (up.result && up.result.hasUpdate) return { mode: 'available', text: `发现新版本 v${up.result.latestVersion}`, icon: 'download', dot: true };
    const cur = state.appInfo?.hotfixVersion || state.appInfo?.version || api.version || '';
    const push = readUpdatePush();
    if (push && push.version) {
      if (push.dismissed && push.version === cur) return null; // 当前版本已点开看过，不再提示
      if (!push.dismissed && (!cur || cur === push.version)) return { mode: 'updated', text: `已更新至 v${push.version}`, icon: 'check-circle', dot: true };
    }
    // 旧版本自动热更新重启后尚未写入 localStorage：直接依据热更激活时间给出「已更新」提示（3 天内有效）
    const hf = up.info && up.info.hotfix;
    if (hf && hf.active && hf.hotfixVersion && hf.activatedAt) {
      const at = new Date(hf.activatedAt).getTime();
      const age = Date.now() - at;
      if (cur === hf.hotfixVersion && age >= 0 && age < 3 * 24 * 3600 * 1000) {
        return { mode: 'updated', text: `已更新至 v${hf.hotfixVersion}`, icon: 'check-circle', dot: true };
      }
    }
    return null;
  }
  function renderUpdateBadge() {
    if (IS_TRIAL) {
      const tb = $('#titlebar-update'); if (tb) tb.hidden = true;
      const mb = $('#mh-update'); if (mb) mb.hidden = true;
      $$('[data-udot]').forEach((el) => { el.hidden = true; });
      return;
    }
    const st = updatePushState();
    const btn = $('#titlebar-update');
    if (btn) {
      btn.hidden = !st;
      btn.classList.toggle('updated', st?.mode === 'updated');
      btn.classList.toggle('applying', st?.mode === 'applying');
      if (st) {
        const txt = $('#titlebar-update-text');
        if (txt) txt.textContent = st.text;
        const use = btn.querySelector('use');
        if (use) use.setAttribute('href', `#i-${st.icon}`);
        btn.setAttribute('aria-label', st.text);
        btn.title = st.mode === 'updated' ? `${st.text} · 点击查看更新说明` : `${st.text} · 点击前往案头更新`;
      }
    }
    const mbtn = $('#mh-update');
    if (mbtn) {
      mbtn.hidden = !st;
      mbtn.classList.toggle('updated', st?.mode === 'updated');
      if (st) {
        mbtn.title = st.text;
        mbtn.setAttribute('aria-label', st.text);
        const use = mbtn.querySelector('use');
        if (use) use.setAttribute('href', `#i-${st.icon}`);
      }
    }
    $$('[data-udot]').forEach((el) => { el.hidden = !st || !st.dot; });
  }
  async function openUpdateFromBadge() {
    const st = updatePushState();
    if (st?.mode === 'updated') {
      const cur = state.appInfo?.hotfixVersion || state.appInfo?.version || api.version || '';
      const ver = String(st.text || '').replace(/^已更新至 v/, '') || cur;
      writeUpdatePush({ version: ver, at: Date.now(), dismissed: true });
    }
    navigate('settings');
    setTimeout(() => {
      const card = $('#update-card');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 140);
    renderUpdateBadge();
  }

  function updateProgressHtml() {
    const up = state.updates;
    const p = up.progress;
    if (!up.applying && !p) return '';
    const pct = Math.max(0, Math.min(100, Math.round(p?.percent || 0)));
    return `<div class="progress-card update-progress">
      <div class="progress-head">
        <div class="progress-title">${icon('refresh')}<span>${esc(p?.message || '正在准备热更新…')}</span></div>
        <span class="progress-pct">${pct}<small style="font-size:12px;font-weight:400;color:var(--ink-4)">%</small></span>
      </div>
      <div class="progress-track"><div class="progress-fill${pct >= 100 ? ' done' : ''}" style="width:${pct}%"></div></div>
    </div>`;
  }

  function updateStatusHtml() {
    const up = state.updates;
    const res = up.result;
    const isIOS = api.platform === 'ios';
    const isDemo = api.mode === 'demo';
    if (up.checking) {
      return `<div class="update-status"><span class="update-spin">${icon('refresh')}</span>正在读取更新清单…</div>`;
    }
    if (up.error) {
      return `<div class="alert error">${icon('info')}<div>检查更新失败：${esc(up.error)}</div></div>`;
    }
    if (!res) {
      return `<div class="update-status faint">默认从 GitHub 仓库 <code>shengtsxk/yunzhao-xiyue</code> 的 <code>launcher/hotfix/latest.json</code> 检查热更新；点击「检查更新」立即查询。</div>`;
    }
    if (!res.configured) {
      return `<div class="update-status faint">尚未配置更新地址。填入上方地址并保存后，再点「检查更新」。</div>`;
    }
    if (res.hasUpdate) {
      const notes = String(res.notes || '').trim();
      const sizeText = res.size ? ` · 更新包 ${fmtBytes(res.size)}` : '';
      const verifyText = res.sha256 ? ' · 已提供 SHA-256 校验' : ' · 清单未提供 SHA-256';
      const actionBtn = isIOS
        ? `<div class="form-hint" style="margin-top:8px">iOS 受系统沙盒限制仅支持检查更新，暂不能应用内热更新；请安装新版应用包。</div>`
        : isDemo
          ? `<div class="form-hint" style="margin-top:8px">演示模式不会真正写入热更新；请在桌面端或 Android 端应用。</div>`
          : `<button class="btn btn-accent" data-action="apply-update" ${state.updates.applying ? 'disabled' : ''}>${icon(state.updates.applying ? 'refresh' : 'download')}${state.updates.applying ? '正在热更新…' : '立即热更新'}</button>`;
      return `<div class="update-box">
        <div class="update-box-head"><span class="badge installed">发现新版本</span><b>v${esc(res.latestVersion)}</b><span class="faint">当前 v${esc(res.currentVersion)}${esc(sizeText)}${esc(verifyText)}</span></div>
        ${notes ? `<div class="update-notes">${esc(notes).replace(/\n/g, '<br>')}</div>` : ''}
        <div class="update-box-actions">${actionBtn}</div>
      </div>`;
    }
    return `<div class="alert jade">${icon('check-circle')}<div>已是最新版本（v${esc(res.currentVersion)}）${res.latestVersion && res.latestVersion !== res.currentVersion ? ` · 更新源最新为 v${esc(res.latestVersion)}` : ''}。</div></div>`;
  }

  function updatesCardHtml() {
    const up = state.updates;
    const info = up.info || {};
    const current = state.appInfo?.version || info.currentVersion || api.version || '1.4.5';
    if (IS_TRIAL) {
      return `
      <section class="set-card card update-card" id="update-card">
        <div class="set-head"><span class="seal">试</span><div><h3>${esc(CHANNEL_LABEL)} · 不推送更新</h3><p>TRIAL CHANNEL · 独立体验版本，不检查、不推送、不自动热更新</p></div></div>
        <div class="set-body">
          <div class="set-row stack">
            <div class="set-row-info"><b>当前版本</b>
              <span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px">
                <span class="update-version">v${esc(current)}</span>
                <span class="badge installed">${esc(CHANNEL_LABEL)}</span>
              </span>
            </div>
          </div>
          <div class="set-row stack">
            <div class="set-row-info"><b>更新策略</b><span>体验服不会查询更新清单，不会在标题栏/侧栏显示更新提示，也不会自动下载或应用热更新；本地残留的旧热更目录同样会被忽略，始终运行安装包内置版本。</span></div>
          </div>
          <div class="set-row stack">
            <div class="set-row-info"><b>曦月殿</b><span>《中国古代模拟器》已开放：剧本模式（3D 华夏沙盘）与争雄模式（全中国 984 城）均可直接进入游玩。</span></div>
          </div>
        </div>
      </section>`;
    }
    const builtin = info.builtinVersion || state.appInfo?.builtinVersion || current;
    const hotfixVersion = state.appInfo?.hotfixVersion || info.hotfixVersion || '';
    const isDemo = api.mode === 'demo';
    const isIOS = api.platform === 'ios';
    const urlValue = state.settings.updateUrl || '';
    const defaultUrl = info.defaultUpdateUrl || 'https://raw.githubusercontent.com/shengtsxk/yunzhao-xiyue/main/launcher/hotfix/latest.json';
    const effectiveUrl = info.effectiveUpdateUrl || urlValue || defaultUrl;
    const autoOn = state.settings.autoUpdate !== false;
    return `
    <section class="set-card card update-card" id="update-card">
      <div class="set-head"><span class="seal">新</span><div><h3>更新与热更新</h3><p>UPDATE &amp; HOTFIX · 检查更新，在线热修复</p></div></div>
      <div class="set-body">
        <div class="set-row stack">
          <div class="set-row-info"><b>当前版本</b>
            <span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px">
              <span class="update-version">v${esc(current)}</span>
              ${hotfixVersion ? `<span class="badge installed">热更新 v${esc(hotfixVersion)} 生效中</span>` : '<span class="badge old">内置版本</span>'}
              <span class="faint" style="font-size:12px">内置版本 v${esc(builtin)}</span>
            </span>
          </div>
          ${hotfixVersion && !isDemo ? `<div class="set-row-control"><button class="btn btn-sm" data-action="clear-hotfix">${icon('trash')}清除热更新并恢复内置版本</button></div>` : ''}
        </div>
        <div class="set-row">
          <div class="set-row-info"><b>启动时自动热更新</b><span>启动器就绪后自动检查默认 GitHub 清单；发现新版自动下载、SHA-256 校验并激活。桌面端自动重启生效，Android 端自动刷新界面。</span></div>
          <div class="set-row-control">
            <label class="check-row"><input type="checkbox" data-setting="autoUpdate" ${autoOn ? 'checked' : ''}><span class="check-box">${icon('check')}</span><span>${autoOn ? '已开启' : '已关闭'}</span></label>
          </div>
        </div>
        <div class="set-row stack">
          <div class="set-row-info"><b>更新地址</b><span>留空即使用默认的 GitHub 仓库 <code>shengtsxk/yunzhao-xiyue</code> 热更清单；也可填写基址（自动补 <code>/latest.json</code>）或完整清单地址以覆盖。</span></div>
          <input class="input input-sm" data-setting="updateUrl" value="${esc(urlValue)}" placeholder="${esc(defaultUrl)}" autocomplete="off" spellcheck="false" aria-label="更新地址">
          <div class="form-hint">当前生效地址：<code>${esc(effectiveUrl)}</code>${urlValue ? '（自定义）' : '（默认）'}。清单 <code>latest.json</code> 字段：<code>version</code>、<code>zipUrl</code>（可相对路径）、<code>sha256</code>、<code>notes</code>、<code>size</code>、<code>minVersion</code>。更新包内需包含 <code>src/main</code> 与 <code>src/renderer</code>（以及 Android 的 <code>www</code>），无需重新安装。</div>
        </div>
        <div class="set-row stack">
          <div class="set-row-control" style="width:100%;display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-accent" data-action="check-update" ${up.checking || up.applying ? 'disabled' : ''}>${icon('refresh')}${up.checking ? '正在检查更新…' : '检查更新'}</button>
            <span class="form-hint" style="margin:0;align-self:center">${isIOS ? 'iOS 端可检查更新并查看说明。' : isDemo ? '演示模式仅演示检查流程，不写入热更新。' : '桌面端与 Android 端支持应用内热更新，应用后自动重启 / 刷新。'}</span>
            ${up.restartReady && !isDemo && !isIOS ? `<button class="btn btn-sm" data-action="restart-hotfix">${icon('refresh')}重启应用 v${esc(up.restartReady)}</button>` : ''}
          </div>
          ${up.autoError ? `<div class="form-hint" style="margin:0">上次自动检查未成功（${esc(up.autoError)}），不影响手动检查与游戏启动。</div>` : ''}
          ${updateStatusHtml()}
          <div id="update-progress-host">${updateProgressHtml()}</div>
        </div>
      </div>
    </section>`;
  }

  async function checkUpdates(opts = {}) {
    if (IS_TRIAL) { toast(`${CHANNEL_LABEL}不检查、不推送更新`); return; }
    const up = state.updates;
    if (up.checking || up.applying) return;
    if (state.route !== 'settings') {
      navigate('settings');
      await new Promise((r) => setTimeout(r, 60));
    }
    const urlInput = $('[data-setting="updateUrl"]');
    if (urlInput && urlInput.value.trim() !== String(state.settings.updateUrl || '').trim()) {
      await saveSetting({ updateUrl: urlInput.value.trim() });
    }
    up.checking = true;
    up.error = null;
    up.progress = null;
    if (state.route === 'settings') render({ preserveScroll: true });
    try {
      const res = await api.updates.check(state.settings.updateUrl || '');
      up.result = res;
      if (res.info) up.info = res.info;
      renderUpdateBadge();
      if (!res.configured) toast('尚未配置更新地址，请先填写更新地址');
      else if (res.hasUpdate) toast(`发现新版本 v${res.latestVersion}`);
      else toast(`当前已是最新版本 v${res.currentVersion}`);
    } catch (err) {
      up.error = err.message || String(err);
      up.result = null;
      toast(up.error, 'error');
    } finally {
      up.checking = false;
      renderUpdateBadge();
      if (state.route === 'settings') {
        render({ preserveScroll: true });
        if (opts.scroll) setTimeout(() => $('#update-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      }
    }
  }

  async function applyPendingUpdate() {
    if (IS_TRIAL) { toast(`${CHANNEL_LABEL}不应用热更新`); return; }
    const up = state.updates;
    if (up.applying) return;
    if (api.platform === 'ios') { toast('iOS 端仅支持检查更新，暂不支持应用内热更新', 'error'); return; }
    if (api.mode === 'demo') { toast('演示模式不写入热更新，请在桌面端或 Android 端使用'); return; }
    const manifest = up.result?.manifest;
    if (!manifest || !manifest.zipUrl) { toast('请先检查更新并确认更新清单包含 zipUrl', 'error'); return; }
    up.applying = true;
    up.error = null;
    up.progress = { phase: 'prepare', message: '准备下载热更新包…', percent: 2 };
    if (state.route === 'settings') render({ preserveScroll: true });
    try {
      const res = await api.updates.apply(manifest);
      up.progress = { phase: 'done', message: '热更新已就绪', percent: 100 };
      up.result = { ...up.result, hasUpdate: false, currentVersion: res.version || manifest.version, latestVersion: manifest.version };
      state.appInfo.hotfixVersion = res.version || manifest.version;
      state.appInfo.version = res.version || manifest.version;
      rememberUpdatePush(res.version || manifest.version);
      await loadUpdateInfo();
      up.applying = false;
      renderUpdateBadge();
      toast(`热更新 v${manifest.version} 已就绪${api.isDesktopCore ? '，即将重启以加载新版本…' : ''}`);
      if (state.route === 'settings') render({ preserveScroll: true });
      if (api.isDesktopCore) {
        await new Promise((r) => setTimeout(r, 650));
        await api.updates.restart(300);
      }
    } catch (err) {
      up.applying = false;
      up.error = err.message || String(err);
      up.progress = null;
      toast(up.error, 'error');
      if (state.route === 'settings') render({ preserveScroll: true });
    }
  }

  async function restartForHotfix() {
    try {
      if (api.isDesktopCore) await api.updates.restart(200);
      else await api.updates.restart();
    } catch (_) { /* ignore */ }
  }

  // 启动时自动热更新：静默检查 → 有新版则自动下载校验 → 激活 → 桌面重启 / Android 刷新
  async function autoCheckUpdates() {
    const up = state.updates;
    if (IS_TRIAL) { renderUpdateBadge(); return; }
    if (up.autoRunning || up.checking || up.applying) return;
    if (api.mode === 'demo') return;
    // 即使关闭了「启动时自动热更新」，也静默查询一次清单，只为在标题栏/案头推送更新图标；不会自动应用。
    const autoApply = Boolean(state.settings && state.settings.autoUpdate !== false) && api.platform !== 'ios';
    up.autoRunning = true;
    up.autoError = '';
    try {
      const res = await api.updates.check('');
      if (res.info) up.info = res.info;
      if (!res.hasUpdate) {
        if (!up.result) up.result = res;
        renderUpdateBadge();
        return;
      }
      up.result = res;
      renderUpdateBadge();
      if (!autoApply) return;
      if (!res.manifest || !res.manifest.zipUrl) {
        up.autoError = '更新清单缺少 zipUrl';
        return;
      }
      up.applying = true;
      up.progress = { phase: 'prepare', message: `发现新版本 v${res.latestVersion}，正在后台自动热更新…`, percent: 2 };
      renderUpdateBadge();
      toast(`发现新版本 v${res.latestVersion}，正在后台自动热更新…`);
      if (state.route === 'settings') render({ preserveScroll: true });
      const applied = await api.updates.apply(res.manifest);
      const newVer = applied.version || res.latestVersion;
      up.result = { ...res, hasUpdate: false, currentVersion: newVer, latestVersion: res.latestVersion };
      up.progress = { phase: 'done', message: '热更新已就绪', percent: 100 };
      state.appInfo.hotfixVersion = newVer;
      state.appInfo.version = newVer;
      up.restartReady = newVer;
      rememberUpdatePush(newVer);
      await loadUpdateInfo();
      const gameBusy = state.launch.state === 'preparing' || state.launch.state === 'running';
      if (api.isDesktopCore) {
        if (gameBusy) {
          toast(`热更新 v${newVer} 已就绪；游戏结束后请重启启动器生效`);
        } else {
          toast(`热更新 v${newVer} 已就绪，即将自动重启生效…`);
          setTimeout(() => { restartForHotfix(); }, 2200);
        }
      } else {
        toast(`热更新 v${newVer} 已应用，正在刷新界面…`);
        setTimeout(() => { restartForHotfix(); }, 1000);
      }
    } catch (err) {
      up.autoError = (err && err.message) || String(err);
      console.warn('[auto-update]', up.autoError);
    } finally {
      up.autoRunning = false;
      up.applying = false;
      renderUpdateBadge();
      if (state.route === 'settings') render({ preserveScroll: true });
    }
  }

  function clearHotfixAction() {
    const builtin = state.updates.info?.builtinVersion || state.appInfo?.builtinVersion || api.version;
    confirmDialog({
      title: '清除热更新',
      html: `确定要删除已下载的热更新并恢复内置版本 <strong>v${esc(builtin)}</strong> 吗？<br><span class="faint">启动器将自动重启 / 刷新界面以加载内置版本。</span>`,
      confirmText: '清除并恢复',
      onConfirm: async () => {
        try {
          const res = await api.updates.clear();
          state.updates.info = res || state.updates.info;
          state.updates.result = null;
          state.appInfo.hotfixVersion = '';
          state.appInfo.version = state.updates.info?.builtinVersion || builtin;
          writeUpdatePush(null);
          renderUpdateBadge();
          toast('已清除热更新，正在恢复内置版本…');
          if (api.isDesktopCore) {
            await new Promise((r) => setTimeout(r, 350));
            await api.updates.restart(250);
          } else if (api.isAndroidApp || api.platform === 'android') {
            setTimeout(() => api.updates.restart(), 300);
          } else if (state.route === 'settings') {
            render({ preserveScroll: true });
          }
        } catch (err) { toast(err.message || '清除热更新失败', 'error'); }
      },
    });
  }

  async function renameVersion(versionId, rawName) {
    const clean = Array.from(String(rawName || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 32).join('').trim();
    try {
      const res = await api.versions.rename(versionId, clean);
      if (res && res.aliases) state.settings.versionAliases = res.aliases;
      closeModal();
      await refreshInstalled();
      toast(res && res.alias ? `已命名为「${res.alias}」` : '已恢复原始版本名称');
      renderChrome();
      if (state.route === 'versions' || state.route === 'home') render({ preserveScroll: true });
      if (state.route === 'download') { patchDlList(); patchDlDetail(); }
    } catch (err) {
      toast(err.message || '重命名失败', 'error');
    }
  }

  // -------------------------------------------------------------------------
  // 联机（陶瓦联机 Terracotta，基于 EasyTier）
  // -------------------------------------------------------------------------
  const NET_EXCEPTION_TEXT = {
    0: '无法连接房主：房间已关闭或网络不稳定，请确认双方都在线后重试。',
    1: '与房主的连接中断：请检查网络后重新加入。',
    2: '本机联机组件（EasyTier）异常退出，请返回大厅重试。',
    3: '房主的联机组件（EasyTier）异常退出，请房主重新创建房间。',
    4: '房主端 Minecraft 局域网世界已关闭（退出存档即会关闭房间）。',
    5: '联机协议错误，请双方重试；若持续出现请更换网络环境。',
  };
  const NET_DIFFICULTY_TEXT = {
    UNKNOWN: '正在评估双方的网络环境…',
    EASIEST: '网络极佳，通常数秒内即可直连',
    SIMPLE: '网络良好，大概率可以直连',
    MEDIUM: '网络一般，可能借助公共节点打洞或中继',
    TOUGH: '双方网络受限（如对称 NAT），连接可能需要更久或失败',
  };

  // 与主进程 terracotta.js 的 generateRoomCode 保持同一算法：陶瓦房间码为 34 进制 16 位，
  // 且解码值必须能被 7 整除，否则陶瓦会丢弃预生成的邀请码并另生成随机码。
  const NET_ROOM_ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  function makeInviteCode() {
    const digits = [];
    for (let i = 0; i < 16; i += 1) {
      let d = -1;
      try {
        const buf = new Uint8Array(2);
        if (window.crypto && window.crypto.getRandomValues) {
          window.crypto.getRandomValues(buf);
          d = ((buf[0] << 8) | buf[1]) % NET_ROOM_ALPHABET.length;
        }
      } catch (_) { /* ignore */ }
      if (d < 0) d = Math.floor(Math.random() * NET_ROOM_ALPHABET.length);
      digits.push(d);
    }
    let rem = 0;
    for (let i = 15; i >= 0; i -= 1) rem = (rem * 34 + digits[i]) % 7;
    if (rem) {
      if (digits[0] >= rem) digits[0] -= rem;
      else digits[0] += 7 - rem;
    }
    const chars = digits.map((d) => NET_ROOM_ALPHABET[d]).join('');
    return `U/${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
  }

  function netInviteCode(st) {
    const kind = st && st.state;
    if (st && st.room) return String(st.room);
    if (kind === 'host-scanning' || kind === 'host-starting' || kind === 'host-ok') return String(state.net.pendingRoom || '');
    return '';
  }

  function netRoomBoxHtml(st, label = '邀请码（房间码）') {
    const code = netInviteCode(st);
    if (!code) return '';
    return `<div class="net-room-box"><span class="net-room-label">${esc(label)}</span><code class="net-room-code" id="net-room-code">${esc(code)}</code><button class="btn btn-accent btn-sm" data-action="net-copy" data-label="${esc(label)}" data-text="${esc(code)}">${icon('scroll')}复制邀请码</button></div>`;
  }

  function netProfilesHtml(profiles) {
    if (!Array.isArray(profiles) || !profiles.length) return '';
    const kindLabel = { HOST: '房主', LOCAL: '我', GUEST: '访客' };
    return `<div class="net-members"><span class="net-members-title">房间成员 · ${profiles.length} 人</span><div class="net-member-list">${profiles.map((p) => {
      const k = String(p.kind || '').toUpperCase();
      return `<span class="net-member ${k === 'HOST' ? 'host' : ''}"><i>${esc((String(p.name || '客').trim()[0] || '客'))}</i><b>${esc(p.name || '匿名玩家')}</b><em>${esc(kindLabel[k] || k || '成员')}</em></span>`;
    }).join('')}</div></div>`;
  }

  function netStageHtml() {
    const st = state.net.state || {};
    const kind = st.state || 'waiting';
    const busy = state.net.busy;
    const resetBtn = `<button class="btn btn-sm" data-action="net-reset" ${busy ? 'disabled' : ''}>${icon('x')}返回大厅</button>`;
    if (kind === 'host-scanning') {
      return `<div class="net-stage-card card scanning">
        <div class="net-stage-icon spin">${icon('refresh')}</div>
        <div class="net-stage-body">
          <h3>房间邀请码已生成，正在等待局域网世界…</h3>
          <p>邀请码已经可以发给好友：对方先在「加入房间」粘贴并等待连接，你再进入存档按 <kbd>Esc</kbd> → <b>「对局域网开放」</b> → <b>「创建局域网世界」</b> 即可。</p>
          ${netRoomBoxHtml(st)}
          <div class="net-tips">${icon('info')} 启动器需要保持运行；如果 30 秒仍未识别，请确认已点下「创建局域网世界」。</div>
        </div>
        <div class="net-stage-actions">${resetBtn}</div>
      </div>`;
    }
    if (kind === 'host-starting') {
      return `<div class="net-stage-card card scanning">
        <div class="net-stage-icon spin">${icon('refresh')}</div>
        <div class="net-stage-body"><h3>已找到局域网世界，正在创建房间…</h3><p>正在通过陶瓦公共节点组网，请稍候；现在就可以把邀请码发给好友。</p>${netRoomBoxHtml(st)}</div>
        <div class="net-stage-actions">${resetBtn}</div>
      </div>`;
    }
    if (kind === 'host-ok') {
      return `<div class="net-stage-card card ok">
        <div class="net-stage-icon">${icon('check-circle')}</div>
        <div class="net-stage-body">
          <h3>房间已就绪，邀请好友吧</h3>
          <p>把下面的房间码发给好友：对方打开启动器 →「联机」→「加入房间」并粘贴即可。支持云昭·曦月、HMCL、PCL CE 等陶瓦互通启动器。</p>
          ${netRoomBoxHtml(st)}
          ${netProfilesHtml(st.profiles)}
          <div class="net-tips">${icon('info')} 请保持游戏存档与启动器都处于运行状态；房主退出存档后房间会自动关闭。房主不需要在多人游戏中做任何额外操作。</div>
        </div>
        <div class="net-stage-actions">${resetBtn}</div>
      </div>`;
    }
    if (kind === 'guest-connecting') {
      return `<div class="net-stage-card card scanning">
        <div class="net-stage-icon spin">${icon('refresh')}</div>
        <div class="net-stage-body"><h3>正在连接房主…</h3><p>房间码：<code>${esc(st.room || '')}</code>。正在通过公共节点寻找房主，请稍候。</p></div>
        <div class="net-stage-actions">${resetBtn}</div>
      </div>`;
    }
    if (kind === 'guest-starting') {
      return `<div class="net-stage-card card scanning">
        <div class="net-stage-icon spin">${icon('refresh')}</div>
        <div class="net-stage-body"><h3>正在打洞组网…</h3><p>房间码：<code>${esc(st.room || '')}</code></p><p class="net-difficulty">${icon('cloud')} ${esc(NET_DIFFICULTY_TEXT[st.difficulty] || NET_DIFFICULTY_TEXT.UNKNOWN)}</p></div>
        <div class="net-stage-actions">${resetBtn}</div>
      </div>`;
    }
    if (kind === 'guest-ok') {
      const url = st.url || '127.0.0.1';
      return `<div class="net-stage-card card ok">
        <div class="net-stage-icon">${icon('check-circle')}</div>
        <div class="net-stage-body">
          <h3>已加入房间，可以进游戏了</h3>
          <p>如果多人游戏列表里出现了房主的局域网世界，直接点击加入即可；若没有出现，请点「直接连接」并输入下面的地址。</p>
          <div class="net-room-box"><span class="net-room-label">直连地址</span><code class="net-room-code small" id="net-direct-url">${esc(url)}</code><button class="btn btn-accent btn-sm" data-action="net-copy" data-label="直连地址" data-text="${esc(url)}">${icon('scroll')}复制地址</button></div>
          ${netProfilesHtml(st.profiles)}
          <div class="net-tips">${icon('info')} 加入房间后请保持启动器在后台运行；如在手机上使用 Pojav 引擎且大厅未出现世界，请在「多人游戏 → 直接连接」手动填写上面的地址。</div>
        </div>
        <div class="net-stage-actions">${resetBtn}</div>
      </div>`;
    }
    if (kind === 'exception') {
      const msg = NET_EXCEPTION_TEXT[st.type] || '联机出现异常，请返回大厅重试。';
      return `<div class="net-stage-card card error">
        <div class="net-stage-icon">${icon('info')}</div>
        <div class="net-stage-body"><h3>联机中断</h3><p>${esc(msg)}</p><p class="faint" style="font-size:12px">错误代码：${esc(String(st.type))}</p></div>
        <div class="net-stage-actions">${resetBtn}</div>
      </div>`;
    }
    if (kind === 'unavailable') {
      return `<div class="net-stage-card card error">
        <div class="net-stage-icon">${icon('info')}</div>
        <div class="net-stage-body"><h3>联机组件暂不可用</h3><p>${esc(st.error || '无法连接到陶瓦联机组件，请重试。')}</p></div>
        <div class="net-stage-actions"><button class="btn btn-sm" data-action="net-refresh">${icon('refresh')}重试</button></div>
      </div>`;
    }
    if (state.net.pendingRoom && state.net.hostPending) {
      const code = state.net.pendingRoom;
      return `<div class="net-stage-card card scanning">
        <div class="net-stage-icon spin">${icon('refresh')}</div>
        <div class="net-stage-body">
          <h3>房间邀请码已生成，正在等待局域网世界…</h3>
          <p>邀请码已经可以发给好友：对方先在「加入房间」粘贴并等待连接，你再进入存档按 <kbd>Esc</kbd> → <b>「对局域网开放」</b> → <b>「创建局域网世界」</b> 即可。</p>
          <div class="net-room-box"><span class="net-room-label">邀请码（房间码）</span><code class="net-room-code" id="net-room-code">${esc(code)}</code><button class="btn btn-accent btn-sm" data-action="net-copy" data-label="邀请码（房间码）" data-text="${esc(code)}">${icon('scroll')}复制邀请码</button></div>
          <div class="net-tips">${icon('info')} 启动器需要保持运行；如果 30 秒仍未识别，请确认已点下「创建局域网世界」。</div>
        </div>
        <div class="net-stage-actions">${resetBtn}</div>
      </div>`;
    }
    return `<div class="net-stage-card card waiting">
      <div class="net-stage-icon">${icon('cloud')}</div>
      <div class="net-stage-body">
        <h3>联机大厅 · 待机中（尚未生成房间码）</h3>
        <p>房主：进入存档并对局域网开放后，点下方红色「+ 创建房间」按钮，<b>房间码会立刻显示在这里</b>，点「复制」发给好友即可；访客：启动游戏到主菜单后，在右侧输入好友发来的房间码点「加入房间」。首次使用会自动启动内置的陶瓦联机组件（约 1–3 秒）。</p>
      </div>
      <div class="net-stage-actions"><button class="btn btn-sm" data-action="net-refresh" ${busy ? 'disabled' : ''}>${icon('refresh')}刷新状态</button></div>
    </div>`;
  }

  function netAttributionHtml() {
    const info = state.net.info || {};
    const url = info.projectUrl || 'https://github.com/burningtnt/Terracotta';
    return `<div class="net-attrib">
      <div>
        <b>陶瓦联机 Terracotta</b>
        <span>v${esc(info.version || '0.4.2')} · EasyTier ${esc(info.engine || 'v2.5.0-terracotta.2')} · © Burning_TNT 及贡献者 · AGPL-3.0-or-later（附打包与 HTTP API 例外）· 基于 EasyTier 开源项目。本程序仅原样内置其未修改的官方组件并通过官方接口交互。</span>
      </div>
      <button class="btn btn-ghost btn-sm" data-action="open-url" data-url="${esc(url)}">项目主页${icon('external')}</button>
    </div>`;
  }

  function multiplayerHtml() {
    const info = state.net.info;
    const loading = state.net.loadingInfo && !info;
    const unavailable = info && info.available === false;
    const mobileNote = api.platform === 'ios' ? 'iOS 端仅提供说明；请在电脑或安卓设备上使用陶瓦联机。' : api.mode === 'mobile' ? '手机端使用内置的陶瓦联机组件（arm64-v8a），首次创建或加入需允许系统 VPN 连接。' : '桌面端已内置陶瓦联机 v0.4.2 官方组件，首次使用自动启动，无需另装软件。';
    const headActions = `
      <span class="chip ${unavailable ? 'gold' : 'jade'}">${icon('gamepad')}${unavailable ? '联机不可用' : '陶瓦联机 · 就绪'}</span>
      <button class="btn btn-sm" data-action="net-refresh" ${loading ? 'disabled' : ''}>${icon('refresh')}刷新</button>`;
    let body = '';
    if (loading) {
      body = `<div class="card net-unavailable"><div class="net-stage-icon spin">${icon('refresh')}</div><div class="net-stage-body"><h3>正在读取联机组件信息…</h3><p>首次启动陶瓦联机组件时可能需要 1–3 秒。</p></div></div>`;
    } else if (unavailable) {
      body = `<div class="card net-unavailable">
        <div class="net-stage-icon">${icon('info')}</div>
        <div class="net-stage-body">
          <h3>当前环境暂不能使用陶瓦联机</h3>
          <p>${esc(info.reason || '联机组件不可用')}</p>
          <p class="faint" style="font-size:12.5px">${esc(mobileNote)}</p>
        </div>
      </div>`;
    } else {
      body = `
      <div id="net-stage">${netStageHtml()}</div>
      <div class="net-grid">
        <section class="card net-card">
          <div class="net-card-head"><span class="seal">主</span><div><h3>创建房间</h3><p>房主 · 把你的存档世界分享给朋友</p></div></div>
          <ol class="net-steps">
            <li><b>启动游戏</b>：用任意已安装版本进入你的存档。</li>
            <li><b>对局域网开放</b>：按 <kbd>Esc</kbd> →「对局域网开放」→「创建局域网世界」。</li>
            <li><b>创建房间</b>：回到这里点下方红色「+ 创建房间」按钮，房间码（形如 <code>U/XXXX-XXXX-XXXX-XXXX</code>）会立刻出现在页面最上方，点「复制」即可。</li>
            <li><b>邀请好友</b>：复制房间码发给朋友，对方在「加入房间」粘贴即可。</li>
          </ol>
          <div class="net-field">
            <label for="net-player-input">显示昵称（可选，默认使用当前账户名）</label>
            <input class="input input-sm" id="net-player-input" data-field="net-player" maxlength="32" value="${esc(state.net.player || '')}" placeholder="例如：墨客" autocomplete="off" spellcheck="false">
          </div>
          <div class="net-actions">
            <button class="btn btn-accent" data-action="net-create" ${state.net.busy ? 'disabled' : ''}>${icon(state.net.busy === 'create' ? 'refresh' : 'plus')}${state.net.busy === 'create' ? '正在创建…' : '创建房间'}</button>
            <span class="faint" style="font-size:12px">房间由 P2P 打洞 + 公共节点中继承载，适合朋友间短时同游。</span>
          </div>
        </section>
        <section class="card net-card">
          <div class="net-card-head"><span class="seal">客</span><div><h3>加入房间</h3><p>访客 · 输入好友发来的房间码</p></div></div>
          <ol class="net-steps">
            <li><b>先启动游戏</b>：进入主菜单即可，不需要进入存档（版本与模组需与房主一致）。</li>
            <li><b>输入房间码</b>：粘贴房主发来的邀请码（形如 <code>U/XXXX-XXXX-XXXX-XXXX</code>）。</li>
            <li><b>加入房间</b>：等待打洞成功，记下界面给出的直连地址。</li>
            <li><b>进入世界</b>：在「多人游戏」里点击出现的局域网世界，或「直接连接」输入直连地址。</li>
          </ol>
          <div class="net-field">
            <label for="net-room-input">房间码</label>
            <input class="input input-sm net-room-input" id="net-room-input" data-field="net-room" maxlength="64" value="${esc(state.net.roomInput || '')}" placeholder="U/XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false">
          </div>
          <div class="net-actions">
            <button class="btn btn-primary" data-action="net-join" ${state.net.busy ? 'disabled' : ''}>${icon(state.net.busy === 'join' ? 'refresh' : 'right')}${state.net.busy === 'join' ? '正在加入…' : '加入房间'}</button>
            <span class="faint" style="font-size:12px">${esc(mobileNote)}</span>
          </div>
        </section>
      </div>
      ${state.net.logsOpen ? `<section class="card net-logs"><div class="net-logs-head"><b>陶瓦联机日志</b><button class="btn btn-sm btn-ghost" data-action="net-logs">收起重载</button></div><pre>${esc(state.net.logsText || '（暂无日志）')}</pre></section>` : ''}`;
    }
    return `
    <div class="page net-page">
      ${pageHead('MULTIPLAYER · 陶瓦联机', '联机', '异地同游 · 房间码', '借陶瓦的一束光，把远方的朋友请进同一片山河。无需公网 IP，也无需端口映射。', headActions)}
      ${body}
      ${netAttributionHtml()}
      ${!unavailable && !loading ? `<div class="net-foot-links"><button class="btn btn-ghost btn-sm" data-action="net-logs">${icon('scroll')}${state.net.logsOpen ? '收起联机日志' : '查看联机日志'}</button><button class="btn btn-ghost btn-sm" data-action="net-stop" ${state.net.busy ? 'disabled' : ''}>${icon('stop')}停止联机组件</button></div>` : ''}
    </div>`;
  }

  function patchNetStage() {
    const host = $('#net-stage');
    if (!host) return;
    host.innerHTML = netStageHtml();
    $$('[data-action="net-create"], [data-action="net-join"], [data-action="net-reset"], [data-action="net-stop"]').forEach((b) => {
      if (b.dataset.action === 'net-reset') b.disabled = Boolean(state.net.busy);
      else if (b.dataset.action === 'net-create' || b.dataset.action === 'net-join' || b.dataset.action === 'net-stop') b.disabled = Boolean(state.net.busy);
    });
  }

  async function loadNetInfo(rerender = true) {
    state.net.loadingInfo = true;
    if (rerender && state.route === 'multiplayer') render({ preserveScroll: true });
    try {
      const info = await api.net.info();
      state.net.info = info || { available: false, reason: '联机组件无响应' };
      state.net.error = '';
    } catch (err) {
      state.net.info = { available: false, reason: err.message || String(err) };
      state.net.error = err.message || String(err);
    } finally {
      state.net.loadingInfo = false;
    }
    if (state.route === 'multiplayer') {
      if (rerender) render({ preserveScroll: true });
      else patchNetStage();
    }
  }

  async function pollNetState() {
    if (state.route !== 'multiplayer') return;
    if (!state.net.info || state.net.info.available === false) return;
    if (state.net.polling) return;
    state.net.polling = true;
    try {
      const st = await api.net.state();
      if (!st || typeof st !== 'object') return;
      const prevKind = state.net.state && state.net.state.state;
      // 后端重启/恢复联机组件时可能短暂返回 waiting：只要我们还持有待用邀请码，就继续展示等待局域网世界。
      if ((st.state === 'waiting' || !st.state || st.state === 'unavailable') && state.net.pendingRoom && state.net.hostPending) {
        st.state = 'host-scanning';
        st.room = state.net.pendingRoom;
        st.recovering = true;
      }
      if (['host-ok', 'host-starting', 'host-scanning'].includes(st.state) && !st.room && state.net.pendingRoom) st.room = state.net.pendingRoom;
      const key = JSON.stringify({ s: st.state, i: st.index, r: st.room, u: st.url, p: (st.profiles || []).map((x) => x.name + x.kind), e: st.error, t: st.type, rc: Boolean(st.recovering) });
      if (key === state.net.lastKey) return;
      state.net.lastKey = key;
      state.net.state = st;
      if (st.room && (st.state === 'host-ok' || st.state === 'host-starting' || st.state === 'host-scanning')) { state.net.pendingRoom = String(st.room); state.net.hostPending = true; }
      if (st.state === 'host-ok') state.net.hostPending = true;
      if (st.state === 'exception') { state.net.pendingRoom = ''; state.net.hostPending = false; }
      if (st.state === 'waiting' && !state.net.hostPending) state.net.pendingRoom = '';
      if (st.error && st.state === 'unavailable') {
        state.net.info = { ...(state.net.info || {}), available: false, reason: st.error };
        if (state.route === 'multiplayer') render({ preserveScroll: true });
        return;
      }
      if (st.state !== prevKind) {
        if (st.state === 'host-ok') toast('房间已就绪，把房间码发给好友吧');
        else if (st.state === 'guest-ok') toast('已加入房间，可以进游戏了');
        else if (st.state === 'exception') toast(NET_EXCEPTION_TEXT[st.type] || '联机出现异常', 'error');
      }
      patchNetStage();
    } catch (err) {
      state.net.lastKey = '';
      state.net.state = { state: 'unavailable', error: err.message || String(err) };
      patchNetStage();
    } finally {
      state.net.polling = false;
    }
  }

  function startNetPolling() {
    stopNetPolling();
    state.net.lastKey = '';
    loadNetInfo(false);
    const tick = () => { if (state.route === 'multiplayer') pollNetState(); };
    state.net.pollTimer = setInterval(tick, 550);
    setTimeout(tick, 120);
  }

  function stopNetPolling() {
    if (state.net.pollTimer) {
      clearInterval(state.net.pollTimer);
      state.net.pollTimer = null;
    }
  }

  function handleNetReply(res, kind) {
    if (res && res.ok === false) {
      if (res.pending) {
        toast(res.message || '正在准备联机组件，请稍候…');
        return false;
      }
      throw new Error(res.error || '联机操作失败');
    }
    toast(kind === 'create' ? '已开始创建房间：请进入存档并对局域网开放' : kind === 'join' ? '正在加入房间…' : '已发送请求');
    return true;
  }

  async function netCreateAction() {
    if (state.net.busy) return;
    state.net.busy = 'create';
    if (!state.net.pendingRoom) state.net.pendingRoom = makeInviteCode();
    const invite = state.net.pendingRoom;
    // 乐观展示：点下创建立刻显示邀请码卡片，之后由轮询同步真实状态；
    // 即使陶瓦组件在后台重启也会保持这张卡片与同一邀请码，不会闪一下消失。
    state.net.state = { state: 'host-scanning', index: 0, engineRunning: true, room: invite };
    state.net.lastKey = '';
    patchNetStage();
    try {
      const res = await api.net.create(String(state.net.player || '').trim(), invite);
      handleNetReply(res, 'create');
      setTimeout(() => pollNetState(), 300);
    } catch (err) {
      state.net.pendingRoom = '';
      state.net.state = { state: 'waiting', index: 0, engineRunning: false };
      state.net.lastKey = '';
      toast(err.message || '创建房间失败', 'error');
    } finally {
      state.net.busy = '';
      if (state.route === 'multiplayer') { patchNetStage(); patchNetFooter(); }
    }
  }

  async function netJoinAction() {
    if (state.net.busy) return;
    const room = String(state.net.roomInput || '').trim();
    if (!room) { toast('请先输入房间码', 'error'); return; }
    state.net.busy = 'join';
    patchNetStage();
    try {
      const res = await api.net.join(room, String(state.net.player || '').trim());
      handleNetReply(res, 'join');
      setTimeout(() => pollNetState(), 450);
    } catch (err) {
      toast(err.message || '加入房间失败', 'error');
    } finally {
      state.net.busy = '';
      if (state.route === 'multiplayer') { patchNetStage(); patchNetFooter(); }
    }
  }

  async function netResetAction() {
    if (state.net.busy === 'reset') return;
    state.net.busy = 'reset';
    state.net.pendingRoom = '';
    state.net.hostPending = false;
    state.net.lastKey = '';
    patchNetStage();
    try {
      await api.net.reset();
      state.net.lastKey = '';
      await pollNetState();
      toast('已返回联机大厅');
    } catch (err) {
      toast(err.message || '返回大厅失败', 'error');
    } finally {
      state.net.busy = '';
      if (state.route === 'multiplayer') { patchNetStage(); patchNetFooter(); }
    }
  }

  async function netStopAction() {
    if (state.net.busy) return;
    state.net.busy = 'stop';
    try {
      await api.net.stop();
      state.net.lastKey = '';
      state.net.pendingRoom = '';
      state.net.hostPending = false;
      state.net.state = { state: 'waiting', index: 0, engineRunning: false };
      toast('已停止陶瓦联机组件');
      if (state.route === 'multiplayer') render({ preserveScroll: true });
    } catch (err) {
      toast(err.message || '停止失败', 'error');
    } finally {
      state.net.busy = '';
    }
  }

  async function netToggleLogs() {
    state.net.logsOpen = !state.net.logsOpen;
    if (state.net.logsOpen) {
      try {
        const res = await api.net.logs();
        state.net.logsText = (res && res.text) || '';
      } catch (err) {
        state.net.logsText = `读取日志失败：${err.message || err}`;
      }
    }
    if (state.route === 'multiplayer') render({ preserveScroll: true });
  }

  function patchNetFooter() {
    const buttons = $$('.net-card [data-action="net-create"], .net-card [data-action="net-join"]');
    buttons.forEach((b) => { b.disabled = Boolean(state.net.busy); });
  }

  function settingsHtml() {
    const s = state.settings;
    const memPercent = Math.max(0, Math.min(100, ((s.memory - 512) / (Math.max(16384, s.memory) - 512)) * 100));
    const rangeMax = Math.max(16384, s.memory);
    return `
    <div class="page settings-page">
      ${pageHead('SETTINGS · 案头', '案头', '偏好与账户', '磨墨、铺纸、调息。把账户、内存与界面偏好安顿妥当，往后每一次启程都顺手顺心。', `
        <span class="chip ${api.isDesktopCore ? 'jade' : 'gold'}">${icon(api.isDesktopCore ? 'monitor' : 'mobile')}${api.isDesktopCore ? `桌面完整内核 v${state.appInfo?.version || '1.4.5'}` : api.mode === 'mobile' ? `移动端 · 内置引擎 v${state.appInfo?.version || '1.4.5'}` : `演示模式 v${state.appInfo?.version || '1.4.5'}`}</span>
      `)}
      <div class="settings-layout">
        <div class="set-col">
          <section class="set-card card">
            <div class="set-head"><span class="seal">客</span><div><h3>账户与登录</h3><p>ACCOUNT · 离线昵称与微软正版</p></div></div>
            <div class="set-body">
              <div class="account-list" id="settings-accounts">${accountsListHtml()}</div>
              <form class="inline-add" data-form="offline-add">
                <input class="input input-sm" data-field="offline-name" placeholder="离线昵称（1–16 字符）" maxlength="16" autocomplete="off">
                <button class="btn btn-sm btn-primary" type="submit">${icon('plus')}添为客</button>
              </form>
              <div id="ms-box-wrap">${msBoxHtml()}</div>
            </div>
          </section>

          <section class="set-card card">
            <div class="set-head"><span class="seal">戏</span><div><h3>游戏与运行</h3><p>GAME &amp; RUNTIME · 目录、Java、内存与窗口</p></div></div>
            <div class="set-body">
              <div class="set-row stack">
                <div class="set-row-info"><b>游戏目录（.minecraft）</b><span>版本、模组、存档与资源都存放于此；可指向已有的官方启动器目录以复用版本。</span></div>
                <div class="set-row-control">
                  <div class="path-pill" title="${esc(s.gameDir)}">${icon('folder')}<span>${esc(s.gameDir)}</span></div>
                  <button class="btn btn-sm" data-action="pick-game-dir">浏览</button>
                  <button class="btn btn-sm btn-icon" data-action="open-game-dir-settings" title="打开目录" aria-label="打开目录">${icon('external')}</button>
                </div>
              </div>

              <div class="set-row stack">
                <div class="set-row-info"><b>版本隔离（类 HMCL）</b><span>${api.isDesktopCore ? '开启后，每个版本的存档、模组、配置、资源包与光影独立存放在 versions/&lt;版本&gt;/ 下；libraries、assets 与 versions 本体仍共享，互不串档、不冲突。' : '版本隔离在桌面端完整内核生效；手机端由 Pojav 运行引擎管理各版本的独立目录。'}</span></div>
                <div class="set-row-control">
                  <label class="check-row" style="${api.isDesktopCore ? '' : 'opacity:.55'}"><input type="checkbox" data-setting="versionIsolation" ${s.versionIsolation ? 'checked' : ''} ${api.isDesktopCore ? '' : 'disabled'}><span class="check-box">${icon('check')}</span><span>${s.versionIsolation ? '已开启' : '已关闭'}</span></label>
                </div>
                ${api.isDesktopCore && s.versionIsolation ? `<div class="form-hint" style="margin:0">当前选中版本《${esc(versionTitleById(s.selectedVersionId || '') || '未选择')}》的独立内容目录：<code>${esc(state.versionsMeta?.effectiveGameDir || '')}</code></div>` : ''}
              </div>

              <div class="set-row stack">
                <div class="set-row-info"><b>Java 运行时</b><span>优先使用内置或指定的 Java；若版本不满足要求，启动时会自动下载 Eclipse Temurin JRE。</span></div>
                <div class="set-row-control">
                  <div class="path-pill" title="${esc(s.javaPath || '自动选择（推荐）')}">${icon('cpu')}<span>${esc(s.javaPath || '自动选择（优先内置运行时）')}</span></div>
                  <button class="btn btn-sm" data-action="pick-java">选用路径</button>
                  <button class="btn btn-sm" data-action="detect-java">${icon('refresh')}检测</button>
                </div>
                <div class="java-list" id="java-list">${javaListHtml()}</div>
              </div>

              <div class="set-row stack">
                <div class="set-row-info"><b>内存分配</b><span>给游戏进程的最大堆内存（-Xmx）。建议为物理内存的 35%–50%，不必贪多。</span></div>
                <div class="set-row-control">
                  <div class="range-wrap">
                    <input type="range" data-setting="memory" min="512" max="${rangeMax}" step="512" value="${s.memory}" style="--fill:${memPercent}%" aria-label="内存分配">
                    <span class="range-val" id="memory-val">${s.memory % 1024 === 0 ? (s.memory / 1024) : (s.memory / 1024).toFixed(1)}<small>GB</small></span>
                  </div>
                </div>
              </div>

              <div class="set-row stack">
                <div class="set-row-info"><b>窗口尺寸</b><span>留空（0）则使用游戏默认窗口；也可指定宽高或直接全屏。</span></div>
                <div class="set-row-control">
                  <input class="input input-sm" type="number" min="0" max="7680" data-setting="width" value="${s.width || 0}" placeholder="宽（0=默认）" style="flex:1" aria-label="窗口宽度">
                  <span class="faint">×</span>
                  <input class="input input-sm" type="number" min="0" max="4320" data-setting="height" value="${s.height || 0}" placeholder="高（0=默认）" style="flex:1" aria-label="窗口高度">
                  <label class="check-row" style="margin-left:4px;white-space:nowrap"><input type="checkbox" data-setting="fullscreen" ${s.fullscreen ? 'checked' : ''}><span class="check-box">${icon('check')}</span><span>全屏</span></label>
                </div>
              </div>

              <div class="set-row">
                <div class="set-row-info"><b>游戏语言</b><span>启动前写入 options.txt 的 lang 字段，默认简体中文；已有存档同样生效。</span></div>
                <div class="set-row-control">
                  <select class="select input-sm" data-setting="gameLanguage" style="width:160px" aria-label="游戏语言">
                    <option value="zh_cn"${(s.gameLanguage || 'zh_cn') !== 'en_us' ? ' selected' : ''}>简体中文（默认）</option>
                    <option value="en_us"${s.gameLanguage === 'en_us' ? ' selected' : ''}>English</option>
                  </select>
                </div>
              </div>

              <div class="set-row">
                <div class="set-row-info"><b>帧率优化调度</b><span>自动为游戏注入低延迟 G1 GC 调优参数（降低跑图、切维度时的 GC 卡顿），并在启动后提升游戏进程优先级（Windows 为高优先级；无权限时改为降低启动器自身优先级让出 CPU）。</span></div>
                <div class="set-row-control">
                  <label class="check-row"><input type="checkbox" data-setting="fpsBoost" ${s.fpsBoost !== false ? 'checked' : ''}><span class="check-box">${icon('check')}</span><span>${s.fpsBoost !== false ? '已开启' : '已关闭'}</span></label>
                </div>
              </div>

              <div class="set-row stack">
                <div class="set-row-info"><b>附加 JVM 参数</b><span>会加在 -Xmx 之后、主类之前。不确定时留空即可，例如 -XX:+UseG1GC。</span></div>
                <input class="input input-sm" data-setting="jvmArgs" value="${esc(s.jvmArgs || '')}" placeholder="例如 -XX:+UseG1GC -Dfile.encoding=UTF-8" autocomplete="off" spellcheck="false">
              </div>
            </div>
          </section>
        </div>

        <div class="set-col">
          <section class="set-card card">
            <div class="set-head"><span class="seal">韵</span><div><h3>下载与外观</h3><p>DOWNLOAD &amp; APPEARANCE · 下载策略与纸墨气韵</p></div></div>
            <div class="set-body">
              <div class="set-row">
                <div class="set-row-info"><b>下载并发数</b><span>同时下载多个小文件的数量；大文件会额外自动分段并行（默认 4 段），支持断点续传。</span></div>
                <div class="set-row-control">
                  <select class="select input-sm" data-setting="concurrency" style="width:112px" aria-label="下载并发数">
                    ${[8, 12, 16, 24, 32].map((n) => `<option value="${n}"${Number(s.concurrency) === n ? ' selected' : ''}>${n} 线程</option>`).join('')}
                  </select>
                </div>
              </div>
              <div class="set-row">
                <div class="set-row-info"><b>单文件分段加速</b><span>大文件（≥2 MB）拆成多段同时下载，显著提升客户端、资源包、模组与 Java 的下载速度；不支持分段的服务器会自动回退单线程。</span></div>
                <div class="set-row-control">
                  <select class="select input-sm" data-setting="downloadThreads" style="width:128px" aria-label="单文件分段连接数">
                    ${[[1, '关闭（单线程）'], [4, '4 连接（推荐）'], [6, '6 连接'], [8, '8 连接']].map(([n, label]) => `<option value="${n}"${Number(s.downloadThreads || 4) === n ? ' selected' : ''}>${label}</option>`).join('')}
                  </select>
                </div>
              </div>
              <div class="set-row stack">
                <div class="set-row-info"><b>下载源</b><span>${esc(downloadSourceHint(s))}</span></div>
                <div class="set-row-control">
                  <select class="select input-sm" data-setting="downloadSource" style="width:200px" aria-label="下载源">
                    ${Object.entries(DOWNLOAD_SOURCE_LABELS).map(([val, label]) => `<option value="${val}"${(s.downloadSource || 'auto') === val ? ' selected' : ''}>${label}</option>`).join('')}
                  </select>
                  <button class="btn btn-sm" data-action="probe-mirrors" ${state.mirrorProbing ? 'disabled' : ''}>${icon('refresh')}${state.mirrorProbing ? '测速中…' : '镜像测速'}</button>
                </div>
                ${s.downloadSource === 'custom' ? `<input class="input input-sm" data-setting="customMirrorUrl" value="${esc(s.customMirrorUrl || '')}" placeholder="https://bmclapi2.bangbang93.com（BMCLAPI 兼容地址）" autocomplete="off" spellcheck="false" aria-label="自定义镜像地址">` : ''}
                <div class="form-hint">${api.isDesktopCore ? '安装、Fabric 与启动前自动补全都走此下载源；镜像不可用时自动回退官方，不会卡死。' : (api.isMobileApp ? '下载与安装仅桌面端提供；此偏好会保存在本机设置中。' : '演示模式不发起真实下载；桌面端生效。')}</div>
                ${mirrorProbeHtml()}
              </div>
              <div class="set-row">
                <div class="set-row-info"><b>默认下载完整资源</b><span>声音、语言等资源文件约 485 MB；关闭后安装更快，缺少的资源会在启动前自动补全。</span></div>
                <div class="set-row-control">
                  <label class="check-row"><input type="checkbox" data-setting="includeAssets" ${s.includeAssets ? 'checked' : ''}><span class="check-box">${icon('check')}</span><span>${s.includeAssets ? '已开启' : '已关闭'}</span></label>
                </div>
              </div>
              <div class="set-row">
                <div class="set-row-info"><b>纸墨主题</b><span>「宣纸」明亮清雅；「墨玉」夜深沉静。可随时切换。</span></div>
                <div class="set-row-control">
                  <div class="theme-swatches">
                    <button class="swatch paper${s.theme !== 'night' ? ' active' : ''}" data-action="theme-set" data-value="paper"><i></i>宣纸</button>
                    <button class="swatch night${s.theme === 'night' ? ' active' : ''}" data-action="theme-set" data-value="night"><i></i>墨玉</button>
                  </div>
                </div>
              </div>
              <div class="set-row">
                <div class="set-row-info"><b>减少动效</b><span>关闭水墨飘尘、云雾流动等装饰动画，适合低配设备或偏好安静的画面。</span></div>
                <div class="set-row-control">
                  <label class="check-row"><input type="checkbox" data-setting="reduceMotion" ${s.reduceMotion ? 'checked' : ''}><span class="check-box">${icon('check')}</span><span>${s.reduceMotion ? '已开启' : '正常动效'}</span></label>
                </div>
              </div>
            </div>
          </section>

          ${updatesCardHtml()}

          <section class="set-card card">
            <div class="set-head"><span class="seal">曦</span><div><h3>关于云昭·曦月</h3><p>ABOUT · 云昭映墨，曦月同辉</p></div></div>
            <div class="set-body">
              <div class="about-brand">
                <span class="seal seal-md">昭</span>
                <div><h4>云昭·曦月</h4><p>YUNZHAO XIYUE LAUNCHER · v${esc(state.appInfo?.version || '1.4.5')}</p></div>
              </div>
              <div class="about-lines">
                <div><b>当前形态：</b>${api.isDesktopCore ? '桌面完整内核（镜像加速 / 断点续传 / 离线与微软账户 / 原版、Fabric 与 Forge / 版本自定义名称 / 版本隔离 / 自动热更新 / 陶瓦联机 / 启动与百宝阁）' : api.mode === 'mobile' ? (api.platform === 'ios' ? 'iOS 端（版本清单、更新检查说明、离线账户与中文语言引导；本地 Java 版运行与联机受 iOS 系统限制）' : 'Android 端（内置 PojavLauncher 离线引擎包 + 一键安装 + 云泽半透明摇杆布局 + 自动热更新 + 陶瓦联机（arm64）；版本清单、离线账户与中文语言引导）') : '浏览器演示模式（界面与交互演示，数据为示例）'}</div>
                ${state.appInfo?.dataDir ? `<div><b>数据目录：</b>${esc(state.appInfo.dataDir)}${state.appInfo.portable ? '（便携模式）' : ''}</div>` : ''}
                <div><b>运行环境：</b>${esc(state.appInfo?.platform || api.platform)} ${esc(state.appInfo?.arch || '')}${state.appInfo?.electron ? ` · Electron ${esc(state.appInfo.electron)}` : ''}</div>
                <div><b>开源组件：</b>Electron、Fabric Meta API、Forge Maven、Eclipse Temurin、PojavLauncher（GPL-3.0，仅 Android 端内置离线安装包并附来源说明）、陶瓦联机 Terracotta（© Burning_TNT 及贡献者，AGPL-3.0-or-later，基于 EasyTier，原样内置未修改的官方组件）；字体为马善政毛笔楷书、霞鹜文楷、Cormorant Garamond（SIL OFL）。</div>
                <div><b>声明：</b>云昭·曦月是非官方第三方启动器，与 Mojang / Microsoft / Forge / Fabric / PojavLauncher 官方无关联。Minecraft 游戏内容与商标归其各自权利人所有，请使用正版账户与合法来源文件。</div>
              </div>
              <div class="install-actions" style="margin-top:2px">
                <button class="btn btn-sm" data-action="open-url" data-url="https://www.minecraft.net/">Minecraft 官网${icon('external')}</button>
                <button class="btn btn-sm" data-action="open-url" data-url="https://fabricmc.net/">Fabric 官网${icon('external')}</button>
                <button class="btn btn-sm" data-action="open-url" data-url="https://files.minecraftforge.net/">Forge 官网${icon('external')}</button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>`;
  }

  // -------------------------------------------------------------------------
  // Shared page header
  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // 曦月殿（内嵌游戏《中国古代模拟器》· 剧本模式 + 争雄模式）
  // -------------------------------------------------------------------------
  function xyState() {
    if (!state.xiyue) {
      state.xiyue = {
        status: null, loading: false, installing: false, progress: null,
        jobId: null, error: null, notice: null, verify: null,
        urlDraft: '', game: null, urlError: null,
      };
    }
    return state.xiyue;
  }

  function ensureXiyuePage() {
    const x = xyState();
    if (!x.status && !x.loading) refreshXiyueStatus();
    else if (x.status && Date.now() - (x.statusAt || 0) > 4000) refreshXiyueStatus();
  }

  async function refreshXiyueStatus() {
    const x = xyState();
    x.loading = true;
    try {
      if (!api.xiyue || !api.xiyue.status) throw new Error('当前环境未提供曦月殿安装服务');
      const st = await api.xiyue.status();
      x.status = st;
      x.error = null;
      x.statusAt = Date.now();
      if (st && typeof st.customUrl === 'string' && x.urlDraft === '') x.urlDraft = st.customUrl;
      if (st && st.busy && st.jobId && !x.installing) {
        x.jobId = st.jobId;
        x.installing = true;
      }
    } catch (err) {
      x.error = err && err.message ? err.message : String(err);
      if (!x.status) x.status = { installed: false, supported: false, reason: x.error };
    } finally {
      x.loading = false;
    }
    if (state.route === 'xiyuedian') render({ preserveScroll: true });
  }

  function xiyueProgressHtml() {
    const x = xyState();
    const p = x.progress;
    if (!x.installing && !p) return '';
    const phase = p ? p.phase : '';
    const labels = { download: '正在下载', verify: '正在校验', extract: '正在解压', validate: '正在核对文件', done: '安装完成', error: '安装失败', cancelled: '已取消' };
    const pct = Math.max(0, Math.min(100, Number(p && p.percent) || 0));
    const speed = p && p.speed ? `${(p.speed / 1048576).toFixed(2)} MB/s` : '';
    const bytes = p && p.total ? `${fmtBytes(p.bytes || 0)} / ${fmtBytes(p.total)}` : '';
    return `
      <div class="xy-prog ${phase === 'error' ? 'is-error' : ''} ${phase === 'done' ? 'is-done' : ''}">
        <div class="xy-prog-top">
          <span class="xy-prog-phase">${esc(labels[phase] || '准备安装')}</span>
          <span class="xy-prog-pct">${pct.toFixed(1)}%</span>
        </div>
        <div class="xy-prog-bar"><i style="width:${pct}%"></i></div>
        <div class="xy-prog-meta">
          <span>${esc((p && p.message) || (x.installing ? '正在准备安装曦月殿内容包…' : ''))}</span>
          <span>${[bytes, speed].filter(Boolean).map(esc).join(' · ')}</span>
        </div>
        ${x.installing ? `<div class="xy-prog-actions"><button class="btn btn-sm" data-action="xiyue-cancel">取消安装</button></div>` : ''}
      </div>`;
  }

  function patchXiyueProgress() {
    if (state.route !== 'xiyuedian') return;
    const host = $('#xy-progress-host');
    if (host) host.innerHTML = xiyueProgressHtml();
  }

  function xiyuedianHtml() {
    return `
      <div class="wait-page xy-open-page">
        <section class="wait-hero xy-open-hero">
          <div class="wait-mist"></div>
          <div class="wait-seal">古</div>
          <p class="wait-kicker">XIYUEDIAN · NOW OPEN · 曦月殿</p>
          <h2 class="wait-title">曦月殿</h2>
          <p class="wait-lead"><strong>《中国古代模拟器》</strong>现已开放。穿越历朝改写历史，或统帅三军逐鹿九州——无需下载内容包，点击即刻入殿。</p>
          <div class="xy-open-actions">
            <button class="btn btn-accent xy-open-btn" data-action="xiyue-play">${icon('play')}进入曦月殿 · 开始游玩</button>
            <span class="xy-open-tip">${IS_TRIAL ? `${esc(CHANNEL_LABEL)} · 不推送更新 · 即点即玩` : '水墨国风 · 全平台开放'}</span>
          </div>
          <div class="wait-chips">
            <span>剧本模式 · 3D 华夏沙盘</span><span>争雄模式 · 全国 984 城</span><span>百策施政 · 三十六计</span><span>结盟 · 民变 · 基建</span>
          </div>
        </section>
        <div class="xy-open-grid">
          <section class="wait-card xy-open-card">
            <div class="wait-card-head">
              <span class="seal">卷</span>
              <div>
                <h3>剧本模式 · 穿越历朝</h3>
                <p>从夏商周到明清，择一朝代化身帝王诸侯。在可拖拽、可缩放的 3D 华夏山河沙盘上治理国情、推行百策、征兵征税、结盟外交，达成每个剧本专属的胜利目标。</p>
              </div>
            </div>
            <div class="xy-open-tags"><span>3D 立体沙盘</span><span>全部朝代剧本</span><span>精心设计的胜利目标</span></div>
          </section>
          <section class="wait-card xy-open-card">
            <div class="wait-card-head">
              <span class="seal">雄</span>
              <div>
                <h3>争雄模式 · 逐鹿九州</h3>
                <p>匹配真人或开房间单挑。战场铺开完整的中国版图，山脉阻路、大河减速；双方开局兵力、军令、营帐与据城数完全相同，自由调度部队、施行政策、施展偷袭与兵法，一决高下。</p>
              </div>
            </div>
            <div class="xy-open-tags"><span>匹配 / 房间单挑</span><span>开局资源相同</span><span>全中国城市可争夺</span></div>
          </section>
        </div>
        <p class="wait-foot">进入后左上角 / 主菜单可随时返回启动器；建议手机横屏游玩。</p>
      </div>`;
  }

  // -------------------------------------------------------------------------
  // 高山流水（虚拟钢琴 + 在线音乐播放器 + 乐谱 + 录音）
  // -------------------------------------------------------------------------
  function gaoshanHtml() {
    return `<div id="gs-root" class="gs-root"></div>`;
  }

  function mountGaoshan() {
    const root = $('#gs-root');
    if (root && window.Gaoshan && typeof window.Gaoshan.mount === 'function') {
      try { window.Gaoshan.mount(root); } catch (err) { console.error(err); }
    }
  }

  function unmountGaoshan() {
    if (window.Gaoshan && typeof window.Gaoshan.unmount === 'function') {
      try { window.Gaoshan.unmount(); } catch (_) { /* ignore */ }
    }
  }

  async function startXiyueInstall(opts = {}) {
    const x = xyState();
    if (x.installing) return;
    x.error = null; x.notice = null; x.verify = null; x.progress = null;
    const jobId = `xy-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`;
    x.jobId = jobId;
    x.installing = true;
    render({ preserveScroll: true });
    try {
      const payload = { jobId };
      if (opts.zipPath) payload.zipPath = opts.zipPath;
      const st = await api.xiyue.install(payload);
      if (st) { x.status = st; x.statusAt = Date.now(); }
      x.notice = '内容包安装完成，已就绪';
      toast('曦月殿内容包安装完成');
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      if (/已取消/.test(msg)) x.notice = '已取消安装';
      else { x.error = msg || '安装失败'; toast(x.error, 'error'); }
    } finally {
      x.installing = false;
      x.progress = null;
      x.jobId = null;
      try {
        const st = await api.xiyue.status();
        if (st) { x.status = st; x.statusAt = Date.now(); }
      } catch (_) { /* ignore */ }
      if (state.route === 'xiyuedian') render({ preserveScroll: true });
    }
  }

  async function importXiyueZip() {
    const x = xyState();
    if (x.installing) return;
    try {
      const r = await api.xiyue.pickZip();
      if (!r || r.canceled || !r.path) return;
      await startXiyueInstall({ zipPath: r.path });
    } catch (err) {
      x.error = err && err.message ? err.message : String(err);
      toast(x.error, 'error');
      if (state.route === 'xiyuedian') render({ preserveScroll: true });
    }
  }

  async function verifyXiyue() {
    const x = xyState();
    try {
      const r = await api.xiyue.verify();
      x.verify = r;
      toast(r && r.ok ? '曦月殿内容包校验通过' : `校验未通过：${(r && r.reason) || '内容包不完整'}`, r && r.ok ? undefined : 'error');
    } catch (err) {
      x.verify = { ok: false, reason: err.message || String(err) };
      toast(x.verify.reason, 'error');
    }
    if (state.route === 'xiyuedian') render({ preserveScroll: true });
  }

  async function saveXiyueUrl() {
    const x = xyState();
    const val = String(x.urlDraft || '').trim();
    try {
      const st = await api.xiyue.setUrl(val);
      x.status = st;
      x.statusAt = Date.now();
      x.error = null;
      toast(val ? '曦月殿下载地址已保存' : '已清空自定义地址：恢复默认 GitHub 下载地址');
    } catch (err) {
      x.error = err && err.message ? err.message : String(err);
      toast(x.error, 'error');
    }
    if (state.route === 'xiyuedian') render({ preserveScroll: true });
  }

  function openXiyueGame() {
    const x = xyState();
    const layer = $('#xiyue-game-layer');
    if (!layer || !window.XiyueGame) { toast('曦月殿引擎尚未加载', 'error'); return; }
    if (x.game) return;
    layer.classList.add('open');
    layer.setAttribute('aria-hidden', 'false');
    try {
      x.game = window.XiyueGame.mount(layer, {
        api,
        onExit: () => {
          closeXiyueGame();
          if (state.route === 'xiyuedian') toast('已返回启动器 · 曦月殿随时可再次进入');
        },
      });
    } catch (err) {
      x.game = null;
      layer.classList.remove('open');
      layer.setAttribute('aria-hidden', 'true');
      toast(err && err.message ? err.message : '曦月殿启动失败', 'error');
    }
  }

  function closeXiyueGame() {
    const x = state.xiyue;
    const layer = $('#xiyue-game-layer');
    if (layer) { layer.classList.remove('open'); layer.setAttribute('aria-hidden', 'true'); }
    if (!x || !x.game) return;
    try { if (x.game.destroy) x.game.destroy(); } catch (_) { /* ignore */ }
    x.game = null;
  }

  function pageHead(eyebrow, title, small, desc, actions) {
    return `
    <div class="page-head">
      <div>
        <p class="eyebrow">${esc(eyebrow)}</p>
        <h2 class="page-title">${esc(title)}<small>${esc(small || '')}</small></h2>
        <p class="page-desc">${esc(desc || '')}</p>
      </div>
      <div class="page-actions">${actions || ''}</div>
    </div>`;
  }

  // -------------------------------------------------------------------------
  // Master render
  // -------------------------------------------------------------------------
  function render(opts = {}) {
    if (!state.settings) return;
    const top = mainEl.scrollTop;
    const dlScroll = $('#dl-list')?.scrollTop || 0;
    let html = '';
    if (state.route === 'home') html = homeHtml();
    else if (state.route === 'versions') html = versionsHtml();
    else if (state.route === 'download') html = downloadHtml();
    else if (state.route === 'content') html = contentHtml();
    else if (state.route === 'multiplayer') html = multiplayerHtml();
    else if (state.route === 'gaoshan') html = gaoshanHtml();
    else if (state.route === 'xiyuedian') html = xiyuedianHtml();
    else if (state.route === 'settings') html = settingsHtml();
    viewEl.innerHTML = html;
    if (opts.resetScroll) mainEl.scrollTop = 0;
    else if (opts.preserveScroll !== false && state.lastRenderedRoute === state.route) mainEl.scrollTop = top;
    else mainEl.scrollTop = top;
    if (state.route === 'download' && state.dl.tab === 'vanilla') {
      const dl = $('#dl-list');
      if (dl) dl.scrollTop = dlScroll;
    }
    state.lastRenderedRoute = state.route;
    const logEl = $('#launch-log');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
  }

  // -------------------------------------------------------------------------
  // Routing
  // -------------------------------------------------------------------------
  function navigate(route) {
    if (!ROUTES[route]) route = 'home';
    if (state.route === route) {
      if (state.route === 'gaoshan') { if (window.Gaoshan && Gaoshan.focus) Gaoshan.focus(); return; }
      if (state.route === 'download' || state.route === 'content' || state.route === 'multiplayer' || state.route === 'xiyuedian') render({ preserveScroll: true });
      return;
    }
    const targetHash = `#/${route}`;
    if (location.hash !== targetHash) {
      try { history.pushState(null, '', targetHash); } catch (_) { location.hash = targetHash; }
    }
    enterRoute(route);
  }

  async function enterRoute(route) {
    if (!ROUTES[route]) route = 'home';
    if (route !== 'multiplayer') stopNetPolling();
    if (route !== 'xiyuedian') closeXiyueGame();
    if (route !== 'gaoshan') unmountGaoshan();
    state.route = route;
    state.lastRenderedRoute = null;
    renderChrome();
    render({ resetScroll: true });
    if (route === 'home') {
      if (!state.manifest) ensureManifest();
      refreshInstalled().then(() => { if (state.route === 'home') render({ preserveScroll: true }); });
      loadStats().then(() => { if (state.route === 'home') render({ preserveScroll: true }); });
    } else if (route === 'versions') {
      refreshInstalled().then(() => { if (state.route === 'versions') render({ preserveScroll: true }); });
    } else if (route === 'download') {
      ensureManifest();
      if (state.dl.tab === 'fabric') ensureFabricLoaders(state.fabric.gameVersion || defaultVanillaId());
      else if (state.dl.selectedId) ensureDetail(state.dl.selectedId);
      refreshInstalled().then(() => { if (state.route === 'download') { patchDlList(); patchDlDetail(); } });
    } else if (route === 'content') {
      if (state.contentView === 'discover' && state.contentKind === 'saves') state.contentView = 'installed';
      loadContent(state.contentKind);
      if (state.contentView === 'discover') {
        ensureResourceDefaults();
        if (!state.res.searched && !state.res.loading) runResourceSearch({ offset: state.res.offset });
      }
    } else if (route === 'multiplayer') {
      startNetPolling();
    } else if (route === 'settings') {
      ensureJavaList();
    } else if (route === 'gaoshan') {
      mountGaoshan();
    } else if (route === 'xiyuedian') {
      /* 敬请期待 · 静态页 */
    }
  }

  // -------------------------------------------------------------------------
  // Modals
  // -------------------------------------------------------------------------
  function openModal(descriptor) {
    state.modal = descriptor;
    renderModal();
  }
  function closeModal() {
    if (state.modal && state.modal.onClose) state.modal.onClose();
    state.modal = null;
    modalRoot.innerHTML = '';
  }
  function renderModal() {
    const m = state.modal;
    if (!m) { modalRoot.innerHTML = ''; return; }
    let title = m.title || '';
    let sub = m.sub || '';
    let body = '';
    let foot = '';
    if (m.type === 'account') {
      title = '案前客';
      sub = '点选切换账户，或添一位离线客人';
      const accounts = state.settings.accounts || [];
      body = `
        <div class="modal-account-list">
          ${accounts.length ? accounts.map((a) => {
            const active = a.id === state.settings.activeAccountId;
            return `<div class="account-row${active ? ' active' : ''}" data-action="modal-set-account" data-id="${esc(a.id)}" role="button" tabindex="0">
              <span class="avatar">${esc(firstChar(a.name))}</span>
              <span class="account-row-text"><b>${esc(a.name)}</b><em>${a.type === 'microsoft' ? 'Microsoft 正版账户' : '离线账户'}</em></span>
              ${active ? `<span class="badge installed">当前</span>` : ''}
            </div>`;
          }).join('') : `<p>还没有账户，添加一个离线昵称即可启程。</p>`}
        </div>
        <span class="modal-label">添一位离线客人</span>
        <form class="inline-add" data-form="modal-offline">
          <input class="input" data-field="modal-offline-name" placeholder="离线昵称（1–16 字符）" maxlength="16" autocomplete="off" data-autofocus>
          <button class="btn btn-primary" type="submit">${icon('plus')}添为客</button>
        </form>
        <p class="form-hint">离线账户仅在本机生成 UUID，适合单机与离线游戏；进入正版服务器需使用微软正版账户（可在「案头」登录）。</p>`;
      foot = `<button class="btn" data-action="modal-goto-settings">${icon('sliders')}管理账户与正版登录</button><button class="btn btn-primary" data-action="modal-close">完成</button>`;
    } else if (m.type === 'confirm') {
      title = m.title || '确认';
      body = `<p>${m.html || esc(m.message || '')}</p>`;
      foot = `<button class="btn" data-action="modal-close">${esc(m.cancelText || '再想想')}</button><button class="btn ${m.danger ? 'btn-accent' : 'btn-primary'}" data-action="modal-confirm">${esc(m.confirmText || '确认')}</button>`;
    } else if (m.type === 'rename') {
      title = '自定义版本名称';
      sub = '仅修改启动器显示名称，不改动版本目录与原始版本 ID';
      const cur = state.installed.find((x) => x.id === m.versionId);
      const initial = cur ? vAlias(cur) : '';
      body = `
        <form id="rename-form" data-form="modal-rename" class="rename-form">
          <label class="modal-label" for="rename-input">显示名称（最多 32 字，留空则恢复原始版本 ID）</label>
          <input class="input" id="rename-input" data-field="rename-name" maxlength="32" value="${esc(initial)}" placeholder="${esc(m.versionId)}" autocomplete="off" data-autofocus>
          <div class="form-hint" style="margin-top:8px">原始版本 ID：<b>${esc(m.versionId)}</b>。自定义名称会显示在藏卷阁、首页当前卷册与启动流程里，模组与加载器识别仍使用原始 ID。</div>
        </form>`;
      foot = `<button class="btn" data-action="modal-close">取消</button><button class="btn btn-primary" type="submit" form="rename-form">${icon('check')}保存名称</button>`;
    } else if (m.type === 'mobile') {
      const versionHint = m.versionId || state.dl.selectedId || state.manifest?.latest?.release || homeHeroVersion().id || '最新正式版';
      const account = accountOf();
      const nick = account?.name || '墨客';
      const defs = engineDefsWithState();
      const installed = defs.filter((e) => e.installed);
      if (api.platform === 'ios') {
        title = '手机运行 · iOS 说明';
        sub = '平台限制与串流替代方案';
        body = `
          <p>iPhone / iPad 不允许应用携带 JIT 编译器，也无法侧载第三方 JVM 运行时，因此 <strong>iOS 不能本地启动 Minecraft Java 版</strong>。这是系统层面的限制。</p>
          <div class="alert jade">${icon('check-circle')}<div><strong>用手机玩 Java 版的可落地方案：</strong>在 Windows / Linux 电脑上运行云昭·曦月桌面版完整内核，再用 Moonlight / Steam Link / Parsec 把电脑画面与声音串流到手机，手机只作屏幕与手柄。</div></div>
          <p>手机端可以先把版本号、昵称准备好，进电脑端后直接使用；电脑端默认写入简体中文语言。</p>
          <p class="form-hint">当前版本：<b>${esc(versionHint)}</b> · 昵称：<b>${esc(nick)}</b>。iOS 工程需在 macOS 用 Xcode 编译签名后安装，详细步骤见 README。</p>`;
        foot = `<button class="btn" data-action="copy-text" data-copy="${esc(versionHint)}">复制版本号</button><button class="btn" data-action="copy-text" data-copy="${esc(nick)}">复制昵称</button><button class="btn btn-primary" data-action="modal-close">知道了</button>`;
      } else {
        title = '手机运行 · 内置引擎与摇杆';
        sub = 'Android · 内置离线引擎包 + 云泽半透明摇杆';
        const busy = state.mobileBusy;
        const pojav = defs.find((e) => e.bundled && e.installed);
        const joystick = state.joystickInfo || {};
        const engineCards = defs.map((e) => {
          if (e.bundled) {
            return `
          <div class="engine-box">
            <div class="engine-head">
              <b>${esc(e.name)}</b>
              <span class="badge ${e.installed ? 'installed' : 'gold'}">${e.installed ? '已安装' : '本机内置 · 离线包'}</span>
              <span class="badge old">约 147 MB</span>
              <span class="engine-actions">
                ${e.installed
                  ? `<button class="btn btn-primary btn-sm" data-action="open-engine" data-pkg="${esc(e.installedPkg || e.pkg)}" data-version="${esc(versionHint)}">${icon('play')}启动引擎（PojavLauncher）</button>`
                  : `<button class="btn btn-accent btn-sm" data-action="install-bundled-engine" ${busy ? 'disabled' : ''}>${icon('download')}${busy === 'install' ? '正在唤起安装…' : '安装内置引擎'}</button>`}
              </span>
            </div>
            <p class="form-hint" style="margin:6px 0 0">${esc(e.desc)}${e.installed && e.version ? ` · 本机版本 ${esc(e.version)}` : ''}</p>
          </div>`;
          }
          return `
          <div class="engine-box">
            <div class="engine-head">
              <b>${esc(e.name)}</b>
              <span class="badge ${e.installed ? 'installed' : 'old'}">${e.installed ? '已安装' : '可选外置'}</span>
              <span class="engine-actions">
                ${e.installed
                  ? `<button class="btn btn-primary btn-sm" data-action="open-engine" data-pkg="${esc(e.installedPkg || e.pkg)}" data-version="${esc(versionHint)}">${icon('play')}启动 FCL</button>`
                  : `<button class="btn btn-sm" data-action="open-url" data-url="${esc(e.downloadUrl)}">${icon('external')}${esc(e.downloadLabel)}</button>`}
              </span>
            </div>
            <p class="form-hint" style="margin:6px 0 0">${esc(e.desc)}${e.installed && e.version ? ` · 本机版本 ${esc(e.version)}` : ''}</p>
          </div>`;
        }).join('');
        body = `
          <p>手机版已<strong>内置 PojavLauncher 离线安装包与「云泽摇杆」布局</strong>。现在直接点主页的<strong>「启动」</strong>就会<strong>自动打开已安装的引擎</strong>并带入当前版本；若还没安装引擎，会自动弹出内置引擎安装，装好返回云昭后也会自动继续打开引擎。</p>
          <div class="alert${installed.length ? ' jade' : ''}">${icon(installed.length ? 'check-circle' : 'info')}<div><strong>${installed.length ? `已就绪：${installed.map((e) => e.name.split(' ')[0]).join(' / ')}` : '尚未安装运行引擎'}</strong>：${installed.length ? '点「启动」打开引擎，当前版本号会自动带入。' : '首次使用只需点一次「安装内置引擎」，无需联网下载。'}</div></div>
          ${state.mobileInstallMsg ? `<div class="alert">${icon('info')}<div>${esc(state.mobileInstallMsg)}</div></div>` : ''}
          ${engineCards}
          <div class="engine-box joystick-box">
            <div class="engine-head">
              <b>云昭摇杆 · 云泽布局</b>
              <span class="badge ${joystick.imported ? 'installed' : 'gold'}">${joystick.imported ? '已导入过' : '精简半透明'}</span>
              <span class="badge old">8 键</span>
              <span class="engine-actions"><button class="btn btn-accent btn-sm" data-action="import-joystick" ${busy ? 'disabled' : ''}>${icon('pen')}${joystick.imported ? '再次导入摇杆' : '导入摇杆布局'}</button></span>
            </div>
            <p class="form-hint" style="margin:6px 0 8px">参考网易式大圆浮动摇杆：按下即跟手（absolute 浮动）、圆形半透明（约 42% 可见度 + 淡描边，远低于 Pojav 默认不透明度）；去掉 Pojav 默认布局里 Debug / Tab / 第三方 / 聊天等顶部提示键与十字方向键，只保留摇杆 + 跳、潜行、交互/放置、攻击/挖掘、背包、键盘、菜单 7 个键。</p>
            <div class="joystick-preview" aria-hidden="true"><span class="jp-base"></span><span class="jp-knob"></span><i class="jp-btn jp-a">跳</i><i class="jp-btn jp-b">潜</i><i class="jp-btn jp-c">包</i><i class="jp-btn jp-d">键</i></div>
          </div>
          <div class="card mobile-guide">
            <div class="guide-title">四步开玩</div>
            <ol style="padding-left:18px;margin:0;line-height:1.85;font-size:13.5px">
              <li><b>安装内置引擎：</b>点上方「安装内置引擎」，在系统弹窗点「安装」；装好后回到本页会自动刷新为「已安装」（也可点「重新检测」）。</li>
              <li><b>启动并带入版本：</b>点「启动 PojavLauncher」，云昭会把版本 <b>${esc(versionHint)}</b> 带过去；在 Pojav 里首次按提示授予存储权限，并下载对应的 Java 运行时（26.x 选 Java 25）。</li>
              <li><b>导入云泽摇杆：</b>点「导入摇杆布局」跳到 Pojav 导入页，名称已自动填好，直接点导入按钮；回到 Pojav「控制设置」选中「云泽摇杆」（或你改的名称）并启用。</li>
              <li><b>登录开局：</b>昵称可用 <b>${esc(nick)}</b>${account?.type === 'microsoft' ? '（正版账户请在引擎内登录微软账号）' : '（离线即可）'}，进游戏后把语言选为简体中文。</li>
            </ol>
          </div>
          <p class="form-hint">说明：Android 系统不允许普通应用把另一款应用静默装进本机，所以这里的「内置」是离线引擎安装包内置 + 一键唤起安装，首次仍需在系统界面上确认一次。安装后的 JVM、OpenGL 转译与游戏运行由 PojavLauncher 承担；云昭负责界面、版本引导、账号与摇杆布局。${pojav?.installed ? '' : ' 若已有 PojavLauncher，可直接点「重新检测」使用，无需重复安装。'}</p>`;
        foot = `<button class="btn" data-action="copy-text" data-copy="${esc(versionHint)}">复制版本号</button><button class="btn" data-action="copy-text" data-copy="${esc(nick)}">复制昵称</button><button class="btn" data-action="mobile-refresh">${icon('refresh')}重新检测</button><button class="btn btn-primary" data-action="modal-close">完成</button>`;
      }
    } else if (m.type === 'res-versions') {
      const rv = state.res.versions;
      const r = state.res;
      const kind = r.kind;
      const meta = CONTENT_META[kind];
      title = '选择版本';
      sub = `${rv.title || ''} · 仅显示适配 Minecraft ${r.gameVersion || '全部'}${kind === 'mods' && r.loader ? ` · ${RES_LOADER_LABELS[r.loader] || r.loader}` : ''}`;
      const projectBusy = Boolean(r.installs[rv.projectId] && !['done', 'error'].includes(r.installs[rv.projectId].phase));
      let listHtml = '';
      if (rv.loading) {
        listHtml = `<div class="res-modal-empty">${icon('refresh')}<span>正在获取版本列表…</span></div>`;
      } else if (rv.error) {
        listHtml = `<div class="alert error">${icon('info')}<div>${esc(rv.error)}</div></div>`;
      } else if (!rv.list.length) {
        listHtml = `<div class="res-modal-empty">${icon('info')}<span>没有找到适配 Minecraft ${esc(r.gameVersion || '当前版本')}${kind === 'mods' && r.loader ? ` · ${esc(RES_LOADER_LABELS[r.loader] || r.loader)}` : ''} 的${esc(meta.label)}版本。可关闭后切换游戏版本${kind === 'mods' ? '或加载器' : ''}再检索。</span></div>`;
      } else {
        listHtml = rv.list.map((v) => {
          const typeLabel = v.versionType === 'release' ? '正式版' : v.versionType === 'beta' ? '测试版' : v.versionType === 'alpha' ? '早期版' : (v.versionType || '版本');
          const typeCls = v.versionType === 'release' ? 'installed' : v.versionType === 'beta' ? 'fabric' : 'old';
          return `
          <div class="res-version-item">
            <div class="res-version-main">
              <div class="ci-title-row">
                <span class="ci-title">${esc(v.versionNumber || v.name)}</span>
                <span class="badge ${typeCls}">${esc(typeLabel)}</span>
                ${(v.loaders || []).slice(0, 2).map((l) => `<span class="badge ${resLoaderBadgeClass(l)}">${esc(l)}</span>`).join('')}
              </div>
              <div class="ci-meta">
                ${v.fileName ? `<span>${esc(v.fileName)}</span>` : ''}
                ${v.fileSize ? `<span>${fmtBytes(v.fileSize)}</span>` : ''}
                ${v.datePublished ? `<span>${fmtDate(v.datePublished, '')}</span>` : ''}
                ${v.requiredDependencies ? `<span>含 ${v.requiredDependencies} 个必选前置</span>` : ''}
              </div>
            </div>
            <button class="btn btn-accent btn-sm" data-action="res-install-version" data-version-id="${esc(v.id)}" data-project-id="${esc(rv.projectId)}" data-title="${esc(rv.title || '')}"${projectBusy ? ' disabled' : ''}>${icon('download')}下载此版本</button>
          </div>`;
        }).join('');
      }
      body = `<p class="form-hint" style="margin:0 0 10px">按发布时间从新到旧排列；安装时会自动下载并导入对应的 .jar / .zip 文件。</p><div class="res-version-list">${listHtml}</div>`;
      foot = `<button class="btn" data-action="modal-close">关闭</button>`;
    } else if (m.type === 'info') {
      body = m.html || '';
      foot = `<button class="btn btn-primary" data-action="modal-close">知道了</button>`;
    }
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-modal-backdrop>
        <div class="modal${m.wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="modal-head">
            <div><div class="modal-title">${esc(title)}</div>${sub ? `<div class="modal-sub">${esc(sub)}</div>` : ''}</div>
            <button class="modal-close" data-action="modal-close" aria-label="关闭">${icon('x')}</button>
          </div>
          <div class="modal-body">${body}</div>
          <div class="modal-foot">${foot}</div>
        </div>
      </div>`;
    const focusEl = $('[data-autofocus]', modalRoot);
    if (focusEl) setTimeout(() => focusEl.focus(), 60);
  }
  function confirmDialog(opts) {
    openModal({ type: 'confirm', title: opts.title || '请确认', html: opts.html || esc(opts.message || ''), confirmText: opts.confirmText || '确认', cancelText: opts.cancelText || '再想想', danger: opts.danger !== false, onConfirm: opts.onConfirm });
  }

  // -------------------------------------------------------------------------
  // Accounts / settings actions
  // -------------------------------------------------------------------------
  async function addOfflineAccount(name) {
    try {
      const res = await api.accounts.addOffline(name);
      state.settings = res.settings;
      renderChrome();
      toast(`已添为客：${res.account.name}`);
      if (state.modal && state.modal.type === 'account') renderModal();
      if (state.route === 'settings' || state.route === 'home') render({ preserveScroll: true });
      return true;
    } catch (err) {
      toast(err.message || '添加失败', 'error');
      return false;
    }
  }

  async function setActiveAccount(id) {
    try {
      const res = await api.accounts.setActive(id);
      state.settings = res.settings;
      renderChrome();
      toast(`已切换为 ${res.account.name}`);
      if (state.modal && state.modal.type === 'account') renderModal();
      if (state.route === 'settings' || state.route === 'home') render({ preserveScroll: true });
    } catch (err) { toast(err.message, 'error'); }
  }

  function removeAccount(id) {
    const acc = state.settings.accounts.find((a) => a.id === id);
    if (!acc) return;
    confirmDialog({
      title: '移除账户',
      message: `确定要从云昭·曦月中移除账户「${acc.name}」吗？这不会删除 Minecraft 官方账户或正版档案。`,
      confirmText: '移除',
      onConfirm: async () => {
        try {
          const res = await api.accounts.remove(id);
          state.settings = res.settings;
          renderChrome();
          toast('已移除账户');
          if (state.route === 'settings' || state.route === 'home') render({ preserveScroll: true });
        } catch (err) { toast(err.message, 'error'); }
      },
    });
  }

  function stopMsPoll() {
    if (state.ms.timer) { clearTimeout(state.ms.timer); state.ms.timer = null; }
  }
  function refreshMsBox() {
    const el = $('#ms-box-wrap');
    if (el) el.innerHTML = msBoxHtml();
  }
  async function msStart() {
    if (!api.isDesktopCore) { refreshMsBox(); return; }
    const cid = String(state.settings.microsoftClientId || '').trim();
    if (!cid) {
      state.ms = { ...state.ms, phase: 'error', error: '请先填写 Azure 应用（客户端）ID。' };
      refreshMsBox();
      const input = $('#ms-client-id');
      if (input) input.focus();
      return;
    }
    stopMsPoll();
    state.ms = { phase: 'starting', clientId: cid, device: null, error: null, timer: null, interval: 5 };
    refreshMsBox();
    try {
      const device = await api.accounts.msStart(cid);
      state.ms.phase = 'waiting';
      state.ms.device = device;
      state.ms.interval = Math.max(2, Number(device.interval) || 5);
      refreshMsBox();
      scheduleMsPoll();
    } catch (err) {
      state.ms.phase = 'error';
      state.ms.error = err.message || String(err);
      refreshMsBox();
    }
  }
  function scheduleMsPoll() {
    stopMsPoll();
    if (state.ms.phase !== 'waiting' || !state.ms.device) return;
    state.ms.timer = setTimeout(msPollOnce, Math.max(2, state.ms.interval || 5) * 1000);
  }
  async function msPollOnce() {
    if (state.ms.phase !== 'waiting' || !state.ms.device) return;
    try {
      const res = await api.accounts.msPoll(state.ms.clientId, state.ms.device.deviceCode);
      if (res.pending) {
        if (res.slowDown) state.ms.interval = res.interval || Math.min(15, (state.ms.interval || 5) + 3);
        scheduleMsPoll();
        return;
      }
      stopMsPoll();
      state.settings = res.settings;
      state.ms = { phase: 'idle', clientId: state.ms.clientId, device: null, error: null, timer: null, interval: 5 };
      renderChrome();
      toast(`正版登录成功：${res.account.name}`);
      if (state.route === 'settings' || state.route === 'home') render({ preserveScroll: true });
    } catch (err) {
      stopMsPoll();
      state.ms.phase = 'error';
      state.ms.error = err.message || '登录失败';
      state.ms.device = null;
      refreshMsBox();
    }
  }
  function msCancel() {
    stopMsPoll();
    state.ms = { phase: 'idle', clientId: state.ms.clientId, device: null, error: null, timer: null, interval: 5 };
    refreshMsBox();
  }

  async function saveSetting(patch, opts = {}) {
    const prev = { ...state.settings };
    state.settings = { ...state.settings, ...patch };
    applyTheme();
    try {
      state.settings = await api.updateSettings(patch);
    } catch (err) {
      state.settings = prev;
      applyTheme();
      toast(err.message || '保存失败', 'error');
    }
    renderChrome();
    if (opts.rerender) render({ preserveScroll: true });
  }

  async function pickGameDir() {
    if (api.isMobileApp) { openModal({ type: 'mobile' }); return; }
    if (api.mode === 'demo') { toast('演示模式不修改本机目录；桌面端可浏览选择 .minecraft 文件夹'); return; }
    try {
      const res = await api.selectDirectory('选择 .minecraft 游戏目录', state.settings.gameDir);
      if (res.canceled || !res.path) return;
      await saveSetting({ gameDir: res.path });
      await refreshInstalled();
      state.contentCache.clear();
      await loadStats();
      toast('游戏目录已更新');
      if (state.route === 'settings') render({ preserveScroll: true });
    } catch (err) { handleActionError(err); }
  }

  async function pickJava() {
    if (!api.isDesktopCore) { handleActionError(new Error('演示/移动端不选择本机 Java 路径')); return; }
    try {
      const res = await api.selectJava(state.settings.javaPath || undefined);
      if (res.canceled || !res.path) return;
      await saveSetting({ javaPath: res.info?.path || res.path });
      toast(`已选用 Java ${res.info?.major || ''}`);
      ensureJavaList();
      if (state.route === 'settings') render({ preserveScroll: true });
    } catch (err) { handleActionError(err); }
  }

  function handleActionError(err) {
    if (!err) return;
    if (err.code === 'MOBILE_LIMITED') { openModal({ type: 'mobile' }); return; }
    if (err.code === 'DEMO_LIMITED') { toast(err.message || '演示模式不可用该操作', 'error'); return; }
    toast(err.message || String(err), 'error');
  }

  // -------------------------------------------------------------------------
  // Launch flow
  // -------------------------------------------------------------------------
  function launchErrorText(err) {
    if (!err) return '启动失败';
    const msg = err.message || String(err);
    if (err.code === 'MOBILE_LIMITED') return msg;
    return msg;
  }

  async function launchVersion(versionId) {
    if (!versionId) return;
    if (api.isMobileApp) { await autoOpenMobileEngine(versionId); return; }
    if (state.launch.state === 'preparing' || state.launch.state === 'running') {
      toast('已有游戏正在运行，请先结束或等待其退出');
      if (state.route !== 'home') navigate('home');
      return;
    }
    state.launch = { state: 'preparing', versionId, message: '正在准备启动…', percent: 0, logs: [], error: null, pid: null, showLog: false, exit: null, logFile: null, missing: null };
    updateLaunchUI();
    try {
      const res = await api.versions.launch(versionId);
      state.launch.pid = res.pid || state.launch.pid;
    } catch (err) {
      if (state.launch.state === 'preparing') {
        state.launch.state = 'error';
        state.launch.error = launchErrorText(err);
        state.launch.missing = err.missing || null;
        state.launch.logs.push({ line: `[moyun] ${state.launch.error}` });
        updateLaunchUI();
      }
      if (err.code === 'MOBILE_LIMITED') openModal({ type: 'mobile' });
      else toast(err.message || '启动失败', 'error');
    }
  }

  async function stopLaunch() {
    const stopBtn = $('#btn-stop-game');
    if (stopBtn) stopBtn.disabled = true;
    try {
      const res = await api.versions.stop();
      if (res && res.stopped) toast('已关闭游戏');
      else if (res && res.message) toast(res.message, 'error');
      else toast('当前没有正在运行的游戏', 'error');
    } catch (err) {
      toast(err.message || '关闭游戏失败', 'error');
    } finally {
      const running = state.launch.state === 'preparing' || state.launch.state === 'running';
      if (stopBtn) { stopBtn.disabled = !running; stopBtn.classList.toggle('is-idle', !running); }
    }
  }

  // -------------------------------------------------------------------------
  // Action handling
  // -------------------------------------------------------------------------
  async function handleAction(action, el, event) {
    const id = el.dataset.id;
    switch (action) {
      case 'goto': {
        navigate(el.dataset.route || 'home');
        break;
      }
      case 'xiyue-refresh': {
        await refreshXiyueStatus();
        toast('曦月殿状态已刷新');
        break;
      }
      case 'xiyue-install': {
        await startXiyueInstall();
        break;
      }
      case 'xiyue-import': {
        await importXiyueZip();
        break;
      }
      case 'xiyue-cancel': {
        try { await api.xiyue.cancel(xyState().jobId); } catch (_) { /* ignore */ }
        break;
      }
      case 'xiyue-verify': {
        await verifyXiyue();
        break;
      }
      case 'xiyue-remove': {
        confirmDialog({
          title: '卸载曦月殿内容包',
          html: '将删除已解压的曦月殿内容包（约 1.5 GB）。下载缓存默认保留，之后可以离线快速重装；游戏进度记录仍保留在本机。',
          confirmText: '卸载内容包',
          onConfirm: async () => {
            try {
              const st = await api.xiyue.remove(true);
              xyState().status = st;
              xyState().verify = null;
              xyState().notice = '内容包已卸载，下载缓存已保留';
              toast('已卸载曦月殿内容包');
            } catch (err) { toast(err.message || '卸载失败', 'error'); }
            render({ preserveScroll: true });
          },
        });
        break;
      }
      case 'xiyue-open-dir': {
        try { await api.xiyue.openDir(el.dataset.dir || 'pack'); }
        catch (err) { toast(err.message || '无法打开目录', 'error'); }
        break;
      }
      case 'xiyue-save-url': {
        await saveXiyueUrl();
        break;
      }
      case 'xiyue-clear-url': {
        xyState().urlDraft = '';
        await saveXiyueUrl();
        break;
      }
      case 'xiyue-play': {
        openXiyueGame();
        break;
      }
      case 'xiyue-close-game': {
        closeXiyueGame();
        break;
      }
      case 'theme-toggle': {
        const next = state.settings.theme === 'night' ? 'paper' : 'night';
        await saveSetting({ theme: next });
        toast(next === 'night' ? '已换墨玉主题' : '已换宣纸主题');
        break;
      }
      case 'mobile-runtime': {
        openModal({ type: 'mobile', versionId: homeHeroVersion().id });
        refreshMobileEngines({ rerender: true });
        break;
      }
      case 'mobile-refresh': {
        await refreshMobileEngines();
        if (state.modal) renderModal();
        const n = state.mobileEngines.length;
        toast(n ? `已检测到 ${n} 个运行引擎` : '未检测到运行引擎，请点「安装内置引擎」或下载可选引擎后重试');
        break;
      }
      case 'install-bundled-engine': {
        await installBundledEngine();
        break;
      }
      case 'import-joystick': {
        await importJoystickLayout();
        break;
      }
      case 'open-engine': {
        try {
          await api.runtime.open(el.dataset.pkg, el.dataset.version || '');
          toast(el.dataset.version ? `正在打开运行引擎（带入版本 ${el.dataset.version}）…` : '正在打开运行引擎…');
        } catch (err) { toast(err.message || '未能打开运行引擎', 'error'); }
        break;
      }
      case 'open-url': {
        try { await api.openExternal(el.dataset.url); } catch (err) { toast(err.message || '无法打开链接', 'error'); }
        break;
      }
      case 'copy-text': {
        try {
          const text = el.dataset.copy || '';
          const res = await api.runtime?.copy?.(text);
          toast(res?.ok ? `已复制：${text}` : '复制失败，请手动长按复制', res?.ok ? undefined : 'error');
        } catch (err) { toast(err.message || '复制失败', 'error'); }
        break;
      }
      case 'probe-mirrors': {
        await runMirrorProbe();
        break;
      }
      case 'theme-set': {
        const value = el.dataset.value === 'night' ? 'night' : 'paper';
        await saveSetting({ theme: value });
        $$('.swatch').forEach((s) => s.classList.toggle('active', s.dataset.value === value));
        break;
      }
      case 'account-modal': openModal({ type: 'account' }); break;
      case 'launch-main': {
        if (api.isMobileApp) {
          const heroNow = homeHeroVersion();
          // 已安装运行引擎时直接拉起（带入当前版本号）；未安装时自动弹出内置引擎安装。
          await autoOpenMobileEngine(heroNow.id);
          return;
        }
        if (state.launch.state === 'preparing' || state.launch.state === 'running') {
          state.launch.showLog = !state.launch.showLog;
          updateLaunchUI();
          return;
        }
        const hero = homeHeroVersion();
        if (!hero.installed) {
          state.dl.tab = 'vanilla';
          state.dl.filter = 'release';
          state.dl.selectedId = hero.id || defaultVanillaId();
          if (state.dl.selectedId) ensureDetail(state.dl.selectedId);
          navigate('download');
          toast('藏卷阁尚空，先请一卷回来');
          return;
        }
        await launchVersion(hero.id);
        break;
      }
      case 'launch-version': {
        event?.stopPropagation?.();
        await launchVersion(id);
        if (state.route !== 'home') navigate('home');
        break;
      }
      case 'stop-launch': await stopLaunch(); break;
      case 'dismiss-launch': {
        state.launch = { state: 'idle', versionId: null, message: '', percent: 0, logs: [], error: null, pid: null, showLog: false, exit: null, logFile: null, missing: null };
        updateLaunchUI();
        break;
      }
      case 'toggle-log': {
        state.launch.showLog = !state.launch.showLog;
        updateLaunchUI();
        break;
      }
      case 'open-game-dir': {
        try { await api.openGameDir(); if (api.isDesktopCore) toast('已打开游戏目录'); else if (api.mode === 'demo') toast('演示模式不打开本机目录'); } catch (err) { handleActionError(err); }
        break;
      }
      case 'open-version-dir': {
        event?.stopPropagation?.();
        try { await api.versions.openDir(id); toast('已打开版本目录'); } catch (err) { handleActionError(err); }
        break;
      }
      case 'refresh-versions': {
        await refreshInstalled();
        render({ preserveScroll: true });
        toast('已重新翻阅藏卷');
        break;
      }
      case 'select-version': {
        event?.stopPropagation?.();
        if (state.settings.selectedVersionId !== id) {
          await saveSetting({ selectedVersionId: id });
          render({ preserveScroll: true });
          toast(`当前藏卷：${versionTitleById(id)}`);
        }
        break;
      }
      case 'delete-version': {
        event?.stopPropagation?.();
        const v = state.installed.find((x) => x.id === id);
        if (!v) break;
        confirmDialog({
          title: '删除版本',
          html: `确定要删除版本卷 <strong>${esc(vTitle(v))}</strong>${vAlias(v) ? `（原始 ID：${esc(id)}）` : ''} 吗？<br><span class="faint">仅移除该版本目录（约 ${fmtBytes(v.sizeBytes)}），共享的 libraries 与 assets 以及存档、模组不会被删除。</span>`,
          confirmText: '删除',
          onConfirm: async () => {
            try {
              const res = await api.versions.remove(id);
              state.settings = res.settings || state.settings;
              await refreshInstalled();
              toast(`已删除 ${id}`);
              if (state.route === 'versions' || state.route === 'home') render({ preserveScroll: true });
              if (state.route === 'download') { patchDlList(); patchDlDetail(); }
            } catch (err) { toast(err.message, 'error'); }
          },
        });
        break;
      }
      case 'ver-filter': {
        state.verFilter = el.dataset.value || 'all';
        $$('#ver-seg .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.value === state.verFilter));
        patchVerList();
        break;
      }
      case 'clear-ver-search': {
        state.verSearch = '';
        state.verFilter = 'all';
        render({ preserveScroll: true });
        break;
      }
      case 'open-news': {
        state.dl.tab = 'vanilla';
        state.dl.filter = 'release';
        state.dl.search = '';
        state.dl.selectedId = id;
        ensureDetail(id);
        navigate('download');
        requestAnimationFrame(() => ensureDetail(id));
        break;
      }
      case 'retry-manifest': {
        state.manifest = null;
        render({ preserveScroll: true });
        ensureManifest(true);
        break;
      }
      case 'dl-tab': {
        const tab = el.dataset.value;
        state.dl.tab = tab === 'fabric' || tab === 'forge' ? tab : 'vanilla';
        render({ preserveScroll: true });
        if (state.dl.tab === 'fabric') {
          if (!state.fabric.gameVersion) state.fabric.gameVersion = defaultVanillaId();
          ensureFabricLoaders(state.fabric.gameVersion);
        } else if (state.dl.tab === 'forge') {
          if (!state.forge.gameVersion) state.forge.gameVersion = defaultVanillaId();
          ensureForgeLoaders(state.forge.gameVersion);
        } else if (state.dl.selectedId) {
          ensureDetail(state.dl.selectedId);
        }
        break;
      }
      case 'dl-filter': {
        state.dl.filter = el.dataset.value || 'release';
        state.dl.limit = 40;
        const list = filteredManifest();
        if (list.length) {
          state.dl.selectedId = list[0].id;
          ensureDetail(state.dl.selectedId);
        }
        render({ preserveScroll: true });
        break;
      }
      case 'dl-select': {
        if (state.dl.selectedId !== id) {
          state.dl.selectedId = id;
          ensureDetail(id);
          state.lastRenderedRoute = 'download';
          render({ preserveScroll: true });
        }
        break;
      }
      case 'dl-more': {
        state.dl.limit += 40;
        patchDlList();
        break;
      }
      case 'dl-retry-detail': {
        state.dl.detailCache.delete(state.dl.selectedId);
        ensureDetail(state.dl.selectedId);
        patchDlDetail();
        break;
      }
      case 'dl-install': {
        await startVanillaInstall(id || state.dl.selectedId);
        break;
      }
      case 'fabric-install': {
        await startFabricInstall();
        break;
      }
      case 'forge-install': {
        await startForgeInstall();
        break;
      }
      case 'rename-version': {
        event?.stopPropagation?.();
        const rv = state.installed.find((x) => x.id === id);
        if (!rv) break;
        openModal({ type: 'rename', versionId: id });
        break;
      }
      case 'check-update': {
        await checkUpdates({ scroll: true });
        break;
      }
      case 'apply-update': {
        await applyPendingUpdate();
        break;
      }
      case 'clear-hotfix': {
        clearHotfixAction();
        break;
      }
      case 'restart-hotfix': {
        await restartForHotfix();
        break;
      }
      case 'net-refresh': {
        await loadNetInfo(true);
        await pollNetState();
        break;
      }
      case 'net-create': await netCreateAction(); break;
      case 'net-join': await netJoinAction(); break;
      case 'net-reset': await netResetAction(); break;
      case 'net-stop': await netStopAction(); break;
      case 'net-logs': await netToggleLogs(); break;
      case 'net-copy': {
        await copyText(el.dataset.text || '');
        toast(`${el.dataset.label || '内容'}已复制`);
        break;
      }
      case 'dl-cancel': {
        const jid = state.install?.jobId;
        if (jid) await cancelInstall();
        break;
      }
      case 'dl-dismiss-job': {
        state.install = null;
        refreshJobUI();
        if (state.route === 'download') patchDlDetail();
        break;
      }
      case 'content-kind': {
        const kind = el.dataset.value;
        if (!kind || !CONTENT_META[kind]) break;
        if (state.contentView === 'discover') {
          if (kind === 'saves') {
            state.contentView = 'installed';
            await loadContent(kind);
            break;
          }
          if (kind === state.contentKind) break;
          state.contentKind = kind;
          state.res.kind = kind;
          state.res.offset = 0;
          state.res.data = null;
          state.res.error = null;
          state.res.searched = false;
          runResourceSearch({ offset: 0 });
          loadContent(kind);
          break;
        }
        await loadContent(kind);
        break;
      }
      case 'content-discover': {
        if (!CONTENT_META[state.contentKind] || state.contentKind === 'saves') { toast('存档请使用本地导入'); break; }
        state.contentView = 'discover';
        ensureResourceDefaults();
        if (state.res.searched && state.res.data && state.res.data.kind === state.contentKind) render({ preserveScroll: true });
        else runResourceSearch({ offset: 0 });
        break;
      }
      case 'content-back': {
        state.contentView = 'installed';
        await loadContent(state.contentKind);
        break;
      }
      case 'content-refresh': {
        if (state.contentView === 'discover' && state.contentKind !== 'saves') {
          await runResourceSearch({ offset: state.res.offset });
          toast('已重新检索 Modrinth');
          break;
        }
        await loadContent(state.contentKind, { force: true });
        toast('百宝阁已刷新');
        break;
      }
      case 'res-search':
      case 'res-retry': {
        await runResourceSearch({ offset: 0 });
        break;
      }
      case 'res-page': {
        const off = Number(el.dataset.offset) || 0;
        await runResourceSearch({ offset: Math.max(0, off) });
        break;
      }
      case 'res-install': {
        await startResourceInstall(el.dataset.id || '', el.dataset.title || '');
        break;
      }
      case 'res-versions': {
        await openResVersions(el.dataset.id || '', el.dataset.title || '');
        break;
      }
      case 'res-install-version': {
        const pid = el.dataset.projectId || '';
        const vid = el.dataset.versionId || '';
        const title = el.dataset.title || '';
        closeModal();
        await startResourceInstall(pid, title, vid);
        break;
      }
      case 'content-open-dir': {
        try { await api.content.openDir(state.contentKind); if (api.isDesktopCore) toast('已打开文件夹'); } catch (err) { handleActionError(err); }
        break;
      }
      case 'content-import': {
        if (api.isMobileApp) { openModal({ type: 'mobile' }); break; }
        try {
          const res = await api.content.importFiles(state.contentKind);
          if (res.canceled) break;
          if (res.added && res.added.length) {
            toast(`已收入 ${res.added.length} 件${res.skipped && res.skipped.length ? `，跳过 ${res.skipped.length} 件` : ''}`);
          } else if (res.skipped && res.skipped.length) {
            toast(res.skipped[0].reason || '没有可导入的文件', 'error');
          }
          await loadContent(state.contentKind, { force: true });
        } catch (err) { handleActionError(err); }
        break;
      }
      case 'content-toggle': {
        try {
          const name = el.dataset.name;
          const res = await api.content.toggle(state.contentKind, name);
          toast(res.enabled ? '已启用' : '已停用');
          await loadContent(state.contentKind, { force: true });
        } catch (err) { handleActionError(err); }
        break;
      }
      case 'content-delete': {
        const name = el.dataset.name;
        const label = CONTENT_META[state.contentKind].label;
        confirmDialog({
          title: `删除${label}`,
          message: `确定要从游戏目录中删除「${name}」吗？此操作不可撤销。`,
          confirmText: '删除',
          onConfirm: async () => {
            try {
              await api.content.remove(state.contentKind, name);
              toast('已删除');
              await loadContent(state.contentKind, { force: true });
            } catch (err) { handleActionError(err); }
          },
        });
        break;
      }
      case 'set-active-account': await setActiveAccount(id); break;
      case 'remove-account': {
        event?.stopPropagation?.();
        removeAccount(id);
        break;
      }
      case 'pick-game-dir': await pickGameDir(); break;
      case 'open-game-dir-settings': {
        try { await api.openGameDir(); if (api.isDesktopCore) toast('已打开游戏目录'); } catch (err) { handleActionError(err); }
        break;
      }
      case 'pick-java': await pickJava(); break;
      case 'detect-java': {
        state.javaList = [];
        const elList = $('#java-list');
        if (elList) elList.innerHTML = `<div class="java-item"><span>正在识别本机 Java…</span></div>`;
        await ensureJavaList();
        toast('Java 检测完成');
        break;
      }
      case 'ms-start': await msStart(); break;
      case 'ms-cancel': msCancel(); break;
      case 'ms-copy-code': {
        await copyText(el.dataset.code || '');
        toast('设备码已复制');
        break;
      }
      case 'ms-open-link': {
        try {
          await api.openExternal(el.dataset.url || 'https://www.microsoft.com/link');
          if (state.ms.device) await copyText(state.ms.device.userCode);
          toast('已打开授权页，设备码已复制');
        } catch (err) { handleActionError(err); }
        break;
      }
      case 'open-url': {
        try { await api.openExternal(el.dataset.url); } catch (err) { handleActionError(err); }
        break;
      }
      case 'modal-close': closeModal(); break;
      case 'modal-confirm': {
        const fn = state.modal?.onConfirm;
        closeModal();
        if (fn) await fn();
        break;
      }
      case 'modal-set-account': {
        await setActiveAccount(id);
        break;
      }
      case 'modal-goto-settings': closeModal(); navigate('settings'); break;
      default: break;
    }
  }

  // -------------------------------------------------------------------------
  // Event wiring
  // -------------------------------------------------------------------------
  function bindEvents() {
    const xyExit = $('#xy-layer-exit');
    if (xyExit) xyExit.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); closeXiyueGame(); });
    // Sidebar & mobile nav
    $('#side-nav').addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-item');
      if (btn) navigate(btn.dataset.route);
    });
    $('#mobile-nav').addEventListener('click', (e) => {
      const btn = e.target.closest('.mnav-item');
      if (btn) navigate(btn.dataset.route);
    });
    $('#account-mini').addEventListener('click', () => openModal({ type: 'account' }));
    $('#mh-account').addEventListener('click', () => openModal({ type: 'account' }));
    $$('.win-btn').forEach((btn) => btn.addEventListener('click', () => { api.windowAction(btn.dataset.win); }));
    $('#titlebar-update')?.addEventListener('click', () => { openUpdateFromBadge(); });
    $('#mh-update')?.addEventListener('click', () => { openUpdateFromBadge(); });

    // View click
    viewEl.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl || !viewEl.contains(actionEl)) return;
      const tag = actionEl.tagName;
      if (tag === 'A') e.preventDefault();
      handleAction(actionEl.dataset.action, actionEl, e).catch((err) => { console.error(err); toast(err.message || '操作失败', 'error'); });
    });
    // Keyboard on role=button cards
    viewEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('[role="button"][data-action]');
      if (!card || e.target !== card) return;
      e.preventDefault();
      handleAction(card.dataset.action, card, e).catch((err) => toast(err.message || '操作失败', 'error'));
    });
    // 远程图标加载失败时退回文字印章
    viewEl.addEventListener('error', (e) => {
      const img = e.target;
      if (img && img.classList && img.classList.contains('res-icon-img')) img.classList.add('is-failed');
    }, true);

    // View input
    viewEl.addEventListener('input', (e) => {
      const t = e.target;
      if (t.matches('[data-field="dl-search"]')) {
        state.dl.search = t.value;
        state.dl.limit = 40;
        patchDlList();
      } else if (t.matches('[data-field="dl-version-name"]')) {
        state.dl.versionName = t.value;
      } else if (t.matches('[data-field="fabric-version-name"]')) {
        state.fabric.versionName = t.value;
      } else if (t.matches('[data-field="forge-version-name"]')) {
        state.forge.versionName = t.value;
      } else if (t.matches('[data-setting="updateUrl"]')) {
        state.settings.updateUrl = t.value;
      } else if (t.matches('[data-field="xiyuedian-url"]')) {
        xyState().urlDraft = t.value;
      } else if (t.matches('[data-field="net-player"]')) {
        state.net.player = t.value;
      } else if (t.matches('[data-field="net-room"]')) {
        state.net.roomInput = t.value;
      } else if (t.matches('[data-field="ver-search"]')) {
        state.verSearch = t.value;
        patchVerList();
      } else if (t.matches('[data-field="res-query"]')) {
        state.res.query = t.value;
      } else if (t.matches('[data-field="res-game"]')) {
        state.res.gameVersion = t.value.trim();
      } else if (t.matches('[data-setting="memory"]')) {
        const val = Number(t.value) || 512;
        const pct = Math.max(0, Math.min(100, ((val - 512) / (Number(t.max) - 512)) * 100));
        t.style.setProperty('--fill', `${pct}%`);
        const label = $('#memory-val');
        if (label) label.innerHTML = `${val % 1024 === 0 ? val / 1024 : (val / 1024).toFixed(1)}<small>GB</small>`;
      } else if (t.matches('[data-field="ms-client-id"]')) {
        state.settings.microsoftClientId = t.value.trim();
      }
    });

    // View change
    viewEl.addEventListener('change', async (e) => {
      const t = e.target;
      if (t.matches('[data-field="res-game"]')) {
        state.res.gameVersion = t.value.trim();
        if (state.res.searched) await runResourceSearch({ offset: 0 });
      } else if (t.matches('[data-field="res-loader"]')) {
        state.res.loader = t.value;
        if (state.res.searched) await runResourceSearch({ offset: 0 });
      } else if (t.matches('[data-field="res-sort"]')) {
        state.res.sort = t.value;
        if (state.res.searched) await runResourceSearch({ offset: 0 });
      } else if (t.matches('[data-dl-assets]')) {
        state.dl.includeAssets = t.checked;
        await saveSetting({ includeAssets: t.checked });
      } else if (t.matches('[data-setting="memory"]')) {
        await saveSetting({ memory: Number(t.value) || 2048 });
      } else if (t.matches('[data-setting="width"]')) {
        const v = Math.max(0, Math.min(7680, Math.round(Number(t.value) || 0)));
        t.value = v;
        await saveSetting({ width: v });
      } else if (t.matches('[data-setting="height"]')) {
        const v = Math.max(0, Math.min(4320, Math.round(Number(t.value) || 0)));
        t.value = v;
        await saveSetting({ height: v });
      } else if (t.matches('[data-setting="jvmArgs"]')) {
        await saveSetting({ jvmArgs: t.value });
      } else if (t.matches('[data-setting="fpsBoost"]')) {
        await saveSetting({ fpsBoost: t.checked });
        if (state.route === 'settings') render({ preserveScroll: true });
        toast(t.checked ? '已开启帧率优化调度：低延迟 GC + 游戏进程高优先级' : '已关闭帧率优化调度');
      } else if (t.matches('[data-setting="concurrency"]')) {
        await saveSetting({ concurrency: Number(t.value) || 16 });
      } else if (t.matches('[data-setting="downloadThreads"]')) {
        await saveSetting({ downloadThreads: Number(t.value) || 4 });
        toast(Number(t.value) === 1 ? '已关闭单文件分段加速' : `单文件分段加速：${t.value} 连接`);
      } else if (t.matches('[data-setting="downloadSource"]')) {
        state.mirrorProbe = null;
        await saveSetting({ downloadSource: t.value }, { rerender: state.route === 'settings' });
        toast(`下载源：${downloadSourceLabel(t.value)}`);
      } else if (t.matches('[data-setting="customMirrorUrl"]')) {
        await saveSetting({ customMirrorUrl: t.value.trim() }, { rerender: state.route === 'settings' });
        toast(state.settings.customMirrorUrl ? '自定义镜像已保存' : '已清空自定义镜像地址');
      } else if (t.matches('[data-setting="gameLanguage"]')) {
        await saveSetting({ gameLanguage: t.value });
        toast(t.value === 'en_us' ? '进入游戏将使用 English' : '进入游戏默认使用简体中文');
      } else if (t.matches('[data-setting="fullscreen"]')) {
        await saveSetting({ fullscreen: t.checked });
      } else if (t.matches('[data-setting="includeAssets"]')) {
        state.dl.includeAssets = t.checked;
        await saveSetting({ includeAssets: t.checked });
        if (state.route === 'settings') render({ preserveScroll: true });
      } else if (t.matches('[data-setting="reduceMotion"]')) {
        await saveSetting({ reduceMotion: t.checked });
        if (state.route === 'settings') render({ preserveScroll: true });
      } else if (t.matches('[data-field="ms-client-id"]')) {
        await saveSetting({ microsoftClientId: t.value.trim() });
      } else if (t.matches('[data-role="fabric-game"]')) {
        state.fabric.gameVersion = t.value;
        state.fabric.loaders = [];
        state.fabric.loader = null;
        state.fabric.error = null;
        render({ preserveScroll: true });
        ensureFabricLoaders(t.value);
      } else if (t.matches('[data-role="fabric-loader"]')) {
        state.fabric.loader = t.value;
        render({ preserveScroll: true });
      } else if (t.matches('[data-role="forge-game"]')) {
        state.forge.gameVersion = t.value;
        state.forge.loaders = [];
        state.forge.loader = null;
        state.forge.error = null;
        render({ preserveScroll: true });
        ensureForgeLoaders(t.value);
      } else if (t.matches('[data-role="forge-loader"]')) {
        state.forge.loader = t.value;
        render({ preserveScroll: true });
      } else if (t.matches('[data-setting="autoUpdate"]')) {
        await saveSetting({ autoUpdate: t.checked });
        if (state.route === 'settings') render({ preserveScroll: true });
        toast(t.checked ? '已开启启动时自动热更新' : '已关闭启动时自动热更新');
      } else if (t.matches('[data-setting="versionIsolation"]')) {
        const turningOn = t.checked;
        await saveSetting({ versionIsolation: turningOn });
        refreshInstalled().catch(() => {});
        if (state.route === 'settings') render({ preserveScroll: true });
        toast(turningOn ? '版本隔离已开启' : '版本隔离已关闭：所有版本共用主目录的内容');
        if (turningOn && api.isDesktopCore) {
          const vid = state.settings.selectedVersionId;
          if (vid) {
            confirmDialog({
              title: '开启版本隔离',
              html: `已为《${esc(versionTitleById(vid))}》开启版本隔离：存档、模组、配置、资源包、光影将独立存放在 <code>versions/${esc(vid)}/</code>。<br><span class="faint">是否把当前主目录里已有的存档、模组、配置、资源包与光影合并复制到该版本目录？（同名文件不覆盖，可安全重复操作）</span>`,
              confirmText: '复制现有内容',
              onConfirm: async () => {
                try {
                  const res = await api.isolation.migrate(vid);
                  if (res && res.copied && res.copied.length) toast(`已复制到隔离目录：${res.copied.join('、')}`);
                  else toast('隔离目录无需迁移：没有可复制的现有内容');
                  refreshInstalled().catch(() => {});
                  if (state.route === 'settings') render({ preserveScroll: true });
                } catch (err) { toast(err.message || '迁移失败', 'error'); }
              },
            });
          }
        }
      } else if (t.matches('[data-setting="updateUrl"]')) {
        const val = t.value.trim();
        await saveSetting({ updateUrl: val });
        state.updates.result = null;
        state.updates.error = null;
        if (state.route === 'settings') render({ preserveScroll: true });
        toast(val ? '更新地址已保存，可点击「检查更新」' : '已清空自定义地址：恢复默认 GitHub 热更清单');
      }
    });

    // View submit (offline add in settings / resource search)
    viewEl.addEventListener('submit', async (e) => {
      const form = e.target.closest('form[data-form]');
      if (!form) return;
      e.preventDefault();
      if (form.dataset.form === 'offline-add') {
        const input = $('[data-field="offline-name"]', form);
        const name = input ? input.value.trim() : '';
        const ok = await addOfflineAccount(name);
        if (ok && input) input.value = '';
      } else if (form.dataset.form === 'res-search') {
        const input = $('[data-field="res-query"]', form);
        if (input) state.res.query = input.value;
        await runResourceSearch({ offset: 0 });
      }
    });

    // Modal events
    modalRoot.addEventListener('click', (e) => {
      if (e.target.matches('[data-modal-backdrop]')) { closeModal(); return; }
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;
      handleAction(actionEl.dataset.action, actionEl, e).catch((err) => toast(err.message || '操作失败', 'error'));
    });
    modalRoot.addEventListener('submit', async (e) => {
      const form = e.target.closest('form[data-form]');
      if (!form) return;
      e.preventDefault();
      if (form.dataset.form === 'modal-offline') {
        const input = $('[data-field="modal-offline-name"]', form);
        const name = input ? input.value.trim() : '';
        const ok = await addOfflineAccount(name);
        if (ok && input) input.value = '';
      } else if (form.dataset.form === 'modal-rename') {
        const m = state.modal;
        const input = $('[data-field="rename-name"]', form);
        if (m && m.type === 'rename') await renameVersion(m.versionId, input ? input.value : '');
      }
    });
    modalRoot.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const target = e.target.closest('[role="button"][data-action]');
        if (target) { e.preventDefault(); handleAction(target.dataset.action, target, e).catch((err) => toast(err.message || '操作失败', 'error')); }
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.modal) closeModal();
      }
    });

    // Routing hash fallback
    window.addEventListener('hashchange', () => {
      const r = (location.hash || '').replace(/^#\/?/, '') || 'home';
      if (ROUTES[r] && r !== state.route) enterRoute(r);
    });
    window.addEventListener('popstate', () => {
      const r = (location.hash || '').replace(/^#\/?/, '') || 'home';
      if (ROUTES[r] && r !== state.route) enterRoute(r);
    });

    // Native Android callbacks
    window.inkOnEngineInstallResult = function inkOnEngineInstallResult(ok, message) {
      state.mobileBusy = '';
      state.mobileInstallMsg = message || (ok ? '内置引擎已安装完成，正在自动打开引擎…' : '内置引擎未安装，可再次点击「安装内置引擎」重试。');
      if (ok) {
        state.joystickInfo = state.joystickInfo || {};
        armMobileAutoOpen((state.modal && state.modal.versionId) || '');
      }
      refreshMobileEngines({ rerender: true }).then(() => { if (ok) resumePendingMobileAutoOpen(); });
      toast(state.mobileInstallMsg, ok ? undefined : 'error');
    };
    window.inkOnEngineInstalled = function inkOnEngineInstalled(pkg) {
      state.mobileBusy = '';
      state.mobileInstallMsg = '内置引擎已安装完成，正在自动打开引擎…';
      armMobileAutoOpen((state.modal && state.modal.versionId) || '');
      refreshMobileEngines({ rerender: true }).then(() => resumePendingMobileAutoOpen());
      toast('内置引擎已安装完成');
    };
    window.inkOnHotfixApplied = function inkOnHotfixApplied() {
      refreshMobileEngines();
    };

    // Native Android back handling
    window.inkHandleBack = function inkHandleBack() {
      if (state.modal) { closeModal(); return true; }
      if (state.route === 'content' && state.contentView === 'discover') {
        state.contentView = 'installed';
        loadContent(state.contentKind);
        return true;
      }
      if (state.route !== 'home') { navigate('home'); return true; }
      return false;
    };
  }

  function bindApiEvents() {
    api.on('install-progress', async (p) => {
      if (!p) return;
      if (!state.install) {
        if (p.jobId) {
          // Unknown job (started elsewhere); ignore
        }
        return;
      }
      if (state.install.jobId && p.jobId && p.jobId !== state.install.jobId) return;
      if (state.install.pending || !state.install.jobId) {
        if (p.jobId) state.install.jobId = p.jobId;
        delete state.install.pending;
      }
      if (p.bytesDone > 0 && !p.done) {
        const now = Date.now();
        const prev = state._lastInstallSample;
        if (prev && now - prev.t >= 400 && p.bytesDone >= prev.b) {
          const inst = (p.bytesDone - prev.b) / ((now - prev.t) / 1000);
          state.install.speed = state.install.speed ? state.install.speed * 0.6 + inst * 0.4 : inst;
        }
        state._lastInstallSample = { b: p.bytesDone, t: now };
        p.speed = state.install.speed || 0;
      } else if (p.phase === 'meta' || p.done) {
        state._lastInstallSample = null;
      }
      Object.assign(state.install, p);
      if (p.done) state.install.done = true;
      refreshJobUI();
      if (p.phase === 'error') {
        toast(p.error || p.message || '安装失败', 'error');
      } else if (p.phase === 'cancelled') {
        toast('已取消安装');
        if (state.install) { state.install.done = true; state.install.phase = 'cancelled'; }
        refreshJobUI();
      } else if (p.phase === 'done' && p.done && !state.install._finalized) {
        state.install._finalized = true;
        state.install.done = true;
        await finalizeInstall(state.install);
      }
    });

    api.on('launch-event', (ev) => {
      if (!ev) return;
      const cur = state.launch;
      if (ev.state === 'log') {
        const lines = Array.isArray(ev.lines) ? ev.lines : [];
        for (const l of lines) cur.logs.push(l);
        if (cur.logs.length > 160) cur.logs.splice(0, cur.logs.length - 160);
        if (ev.versionId && cur.versionId !== ev.versionId) cur.versionId = ev.versionId;
        updateLaunchUI();
        return;
      }
      if (ev.state === 'preparing') {
        cur.state = 'preparing';
        cur.versionId = ev.versionId || cur.versionId;
        cur.message = ev.message || cur.message;
        cur.percent = ev.percent != null ? ev.percent : cur.percent;
        cur.error = null;
        cur.missing = null;
        updateLaunchUI();
        return;
      }
      if (ev.state === 'running') {
        cur.state = 'running';
        cur.versionId = ev.versionId || cur.versionId;
        cur.pid = ev.pid || cur.pid;
        cur.logFile = ev.logFile || cur.logFile;
        cur.message = '游戏运行中';
        cur.percent = 100;
        updateLaunchUI();
        return;
      }
      if (ev.state === 'exited') {
        cur.state = 'exited';
        cur.exit = { code: ev.code, signal: ev.signal, durationMs: ev.durationMs };
        cur.showLog = false;
        updateLaunchUI();
        toast(`游戏已退出（${cur.versionId || ''}）`);
        if (state.route === 'home') render({ preserveScroll: true });
        return;
      }
      if (ev.state === 'crashed') {
        cur.state = 'crashed';
        cur.exit = { code: ev.code, signal: ev.signal, durationMs: ev.durationMs };
        cur.logFile = ev.logFile || cur.logFile;
        for (const line of ev.tail || []) if (!cur.logs.some((x) => x.line === line)) cur.logs.push({ line });
        cur.showLog = true;
        updateLaunchUI();
        toast('游戏异常退出，请查看日志', 'error');
        if (state.route === 'home') render({ preserveScroll: true });
        return;
      }
      if (ev.state === 'error') {
        cur.state = 'error';
        cur.error = ev.message || '启动失败';
        cur.missing = ev.missing || null;
        cur.versionId = ev.versionId || cur.versionId;
        updateLaunchUI();
        if (state.route === 'home') render({ preserveScroll: true });
        return;
      }
    });

    api.on('window-state', () => { /* reserved */ });
    api.on('resources-progress', (p) => {
      if (!p || !p.requestId) return;
      const r = state.res;
      const key = r.pending && r.pending[p.requestId];
      if (!key) return;
      const cur = r.installs[key] || {};
      r.installs[key] = {
        ...cur,
        phase: p.phase === 'done' ? 'finishing' : p.phase,
        percent: p.percent != null ? p.percent : cur.percent,
        message: p.message || cur.message,
        filename: p.filename || cur.filename,
        dependency: p.dependency != null ? Boolean(p.dependency) : cur.dependency,
      };
      if (p.phase === 'installed' && !p.dependency) r.installs[key].percent = 100;
      updateResProgressDom(key);
    });
    api.on('xiyue-progress', (p) => {
      if (!p) return;
      const x = xyState();
      if (x.jobId && p.jobId && p.jobId !== x.jobId) return;
      if (!x.installing && !x.jobId && (p.phase === 'download' || p.phase === 'verify' || p.phase === 'extract' || p.phase === 'validate')) return;
      x.progress = p;
      if (!x.jobId && p.jobId) x.jobId = p.jobId;
      if (p.phase === 'done' || p.phase === 'error' || p.phase === 'cancelled') x.installing = false;
      if (p.phase === 'error') x.error = p.message || '安装失败';
      patchXiyueProgress();
    });
    api.on('updates-progress', (p) => {
      if (!p) return;
      state.updates.progress = p;
      if (state.route === 'settings') {
        const host = $('#update-progress-host');
        if (host) host.innerHTML = updateProgressHtml();
      }
    });
  }

  // -------------------------------------------------------------------------
  // Ink dust particles (subtle)
  // -------------------------------------------------------------------------
  function startInkDust() {
    const canvas = $('#ink-dust');
    if (!canvas) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const ctx = canvas.getContext('2d');
    let w = 0; let h = 0; let particles = []; let raf = null; let last = 0;
    const count = () => Math.max(9, Math.min(18, Math.round((window.innerWidth * window.innerHeight) / 110000)));
    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function spawn(initial = false) {
      return {
        x: Math.random() * w,
        y: initial ? Math.random() * h : -20,
        r: 1.2 + Math.random() * 2.8,
        vy: 9 + Math.random() * 16,
        vx: -6 + Math.random() * 12,
        drift: Math.random() * Math.PI * 2,
        alpha: 0.06 + Math.random() * 0.12,
        streak: Math.random() > 0.65,
      };
    }
    function reset() {
      resize();
      particles = Array.from({ length: count() }, () => spawn(true));
    }
    function frame(ts) {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      if (ts - last < 36) return;
      const dt = Math.min(0.08, (ts - last) / 1000 || 0.04);
      last = ts;
      if (!w || !h) resize();
      ctx.clearRect(0, 0, w, h);
      const night = document.documentElement.dataset.theme === 'night';
      const base = night ? '235, 225, 210' : '38, 35, 30';
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.drift += dt * 0.5;
        p.x += (p.vx + Math.sin(p.drift) * 7) * dt;
        p.y += p.vy * dt;
        if (p.y > h + 24 || p.x < -30 || p.x > w + 30) { particles[i] = spawn(false); continue; }
        ctx.beginPath();
        if (p.streak) {
          ctx.ellipse(p.x, p.y, p.r * 0.55, p.r * 1.7, 0.5 + Math.sin(p.drift) * 0.5, 0, Math.PI * 2);
        } else {
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        }
        ctx.fillStyle = `rgba(${base}, ${p.alpha})`;
        ctx.fill();
      }
    }
    reset();
    window.addEventListener('resize', () => { cancelAnimationFrame(raf); reset(); raf = requestAnimationFrame(frame); });
    raf = requestAnimationFrame(frame);
  }

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------
  async function boot() {
    try {
      state.appInfo = await api.appInfo();
    } catch (_) { state.appInfo = { platform: api.platform, mode: api.mode, version: '1.4.5', name: '云昭·曦月' }; }
    try {
      state.settings = await api.getSettings();
    } catch (err) {
      console.error(err);
      state.settings = { accounts: [], activeAccountId: null, gameDir: '', memory: 4096, theme: 'paper', reduceMotion: false, selectedVersionId: null, downloadSource: 'auto', customMirrorUrl: '', downloadThreads: 4, gameLanguage: 'zh_cn', updateUrl: '', versionAliases: {} };
    }
    state.settings.downloadSource = state.settings.downloadSource || 'auto';
    if (state.settings.downloadThreads == null) state.settings.downloadThreads = 4;
    state.settings.customMirrorUrl = state.settings.customMirrorUrl || '';
    state.settings.gameLanguage = state.settings.gameLanguage || 'zh_cn';
    state.settings.updateUrl = state.settings.updateUrl || '';
    if (state.settings.autoUpdate == null) state.settings.autoUpdate = true;
    if (state.settings.versionIsolation == null) state.settings.versionIsolation = false;
    state.settings.versionAliases = state.settings.versionAliases || {};
    const __acc = (state.settings.accounts || []).find((x) => x.id === state.settings.activeAccountId) || (state.settings.accounts || [])[0];
    if (__acc && __acc.name) state.net.player = __acc.name;
    state.dl.includeAssets = state.settings.includeAssets !== false;
    state.ms.clientId = state.settings.microsoftClientId || '';
    xyState();
    const hashRoute = (location.hash || '').replace(/^#\/?/, '') || 'home';
    state.route = ROUTES[hashRoute] ? hashRoute : 'home';
    applyTheme();
    bindEvents();
    bindApiEvents();
    renderChrome();
    render({ resetScroll: true });
    startInkDust();
    state.ready = true;

    // Background loads
    refreshInstalled().then(() => { if (state.route === 'home' || state.route === 'versions') render({ preserveScroll: true }); });
    loadUpdateInfo().then(() => { renderUpdateBadge(); if (state.route === 'settings' && state.settings) render({ preserveScroll: true }); });
    loadStats().then(() => { if (state.route === 'home') render({ preserveScroll: true }); });
    ensureManifest();
    if (state.route !== 'home') enterRoute(state.route);
    // 渠道标识（体验服）
    if (IS_TRIAL) {
      ['#trial-chip', '#side-trial-chip'].forEach((sel) => { const el = $(sel); if (el) el.hidden = false; });
    }
    // 自动热更新：仅正式版启用；体验服不查询、不推送、不应用任何更新
    if (!IS_TRIAL) setTimeout(() => { autoCheckUpdates(); }, 1800);
    else renderUpdateBadge();
    if (api.isMobileApp) {
      refreshMobileEngines().then(() => { if (state.route === 'home') render({ preserveScroll: true }); });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshMobileEngines({ rerender: true }).then(() => resumePendingMobileAutoOpen());
      });
    }
    // Recover launch status if renderer reloaded while a game is running
    try {
      const st = await api.versions.status();
      if (st && st.running) {
        state.launch = { state: 'running', versionId: st.versionId, message: '游戏运行中', percent: 100, logs: [{ line: '游戏进程正在运行…' }], error: null, pid: st.pid, showLog: false, exit: null, logFile: st.logFile || null, missing: null };
        if (state.route === 'home') render({ preserveScroll: true });
        renderChrome();
      }
    } catch (_) { /* ignore */ }
  }

  boot();
})();