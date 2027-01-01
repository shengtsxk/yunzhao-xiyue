#!/usr/bin/env node
'use strict';
/*
 * 校验「云泽摇杆」Pojav v8 控制布局：
 *  1) JSON 结构符合 PojavLauncher CustomControls v8（ControlLayout/LayoutConverter）；
 *  2) 精简按键：无 Debug / Chat / Tab / 3rd 等顶部提示键，只有 摇杆 + 7 个必需操作键；
 *  3) 摇杆为半透明浮动大圆（opacity <= 0.5、absolute=true、cornerRadius=50）；
 *  4) 按 Pojav 的表达式规则在常见横屏分辨率下求值，控件两两不重叠且都在屏幕内。
 */
const fs = require('fs');
const path = require('path');

const DEFAULT_FILE = path.join(__dirname, '..', 'platforms', 'android', 'control', 'yunze-joystick.json');
const REQUIRED_KEYS = new Set([-1, -2, -3, -4, 69, 340, 32]); // 键盘/菜单/左键/右键/背包/潜行/跳跃
const BANNED_NAMES = /debug|chat|tab|3rd|f3|listplayers|thirdperson/i;
const FRAGILE = /Infinity|NaN|undefined/;

function evalExpr(expr, vars) {
  if (typeof expr !== 'string' || !expr.trim()) throw new Error('empty formula');
  let out = expr;
  for (let i = 0; i < 6; i++) {
    out = out.replace(/\$\{(\w+)\}/g, (_, k) => {
      if (!(k in vars)) throw new Error(`unknown placeholder ${k}`);
      return String(vars[k]);
    });
  }
  if (FRAGILE.test(out)) throw new Error(`bad formula: ${expr}`);
  if (!/^[0-9eE+\-*/().\s]+$/.test(out)) throw new Error(`unsupported formula syntax: ${expr}`);
  // eslint-disable-next-line no-new-func
  const v = Function(`"use strict"; return (${out});`)();
  if (!Number.isFinite(v)) throw new Error(`non-finite formula: ${expr}`);
  return v;
}

function rectOf(item, screenW, screenH, margin) {
  const w = item.data.width;
  const h = item.data.height;
  const vars = {
    margin,
    width: w,
    height: h,
    screen_width: screenW,
    screen_height: screenH,
    right: screenW - w,
    bottom: screenH - h,
    preferred_scale: 100,
  };
  return {
    name: item.name,
    w, h,
    x: evalExpr(item.dynamicX, vars),
    y: evalExpr(item.dynamicY, vars),
  };
}

function intersects(a, b, pad = 0) {
  return a.x < b.x + b.w - pad && b.x < a.x + a.w - pad && a.y < b.y + b.h - pad && b.y < a.y + a.h - pad;
}

function validateLayout(layout, opts = {}) {
  const errors = [];
  if (!layout || typeof layout !== 'object') return ['layout 不是对象'];
  if (layout.version !== 8) errors.push(`version 应为 8，实际 ${layout.version}`);
  if (!Array.isArray(layout.mControlDataList)) errors.push('缺少 mControlDataList');
  if (!Array.isArray(layout.mJoystickDataList)) errors.push('缺少 mJoystickDataList');
  if (!Array.isArray(layout.mDrawerDataList)) errors.push('缺少 mDrawerDataList');
  if (errors.length) return errors;

  const controls = layout.mControlDataList;
  const joysticks = layout.mJoystickDataList;
  if (joysticks.length !== 1) errors.push(`应有且仅有 1 个摇杆，实际 ${joysticks.length}`);
  if (controls.length > 7) errors.push(`操作键应精简到最多 7 个，实际 ${controls.length}`);

  const seenKeys = new Set();
  for (const c of controls) {
    if (!c.name || BANNED_NAMES.test(c.name)) errors.push(`出现应移除的提示键或缺少名称: ${c.name}`);
    if (!Array.isArray(c.keycodes) || c.keycodes.length < 1) errors.push(`${c.name}: keycodes 非法`);
    const key = c.keycodes && c.keycodes[0];
    if (!REQUIRED_KEYS.has(key)) errors.push(`${c.name}: 非预期键值 ${key}`);
    if (!(c.width > 0 && c.height > 0)) errors.push(`${c.name}: 宽高必须为正`);
    if (!(c.opacity > 0 && c.opacity <= 1)) errors.push(`${c.name}: opacity 越界 ${c.opacity}`);
    if (!(c.cornerRadius >= 0 && c.cornerRadius <= 100)) errors.push(`${c.name}: cornerRadius 越界`);
    if (c.isDynamicBtn) errors.push(`${c.name}: isDynamicBtn 应为 false`);
    for (const f of ['dynamicX', 'dynamicY']) {
      if (typeof c[f] !== 'string' || FRAGILE.test(c[f])) errors.push(`${c.name}: ${f} 非法`);
    }
    seenKeys.add(key);
  }
  for (const k of REQUIRED_KEYS) {
    if (!seenKeys.has(k)) errors.push(`缺少必需按键: ${k}`);
  }

  const j = joysticks[0];
  if (j.name !== '云泽摇杆') errors.push(`摇杆名称应为 云泽摇杆，实际 ${j.name}`);
  if (j.absolute !== true) errors.push('摇杆 absolute 应为 true（浮动跟手）');
  if (!(j.opacity > 0 && j.opacity <= 0.5)) errors.push(`摇杆透明度不足：opacity=${j.opacity}（应 <= 0.5）`);
  if (!(j.cornerRadius >= 50)) errors.push('摇杆应为大圆（cornerRadius >= 50）');
  if (!(j.width >= 140 && j.width === j.height)) errors.push('摇杆应为 >=140dp 的正圆');
  if (!(j.strokeWidth >= 1.5)) errors.push('摇杆描边过细');
  if (!Array.isArray(j.keycodes)) errors.push('摇杆 keycodes 应为数组');

  const viewports = opts.viewports || [[800, 360, 2], [740, 360, 2], [640, 360, 2], [960, 540, 2.5]];
  for (const [w, h, margin] of viewports) {
    const items = [
      ...controls.map((c) => ({ isJoystick: false, data: c, name: c.name, dynamicX: c.dynamicX, dynamicY: c.dynamicY })),
      { isJoystick: true, data: j, name: j.name, dynamicX: j.dynamicX, dynamicY: j.dynamicY },
    ];
    const rects = [];
    for (const it of items) {
      try {
        const r = rectOf(it, w, h, margin);
        if (r.x < 0 || r.y < 0 || r.x + r.w > w + 0.5 || r.y + r.h > h + 0.5) {
          errors.push(`${w}×${h}dp: ${it.name} 越出屏幕 (${r.x.toFixed(1)},${r.y.toFixed(1)},${r.w},${r.h})`);
        }
        rects.push(r);
      } catch (e) {
        errors.push(`${w}×${h}dp: ${it.name} 公式求值失败: ${e.message}`);
      }
    }
    for (let i = 0; i < rects.length; i++) {
      for (let k = i + 1; k < rects.length; k++) {
        if (intersects(rects[i], rects[k], 0.5)) {
          errors.push(`${w}×${h}dp: ${rects[i].name} 与 ${rects[k].name} 重叠`);
        }
      }
    }
  }
  return errors;
}

function main() {
  const file = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_FILE;
  const layout = JSON.parse(fs.readFileSync(file, 'utf8'));
  const errors = validateLayout(layout);
  if (errors.length) {
    console.error('控制布局校验失败:\n - ' + errors.join('\n - '));
    process.exit(1);
  }
  console.log(`云泽摇杆布局校验通过：${layout.mControlDataList.length} 个按键 + 1 个浮动摇杆（opacity=${layout.mJoystickDataList[0].opacity}），4 种横屏分辨率无重叠。`);
}

if (require.main === module) main();
module.exports = { validateLayout, evalExpr, DEFAULT_FILE };