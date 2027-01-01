'use strict';

const path = require('path');

function osNameFromPlatform(platform = process.platform) {
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return 'osx';
  return 'linux';
}

function osArchFromArch(arch = process.arch) {
  if (arch === 'x64') return 'x64';
  if (arch === 'ia32') return 'x86';
  if (arch === 'arm64') return 'arm64';
  if (arch === 'arm') return 'arm';
  return arch;
}

function getDefaultEnv(overrides = {}) {
  return {
    osName: osNameFromPlatform(),
    osArch: osArchFromArch(),
    osVersion: require('os').release(),
    platform: process.platform,
    arch: process.arch,
    ...overrides,
  };
}

function ruleMatches(rule, ctx) {
  if (rule.os) {
    const os = rule.os;
    if (os.name && os.name !== ctx.osName) return false;
    if (os.arch && os.arch !== ctx.osArch) return false;
    if (os.version) {
      try {
        const re = new RegExp(os.version);
        if (!re.test(ctx.osVersion || '')) return false;
      } catch {
        return false;
      }
    }
  }
  if (rule.features) {
    for (const [key, expected] of Object.entries(rule.features)) {
      const actual = Boolean(ctx.features && ctx.features[key]);
      if (actual !== Boolean(expected)) return false;
    }
  }
  return true;
}

/**
 * Mojang rules semantics: no rules => allowed; otherwise start disallowed,
 * each matching rule overwrites the decision (last match wins).
 */
function evalRules(rules, ctx = getDefaultEnv()) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    if (ruleMatches(rule, ctx)) allowed = rule.action === 'allow';
  }
  return allowed;
}

/**
 * Maven coordinate -> relative path and metadata.
 * group:artifact:version[:classifier][@extension]
 */
function parseMavenName(name) {
  let ext = 'jar';
  let raw = String(name || '');
  const at = raw.indexOf('@');
  if (at >= 0) {
    ext = raw.slice(at + 1) || 'jar';
    raw = raw.slice(0, at);
  }
  const parts = raw.split(':');
  const [group, artifact, version, classifier] = parts;
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${ext}`;
  const relPath = `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
  return { group, artifact, version, classifier: classifier || null, ext, path: relPath, file };
}

function mavenKey(name) {
  const p = parseMavenName(name);
  return `${p.group}:${p.artifact}:${p.classifier || ''}`;
}

module.exports = {
  osNameFromPlatform,
  osArchFromArch,
  getDefaultEnv,
  evalRules,
  parseMavenName,
  mavenKey,
};