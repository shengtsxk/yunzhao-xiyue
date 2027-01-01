#!/usr/bin/env node
'use strict';
/**
 * 打包云昭·曦月热更新包（桌面端 + Android 通用）并生成 latest.json 更新清单。
 *
 * 用法：
 *   node scripts/pack-hotfix.js 1.2.1 [--out build/hotfix] [--base-url https://example.com/yunzhao/hotfix] [--notes "修复…|优化…"]
 *
 * 产物（<out>/）：
 *   yunzhao-hotfix-<version>.zip   含 src/main（桌面内核）、src/renderer（界面）、www（Android WebView 目录副本）、package.json
 *   latest.json                     version / zipUrl / sha256 / size / minVersion / publishedAt / notes
 *
 * 把整个 <out>/ 目录上传到任意静态站点（GitHub Releases / 对象存储 / 国内镜像均可），
 * 然后在「案头 → 更新与热更新」里填写 latest.json 的完整地址即可。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { inspectZip } = require('../src/main/core/updater');

const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function parseArgs(argv) {
  const out = { version: '', out: path.join(ROOT, 'build', 'hotfix'), baseUrl: '', notes: '' };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--out') out.out = path.resolve(argv[++i] || '');
    else if (a === '--base-url') out.baseUrl = String(argv[++i] || '').replace(/\/+$/, '');
    else if (a === '--notes') out.notes = String(argv[++i] || '');
    else rest.push(a);
  }
  out.version = (rest[0] || '').trim().replace(/^v/i, '');
  return out;
}

function copyTree(src, dst, filter) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      const s = path.join(src, name);
      const d = path.join(dst, name);
      if (filter && !filter(s, name)) continue;
      copyTree(s, d, filter);
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function sha256File(file) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(file));
  return h.digest('hex');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(args.version)) {
    console.error('用法：node scripts/pack-hotfix.js <语义化版本号，如 1.2.1> [--out 目录] [--base-url https://…] [--notes "修复…|优化…"]');
    process.exit(1);
  }
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'yunzhao-hotfix-'));
  try {
    copyTree(path.join(ROOT, 'src', 'main'), path.join(staging, 'src', 'main'));
    copyTree(path.join(ROOT, 'src', 'renderer'), path.join(staging, 'src', 'renderer'));
    copyTree(path.join(ROOT, 'src', 'renderer'), path.join(staging, 'www'));
    const hotfixPkg = {
      name: pkg.name,
      productName: pkg.productName,
      version: args.version,
      description: pkg.description,
      main: pkg.main || 'bootstrap.js',
      author: pkg.author,
      license: pkg.license,
    };
    fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify(hotfixPkg, null, 2) + '\n');

    fs.mkdirSync(args.out, { recursive: true });
    const zipName = `yunzhao-hotfix-${args.version}.zip`;
    const zipPath = path.join(args.out, zipName);
    if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
    const res = spawnSync('zip', ['-r', '-q', '-6', zipPath, 'package.json', 'src', 'www'], { cwd: staging, stdio: 'inherit' });
    if (res.status !== 0) throw new Error('zip 打包失败');
    const buf = fs.readFileSync(zipPath);
    const { entries } = inspectZip(buf);
    const names = entries.map((e) => e.name.replace(/^\.\//, ''));
    for (const need of ['package.json', 'src/main/main.js', 'src/renderer/index.html', 'www/index.html', 'www/app.js']) {
      if (!names.includes(need)) throw new Error(`热更新包缺少必要文件：${need}`);
    }
    const sha256 = sha256File(zipPath);
    const notes = args.notes
      ? args.notes.split('|').map((x) => x.trim()).filter(Boolean)
      : [`云昭·曦月 v${args.version} 热更新`, '包含桌面端内核与界面、Android 界面补丁'];
    const zipUrl = args.baseUrl ? `${args.baseUrl}/${zipName}` : zipName;
    const manifest = {
      version: args.version,
      zipUrl,
      sha256,
      size: buf.length,
      minVersion: '1.3.0',
      publishedAt: new Date().toISOString(),
      notes,
    };
    fs.writeFileSync(path.join(args.out, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`热更新包：${zipPath}（${(buf.length / 1024).toFixed(1)} KB，${names.length} 个文件）`);
    console.log(`更新清单：${path.join(args.out, 'latest.json')}`);
    console.log(JSON.stringify(manifest, null, 2));
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

main();