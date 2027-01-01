'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const { ensureDir, exists, downloadFile, extractArchive, fetchJson, sha1File } = require('./util');

const execFileAsync = promisify(execFile);

function parseJavaVersion(output) {
  const text = String(output || '');
  let version = null;
  const m = text.match(/version "([^"]+)"/i) || text.match(/openjdk\s+([0-9][^\s]*)/i) || text.match(/java\s+([0-9][^\s]*)/i);
  if (m) version = m[1];
  let major = null;
  if (version) {
    if (/^1\./.test(version)) major = Number(version.split('.')[1]);
    else major = Number(version.split(/[._+-]/)[0]);
  }
  let vendor = 'OpenJDK';
  if (/temurin|adoptium|adoptopenjdk/i.test(text)) vendor = 'Eclipse Temurin';
  else if (/microsoft/i.test(text)) vendor = 'Microsoft OpenJDK';
  else if (/zulu/i.test(text)) vendor = 'Azul Zulu';
  else if (/graal/i.test(text)) vendor = 'GraalVM';
  else if (/corretto/i.test(text)) vendor = 'Amazon Corretto';
  else if (/oracle/i.test(text)) vendor = 'Oracle JDK';
  else if (/openjdk/i.test(text)) vendor = 'OpenJDK';
  const arch = /64-Bit/i.test(text) ? '64' : /32-Bit/i.test(text) ? '32' : null;
  return { version: version || '未知', major: Number.isFinite(major) ? major : 0, vendor, arch };
}

async function probeJava(javaPath, source = 'auto') {
  if (!javaPath) return null;
  const exe = /java(\.exe)?$/i.test(path.basename(javaPath)) ? javaPath : path.join(javaPath, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  if (!(await exists(exe))) return null;
  try {
    const { stdout, stderr } = await execFileAsync(exe, ['-version'], { timeout: 5000, windowsHide: true });
    const info = parseJavaVersion(`${stderr}\n${stdout}`);
    if (!info.major) return null;
    return { path: path.resolve(exe), ...info, source };
  } catch {
    return null;
  }
}

function javaExeName(platform = process.platform) {
  return platform === 'win32' ? 'java.exe' : 'java';
}

function platformRuntimeKey(platform = process.platform, arch = process.arch) {
  const p = platform === 'win32' ? 'win32' : platform === 'darwin' ? 'darwin' : 'linux';
  return `${p}-${arch}`;
}

async function findJavaUnder(rootDir, platform = process.platform) {
  const exe = javaExeName(platform);
  const direct = [
    path.join(rootDir, 'bin', exe),
    path.join(rootDir, 'Contents', 'Home', 'bin', exe),
    path.join(rootDir, 'jre', 'bin', exe),
  ];
  for (const p of direct) if (await exists(p)) return p;
  // Search up to 3 levels deep (covers zulu dirs like zulu25/bin/java.exe)
  let dirs = [rootDir];
  for (let depth = 0; depth < 3; depth += 1) {
    const next = [];
    for (const d of dirs) {
      let entries = [];
      try {
        entries = await fsp.readdir(d, { withFileTypes: true });
      } catch { continue; }
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const sub = path.join(d, e.name);
        const candidate = path.join(sub, 'bin', exe);
        if (await exists(candidate)) return candidate;
        if (e.name !== 'legal' && e.name !== 'include' && e.name !== 'lib') next.push(sub);
      }
    }
    dirs = next.slice(0, 40);
    if (!dirs.length) break;
  }
  return null;
}

async function gatherCandidates({ settings = {}, bundledDirs = [], dataDir = null, platform = process.platform, arch = process.arch } = {}) {
  const exe = javaExeName(platform);
  const candidates = [];
  const add = (p, source) => {
    if (p && !candidates.some((c) => path.resolve(c.path) === path.resolve(p))) candidates.push({ path: path.resolve(p), source });
  };

  if (settings.javaPath) {
    const p = /java(\.exe)?$/i.test(settings.javaPath) ? settings.javaPath : path.join(settings.javaPath, 'bin', exe);
    add(p, 'custom');
  }

  // Bundled runtime shipped beside the launcher
  for (const dir of bundledDirs) {
    if (!dir) continue;
    const found = await findJavaUnder(dir, platform);
    if (found) add(found, 'bundled');
  }

  // Downloaded runtimes managed by Moyun
  if (dataDir) {
    const rtRoot = path.join(dataDir, 'runtimes');
    try {
      for (const d of await fsp.readdir(rtRoot, { withFileTypes: true })) {
        if (!d.isDirectory() || d.name === 'cache') continue;
        const found = await findJavaUnder(path.join(rtRoot, d.name), platform);
        if (found) add(found, 'managed');
      }
    } catch { /* none */ }
  }

  // JAVA_HOME + PATH
  if (process.env.JAVA_HOME) add(path.join(process.env.JAVA_HOME, 'bin', exe), 'auto');
  const pathVar = process.env.PATH || process.env.Path || '';
  for (const p of pathVar.split(path.delimiter)) {
    if (!p) continue;
    const full = path.join(p, exe);
    try {
      await fsp.access(full, fs.constants.X_OK);
      add(full, 'auto');
    } catch { /* ignore */ }
  }

  // Common install locations
  const globParents = [];
  if (platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    globParents.push(
      path.join(pf, 'Java'),
      path.join(pf, 'Eclipse Adoptium'),
      path.join(pf, 'Eclipse Foundation'),
      path.join(pf, 'Microsoft'),
      path.join(pf, 'Zulu'),
      path.join(pf, 'BellSoft'),
      path.join(pf, 'Amazon Corretto'),
      path.join(pf86, 'Java'),
      path.join(local, 'Programs', 'Eclipse Adoptium')
    );
  } else if (platform === 'darwin') {
    globParents.push('/Library/Java/JavaVirtualMachines', path.join(os.homedir(), 'Library', 'Java', 'JavaVirtualMachines'));
  } else {
    globParents.push('/usr/lib/jvm', '/usr/java', '/opt/java', '/opt/jdk');
  }
  for (const parent of globParents) {
    let entries = [];
    try {
      entries = await fsp.readdir(parent, { withFileTypes: true });
    } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (platform === 'darwin') {
        add(path.join(parent, e.name, 'Contents', 'Home', 'bin', exe), 'auto');
      } else {
        add(path.join(parent, e.name, 'bin', exe), 'auto');
      }
    }
  }

  return candidates;
}

async function detectJava(opts = {}) {
  const raw = await gatherCandidates(opts);
  const wanted = Number(opts.requiredMajor) || 0;
  const probed = [];
  const seen = new Set();
  // Probe in small batches to keep startup snappy
  for (let i = 0; i < raw.length; i += 6) {
    const chunk = raw.slice(i, i + 6);
    const results = await Promise.all(chunk.map((c) => probeJava(c.path, c.source)));
    for (const r of results) {
      if (!r) continue;
      const key = `${r.path}|${r.major}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      probed.push(r);
    }
    // 启动加速：真正要启动的 Java 主版本在首选来源（自定义/内置/已管理）里已经找到时立即返回，
    // 不再扫描全部 PATH 与系统目录（系统里 Java 很多时旧逻辑会多跑好几批子进程）。
    if (wanted) {
      const exact = probed.find((j) => j.major === wanted && (j.source === 'custom' || j.source === 'bundled' || j.source === 'managed'));
      if (exact) return [exact];
    }
  }
  const priority = { custom: 0, bundled: 1, managed: 2, auto: 3 };
  probed.sort((a, b) => (priority[a.source] - priority[b.source]) || (b.major - a.major));
  return probed;
}

function pickJava(list, requiredMajor, preferredPath = null) {
  if (!Array.isArray(list) || !list.length) return null;
  if (preferredPath) {
    const hit = list.find((j) => path.resolve(j.path).toLowerCase() === path.resolve(preferredPath).toLowerCase() && j.major >= requiredMajor);
    if (hit) return hit;
  }
  const compatible = list.filter((j) => j.major >= requiredMajor);
  if (!compatible.length) return null;
  // Prefer exact major, then lowest greater major, then bundled source.
  compatible.sort((a, b) => {
    const ea = a.major === requiredMajor ? 0 : 1;
    const eb = b.major === requiredMajor ? 0 : 1;
    if (ea !== eb) return ea - eb;
    if (a.major !== b.major) return a.major - b.major;
    const pa = { bundled: 0, managed: 1, custom: 0, auto: 2 }[a.source] ?? 3;
    const pb = { bundled: 0, managed: 1, custom: 0, auto: 2 }[b.source] ?? 3;
    return pa - pb;
  });
  return compatible[0];
}

async function fetchAdoptiumAsset(major, platform = process.platform, arch = process.arch) {
  const osMap = { win32: 'windows', darwin: 'mac', linux: 'linux' };
  const archMap = { x64: 'x64', arm64: 'aarch64', ia32: 'x86' };
  const osName = osMap[platform] || 'linux';
  const archName = archMap[arch] || 'x64';
  const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=${archName}&image_type=jre&os=${osName}&vendor=eclipse`;
  const assets = await fetchJson(url, { timeout: 25000 });
  if (!Array.isArray(assets) || !assets.length) throw new Error(`未找到适用于当前平台的 Java ${major} 运行时`);
  const preferredExt = platform === 'win32' ? '.zip' : '.tar.gz';
  let chosen = null;
  for (const a of assets) {
    if (a.binary && a.binary.image_type === 'jre' && a.binary.package) {
      if (a.binary.package.link.endsWith(preferredExt)) { chosen = a; break; }
      if (!chosen) chosen = a;
    }
  }
  if (!chosen) chosen = assets[0];
  const pkg = chosen.binary.package;
  return {
    link: pkg.link,
    checksum: pkg.checksum,
    name: pkg.name,
    size: pkg.size,
    version: chosen.version?.semver || chosen.release_name || String(major),
  };
}

async function sha256File(file) {
  return sha1File(file, 'sha256');
}

async function downloadJava(major, opts = {}) {
  const {
    dataDir,
    platform = process.platform,
    arch = process.arch,
    onProgress = () => {},
    signal,
    asset: presetAsset,
  } = opts;
  if (!dataDir) throw new Error('缺少运行时目录');
  const targetDir = path.join(dataDir, 'runtimes', `temurin-${major}-${platform}-${arch}`);
  const existing = await findJavaUnder(targetDir, platform);
  if (existing) return { path: existing, major, downloaded: false, vendor: 'Eclipse Temurin' };

  onProgress({ phase: 'resolve', message: `查询 Java ${major} 运行时…`, percent: 1 });
  const asset = presetAsset || await fetchAdoptiumAsset(major, platform, arch);
  const cacheDir = path.join(dataDir, 'runtimes', 'cache');
  await ensureDir(cacheDir);
  const archive = path.join(cacheDir, asset.name);

  onProgress({ phase: 'download', message: `下载 Java ${major}（${asset.version}）…`, percent: 3 });
  let lastEmit = 0;
  await downloadFile(asset.link, archive, {
    size: asset.size,
    timeout: 60000,
    retries: 3,
    segments: Number(opts.settings && opts.settings.downloadThreads) || 4,
    signal,
    skipIfExists: false,
    onProgress: ({ bytes, total }) => {
      const now = Date.now();
      if (now - lastEmit < 120) return;
      lastEmit = now;
      onProgress({
        phase: 'download',
        message: `下载 Java ${major} 运行时…`,
        percent: 3 + Math.min(1, bytes / Math.max(1, total || asset.size || 1)) * 72,
        bytesDone: bytes,
        bytesTotal: total || asset.size,
      });
    },
  });

  if (asset.checksum) {
    onProgress({ phase: 'verify', message: '校验运行时…', percent: 76 });
    const actual = await sha256File(archive);
    if (actual.toLowerCase() !== String(asset.checksum).toLowerCase()) {
      await fsp.rm(archive, { force: true });
      throw new Error('Java 运行时校验失败，请重试');
    }
  }

  onProgress({ phase: 'extract', message: '解压 Java 运行时…', percent: 80 });
  const tmp = path.join(dataDir, 'runtimes', `.extract-${Date.now()}`);
  await ensureDir(tmp);
  try {
    await extractArchive(archive, tmp);
    const found = await findJavaUnder(tmp, platform);
    if (!found) throw new Error('Java 运行时解压后未找到 java 可执行文件');
    // Move the directory containing bin/ into targetDir
    let home = path.dirname(path.dirname(found)); // .../bin/java -> home
    if (path.basename(path.dirname(home)) === 'Contents' && path.basename(path.dirname(path.dirname(home))).endsWith('.jdk')) {
      home = path.dirname(path.dirname(home)); // mac .jdk/Contents/Home -> .jdk
    }
    await fsp.rm(targetDir, { recursive: true, force: true });
    await fsp.rename(home, targetDir).catch(async () => {
      await fsp.cp(home, targetDir, { recursive: true });
    });
    const finalJava = await findJavaUnder(targetDir, platform);
    if (!finalJava) throw new Error('安装 Java 运行时失败');
    if (platform !== 'win32') await fsp.chmod(finalJava, 0o755).catch(() => {});
    onProgress({ phase: 'done', message: `Java ${major} 已就绪`, percent: 100 });
    return { path: finalJava, major, downloaded: true, vendor: 'Eclipse Temurin', version: asset.version };
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

async function ensureJava(requiredMajor, opts = {}) {
  const { allowDownload = true, ...rest } = opts;
  const detected = await detectJava({ ...rest, requiredMajor });
  const picked = pickJava(detected, requiredMajor, rest.settings?.javaPath);
  if (picked) return { java: picked, downloaded: false, detected };
  if (!allowDownload) {
    const err = new Error(`未找到 Java ${requiredMajor}+ 运行时`);
    err.code = 'NO_JAVA';
    err.detected = detected;
    throw err;
  }
  const downloaded = await downloadJava(requiredMajor, rest);
  const info = await probeJava(downloaded.path, 'managed');
  return {
    java: info || { path: downloaded.path, major: requiredMajor, version: downloaded.version || String(requiredMajor), vendor: 'Eclipse Temurin', arch: '64', source: 'managed' },
    downloaded: true,
    detected,
  };
}

module.exports = {
  parseJavaVersion,
  probeJava,
  detectJava,
  pickJava,
  fetchAdoptiumAsset,
  downloadJava,
  ensureJava,
  findJavaUnder,
  platformRuntimeKey,
};