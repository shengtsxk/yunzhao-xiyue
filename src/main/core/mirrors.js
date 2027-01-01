'use strict';

/**
 * 墨韵启动器 · 下载源与镜像路由
 *
 * 支持五种策略：
 *   auto         智能：国内镜像优先（BMCLAPI → FastMCMirror），全部不可用时回退官方源
 *   bmclapi      BMCLAPI 镜像（失败自动回退官方源）
 *   fastmcmirror FastMCMirror 镜像（失败自动回退官方源）
 *   official     Mojang 官方源
 *   custom       自定义 BMCLAPI 兼容镜像（失败自动回退官方源）
 *
 * 镜像探测使用一个小体积、固定哈希的原版资源对象（约 9 KB），
 * 4.5 秒内返回 200 且字节数正确才算可用，避免下载到坏文件。
 */

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const PROBE_ASSET_PATH = '/b6/b62ca8ec10d07e6bf5ac8dae0c8c1d2e6a1e3356';
const PROBE_ASSET_URL = `https://resources.download.minecraft.net${PROBE_ASSET_PATH}`;
const PROBE_ASSET_SIZE = 9101;
const PROBE_CACHE_TTL = 5 * 60 * 1000;
const PROBE_TIMEOUT = 6500;
const USER_AGENT = 'YunzhaoLauncher/1.4.5 (Minecraft Java Launcher)';

const BMCL_BASE = 'https://bmclapi2.bangbang93.com';
const FMM = {
  meta: 'https://launchermeta.fastmcmirror.org',
  data: 'https://launcher.fastmcmirror.org',
  resources: 'https://resources.fastmcmirror.org',
  libraries: 'https://libraries.fastmcmirror.org',
  fabricMeta: 'https://fabricmeta.fastmcmirror.org',
  fabricMaven: 'https://fabric.fastmcmirror.org',
};

const SOURCES = ['auto', 'bmclapi', 'fastmcmirror', 'official', 'custom'];

const SOURCE_LABELS = {
  auto: '智能 · 国内镜像优先',
  bmclapi: 'BMCLAPI 镜像',
  fastmcmirror: 'FastMCMirror 镜像',
  official: 'Mojang 官方源',
  custom: '自定义镜像',
};

const MIRROR_INFO = {
  official: { label: 'Mojang 官方源', short: '官方源', home: 'https://www.minecraft.net/' },
  bmclapi: { label: 'BMCLAPI 镜像', short: 'BMCLAPI', home: 'https://bmclapi2.bangbang93.com/' },
  fastmcmirror: { label: 'FastMCMirror 镜像', short: 'FastMCMirror', home: 'https://fastmcmirror.org/' },
  custom: { label: '自定义镜像', short: '自定义', home: '' },
};

const MOJANG_META_HOSTS = new Set([
  'piston-meta.mojang.com',
  'launchermeta.mojang.com',
  'launcher.mojang.com',
  'piston-data.mojang.com',
]);
const MOJANG_DATA_HOSTS = new Set(['piston-data.mojang.com', 'launcher.mojang.com']);
const MOJANG_META_ONLY_HOSTS = new Set(['piston-meta.mojang.com', 'launchermeta.mojang.com']);

const probeCache = new Map();

function normalizeSource(value) {
  const v = String(value || 'auto').trim().toLowerCase();
  return SOURCES.includes(v) ? v : 'auto';
}

function normalizeCustomBase(value) {
  let base = String(value || '').trim();
  if (!base) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(base)) {
    if (!/^https?:\/\//i.test(base)) return '';
  } else {
    base = `https://${base}`;
  }
  try {
    const u = new URL(base);
    if (!/^https?:$/.test(u.protocol)) return '';
    // 去掉末尾斜杠与查询串，避免拼接出错误路径
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

function normalizeConfig(settings = {}) {
  const source = normalizeSource(settings.downloadSource);
  let customBase = normalizeCustomBase(settings.customMirrorUrl);
  if (source === 'custom' && !customBase) {
    // 没填自定义地址时按「智能」处理，避免运行时无源可用
    return { source: 'auto', requestedSource: 'custom', customBase: '' };
  }
  return { source, requestedSource: source, customBase };
}

function validateCustomMirrorUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return normalizeCustomBase(raw);
}

function buildChain(config) {
  switch (config.source) {
    case 'official':
      return ['official'];
    case 'bmclapi':
      return ['bmclapi', 'official'];
    case 'fastmcmirror':
      return ['fastmcmirror', 'official'];
    case 'custom':
      return config.customBase ? ['custom', 'official'] : ['official'];
    case 'auto':
    default:
      return ['bmclapi', 'fastmcmirror', 'official'];
  }
}

function hostSuffix(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * 把 Mojang / Fabric 官方 URL 改写为指定镜像的 URL。
 * 非 Mojang / Fabric 的 URL（例如 Adoptium Java 下载）原样返回。
 */
function mapUrl(url, mirrorId, customBase = '') {
  if (!url || typeof url !== 'string') return url;
  if (mirrorId === 'official') return url;
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const host = u.hostname.toLowerCase();

  if (mirrorId === 'bmclapi' || mirrorId === 'custom') {
    let base = BMCL_BASE;
    if (mirrorId === 'custom') {
      base = normalizeCustomBase(customBase);
      if (!base) return url;
    }
    if (host === 'resources.download.minecraft.net') return `${base}/assets${u.pathname}`;
    if (host === 'libraries.minecraft.net' || host === 'libraries.mojang.com') return `${base}/maven${u.pathname}`;
    if (host === 'meta.fabricmc.net') return `${base}/fabric-meta${u.pathname}`;
    if (host === 'maven.minecraftforge.net' || host === 'files.minecraftforge.net') return `${base}/maven${u.pathname}`;
    if (host === 'maven.fabricmc.net') return `${base}/maven${u.pathname}`;
    if (MOJANG_META_HOSTS.has(host)) return `${base}${u.pathname}${u.search}`;
    return url;
  }

  if (mirrorId === 'fastmcmirror') {
    if (host === 'resources.download.minecraft.net') return `${FMM.resources}${u.pathname}`;
    if (host === 'libraries.minecraft.net' || host === 'libraries.mojang.com') return `${FMM.libraries}${u.pathname}`;
    if (host === 'meta.fabricmc.net') return `${FMM.fabricMeta}${u.pathname}`;
    if (host === 'maven.fabricmc.net') return `${FMM.fabricMaven}${u.pathname}`;
    if (MOJANG_META_ONLY_HOSTS.has(host)) return `${FMM.meta}${u.pathname}${u.search}`;
    if (MOJANG_DATA_HOSTS.has(host)) return `${FMM.data}${u.pathname}${u.search}`;
    if (MOJANG_META_HOSTS.has(host)) return `${FMM.meta}${u.pathname}${u.search}`;
    return url;
  }
  return url;
}

function probeCacheKey(id, customBase) {
  return `${id}|${id === 'custom' ? customBase : ''}`;
}

async function fetchProbe(id, customBase, timeout) {
  // BMCLAPI / 官方 / 自定义源支持直接拉取版本清单（约 280 KB），用它同时测延迟与吞吐；
  // FastMCMirror 的清单路由不稳定，退回固定 9 KB 资源对象校验 + 粗略吞吐。
  const useManifest = id === 'official' || id === 'bmclapi';
  const target = useManifest
    ? mapUrl(MANIFEST_URL, id === 'official' ? 'official' : id, customBase)
    : mapUrl(PROBE_ASSET_URL, id, customBase);
  const started = Date.now();
  let res;
  try {
    res = await fetch(target, {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'identity' },
      signal: AbortSignal.timeout(timeout),
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const elapsed = Math.max(1, Date.now() - started);
    if (useManifest) {
      let json;
      try { json = JSON.parse(buf.toString('utf8')); } catch { throw new Error('清单不是合法 JSON'); }
      if (!json || !Array.isArray(json.versions)) throw new Error('清单格式异常');
    } else if (buf.length !== PROBE_ASSET_SIZE) {
      throw new Error(`探测文件大小异常（${buf.length} 字节）`);
    }
    return {
      id,
      label: MIRROR_INFO[id]?.label || id,
      ok: true,
      latencyMs: elapsed,
      bytes: buf.length,
      speedKbps: Math.round(buf.length / elapsed),
      error: null,
      checkedAt: Date.now(),
    };
  } catch (err) {
    return {
      id,
      label: MIRROR_INFO[id]?.label || id,
      ok: false,
      latencyMs: Date.now() - started,
      bytes: 0,
      speedKbps: 0,
      error: err && err.name === 'TimeoutError' ? '连接超时' : (err?.message || String(err)),
      checkedAt: Date.now(),
    };
  }
}

/**
 * 探测单个镜像；官方源也支持探测（用于界面上的「镜像测速」）。
 * resolveChain 内部跳过官方源探测（官方始终保留在候选末尾作为兜底）。
 */
async function probeMirror(id, customBase = '', { force = false, timeout = PROBE_TIMEOUT } = {}) {
  if (id === 'custom' && !normalizeCustomBase(customBase)) {
    return { id, label: MIRROR_INFO.custom.label, ok: false, latencyMs: 0, error: '未填写自定义镜像地址', checkedAt: Date.now() };
  }
  const key = probeCacheKey(id, normalizeCustomBase(customBase));
  const hit = probeCache.get(key);
  if (!force && hit && Date.now() - hit.checkedAt < PROBE_CACHE_TTL) return { ...hit };
  let result = await fetchProbe(id, normalizeCustomBase(customBase), timeout);
  // 连接偶发抖动（"fetch failed"）时补测一次；HTTP 5xx / 超时不重复等待
  if (!result.ok && !result.error.includes('HTTP') && result.error !== '连接超时') {
    await new Promise((resolve) => setTimeout(resolve, 350));
    result = await fetchProbe(id, normalizeCustomBase(customBase), timeout);
  }
  probeCache.set(key, result);
  return { ...result };
}

function clearProbeCache() {
  probeCache.clear();
}

/**
 * 解析当前生效的镜像链：探测各镜像，健康的按优先级排在前面，官方始终兜底。
 * @returns {Promise<{config, ids: string[], probes: object[], fallbackReason: string|null}>}
 */
async function resolveChain(settings = {}, { force = false, timeout = PROBE_TIMEOUT } = {}) {
  const config = normalizeConfig(settings);
  const chain = buildChain(config);
  const mirrorIds = chain.filter((id) => id !== 'official');
  if (!mirrorIds.length) {
    const probes = config.requestedSource === 'custom'
      ? [{ id: 'custom', label: MIRROR_INFO.custom.label, ok: false, latencyMs: 0, error: '未填写自定义镜像地址', checkedAt: Date.now() }]
      : [];
    return {
      config,
      ids: ['official'],
      probes,
      fallbackReason: config.requestedSource === 'custom' ? '未填写有效的自定义镜像地址，已回退官方源' : null,
    };
  }
  const probeResults = await Promise.all(mirrorIds.map((id) => probeMirror(id, config.customBase, { force, timeout })));
  // 按实测吞吐从快到慢排序，而不是固定优先级；延迟作为并列时的次序
  const healthy = probeResults
    .filter((p) => p.ok)
    .sort((a, b) => (b.speedKbps || 0) - (a.speedKbps || 0) || (a.latencyMs || 0) - (b.latencyMs || 0))
    .map((p) => p.id);
  const failed = probeResults.filter((p) => !p.ok);
  const ids = [...healthy, 'official'];
  let fallbackReason = null;
  if (!healthy.length && failed.length) {
    fallbackReason = `镜像暂不可用（${failed.map((p) => `${p.label}：${p.error}`).join('；')}），已自动回退官方源`;
  } else if (healthy.length && failed.length) {
    fallbackReason = `${failed.map((p) => p.label).join('、')} 不可用，已跳过`;
  }
  return { config, ids, probes: probeResults, fallbackReason };
}

function routerFromResolved(resolved) {
  const { config, ids, probes, fallbackReason } = resolved;
  const candidates = (url) => {
    const list = [];
    for (const id of ids) {
      const mapped = mapUrl(url, id, config.customBase);
      if (mapped && !list.includes(mapped)) list.push(mapped);
    }
    if (!list.length) return [url];
    return list;
  };
  const activeMirrors = ids.filter((id) => id !== 'official');
  const describe = () => ({
    source: config.source,
    requestedSource: config.requestedSource,
    sourceLabel: SOURCE_LABELS[config.source] || SOURCE_LABELS.auto,
    customBase: config.customBase,
    ids: [...ids],
    activeMirrors: activeMirrors.map((id) => ({ id, label: MIRROR_INFO[id]?.label || id })),
    activeLabel: activeMirrors.length
      ? activeMirrors.map((id) => MIRROR_INFO[id]?.short || id).join(' + ')
      : '官方源',
    fallbackOfficial: ids.includes('official'),
    fallbackReason,
    probes,
  });
  return {
    config,
    ids: [...ids],
    probes,
    fallbackReason,
    candidates,
    manifestCandidates: () => candidates(MANIFEST_URL),
    describe,
  };
}

/**
 * 创建一次任务使用的镜像路由器；探测结果会缓存 5 分钟，避免每个文件都测速。
 */
async function createRouter(settings = {}, opts = {}) {
  const resolved = await resolveChain(settings, opts);
  return routerFromResolved(resolved);
}

function offlineRouter() {
  return routerFromResolved({
    config: { source: 'official', requestedSource: 'official', customBase: '' },
    ids: ['official'],
    probes: [],
    fallbackReason: null,
  });
}

/**
 * 探测界面上展示的全部镜像（官方、BMCLAPI、FastMCMirror，以及自定义地址如已填写）。
 */
async function probeAll(settings = {}) {
  const config = normalizeConfig(settings);
  const rawSource = normalizeSource(settings.downloadSource);
  const ids = ['official', 'bmclapi', 'fastmcmirror'];
  const customBase = normalizeCustomBase(settings.customMirrorUrl);
  if (customBase) ids.push('custom');
  const results = await Promise.all(ids.map((id) => probeMirror(id, customBase, { force: true, timeout: 7000 })));
  return {
    source: rawSource,
    sourceLabel: SOURCE_LABELS[rawSource] || SOURCE_LABELS.auto,
    results,
    checkedAt: Date.now(),
  };
}

module.exports = {
  MANIFEST_URL,
  PROBE_ASSET_URL,
  SOURCE_LABELS,
  MIRROR_INFO,
  SOURCES,
  normalizeSource,
  normalizeCustomBase,
  normalizeConfig,
  validateCustomMirrorUrl,
  buildChain,
  mapUrl,
  probeMirror,
  probeAll,
  resolveChain,
  createRouter,
  offlineRouter,
  clearProbeCache,
};