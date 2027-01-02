/* =========================================================
   桌面端 · 旧版随机端口数据迁移（0.24）
   ---------------------------------------------------------
   问题：旧版主窗口用 http://127.0.0.1:<每次启动随机端口>/index.html 加载。
   Chromium 的 localStorage / IndexedDB 按「来源（scheme+host+port）」隔离 →
   每重启一次就是一个全新的 origin，之前的对话、设置、卡册、剧情存档全「消失」
   （实际散落在各个旧端口的存储里）。

   0.24：主窗口改用 file:// 加载（固定来源，数据不再丢）；本模块把散落在
   旧端口 origin 里的工作台数据找回来、合并进 file:// 存储：
     1. 扫描 userData/IndexedDB（0.20+ 的 WBStore 数据：http_127.0.0.1_<port>.indexeddb.leveldb）
        与 userData/Local Storage/leveldb 里出现过的 127.0.0.1:<port>（更早的 localStorage 数据）
     2. 每个端口临时起一个只回极简页的 http 服务 → 隐藏 BrowserWindow 读该 origin 的数据
        （IndexedDB pixel-classroom-store/kv + localStorage 全量）
     3. 合并（buildPlan，纯函数）：来源按修改时间旧→新排序；
          · ai-wb-chat-v1（对话）：按会话 id 合并，同 id 取消息更多的一份；不同会话都保留
          · 其它工作台键：新来源覆盖旧来源（旧→新）；若 file:// 里已有数据 → 只补缺不覆盖
     4. 用一个 file:// 临时页（与 index.html 同源）把结果原子写入
        IndexedDB pixel-classroom-store/kv（clear + put 同事务）并同步 localStorage 里的工作台键
     5. 已处理的端口记入 userData/legacy-migration.json，之后启动直接跳过
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');

const DB_NAME = 'pixel-classroom-store';
const KV = 'kv', META = 'meta';
const IDB_DIR_RE = /^http_127\.0\.0\.1_(\d+)\.indexeddb\.leveldb$/;
const PORT_MIN = 49152, PORT_MAX = 65535;   // 只认随机高位端口：避开桥接 8766–8772 / 本机 API 如 11434 / 8000
const BUDGET_MS = 8000;
const PER_ORIGIN_MS = 4500;

/* 工作台自己的键：ai-* / 多档案 / 档案前缀键 */
function isOurKey(k) {
  if (!k || typeof k !== 'string') return false;
  return k === '__wb_profiles_v1' || k === '__wb_profiles_active' || /^ai-[a-z0-9-]/i.test(k) || /^p:[^:]+:/.test(k);
}

/* ---------------- 纯函数：合并计划（可单测） ---------------- */
function parseChat(s) {
  if (!s) return null;
  try { const o = JSON.parse(s); return (o && Array.isArray(o.convs)) ? o : null; } catch (e) { return null; }
}
function convWeight(c) {
  try { return JSON.stringify((c && c.thread) || []).length + ((c && c.name) ? 50 : 0); } catch (e) { return 0; }
}
function mergeChat(baseStr, addStr) {
  const add = parseChat(addStr);
  if (!add) return baseStr || addStr || '';
  const base = parseChat(baseStr);
  if (!base) return addStr;
  const map = new Map();
  base.convs.forEach((c) => { if (c && c.id) map.set(String(c.id), c); else if (c) map.set('anon:' + map.size, c); });
  add.convs.forEach((c, i) => {
    if (!c || !c.id) return;
    const id = String(c.id);
    const ex = map.get(id);
    if (!ex) { map.set(id, c); return; }
    if (convWeight(c) > convWeight(ex)) map.set(id, c);
  });
  const out = {
    v: base.v || add.v || 3,
    convs: Array.from(map.values()).sort((a, b) => (Number(a && a.at) || 0) - (Number(b && b.at) || 0)),
    cur: base.cur || add.cur || '',
    last: base.last || add.last || ''
  };
  if (base.cur && !out.convs.some((c) => c && c.id === base.cur)) out.cur = (out.convs[0] && out.convs[0].id) || '';
  return JSON.stringify(out);
}

/* current: { ls:{}, kv:{} }（file:// 现状）；bundle: [{ port, kv:{...}, mtime }]（未排序也行，这里按 mtime 旧→新） */
function buildPlan(current, bundle) {
  const cur = {};
  const ls = (current && current.ls) || {};
  const kv = (current && current.kv) || {};
  Object.keys(ls).forEach((k) => { if (isOurKey(k) && ls[k] != null) cur[k] = String(ls[k]); });
  Object.keys(kv).forEach((k) => { if (isOurKey(k) && kv[k] != null) cur[k] = String(kv[k]); });   // kv 比 localStorage 新，后写覆盖
  const fresh = Object.keys(cur).length === 0;
  const out = Object.assign({}, cur);
  let chat = out['ai-wb-chat-v1'];
  const list = (bundle || []).filter((b) => b && b.kv).slice().sort((a, b) => (Number(a.mtime) || 0) - (Number(b.mtime) || 0));
  let changed = 0;
  list.forEach((item) => {
    const data = item.kv || {};
    Object.keys(data).forEach((k) => {
      if (!isOurKey(k)) return;
      const v = data[k];
      if (v == null || v === '') return;
      const sv = String(v);
      if (k === 'ai-wb-chat-v1') { chat = mergeChat(chat, sv); return; }
      if (fresh) { out[k] = sv; return; }
      if (out[k] == null || out[k] === '') out[k] = sv;   // 已有数据时只补缺，不覆盖现在在用的
    });
  });
  if (chat != null && chat !== '') out['ai-wb-chat-v1'] = chat;
  Object.keys(out).forEach((k) => { if (out[k] !== cur[k]) changed++; if (out[k] === cur[k]) delete out[k]; });
  // 返回完整最终值（不是 diff）：写回时要整体覆盖 kv
  const finalObj = Object.assign({}, cur, out);
  return { final: finalObj, changed, fresh, keys: Object.keys(finalObj).length, chatMerged: !!chat };
}

/* ---------------- 扫描旧来源 ---------------- */
function scanOrigins(userData) {
  const map = new Map();
  const idbDir = path.join(userData, 'IndexedDB');
  try {
    fs.readdirSync(idbDir).forEach((name) => {
      const m = IDB_DIR_RE.exec(name);
      if (!m) return;
      const port = Number(m[1]);
      if (!(port >= PORT_MIN && port <= PORT_MAX)) return;
      const full = path.join(idbDir, name);
      let mt = 0;
      try {
        fs.readdirSync(full).forEach((f) => {
          try { const s = fs.statSync(path.join(full, f)); if (s.isFile() && s.mtimeMs > mt) mt = s.mtimeMs; } catch (e) {}
        });
      } catch (e) {}
      map.set(port, { port: port, idb: true, mtime: mt });
    });
  } catch (e) {}
  try {
    const lsDir = path.join(userData, 'Local Storage', 'leveldb');
    fs.readdirSync(lsDir).forEach((f) => {
      let s = '';
      try {
        const st = fs.statSync(path.join(lsDir, f));
        if (!st.isFile() || st.size > 40 * 1024 * 1024) return;
        s = fs.readFileSync(path.join(lsDir, f)).toString('latin1');
      } catch (e) { return; }
      const re = /127\.0\.0\.1:(\d+)/g;
      let m;
      while ((m = re.exec(s))) {
        const port = Number(m[1]);
        if (!(port >= PORT_MIN && port <= PORT_MAX)) continue;
        if (map.has(port)) continue;
        map.set(port, { port: port, idb: false, mtime: 0 });
      }
    });
  } catch (e) {}
  return Array.from(map.values());
}

/* ---------------- 读取一个 http 旧 origin 的数据 ---------------- */
function readOriginScript(needIdb) {
  return '(function(){ return (async function(){' +
    'var out = { ls: {}, idb: null };' +
    'try { var L = window.localStorage; for (var i = 0; i < L.length; i++) { var k = L.key(i); if (!k) continue; var v = L.getItem(k); if (v != null) out.ls[k] = v; } } catch (e) {}' +
    (needIdb ? (
      'try { out.idb = await new Promise(function(resolve){' +
      '  var done = false; function fin(x){ if (!done) { done = true; resolve(x); } }' +
      '  var rq; try { rq = indexedDB.open("' + DB_NAME + '"); } catch (e) { return fin({}); }' +
      '  rq.onerror = function(){ fin({}); }; rq.onblocked = function(){ fin({}); };' +
      '  rq.onupgradeneeded = function(){ try { var d = rq.result; if (!d.objectStoreNames.contains("' + KV + '")) d.createObjectStore("' + KV + '"); if (!d.objectStoreNames.contains("' + META + '")) d.createObjectStore("' + META + '"); } catch (e) {} };' +
      '  rq.onsuccess = function(){ var db = rq.result; try {' +
      '    if (!db.objectStoreNames.contains("' + KV + '")) { db.close(); return fin({}); }' +
      '    var tx = db.transaction("' + KV + '", "readonly"); var st = tx.objectStore("' + KV + '");' +
      '    var ks = st.getAllKeys(), vs = st.getAll();' +
      '    tx.oncomplete = function(){ var o = {}; for (var i = 0; i < ks.result.length; i++) o[String(ks.result[i])] = vs.result[i]; db.close(); fin(o); };' +
      '    tx.onerror = function(){ try { db.close(); } catch (e) {} fin({}); };' +
      '  } catch (e) { try { db.close(); } catch (e2) {} fin({}); } };' +
      '  setTimeout(function(){ fin({}); }, 2000);' +
      '}); } catch (e) {}'
    ) : '') +
    'return JSON.stringify(out);' +
  '})(); })()';
}

function collectOrigin(port, needIdb, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false, win = null, timer = null;
    const srv = http.createServer((req, res) => {
      try {
        if (req.url && req.url.indexOf('/__wb_m') === 0) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('<!doctype html><meta charset="utf-8"><title>m</title><body></body>');
        } else { res.statusCode = 404; res.end(); }
      } catch (e) { try { res.statusCode = 500; res.end(); } catch (e2) {} }
    });
    const finish = (val, ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) {}
      try { srv.close(); } catch (e) {}
      resolve(ok ? val : null);
    };
    timer = setTimeout(() => finish(null, false), timeoutMs || PER_ORIGIN_MS);
    srv.on('error', () => finish(null, false));
    srv.listen(port, '127.0.0.1', async () => {
      try {
        const BW = require('electron').BrowserWindow;
        win = new BW({ show: false, width: 320, height: 200, skipTaskbar: true, focusable: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false } });
        win.webContents.on('render-process-gone', () => finish(null, false));
        await win.loadURL('http://127.0.0.1:' + port + '/__wb_m.html');
        const raw = await win.webContents.executeJavaScript(readOriginScript(!!needIdb), true);
        let data = null;
        try { data = JSON.parse(raw); } catch (e) {}
        finish(data, !!data);
      } catch (e) { finish(null, false); }
    });
  });
}

/* ---------------- 读写 file:// 存储（与 index.html 同源：任意 file:// 页面共享存储） ---------------- */
const READ_FILE_JS = '(function(){ return (async function(){' +
  'var ls = {};' +
  'try { var L = window.localStorage; for (var i = 0; i < L.length; i++) { var k = L.key(i); if (k) ls[k] = L.getItem(k); } } catch (e) {}' +
  'var kv = await new Promise(function(resolve){' +
  '  var done = false; function fin(x){ if (!done) { done = true; resolve(x); } }' +
  '  var rq; try { rq = indexedDB.open("' + DB_NAME + '", 1); } catch (e) { return fin({}); }' +
  '  rq.onupgradeneeded = function(){ try { var d = rq.result; if (!d.objectStoreNames.contains("' + KV + '")) d.createObjectStore("' + KV + '"); if (!d.objectStoreNames.contains("' + META + '")) d.createObjectStore("' + META + '"); } catch (e) {} };' +
  '  rq.onerror = function(){ fin({}); }; rq.onblocked = function(){ fin({}); };' +
  '  rq.onsuccess = function(){ var db = rq.result; try {' +
  '    var tx = db.transaction("' + KV + '", "readonly"); var st = tx.objectStore("' + KV + '");' +
  '    var ks = st.getAllKeys(), vs = st.getAll();' +
  '    tx.oncomplete = function(){ var o = {}; for (var i = 0; i < ks.result.length; i++) o[String(ks.result[i])] = vs.result[i]; db.close(); fin(o); };' +
  '    tx.onerror = function(){ try { db.close(); } catch (e) {} fin({}); };' +
  '  } catch (e) { try { db.close(); } catch (e2) {} fin({}); } };' +
  '  setTimeout(function(){ fin({}); }, 2500);' +
  '});' +
  'return JSON.stringify({ ls: ls, kv: kv });' +
'})(); })()';

const WRITE_FILE_JS = '(function(finalJson){ return (async function(){' +
  'var final = JSON.parse(finalJson);' +
  'function isOur(k){ return k === "__wb_profiles_v1" || k === "__wb_profiles_active" || /^ai-[a-z0-9-]/i.test(k) || /^p:[^:]+:/.test(k); }' +
  '/* 1) 先清掉 raw localStorage 里不在 final 里的工作台键（防 WBStore 首次迁移时用旧值覆盖 kv） */' +
  'try { var L = window.localStorage; var del = []; for (var i = 0; i < L.length; i++) { var k = L.key(i); if (k && isOur(k) && !Object.prototype.hasOwnProperty.call(final, k)) del.push(k); } del.forEach(function(k){ try { L.removeItem(k); } catch (e) {} }); } catch (e) {}' +
  '/* 2) IndexedDB 原子写：清空 kv 后整体写入 final */' +
  'var ok = await new Promise(function(resolve){' +
  '  var rq; try { rq = indexedDB.open("' + DB_NAME + '", 1); } catch (e) { return resolve(false); }' +
  '  rq.onupgradeneeded = function(){ try { var d = rq.result; if (!d.objectStoreNames.contains("' + KV + '")) d.createObjectStore("' + KV + '"); if (!d.objectStoreNames.contains("' + META + '")) d.createObjectStore("' + META + '"); } catch (e) {} };' +
  '  rq.onerror = function(){ resolve(false); }; rq.onblocked = function(){ resolve(false); };' +
  '  rq.onsuccess = function(){ var db = rq.result; try {' +
  '    var tx = db.transaction("' + KV + '", "readwrite"); var st = tx.objectStore("' + KV + '"); st.clear();' +
  '    Object.keys(final).forEach(function(k){ st.put(String(final[k]), k); });' +
  '    tx.oncomplete = function(){ try { db.close(); } catch (e) {} resolve(true); };' +
  '    tx.onerror = function(){ try { db.close(); } catch (e) {} resolve(false); };' +
  '    tx.onabort = function(){ try { db.close(); } catch (e) {} resolve(false); };' +
  '  } catch (e) { try { db.close(); } catch (e2) {} resolve(false); } };' +
  '});' +
  'if (!ok) return "ERR";' +
  '/* 3) 同步写回 localStorage（与 kv 保持一致） */' +
  'try { var L2 = window.localStorage; Object.keys(final).forEach(function(k){ try { L2.setItem(k, String(final[k])); } catch (e) {} }); } catch (e) {}' +
  'return "OK " + Object.keys(final).length;' +
'})(); })';

function openFilePage(userData) {
  return new Promise((resolve, reject) => {
    try {
      const file = path.join(userData, 'wb-file-store.html');
      fs.mkdirSync(userData, { recursive: true });
      fs.writeFileSync(file, '<!doctype html><meta charset="utf-8"><title>store</title><body></body>', 'utf8');
      const BW = require('electron').BrowserWindow;
      const win = new BW({ show: false, width: 300, height: 200, skipTaskbar: true, focusable: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false } });
      win.loadFile(file).then(() => resolve({ win: win, file: file })).catch((e) => { try { win.destroy(); } catch (e2) {} reject(e); });
    } catch (e) { reject(e); }
  });
}

async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      try { out[i] = await fn(items[i], i); } catch (e) { out[i] = null; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/* ---------------- 主入口 ---------------- */
async function migrateLegacyData(opts) {
  opts = opts || {};
  const userData = opts.userData;
  const log = typeof opts.log === 'function' ? opts.log : function () {};
  const stateFile = path.join(userData, 'legacy-migration.json');
  let state = { done: [] };
  try { const s = JSON.parse(fs.readFileSync(stateFile, 'utf8')); if (s && Array.isArray(s.done)) state = s; } catch (e) {}
  const done = new Set(state.done.map(String));
  const all = scanOrigins(userData);
  const todo = all.filter((o) => !done.has(String(o.port)));
  if (!todo.length) return { skipped: true, scanned: all.length, merged: 0 };
  log('[migrate] 发现旧来源 ' + todo.length + ' 个（共 ' + all.length + ' 个），开始读取…');

  const budget = Math.max(1000, Math.min(120000, Number(opts.budgetMs) || BUDGET_MS));
  const t0 = Date.now();
  const toRun = [];
  for (const o of todo) { if (Date.now() - t0 > budget) break; toRun.push(o); }
  const collected = await pool(toRun, 3, async (o) => {
    const data = await collectOrigin(o.port, o.idb, PER_ORIGIN_MS);
    if (!data) return { o: o, ok: false };
    const kv = {};
    try {
      if (data.idb && typeof data.idb === 'object') {
        Object.keys(data.idb).forEach((k) => { if (isOurKey(k)) kv[k] = String(data.idb[k]); });
      }
      if (data.ls && typeof data.ls === 'object') {
        Object.keys(data.ls).forEach((k) => { if (isOurKey(k) && kv[k] == null) kv[k] = String(data.ls[k]); });
      }
    } catch (e) {}
    return { o: o, ok: true, kv: kv };
  });

  const okItems = collected.filter((x) => x && x.ok);
  const failPorts = collected.filter((x) => x && !x.ok).map((x) => x.o.port);
  const markDone = (ports) => {
    ports.forEach((p) => done.add(String(p)));
    try { fs.writeFileSync(stateFile, JSON.stringify({ done: Array.from(done), at: Date.now() }, null, 1), 'utf8'); } catch (e) {}
  };

  const withData = okItems.filter((x) => Object.keys(x.kv || {}).length);
  if (withData.length) {
    let page = null;
    try {
      page = await openFilePage(userData);
      const curRaw = await page.win.webContents.executeJavaScript(READ_FILE_JS, true);
      let current = { ls: {}, kv: {} };
      try { current = JSON.parse(curRaw) || current; } catch (e) {}
      const bundle = withData.map((x) => ({ port: x.o.port, mtime: x.o.mtime, kv: x.kv }));
      const plan = buildPlan(current, bundle);
      if (plan.changed > 0) {
        const wr = await page.win.webContents.executeJavaScript(WRITE_FILE_JS + '(' + JSON.stringify(JSON.stringify(plan.final)) + ')', true);
        if (wr !== 'OK ' + plan.keys) throw new Error('写入 file:// 存储失败：' + wr);
        log('[migrate] 已合并 ' + plan.changed + ' 个键（来自 ' + bundle.length + ' 个旧来源，' + (plan.fresh ? '新环境' : '只补缺') + '）');
      } else {
        log('[migrate] 读取了 ' + bundle.length + ' 个旧来源，没有需要合并的新数据');
      }
      markDone(okItems.map((x) => x.o.port));
      return { skipped: false, scanned: all.length, origins: okItems.length, merged: plan.changed, keys: plan.keys, failed: failPorts };
    } catch (e) {
      log('[migrate] 失败：' + ((e && e.message) || e));
      return { skipped: false, scanned: all.length, origins: okItems.length, merged: 0, error: String((e && e.message) || e), failed: failPorts };
    } finally {
      try { if (page) { page.win.destroy(); try { fs.unlinkSync(page.file); } catch (e) {} } } catch (e) {}
    }
  }
  markDone(okItems.map((x) => x.o.port));
  return { skipped: false, scanned: all.length, origins: okItems.length, merged: 0, failed: failPorts };
}

module.exports = { scanOrigins, buildPlan, mergeChat, isOurKey, migrateLegacyData, _js: { READ_FILE_JS: READ_FILE_JS, WRITE_FILE_JS: WRITE_FILE_JS, readOriginScript: readOriginScript } };
