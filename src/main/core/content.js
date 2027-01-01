'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ensureDir, readZipText, exists } = require('./util');
const { dirSize } = require('./version');

const KINDS = {
  mods: { dir: 'mods', label: '模组', toggle: true, kind: 'file' },
  resourcepacks: { dir: 'resourcepacks', label: '资源包', toggle: true, kind: 'pack' },
  shaderpacks: { dir: 'shaderpacks', label: '光影包', toggle: true, kind: 'pack' },
  saves: { dir: 'saves', label: '存档', toggle: false, kind: 'save' },
};

const DISABLED_SUFFIX = '.disabled';

function assertKind(kind) {
  if (!KINDS[kind]) throw new Error(`未知的内容类型: ${kind}`);
  return KINDS[kind];
}

function assertName(name) {
  if (!name || typeof name !== 'string' || name.includes('/') || name.includes('\\') || name === '.' || name === '..' || name.includes('..')) {
    throw new Error('非法的文件名称');
  }
  return name;
}

function kindDir(gameDir, kind) {
  return path.join(gameDir, assertKind(kind).dir);
}

function cleanMetaText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value.replace(/§[0-9a-fk-or]/gi, '').trim();
  if (typeof value === 'object' && typeof value.text === 'string') return value.text.replace(/§[0-9a-fk-or]/gi, '').trim();
  return '';
}

function parsePackMcmeta(text) {
  try {
    const j = JSON.parse(text);
    const desc = cleanMetaText(j?.pack?.description);
    return { description: desc, format: j?.pack?.pack_format };
  } catch {
    return {};
  }
}

function parseTomlMod(text) {
  const meta = {};
  const title = text.match(/displayName\s*=\s*"([^"]+)"/);
  const version = text.match(/^\s*version\s*=\s*"([^"]+)"/m);
  const desc = text.match(/description\s*=\s*"([^"]+)"/);
  if (title) meta.title = title[1];
  if (version) meta.version = version[1];
  if (desc) meta.description = desc[1];
  return meta;
}

function readModMeta(filePath, fallbackName) {
  const meta = { title: fallbackName, version: '', description: '', loader: '' };
  const fabric = readZipText(filePath, 'fabric.mod.json');
  if (fabric) {
    try {
      const j = JSON.parse(fabric);
      meta.title = j.name || fallbackName;
      meta.version = j.version || '';
      meta.description = cleanMetaText(j.description);
      meta.loader = 'Fabric';
      return meta;
    } catch { /* try other formats */ }
  }
  const quilt = readZipText(filePath, 'quilt.mod.json');
  if (quilt) {
    try {
      const j = JSON.parse(quilt);
      const q = j.quilt_loader || {};
      meta.title = q.metadata?.name || j.name || fallbackName;
      meta.version = q.version || '';
      meta.description = cleanMetaText(q.metadata?.description);
      meta.loader = 'Quilt';
      return meta;
    } catch { /* ignore */ }
  }
  const toml = readZipText(filePath, 'META-INF/mods.toml') || readZipText(filePath, 'META-INF/neoforge.mods.toml');
  if (toml) {
    const parsed = parseTomlMod(toml);
    meta.title = parsed.title || fallbackName;
    meta.version = parsed.version || '';
    meta.description = parsed.description || '';
    meta.loader = readZipText(filePath, 'META-INF/neoforge.mods.toml') ? 'NeoForge' : 'Forge';
    return meta;
  }
  const mcmod = readZipText(filePath, 'mcmod.info');
  if (mcmod) {
    try {
      const j = JSON.parse(mcmod);
      const first = Array.isArray(j) ? j[0] : j?.modList?.[0];
      if (first) {
        meta.title = first.name || fallbackName;
        meta.version = first.version || '';
        meta.description = cleanMetaText(first.description);
        meta.loader = 'Forge';
        return meta;
      }
    } catch { /* ignore */ }
  }
  return meta;
}

function readPackMetaFromPath(fullPath, isDir) {
  try {
    const text = isDir ? fs.readFileSync(path.join(fullPath, 'pack.mcmeta'), 'utf8') : readZipText(fullPath, 'pack.mcmeta', 64 * 1024);
    if (text) return parsePackMcmeta(text);
  } catch { /* ignore */ }
  return {};
}

async function listContent(gameDir, kind) {
  const def = assertKind(kind);
  const dir = kindDir(gameDir, kind);
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    const enabled = !e.name.endsWith(DISABLED_SUFFIX);
    const baseName = enabled ? e.name : e.name.slice(0, -DISABLED_SUFFIX.length);
    const isDir = e.isDirectory();
    if (def.kind === 'file') {
      if (isDir) continue;
      if (!/\.(jar|zip)(\.disabled)?$/i.test(e.name)) continue;
    } else if (def.kind === 'pack') {
      if (!isDir && !/\.zip(\.disabled)?$/i.test(e.name)) continue;
    } else if (def.kind === 'save') {
      if (!isDir) continue;
    }
    let st;
    try { st = await fsp.stat(full); } catch { continue; }
    let meta = {};
    if (kind === 'mods') {
      if (isDir) continue;
      meta = readModMeta(full, baseName.replace(/\.(jar|zip)$/i, ''));
    } else if (kind === 'resourcepacks' || kind === 'shaderpacks') {
      meta = readPackMetaFromPath(full, isDir);
    }
    out.push({
      name: e.name,
      baseName,
      kind,
      isDir,
      enabled,
      sizeBytes: isDir ? await dirSize(full) : st.size,
      mtime: st.mtimeMs,
      meta,
    });
  }
  out.sort((a, b) => (Number(b.enabled) - Number(a.enabled)) || (b.mtime - a.mtime));
  return out;
}

async function toggleContent(gameDir, kind, name) {
  const def = assertKind(kind);
  if (!def.toggle) throw new Error('存档不支持启用/停用切换');
  assertName(name);
  const dir = kindDir(gameDir, kind);
  const from = path.join(dir, name);
  if (!(await exists(from))) throw new Error('文件不存在');
  const toName = name.endsWith(DISABLED_SUFFIX) ? name.slice(0, -DISABLED_SUFFIX.length) : `${name}${DISABLED_SUFFIX}`;
  const to = path.join(dir, toName);
  if (await exists(to)) throw new Error('目标名称已存在');
  await fsp.rename(from, to);
  return { name: toName, enabled: !toName.endsWith(DISABLED_SUFFIX) };
}

async function deleteContent(gameDir, kind, name) {
  assertKind(kind);
  assertName(name);
  const full = path.join(kindDir(gameDir, kind), name);
  if (!(await exists(full))) throw new Error('文件不存在');
  await fsp.rm(full, { recursive: true, force: true });
  return { ok: true };
}

function uniqueTarget(dir, desiredName) {
  let candidate = desiredName;
  let counter = 2;
  const ext = path.extname(desiredName);
  const stem = ext ? desiredName.slice(0, -ext.length) : desiredName;
  while (fs.existsSync(path.join(dir, candidate))) {
    candidate = `${stem} (${counter})${ext}`;
    counter += 1;
  }
  return path.join(dir, candidate);
}

async function importContent(gameDir, kind, sourcePaths = []) {
  const def = assertKind(kind);
  const dir = kindDir(gameDir, kind);
  await ensureDir(dir);
  const added = [];
  const skipped = [];
  for (const src of sourcePaths) {
    let st;
    try { st = await fsp.stat(src); } catch { skipped.push({ path: src, reason: '源文件不存在' }); continue; }
    const base = path.basename(src);
    if (def.kind === 'file' && (st.isDirectory() || !/\.(jar|zip)$/i.test(base))) {
      skipped.push({ path: src, reason: '模组目录仅接受 .jar / .zip 文件' });
      continue;
    }
    if (def.kind === 'pack' && !st.isDirectory() && !/\.zip$/i.test(base)) {
      skipped.push({ path: src, reason: '请导入 .zip 压缩包或文件夹' });
      continue;
    }
    if (def.kind === 'save' && !st.isDirectory()) {
      skipped.push({ path: src, reason: '存档请选择世界文件夹' });
      continue;
    }
    const target = uniqueTarget(dir, base);
    if (st.isDirectory()) await fsp.cp(src, target, { recursive: true });
    else await fsp.copyFile(src, target);
    added.push(path.basename(target));
  }
  return { added, skipped };
}

module.exports = {
  KINDS,
  DISABLED_SUFFIX,
  listContent,
  toggleContent,
  deleteContent,
  importContent,
  kindDir,
};