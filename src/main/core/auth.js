'use strict';

const crypto = require('crypto');

const DEVICE_CODE_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode';
const TOKEN_URL = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const SCOPE = 'XboxLive.signin offline_access';

function offlineUuid(name) {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function makeOfflineAccount(name) {
  const clean = String(name || '').trim();
  if (!clean || clean.length > 16) throw new Error('昵称长度需为 1–16 个字符');
  if (!/^[\w\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af .-]+$/u.test(clean)) {
    throw new Error('昵称包含不支持的字符');
  }
  return {
    id: `offline:${offlineUuid(clean)}`,
    type: 'offline',
    name: clean,
    uuid: offlineUuid(clean),
    accessToken: '0',
    createdAt: Date.now(),
  };
}

async function postForm(url, form, timeout = 20000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { ok: res.ok, status: res.status, data };
}

async function postJson(url, body, headers = {}, timeout = 25000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { ok: res.ok, status: res.status, data };
}

async function startMicrosoftDeviceCode(clientId) {
  const id = String(clientId || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('请填写有效的 Azure 应用（客户端）ID（形如 00000000-0000-0000-0000-000000000000）');
  }
  const { ok, data } = await postForm(DEVICE_CODE_URL, { client_id: id, scope: SCOPE });
  if (!ok) throw new Error(data.error_description || data.error || '无法获取设备码');
  return {
    clientId: id,
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri || data.verification_url || 'https://www.microsoft.com/link',
    interval: Math.max(2, Number(data.interval) || 5),
    expiresIn: Number(data.expires_in) || 900,
    message: data.message || '',
  };
}

function explainXstsError(xerr) {
  const map = {
    '2148916233': '此微软账户尚未创建 Xbox 档案，请先登录 xbox.com 完成设置。',
    '2148916235': 'Xbox Live 在您所在地区不可用。',
    '2148916236': '此账户需要进行成人验证。',
    '2148916237': '此账户需要进行成人验证。',
    '2148916238': '此账户为未成年人账户，需由家庭组织者将其加入 Microsoft 家庭组。',
    '2148916227': '此 Xbox 账户已被封禁。',
  };
  return map[String(xerr)] || `Xbox 认证失败（XErr ${xerr}）`;
}

async function authenticateMinecraft(tokens, clientId) {
  // 1) Xbox Live
  const xbl = await postJson(
    'https://user.auth.xboxlive.com/user/authenticate',
    {
      Properties: {
        AuthMethod: 'RPS',
        SiteName: 'user.auth.xboxlive.com',
        RpsTicket: `d=${tokens.access_token}`,
      },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT',
    },
    { 'x-xbl-contract-version': '1' }
  );
  if (!xbl.ok || !xbl.data.Token) throw new Error('Xbox Live 认证失败，请稍后重试');
  const xblToken = xbl.data.Token;
  const uhs = xbl.data.DisplayClaims?.xui?.[0]?.uhs;
  if (!uhs) throw new Error('Xbox Live 返回数据缺少用户哈希');

  // 2) XSTS
  const xsts = await postJson(
    'https://xsts.auth.xboxlive.com/xsts/authorize',
    {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xblToken] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    },
    { 'x-xbl-contract-version': '1' }
  );
  if (!xsts.ok || !xsts.data.Token) {
    if (xsts.data && xsts.data.XErr) throw new Error(explainXstsError(xsts.data.XErr));
    throw new Error('XSTS 授权失败，请稍后重试');
  }
  const xstsToken = xsts.data.Token;

  // 3) Minecraft services
  const mc = await postJson(
    'https://api.minecraftservices.com/authentication/login_with_xbox',
    { identityToken: `XBL3.0 x=${uhs};${xstsToken}` },
    {},
    25000
  );
  if (!mc.ok || !mc.data.access_token) {
    throw new Error(mc.data?.errorMessage || mc.data?.error || 'Minecraft 服务登录失败');
  }

  // 4) Entitlement + profile
  const profileRes = await fetch('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: `Bearer ${mc.data.access_token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (profileRes.status === 404) {
    throw new Error('该微软账户未购买 Minecraft Java 版（未找到游戏档案）。');
  }
  if (!profileRes.ok) throw new Error(`获取 Minecraft 档案失败（HTTP ${profileRes.status}）`);
  const profile = await profileRes.json();

  return {
    id: `ms:${profile.id}`,
    type: 'microsoft',
    name: profile.name,
    uuid: profile.id,
    accessToken: mc.data.access_token,
    refreshToken: tokens.refresh_token || null,
    clientId: clientId || null,
    xuid: uhs,
    expiresAt: Date.now() + (Number(mc.data.expires_in) || 86400) * 1000 - 60 * 1000,
    skins: (profile.skins || []).map((s) => ({ id: s.id, state: s.state, url: s.url, variant: s.variant })),
    createdAt: Date.now(),
  };
}

async function pollMicrosoftDeviceCode(clientId, deviceCode) {
  const { ok, data } = await postForm(TOKEN_URL, {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    client_id: clientId,
    device_code: deviceCode,
  });
  if (!ok || data.error) {
    if (data.error === 'authorization_pending') return { pending: true };
    if (data.error === 'slow_down') return { pending: true, slowDown: true, interval: 10 };
    if (data.error === 'expired_token') throw new Error('设备码已过期，请重新获取');
    if (data.error === 'authorization_declined') throw new Error('已取消授权');
    throw new Error(data.error_description || data.error || '登录失败');
  }
  const account = await authenticateMinecraft(data, clientId);
  return { pending: false, account };
}

async function refreshMicrosoftAccount(account) {
  if (!account || account.type !== 'microsoft') throw new Error('非微软账户');
  if (!account.refreshToken || !account.clientId) throw new Error('缺少刷新令牌或客户端 ID，请重新登录微软账户');
  if (account.expiresAt && account.expiresAt > Date.now()) return account;
  const { ok, data } = await postForm(TOKEN_URL, {
    grant_type: 'refresh_token',
    client_id: account.clientId,
    refresh_token: account.refreshToken,
    scope: SCOPE,
  });
  if (!ok || data.error) throw new Error(data.error_description || data.error || '刷新登录状态失败，请重新登录');
  return authenticateMinecraft(data, account.clientId);
}

module.exports = {
  offlineUuid,
  makeOfflineAccount,
  startMicrosoftDeviceCode,
  pollMicrosoftDeviceCode,
  refreshMicrosoftAccount,
  explainXstsError,
};