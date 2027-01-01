#!/usr/bin/env node
/* 将 Android WebView 资源转译为兼容旧版 System WebView（Chrome 49+ / Android 5–7 未更新 WebView）的 ES5，
 * 并把 regenerator-runtime 注入 index.html 之前，避免在旧 WebView 中出现
 * “Uncaught SyntaxError: Unexpected token function” 导致整页脚本不执行（白屏/无法启动）。
 * 仅作用于 Android 构建产物 platforms/android/assets/www，不影响桌面端与开发源码。
 */
const fs = require('fs');
const path = require('path');

function loadBabel() {
  const candidates = [
    process.env.MOYUN_BABEL_NODE_MODULES,
    '/opt/runtime/nodejs/node_modules',
    path.join(__dirname, '..', 'node_modules'),
  ].filter(Boolean);
  for (const root of candidates) {
    try {
      return {
        babel: require(path.join(root, '@babel/core')),
        presetEnv: require(path.join(root, '@babel/preset-env')),
        regenerator: path.join(root, 'regenerator-runtime', 'runtime.js'),
      };
    } catch (_) { /* try next */ }
  }
  return null;
}

function main() {
  const www = path.resolve(process.argv[2] || path.join(__dirname, '..', 'platforms', 'android', 'assets', 'www'));
  const env = loadBabel();
  if (!env) {
    console.error('[transpile-android-www] 未找到 @babel/core / @babel/preset-env，跳过转译');
    process.exit(2);
  }
  const files = fs.readdirSync(www).filter((f) => f.endsWith('.js') && !f.startsWith('regenerator-') && !f.startsWith('fallback-') && f !== 'android-webview-polyfills.js');
  let changed = 0;
  for (const f of files) {
    const full = path.join(www, f);
    const src = fs.readFileSync(full, 'utf8');
    const out = env.babel.transformSync(src, {
      filename: f,
      babelrc: false,
      configFile: false,
      compact: false,
      comments: false,
      presets: [[env.presetEnv, { targets: { chrome: '49' }, modules: false, bugfixes: true }]],
    });
    if (out && out.code) {
      fs.writeFileSync(full, out.code, 'utf8');
      changed++;
    }
  }
  // 注入 regenerator-runtime 与旧 WebView 缺失 API 补丁（放在所有业务脚本之前）
  fs.copyFileSync(env.regenerator, path.join(www, 'regenerator-runtime.js'));
  fs.copyFileSync(path.join(__dirname, 'android-webview-polyfills.js'), path.join(www, 'android-webview-polyfills.js'));
  const indexPath = path.join(www, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  if (html.indexOf('android-webview-polyfills.js') === -1) {
    const tag = '<script src="android-webview-polyfills.js"></script>\n  ';
    if (/<script\s+src="regenerator-runtime\.js"/.test(html)) html = html.replace(/<script\s+src="regenerator-runtime\.js"/, tag + '<script src="regenerator-runtime.js"');
    else if (/<script\s+src="bridge\.js"/.test(html)) html = html.replace(/<script\s+src="bridge\.js"/, tag + '<script src="regenerator-runtime.js"></script>\n  <script src="bridge.js"');
    else if (/<head>/i.test(html)) html = html.replace(/<head>/i, '<head>\n  ' + tag + '<script src="regenerator-runtime.js"></script>');
    else html = tag + html;
    fs.writeFileSync(indexPath, html, 'utf8');
  }
  console.log(`[transpile-android-www] 已转译 ${changed} 个脚本（ES5 / Chrome 49 兼容）并注入 regenerator-runtime`);
}

if (require.main === module) main();

/* 旧 WebView 兼容样式：Chrome 52 在软件合成下 `.page` 的 pageIn 动画会让整页内容不重绘（白屏），
 * 以及缺少 inset 简写。仅在 Android 产物 styles.css 末尾追加，不改源码。 */
try {
  const www = path.resolve(process.argv[2] || path.join(__dirname, '..', 'platforms', 'android', 'assets', 'www'));
  const cssPath = path.join(www, 'styles.css');
  let css = fs.readFileSync(cssPath, 'utf8');
  if (css.indexOf('/* android-webview-compat */') === -1) {
    css += `\n/* android-webview-compat */
.page { animation: none !important; }
.gs-nowbar-disc .gs-float-disc-groove { top: 0; right: 0; bottom: 0; left: 0; }
.gs-float-disc, .gs-nowbar { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
.main { top: 0; right: 0; bottom: 0; left: 0; }
/* WebView 52 不支持 env()，含 env() 的整条声明会被丢弃，导致移动端主区顶到标题栏下方 */
@media (max-width: 940px) {
  .mobile-header { height: 58px; padding: 0 18px; }
  .main { padding: 72px 16px 92px; }
}
.gs-subpage, .gs-piano-extra, .gs-metro, .gs-chord-pads { row-gap: 6px; }

`;
    fs.writeFileSync(cssPath, css, 'utf8');
  }
} catch (_) { /* ignore */ }
