'use strict';

/**
 * 云昭·曦月 · 在线资源寻源（Modrinth）
 *  - 检索：模组 / 资源包 / 光影包，按游戏版本、加载器、排序筛选
 *  - 版本：列出某项目适配当前游戏版本与加载器的文件
 *  - 下载并导入：校验 SHA-1 / SHA-512 与文件大小，原子落盘到 .minecraft/mods|resourcepacks|shaderpacks
 *  - 模组必选前置（dependencies.dependency_type === 'required'）自动解析并一并安装
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ensureDir, exists, fetchJson, downloadFile, sha1File, randomId, formatBytes } = require('./util');
const contentCore = require('./content');
const modSearchI18n = require('../../renderer/mod-search-i18n.js');

const KIND_CONFIG = {
  mods: { projectType: 'mod', exts: ['.jar'], dir: 'mods', label: '模组' },
  resourcepacks: { projectType: 'resourcepack', exts: ['.zip'], dir: 'resourcepacks', label: '资源包' },
  shaderpacks: { projectType: 'shader', exts: ['.zip'], dir: 'shaderpacks', label: '光影包' },
};
const LOADERS = ['fabric', 'forge', 'neoforge', 'quilt'];
const SORTS = ['relevance', 'downloads', 'follows', 'newest', 'updated'];
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const MAX_LIMIT = 24;
const MAX_DEPTH = 8;
const DEFAULT_API = 'https://api.modrinth.com/v2';
const MIRROR_API = 'https://mod.mcimirror.top/modrinth/v2';
const USER_AGENT = 'YunzhaoLauncher/1.4.5 (Minecraft Java Edition launcher; Modrinth resource browser)';

const projectCache = new Map();
const PROJECT_TTL = 10 * 60 * 1000;

function apiBases(apiBase) {
  if (apiBase) return [String(apiBase).replace(/\/+$/, '')];
  const out = [];
  if (process.env.YUNZHAO_MODRINTH_API) out.push(process.env.YUNZHAO_MODRINTH_API.replace(/\/+$/, ''));
  if (process.env.YUNZHAO_MODRINTH_API_FALLBACK) out.push(process.env.YUNZHAO_MODRINTH_API_FALLBACK.replace(/\/+$/, ''));
  out.push(DEFAULT_API, MIRROR_API);
  return [...new Set(out)];
}

async function modrinthGet(apiPath, apiBase) {
  const bases = apiBases(apiBase);
  const candidates = bases.map((b) => `${b}${apiPath}`);
  try {
    return await fetchJson(candidates[0], {
      urlCandidates: candidates,
      retries: 1,
      timeout: 15000,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
  } catch (err) {
    throw new Error(`无法连接 Modrinth 资源库：${err && err.message ? err.message : err}`);
  }
}

function assertId(value, label = '项目 ID') {
  const s = String(value == null ? '' : value).trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) throw new Error(`非法的${label}`);
  return s;
}

function kindConfig(kind) {
  const def = KIND_CONFIG[kind];
  if (!def) throw new Error(`未知的资源类型: ${kind}`);
  return def;
}

function normalizeGameVersion(value) {
  const s = String(value == null ? '' : value).trim();
  if (!s) return '';
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,31}$/.test(s)) throw new Error('游戏版本格式不正确（示例：26.4.1 或 1.21.1）');
  return s;
}

function normalizeLoader(value) {
  const s = String(value == null ? '' : value).trim().toLowerCase();
  if (!s) return '';
  if (!LOADERS.includes(s)) throw new Error(`不支持的加载器: ${value}`);
  return s;
}

function buildFacets(kind, gameVersion, loader) {
  const def = kindConfig(kind);
  const facets = [[`project_type:${def.projectType}`]];
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  const ld = normalizeLoader(loader);
  if (ld && kind === 'mods') facets.push([`categories:${ld}`]);
  return JSON.stringify(facets);
}

function sanitizeFilename(name) {
  let base = String(name == null ? '' : name);
  base = base.replace(/\\/g, '/');
  base = base.slice(base.lastIndexOf('/') + 1);
  base = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').replace(/\s+/g, ' ').trim();
  base = base.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (!base) base = 'resource';
  const ext = path.extname(base).toLowerCase();
  const stem = ext ? base.slice(0, -ext.length) : base;
  const maxStem = 120;
  if (Array.from(stem).length > maxStem) {
    const cut = Array.from(stem).slice(0, maxStem).join('').trim();
    base = `${cut || 'resource'}${ext}`;
  }
  if (!base || base === '.' || base === '..') base = 'resource';
  return base;
}

function hasAllowedExt(filename, exts) {
  const lower = String(filename || '').toLowerCase();
  return exts.some((e) => lower.endsWith(e));
}

function pickVersionFile(version, kind) {
  const def = kindConfig(kind);
  const files = Array.isArray(version && version.files) ? version.files : [];
  const ok = files.filter((f) => f && f.url && hasAllowedExt(f.filename || (() => { try { return decodeURIComponent(new URL(f.url).pathname); } catch { return ''; } })(), def.exts));
  if (!ok.length) return null;
  ok.sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)) || (Number(a.size) || 0) - (Number(b.size) || 0));
  return ok[0];
}

function normalizeHit(hit) {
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
    loaders: cats.filter((c) => LOADERS.includes(String(c).toLowerCase())).slice(0, 4),
    versions: Array.isArray(hit.versions) ? hit.versions.slice(-6).reverse() : [],
    latestVersion: String(hit.latest_version || ''),
    dateModified: hit.date_modified || null,
    projectType: String(hit.project_type || ''),
    titleZh: '',
  };
}

// 为英文项目标题补全常见中文名（Sodium → 钠、Create → 机械动力 等）
function annotateHitI18n(hit) {
  try {
    if (!hit || !hit.title || modSearchI18n.hasZh(hit.title)) return hit;
    const loc = modSearchI18n.localizeProject({ title: hit.title, slug: hit.slug });
    if (loc && loc.zhName) hit.titleZh = loc.zhName;
  } catch (_) { /* 词表异常不影响检索 */ }
  return hit;
}

async function searchResources({ kind, query, gameVersion, loader, index, offset, limit, apiBase } = {}) {
  kindConfig(kind);
  const gv = normalizeGameVersion(gameVersion);
  const ld = normalizeLoader(loader);
  const sort = SORTS.includes(index) ? index : 'relevance';
  const lim = Math.max(1, Math.min(MAX_LIMIT, Number(limit) || 12));
  const off = Math.max(0, Math.min(2000, Math.floor(Number(offset) || 0)));
  const q = String(query == null ? '' : query).trim().slice(0, 100);
  // 中英文双语检索：中文模组名/分类词自动映射为 Modrinth 可检索的英文关键词（如 钠→Sodium、机械动力→Create），英文查询保持原样
  const plan = modSearchI18n.plan(q);
  const effectiveQuery = String(plan.effectiveQuery || q).trim().slice(0, 100);
  const params = new URLSearchParams();
  params.set('query', effectiveQuery);
  params.set('facets', buildFacets(kind, gv, ld));
  params.set('index', sort);
  params.set('limit', String(lim));
  params.set('offset', String(off));
  const data = await modrinthGet(`/search?${params.toString()}`, apiBase);
  const hits = (Array.isArray(data && data.hits) ? data.hits : []).map(normalizeHit).map(annotateHitI18n);
  const searchInfo = {
    input: q,
    effectiveQuery,
    language: plan.language || 'en',
    translated: Boolean(plan.translated),
    matched: Array.isArray(plan.matched) ? plan.matched : [],
    note: plan.note || '',
  };
  return {
    kind,
    query: q,
    effectiveQuery,
    searchInfo,
    gameVersion: gv,
    loader: ld,
    index: sort,
    offset: off,
    limit: lim,
    totalHits: Number(data && data.total_hits) || hits.length,
    hits,
  };
}

function filterVersionsFor(kind, versions, { gameVersion, loader } = {}) {
  const def = kindConfig(kind);
  const gv = normalizeGameVersion(gameVersion);
  const ld = normalizeLoader(loader);
  const out = (Array.isArray(versions) ? versions : []).filter((v) => {
    if (!v || !v.id) return false;
    if (gv && Array.isArray(v.game_versions) && !v.game_versions.includes(gv)) return false;
    if (kind === 'mods' && ld && Array.isArray(v.loaders) && !v.loaders.map((x) => String(x).toLowerCase()).includes(ld)) return false;
    return Boolean(pickVersionFile(v, kind));
  });
  out.sort((a, b) => String(b.date_published || '').localeCompare(String(a.date_published || '')));
  return out;
}

async function fetchProjectVersionsRaw({ projectId, kind, gameVersion, loader, apiBase } = {}) {
  const id = assertId(projectId);
  kindConfig(kind);
  const gv = normalizeGameVersion(gameVersion);
  const ld = normalizeLoader(loader);
  const params = new URLSearchParams();
  if (gv) params.set('game_versions', JSON.stringify([gv]));
  if (kind === 'mods' && ld) params.set('loaders', JSON.stringify([ld]));
  const qs = params.toString();
  const data = await modrinthGet(`/project/${encodeURIComponent(id)}/version${qs ? `?${qs}` : ''}`, apiBase);
  return filterVersionsFor(kind, Array.isArray(data) ? data : [], { gameVersion: gv, loader: ld });
}

function compactVersion(v, kind) {
  const file = pickVersionFile(v, kind);
  const reqDeps = Array.isArray(v.dependencies) ? v.dependencies.filter((d) => d && d.dependency_type === 'required') : [];
  return {
    id: v.id,
    name: String(v.name || v.version_number || v.id),
    versionNumber: String(v.version_number || ''),
    versionType: String(v.version_type || ''),
    loaders: Array.isArray(v.loaders) ? v.loaders : [],
    gameVersions: Array.isArray(v.game_versions) ? v.game_versions.slice(0, 8) : [],
    datePublished: v.date_published || null,
    downloads: Number(v.downloads) || 0,
    fileName: file ? sanitizeFilename(file.filename) : '',
    fileSize: file ? Number(file.size) || 0 : 0,
    requiredDependencies: reqDeps.length,
  };
}

async function listProjectVersions({ projectId, kind, gameVersion, loader, apiBase } = {}) {
  const raw = await fetchProjectVersionsRaw({ projectId, kind, gameVersion, loader, apiBase });
  return raw.map((v) => compactVersion(v, kind));
}

async function getVersion(versionId, apiBase) {
  const id = assertId(versionId, '版本 ID');
  return modrinthGet(`/version/${encodeURIComponent(id)}`, apiBase);
}

async function getProject(projectId, apiBase) {
  const id = assertId(projectId);
  const key = `${apiBase || 'auto'}:${id}`;
  const cached = projectCache.get(key);
  if (cached && Date.now() - cached.at < PROJECT_TTL) return cached.data;
  const data = await modrinthGet(`/project/${encodeURIComponent(id)}`, apiBase);
  projectCache.set(key, { at: Date.now(), data });
  return data;
}

async function resolveDependencyVersion(dep, { kind, gameVersion, loader, apiBase }) {
  if (dep.version_id) return getVersion(dep.version_id, apiBase);
  if (!dep.project_id) return null;
  let raw = await fetchProjectVersionsRaw({ projectId: dep.project_id, kind, gameVersion, loader, apiBase });
  if (!raw.length && gameVersion) raw = await fetchProjectVersionsRaw({ projectId: dep.project_id, kind, gameVersion, loader: '', apiBase });
  return raw[0] || null;
}

async function placeFile({ gameDir, kind, version, project, file, dependency, emit, segments = 4 }) {
  const def = kindConfig(kind);
  const dir = path.join(gameDir, def.dir);
  await ensureDir(dir);
  const filename = sanitizeFilename(file.filename || `${project.slug || project.id}-${version.version_number || version.id}${def.exts[0]}`);
  if (!hasAllowedExt(filename, def.exts)) throw new Error(`文件类型不符：${filename}`);
  const size = Number(file.size) || 0;
  if (size > MAX_FILE_BYTES) throw new Error(`文件过大（${formatBytes(size)}），已放弃下载`);
  const target = path.join(dir, filename);
  const sha1 = file.hashes && file.hashes.sha1 ? String(file.hashes.sha1).toLowerCase() : '';
  const sha512 = file.hashes && file.hashes.sha512 ? String(file.hashes.sha512).toLowerCase() : '';
  const baseInfo = {
    projectId: project.project_id || project.id || version.project_id,
    title: project.title || version.name || filename,
    versionId: version.id,
    versionNumber: version.version_number || version.name || '',
    filename,
    dependency: Boolean(dependency),
    kind,
  };

  if (await exists(target)) {
    const st = await fsp.stat(target);
    let same = false;
    if (size) {
      same = st.size === size;
      if (same && sha1) same = (await sha1File(target)) === sha1;
    } else if (sha1) {
      same = (await sha1File(target)) === sha1;
    } else {
      same = st.size > 0;
    }
    if (same) {
      emit({ phase: 'installed', ...baseInfo, percent: 100, bytes: st.size, totalBytes: st.size, alreadyInstalled: true });
      return { ...baseInfo, path: target, sizeBytes: st.size, alreadyInstalled: true };
    }
  }

  const tmpDir = path.join(gameDir, '.yunzhao-cache', 'resources');
  await ensureDir(tmpDir);
  const tmp = path.join(tmpDir, `${randomId(8)}-${filename}`);
  emit({ phase: 'download', ...baseInfo, percent: 0, bytes: 0, totalBytes: size, message: `下载 ${filename}` });
  try {
    await downloadFile(file.url, tmp, {
      sha1: sha1 || undefined,
      size: size || undefined,
      timeout: 60000,
      retries: 3,
      segments: Number(segments) || 4,
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
      onProgress: ({ bytes, total }) => {
        const tot = total || size || 0;
        emit({
          phase: 'download',
          ...baseInfo,
          percent: tot ? Math.min(100, Math.round((bytes / tot) * 100)) : 0,
          bytes,
          totalBytes: tot,
        });
      },
    });
    const st = await fsp.stat(tmp);
    if (size && st.size !== size) throw new Error(`文件大小不符（${st.size}/${size}）`);
    if (sha512) {
      const actual = await sha1File(tmp, 'sha512');
      if (actual !== sha512) throw new Error('SHA-512 校验失败，文件可能已损坏');
    }
    if (await exists(target)) await fsp.rm(target, { force: true });
    try {
      await fsp.rename(tmp, target);
    } catch {
      await fsp.copyFile(tmp, target);
      await fsp.rm(tmp, { force: true });
    }
    const disabled = `${target}${contentCore.DISABLED_SUFFIX}`;
    if (await exists(disabled)) await fsp.rm(disabled, { force: true });
    emit({ phase: 'installed', ...baseInfo, percent: 100, bytes: st.size, totalBytes: st.size, alreadyInstalled: false });
    return { ...baseInfo, path: target, sizeBytes: st.size, alreadyInstalled: false };
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    await fsp.rm(`${tmp}.part`, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * 下载并导入一个资源版本；若为模组，会自动递归安装必选前置。
 * 返回 { kind, installed, warnings }。主资源失败会抛错；前置失败会进入 warnings，不阻断主资源。
 */
async function installResource({ gameDir, kind, projectId, versionId, gameVersion, loader, apiBase, onProgress, requestId, threads } = {}) {
  const def = kindConfig(kind);
  if (!gameDir || typeof gameDir !== 'string') throw new Error('请先设置游戏目录');
  await ensureDir(gameDir);
  const gv = normalizeGameVersion(gameVersion);
  const ld = normalizeLoader(loader);
  const emit = (p) => {
    if (typeof onProgress !== 'function') return;
    try { onProgress({ requestId: requestId || '', ...p }); } catch { /* ignore listener errors */ }
  };
  const ctx = { kind, gameVersion: gv, loader: ld, apiBase, threads: Math.max(1, Math.min(8, Math.round(Number(threads) || 4))) };
  const warnings = [];
  const installed = [];
  const seenProjects = new Set();

  emit({ phase: 'resolve', message: '正在解析版本与前置依赖…', percent: 0 });

  let rootVersion;
  if (versionId) {
    rootVersion = await getVersion(versionId, apiBase);
  } else if (projectId) {
    const raw = await fetchProjectVersionsRaw({ projectId, kind, gameVersion: gv, loader: ld, apiBase });
    if (!raw.length) {
      const hint = gv ? `Minecraft ${gv}${kind === 'mods' && ld ? ` · ${ld}` : ''}` : '当前筛选条件';
      throw new Error(`未找到适配 ${hint} 的${def.label}版本，可尝试切换游戏版本或加载器`);
    }
    rootVersion = raw[0];
  } else {
    throw new Error('缺少要安装的资源版本');
  }

  const queue = [{ version: rootVersion, dependency: false, depth: 0 }];
  while (queue.length) {
    const item = queue.shift();
    const version = item.version;
    if (!version || !version.id) continue;
    const projectIdOfVersion = String(version.project_id || '');
    if (!projectIdOfVersion) {
      if (item.dependency) { warnings.push({ projectId: '', title: version.name || version.id, message: '前置版本缺少项目信息' }); continue; }
      throw new Error('资源版本信息不完整（缺少 project_id）');
    }
    if (seenProjects.has(projectIdOfVersion)) continue;
    seenProjects.add(projectIdOfVersion);

    let project;
    try {
      project = await getProject(projectIdOfVersion, apiBase);
    } catch (err) {
      if (item.dependency) { warnings.push({ projectId: projectIdOfVersion, title: projectIdOfVersion, message: err.message }); continue; }
      throw err;
    }
    project = { ...project, project_id: project.id || projectIdOfVersion };
    if (project.project_type && project.project_type !== def.projectType) {
      const msg = `项目类型不是${def.label}（${project.project_type}）`;
      if (item.dependency) { warnings.push({ projectId: projectIdOfVersion, title: project.title || projectIdOfVersion, message: msg }); continue; }
      throw new Error(msg);
    }

    const file = pickVersionFile(version, kind);
    if (!file) {
      const msg = `版本 ${version.version_number || version.name || version.id} 没有可安装的 ${def.exts.join(' / ')} 文件`;
      if (item.dependency) { warnings.push({ projectId: projectIdOfVersion, title: project.title || projectIdOfVersion, message: msg }); continue; }
      throw new Error(msg);
    }

    let placed;
    try {
      placed = await placeFile({ gameDir, kind, version, project, file, dependency: item.dependency, emit, segments: ctx.threads });
    } catch (err) {
      if (item.dependency) { warnings.push({ projectId: projectIdOfVersion, title: project.title || projectIdOfVersion, message: err.message }); continue; }
      throw err;
    }
    placed.title = project.title || placed.title;
    installed.push(placed);

    if (kind === 'mods' && item.depth < MAX_DEPTH && Array.isArray(version.dependencies)) {
      for (const dep of version.dependencies) {
        if (!dep || dep.dependency_type !== 'required') continue;
        if (!dep.version_id && !dep.project_id) continue;
        if (dep.project_id && seenProjects.has(String(dep.project_id))) continue;
        try {
          const depVersion = await resolveDependencyVersion(dep, ctx);
          if (!depVersion) {
            warnings.push({ projectId: dep.project_id || '', title: dep.project_id || dep.version_id || '前置', message: '未找到适配当前版本的前置依赖' });
            continue;
          }
          if (depVersion.project_id && seenProjects.has(String(depVersion.project_id))) continue;
          queue.push({ version: depVersion, dependency: true, depth: item.depth + 1 });
        } catch (err) {
          warnings.push({ projectId: dep.project_id || '', title: dep.project_id || dep.version_id || '前置', message: `解析前置失败：${err.message}` });
        }
      }
    }
  }

  const summary = {
    kind,
    installedCount: installed.length,
    downloadedCount: installed.filter((x) => !x.alreadyInstalled).length,
    installed,
    warnings,
  };
  emit({ phase: 'done', percent: 100, installedCount: summary.installedCount, downloadedCount: summary.downloadedCount, warnings: warnings.length, message: '下载并导入完成' });
  return summary;
}

module.exports = {
  KIND_CONFIG,
  LOADERS,
  SORTS,
  MAX_FILE_BYTES,
  MAX_LIMIT,
  sanitizeFilename,
  buildFacets,
  pickVersionFile,
  filterVersionsFor,
  normalizeGameVersion,
  normalizeLoader,
  searchResources,
  listProjectVersions,
  getVersion,
  getProject,
  installResource,
  _resetProjectCache() { projectCache.clear(); },
};