/* =========================================================
   大容量本机存储 · 0.20
   - 把浏览器 localStorage（约 5 MB 上限）升级为 IndexedDB 后端：
       · 启动时先从 IndexedDB 读出全部键值到内存，再把 window.localStorage 换成一个「同步 API、异步落盘」的对象
       · 其它模块仍然照常同步 getItem / setItem；写入排队后自动批量提交到 IndexedDB（容量通常数百 MB～数 GB）
       · 首次启动把旧 localStorage 里属于本工作台的键（ai-* / __wb_profiles_v1 / p:<id>:*）迁进 IndexedDB 后清掉，释放旧配额
       · 多档案（profile.js）在其后加载并再包一层前缀代理，仍然透明工作；导出 / 导入照旧走 localStorage 接口
       · IndexedDB 不可用（隐私模式 / 受限环境）时自动回退到原生 localStorage，行为与老版本一致
   - 注意：这是同步读内存 + 异步写盘；页面关闭前调用 WBStore.flush() 可以等落盘完成（平时写入很快提交）
   ========================================================= */
(function () {
  'use strict';
  var real = null;
  try { real = window.localStorage; } catch (e) {}
  /* 0.35：写失败不再静默——console.warn + 界面 toast（6 秒节流），调用方原有 try/catch 不受影响 */
  var lastNotify = 0;
  function notify(msg) {
    try { console.warn('[WBStore] ' + msg); } catch (e) {}
    var now = Date.now();
    if (now - lastNotify < 6000) return;
    lastNotify = now;
    try {
      var t = document.getElementById('toast');
      if (t) { t.textContent = msg; t.classList.add('show'); clearTimeout(notify._t); notify._t = setTimeout(function () { t.classList.remove('show'); }, 5200); }
    } catch (e) {}
  }
  var fallback = {
    mode: 'local', ready: Promise.resolve(),
    flush: function () { return Promise.resolve(); },
    info: function () { return { mode: 'local', quota: 5 * 1024 * 1024, usage: null, lastError: '' }; },
    refreshEstimate: function () { return Promise.resolve({ quota: 5 * 1024 * 1024, usage: null }); }
  };
  if (!real || typeof indexedDB === 'undefined') {
    if (real) {
      /* 回退原生 localStorage 时包一层：配额满等写入失败会弹提示，但仍把异常抛回调用方（保留原有检测） */
      var wrap = {
        getItem: function (k) { return real.getItem(k); },
        setItem: function (k, v) {
          try { real.setItem(k, v); } catch (e) { notify('本机存储空间不足或不可用，这次修改可能没有保存'); throw e; }
        },
        removeItem: function (k) { real.removeItem(k); },
        clear: function () { real.clear(); },
        key: function (i) { return real.key(i); }
      };
      Object.defineProperty(wrap, 'length', { get: function () { return real.length; } });
      try { Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, get: function () { return wrap; } }); } catch (e) {}
    }
    window.WBStore = fallback;
    return;
  }

  var DB_NAME = 'pixel-classroom-store', DB_VER = 1, KV = 'kv', META = 'meta';
  var map = Object.create(null);
  var pending = { set: new Map(), del: new Set(), clear: false };
  var writing = false, waiters = [];
  var quota = 0, usage = 0, lastError = '';
  var db = null;

  function openDB() {
    return new Promise(function (resolve, reject) {
      var r;
      try { r = indexedDB.open(DB_NAME, DB_VER); } catch (e) { reject(e); return; }
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains(KV)) d.createObjectStore(KV);
        if (!d.objectStoreNames.contains(META)) d.createObjectStore(META);
      };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('idb open failed')); };
      r.onblocked = function () { reject(new Error('idb blocked')); };
    });
  }
  function readAll() {
    return new Promise(function (resolve, reject) {
      try {
        var t = db.transaction(KV, 'readonly');
        var s = t.objectStore(KV);
        var ks = s.getAllKeys(), vs = s.getAll();
        t.oncomplete = function () { resolve({ keys: ks.result || [], vals: vs.result || [] }); };
        t.onerror = function () { reject(t.error || new Error('idb read failed')); };
      } catch (e) { reject(e); }
    });
  }
  function readMarker() {
    return new Promise(function (resolve) {
      try {
        var t = db.transaction(META, 'readonly');
        var r = t.objectStore(META).get('migrated');
        t.oncomplete = function () { resolve(!!(r.result && r.result.migrated)); };
        t.onerror = function () { resolve(false); };
      } catch (e) { resolve(false); }
    });
  }
  function writeAll(recs) {
    return new Promise(function (resolve, reject) {
      try {
        var t = db.transaction([KV, META], 'readwrite');
        var s = t.objectStore(KV);
        Object.keys(recs).forEach(function (k) { s.put(recs[k], k); });
        t.objectStore(META).put({ migrated: true, at: Date.now() }, 'migrated');
        t.oncomplete = function () { resolve(); };
        t.onerror = function () { reject(t.error || new Error('idb migrate failed')); };
      } catch (e) { reject(e); }
    });
  }
  function flushBatch(batch) {
    return new Promise(function (resolve, reject) {
      try {
        var t = db.transaction(KV, 'readwrite');
        var s = t.objectStore(KV);
        if (batch.clear) s.clear();
        batch.dels.forEach(function (k) { s.delete(k); });
        batch.sets.forEach(function (e) { s.put(e[1], e[0]); });
        t.oncomplete = function () { resolve(); };
        t.onerror = function () { reject(t.error || new Error('idb write failed')); };
        t.onabort = function () { reject(t.error || new Error('idb write aborted')); };
      } catch (e) { reject(e); }
    });
  }
  function hasPending() { return pending.clear || pending.set.size > 0 || pending.del.size > 0; }
  function resolveWaiters() { var ws = waiters; waiters = []; ws.forEach(function (fn) { try { fn(); } catch (e) {} }); }
  function kick() {
    if (writing) return;
    writing = true;
    (function loop() {
      if (!hasPending()) { writing = false; resolveWaiters(); return; }
      var batch = {
        clear: pending.clear,
        sets: Array.from(pending.set.entries()),
        dels: Array.from(pending.del)
      };
      pending.clear = false; pending.set.clear(); pending.del.clear();
      flushBatch(batch).then(function () {
        lastError = '';
        loop();
      }).catch(function (e) {
        lastError = String((e && e.message) || e);
        notify('本机存储写入失败（' + lastError + '），最近的修改可能没有保存');
        writing = false;
        resolveWaiters();
      });
    })();
  }
  function flush() {
    return new Promise(function (resolve) {
      if (!hasPending() && !writing) { resolve(); return; }
      waiters.push(resolve);
      kick();
    });
  }
  function estimate() {
    try {
      if (navigator.storage && navigator.storage.estimate) {
        return navigator.storage.estimate().then(function (e) {
          quota = Number(e.quota) || quota; usage = Number(e.usage) || usage;
          return { quota: quota, usage: usage };
        }).catch(function () { return { quota: quota, usage: usage }; });
      }
    } catch (e) {}
    return Promise.resolve({ quota: quota, usage: usage });
  }

  var store = {
    getItem: function (k) { k = String(k); return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem: function (k, v) {
      k = String(k); v = String(v);
      map[k] = v;
      pending.set.set(k, v); pending.del.delete(k);
      kick();
    },
    removeItem: function (k) {
      k = String(k);
      delete map[k];
      pending.set.delete(k);
      pending.del.add(k);
      kick();
    },
    clear: function () {
      map = Object.create(null);
      pending.set.clear(); pending.del.clear(); pending.clear = true;
      kick();
    },
    key: function (i) { var ks = Object.keys(map); i = Number(i); return (i >= 0 && i < ks.length) ? ks[i] : null; }
  };
  Object.defineProperty(store, 'length', { get: function () { return Object.keys(map).length; } });

  var api = {
    mode: 'idb',
    raw: real,
    ready: null,
    flush: flush,
    refreshEstimate: estimate,
    info: function () {
      return { mode: api.mode, quota: quota, usage: usage, lastError: lastError, pending: pending.set.size + pending.del.size + (pending.clear ? 1 : 0) };
    }
  };

  api.ready = (async function () {
    try {
      db = await openDB();
      var res = await readAll();
      for (var i = 0; i < res.keys.length; i++) map[String(res.keys[i])] = String(res.vals[i] == null ? '' : res.vals[i]);
      var migrated = await readMarker();
      if (!migrated) {
        var recs = {}, moved = [];
        for (var j = 0; j < real.length; j++) {
          var rk = real.key(j);
          if (rk == null) continue;
          /* 只迁本工作台自己的键，别动同一 file:// 下别的本地页面数据 */
          if (!/^(ai-|__wb_profiles_v1$|p:[a-z0-9_-]+:)/.test(rk)) continue;
          var val = real.getItem(rk);
          if (val == null) continue;
          recs[rk] = String(val);
          if (!Object.prototype.hasOwnProperty.call(map, rk)) map[rk] = String(val);
          moved.push(rk);
        }
        await writeAll(recs);
        for (var n = 0; n < moved.length; n++) { try { real.removeItem(moved[n]); } catch (e) {} }
      }
      Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, get: function () { return store; } });
      estimate();
      return api;
    } catch (e) {
      lastError = String((e && e.message) || e);
      try { console.warn('[WBStore] 大容量存储不可用，回退 localStorage：' + lastError); } catch (e2) {}
      api.mode = 'local';
      return api;
    }
  })();
  window.WBStore = api;
})();
