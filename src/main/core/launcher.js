'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { ensureDir, extractZip } = require('./util');
const { buildLaunchPlan, repairMissing, versionDirOf, ensureGameLanguage, resolveRunDir } = require('./version');
const { ensureJava } = require('./java');

async function prepareNatives(plan) {
  const dir = plan.nativesDir;
  const platform = plan.platform || process.platform;
  // 启动加速：原生库只会在版本/运行库变化时才需要重新解压。
  // 用「jar 列表 + 大小 + mtime + 平台」生成指纹，命中缓存就跳过 rm + 全量解压。
  const parts = [platform, String(plan.nativeJars.length)];
  for (const native of plan.nativeJars) {
    const jar = path.join(plan.gameDir, 'libraries', native.path);
    try {
      const st = fs.statSync(jar);
      parts.push(`${native.path}|${st.size}|${Math.round(st.mtimeMs)}`);
    } catch {
      parts.push(`${native.path}|missing`);
    }
  }
  const signature = require('crypto').createHash('sha1').update(parts.join('\n')).digest('hex');
  const marker = path.join(dir, '.moyun-natives.json');
  try {
    const cached = JSON.parse(await fsp.readFile(marker, 'utf8'));
    if (cached && cached.signature === signature && cached.platform === platform) {
      const st = await fsp.stat(dir);
      if (st.isDirectory()) return dir;
    }
  } catch { /* 首次启动或缓存失效，走下面完整解压 */ }

  await fsp.rm(dir, { recursive: true, force: true });
  await ensureDir(dir);
  for (const sub of ['java', 'jna', 'lwjgl', 'netty']) {
    await ensureDir(path.join(dir, sub));
  }
  for (const native of plan.nativeJars) {
    const jar = path.join(plan.gameDir, 'libraries', native.path);
    if (!fs.existsSync(jar)) continue;
    await extractZip(jar, dir, {
      filter: (entry) => {
        if (entry.isDirectory) return false;
        if (entry.name.startsWith('META-INF/')) return false;
        if (entry.name.startsWith('__MACOSX/')) return false;
        return true;
      },
    });
  }
  if (platform !== 'win32') {
    // best-effort executable bits for shared libraries
    try {
      for (const f of await fsp.readdir(dir)) {
        if (/\.(so(\.\d+)*|dylib|jnilib)$/i.test(f)) await fsp.chmod(path.join(dir, f), 0o755).catch(() => {});
      }
    } catch { /* ignore */ }
  }
  try {
    await fsp.writeFile(marker, JSON.stringify({ signature, platform, jars: plan.nativeJars.length, preparedAt: new Date().toISOString() }));
  } catch { /* 缓存写入失败不影响启动 */ }
  return dir;
}

function createLaunchLog(logFile, onLog) {
  try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); } catch { /* ignore */ }
  const fd = fs.openSync(logFile, 'a');
  const writeMeta = (line, streamName = 'system') => {
    const clean = String(line).replace(/\r$/, '');
    try { fs.writeSync(fd, `${clean}\n`); } catch { /* ignore */ }
    if (onLog) onLog({ stream: streamName, line: clean });
  };
  return { fd, writeMeta };
}

/**
 * 以文件尾部跟随的方式实时读取游戏日志。游戏进程的 stdout/stderr 直接写入日志文件，
 * 这样启动器关闭后 Java 进程仍拥有有效文件句柄，游戏不会因管道断开或父进程退出而被带走。
 */
function createLogTailer(logFile, startOffset, onLine) {
  let pos = Math.max(0, Number(startOffset) || 0);
  let pending = '';
  let timer = null;
  let stopped = false;
  const readNew = () => {
    let fd;
    try {
      fd = fs.openSync(logFile, 'r');
      const size = fs.fstatSync(fd).size;
      if (size > pos) {
        // 一次最多读 256 KB，避免游戏刷屏日志时阻塞启动器事件循环
        const len = Math.min(size - pos, 262144);
        const buf = Buffer.allocUnsafe(len);
        const n = fs.readSync(fd, buf, 0, len, pos);
        pos += n;
        pending += buf.toString('utf8', 0, n);
        const lines = pending.split(/\r?\n/);
        pending = lines.pop() || '';
        for (const line of lines) onLine(line);
        if (pending.length > 65536) { onLine(pending); pending = ''; }
      }
    } catch { /* 文件暂不可读时下次轮询再试 */ }
    finally { if (fd != null) { try { fs.closeSync(fd); } catch { /* ignore */ } } }
  };
  const tick = () => { if (!stopped) readNew(); };
  timer = setInterval(tick, 110);
  if (timer.unref) timer.unref();
  return {
    readNew,
    flush: () => {
      if (stopped) return;
      readNew();
      if (pending.trim()) { onLine(pending.replace(/\r$/, '')); }
      pending = '';
    },
    stop: () => { if (timer) clearInterval(timer); timer = null; stopped = true; },
  };
}

function attachLineReader(stream, onLine) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const parts = buffer.split(/\r?\n/);
    buffer = parts.pop() || '';
    for (const line of parts) onLine(line);
    if (buffer.length > 65536) {
      onLine(buffer);
      buffer = '';
    }
  });
  stream.on('end', () => {
    if (buffer.trim()) onLine(buffer);
    buffer = '';
  });
}

/**
 * Launch Minecraft Java Edition.
 * Returns { ok, pid, plan, java, logFile, done, stop }.
 */
async function launchGame(opts) {
  const {
    gameDir,
    versionId,
    account,
    settings = {},
    dataDir,
    bundledDirs = [],
    allowJavaDownload = true,
    autoRepair = true,
    router = null,
    getRouter = null,
    env,
    platform = process.platform,
    arch = process.arch,
    onProgress = () => {},
    onLog = () => {},
    onSpawn = () => {},
  } = opts;

  if (!gameDir) throw new Error('未配置游戏目录');
  const runGameDir = resolveRunDir({ gameDir, versionId, isolation: Boolean(settings.versionIsolation) });
  if (runGameDir && runGameDir !== path.resolve(gameDir)) await ensureDir(runGameDir);
  const plan = buildLaunchPlan({
    gameDir,
    runGameDir,
    versionId,
    account,
    settings,
    env,
    platform,
    dataDir,
  });
  plan.platform = platform;

  if (plan.missing.length) {
    if (!autoRepair) {
      const err = new Error(`版本文件不完整（缺少 ${plan.missing.length} 项）`);
      err.code = 'MISSING_FILES';
      err.missing = plan.missing;
      throw err;
    }
    onProgress({ phase: 'repair', message: `补全缺失文件（${plan.missing.length} 项）…`, percent: 1 });
    // 启动加速：只有真的缺文件需要下载时才去探测镜像；文件齐全时启动流程完全不等待网络。
    const activeRouter = getRouter ? await getRouter() : router;
    await repairMissing(plan, {
      gameDir,
      concurrency: Number(settings.concurrency) || 16,
      router: activeRouter,
      onProgress: ({ doneFiles, totalFiles }) => {
        onProgress({
          phase: 'repair',
          message: `补全版本文件  ${doneFiles || 0}/${totalFiles || plan.missing.length}`,
          percent: totalFiles ? 1 + (doneFiles / totalFiles) * 19 : 10,
        });
      },
    });
    // 本地生成类文件（Forge 补丁 client jar 等，url 为空）无法在线补全：若仍缺失，给出明确提示而不是进游戏后闪退
    const stillMissing = plan.missing.filter((m) => !m.url || m.local);
    if (stillMissing.length) {
      const err = new Error(`版本文件不完整（缺少 ${stillMissing.length} 项加载器本地补丁文件：${stillMissing.slice(0, 2).map((m) => m.name).join('、')}），请删除该版本后重新安装 Forge`);
      err.code = 'MISSING_FILES';
      err.missing = stillMissing;
      throw err;
    }
    onProgress({ phase: 'repair', message: '版本文件已补全', percent: 20 });
  }

  onProgress({ phase: 'java', message: `查找 Java ${plan.javaMajor} 运行时…`, percent: 24 });
  const javaResult = await ensureJava(plan.javaMajor, {
    settings,
    dataDir,
    bundledDirs,
    platform,
    arch,
    allowDownload: allowJavaDownload,
    onProgress: (p) => onProgress({
      ...p,
      percent: p.percent != null ? 24 + (p.percent / 100) * 58 : undefined,
    }),
  });
  const java = javaResult.java;

  onProgress({ phase: 'natives', message: '整理运行库…', percent: 86 });
  await prepareNatives(plan);

  const logFile = path.join(dataDir || path.join(plan.runGameDir, 'logs'), 'logs', `launch-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
  const gameLog = createLaunchLog(logFile, onLog);
  let languageInfo = null;
  try {
    languageInfo = ensureGameLanguage(plan.runGameDir, settings.gameLanguage || 'zh_cn');
  } catch (err) {
    gameLog.writeMeta(`[moyun] 写入游戏语言设置失败：${err.message}`, 'stderr');
  }
  const javaArgs = [...plan.jvmArgs, plan.mainClass, ...plan.gameArgs];
  gameLog.writeMeta(`[moyun] 版本: ${versionId}  玩家: ${account?.name} (${account?.type || 'offline'})`);
  gameLog.writeMeta(`[moyun] Java: ${java.path} (${java.vendor} ${java.version})`);
  gameLog.writeMeta(`[moyun] 游戏目录: ${plan.runGameDir}${plan.isolated ? '（版本隔离）' : ''}`);
  if (languageInfo) gameLog.writeMeta(`[moyun] 游戏语言: ${languageInfo.label} (${languageInfo.language})${languageInfo.changed ? ' · 已写入 options.txt' : ''}`);
  gameLog.writeMeta(`[moyun] 命令: "${java.path}" ${javaArgs.map((a) => (/[\s;]/.test(a) ? `"${a}"` : a)).join(' ')}`);

  onProgress({ phase: 'spawn', message: '正在启动游戏…', percent: 94 });
  const startedAt = Date.now();
  let spawnError = null;
  let tail = [];
  let child = null;
  let tailer = null;
  let spawnFailure = null;
  const startOffset = (() => { try { return fs.fstatSync(gameLog.fd).size; } catch { return 0; } })();
  try {
    // detached + 直接重定向到日志文件：关闭启动器后游戏进程独立存活，不再被 Electron 的作业对象/管道回收。
    child = spawn(java.path, javaArgs, {
      cwd: plan.runGameDir,
      env: { ...process.env, ...(opts.extraEnv || {}) },
      stdio: ['ignore', gameLog.fd, gameLog.fd],
      detached: true,
      windowsHide: true,
    });
  } catch (err) {
    spawnFailure = err;
  } finally {
    try { fs.closeSync(gameLog.fd); } catch { /* ignore */ }
  }
  if (spawnFailure || !child) {
    const msg = spawnFailure ? spawnFailure.message : '无法创建游戏进程';
    const err = new Error(`启动游戏进程失败：${msg}`);
    err.code = 'SPAWN_FAILED';
    throw err;
  }
  // 帧率优化：把游戏进程调度优先级抬高（Windows 为高优先级，Linux/macOS 尝试负 nice），
  // 提权失败（如 Linux 无 CAP_SYS_NICE）时改为主动降低启动器自身优先级，把 CPU 让给游戏。
  if (settings.fpsBoost !== false) {
    try {
      const targetPid = child.pid;
      let boosted = false;
      try {
        os.setPriority(targetPid, process.platform === 'win32' ? -15 : -5);
        boosted = os.getPriority(targetPid) < os.getPriority(process.pid);
      } catch { boosted = false; }
      if (boosted) {
        gameLog.writeMeta(`[moyun] 已提升游戏进程调度优先级 (pid=${targetPid}, nice=${os.getPriority(targetPid)})`);
      } else {
        try {
          const launcherNice = os.getPriority(process.pid);
          os.setPriority(process.pid, Math.min(19, launcherNice + 10));
          gameLog.writeMeta(`[moyun] 游戏保持普通优先级，已降低启动器优先级以让出 CPU (launcher nice ${launcherNice}→${os.getPriority(process.pid)})`);
        } catch { /* 忽略 */ }
      }
    } catch { /* 调度优先级仅是优化，失败不影响启动 */ }
  }

  tailer = createLogTailer(logFile, startOffset, (line) => {
    tail.push(line);
    if (tail.length > 80) tail.shift();
    if (onLog) onLog({ stream: 'stdout', line });
  });

  const done = new Promise((resolve) => {
    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      if (tailer) { tailer.flush(); tailer.stop(); }
      resolve({ ...payload, logFile, tail });
    };
    child.on('error', (err) => {
      spawnError = err;
      gameLog.writeMeta(`[moyun] 启动失败: ${err.message}`, 'stderr');
      finish({ code: -1, signal: null, error: err.message, durationMs: Date.now() - startedAt });
    });
    child.on('exit', (code, signal) => {
      const durationMs = Date.now() - startedAt;
      gameLog.writeMeta(`[moyun] 游戏进程结束 code=${code} signal=${signal || ''} 时长=${(durationMs / 1000).toFixed(1)}s`);
      finish({ code: code == null ? -1 : code, signal: signal || null, durationMs, spawnError: spawnError ? spawnError.message : null });
    });
  });

  const launchInfo = {
    ok: true,
    pid: child.pid,
    versionId,
    plan,
    java,
    logFile,
    startedAt,
    child,
    done,
    stop: () => {
      try { child.kill(); } catch { /* ignore */ }
    },
  };
  onSpawn(launchInfo);
  onProgress({ phase: 'done', message: '游戏已启动', percent: 100 });
  return launchInfo;
}

module.exports = {
  prepareNatives,
  launchGame,
  versionDirOf,
};