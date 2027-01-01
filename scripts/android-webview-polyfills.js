/* 旧版 Android System WebView（Chrome 49–55）缺失的标准 API 轻量补丁。
 * 仅在 Android 构建产物中注入到 regenerator-runtime 之前。 */
(function () {
  'use strict';
  if (!String.prototype.padStart) {
    String.prototype.padStart = function (len, pad) {
      var s = String(this); pad = pad === undefined ? ' ' : String(pad);
      if (!pad || s.length >= len) return s;
      var n = len - s.length; var fill = '';
      while (fill.length < n) fill += pad;
      return fill.slice(0, n) + s;
    };
  }
  if (!String.prototype.padEnd) {
    String.prototype.padEnd = function (len, pad) {
      var s = String(this); pad = pad === undefined ? ' ' : String(pad);
      if (!pad || s.length >= len) return s;
      var n = len - s.length; var fill = '';
      while (fill.length < n) fill += pad;
      return s + fill.slice(0, n);
    };
  }
  if (!Object.values) {
    Object.values = function (o) { return Object.keys(o).map(function (k) { return o[k]; }); };
  }
  if (!Object.entries) {
    Object.entries = function (o) { return Object.keys(o).map(function (k) { return [k, o[k]]; }); };
  }
  if (!Object.fromEntries) {
    Object.fromEntries = function (it) {
      var out = {};
      if (it && typeof it.forEach === 'function') { it.forEach(function (p) { out[p[0]] = p[1]; }); }
      else if (it) { for (var i = 0; i < it.length; i++) out[it[i][0]] = it[i][1]; }
      return out;
    };
  }
  if (!Array.prototype.flat) {
    Array.prototype.flat = function (depth) {
      var d = depth === undefined ? 1 : Number(depth);
      var out = [];
      (function walk(arr, lv) {
        for (var i = 0; i < arr.length; i++) {
          var v = arr[i];
          if (Array.isArray(v) && lv > 0) walk(v, lv - 1); else out.push(v);
        }
      })(this, d > 0 ? d : 0);
      return out;
    };
  }
  if (!Array.prototype.flatMap) {
    Array.prototype.flatMap = function (fn, ctx) {
      return this.map(fn, ctx).flat(1);
    };
  }
  if (window.Promise && !Promise.prototype['finally']) {
    Promise.prototype['finally'] = function (fn) {
      return this.then(function (v) { return Promise.resolve(fn()).then(function () { return v; }); },
        function (e) { return Promise.resolve(fn()).then(function () { throw e; }); });
    };
  }
  if (!window.AbortController) {
    window.AbortController = function () {
      var listeners = [];
      this.signal = {
        aborted: false,
        addEventListener: function (type, fn) { if (type === 'abort') listeners.push(fn); },
        removeEventListener: function (type, fn) { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
      };
      this.abort = function () {
        if (this.signal.aborted) return;
        this.signal.aborted = true;
        for (var i = 0; i < listeners.length; i++) { try { listeners[i]({ type: 'abort', target: this.signal }); } catch (_) {} }
      };
    };
  }
  if (!window.TextEncoder) {
    window.TextEncoder = function () {};
    window.TextEncoder.prototype.encode = function (str) {
      str = String(str == null ? '' : str);
      var out = [];
      for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
        else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          var c2 = str.charCodeAt(++i);
          var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
          out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      }
      return new Uint8Array(out);
    };
  }
  if (!window.TextDecoder) {
    window.TextDecoder = function () {};
    window.TextDecoder.prototype.decode = function (buf) {
      var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
      var out = ''; var i = 0;
      while (i < bytes.length) {
        var b = bytes[i++];
        if (b < 0x80) out += String.fromCharCode(b);
        else if (b >= 0xc0 && b < 0xe0) { out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f)); }
        else if (b >= 0xe0 && b < 0xf0) { out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)); }
        else {
          var cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
          cp -= 0x10000; out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        }
      }
      return out;
    };
  }
  if (!window.ResizeObserver) {
    window.ResizeObserver = function (cb) {
      this.observe = function (el) {
        var self = this;
        if (!el || el.__moResizeBound) return;
        el.__moResizeBound = true;
        window.addEventListener('resize', function () { try { cb([{ target: el }], self); } catch (_) {} });
      };
      this.unobserve = function () {};
      this.disconnect = function () {};
    };
  }

  // 旧版 Android WebView 的 V8 Map/Set 在连续整数键下 hash 异常（get/has 查不到已写入的键），统一替换为稳定实现
  (function () {
    function SameValueZero(a, b) { return a === b || (a !== a && b !== b); }
    function MoMap(iterable) {
      this._k = []; this._v = [];
      if (iterable) {
        var self = this;
        if (typeof iterable.forEach === 'function' && !(iterable instanceof Array)) {
          iterable.forEach(function (v, k) { self.set(k, v); });
        } else if (iterable instanceof Array) {
          for (var i = 0; i < iterable.length; i++) {
            if (iterable[i] && iterable[i].length === 2) self.set(iterable[i][0], iterable[i][1]);
          }
        }
      }
    }
    MoMap.prototype._idx = function (k) {
      for (var i = 0; i < this._k.length; i++) { if (SameValueZero(this._k[i], k)) return i; }
      return -1;
    };
    MoMap.prototype.set = function (k, v) { var i = this._idx(k); if (i >= 0) this._v[i] = v; else { this._k.push(k); this._v.push(v); } return this; };
    MoMap.prototype.get = function (k) { var i = this._idx(k); return i >= 0 ? this._v[i] : undefined; };
    MoMap.prototype.has = function (k) { return this._idx(k) >= 0; };
    MoMap.prototype['delete'] = function (k) { var i = this._idx(k); if (i < 0) return false; this._k.splice(i, 1); this._v.splice(i, 1); return true; };
    MoMap.prototype.clear = function () { this._k = []; this._v = []; };
    MoMap.prototype.forEach = function (cb, thisArg) { for (var i = 0; i < this._k.length; i++) cb.call(thisArg, this._v[i], this._k[i], this); };
    MoMap.prototype.keys = function () { return this._k.slice(); };
    MoMap.prototype.values = function () { return this._v.slice(); };
    MoMap.prototype.entries = function () { var out = []; for (var i = 0; i < this._k.length; i++) out.push([this._k[i], this._v[i]]); return out; };
    if (typeof Symbol !== 'undefined' && Symbol.iterator) {
      MoMap.prototype[Symbol.iterator] = function () { return this.entries()[Symbol.iterator](); };
    }
    Object.defineProperty(MoMap.prototype, 'size', { get: function () { return this._k.length; } });

    function MoSet(iterable) {
      this._map = new MoMap();
      if (iterable) {
        var self = this;
        if (typeof iterable.forEach === 'function') iterable.forEach(function (v) { self.add(v); });
        else if (iterable instanceof Array) { for (var i = 0; i < iterable.length; i++) self.add(iterable[i]); }
      }
    }
    MoSet.prototype.add = function (v) { this._map.set(v, v); return this; };
    MoSet.prototype.has = function (v) { return this._map.has(v); };
    MoSet.prototype['delete'] = function (v) { return this._map['delete'](v); };
    MoSet.prototype.clear = function () { this._map.clear(); };
    MoSet.prototype.forEach = function (cb, thisArg) { var self = this; this._map.forEach(function (v) { cb.call(thisArg, v, v, self); }); };
    MoSet.prototype.values = function () { return this._map.keys(); };
    MoSet.prototype.keys = function () { return this._map.keys(); };
    MoSet.prototype.entries = function () { return this._map.entries(); };
    if (typeof Symbol !== 'undefined' && Symbol.iterator) {
      MoSet.prototype[Symbol.iterator] = function () { return this.values()[Symbol.iterator](); };
    }
    Object.defineProperty(MoSet.prototype, 'size', { get: function () { return this._map.size; } });

    window.Map = MoMap;
    window.Set = MoSet;
  })();

})();
