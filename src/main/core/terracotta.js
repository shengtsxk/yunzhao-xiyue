'use strict';

/**
 * 陶瓦联机（Terracotta）接入层（纯 Node，无 Electron 依赖，便于单元测试）。
 *
 * 设计：
 *  - 桌面端打包/内置陶瓦官方未修改的二进制（v0.4.2），以 `--hmcl <portFile>` 集成模式启动；
 *  - 通过本机回环 HTTP API（/meta、/state、/state/scanning、/state/guesting、/state/ide、/panic）控制；
 *  - 渲染层按约 500ms 轮询 /state，即可展示房间码、成员、NAT 难度与直连地址。
 *
 * 版权声明（AGPL-3.0 例外的要求）：陶瓦联机 Terracotta © Burning_TNT 及贡献者，
 * 以 AGPL-3.0-or-later 许可发布，基于 EasyTier；本程序仅原样内置其二进制并通过 HTTP API 交互。
 * 项目主页：https://github.com/burningtnt/Terracotta
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { ensureDir } = require('./util');

const TERRACOTTA_VERSION = '0.4.2';
const TERRACOTTA_ENGINE_VERSION = 'v2.5.0-terracotta.2';
const TERRACOTTA_PROJECT_URL = 'https://github.com/burningtnt/Terracotta';
const TERRACOTTA_LICENSE = 'AGPL-3.0-or-later（附打包与 HTTP API 例外）';
const TERRACOTTA_ATTRIBUTION = '陶瓦联机 Terracotta © Burning_TNT 及贡献者 · AGPL-3.0-or-later · 基于 EasyTier';
const SUPPORTED_TARGETS = new Set(['win32-x64', 'linux-x64', 'darwin-x64', 'darwin-arm64']);
// 陶瓦的房间码字符表：34 进制，不含 I/O；并且陶瓦要求 16 位解码后的数值必须能被 7 整除
// （见 Terracotta src/controller/rooms/scaffolding/room.rs 的 create_room / parse），
// 否则陶瓦会静默丢弃我们预生成的邀请码、改用随机码，导致界面上展示的邀请码和实际房间不一致。
const ROOM_ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROOM_BASE = ROOM_ALPHABET.length;
const ROOM_LOOKUP = (() => {
  const m = Object.create(null);
  for (let i = 0; i < ROOM_ALPHABET.length; i += 1) m[ROOM_ALPHABET[i]] = i;
  m.I = m['1'];
  m.O = m['0'];
  return m;
})();

function roomValueMod7(digits) {
  // 与陶瓦 parse 一致：从右往左按 value = value * 34 + digit 累加，只保留模 7。
  let rem = 0;
  for (let i = digits.length - 1; i >= 0; i -= 1) rem = (rem * ROOM_BASE + digits[i]) % 7;
  return rem;
}

function formatRoomDigits(digits) {
  const chars = digits.map((d) => ROOM_ALPHABET[d]).join('');
  return `U/${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

/** 生成与陶瓦格式一致的邀请码（房间码）：U/XXXX-XXXX-XXXX-XXXX（每段 4 位，共 16 位，且数值可被 7 整除） */
function generateRoomCode() {
  const digits = [];
  for (let i = 0; i < 16; i += 1) digits.push(crypto.randomInt(0, ROOM_BASE));
  // 最右侧字符权重为 34^0 = 1（按陶瓦 parse 的累加顺序，实际是 U/ 后的第一个字符），
  // 调整它即可让整个 34 进制数被 7 整除，且调整量不超过 6，不会越界。
  const rem = roomValueMod7(digits);
  if (rem) {
    if (digits[0] >= rem) digits[0] -= rem;
    else digits[0] += 7 - rem;
  }
  return formatRoomDigits(digits);
}

/** 规范化并校验邀请码：字符必须在陶瓦字符表内（I/O 视作 1/0），且数值能被 7 整除，否则返回空串 */
function normalizeRoomCode(value) {
  const raw = String(value == null ? '' : value).trim().toUpperCase().replace(/^U\//, '');
  if (!/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(raw)) return '';
  const digits = [];
  for (const ch of raw.replace(/-/g, '')) {
    if (!(ch in ROOM_LOOKUP)) return '';
    digits.push(ROOM_LOOKUP[ch]);
  }
  if (roomValueMod7(digits) !== 0) return '';
  return formatRoomDigits(digits);
}

function exeNameFor(platform) {
  return platform === 'win32' ? 'terracotta.exe' : 'terracotta';
}

/**
 * 定位内置的陶瓦组件二进制。
 * 返回 { available, path, platform, arch, version, name, reason }
 */
function findBinary({
  platform = process.platform,
  arch = process.arch,
  resourcesPath = '',
  rootDir = path.resolve(__dirname, '..', '..', '..'),
  binaryPath = '',
  env = process.env,
} = {}) {
  const target = `${platform}-${arch}`;
  const name = exeNameFor(platform);
  const candidates = [];
  const fromEnv = String((env && env.YUNZHAO_TERRACOTTA_PATH) || '').trim();
  if (binaryPath) candidates.push(binaryPath);
  if (fromEnv) candidates.push(fromEnv);
  if (resourcesPath) candidates.push(path.join(resourcesPath, 'terracotta', name));
  candidates.push(path.join(rootDir, 'vendor', 'terracotta', target, name));

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const st = fs.statSync(candidate);
      if (!st.isFile()) continue;
      let dllOk = true;
      if (platform === 'win32') {
        dllOk = fs.existsSync(path.join(path.dirname(candidate), 'VCRUNTIME140.DLL'));
      }
      if (!dllOk) continue;
      return {
        available: true,
        path: candidate,
        platform,
        arch,
        version: TERRACOTTA_VERSION,
        engine: TERRACOTTA_ENGINE_VERSION,
        name: 'Terracotta | 陶瓦联机',
        reason: '',
      };
    } catch { /* try next */ }
  }
  const reason = !SUPPORTED_TARGETS.has(target)
    ? `当前平台（${target}）未提供陶瓦联机组件`
    : '未找到内置的陶瓦联机组件（可重新安装完整版，或设置环境变量 YUNZHAO_TERRACOTTA_PATH）';
  return { available: false, path: '', platform, arch, version: TERRACOTTA_VERSION, engine: TERRACOTTA_ENGINE_VERSION, name: 'Terracotta | 陶瓦联机', reason };
}

function httpRequest(url, { timeout = 5000, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, value) => { if (settled) return; settled = true; fn(value); };
    const req = http.request(url, { method, timeout }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 200 && res.statusCode < 300) done(resolve, { status: res.statusCode, text });
        else {
          const err = new Error(`陶瓦接口返回 HTTP ${res.statusCode}`);
          err.code = 'TERRACOTTA_HTTP';
          err.status = res.statusCode;
          err.body = text;
          done(reject, err);
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('陶瓦接口请求超时'));
    });
    req.on('error', (err) => done(reject, err));
    req.end();
  });
}

function parsePortFile(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const port = Number(raw && raw.port);
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : 0;
  } catch {
    return 0;
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class TerracottaService {
  constructor({
    dataDir,
    resourcesPath = '',
    rootDir = path.resolve(__dirname, '..', '..', '..'),
    platform = process.platform,
    arch = process.arch,
    binaryPath = '',
    env = process.env,
    spawnImpl = spawn,
  } = {}) {
    this.dataDir = dataDir;
    this.resourcesPath = resourcesPath;
    this.rootDir = rootDir;
    this.platform = platform;
    this.arch = arch;
    this.binaryPath = binaryPath;
    this.env = env;
    this.spawnImpl = spawnImpl;
    this.proc = null;
    this.port = 0;
    this.portFile = '';
    this.meta = null;
    this.pendingRoom = '';
    this.desired = null; // 用户期望维持的联机态：{ mode:'host'|'guest', room, player, publicNodes }
    this.recoverTimer = null;
    this.recovering = false;
    this.stopping = false;
    this.starting = null;
    this.logs = [];
    this.exitedAt = 0;
    this.binary = findBinary({ platform, arch, resourcesPath, rootDir, binaryPath, env });
    this.status = 'idle';
  }

  _remember(line) {
    const clean = String(line || '').replace(/\r$/, '');
    if (!clean) return;
    this.logs.push(clean);
    if (this.logs.length > 60) this.logs.shift();
  }

  info() {
    return {
      available: this.binary.available,
      reason: this.binary.reason,
      name: this.binary.name,
      version: this.binary.version,
      engine: this.binary.engine,
      platform: this.platform,
      arch: this.arch,
      path: this.binary.path,
      projectUrl: TERRACOTTA_PROJECT_URL,
      license: TERRACOTTA_LICENSE,
      attribution: TERRACOTTA_ATTRIBUTION,
      running: this.isRunning(),
      status: this.status,
    };
  }

  isRunning() {
    return Boolean(this.proc && this.proc.exitCode == null && !this.proc.killed && this.port);
  }

  _baseUrl() {
    return `http://127.0.0.1:${this.port}`;
  }

  async _api(pathname, opts = {}) {
    if (!this.port) throw new Error('陶瓦联机组件尚未启动');
    return httpRequest(`${this._baseUrl()}${pathname}`, opts);
  }

  async _json(pathname, opts = {}) {
    const res = await this._api(pathname, opts);
    try {
      return JSON.parse(res.text);
    } catch {
      throw new Error(`陶瓦接口返回了无法解析的内容（${pathname}）`);
    }
  }

  _onExit(code, signal) {
    const wasPort = this.port;
    this.port = 0;
    this.proc = null;
    this.meta = null;
    this.exitedAt = Date.now();
    this.status = 'stopped';
    if (wasPort) this._remember(`[terracotta] 进程已退出 code=${code} signal=${signal || ''}`);
    // 用户仍在等待房间（host/guest）时组件意外退出：自动拉起并恢复原房间码，
    // 避免界面上的邀请码/房间状态因为组件闪退而瞬间消失。
    if (!this.stopping && this.desired) this._scheduleRecover();
  }

  _clearRecoverTimer() {
    if (this.recoverTimer) {
      clearTimeout(this.recoverTimer);
      this.recoverTimer = null;
    }
  }

  _scheduleRecover(delay = 600) {
    if (this.stopping || !this.desired) return;
    if (this.recoverTimer) return;
    this.recoverTimer = setTimeout(() => {
      this.recoverTimer = null;
      this._recover().catch(() => { /* 记录日志并继续重试 */ });
    }, delay);
    if (this.recoverTimer && typeof this.recoverTimer.unref === 'function') this.recoverTimer.unref();
  }

  async _recover() {
    if (this.stopping || !this.desired || this.isRunning() || this.starting || this.recovering) return;
    const desired = this.desired;
    this.recovering = true;
    try {
      this.starting = this._doStart();
      try { await this.starting; } finally { this.starting = null; }
      if (!this.desired || !this.port) return;
      const qs = new URLSearchParams();
      if (desired.player) qs.set('player', desired.player);
      qs.set('room', desired.room);
      for (const node of desired.publicNodes || []) qs.append('public_nodes', node);
      const pathname = desired.mode === 'guest' ? '/state/guesting' : '/state/scanning';
      await this._api(`${pathname}?${qs.toString()}`, { timeout: 6000 });
      this._remember(`[terracotta] 已自动恢复${desired.mode === 'guest' ? '加入' : '创建'}房间 ${desired.room}`);
    } catch (err) {
      this._remember(`[terracotta] 自动恢复失败：${err && err.message ? err.message : err}`);
      if (!this.isRunning()) {
        this.port = 0;
        this.proc = null;
      }
      this._scheduleRecover(1500);
    } finally {
      this.recovering = false;
      if (this.desired && !this.isRunning()) this._scheduleRecover(1500);
    }
  }

  async start() {
    if (this.isRunning()) return this.info();
    if (this.starting) return this.starting;
    if (!this.binary.available) {
      const err = new Error(this.binary.reason || '当前环境不可用陶瓦联机');
      err.code = 'TERRACOTTA_UNAVAILABLE';
      throw err;
    }
    this.starting = this._doStart();
    try {
      return await this.starting;
    } finally {
      this.starting = null;
    }
  }

  async _doStart() {
    const dir = path.join(this.dataDir, 'terracotta');
    const tmpDir = path.join(dir, 'tmp');
    await ensureDir(tmpDir);
    const portFile = path.join(dir, `port-${process.pid}-${Date.now()}.json`);
    this.portFile = portFile;
    try { await fsp.unlink(portFile); } catch { /* not exists */ }
    this.logs = [];
    this.status = 'starting';
    this.exitedAt = 0;

    let child;
    try {
      child = this.spawnImpl(this.binary.path, ['--hmcl', portFile], {
        cwd: path.dirname(this.binary.path),
        // 为陶瓦设置独立临时目录：避免不同数据目录（便携/测试/多用户）之间的单实例锁冲突
        env: { ...process.env, ...(this.env || {}), TMPDIR: tmpDir, TEMP: tmpDir, TMP: tmpDir },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      this.status = 'idle';
      throw new Error(`无法启动陶瓦联机组件：${err.message}`);
    }
    this.proc = child;
    let exited = false;
    let spawnError = null;
    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => String(chunk).split(/\r?\n/).forEach((l) => this._remember(l)));
    }
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => String(chunk).split(/\r?\n/).forEach((l) => this._remember(l)));
    }
    child.on('error', (err) => { exited = true; spawnError = err; this._remember(`[terracotta] 启动错误：${err.message}`); });
    child.on('exit', (code, signal) => { exited = true; this._onExit(code, signal); });

    const deadline = Date.now() + 15000;
    let port = 0;
    while (Date.now() < deadline) {
      port = parsePortFile(portFile);
      if (port) break;
      if (exited) break;
      await sleep(100);
    }
    if (!port) {
      try { child.kill(); } catch { /* ignore */ }
      this.proc = null;
      this.status = 'idle';
      const tail = this.logs.slice(-6).join(' | ');
      throw new Error(`陶瓦联机组件启动超时或失败${spawnError ? `：${spawnError.message}` : ''}${tail ? `（${tail}）` : ''}`);
    }
    this.port = port;
    // 确认 HTTP 服务可用并读取 /meta
    let meta = null;
    for (let i = 0; i < 20; i += 1) {
      try {
        meta = await this._json('/meta', { timeout: 2500 });
        break;
      } catch {
        if (exited) break;
        await sleep(150);
      }
    }
    if (!meta) {
      try { child.kill(); } catch { /* ignore */ }
      this.port = 0;
      this.proc = null;
      this.status = 'idle';
      throw new Error('陶瓦联机组件已启动，但其本地接口未响应');
    }
    this.meta = meta;
    this.status = 'running';
    return this.info();
  }

  async getState() {
    if (!this.isRunning()) {
      // 用户仍在等待的房间：即使组件正在被自动拉起，也继续返回房间码/等待态，
      // 让界面上的邀请码保持稳定，不再闪一下就消失。
      if (this.desired && this.desired.mode === 'host') {
        return { state: 'host-scanning', index: 0, engineRunning: false, recovering: Boolean(this.desired), room: this.pendingRoom || this.desired.room };
      }
      if (this.desired && this.desired.mode === 'guest') {
        return { state: 'guest-connecting', index: 0, engineRunning: false, recovering: Boolean(this.desired), room: this.desired.room };
      }
      return { state: 'waiting', index: 0, engineRunning: false };
    }
    try {
      const state = await this._json('/state', { timeout: 3000 });
      const out = { ...state, engineRunning: true };
      let kind = String(out.state || '');
      // 陶瓦在 host-scanning / host-starting 阶段不返回 room 字段；用创建时生成的邀请码补齐，
      // 让房主一点「创建房间」就能看到并复制邀请码，而不是等到局域网世界被识别后才出现。
      if (out.room) {
        this.pendingRoom = String(out.room);
      } else if (this.pendingRoom && (kind === 'host-scanning' || kind === 'host-starting' || kind === 'host-ok')) {
        out.room = this.pendingRoom;
      }
      if (this.desired && this.desired.mode === 'host') {
        // 组件刚被拉起、还没来得及重新进入 scanning 时的短暂 waiting：保持等待态与邀请码。
        if (kind === 'waiting' || !kind) {
          out.state = 'host-scanning';
          out.index = Number(out.index) || 0;
          out.room = this.pendingRoom || this.desired.room;
          out.recovering = true;
          this._scheduleRecover(200);
          return out;
        }
        if (!out.room && (kind === 'host-scanning' || kind === 'host-starting' || kind === 'host-ok')) {
          out.room = this.pendingRoom || this.desired.room;
        }
      }
      if (kind === 'exception') {
        // 真正的协议/连接异常：停止自动恢复，交给界面提示用户处理。
        this.desired = null;
        this.pendingRoom = '';
        this._clearRecoverTimer();
      }
      return out;
    } catch (err) {
      if (!this.isRunning()) {
        if (this.desired && this.desired.mode === 'host') {
          this._scheduleRecover();
          return { state: 'host-scanning', index: 0, engineRunning: false, recovering: true, room: this.pendingRoom || this.desired.room };
        }
        if (this.desired && this.desired.mode === 'guest') {
          this._scheduleRecover();
          return { state: 'guest-connecting', index: 0, engineRunning: false, recovering: true, room: this.desired.room };
        }
        return { state: 'waiting', index: 0, engineRunning: false };
      }
      throw err;
    }
  }

  async createRoom({ player = '', room = '', publicNodes = [] } = {}) {
    await this.start();
    const qs = new URLSearchParams();
    const cleanPlayer = String(player || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 32);
    if (cleanPlayer) qs.set('player', cleanPlayer);
    const cleanRoom = normalizeRoomCode(room) || generateRoomCode();
    this.pendingRoom = cleanRoom;
    qs.set('room', cleanRoom);
    for (const node of Array.isArray(publicNodes) ? publicNodes.slice(0, 8) : []) {
      if (node) qs.append('public_nodes', String(node).slice(0, 512));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    await this._api(`/state/scanning${suffix}`, { timeout: 6000 });
    this.stopping = false;
    this.desired = { mode: 'host', room: cleanRoom, player: cleanPlayer, publicNodes: Array.isArray(publicNodes) ? publicNodes.slice(0, 8).map(String) : [] };
    this._clearRecoverTimer();
    return this.getState();
  }

  async joinRoom({ room = '', player = '', publicNodes = [] } = {}) {
    const rawRoom = String(room || '').trim();
    const cleanRoom = normalizeRoomCode(rawRoom);
    if (!cleanRoom) {
      const err = new Error(rawRoom
        ? '邀请码格式不正确，请粘贴完整的房间码（如 U/XXXX-XXXX-XXXX-XXXX），不要漏掉或多加字符'
        : '请输入房间码');
      err.code = 'INVALID_ROOM';
      throw err;
    }
    await this.start();
    this.pendingRoom = '';
    const qs = new URLSearchParams();
    qs.set('room', cleanRoom);
    const cleanPlayer = String(player || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 32);
    if (cleanPlayer) qs.set('player', cleanPlayer);
    for (const node of Array.isArray(publicNodes) ? publicNodes.slice(0, 8) : []) {
      if (node) qs.append('public_nodes', String(node).slice(0, 512));
    }
    try {
      await this._api(`/state/guesting?${qs.toString()}`, { timeout: 6000 });
    } catch (err) {
      if (err && (err.status === 400 || err.code === 'TERRACOTTA_HTTP')) {
        const e = new Error('房间码格式不正确，或当前不在待机状态；请复制完整的邀请码（如 U/XXXX-XXXX-XXXX-XXXX）');
        e.code = 'INVALID_ROOM';
        throw e;
      }
      throw err;
    }
    this.stopping = false;
    this.desired = { mode: 'guest', room: cleanRoom, player: cleanPlayer, publicNodes: Array.isArray(publicNodes) ? publicNodes.slice(0, 8).map(String) : [] };
    this._clearRecoverTimer();
    return this.getState();
  }

  async reset() {
    this.desired = null;
    this._clearRecoverTimer();
    this.pendingRoom = '';
    if (!this.isRunning()) { return { state: 'waiting', index: 0, engineRunning: false }; }
    try { await this._api('/state/ide', { timeout: 3000 }); } catch { /* ignore */ }
    this.pendingRoom = '';
    return this.getState();
  }

  async logsText() {
    if (!this.isRunning()) return this.logs.join('\n');
    try {
      const res = await this._api('/log?fetch=true', { timeout: 3000 });
      return res.text;
    } catch {
      return this.logs.join('\n');
    }
  }

  async stop() {
    this.stopping = true;
    this.desired = null;
    this._clearRecoverTimer();
    const proc = this.proc;
    const port = this.port;
    if (!proc) {
      this.port = 0;
      this.status = 'idle';
      return { stopped: false };
    }
    if (port) {
      try { await httpRequest(`http://127.0.0.1:${port}/panic?peaceful=true`, { timeout: 1500 }); } catch { /* ignore */ }
    }
    const deadline = Date.now() + 2500;
    while (proc.exitCode == null && Date.now() < deadline) await sleep(80);
    if (proc.exitCode == null) {
      try { proc.kill(); } catch { /* ignore */ }
      await sleep(500);
      if (proc.exitCode == null) { try { proc.kill('SIGKILL'); } catch { /* ignore */ } }
    }
    this.proc = null;
    this.port = 0;
    this.meta = null;
    this.pendingRoom = '';
    this.status = 'idle';
    this.stopping = false;
    return { stopped: true };
  }
}

module.exports = {
  TERRACOTTA_VERSION,
  TERRACOTTA_ENGINE_VERSION,
  TERRACOTTA_PROJECT_URL,
  TERRACOTTA_LICENSE,
  TERRACOTTA_ATTRIBUTION,
  SUPPORTED_TARGETS,
  generateRoomCode,
  normalizeRoomCode,
  findBinary,
  httpRequest,
  parsePortFile,
  TerracottaService,
};