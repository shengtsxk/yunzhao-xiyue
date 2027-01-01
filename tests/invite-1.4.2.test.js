'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { generateRoomCode, normalizeRoomCode } = require('../src/main/core/terracotta');

const CHARS = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';

// 复刻陶瓦 Terracotta 0.4.2 src/controller/rooms/scaffolding/room.rs 的 parse 校验。
function terracottaParse(code) {
  const up = String(code || '').toUpperCase();
  const m = /^U\/([0-9A-Z]{4})-([0-9A-Z]{4})-([0-9A-Z]{4})-([0-9A-Z]{4})$/.exec(up);
  if (!m) return null;
  const body = m.slice(1).join('');
  let value = 0n;
  for (let i = body.length - 1; i >= 0; i -= 1) {
    let ch = body[i];
    if (ch === 'I') ch = '1';
    if (ch === 'O') ch = '0';
    const v = CHARS.indexOf(ch);
    if (v < 0) return null;
    value = value * 34n + BigInt(v);
  }
  if (value % 7n !== 0n) return null;
  const chars = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  let x = value;
  for (let i = 0; i < 16; i += 1) {
    if (i === 4 || i === 8 || i === 12) out += '-';
    out += chars[Number(x % 34n)];
    x /= 34n;
  }
  return `U/${out}`;
}

test('邀请码：生成结果符合陶瓦字符表、格式和整除 7 校验，可被规范化回原值', () => {
  for (let i = 0; i < 200; i += 1) {
    const code = generateRoomCode();
    assert.match(code, /^U\/[0-9A-HJ-NP-Z]{4}(-[0-9A-HJ-NP-Z]{4}){3}$/);
    assert.equal(terracottaParse(code), code, `陶瓦应接受生成码 ${code}`);
    assert.equal(normalizeRoomCode(code), code);
    assert.equal(normalizeRoomCode(code.toLowerCase()), code);
    assert.equal(normalizeRoomCode(`  ${code}  `), code);
  }
});

test('邀请码：陶瓦实际生成的码与合法码可识别，非法/被陶瓦忽略的码会被拒绝', () => {
  // 这些是真实陶瓦生成的码，必须通过校验并能规范化
  for (const code of [
    'U/6LMT-7U0P-JM83-ZEN7',
    'U/J13S-4NKQ-UJX4-9HHQ',
    'U/Z2HK-UZ0J-01LR-X6T3',
    'U/AAAA-BBBB-CCCC-DDDD',
  ]) {
    assert.equal(normalizeRoomCode(code), code);
    assert.equal(terracottaParse(code), code);
  }
  // 旧版启动器随机生成的码不满足整除 7 校验，陶瓦会丢弃它并另生成随机码，必须判为非法
  assert.equal(normalizeRoomCode('U/UTL7-V5JD-DDHW-DEUC'), '');
  assert.equal(terracottaParse('U/UTL7-V5JD-DDHW-DEUC'), null);
  assert.equal(normalizeRoomCode('U/1234-5678-9ABC-DEFG'), '');
  assert.equal(normalizeRoomCode('UTL7-V5JD-DDHW-DEUC'), '');
  assert.equal(normalizeRoomCode('U/IIII-OOOO-IIII-OOO!'), '');
  assert.equal(normalizeRoomCode('U/0000-0000-0000-0001'), '');
  assert.equal(normalizeRoomCode(''), '');
  assert.equal(normalizeRoomCode('not a code'), '');
});

test('邀请码：I/O 视作 1/0 规范化，返回陶瓦规范形式', () => {
  // 把合法码中的 0/1 换成 O/I 后应得到同一个规范码
  const base = 'U/Z2HK-UZ0J-01LR-X6T3';
  const confusable = 'U/Z2HK-UZOJ-OILR-X6T3';
  assert.equal(normalizeRoomCode(confusable), base);
});
