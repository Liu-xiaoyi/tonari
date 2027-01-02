/* =========================================================
   PluginHost —— 工作台插件内核（服务注入 / 可逆注册 / 热重载）
   三条主线：
     1. 一切能力通过 ctx 注册：commands / events / ui / jobs / config / storage / tools / workbench
     2. 依赖用 inject 声明：缺少服务 / 未知服务 → 拒绝启动并明确报错
     3. 注册即可逆：停用 / 卸载 / 热重载时整体撤销，不留残余
   单文件 bundle：.wbplug.js（头部 wb-plugin 注释里放 manifest JSON，后面是 JS 代码）
   存档：ai-wb-plugins-v1（插件列表）/ ai-wb-plugin-data-v1（插件私有数据）

   0.18 真沙箱：
     每个插件跑在独立的 <iframe sandbox="allow-scripts"> 里（不透明源，无 allow-same-origin）：
       - 碰不到页面 DOM / localStorage / IndexedDB / API Key / WBDESKTOP / Workbench 等宿主对象
       - 代码通过 CSP 限制：禁 eval / new Function，网络默认断（connect-src 'none'），
         声明了 net 权限才放行 http/https，且运行时仍禁止访问本机回环（127.0.0.1 / localhost）
       - 只能通过 postMessage RPC 使用 ctx 白名单能力（命令 / 工具 / 面板 / 事件 / 存储…）
     面板渲染在沙箱自己的文档里，宿主用「传送门」把沙箱 iframe 定位到右侧抽屉上方。
     静态扫描仍保留为第一道闸门（给作者清晰报错）。
   ========================================================= */
window.PluginHost = (function () {
  'use strict';

  const STORE_KEY = 'ai-wb-plugins-v1';
  const DATA_KEY = 'ai-wb-plugin-data-v1';
  const ID_RE = /^[a-z][a-z0-9-]{1,23}$/;
  const SERVICES = ['commands', 'events', 'ui', 'jobs', 'tools', 'llm', 'config', 'storage', 'workbench'];
  /* 0.15：开放 tools（M2）——插件可注册模型工具，Agent 自动学会调用；llm 预设留待后续 */
  const LIVE_SERVICES = ['commands', 'events', 'ui', 'jobs', 'tools', 'config', 'storage', 'workbench'];
  const SERVICE_DESC = {
    commands: '斜杠命令', events: '事件钩子', ui: '按钮 / 面板 / 样式', jobs: '定时任务',
    config: '配置项', storage: '私有存储', workbench: '工作台桥', tools: '模型工具', llm: '模型预设（后续开放）'
  };
  /* 内置 12 个工具的名字，插件工具不能重名 */
  const BUILTIN_TOOLS = ['list_dir', 'read_file', 'write_file', 'edit_file', 'delete_file', 'move_file', 'search_files', 'run_command', 'web_fetch', 'web_search', 'run_js', 'update_todos', 'snapshot_workspace', 'list_snapshots', 'rollback_snapshot', 'dispatch_subagent'];
  const PERMS = { net: '联网', storage: '存储', ui: '界面', tools: '工具' };
  const MAX_LOG = 80;
  const LOAD_TIMEOUT = 6000;
  const CMD_TIMEOUT = 8000;
  const TOOL_TIMEOUT = 20000;
  const EVENT_TIMEOUT = 2000;

  let db = { v: 1, items: [] };
  let data = {};
  let seq = 0;

  const running = Object.create(null);   /* id -> inst */
  const cmdTable = Object.create(null);  /* key(lower) -> { pluginId, key, def } */
  const toolTable = Object.create(null); /* name -> { pluginId, def } */
  const uiButtons = [];                  /* { pluginId, id, label, title, onClick } */
  const uiPanels = [];                   /* { pluginId, id, key, title } */
  const customPresets = [];              /* { pluginId, def } */
  const logs = [];                        /* { t, id, level, msg } */
  const changeFns = [];
  let booted = false;
  let frameLayer = null;
  let portal = null;                      /* { key, pid, mount, inst, raf } */

  /* ---------------- 小工具 ---------------- */
  function fmtArgs(args) {
    return Array.prototype.map.call(args, function (a) {
      if (typeof a === 'string') return a;
      if (a == null) return String(a);
      try { const s = JSON.stringify(a); return s.length > 240 ? s.slice(0, 240) + '…' : s; } catch (e) { return String(a); }
    }).join(' ');
  }
  function pushLog(id, level, msg) {
    const t = Date.now();
    logs.push({ t: t, id: String(id || ''), level: level || 'log', msg: String(msg == null ? '' : msg).slice(0, 600) });
    if (logs.length > MAX_LOG) logs.splice(0, logs.length - MAX_LOG);
  }
  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }
  function find(id) {
    for (let i = 0; i < db.items.length; i++) if (db.items[i].id === id) return db.items[i];
    return null;
  }
  function wbBridge() {
    const wb = window.Workbench;
    return wb && wb.bridge ? wb.bridge : null;
  }
  function wbState() {
    const b = wbBridge();
    try {
      return {
        input: b && b.getInput ? String(b.getInput() || '') : '',
        charId: b && b.charId ? String(b.charId() || '') : '',
        open: !!(b && b.isOpen && b.isOpen())
      };
    } catch (e) { return { input: '', charId: '', open: false }; }
  }
  function notify(reason) {
    changeFns.slice().forEach(function (fn) { try { fn(reason || ''); } catch (e) {} });
  }
  function cleanInject(arr) {
    const out = [];
    (Array.isArray(arr) ? arr : []).forEach(function (s) {
      s = String(s || '').trim();
      if (s && out.indexOf(s) < 0) out.push(s);
    });
    return out.filter(function (s) { return SERVICES.indexOf(s) >= 0; }).slice(0, 9);
  }
  function cleanPerms(arr) {
    const out = [];
    (Array.isArray(arr) ? arr : []).forEach(function (s) {
      s = String(s || '').trim();
      if (PERMS[s] && out.indexOf(s) < 0) out.push(s);
    });
    return out;
  }
  const CFG_TYPES = ['string', 'text', 'number', 'boolean', 'select'];
  function cleanSchema(sc) {
    const out = {};
    if (!sc || typeof sc !== 'object') return out;
    Object.keys(sc).slice(0, 12).forEach(function (k) {
      const key = String(k).replace(/[^\w.-]/g, '').slice(0, 24);
      const f = sc[k] || {};
      if (!key) return;
      const type = CFG_TYPES.indexOf(f.type) >= 0 ? f.type : 'string';
      const o = { type: type, label: String(f.label || key).slice(0, 20) };
      if (f.default !== undefined) o.default = f.default;
      if (type === 'select') o.options = (Array.isArray(f.options) ? f.options : []).map(function (x) { return String(x).slice(0, 24); }).slice(0, 12);
      if (f.placeholder) o.placeholder = String(f.placeholder).slice(0, 40);
      out[key] = o;
    });
    return out;
  }
  function schemaDefaults(sc) {
    const out = {};
    Object.keys(sc || {}).forEach(function (k) {
      const f = sc[k];
      if (f.default !== undefined) { out[k] = f.default; return; }
      out[k] = f.type === 'boolean' ? false : (f.type === 'number' ? 0 : (f.type === 'select' ? ((f.options || [])[0] || '') : ''));
    });
    return out;
  }
  function cleanConfig(sc, cfg) {
    const out = schemaDefaults(sc);
    if (cfg && typeof cfg === 'object') {
      Object.keys(sc || {}).forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(cfg, k)) return;
        const t = sc[k].type;
        let v = cfg[k];
        if (t === 'boolean') v = !!v;
        else if (t === 'number') { v = Number(v); if (!isFinite(v)) v = out[k]; }
        else if (t === 'select') { v = String(v); if ((sc[k].options || []).indexOf(v) < 0) v = out[k]; }
        else v = String(v == null ? '' : v).slice(0, 400);
        out[k] = v;
      });
    }
    return out;
  }
  function cleanMeta(m) {
    m = m && typeof m === 'object' ? m : {};
    return {
      name: String(m.name || m.id || '未命名插件').trim().slice(0, 20) || '未命名插件',
      version: String(m.version || '0.1.0').trim().slice(0, 12) || '0.1.0',
      author: String(m.author || '本机').trim().slice(0, 16) || '本机',
      desc: String(m.desc || '').trim().slice(0, 80),
      inject: cleanInject(m.inject),
      permissions: cleanPerms(m.permissions),
      configSchema: cleanSchema(m.configSchema || m.config)
    };
  }

  /* ---------------- 存取 ---------------- */
  function cleanItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || '').trim();
    if (!ID_RE.test(id)) return null;
    const meta = cleanMeta(raw);
    const item = {
      id: id,
      name: meta.name, version: meta.version, author: meta.author, desc: meta.desc,
      inject: meta.inject, permissions: meta.permissions, configSchema: meta.configSchema,
      config: cleanConfig(meta.configSchema, raw.config),
      code: String(raw.code == null ? '' : raw.code),
      enabled: !!raw.enabled,
      source: raw.source === 'builtin' ? 'builtin' : (raw.source === 'dir' ? 'dir' : 'studio'),
      at: Number(raw.at) || Date.now(),
      lastError: ''
    };
    if (raw.builtin === true) item.builtin = true;
    return item;
  }
  function loadDb() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (raw && Array.isArray(raw.items)) {
        const items = [];
        raw.items.forEach(function (r) {
          const it = cleanItem(r);
          if (!it) return;
          if (items.some(function (x) { return x.id === it.id; })) return;
          items.push(it);
        });
        db = { v: 1, items: items };
        return true;
      }
    } catch (e) {}
    return false;
  }
  function persist() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        v: 1,
        items: db.items.map(function (it) {
          const o = {
            id: it.id, name: it.name, version: it.version, author: it.author, desc: it.desc,
            inject: it.inject, permissions: it.permissions, configSchema: it.configSchema, config: it.config,
            code: it.code, enabled: !!it.enabled, source: it.source, at: it.at, lastError: it.lastError || ''
          };
          if (it.builtin) o.builtin = true;
          return o;
        })
      }));
      return true;
    } catch (e) { return false; }
  }
  function loadData() {
    try {
      const raw = JSON.parse(localStorage.getItem(DATA_KEY) || 'null');
      data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch (e) { data = {}; }
  }
  function saveData() {
    try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
  }

  /* ---------------- 第一道闸门：静态扫描 + 语法检查 ----------------
     沙箱已经是硬隔离（即使绕过这里也碰不到宿主）；扫描负责在装载前就把明显越权的代码拦住，
     给作者一个清晰的报错，而不是在沙箱里静默失败。 */
  function stripForScan(code) {
    let t = String(code || '');
    t = t.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1 ');
    t = t.replace(/`(?:\\[\s\S]|[^`\\])*`/g, '``');
    t = t.replace(/'(?:\\[\s\S]|[^'\\])*'/g, "''");
    t = t.replace(/"(?:\\[\s\S]|[^"\\])*"/g, '""');
    return t;
  }
  function scanCode(code, perms) {
    const raw = String(code || '');
    const t = stripForScan(raw);
    const hits = [];
    const add = function (x) { if (hits.indexOf(x) < 0) hits.push(x); };
    if (/ai-wb-api|ai-wb-chat|ai-wb-workspace|ai-wb-ui/i.test(raw)) add('本机存档 / API Key 存储键');
    const rules = [
      [/\b(localStorage|sessionStorage|indexedDB)\b/, '浏览器本机存储（localStorage / sessionStorage / indexedDB）'],
      [/\bdocument\s*\.\s*cookie\b/, 'document.cookie'],
      [/\b(defaultView|ownerDocument|contentWindow|__proto__|setPrototypeOf|getPrototypeOf|constructor)\b/, '原型 / DOM 逃逸接口'],
      [/\beval\b|\bnew\s+Function\b|\bFunction\s*\(/, '动态执行代码（eval / Function）'],
      [/\bimportScripts\b/, 'importScripts'],
      [/\b(WBDESKTOP|PluginHost|PluginStudio|Workbench|Workspace|Agent|Settings|LLM)\b/, '工作台内部对象'],
      [/\b(window|globalThis|self|top|parent|opener|frames)\b/, '浏览器全局对象（window 等）'],
      [/\b(XMLHttpRequest|WebSocket|EventSource|sendBeacon|Worker|SharedWorker)\b/, '直连网络 / 线程对象'],
      [/\brequire\s*\(|\bprocess\s*\.\s*(env|binding|mainModule|exit)\b|\bchrome\s*\.\s*(runtime|storage|tabs)\b/, '宿主对象']
    ];
    rules.forEach(function (r) { if (r[0].test(t)) add(r[1]); });
    if (/\bfetch\b/.test(t) && (!perms || perms.indexOf('net') < 0)) add('fetch（需在插件权限里声明「联网」）');
    return hits;
  }
  /* 把 ESM 写法兼容成函数体，返回转换后的源码；只做语法检查，不执行（执行在沙箱里） */
  function compile(code, perms) {
    const hits = scanCode(code, perms);
    if (hits.length) {
      throw new Error('安全策略拦截：插件代码访问了受限对象 / 接口——' + hits.join('、') +
        '。插件运行在隔离沙箱里，不能直接读本机存储、API Key、浏览器全局对象或工作台内部模块；请改用 ctx 提供的服务（ctx.storage / ctx.ui / ctx.workbench 等）；需要联网请在权限里勾「联网」，且不能访问本机回环地址。');
    }
    let src = String(code == null ? '' : code);
    /* 兼容常见 ESM 插件写法：export function apply / export const name / export default */
    src = src.replace(/^\s*export\s+default\s+/m, 'module.exports = ');
    src = src.replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, '');
    src = src.replace(/^\s*export\s*\{[^}]*\}\s*;?\s*$/gm, '');
    try {
      /* 仅构造不调用：不执行任何插件代码，只验证语法 */
      new Function('"use strict";\nreturn (function (module, exports, console, fetch, document) {\n' + src + '\n});');
    } catch (e) { throw new Error('语法错误：' + ((e && e.message) || e)); }
    return src;
  }

  /* ---------------- 沙箱运行时（在 iframe 内执行） ---------------- */
  const SANDBOX_CSS = [
    '*{box-sizing:border-box}',
    'html,body{margin:0;padding:0;height:100%;background:#111222;}',
    'body{font:12.5px/1.75 "Segoe UI",system-ui,-apple-system,"Microsoft YaHei",sans-serif;color:rgba(243,239,230,.86);}',
    '#root{height:100%;overflow:auto;padding:14px 14px 20px;}',
    'p{margin:0 0 8px;}',
    '.pl-err{background:rgba(255,90,90,.12);color:#ffb4a8;padding:8px 10px;border-radius:8px;}',
    '.plug-note{display:block;width:100%;min-height:260px;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#f3efe6;font-family:inherit;font-size:12.5px;line-height:1.7;resize:vertical;outline:none;}',
    '.plug-note::placeholder{color:rgba(243,239,230,.34);}',
    '.plug-note:focus{border-color:rgba(255,207,143,.45);box-shadow:0 0 0 3px rgba(255,207,143,.1);}',
    'input,textarea,select,button{font-family:inherit;color:inherit;font-size:12.5px;}',
    'input[type=text],input[type=number],textarea,select{padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#f3efe6;outline:none;max-width:100%;}',
    'input[type=text]:focus,textarea:focus,select:focus{border-color:rgba(255,207,143,.45);box-shadow:0 0 0 3px rgba(255,207,143,.1);}',
    'button{padding:6px 12px;border-radius:999px;border:1px solid rgba(255,207,143,.42);background:rgba(255,207,143,.18);color:#ffe2a8;cursor:pointer;}',
    'button:hover{background:rgba(255,207,143,.28);}',
    'a{color:#ffe2a8;}',
    'label{display:block;margin:0 0 8px;}'
  ].join('\n');

  const BOOT_SRC = [
    '(function () {',
    '  "use strict";',
    '  var TOKEN = "__WB_TOKEN__";',
    '  var CODE_B64 = "__WB_CODE__";',
    '  var PID = "__WB_PID__";',
    '  var INJECT = __WB_INJECT__;',
    '  var parentWin = window.parent;',
    '  function post(m) { m.__wb = TOKEN; try { parentWin.postMessage(m, "*"); } catch (e) {} }',
    '  function fmt(a) { var o = []; for (var i = 0; i < a.length; i++) { var x = a[i]; if (typeof x === "string") o.push(x); else if (x == null) o.push(String(x)); else { try { var s = JSON.stringify(x); o.push(s && s.length > 240 ? s.slice(0, 240) + "…" : String(s)); } catch (e) { o.push(String(x)); } } } return o.join(" ").slice(0, 600); }',
    '  function escHtml(s) { return String(s == null ? "" : s).replace(/[&<>]/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]; }); }',
    '  function b64utf8(b64) { var bin = atob(b64); var arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); return new TextDecoder("utf-8").decode(arr); }',
    '  var config = {}, store = {}, wbCache = { input: "", charId: "", open: false };',
    '  var handlers = {}, onCounts = {}, cmds = {}, tools = {}, btns = {}, panels = {};',
    '  var disposers = [], panelOff = null, started = false, btnSeq = 0, panelSeq = 0;',
    '  var root = document.getElementById("root");',
    '  function safeFetch(u, opts) {',
    '    var s = "";',
    '    try { s = String((u && u.url) ? u.url : u || ""); } catch (e) { s = ""; }',
    '    if (!/^https?:\\/\\//i.test(s)) return Promise.reject(new Error("插件 fetch 只支持 http / https 地址"));',
    '    if (/^https?:\\/\\/(127\\.0\\.0\\.1|localhost|\\[::1\\])(:\\d+)?/i.test(s)) return Promise.reject(new Error("插件不能访问本机地址（本地桥接等受保护接口）"));',
    '    return window.fetch(u, opts);',
    '  }',
    '  function mkConsole() {',
    '    function w(level) { return function () { post({ t: "log", level: level, msg: fmt(arguments) }); }; }',
    '    return { log: w("log"), info: w("log"), debug: w("log"), warn: w("warn"), error: w("error") };',
    '  }',
    '  function makeCtx() {',
    '    var ctx = {',
    '      id: PID, config: config,',
    '      log: function () { post({ t: "log", level: "log", msg: fmt(arguments) }); },',
    '      toast: function (m) { post({ t: "toast", msg: String(m == null ? "" : m).slice(0, 120) }); },',
    '      effect: function (fn) { if (typeof fn === "function") disposers.push(fn); return fn; },',
    '      on: function (name, fn) {',
    '        if (typeof fn !== "function") throw new Error("ctx.on 需要函数");',
    '        var n = String(name || "");',
    '        (handlers[n] = handlers[n] || []).push(fn);',
    '        onCounts[n] = (onCounts[n] || 0) + 1;',
    '        if (onCounts[n] === 1) post({ t: "on", name: n });',
    '        var off = function () {',
    '          var arr = handlers[n]; if (!arr) return;',
    '          var i = arr.indexOf(fn); if (i < 0) return;',
    '          arr.splice(i, 1);',
    '          onCounts[n] = Math.max(0, (onCounts[n] || 1) - 1);',
    '          if (!onCounts[n]) { delete handlers[n]; post({ t: "off", name: n }); }',
    '        };',
    '        disposers.push(off);',
    '        return off;',
    '      },',
    '      commands: {',
    '        register: function (def) {',
    '          if (!def || typeof def !== "object") throw new Error("commands.register 需要 { name, run }");',
    '          var nm = String(def.name || "").trim().replace(/^\\/+/, "");',
    '          if (!nm || /\\s/.test(nm) || nm.length > 20) throw new Error("命令名不合法（1–20 个字符、不含空格）");',
    '          var key = nm.toLowerCase();',
    '          if (cmds[key]) throw new Error("命令 /" + nm + " 重复注册");',
    '          cmds[key] = def;',
    '          post({ t: "cmd", name: nm, desc: String(def.desc || ""), usage: String(def.usage || "") });',
    '          var off = function () { if (cmds[key] === def) { delete cmds[key]; post({ t: "cmd-off", name: nm }); } };',
    '          disposers.push(off);',
    '          return off;',
    '        }',
    '      },',
    '      tools: {',
    '        register: function (def) {',
    '          if (INJECT.indexOf("tools") < 0) throw new Error("注册工具前请在插件的 inject 里声明 tools");',
    '          if (!def || !def.name) throw new Error("tools.register 需要 { name, desc, params, run }");',
    '          if (typeof def.run !== "function") throw new Error("tools.register 需要 run(args) 函数");',
    '          var nm = String(def.name).trim();',
    '          if (!/^[A-Za-z_][\\w-]{1,31}$/.test(nm)) throw new Error("工具名不合法（字母开头，2–32 位字母 / 数字 / 下划线，如 text_stats）");',
    '          tools[nm] = def;',
    '          var p = null;',
    '          try { p = def.params && typeof def.params === "object" ? JSON.parse(JSON.stringify(def.params)) : null; } catch (e) { p = null; }',
    '          post({ t: "tool", name: nm, desc: String(def.desc || ""), params: p });',
    '          var off = function () { if (tools[nm] === def) { delete tools[nm]; post({ t: "tool-off", name: nm }); } };',
    '          disposers.push(off);',
    '          return off;',
    '        }',
    '      },',
    '      llm: {',
    '        registerPreset: function (def) {',
    '          if (!def || !def.id) throw new Error("llm.registerPreset 需要 { id, label, baseUrl, model }");',
    '          var safe = { id: String(def.id), label: String(def.label || def.id), baseUrl: String(def.baseUrl || ""), model: String(def.model || "") };',
    '          post({ t: "preset", def: safe });',
    '          return function () { post({ t: "preset-off", id: safe.id }); };',
    '        }',
    '      },',
    '      jobs: {',
    '        every: function (ms, fn) {',
    '          if (typeof fn !== "function") throw new Error("jobs.every 需要函数");',
    '          ms = Math.max(20, Number(ms) || 1000);',
    '          var t = setInterval(function () { try { var r = fn(); if (r && r.then) r.catch(function (e) { post({ t: "log", level: "error", msg: String((e && e.message) || e) }); }); } catch (e) { post({ t: "log", level: "error", msg: String((e && e.message) || e) }); } }, ms);',
    '          var off = function () { clearInterval(t); };',
    '          disposers.push(off);',
    '          return off;',
    '        },',
    '        after: function (ms, fn) {',
    '          if (typeof fn !== "function") throw new Error("jobs.after 需要函数");',
    '          ms = Math.max(0, Number(ms) || 0);',
    '          var t = setTimeout(function () { try { var r = fn(); if (r && r.then) r.catch(function (e) { post({ t: "log", level: "error", msg: String((e && e.message) || e) }); }); } catch (e) { post({ t: "log", level: "error", msg: String((e && e.message) || e) }); } }, ms);',
    '          var off = function () { clearTimeout(t); };',
    '          disposers.push(off);',
    '          return off;',
    '        }',
    '      },',
    '      ui: {',
    '        openPanel: function (key) { post({ t: "open-panel", key: String(key || "") }); },',
    '        button: function (def) {',
    '          if (!def || !def.label) throw new Error("ui.button 需要 { label, onClick }");',
    '          var id = String(def.id || ("btn-" + (++btnSeq))).replace(/\\s+/g, "-").slice(0, 24);',
    '          if (btns[id]) throw new Error("按钮 id 重复：" + id);',
    '          btns[id] = def;',
    '          post({ t: "btn", id: id, label: String(def.label).slice(0, 6), title: String(def.title || "").slice(0, 90) });',
    '          var off = function () { if (btns[id] === def) { delete btns[id]; post({ t: "btn-off", id: id }); } };',
    '          disposers.push(off);',
    '          return off;',
    '        },',
    '        panel: function (def) {',
    '          if (!def || typeof def.render !== "function") throw new Error("ui.panel 需要 { title, render(el, ctx) }");',
    '          var id = String(def.id || ("panel-" + (++panelSeq))).replace(/\\s+/g, "-").slice(0, 24);',
    '          if (panels[id]) throw new Error("面板 id 重复：" + id);',
    '          panels[id] = def;',
    '          post({ t: "panel", id: id, title: String(def.title || "面板").slice(0, 14) });',
    '          var off = function () { if (panels[id] === def) { delete panels[id]; post({ t: "panel-off", id: id }); } };',
    '          disposers.push(off);',
    '          return off;',
    '        },',
    '        style: function (css) {',
    '          var el = document.createElement("style");',
    '          el.textContent = String(css || "");',
    '          document.head.appendChild(el);',
    '          var off = function () { try { el.remove(); } catch (e) {} };',
    '          disposers.push(off);',
    '          return off;',
    '        }',
    '      },',
    '      storage: {',
    '        get: function (k, d) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : d; },',
    '        set: function (k, v) { try { JSON.stringify(v); } catch (e) { throw new Error("storage.set 的值需要可序列化"); } store[String(k)] = v; post({ t: "store-set", k: String(k), v: v }); return true; },',
    '        remove: function (k) { delete store[String(k)]; post({ t: "store-remove", k: String(k) }); }',
    '      },',
    '      workbench: {',
    '        getInput: function () { return String(wbCache.input || ""); },',
    '        setInput: function (t) { post({ t: "wb", act: "setInput", text: String(t == null ? "" : t) }); },',
    '        appendInput: function (t) { post({ t: "wb", act: "appendInput", text: String(t == null ? "" : t) }); },',
    '        send: function (t) { post({ t: "wb", act: "send", text: String(t == null ? "" : t) }); },',
    '        steer: function (t) { post({ t: "wb", act: "steer", text: String(t == null ? "" : t) }); },',
    '        charId: function () { return String(wbCache.charId || ""); },',
    '        open: function () { post({ t: "wb", act: "open" }); },',
    '        isOpen: function () { return !!wbCache.open; }',
    '      }',
    '    };',
    '    ctx.events = { on: ctx.on };',
    '    return ctx;',
    '  }',
    '  var ctx = null;',
    '  function start(d) {',
    '    config = d.config || {};',
    '    store = d.storage || {};',
    '    if (d.wb) wbCache = d.wb;',
    '    ctx = makeCtx();',
    '    var src = b64utf8(CODE_B64);',
    '    var mod = { exports: {} };',
    '    window.__wbMod = mod;',
    '    window.__wbConsole = mkConsole();',
    '    window.__wbFetch = safeFetch;',
    '    var s = document.createElement("script");',
    '    s.textContent = \'"use strict";(function (module, exports, console, fetch, document) {\\n\' + src + \'\\n;window.__wbEntry = { name: (typeof name !== "undefined" ? name : undefined), apply: (typeof apply !== "undefined" ? apply : undefined) };\\n})(window.__wbMod, window.__wbMod.exports, window.__wbConsole, window.__wbFetch, document);\';',
    '    document.head.appendChild(s);',
    '    var ex = (mod.exports && (typeof mod.exports === "object" || typeof mod.exports === "function") && (mod.exports.apply || mod.exports.name)) ? mod.exports : (window.__wbEntry || {});',
    '    if (typeof ex.apply !== "function") throw new Error("插件需要 apply(ctx) 函数（函数形态或 module.exports = { apply }）");',
    '    var out = ex.apply(ctx);',
    '    if (out && typeof out.then === "function") return out.then(function () { post({ t: "applied" }); }, function (e) { post({ t: "fatal", error: "apply 出错：" + String((e && e.message) || e) }); });',
    '    post({ t: "applied" });',
    '    return null;',
    '  }',
    '  window.addEventListener("message", function (ev) {',
    '    var d = ev.data;',
    '    if (!d || typeof d !== "object" || d.__wb !== TOKEN) return;',
    '    if (d.wb) wbCache = d.wb;',
    '    if (d.t === "init") {',
    '      if (started) return;',
    '      started = true;',
    '      try { var pr = start(d); if (pr && pr.then) pr.then(null, function (e) { post({ t: "fatal", error: String((e && e.message) || e) }); }); }',
    '      catch (e) { post({ t: "fatal", error: String((e && e.message) || e) }); }',
    '      return;',
    '    }',
    '    if (d.t === "event") {',
    '      var arr = (handlers[d.name] || []).slice();',
    '      (function () {',
    '        var payload = d.payload;',
    '        return (async function () {',
    '          for (var i = 0; i < arr.length; i++) {',
    '            try { var r = arr[i](payload); if (r && typeof r.then === "function") await r; }',
    '            catch (e) { post({ t: "log", level: "error", msg: "[" + d.name + "] " + String((e && e.message) || e) }); }',
    '          }',
    '          if (d.rid) post({ t: "event-res", rid: d.rid, payload: payload });',
    '        })();',
    '      })();',
    '      return;',
    '    }',
    '    if (d.t === "cmd-run") {',
    '      (async function () {',
    '        var def = cmds[String(d.name || "").toLowerCase()];',
    '        if (!def || typeof def.run !== "function") { post({ t: "cmd-res", rid: d.rid, error: "命令没有 run 实现" }); return; }',
    '        var snap = d.api || {};',
    '        var api = {',
    '          args: String(d.args == null ? "" : d.args),',
    '          raw: "/" + (def.name || d.name) + (d.args ? " " + d.args : ""),',
    '          text: String(d.args == null ? "" : d.args),',
    '          toast: function (m) { post({ t: "toast", msg: String(m == null ? "" : m).slice(0, 120) }); },',
    '          send: function (t) { post({ t: "wb", act: "send", text: String(t == null ? "" : t) }); },',
    '          insert: function (t) { post({ t: "wb", act: "setInput", text: String(t == null ? "" : t) }); },',
    '          getInput: function () { return String(snap.input || ""); },',
    '          charId: function () { return String(snap.charId || ""); }',
    '        };',
    '        try {',
    '          var r = def.run(api.args, api);',
    '          if (r && typeof r.then === "function") r = await r;',
    '          post({ t: "cmd-res", rid: d.rid, value: (r === undefined ? null : r) });',
    '        } catch (e) { post({ t: "cmd-res", rid: d.rid, error: String((e && e.message) || e) }); }',
    '      })();',
    '      return;',
    '    }',
    '    if (d.t === "tool-run") {',
    '      (async function () {',
    '        var def = tools[String(d.name || "")];',
    '        if (!def || typeof def.run !== "function") { post({ t: "tool-res", rid: d.rid, error: "工具没有 run 实现" }); return; }',
    '        try {',
    '          var r = def.run(d.args && typeof d.args === "object" ? d.args : {});',
    '          if (r && typeof r.then === "function") r = await r;',
    '          post({ t: "tool-res", rid: d.rid, value: (r === undefined ? null : r) });',
    '        } catch (e) { post({ t: "tool-res", rid: d.rid, error: String((e && e.message) || e) }); }',
    '      })();',
    '      return;',
    '    }',
    '    if (d.t === "btn-click") {',
    '      var b = btns[String(d.id || "")];',
    '      if (b && typeof b.onClick === "function") {',
    '        try { var br = b.onClick(); if (br && br.then) br.catch(function (e) { post({ t: "toast", msg: "按钮出错：" + String((e && e.message) || e).slice(0, 100) }); }); }',
    '        catch (e) { post({ t: "toast", msg: "按钮出错：" + String((e && e.message) || e).slice(0, 100) }); }',
    '      }',
    '      return;',
    '    }',
    '    if (d.t === "panel-mount") {',
    '      var pdef = panels[String(d.id || "")];',
    '      if (panelOff) { try { panelOff(); } catch (e2) {} panelOff = null; }',
    '      root.innerHTML = "";',
    '      if (!pdef) { root.innerHTML = \'<p class="pl-err">找不到这个面板</p>\'; return; }',
    '      try {',
    '        var pret = pdef.render(root, ctx);',
    '        if (typeof pret === "function") panelOff = pret;',
    '      } catch (e) {',
    '        var msg = String((e && e.message) || e);',
    '        root.innerHTML = \'<p class="pl-err">面板渲染出错：\' + escHtml(msg) + "</p>";',
    '        post({ t: "log", level: "error", msg: "面板渲染出错：" + msg });',
    '      }',
    '      return;',
    '    }',
    '    if (d.t === "panel-unmount") {',
    '      if (panelOff) { try { panelOff(); } catch (e3) {} panelOff = null; }',
    '      root.innerHTML = "";',
    '      return;',
    '    }',
    '    if (d.t === "wb-state") { if (d.state) wbCache = d.state; return; }',
    '    if (d.t === "dispose") {',
    '      for (var i = disposers.length - 1; i >= 0; i--) { try { disposers[i](); } catch (e4) {} }',
    '      disposers.length = 0;',
    '      handlers = {}; onCounts = {}; cmds = {}; tools = {}; btns = {}; panels = {};',
    '      return;',
    '    }',
    '  });',
    '  post({ t: "hello" });',
    '})();'
  ].join('\n');

  function b64utf8(s) {
    try { return btoa(unescape(encodeURIComponent(String(s == null ? '' : s)))); } catch (e) { return ''; }
  }
  function jsonForScript(v) {
    return JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  }
  function buildSandboxHtml(item, token, src) {
    const net = (item.permissions || []).indexOf('net') >= 0;
    const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:" +
      (net ? ' https: http:' : '') + "; font-src data:; media-src data: blob:" +
      "; connect-src " + (net ? 'https: http:' : "'none'") + "; form-action 'none'; base-uri 'none'";
    const boot = BOOT_SRC
      .split('__WB_TOKEN__').join(jsonForScript(token).slice(1, -1))
      .split('__WB_CODE__').join(b64utf8(src))
      .split('__WB_PID__').join(jsonForScript(item.id).slice(1, -1))
      .split('__WB_INJECT__').join(jsonForScript(Array.isArray(item.inject) ? item.inject : []));
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
      csp.replace(/"/g, '&quot;') + '"><style>' + SANDBOX_CSS + '</style></head><body><div id="root"></div><scr' + 'ipt>' +
      boot + '</scr' + 'ipt></body></html>';
  }

  /* ---------------- 宿主侧：沙箱消息与 RPC ---------------- */
  function ensureLayer() {
    if (frameLayer && frameLayer.parentNode) return frameLayer;
    frameLayer = document.getElementById('plugFrameLayer');
    if (!frameLayer) {
      frameLayer = document.createElement('div');
      frameLayer.id = 'plugFrameLayer';
      document.body.appendChild(frameLayer);
    }
    return frameLayer;
  }
  function post(inst, msg) {
    try {
      if (inst && inst.frame && inst.frame.contentWindow) {
        msg.__wb = inst.token;
        inst.frame.contentWindow.postMessage(msg, '*');
        return true;
      }
    } catch (e) {}
    return false;
  }
  function rpc(inst, msg, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!inst || inst.dead) { reject(new Error('插件未运行')); return; }
      const rid = 'r' + (++seq);
      const timer = setTimeout(function () {
        if (inst.pending[rid]) delete inst.pending[rid];
        reject(new Error('插件响应超时'));
      }, timeoutMs || CMD_TIMEOUT);
      inst.pending[rid] = {
        timer: timer,
        resolve: function (data) { clearTimeout(timer); resolve(data); }
      };
      msg.t = msg.t;
      post(inst, Object.assign({ rid: rid }, msg));
    });
  }
  function settle(inst, rid, data) {
    const p = inst.pending[rid];
    if (!p) return;
    delete inst.pending[rid];
    clearTimeout(p.timer);
    p.resolve(data);
  }
  function instBySource(src) {
    const ids = Object.keys(running);
    for (let i = 0; i < ids.length; i++) {
      const inst = running[ids[i]];
      if (inst && inst.frame && inst.frame.contentWindow === src) return inst;
    }
    return null;
  }
  function removeRegs(pid) {
    Object.keys(cmdTable).forEach(function (k) { if (cmdTable[k].pluginId === pid) delete cmdTable[k]; });
    Object.keys(toolTable).forEach(function (k) { if (toolTable[k].pluginId === pid) delete toolTable[k]; });
    for (let i = uiButtons.length - 1; i >= 0; i--) if (uiButtons[i].pluginId === pid) uiButtons.splice(i, 1);
    for (let i = uiPanels.length - 1; i >= 0; i--) {
      if (uiPanels[i].pluginId === pid) {
        const p = uiPanels[i];
        uiPanels.splice(i, 1);
        if (portal && portal.key === p.key) { clearInterval(portal.raf); portal = null; }
      }
    }
    for (let i = customPresets.length - 1; i >= 0; i--) if (customPresets[i].pluginId === pid) customPresets.splice(i, 1);
  }
  function cleanupInst(inst) {
    Object.keys(inst.pending).forEach(function (k) {
      const p = inst.pending[k];
      clearTimeout(p.timer);
      try { p.resolve({ error: '插件已停止' }); } catch (e) {}
    });
    inst.pending = {};
    if (running[inst.id] === inst) delete running[inst.id];
    removeRegs(inst.id);
    const wrap = inst.wrap;
    setTimeout(function () { try { if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap); } catch (e) {} }, 40);
  }
  function failInst(inst, err) {
    if (!inst || inst.dead) return;
    inst.dead = true;
    if (inst.timer) clearTimeout(inst.timer);
    cleanupInst(inst);
    if (inst.rejectReady && !inst.readySettled) { inst.readySettled = true; inst.rejectReady(err); }
  }

  function regCmd(inst, d) {
    const nm = String(d.name || '').trim().replace(/^\/+/, '');
    if (!nm || /\s/.test(nm) || nm.length > 20) { inst.regErrors.push('命令名不合法（1–20 个字符、不含空格）'); return; }
    const key = nm.toLowerCase();
    if (cmdTable[key]) { inst.regErrors.push('命令 /' + nm + ' 已被插件「' + cmdTable[key].pluginId + '」占用'); return; }
    const rec = {
      pluginId: inst.id, key: key,
      def: {
        name: nm, desc: String(d.desc || '').slice(0, 80), usage: String(d.usage || '').slice(0, 60),
        run: function (args, api) {
          const snap = api && api.snap ? api.snap : wbState();
          return rpc(inst, { t: 'cmd-run', name: key, args: String(args == null ? '' : args), api: { input: snap.input || '', charId: snap.charId || '' } }, CMD_TIMEOUT)
            .then(function (res) {
              if (!res) return null;
              if (res.error) throw new Error(res.error);
              return res.value;
            });
        }
      }
    };
    cmdTable[key] = rec;
    notify('commands');
  }
  function regTool(inst, d) {
    if ((inst.item.inject || []).indexOf('tools') < 0) { inst.regErrors.push('注册工具前请在插件的 inject 里声明 tools'); return; }
    const nm = String(d.name || '').trim();
    if (!/^[A-Za-z_][\w-]{1,31}$/.test(nm)) { inst.regErrors.push('工具名不合法（字母开头，2–32 位字母 / 数字 / 下划线，如 text_stats）'); return; }
    if (BUILTIN_TOOLS.indexOf(nm) >= 0) { inst.regErrors.push('工具名与内置工具重名：' + nm); return; }
    if (toolTable[nm]) { inst.regErrors.push('工具 ' + nm + ' 已被插件「' + toolTable[nm].pluginId + '」占用'); return; }
    const rawP = (d.params && typeof d.params === 'object') ? d.params : null;
    let params = { type: 'object', properties: {}, required: [] };
    if (rawP) {
      let js = '';
      try { js = JSON.stringify(rawP); } catch (e) { js = ''; }
      if (js && js.length <= 12000) {
        params = {
          type: 'object',
          properties: (rawP.properties && typeof rawP.properties === 'object') ? rawP.properties : {},
          required: Array.isArray(rawP.required) ? rawP.required.map(String) : []
        };
      }
    }
    const rec = {
      pluginId: inst.id,
      def: {
        name: nm, desc: String(d.desc || '').slice(0, 240), params: params,
        run: function (args) {
          return rpc(inst, { t: 'tool-run', name: nm, args: (args && typeof args === 'object') ? args : {} }, TOOL_TIMEOUT)
            .then(function (res) {
              if (!res) return null;
              if (res.error) throw new Error(res.error);
              return res.value;
            });
        }
      }
    };
    toolTable[nm] = rec;
    notify('tools');
  }
  function regBtn(inst, d) {
    const id = String(d.id || '').replace(/[^\w-]/g, '').slice(0, 24);
    if (!id) { inst.regErrors.push('按钮 id 不合法'); return; }
    if (uiButtons.some(function (b) { return b.pluginId === inst.id && b.id === id; })) { inst.regErrors.push('按钮 id 重复：' + id); return; }
    uiButtons.push({
      pluginId: inst.id, id: id, label: String(d.label || '🔌').slice(0, 6), title: String(d.title || '').slice(0, 90),
      onClick: function () { post(inst, { t: 'btn-click', id: id }); }
    });
    notify('ui');
  }
  function regPanel(inst, d) {
    const id = String(d.id || '').replace(/[^\w-]/g, '').slice(0, 24);
    if (!id) { inst.regErrors.push('面板 id 不合法'); return; }
    if (uiPanels.some(function (p) { return p.pluginId === inst.id && p.id === id; })) { inst.regErrors.push('面板 id 重复：' + id); return; }
    uiPanels.push({ pluginId: inst.id, id: id, key: inst.id + ':' + id, title: String(d.title || '面板').slice(0, 14) });
    notify('ui');
  }
  function offItem(list, inst, match) {
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i];
      if (it.pluginId === inst.id && match(it)) {
        list.splice(i, 1);
        if (list === uiPanels && portal && portal.key === it.key) { clearInterval(portal.raf); portal = null; }
        notify(list === uiButtons || list === uiPanels ? 'ui' : (list === customPresets ? 'llm' : 'saved'));
        return;
      }
    }
  }
  function handleMsg(inst, d) {
    const t = d.t;
    if (t === 'hello') {
      if (inst.inited) return;
      inst.inited = true;
      post(inst, {
        t: 'init',
        config: cleanConfig(inst.item.configSchema, inst.item.config),
        storage: Object.assign({}, data[inst.id] || {}),
        wb: wbState(),
        inject: Array.isArray(inst.item.inject) ? inst.item.inject.slice() : []
      });
      return;
    }
    if (t === 'applied') {
      if (inst.dead || inst.ready) return;
      if (inst.regErrors.length) { failInst(inst, new Error(inst.regErrors[0])); return; }
      clearTimeout(inst.timer);
      inst.ready = true;
      inst.readySettled = true;
      if (inst.resolveReady) inst.resolveReady(true);
      pushLog(inst.id, 'ok', 'loaded · ' + inst.item.name + ' v' + inst.item.version + '（沙箱 · ' + (Date.now() - inst.startedAt) + 'ms）');
      if (inst.events['app/ready']) post(inst, { t: 'event', name: 'app/ready', payload: {}, wb: wbState() });
      notify('load');
      return;
    }
    if (t === 'fatal') { failInst(inst, new Error(String(d.error || '插件加载失败'))); return; }
    if (t === 'log') { pushLog(inst.id, d.level || 'log', d.msg); return; }
    if (t === 'toast') { toast(String(d.msg || '').slice(0, 120)); return; }
    if (t === 'cmd') { regCmd(inst, d); return; }
    if (t === 'cmd-off') {
      const key = String(d.name || '').toLowerCase();
      if (cmdTable[key] && cmdTable[key].pluginId === inst.id) { delete cmdTable[key]; notify('commands'); }
      return;
    }
    if (t === 'tool') { regTool(inst, d); return; }
    if (t === 'tool-off') {
      const nm = String(d.name || '');
      if (toolTable[nm] && toolTable[nm].pluginId === inst.id) { delete toolTable[nm]; notify('tools'); }
      return;
    }
    if (t === 'btn') { regBtn(inst, d); return; }
    if (t === 'btn-off') { const id = String(d.id || ''); offItem(uiButtons, inst, function (b) { return b.id === id; }); return; }
    if (t === 'panel') { regPanel(inst, d); return; }
    if (t === 'panel-off') { const id = String(d.id || ''); offItem(uiPanels, inst, function (p) { return p.id === id; }); return; }
    if (t === 'preset') {
      const def = d.def || {};
      customPresets.push({ pluginId: inst.id, def: { id: String(def.id || ''), label: String(def.label || def.id || ''), baseUrl: String(def.baseUrl || ''), model: String(def.model || '') } });
      notify('llm');
      return;
    }
    if (t === 'preset-off') { const id = String(d.id || ''); offItem(customPresets, inst, function (p) { return p.def.id === id; }); return; }
    if (t === 'on') {
      const n = String(d.name || '').slice(0, 60);
      if (n) inst.events[n] = true;
      return;
    }
    if (t === 'off') {
      const n = String(d.name || '').slice(0, 60);
      if (n) delete inst.events[n];
      return;
    }
    if (t === 'store-set') {
      const k = String(d.k || '').slice(0, 80);
      if (!k) return;
      data[inst.id] = data[inst.id] || {};
      data[inst.id][k] = d.v;
      if (!saveData()) { toast('插件数据保存失败：本机存储已满'); post(inst, { t: 'toast', msg: '数据保存失败：本机存储已满' }); }
      return;
    }
    if (t === 'store-remove') {
      const k = String(d.k || '').slice(0, 80);
      if (data[inst.id]) { delete data[inst.id][k]; saveData(); }
      return;
    }
    if (t === 'open-panel') {
      const key = String(d.key || '').slice(0, 80);
      try { if (window.PluginStudio && window.PluginStudio.openPanel) window.PluginStudio.openPanel(key); } catch (e) {}
      return;
    }
    if (t === 'wb') {
      const b = wbBridge();
      if (!b) return;
      const act = String(d.act || '');
      const text = String(d.text == null ? '' : d.text);
      try {
        if (act === 'send' && b.sendText) b.sendText(text);
        else if (act === 'steer' && b.steerText) b.steerText(text);
        else if (act === 'setInput' && b.setInput) b.setInput(text);
        else if (act === 'appendInput' && b.appendInput) b.appendInput(text);
        else if (act === 'open' && b.open) b.open();
      } catch (e) {}
      return;
    }
    if (t === 'cmd-res' || t === 'tool-res' || t === 'event-res') { settle(inst, d.rid, d); return; }
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('message', function (ev) {
      const d = ev.data;
      if (!d || typeof d !== 'object' || typeof d.__wb !== 'string') return;
      const inst = instBySource(ev.source);
      if (!inst || d.__wb !== inst.token || inst.dead) return;
      handleMsg(inst, d);
    });
    window.addEventListener('resize', function () { if (portal) syncPortal(); });
  }

  /* ---------------- 面板传送门：把沙箱 iframe 定位到右侧抽屉的内容区 ---------------- */
  function clearWrapPos(wrap) {
    if (!wrap) return;
    wrap.style.left = ''; wrap.style.top = ''; wrap.style.width = ''; wrap.style.height = '';
  }
  function syncPortal() {
    if (!portal) return;
    const mount = portal.mount;
    if (!mount || !mount.isConnected) { unmountPanel(); return; }
    const hostEl = portal.hostEl && portal.hostEl.isConnected ? portal.hostEl : mount;
    const r = hostEl.getBoundingClientRect();
    const st = portal.inst.wrap.style;
    st.left = Math.round(r.left) + 'px';
    st.top = Math.round(r.top) + 'px';
    st.width = Math.max(20, Math.round(r.width)) + 'px';
    st.height = Math.max(20, Math.round(r.height)) + 'px';
  }
  function mountPanel(key, mountEl) {
    unmountPanel();
    const p = uiPanels.filter(function (x) { return x.key === key; })[0];
    if (!p) { if (mountEl) mountEl.innerHTML = '<p class="pl-err">找不到这个面板（插件可能已停用）</p>'; return false; }
    const inst = running[p.pluginId];
    if (!inst || !inst.ready || inst.dead) { if (mountEl) mountEl.innerHTML = '<p class="pl-err">插件还没就绪或已停止，无法显示面板</p>'; return false; }
    const hostEl = (mountEl && mountEl.closest && mountEl.closest('.plug-dock-body')) || mountEl;
    portal = { key: key, pid: p.pluginId, mount: mountEl, hostEl: hostEl, inst: inst, raf: 0 };
    inst.wrap.classList.add('on');
    syncPortal();
    portal.raf = setInterval(syncPortal, 80);
    post(inst, { t: 'panel-mount', id: p.id, wb: wbState() });
    return true;
  }
  function unmountPanel() {
    if (!portal) return;
    const p = portal;
    portal = null;
    clearInterval(p.raf);
    post(p.inst, { t: 'panel-unmount' });
    p.inst.wrap.classList.remove('on');
    clearWrapPos(p.inst.wrap);
  }

  /* ---------------- 载入 / 卸载 ---------------- */
  async function loadInstance(item) {
    if (running[item.id]) unloadInstance(item.id);
    const inj = Array.isArray(item.inject) ? item.inject : [];
    inj.forEach(function (s) {
      if (LIVE_SERVICES.indexOf(s) >= 0) return;
      if (SERVICES.indexOf(s) >= 0) throw new Error('服务「' + s + '」（' + (SERVICE_DESC[s] || s) + '）本版尚未开放');
      throw new Error('未知服务：' + s + '（可用：' + LIVE_SERVICES.join(' / ') + '）');
    });
    const src = compile(item.code, item.permissions || []);
    const token = 't' + Date.now().toString(36) + (++seq).toString(36) + Math.random().toString(36).slice(2, 8);
    ensureLayer();
    const wrap = document.createElement('div');
    wrap.className = 'plug-frame-wrap';
    wrap.dataset.plugin = item.id;
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('title', '插件沙箱：' + item.name);
    frame.srcdoc = buildSandboxHtml(item, token, src);
    const inst = {
      id: item.id, token: token, frame: frame, wrap: wrap, item: item,
      ready: false, dead: false, inited: false, readySettled: false,
      events: Object.create(null), pending: Object.create(null), regErrors: [],
      startedAt: Date.now(), timer: null, resolveReady: null, rejectReady: null
    };
    running[item.id] = inst;
    wrap.appendChild(frame);
    frameLayer.appendChild(wrap);
    return new Promise(function (resolve, reject) {
      inst.resolveReady = resolve;
      inst.rejectReady = reject;
      inst.timer = setTimeout(function () {
        if (inst.dead || inst.ready) return;
        failInst(inst, new Error('插件加载超时（' + (LOAD_TIMEOUT / 1000) + ' 秒内没有响应；检查是否有死循环或 apply 卡住）'));
      }, LOAD_TIMEOUT);
    });
  }
  function unloadInstance(id) {
    const inst = running[id];
    if (!inst) return false;
    inst.dead = true;
    if (inst.timer) clearTimeout(inst.timer);
    post(inst, { t: 'dispose' });
    cleanupInst(inst);
    if (inst.rejectReady && !inst.readySettled) {
      inst.readySettled = true;
      try { inst.rejectReady(new Error('插件已停止')); } catch (e) {}
    }
    pushLog(id, 'log', 'unloaded');
    notify('unload');
    return true;
  }

  /* ---------------- 命令 ---------------- */
  function commandList() {
    return Object.keys(cmdTable).map(function (k) {
      const r = cmdTable[k];
      return { key: k, name: r.def.name, desc: r.def.desc, usage: r.def.usage, pluginId: r.pluginId };
    }).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
  }
  function parseCommand(text) {
    const m = /^\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(String(text || '').trim());
    if (!m) return null;
    const key = m[1].toLowerCase();
    if (!cmdTable[key]) return null;
    return { rec: cmdTable[key], key: key, name: m[1], args: (m[2] || '').trim() };
  }
  function commandResult(raw) {
    if (raw == null) return { action: 'none' };
    if (typeof raw === 'string') return { action: 'send', text: raw };
    if (typeof raw === 'object') {
      if (raw.send != null) return { action: 'send', text: String(raw.send) };
      if (raw.insert != null) return { action: 'insert', text: String(raw.insert) };
      if (raw.toast != null) return { action: 'toast', text: String(raw.toast) };
    }
    return { action: 'none' };
  }
  function makeCmdApi(pc) {
    return {
      args: pc.args,
      raw: '/' + pc.name + (pc.args ? ' ' + pc.args : ''),
      text: pc.args,
      snap: wbState(),
      toast: function (m) { toast(String(m == null ? '' : m).slice(0, 120)); },
      send: function (t) { const b = wbBridge(); if (b && b.sendText) b.sendText(String(t == null ? '' : t)); },
      insert: function (t) { const b = wbBridge(); if (b && b.setInput) b.setInput(String(t == null ? '' : t)); },
      getInput: function () { const b = wbBridge(); return b ? String(b.getInput() || '') : ''; },
      charId: function () { const b = wbBridge(); return b ? String(b.charId() || '') : ''; }
    };
  }
  /* 输入框里是已注册命令（/name 参数）→ 执行并返回 { action, text }；
     沙箱内执行是异步的：返回 Promise<{action,text}>；不是命令返回 null */
  function tryCommand(text) {
    const pc = parseCommand(text);
    if (!pc) return null;
    const rec = pc.rec;
    if (typeof rec.def.run !== 'function') return { action: 'toast', text: '命令 /' + rec.def.name + ' 没有 run 实现' };
    let out;
    try { out = rec.def.run(pc.args, makeCmdApi(pc)); }
    catch (e) {
      const msg = (e && e.message) || String(e);
      pushLog(rec.pluginId, 'error', '命令 /' + rec.def.name + ' 出错：' + msg);
      return { action: 'toast', text: '命令出错：' + msg };
    }
    if (out && typeof out.then === 'function') {
      return out.then(function (r) { return commandResult(r); }, function (e) {
        const msg = (e && e.message) || String(e);
        pushLog(rec.pluginId, 'error', '命令 /' + rec.def.name + ' 出错：' + msg);
        toast('命令出错：' + msg);
        return { action: 'toast', text: '命令出错：' + msg };
      });
    }
    return commandResult(out);
  }

  /* ---------------- 插件工具（Agent 调用） ---------------- */
  function toolList() {
    return Object.keys(toolTable).map(function (nm) {
      const r = toolTable[nm];
      return { name: nm, desc: r.def.desc, pluginId: r.pluginId, params: r.def.params };
    });
  }
  function isTool(name) { return !!toolTable[String(name || '')]; }
  function runTool(name, args) {
    const rec = toolTable[String(name || '')];
    if (!rec) return Promise.resolve({ ok: false, summary: '未知插件工具', text: '错误：没有名为 ' + name + ' 的插件工具' });
    const a = (args && typeof args === 'object') ? args : {};
    const out = rec.def.run(a);
    const norm = function (v) {
      if (v == null) return { ok: true, summary: '完成', text: '（没有输出）' };
      if (typeof v === 'string') return { ok: true, summary: v.replace(/\s+/g, ' ').slice(0, 60) || '完成', text: v };
      if (typeof v === 'object') {
        const ok = v.ok !== false;
        const text = (v.text != null) ? String(v.text) : ((typeof v.result === 'string') ? v.result : JSON.stringify(v.result !== undefined ? v.result : v));
        const o = { ok: ok, summary: String(v.summary || (ok ? '完成' : '失败')), text: text };
        if (v.path) o.path = String(v.path);
        return o;
      }
      return { ok: true, summary: '完成', text: String(v) };
    };
    if (out && typeof out.then === 'function') {
      return Promise.resolve(out).then(norm, function (e) {
        const msg = (e && e.message) || String(e);
        pushLog(rec.pluginId, 'error', '工具 ' + name + ' 出错：' + msg);
        return { ok: false, summary: '插件工具出错', text: '错误：' + msg };
      });
    }
    return Promise.resolve(norm(out));
  }

  /* ---------------- 事件 ---------------- */
  function subscribers(name) {
    const out = [];
    Object.keys(running).forEach(function (id) {
      const inst = running[id];
      if (inst && inst.ready && !inst.dead && inst.events[name]) out.push(inst);
    });
    return out;
  }
  function hasHandlers(name) { return subscribers(name).length > 0; }
  /* 同步签名保留（不等待插件处理完成）；需要拿到改写后的 payload 用 emitAsync */
  function emit(name, payload) {
    const subs = subscribers(name);
    if (!subs.length) return payload;
    const wb = wbState();
    subs.forEach(function (inst) { post(inst, { t: 'event', name: name, payload: payload, wb: wb }); });
    return payload;
  }
  function emitAsync(name, payload) {
    const subs = subscribers(name);
    if (!subs.length) return payload; /* 没有订阅者：保留同步返回，调用方可直接判断 */
    return (async function () {
      let cur = payload;
      for (let i = 0; i < subs.length; i++) {
        const inst = subs[i];
        const rid = 'e' + (++seq);
        const res = await new Promise(function (resolve) {
          const timer = setTimeout(function () { delete inst.pending[rid]; resolve(null); }, EVENT_TIMEOUT);
          inst.pending[rid] = {
            timer: timer,
            resolve: function (data) { clearTimeout(timer); resolve(data || null); }
          };
          post(inst, { t: 'event', name: name, payload: cur, rid: rid, wb: wbState() });
        });
        if (res && res.payload != null && typeof res.payload === 'object') cur = res.payload;
      }
      return cur;
    })();
  }

  /* ---------------- 管理操作 ---------------- */
  function list() {
    return db.items.map(function (it) {
      return Object.assign({}, it, { running: !!running[it.id], inject: it.inject.slice(), permissions: it.permissions.slice() });
    });
  }
  function itemPublic(it) { return it ? Object.assign({}, it, { running: !!running[it.id] }) : null; }

  async function enable(id) {
    const item = find(id);
    if (!item) return { ok: false, error: '找不到插件：' + id };
    if (running[id]) {
      if (running[id].ready) return { ok: true, already: true };
      try { await new Promise(function (res, rej) { const inst = running[id]; if (!inst) return res(true); inst.resolveReady = function (v) { res(v); }; inst.rejectReady = function (e) { rej(e); }; }); return { ok: true }; } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
    }
    try { await loadInstance(item); }
    catch (e) {
      const msg = (e && e.message) || String(e);
      item.lastError = msg;
      pushLog(id, 'error', '启用失败：' + msg);
      persist();
      notify('error');
      return { ok: false, error: msg };
    }
    item.enabled = true;
    item.lastError = '';
    if (!persist()) {
      item.enabled = false;
      unloadInstance(id);
      return { ok: false, error: '本机存储已满，没能保存启用状态' };
    }
    notify('enable');
    return { ok: true };
  }
  function disable(id) {
    const item = find(id);
    if (!item) return { ok: false, error: '找不到插件：' + id };
    unloadInstance(id);
    item.enabled = false;
    item.lastError = '';
    persist();
    notify('disable');
    return { ok: true };
  }

  function snapshot(it) {
    return {
      id: it.id, name: it.name, version: it.version, author: it.author, desc: it.desc,
      inject: it.inject.slice(), permissions: it.permissions.slice(), configSchema: cleanSchema(it.configSchema),
      config: Object.assign({}, it.config), code: it.code, enabled: it.enabled, source: it.source, at: it.at, lastError: it.lastError || ''
    };
  }

  /* 新建或更新插件；tryRun 默认 true = 保存并试跑（沙箱热重载，失败回滚旧版，不覆盖旧代码）。返回 Promise */
  async function saveItem(meta, code, opts) {
    opts = opts || {};
    const tryRun = opts.tryRun !== false;
    const rawMeta = meta || {};
    const id = String(rawMeta.id || '').trim();
    if (!ID_RE.test(id)) return { ok: false, error: '插件 id 需要以小写字母开头，只含小写字母 / 数字 / 连字符，2–24 位' };
    const rawInj = (Array.isArray(rawMeta.inject) ? rawMeta.inject : []).map(function (s) { return String(s == null ? '' : s).trim(); }).filter(Boolean);
    const badSvc = rawInj.filter(function (s) { return SERVICES.indexOf(s) < 0; })[0];
    if (badSvc) return { ok: false, error: '未知服务：' + badSvc.slice(0, 20) + '（可用：' + LIVE_SERVICES.join(' / ') + '）' };
    const existing = find(id);
    const isNew = !existing;
    if (!isNew && opts.tryRename && opts.originalId && opts.originalId !== id) return { ok: false, error: '编辑时不能修改插件 id（想换 id 请新建并删除旧的）' };
    const base = existing ? snapshot(existing) : null;
    const nm = cleanMeta(rawMeta);
    const next = existing ? snapshot(existing) : {
      id: id, enabled: false, source: 'studio', at: Date.now(), lastError: ''
    };
    next.name = nm.name; next.version = nm.version; next.author = nm.author; next.desc = nm.desc;
    next.inject = nm.inject; next.permissions = nm.permissions; next.configSchema = nm.configSchema;
    next.config = cleanConfig(nm.configSchema, (rawMeta && rawMeta.config) || (existing ? existing.config : null));
    next.code = String(code == null ? '' : code);
    next.id = id;
    const wantRun = isNew ? (tryRun || opts.enable === true) : (tryRun || existing.enabled || opts.enable === true);
    const wasRunning = !!(existing && running[id]);

    if (existing && wasRunning) unloadInstance(id);
    let runErr = '';
    if (wantRun) {
      try { await loadInstance(next); }
      catch (e) { runErr = (e && e.message) || String(e); }
    }
    if (!runErr && !wantRun) {
      try { compile(next.code, next.permissions || []); } catch (e) { runErr = (e && e.message) || String(e); }
    }
    if (runErr) {
      pushLog(id, 'error', '保存失败（旧版本保持运行）：' + runErr);
      if (existing) {
        Object.keys(base).forEach(function (k) { existing[k] = base[k]; });
        existing.lastError = '新代码未生效：' + runErr;
        if (wasRunning || existing.enabled) {
          try { await loadInstance(existing); } catch (e2) { existing.lastError = runErr; pushLog(id, 'error', '回滚失败：' + ((e2 && e2.message) || e2)); }
        }
        persist();
      }
      notify('error');
      return { ok: false, error: runErr };
    }
    next.enabled = wantRun;
    next.lastError = '';
    if (isNew) db.items.push(next);
    else Object.keys(next).forEach(function (k) { existing[k] = next[k]; });
    if (!persist()) {
      if (isNew) { const i = db.items.indexOf(next); if (i >= 0) db.items.splice(i, 1); }
      else { Object.keys(base).forEach(function (k) { existing[k] = base[k]; }); }
      if (wantRun) unloadInstance(id);
      if (existing && (wasRunning || base.enabled)) { try { await loadInstance(existing); } catch (e3) {} }
      notify('error');
      return { ok: false, error: '本机存储已满，插件没能保存' };
    }
    notify('saved');
    return { ok: true, id: id, item: itemPublic(find(id)) };
  }

  function remove(id) {
    const item = find(id);
    if (!item) return { ok: false, error: '找不到插件：' + id };
    unloadInstance(id);
    const i = db.items.indexOf(item);
    if (i >= 0) db.items.splice(i, 1);
    if (data[id]) { delete data[id]; saveData(); }
    persist();
    pushLog(id, 'log', 'removed');
    notify('remove');
    return { ok: true };
  }

  async function setConfig(id, patch) {
    const item = find(id);
    if (!item) return { ok: false, error: '找不到插件：' + id };
    const oldCfg = Object.assign({}, item.config);
    item.config = cleanConfig(item.configSchema, Object.assign({}, item.config, patch || {}));
    const wasRunning = !!(running[id] && running[id].ready);
    if (wasRunning) {
      unloadInstance(id);
      try { await loadInstance(item); }
      catch (e) {
        const msg = (e && e.message) || String(e);
        item.config = oldCfg;
        item.lastError = '配置未生效：' + msg;
        pushLog(id, 'error', item.lastError);
        try { await loadInstance(item); } catch (e2) {}
        persist();
        notify('config');
        return { ok: false, error: msg };
      }
    }
    item.lastError = '';
    persist();
    notify('config');
    return { ok: true, item: itemPublic(item) };
  }

  /* ---------------- 内置示例 ---------------- */
  const BUILTINS = [
    {
      id: 'word-count', name: '字数口令', version: '0.1.0', author: '内置示例', enabled: true,
      desc: '在输入框敲 /count 你的文字，数一数有多少字（斜杠命令示例）',
      inject: ['commands'], permissions: [], configSchema: {}, config: {},
      code: [
        "const name = 'word-count';",
        "const inject = ['commands'];",
        '',
        'function apply(ctx) {',
        '  ctx.commands.register({',
        "    name: 'count', desc: '统计一段话有多少字', usage: '/count 你的文字',",
        '    run(args) {',
        "      const n = Array.from((args || '').trim()).length;",
        "      return { toast: n ? ('共 ' + n + ' 字' + (n > 60 ? '，有点长' : '')) : '用法：/count 你的文字' };",
        '    }',
        '  });',
        '}'
      ].join('\n')
    },
    {
      id: 'polite-prefix', name: '叹号改写', version: '0.1.0', author: '内置示例', enabled: true,
      desc: '发送前钩子：消息以 ! 开头时，自动改写成「请认真回答并给出步骤：…」（事件钩子示例）',
      inject: ['events'], permissions: [], configSchema: {}, config: {},
      code: [
        "const name = 'polite-prefix';",
        "const inject = ['events'];",
        '',
        'function apply(ctx) {',
        "  ctx.on('wb/before-send', (e) => {",
        "    if (typeof e.text === 'string' && e.text.charAt(0) === '!') {",
        "      e.text = '请认真回答并给出步骤：' + e.text.slice(1).trim();",
        '    }',
        '  });',
        '}'
      ].join('\n')
    },
    {
      id: 'tomato', name: '番茄钟', version: '0.1.0', author: '内置示例', enabled: false,
      desc: '定时任务 + 配置 + 顶栏按钮：每 N 分钟提醒你起身走走（默认 25 分钟，可改配置）',
      inject: ['jobs', 'config', 'ui'], permissions: ['ui'],
      configSchema: { mins: { type: 'number', label: '间隔（分钟）', default: 25 } },
      config: { mins: 25 },
      code: [
        "const name = 'tomato';",
        "const inject = ['jobs', 'config', 'ui'];",
        '',
        'function apply(ctx) {',
        '  const mins = Math.max(1, Number(ctx.config.mins) || 25);',
        "  ctx.jobs.every(mins * 60000, () => ctx.toast('⏰ ' + mins + ' 分钟到了，起来走走'));",
        "  ctx.ui.button({ id: 'tomato', label: '🍅', title: '番茄钟：每 ' + mins + ' 分钟提醒一次', onClick() { ctx.toast('番茄钟运行中 · 每 ' + mins + ' 分钟提醒一次'); } });",
        '}'
      ].join('\n')
    },
    {
      id: 'sticky-note', name: '便签', version: '0.1.1', author: '内置示例', enabled: false,
      desc: '面板 + 私有存储 + 配置：顶栏出现「📝」，打开右侧便签面板随手记点东西，自动存在本机',
      inject: ['ui', 'storage', 'config'], permissions: ['ui', 'storage'],
      configSchema: { title: { type: 'string', label: '面板标题', default: '便签' } },
      config: { title: '便签' },
      code: [
        "const name = 'sticky-note';",
        "const inject = ['ui', 'storage', 'config'];",
        '',
        'function apply(ctx) {',
        "  ctx.ui.button({ id: 'open', label: '📝', title: '打开「' + (ctx.config.title || '便签') + '」面板', onClick() { ctx.ui.openPanel(ctx.id + ':note'); } });",
        '  ctx.ui.panel({',
        "    id: 'note', title: ctx.config.title || '便签',",
        '    render(el, c) {',
        '      el.innerHTML = \'<textarea class="plug-note" placeholder="随手记点什么…（自动保存在本机）"></textarea>\';',
        "      const ta = el.querySelector('.plug-note');",
        "      ta.value = c.storage.get('note', '');",
        "      ta.addEventListener('input', () => { c.storage.set('note', ta.value); });",
        '    }',
        '  });',
        '}'
      ].join('\n')
    },
    {
      id: 'text-stats', name: '文本统计工具', version: '0.1.0', author: '内置示例', enabled: true,
      desc: '模型工具（M2 示例）：给 Agent 加一个 text_stats 工具，让 AI 能准确统计一段文字的字符 / 词 / 行数',
      inject: ['tools'], permissions: ['tools'],
      configSchema: {}, config: {},
      code: [
        "const name = 'text-stats';",
        "const inject = ['tools'];",
        '',
        'function apply(ctx) {',
        '  ctx.tools.register({',
        "    name: 'text_stats',",
        "    desc: '统计一段文本的字数、字符数（不含空白）、行数、行列表与出现最多的词（中文按字、英文按单词）。需要精确字数时用它，不要心算。',",
        "    params: { type: 'object', properties: { text: { type: 'string', description: '要统计的文本' } }, required: ['text'] },",
        '    run(args) {',
        "      const s = String((args && args.text) || '');",
        "      const noWs = s.replace(/\\s/g, '');",
        "      const lines = s ? s.split(/\\r?\\n/) : [];",
        "      const words = (s.match(/[A-Za-z0-9_]+/g) || []).length;",
        "      const han = (s.match(/[\\u4e00-\\u9fff]/g) || []).length;",
        "      const summary = '共 ' + Array.from(s).length + ' 字符 · ' + lines.length + ' 行';",
        "      return { ok: true, summary: summary, text: summary + '（不含空白 ' + noWs.length + ' 字符；汉字 ' + han + ' 个；英文/数字词 ' + words + ' 个）' };",
        '    }',
        '  });',
        '}'
      ].join('\n')
    }
  ];
  function seedBuiltins(onlyMissing) {
    let added = 0;
    BUILTINS.forEach(function (b) {
      if (onlyMissing && find(b.id)) return;
      if (find(b.id)) return;
      const item = cleanItem({
        id: b.id, name: b.name, version: b.version, author: b.author, desc: b.desc,
        inject: b.inject, permissions: b.permissions, configSchema: b.configSchema, config: b.config,
        code: b.code, enabled: !!b.enabled, source: 'builtin'
      });
      item.builtin = true;
      db.items.push(item);
      added++;
    });
    return added;
  }
  function restoreBuiltins() {
    const n = seedBuiltins(true);
    if (n) { persist(); notify('saved'); }
    return n;
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    if (booted) return;
    booted = true;
    ensureLayer();
    if (!loadDb()) { db = { v: 1, items: [] }; seedBuiltins(false); persist(); }
    else seedBuiltins(true);
    let migrated = false;
    db.items.forEach(function (item) {
      const b = BUILTINS.filter(function (x) { return x.id === item.id; })[0];
      if (b && item.author === '内置示例' && /window\.PluginStudio/.test(String(item.code || ''))) {
        item.code = b.code; item.version = b.version; item.lastError = ''; migrated = true;
      }
    });
    if (migrated) persist();
    loadData();
    db.items.forEach(function (item) {
      if (!item.enabled) return;
      loadInstance(item).then(function () { item.lastError = ''; },
        function (e) {
          item.lastError = (e && e.message) || String(e);
          pushLog(item.id, 'error', '启动加载失败：' + item.lastError);
          persist();
          notify('error');
        });
    });
    persist();
    emit('app/ready', {});
    notify('boot');
  }

  async function importBundle(text, opts) {
    opts = opts || {};
    const rawText = String(text == null ? '' : text);
    const m = /^\s*\/\*\s*wb-plugin:\s*([\s\S]*?)\*\//.exec(rawText);
    if (!m) return { ok: false, error: '没有找到头部 manifest（/* wb-plugin: {…} */）' };
    let meta;
    try { meta = JSON.parse(m[1]); } catch (e) { return { ok: false, error: '头部 manifest 不是合法 JSON' }; }
    meta = Object.assign({}, meta, opts.override || {});
    return await saveItem(meta, rawText, { tryRun: opts.enable !== false, enable: opts.enable !== false });
  }
  function exportBundle(id) {
    const item = find(id);
    if (!item) return '';
    const meta = {
      id: item.id, name: item.name, version: item.version, author: item.author, desc: item.desc,
      inject: item.inject, permissions: item.permissions, configSchema: item.configSchema
    };
    return '/* wb-plugin: ' + JSON.stringify(meta) + ' */\n' + item.code.replace(/^\s*\/\*\s*wb-plugin:[\s\S]*?\*\/\s*/, '') + '\n';
  }

  return {
    boot: boot,
    list: list,
    get: function (id) { return itemPublic(find(id) || null); },
    enable: enable,
    disable: disable,
    saveItem: saveItem,
    remove: remove,
    setConfig: setConfig,
    restoreBuiltins: restoreBuiltins,
    importBundle: importBundle,
    exportBundle: exportBundle,
    tryCommand: tryCommand,
    commandList: commandList,
    toolList: toolList,
    isTool: isTool,
    runTool: runTool,
    buttons: function () { return uiButtons.slice(); },
    panels: function () { return uiPanels.slice(); },
    logs: function () { return logs.slice(); },
    emit: emit,
    emitAsync: emitAsync,
    hasHandlers: hasHandlers,
    mountPanel: mountPanel,
    unmountPanel: unmountPanel,
    toast: toast,
    ctxOf: function (id) {
      const inst = running[id];
      if (!inst) return null;
      return {
        id: id,
        config: cleanConfig(inst.item.configSchema, inst.item.config),
        storage: {
          get: function (k, d) { const s = data[id] || {}; return Object.prototype.hasOwnProperty.call(s, k) ? s[k] : d; },
          set: function (k, v) { data[id] = data[id] || {}; data[id][String(k)] = v; saveData(); return true; },
          remove: function (k) { if (data[id]) { delete data[id][String(k)]; saveData(); } }
        }
      };
    },
    isRunning: function (id) { return !!running[id]; },
    onChange: function (fn) { if (typeof fn === 'function') changeFns.push(fn); },
    SERVICES: SERVICES.slice(),
    LIVE_SERVICES: LIVE_SERVICES.slice(),
    PERMS: PERMS,
    ID_RE: ID_RE,
    parseBundleText: function (text) {
      const m = /^\s*\/\*\s*wb-plugin:\s*([\s\S]*?)\*\//.exec(String(text || ''));
      if (!m) return null;
      try { return JSON.parse(m[1]); } catch (e) { return null; }
    },
    _debug: {
      commands: commandList,
      tools: toolList,
      scanCode: scanCode,
      running: function () { return Object.keys(running); },
      ready: function () { return Object.keys(running).filter(function (k) { return running[k].ready; }); },
      handlerCount: function (name) {
        const ids = Object.keys(running);
        if (name) return ids.filter(function (id) { return running[id].events[name]; }).length;
        return ids.reduce(function (n, id) { return n + Object.keys(running[id].events).length; }, 0);
      },
      buttons: function () { return uiButtons.map(function (b) { return { pluginId: b.pluginId, id: b.id, label: b.label }; }); },
      panels: function () { return uiPanels.map(function (p) { return { pluginId: p.pluginId, id: p.id, key: p.key, title: p.title }; }); },
      styles: function () { return 0; },
      presets: function () { return customPresets.length; },
      errors: function () { return logs.filter(function (l) { return l.level === 'error'; }).slice(-10); },
      clearLogs: function () { logs.length = 0; },
      frames: function () { ensureLayer(); return frameLayer.querySelectorAll('iframe').length; },
      frameSrc: function (id) { const inst = running[id]; return inst && inst.frame ? { sandbox: inst.frame.getAttribute('sandbox'), hasSrcdoc: !!inst.frame.srcdoc } : null; },
      frameWin: function (id) {
        const inst = running[id];
        if (!inst || !inst.frame) return null;
        const w = inst.frame.contentWindow;
        let ls = 'unknown', docAccess = 'unknown', parentSame = 'unknown';
        try { ls = typeof w.localStorage === 'object' && w.localStorage ? 'readable' : 'empty'; } catch (e) { ls = 'blocked:' + e.name; }
        try { docAccess = w.document && w.document.body ? 'own-doc' : 'no-doc'; } catch (e) { docAccess = 'blocked:' + e.name; }
        try { parentSame = (w.parent !== w) ? 'cross' : 'self'; } catch (e) { parentSame = 'blocked'; }
        return { localStorage: ls, doc: docAccess, parent: parentSame };
      },
      portal: function () {
        if (!portal) return null;
        const r = (portal.hostEl || portal.mount).getBoundingClientRect();
        return { key: portal.key, rect: { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) } };
      }
    }
  };
})();
