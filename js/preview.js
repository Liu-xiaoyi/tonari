/* =========================================================
   AI 工作台 · 右侧栏预览 + 网页内联 / 渲染检查（0.14 → 0.27）
   结果侧栏：AI 写出的文件不用下载，直接在右侧打开 / 运行
     - HTML / HTM：iframe srcdoc 直接运行（脚本可交互）
       0.27：不再把裸 HTML 直接塞进 srcdoc —— 会先把同工作区的相对路径资源处理好：
         · <script src="app.js"> 静态内联；<link rel=stylesheet> 内联为 <style>
         · <img> / CSS url() / 媒体文件 → data: 或 blob: URL
         · 运行时注入小补丁：动态创建的 <script src="three.min.js">、fetch、XHR、setAttribute
           里的相对路径改走「虚拟文件表」（同目录 / 子目录的工作区文件 → blob URL），
           解决「预览一直转圈」（以前 srcdoc 里的相对路径会解析到应用目录而不是工作区）
         · 报错 / 缺失文件 / 外部资源卡住超过 8 秒 → 页内右下角出现「⚠ 预览提示」浮层
     - check_page：给 Agent 用的隐藏 iframe 真实渲染，回报脚本报错 / 资源失败 / DOM 统计
     - Markdown：渲染阅读 · 代码 / 文本：等宽预览 · 图片：原图查看
     - 多标签页、刷新、新标签页打开、下载、拖宽；窄屏变抽屉
     - 写文件 / 改文件时自动刷新对应标签；写出网页可自动打开（设置里可关）
   - 依赖 window.Workspace（readAll / fileBlob / list / download / mimeOf）
   - 状态存 localStorage：ai-wb-panel-v1 {open, tabs, cur, width}
   ========================================================= */
window.Preview = (function () {
  'use strict';

  const KEY = 'ai-wb-panel-v1';
  const MAX_TABS = 6;
  const MAX_TEXT = 4 * 1024 * 1024;
  const MAX_ASSET_DATA = 5 * 1024 * 1024;   // 图片 / 字体转 data: URL 的上限；更大用 blob URL
  const VFS_MAX_FILES = 90;
  const VFS_MAX_BYTES = 3 * 1024 * 1024;

  const HTML_EXT = /\.html?$/i;
  const MD_EXT = /\.(md|markdown)$/i;
  const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i;
  const CODE_EXT = /\.(txt|text|log|csv|tsv|js|mjs|cjs|jsx|ts|tsx|json|jsonl|css|scss|less|py|c|h|cpp|hpp|cc|java|cs|go|rs|rb|php|sh|bash|bat|ps1|cmd|xml|yml|yaml|toml|ini|conf|cfg|sql|vue|svelte|dart|lua|md|markdown|gitignore|env)$/i;
  const CODE_LABEL = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'tsx', jsx: 'jsx', json: 'json', jsonl: 'jsonl',
    css: 'css', scss: 'scss', html: 'html', htm: 'html', md: 'markdown', markdown: 'markdown', txt: 'text', py: 'python',
    c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', java: 'java', cs: 'csharp', go: 'go', rs: 'rust', rb: 'ruby', php: 'php',
    sh: 'bash', bash: 'bash', bat: 'batch', ps1: 'powershell', xml: 'xml', yml: 'yaml', yaml: 'yaml', toml: 'toml',
    ini: 'ini', conf: 'conf', sql: 'sql', vue: 'vue', svelte: 'svelte', csv: 'csv', tsv: 'tsv', log: 'log'
  };
  const BLANK_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  let st = { open: false, tabs: [], cur: '', width: 0 };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      if (Array.isArray(raw.tabs)) st.tabs = raw.tabs.filter((x) => typeof x === 'string' && x).slice(0, MAX_TABS);
      if (typeof raw.cur === 'string') st.cur = raw.cur;
      if (typeof raw.open === 'boolean') st.open = raw.open;
      if (Number(raw.width) > 0) st.width = Math.round(Number(raw.width));
    }
  } catch (e) {}
  if (st.cur && st.tabs.indexOf(st.cur) < 0) st.cur = st.tabs[0] || '';
  if (!st.cur && st.tabs.length) st.cur = st.tabs[0];

  let inited = false;
  let token = 0;
  let curUrl = '';
  let curUrls = [];            // 0.27：asm 创建的 blob URL，切换 / 关闭时统一回收
  let curAsm = null;           // 0.27：当前 HTML 的内联 / 缺失信息
  let curData = null; // { path, kind, text?, blobUrl?, bytes }
  let flashTimer = 0;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ open: st.open, tabs: st.tabs, cur: st.cur, width: st.width || 0 })); } catch (e) {}
  }
  function toast(msg) {
    if (window.Workbench && Workbench.bridge && Workbench.bridge.toast) { try { Workbench.bridge.toast(msg); return; } catch (e) {} }
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2400);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  function normPath(p) {
    let s = String(p == null ? '' : p).replace(/\\/g, '/').trim().replace(/^\.\//, '');
    if (!s || /^[A-Za-z]:/.test(s) || s.charAt(0) === '/' || s.split('/').indexOf('..') >= 0) return '';
    return s;
  }
  function baseName(p) { return String(p || '').split('/').pop() || p; }
  function dirName(p) { const s = String(p || ''); const i = s.lastIndexOf('/'); return i < 0 ? '' : s.slice(0, i); }
  function extOf(p) { const m = /\.([A-Za-z0-9]+)$/.exec(String(p || '')); return m ? m[1].toLowerCase() : ''; }
  function kindOf(p) {
    if (HTML_EXT.test(p)) return 'html';
    if (MD_EXT.test(p)) return 'md';
    if (IMG_EXT.test(p)) return 'image';
    if (CODE_EXT.test(p)) return 'code';
    return '';
  }
  function canPreview(p) { return !!kindOf(p); }
  function isHtmlPath(p) { return HTML_EXT.test(String(p || '')); }

  const $ = (sel) => document.querySelector(sel);

  /* =========================================================
     0.27 资源解析 / 内联
     ========================================================= */
  function isSpecialRef(ref) {
    return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(String(ref || '').trim());
  }
  /* 把 HTML 里的相对引用解析成工作区内的规范路径；越界 / 特殊协议返回 '' */
  function resolveRef(fromDir, ref) {
    let raw = String(ref == null ? '' : ref).trim();
    if (!raw || isSpecialRef(raw)) return '';
    raw = raw.split('#')[0].split('?')[0];
    try { raw = decodeURIComponent(raw); } catch (e) {}
    raw = raw.replace(/\\/g, '/');
    let parts = raw.charAt(0) === '/' ? [] : (fromDir ? String(fromDir).split('/') : []);
    raw.split('/').forEach((seg) => {
      if (!seg || seg === '.') return;
      if (seg === '..') { if (parts.length) parts.pop(); return; }
      parts.push(seg);
    });
    return parts.join('/');
  }

  /* 注入到被预览 / 被检查页面的运行时代码（通过 Function.prototype.toString 序列化后内联进 <head> 最前面）。
     它不能引用外部变量，只能用参数 cfg：
       cfg = { vfs: {工作区路径: blobURL}, dir: '页面所在目录', missing: [缺失的相对路径],
               mode: 'preview' | 'check', checkId, waitMs } */
  function __wbRuntime(cfg) {
    var VFS = cfg.vfs || {};
    var DIR = cfg.dir || '';
    var MODE = cfg.mode || 'preview';
    var errs = [];
    var warns = [];
    var pending = {};
    var reported = false;
    var lateCheck = false;
    var overlay = null;
    var overlayTimer = 0;

    function pushErr(m) {
      m = String(m).replace(/\s+/g, ' ').slice(0, 400);
      if (errs.indexOf(m) < 0 && errs.length < 40) errs.push(m);
      try { updateOverlay(); } catch (e) {}
    }
    function pushWarn(m) {
      m = String(m).replace(/\s+/g, ' ').slice(0, 300);
      if (warns.indexOf(m) < 0 && warns.length < 20) warns.push(m);
    }
    function resolve(u) {
      if (typeof u !== 'string' || !u) return u;
      var s = u.trim();
      if (/^(data:|blob:|https?:|mailto:|tel:|javascript:|about:|\/\/|#)/i.test(s)) return u;
      var base = (s.charAt(0) === '/') ? [] : (DIR ? DIR.split('/') : []);
      var noHash = s.split('#')[0];
      var hash = s.slice(noHash.length);
      var raw = noHash.split('?')[0];
      try { raw = decodeURIComponent(raw); } catch (e) {}
      raw.split('/').forEach(function (seg) {
        if (!seg || seg === '.') return;
        if (seg === '..') { if (base.length) base.pop(); return; }
        base.push(seg);
      });
      var key = base.join('/');
      return VFS[key] ? (VFS[key] + (hash || '')) : u;
    }
    function patchProp(proto, prop, after) {
      try {
        var d = Object.getOwnPropertyDescriptor(proto, prop);
        if (!d || !d.set || !d.configurable) return;
        Object.defineProperty(proto, prop, {
          configurable: true,
          enumerable: d.enumerable,
          get: function () { return d.get.call(this); },
          set: function (v) {
            var nv = v;
            try { nv = resolve(v); } catch (e) {}
            d.set.call(this, nv);
            if (after) { try { after.call(this, nv); } catch (e) {} }
          }
        });
      } catch (e) {}
    }
    function watchScript(el) {
      try {
        var src = el.src || '';
        if (!/^https?:/i.test(src)) return;
        if (el.__wbWatched) return;
        el.__wbWatched = true;
        pending[src] = 1;
        el.addEventListener('load', function () { delete pending[src]; try { el.setAttribute('data-wb-loaded', '1'); } catch (e) {} });
        el.addEventListener('error', function () { delete pending[src]; try { el.setAttribute('data-wb-failed', '1'); } catch (e) {} pushErr('script 加载失败：' + src); });
      } catch (e) {}
    }
    patchProp(HTMLScriptElement.prototype, 'src', watchScript);
    patchProp(HTMLLinkElement.prototype, 'href');
    patchProp(HTMLImageElement.prototype, 'src');
    try { patchProp(HTMLMediaElement.prototype, 'src'); } catch (e) {}
    try {
      var origSetAttr = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (name, value) {
        try {
          if (value && typeof value === 'string' && /^(src|href|poster)$/i.test(name)) value = resolve(value);
        } catch (e) {}
        var r = origSetAttr.call(this, name, value);
        try { if (this.tagName === 'SCRIPT' && /^src$/i.test(name)) watchScript(this); } catch (e) {}
        return r;
      };
    } catch (e) {}
    try {
      if (window.fetch) {
        var origFetch = window.fetch;
        window.fetch = function (input, init) {
          try {
            if (typeof input === 'string') input = resolve(input);
            else if (input && typeof input.url === 'string' && !/^(data:|blob:|https?:)/i.test(input.url)) {
              var r = resolve(input.url);
              if (r !== input.url) input = new Request(r, input);
            }
          } catch (e) {}
          return origFetch.call(this, input, init);
        };
      }
    } catch (e) {}
    try {
      var xo = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function () {
        try {
          var a = Array.prototype.slice.call(arguments);
          if (typeof a[1] === 'string') a[1] = resolve(a[1]);
          return xo.apply(this, a);
        } catch (e) { return xo.apply(this, arguments); }
      };
    } catch (e) {}

    window.addEventListener('error', function (e) {
      try {
        if (e && e.target && e.target !== window && e.target.tagName) {
          var t = e.target;
          var u = t.src || t.href || '';
          var tag = t.tagName;
          if (tag === 'SCRIPT') {
            try { t.setAttribute('data-wb-failed', '1'); } catch (x) {}
            if (u) delete pending[u];
            pushErr('script 加载失败：' + (u || '(内联脚本)'));
            return;
          }
          if (tag === 'LINK') { pushWarn('link 加载失败：' + (u || '(无地址)')); return; }
          if (tag === 'IMG' || tag === 'AUDIO' || tag === 'VIDEO' || tag === 'SOURCE' || tag === 'INPUT') {
            pushWarn(tag.toLowerCase() + ' 加载失败：' + (u || '(无地址)'));
            return;
          }
        }
        var msg = (e && e.message) || '脚本错误';
        var loc = (e && e.filename) ? ' @ ' + e.filename + ':' + (e.lineno || 0) + ':' + (e.colno || 0) : '';
        pushErr(msg + loc);
      } catch (ex) {}
    }, true);
    window.addEventListener('load', function (e) {
      try {
        var t = e && e.target;
        if (t && t.tagName === 'SCRIPT' && t.src && /^https?:/i.test(t.src)) {
          delete pending[t.src];
          try { t.setAttribute('data-wb-loaded', '1'); } catch (x) {}
        }
      } catch (ex) {}
      if (MODE === 'preview') setTimeout(function () { try { paintOverlay(); } catch (e2) {} }, 350);
    }, true);
    window.addEventListener('unhandledrejection', function (e) {
      var r = e && e.reason;
      pushErr('未处理的 Promise 错误：' + ((r && (r.stack || r.message)) || r));
    });
    try {
      var ce = console.error;
      console.error = function () {
        try {
          pushErr('console.error: ' + Array.prototype.map.call(arguments, function (x) { return (x && x.stack) ? x.stack : String(x); }).join(' '));
        } catch (e) {}
        return ce.apply(console, arguments);
      };
      var cw = console.warn;
      console.warn = function () {
        try {
          pushWarn('console.warn: ' + Array.prototype.map.call(arguments, function (x) { return (x && x.message) ? x.message : String(x); }).join(' '));
        } catch (e) {}
        return cw.apply(console, arguments);
      };
    } catch (e) {}

    function resourceLoaded(u) {
      try {
        if (!window.performance || !performance.getEntriesByType) return false;
        var list = performance.getEntriesByType('resource');
        var base = String(u).split('#')[0].split('?')[0];
        for (var i = 0; i < list.length; i++) {
          var e = list[i];
          if (!e || !e.name) continue;
          var n = String(e.name).split('#')[0].split('?')[0];
          if ((e.name === u || n === base) && e.responseEnd > 0) return true;
        }
      } catch (e) {}
      return false;
    }
    function pendingExternal() {
      var out = [];
      try {
        Object.keys(pending).forEach(function (u) { if (out.indexOf(u) < 0) out.push(u); });
        var list = document.querySelectorAll('script[src]');
        for (var i = 0; i < list.length; i++) {
          var s = list[i];
          var u = s.src || '';
          if (/^https?:/i.test(u) && !s.hasAttribute('data-wb-loaded') && !s.hasAttribute('data-wb-failed') && !resourceLoaded(u)) {
            if (out.indexOf(u) < 0) out.push(u);
          }
        }
      } catch (e) {}
      return out.slice(0, 8);
    }
    function diagText() {
      var msgs = [];
      if (cfg.missing && cfg.missing.length) msgs.push('工作区里找不到这些文件：' + cfg.missing.join('、') + '（请创建它们，或改用工作区真实存在的相对路径）');
      if (errs.length) msgs.push('脚本 / 资源报错：\n· ' + errs.slice(0, 5).join('\n· '));
      if (lateCheck) {
        var pe = pendingExternal();
        if (pe.length) msgs.push('这些外部资源超过 8 秒还没加载完（网络不通 / 地址失效时页面会一直转圈）：\n· ' + pe.join('\n· '));
      }
      return msgs;
    }
    function paintOverlay() {
      if (MODE !== 'preview') return;
      var msgs = diagText();
      try {
        if (!msgs.length) {
          if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
          overlay = null;
          return;
        }
        if (!overlay) {
          overlay = document.createElement('div');
          overlay.id = '__wbDiag';
          overlay.setAttribute('style', 'position:fixed;right:10px;bottom:10px;z-index:2147483647;max-width:min(440px,82vw);max-height:44vh;overflow:auto;padding:10px 12px;border-radius:12px;background:rgba(46,12,22,.94);color:#ffd9df;border:1px solid rgba(255,120,140,.55);font:12px/1.6 "Microsoft YaHei",system-ui,sans-serif;box-shadow:0 14px 40px -14px #000;white-space:pre-wrap;word-break:break-word;pointer-events:auto;text-align:left;letter-spacing:0;');
          (document.body || document.documentElement).appendChild(overlay);
        }
        overlay.textContent = '⚠ 预览提示（来自工作台）\n' + msgs.join('\n\n') + '\n\n（修好后点侧栏右上角 ↻ 刷新；这只是提示层，不影响页面本身）';
      } catch (e) {}
    }
    function updateOverlay() {
      if (MODE !== 'preview') return;
      if (overlayTimer) return;
      overlayTimer = setTimeout(function () { overlayTimer = 0; try { paintOverlay(); } catch (e) {} }, 260);
    }

    function snapshot() {
      var out = {
        type: 'report', title: '', bodyLen: 0, bodyText: '', counts: {}, canvasSize: '',
        webgl: false, errors: errs.slice(0, 20), warns: warns.slice(0, 10),
        pending: pendingExternal(), readyState: 'unknown', loadingLike: [], partial: false
      };
      try { out.readyState = document.readyState; out.title = document.title || ''; } catch (e) {}
      try {
        var b = document.body;
        var txt = b ? (b.innerText || b.textContent || '') : '';
        txt = String(txt).replace(/\s+/g, ' ').trim();
        out.bodyLen = txt.length;
        out.bodyText = txt.slice(0, 700);
      } catch (e) {}
      try {
        var c = function (sel) { return document.querySelectorAll(sel).length; };
        out.counts = { canvas: c('canvas'), svg: c('svg'), button: c('button'), input: c('input'), img: c('img'), script: c('script'), style: c('style'), link: c('link'), a: c('a') };
        var cand = document.querySelectorAll('canvas');
        for (var i = 0; i < cand.length; i++) {
          if (cand[i].width > 0 && cand[i].height > 0) { out.canvasSize = cand[i].width + 'x' + cand[i].height; break; }
        }
      } catch (e) {}
      try {
        var cv = document.createElement('canvas');
        out.webgl = !!(window.WebGLRenderingContext && (cv.getContext('webgl') || cv.getContext('experimental-webgl')));
      } catch (e) {}
      try {
        var isHiddenEl = function (el) {
          var n = el;
          while (n && n.nodeType === 1) {
            var stl = window.getComputedStyle ? getComputedStyle(n) : null;
            if (stl) {
              if (stl.display === 'none' || stl.visibility === 'hidden' || stl.visibility === 'collapse') return true;
              if (Number(stl.opacity) === 0) return true;
            }
            if (n === document.body || n === document.documentElement) break;
            n = n.parentElement;
          }
          return false;
        };
        var list = document.querySelectorAll('[id*="loading" i], [class*="loading" i]');
        for (var k = 0; k < list.length && k < 4; k++) {
          var ld = list[k];
          if (isHiddenEl(ld)) continue;
          var stl0 = window.getComputedStyle ? getComputedStyle(ld) : null;
          out.loadingLike.push('<' + ld.tagName.toLowerCase() + (ld.id ? '#' + ld.id : '') + '> 仍可见（' + ((stl0 && stl0.display) || '') + ' / opacity ' + (stl0 ? stl0.opacity : '?') + '）');
        }
      } catch (e) {}
      return out;
    }
    function reportNow() {
      if (!cfg.checkId || reported) return;
      reported = true;
      try {
        var d = snapshot();
        d.__wbCheck = cfg.checkId;
        parent.postMessage(d, '*');
      } catch (e) {}
    }
    if (cfg.checkId) {
      window.addEventListener('message', function (ev) {
        try { if (ev && ev.data && ev.data.__wbAsk === cfg.checkId) reportNow(); } catch (e) {}
      });
      var wait = Math.max(300, Math.min(8000, Number(cfg.waitMs) || 2500));
      if (document.readyState === 'complete') setTimeout(reportNow, wait);
      else {
        window.addEventListener('load', function () { setTimeout(reportNow, wait); });
        document.addEventListener('DOMContentLoaded', function () {
          setTimeout(function () { if (!reported) reportNow(); }, wait + 3800);
        });
      }
    } else {
      /* 不依赖 DOMContentLoaded：如果页面被一个卡住的外链 <script> 堵在 <head>，DOMContentLoaded 永远不会触发 */
      setTimeout(function () { lateCheck = true; try { paintOverlay(); } catch (e) {} }, 8200);
      document.addEventListener('DOMContentLoaded', function () { try { paintOverlay(); } catch (e) {} });
    }
  }

  /* 把一个工作区 HTML 组装成可直接塞进 iframe srcdoc 的自包含文档 */
  async function assemble(path, text, opts) {
    opts = opts || {};
    const pagePath = normPath(path) || 'index.html';
    const pageDir = dirName(pagePath);
    const info = { path: pagePath, html: String(text || ''), inlined: [], missing: [], notes: [], vfsCount: 0, urls: [] };
    if (!window.Workspace) { info.notes.push('工作区模块未加载'); return info; }
    let doc;
    try { doc = new DOMParser().parseFromString(info.html, 'text/html'); }
    catch (e) { info.notes.push('HTML 解析失败：' + ((e && e.message) || e)); return info; }
    if (!doc || !doc.documentElement) return info;
    if (!doc.head) {
      const h = doc.createElement('head');
      doc.documentElement.insertBefore(h, doc.documentElement.firstChild);
    }

    const textCache = new Map();
    const dataCache = new Map();
    const blobCache = new Map();

    async function readText(rel) {
      if (textCache.has(rel)) return textCache.get(rel);
      let r = null;
      try { r = await Workspace.readAll(rel, MAX_TEXT); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
      const out = (r && r.ok) ? String(r.text || '') : null;
      textCache.set(rel, out);
      return out;
    }
    async function readBlob(rel) {
      try { const b = await Workspace.fileBlob(rel); return b || null; } catch (e) { return null; }
    }
    function blobToDataUrl(blob) {
      return new Promise((resolve) => {
        try {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result || ''));
          fr.onerror = () => resolve('');
          fr.readAsDataURL(blob);
        } catch (e) { resolve(''); }
      });
    }
    function typedBlob(rel, blob) {
      try {
        const type = (Workspace.mimeOf ? Workspace.mimeOf(rel) : '') || blob.type || 'application/octet-stream';
        return blob.slice(0, blob.size, type);
      } catch (e) { return blob; }
    }
    /* 静态资源（图片 / 字体 / 音视频）优先转成 data: URL（新标签页打开也能用），过大再退回 blob URL */
    async function assetUrl(rel) {
      if (dataCache.has(rel)) return dataCache.get(rel);
      const b = await readBlob(rel);
      if (!b) { dataCache.set(rel, ''); return ''; }
      let u = '';
      if (b.size <= MAX_ASSET_DATA) {
        const tb = typedBlob(rel, b);
        u = await blobToDataUrl(tb);
      }
      if (!u) {
        if (blobCache.has(rel)) u = blobCache.get(rel);
        else {
          try { u = URL.createObjectURL(typedBlob(rel, b)); info.urls.push(u); } catch (e) { u = ''; }
          blobCache.set(rel, u);
        }
      }
      dataCache.set(rel, u);
      return u;
    }
    /* 动态加载用的虚拟文件表：用 blob URL（体积小、不占 HTML 字符串） */
    async function vfsUrl(rel) {
      if (blobCache.has(rel)) return blobCache.get(rel);
      const b = await readBlob(rel);
      let u = '';
      if (b) { try { u = URL.createObjectURL(typedBlob(rel, b)); info.urls.push(u); } catch (e) { u = ''; } }
      blobCache.set(rel, u);
      return u;
    }
    function addInlined(rel) { if (rel && info.inlined.indexOf(rel) < 0) info.inlined.push(rel); }
    function addMissing(rel) { if (rel && info.missing.indexOf(rel) < 0) info.missing.push(rel); }

    async function rewriteCss(css, baseDir) {
      css = String(css || '');
      if (css.indexOf('url(') < 0) return css;
      const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
      let out = '', last = 0, m;
      while ((m = re.exec(css))) {
        const raw = m[2];
        if (isSpecialRef(raw)) continue;
        const rel = resolveRef(baseDir, raw);
        if (!rel) continue;
        const u = await assetUrl(rel);
        out += css.slice(last, m.index);
        if (u) { out += 'url("' + u + '")'; addInlined(rel); }
        else { out += m[0]; addMissing(rel); }
        last = m.index + m[0].length;
      }
      out += css.slice(last);
      return out;
    }

    /* 1) <script src> → 内联脚本 */
    for (const el of Array.from(doc.querySelectorAll('script[src]'))) {
      const ref = el.getAttribute('src') || '';
      if (!ref || isSpecialRef(ref)) continue;
      const rel = resolveRef(pageDir, ref);
      if (!rel) continue;
      const code = await readText(rel);
      if (code == null) { addMissing(rel); el.remove(); continue; }
      const s = doc.createElement('script');
      Array.from(el.attributes).forEach((a) => {
        if (!/^(src|integrity|crossorigin|nonce)$/i.test(a.name)) s.setAttribute(a.name, a.value);
      });
      const isModule = /module/i.test(el.getAttribute('type') || '');
      s.setAttribute('data-wb-inline', rel);
      s.textContent = code + '\n//# sourceURL=wb://' + rel + '\n';
      if (isModule && /(?:^|\n)\s*(?:import|export)\b[^;\n]*\bfrom\s*['"]\.{1,2}\//.test(code)) {
        info.notes.push(rel + ' 是 ES Module 且带相对 import，已内联但相对 import 可能解析不到');
      }
      el.replaceWith(s);
      addInlined(rel);
    }

    /* 2) <link rel=stylesheet> → 内联 <style>；图标链接直接去掉（避免无意义的 404） */
    for (const el of Array.from(doc.querySelectorAll('link[href]'))) {
      const relAttr = String(el.getAttribute('rel') || '').toLowerCase();
      if (/\bicon\b/.test(relAttr) && !/stylesheet/.test(relAttr)) { el.remove(); continue; }
      if (!/\bstylesheet\b/.test(relAttr)) continue;
      const ref = el.getAttribute('href') || '';
      if (!ref || isSpecialRef(ref)) continue;
      const rel = resolveRef(pageDir, ref);
      if (!rel) continue;
      const css = await readText(rel);
      if (css == null) { addMissing(rel); el.remove(); continue; }
      const newCss = await rewriteCss(css, dirName(rel));
      const style = doc.createElement('style');
      const media = el.getAttribute('media');
      if (media) style.setAttribute('media', media);
      style.setAttribute('data-wb-inline', rel);
      style.textContent = newCss + '\n/* wb:inlined ' + rel + ' */';
      el.replaceWith(style);
      addInlined(rel);
    }

    /* 3) 图片 / 媒体等 [src] / [poster] / [data] → data:/blob: URL */
    const assetSel = 'img[src], source[src], audio[src], video[src], video[poster], embed[src], input[type="image"][src], track[src], object[data]';
    for (const el of Array.from(doc.querySelectorAll(assetSel))) {
      for (const attr of ['src', 'poster', 'data']) {
        if (!el.hasAttribute(attr)) continue;
        const ref = el.getAttribute(attr) || '';
        if (!ref || isSpecialRef(ref)) continue;
        const rel = resolveRef(pageDir, ref);
        if (!rel) continue;
        const u = await assetUrl(rel);
        if (u) { el.setAttribute(attr, u); addInlined(rel); }
        else {
          addMissing(rel);
          const tag = el.tagName;
          if (tag === 'IMG' || tag === 'INPUT') el.setAttribute(attr, BLANK_GIF);
          else el.removeAttribute(attr);
        }
      }
    }

    /* 4) 内联 <style> 与 style="" 里的 url() */
    for (const el of Array.from(doc.querySelectorAll('style'))) {
      if (el.getAttribute('data-wb-inline')) continue;
      el.textContent = await rewriteCss(el.textContent || '', pageDir);
    }
    for (const el of Array.from(doc.querySelectorAll('[style]'))) {
      const v = el.getAttribute('style') || '';
      if (v.indexOf('url(') >= 0) el.setAttribute('style', await rewriteCss(v, pageDir));
    }

    /* 5) 虚拟文件表：同工作区的文件（同目录 / 子目录 / 上级相对路径）→ blob URL，供脚本运行时动态加载 */
    const vfs = {};
    try {
      const lr = await Workspace.list('', 3);
      if (lr && lr.ok && Array.isArray(lr.entries)) {
        const files = lr.entries.filter((e) => e && !e.dir && e.path && e.path !== pagePath && !/\.html?$/i.test(e.path) && !/(^|\/)node_modules\//.test(e.path)).slice(0, VFS_MAX_FILES);
        for (const f of files) {
          if (f.size != null && f.size > VFS_MAX_BYTES) continue;
          const u = await vfsUrl(f.path);
          if (u) vfs[f.path] = u;
        }
      }
    } catch (e) {}
    info.vfsCount = Object.keys(vfs).length;

    /* 6) 注入运行时补丁（必须放在 <head> 最前面，赶在页面脚本之前） */
    const cfg = {
      vfs: vfs, dir: pageDir, missing: info.missing.slice(),
      mode: opts.checkId ? 'check' : 'preview',
      checkId: opts.checkId || '',
      waitMs: Math.max(500, Math.min(8000, Number(opts.waitMs) || 2500))
    };
    try {
      const rs = doc.createElement('script');
      rs.setAttribute('data-wb-runtime', '1');
      rs.textContent = '(' + __wbRuntime.toString() + ')(' + JSON.stringify(cfg).replace(/</g, '\\u003c') + ');';
      doc.head.insertBefore(rs, doc.head.firstChild);
    } catch (e) { info.notes.push('运行时补丁注入失败：' + ((e && e.message) || e)); }

    try { info.html = '<!doctype html>\n' + doc.documentElement.outerHTML; }
    catch (e) { info.notes.push('HTML 序列化失败：' + ((e && e.message) || e)); }
    return info;
  }

  /* =========================================================
     0.27 check_page：隐藏 iframe 真实渲染，给 Agent 回报
     ========================================================= */
  function formatCheckResult(path, asm, rep, ms) {
    const errs = Array.isArray(rep.errors) ? rep.errors : [];
    const warns = Array.isArray(rep.warns) ? rep.warns : [];
    const pend = Array.isArray(rep.pending) ? rep.pending : [];
    const missing = asm.missing || [];
    const inlined = asm.inlined || [];
    const ok = !rep.partial && !errs.length && !missing.length && !pend.length;
    const secs = Math.max(0.1, Math.round(ms / 100) / 10);
    const lines = [];
    const problems = [];
    if (errs.length) problems.push(errs.length + ' 个报错');
    if (missing.length) problems.push('缺 ' + missing.length + ' 个文件');
    if (pend.length) problems.push(pend.length + ' 个外部资源超时');
    if (rep.partial) problems.push('页面没有回报（可能卡在加载）');
    lines.push('渲染检查 ' + path + '：' + (ok ? '✓ 通过（页面加载完成，没有发现报错 / 缺失资源）' : '⚠ 发现问题：' + problems.join('、')) + ' · 耗时约 ' + secs + 's');
    lines.push('页面标题：' + (rep.title || '（无）') + ' · readyState：' + (rep.readyState || '未知') + ' · WebGL：' + (rep.webgl ? '可用' : '不可用'));
    lines.push('已内联 / 解析的工作区资源（' + inlined.length + '）：' + (inlined.length ? inlined.join('、') : '无') + (asm.notes && asm.notes.length ? '\n备注：' + asm.notes.join('；') : ''));
    if (missing.length) lines.push('⚠ 引用了但工作区里找不到：' + missing.join('、') + ' —— 请创建这些文件，或改成工作区里真实存在的相对路径 / 直接内联。');
    if (pend.length) lines.push('⚠ 外部资源等待超时（网络不通或地址失效时会让页面一直转圈）：' + pend.join('、') + ' —— 建议改成本地文件或换可用地址。');
    if (errs.length) {
      lines.push('脚本报错（' + errs.length + ' 条' + (errs.length > 12 ? '，只列前 12 条' : '') + '）：');
      errs.slice(0, 12).forEach((e, i) => lines.push('  ' + (i + 1) + '. ' + String(e).slice(0, 360)));
    }
    if (warns.length) {
      lines.push('警告（' + warns.length + ' 条）：');
      warns.slice(0, 6).forEach((e, i) => lines.push('  ' + (i + 1) + '. ' + String(e).slice(0, 240)));
    }
    const cnt = rep.counts || {};
    lines.push('DOM 统计：canvas ' + (cnt.canvas || 0) + ' · svg ' + (cnt.svg || 0) + ' · button ' + (cnt.button || 0) + ' · input ' + (cnt.input || 0) + ' · img ' + (cnt.img || 0) + ' · a ' + (cnt.a || 0) + (rep.canvasSize ? ' · 首个 canvas ' + rep.canvasSize : ''));
    if (rep.loadingLike && rep.loadingLike.length) lines.push('仍在显示的加载层：' + rep.loadingLike.join('；') + ' —— 若页面一直显示加载中，多半是脚本没跑完或加载层没被隐藏，看上面的报错。');
    const bodyTxt = String(rep.bodyText || '').replace(/\s+/g, ' ').trim();
    lines.push('页面可见文字（' + (rep.bodyLen || 0) + ' 字）：' + (bodyTxt || '（空）') + (rep.bodyLen > bodyTxt.length ? ' …' : ''));
    lines.push('说明：这是用应用内置隐藏 iframe 真实渲染的结果（与右侧侧栏预览同一套内联 / 虚拟文件机制）。按上面的报错改完再调用 check_page 复查。');
    return {
      ok: ok,
      summary: 'check_page ' + path + ' · ' + (ok ? '渲染通过' : (problems.join(' · ') || '有问题')) + ' · ' + secs + 's',
      text: lines.join('\n'),
      path: path
    };
  }

  async function checkPage(args) {
    args = args || {};
    const t0 = Date.now();
    const path = normPath(args.path || '');
    if (!path) return { ok: false, summary: 'check_page · 路径不对', text: '错误：请传工作区里的 .html 文件路径（如 "index.html"），路径不能是绝对路径或含 ..。' };
    if (!isHtmlPath(path)) return { ok: false, summary: 'check_page · 只支持 .html / .htm', text: '错误：check_page 只能渲染 .html / .htm 网页；' + path + ' 不是网页文件。' };
    if (!window.Workspace) return { ok: false, summary: 'check_page · 工作区模块未加载', text: '错误：工作区模块还没加载。' };
    let r = null;
    try { r = await Workspace.readAll(path, MAX_TEXT); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    if (!r || !r.ok) return { ok: false, summary: 'check_page ' + path + ' · 读不到文件', text: '错误：读取 ' + path + ' 失败：' + ((r && r.error) || '未知错误'), path: path };
    const waitMs = Math.max(500, Math.min(8000, Number(args.wait_ms) || 2500));
    const id = 'wbc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    let asm;
    try { asm = await assemble(path, r.text, { checkId: id, waitMs: waitMs }); }
    catch (e) { return { ok: false, summary: 'check_page ' + path + ' · 组装页面失败', text: '错误：组装预览失败：' + ((e && e.message) || e), path: path }; }
    if (!document.body) {
      (asm.urls || []).forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) {} });
      return { ok: false, summary: 'check_page · 页面未就绪', text: '错误：工作台还没打开，无法进行渲染检查。', path: path };
    }
    return await new Promise((resolve) => {
      let done = false;
      let report = null;
      const frame = document.createElement('iframe');
      frame.title = 'check_page';
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:800px;border:0;opacity:0;pointer-events:none;z-index:1;';
      let askTimer = 0, softTimer = 0, hardTimer = 0;
      function cleanup() {
        try { window.removeEventListener('message', onMsg); } catch (e) {}
        clearTimeout(askTimer); clearTimeout(softTimer); clearTimeout(hardTimer);
        try { if (frame.parentNode) frame.parentNode.removeChild(frame); } catch (e) {}
        (asm.urls || []).forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) {} });
      }
      function finish(rep) {
        if (done) return;
        done = true;
        cleanup();
        resolve(formatCheckResult(path, asm, rep || { partial: true, errors: [], warns: [], pending: [], counts: {}, errorsNote: '页面没有回报' }, Date.now() - t0));
      }
      function onMsg(ev) {
        if (done) return;
        if (!ev || ev.source !== frame.contentWindow) return;
        const d = ev.data;
        if (!d || d.__wbCheck !== id) return;
        report = d;
        finish(d);
      }
      window.addEventListener('message', onMsg);
      frame.srcdoc = asm.html;
      document.body.appendChild(frame);
      /* 页面 load 事件一直没触发（比如外部 CDN 挂住）→ 主动问一次，再等 1.2s 收尾 */
      askTimer = setTimeout(function () {
        try { if (frame.contentWindow) frame.contentWindow.postMessage({ __wbAsk: id }, '*'); } catch (e) {}
      }, waitMs + 4200);
      softTimer = setTimeout(function () { if (!done) finish(report || { partial: true, errors: [], warns: [], pending: [], counts: {}, readyState: '未回报（load 事件没触发）' }); }, waitMs + 5600);
      hardTimer = setTimeout(function () { if (!done) finish(report || { partial: true, errors: [], warns: [], pending: [], counts: {}, readyState: '未回报' }); }, waitMs + 9000);
    });
  }

  function applyWidth() {
    const panel = $('#wbPanel');
    if (!panel) return;
    if (st.width && window.innerWidth > 960) {
      const max = Math.round(window.innerWidth * 0.62);
      const w = Math.max(300, Math.min(max, st.width));
      panel.style.flexBasis = w + 'px';
      panel.style.width = w + 'px';
    } else {
      panel.style.flexBasis = '';
      panel.style.width = '';
    }
  }

  function renderTabs() {
    const box = $('#wpTabs');
    if (!box) return;
    if (!st.tabs.length) {
      box.innerHTML = '<span class="wp-brand">▭ 侧栏预览</span>';
      return;
    }
    box.innerHTML = st.tabs.map((p) => {
      const k = kindOf(p);
      const ico = k === 'html' ? '🌐' : (k === 'md' ? '📝' : (k === 'image' ? '🖼' : '📄'));
      return '<div class="wp-tab' + (p === st.cur ? ' on' : '') + '" data-wp-tab="' + esc(p) + '" role="tab" title="' + esc(p) + '">' +
        '<span class="wp-tab-ico">' + ico + '</span><b>' + esc(baseName(p)) + '</b>' +
        '<button type="button" class="wp-tab-x" data-wp-close="' + esc(p) + '" title="关闭这个标签" aria-label="关闭">×</button></div>';
    }).join('');
    const on = box.querySelector('.wp-tab.on');
    if (on && on.scrollIntoView) { try { on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {} }
    updateTabScroll();
  }

  /* 标签溢出时：两端渐隐提示 + 滚轮横向滚动（竖向滚轮也当横向用） */
  function updateTabScroll() {
    const box = $('#wpTabs');
    if (!box) return;
    const can = box.scrollWidth > box.clientWidth + 1;
    box.classList.toggle('sc-l', can && box.scrollLeft > 1);
    box.classList.toggle('sc-r', can && box.scrollLeft + box.clientWidth < box.scrollWidth - 1);
  }

  function bindTabWheel() {
    const box = $('#wpTabs');
    if (!box || box.dataset.wheelBound) return;
    box.dataset.wheelBound = '1';
    box.addEventListener('wheel', (e) => {
      if (box.scrollWidth <= box.clientWidth + 1) return;
      const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!dx) return;
      const unit = e.deltaMode === 1 ? 32 : (e.deltaMode === 2 ? box.clientWidth : 1);
      box.scrollLeft += dx * unit;
      e.preventDefault();
    }, { passive: false });
    box.addEventListener('scroll', updateTabScroll, { passive: true });
    window.addEventListener('resize', updateTabScroll);
  }

  function setFoot(html) {
    const f = $('#wpFoot');
    if (f) f.innerHTML = html || '';
  }
  function flash(flag) {
    const panel = $('#wbPanel');
    if (!panel) return;
    panel.classList.toggle('wp-flash', !!flag);
    clearTimeout(flashTimer);
    if (flag) flashTimer = setTimeout(() => { try { panel.classList.remove('wp-flash'); } catch (e) {} }, 700);
  }

  function renderPanel() {
    const panel = $('#wbPanel');
    if (!panel) return;
    panel.hidden = !st.open;
    renderTabs();
    if (st.open) loadCur();
    applyWidth();
  }

  function revokeUrl() {
    if (curUrl) { try { URL.revokeObjectURL(curUrl); } catch (e) {} curUrl = ''; }
  }
  function revokeAsmUrls() {
    if (curUrls.length) { curUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) {} }); curUrls = []; }
  }
  function clearBody() {
    revokeUrl();
    revokeAsmUrls();
    curData = null;
    curAsm = null;
    const body = $('#wpBody');
    if (body) body.innerHTML = '';
  }
  function showLoading(path) {
    const body = $('#wpBody');
    if (!body) return;
    clearBody();
    body.innerHTML = '<div class="wp-state"><i class="wp-spin"></i><p>正在读取 ' + esc(path) + ' …</p></div>';
  }
  function showError(path, msg) {
    const body = $('#wpBody');
    if (!body) return;
    clearBody();
    body.innerHTML = '<div class="wp-state"><b>打不开这个文件</b><p>' + esc(msg || '未知错误') + '</p>' +
      '<button type="button" class="wp-btn" data-wp-dl-cur="' + esc(path) + '">⬇ 下载原文件</button></div>';
    setFoot('<span class="wp-foot-path">' + esc(path) + '</span><span class="wp-foot-hint">预览失败</span>');
  }

  async function renderEmpty() {
    const body = $('#wpBody');
    if (!body) return;
    clearBody();
    body.innerHTML = '<div class="wp-state"><b>侧栏里还没有打开文件</b><p>让 AI 写一个网页或文本，点工具卡片上的「▶ 运行 / ▭ 预览」，或在左侧「🗂 工作区」里点文件右边的图标。写好的网页可以直接在这里运行。</p></div>';
    setFoot('<span class="wp-foot-hint">从工作区挑一个文件，或等 AI 写出来</span>');
    if (!window.Workspace) return;
    try {
      const r = await Workspace.list('', 2);
      if (!r || !r.ok || !r.entries) return;
      const files = r.entries.filter((e) => !e.dir && canPreview(e.path))
        .sort((a, b) => (isHtmlPath(b.path) ? 1 : 0) - (isHtmlPath(a.path) ? 1 : 0) || a.path.localeCompare(b.path))
        .slice(0, 24);
      if (!files.length) return;
      const cur = $('#wpBody');
      if (!cur || st.cur) return;
      let html = '<div class="wp-pick"><p class="wp-pick-h">工作区里可以预览的文件</p><div class="wp-pick-list">';
      files.forEach((e) => {
        const k = kindOf(e.path);
        html += '<button type="button" class="wp-pick-item" data-wp-open-file="' + esc(e.path) + '">' +
          '<i>' + (k === 'html' ? '▶' : (k === 'md' ? '📝' : (k === 'image' ? '🖼' : '📄'))) + '</i>' +
          '<b>' + esc(e.path) + '</b><span>' + (k === 'html' ? '运行' : '预览') + ' · ' + fmtSize(e.size) + '</span></button>';
      });
      html += '</div></div>';
      cur.insertAdjacentHTML('beforeend', html);
    } catch (e) {}
  }

  async function loadCur(opts) {
    opts = opts || {};
    const my = ++token;
    const path = st.cur;
    if (!path || st.tabs.indexOf(path) < 0) { await renderEmpty(); return; }
    renderTabs();
    const body = $('#wpBody');
    if (!body) return;
    if (!canPreview(path)) { showError(path, '这种文件类型暂时不能预览，可以下载后查看'); return; }
    if (!window.Workspace) { showError(path, '工作区模块还没加载'); return; }
    showLoading(path);
    let r;
    if (kindOf(path) === 'image') {
      try {
        const blob = await Workspace.fileBlob(path);
        if (my !== token) return;
        clearBody();
        curUrl = URL.createObjectURL(new Blob([blob], { type: Workspace.mimeOf ? Workspace.mimeOf(path) : blob.type }));
        const img = new Image();
        img.className = 'wp-img';
        img.alt = baseName(path);
        img.src = curUrl;
        const box = document.createElement('div');
        box.className = 'wp-imgbox';
        box.appendChild(img);
        body.innerHTML = '';
        body.appendChild(box);
        /* 0.34.1：滚轮缩放 / 拖动 / 双击复位（js/imgzoom.js） */
        if (window.WPImgZoom && WPImgZoom.attach) WPImgZoom.attach(box, img);
        curData = { path: path, kind: 'image', blobUrl: curUrl, bytes: blob.size };
        img.addEventListener('load', () => {
          if (my !== token) return;
          setFoot('<span class="wp-foot-path" title="' + esc(path) + '">' + esc(path) + '</span><span class="wp-foot-hint">' +
            img.naturalWidth + ' × ' + img.naturalHeight + ' · ' + fmtSize(blob.size) + ' · 滚轮缩放 / 拖动 / 双击复位</span>');
        });
        img.addEventListener('error', () => { if (my === token) setFoot('<span class="wp-foot-path">' + esc(path) + '</span><span class="wp-foot-hint">图片解码失败，可下载查看</span>'); });
        setFoot('<span class="wp-foot-path" title="' + esc(path) + '">' + esc(path) + '</span><span class="wp-foot-hint">' + fmtSize(blob.size) + '</span>');
        if (opts.flash) flash(true);
        refreshActionButtons();
        return;
      } catch (e) {
        if (my !== token) return;
        showError(path, String((e && e.message) || e));
        return;
      }
    }
    r = await Workspace.readAll(path, MAX_TEXT);
    if (my !== token) return;
    if (!r || !r.ok) { showError(path, (r && r.error) || '读取失败'); return; }
    const text = String(r.text || '');
    const kind = kindOf(path);
    const lines = text ? text.split('\n').length : 0;

    if (kind === 'html') {
      /* 0.27：先组装（内联同工作区 JS / CSS / 图片 + 运行时虚拟文件表），再塞进 srcdoc */
      let asm = null;
      try { asm = await assemble(path, text, {}); }
      catch (e) { asm = { html: text, inlined: [], missing: [], notes: ['组装失败：' + ((e && e.message) || e)], urls: [], vfsCount: 0 }; }
      if (my !== token) { (asm.urls || []).forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) {} }); return; }
      clearBody();
      curAsm = { path: path, inlined: asm.inlined.slice(), missing: asm.missing.slice(), notes: asm.notes.slice(), vfsCount: asm.vfsCount || 0 };
      if (asm.urls && asm.urls.length) curUrls = asm.urls.slice();
      curData = { path: path, kind: 'html', text: text, htmlAsm: asm.html, bytes: r.bytes != null ? r.bytes : text.length, inlined: asm.inlined.length, missing: asm.missing.length };
      const frame = document.createElement('iframe');
      frame.className = 'wp-frame';
      frame.title = baseName(path);
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads');
      frame.srcdoc = asm.html;
      body.appendChild(frame);
      let hint = '沙箱内运行 · 可交互';
      if (asm.inlined.length) hint += ' · 已内联 ' + asm.inlined.length + ' 个工作区文件（' + asm.inlined.slice(0, 4).join('、') + (asm.inlined.length > 4 ? '…' : '') + '）';
      if (asm.missing.length) hint += ' · ⚠ 找不到 ' + asm.missing.join('、');
      if (asm.notes && asm.notes.length) hint += ' · ' + asm.notes[0];
      setFoot('<span class="wp-foot-path" title="' + esc(path) + '">' + esc(path) + '</span>' +
        '<span class="wp-foot-hint' + (asm.missing.length ? ' warn' : '') + '" title="' + esc(hint) + '">' + esc(hint) + '</span>');
      if (opts.flash) flash(true);
      refreshActionButtons();
      return;
    }

    clearBody();
    curData = { path: path, kind: kind, text: text, bytes: r.bytes != null ? r.bytes : text.length };

    if (kind === 'md') {
      const box = document.createElement('div');
      box.className = 'msg-bubble wp-mdbox';
      const md = document.createElement('div');
      md.className = 'md';
      md.innerHTML = window.MD ? MD.render(text) : esc(text);
      box.appendChild(md);
      const wrap = document.createElement('div');
      wrap.className = 'wp-scroll';
      wrap.appendChild(box);
      body.appendChild(wrap);
      setFoot('<span class="wp-foot-path" title="' + esc(path) + '">' + esc(path) + '</span><span class="wp-foot-hint">Markdown · ' + lines + ' 行 · ' + fmtSize(r.bytes != null ? r.bytes : text.length) + '</span>');
    } else {
      const pre = document.createElement('pre');
      pre.className = 'wp-code';
      const lang = CODE_LABEL[extOf(path)];
      pre.dataset.lang = lang || 'text';
      pre.textContent = text || '（空文件）';
      body.appendChild(pre);
      setFoot('<span class="wp-foot-path" title="' + esc(path) + '">' + esc(path) + '</span><span class="wp-foot-hint">' + (lang ? lang + ' · ' : '') + lines + ' 行 · ' + fmtSize(r.bytes != null ? r.bytes : text.length) + '</span>');
    }
    if (opts.flash) flash(true);
    refreshActionButtons();
  }

  function refreshActionButtons() {
    const cur = st.cur;
    const dl = $('#wpDownload');
    if (dl) dl.disabled = !cur;
    const op = $('#wpOpenTab');
    if (op) op.disabled = !cur;
    const rl = $('#wpReload');
    if (rl) rl.disabled = !cur;
  }

  function open(path) {
    const rel = normPath(path);
    if (!rel) { toast('文件路径不对'); return false; }
    if (!canPreview(rel)) {
      toast('这个文件类型不能预览，可以下载后查看');
      return false;
    }
    if (st.tabs.indexOf(rel) < 0) {
      st.tabs.push(rel);
      if (st.tabs.length > MAX_TABS) st.tabs.splice(0, st.tabs.length - MAX_TABS);
    }
    st.cur = rel;
    st.open = true;
    save();
    try { if (window.Party && Party.isOpen && Party.isOpen() && Party.hideDock) Party.hideDock(); } catch (e0) {}
    renderPanel();
    return true;
  }
  function closeTab(path) {
    const i = st.tabs.indexOf(path);
    if (i < 0) return;
    st.tabs.splice(i, 1);
    if (st.cur === path) st.cur = st.tabs[i] || st.tabs[i - 1] || '';
    save();
    renderPanel();
  }
  function close() {
    if (!st.open) return;
    st.open = false;
    token++;
    save();
    const panel = $('#wbPanel');
    if (panel) panel.hidden = true;
    clearBody();
  }
  function toggle() {
    if (st.open) { close(); return; }
    st.open = true;
    save();
    try { if (window.Party && Party.isOpen && Party.isOpen() && Party.hideDock) Party.hideDock(); } catch (e0) {}
    renderPanel();
    if (!st.tabs.length && window.Workspace) { renderEmpty(); refreshActionButtons(); }
  }
  function refresh() { if (!st.open || !st.cur) return; loadCur({ flash: true }); }

  /* 文件被写 / 改后：如果正是侧栏当前打开的文件，自动重新读取并刷新 */
  function notify(path) {
    const rel = normPath(path);
    if (!rel) return;
    if (st.open && st.cur === rel) loadCur({ flash: true });
  }

  /* 0.25：把预览内容包成一个独立可看的 HTML 文档（md / 代码 / 图片用）
     0.27：HTML 用组装后的自包含版本（同工作区 JS / CSS / 图片已内联成 data:） */
  function docForTab(name, kind) {
    if (kind === 'html') return curData.htmlAsm || curData.text || '';
    const title = esc(name);
    if (kind === 'md') {
      const body = window.MD ? MD.render(curData.text || '') : '<pre>' + esc(curData.text || '') + '</pre>';
      return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + title + '</title>' +
        '<style>body{margin:0;padding:34px 20px;background:#f6f0e4;color:#2b2733;font:15px/1.8 "Noto Sans SC","Microsoft YaHei",sans-serif;}' +
        '.md{max-width:820px;margin:0 auto;} pre{background:#fffdf8;padding:12px;border-radius:10px;overflow:auto;}' +
        'code{background:rgba(80,60,40,.08);padding:1px 5px;border-radius:4px;} h1,h2,h3{line-height:1.4;}</style></head' +
        '<body><div class="md">' + body + '</div></body></html>';
    }
    if (kind === 'image' && curUrl) {
      return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + title + '</title>' +
        '<style>html,body{margin:0;height:100%;background:#11121c;}body{display:flex;align-items:center;justify-content:center;}img{max-width:96vw;max-height:96vh;}</style></head>' +
        '<body><img src="' + curUrl + '" alt="' + title + '"></body></html>';
    }
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + title + '</title>' +
      '<style>html,body{margin:0;background:#0e1018;color:#e8ecff;font:13px/1.65 Consolas,"Cascadia Code","Microsoft YaHei UI",monospace;}' +
      'pre{margin:0;padding:22px 24px;white-space:pre-wrap;word-break:break-word;}</style></head>' +
      '<body><pre>' + esc(curData.text || '') + '</pre></body></html>';
  }

  /* 0.25：「在新标签页打开」
     - 桌面端（Electron）之前点了没反应：setWindowOpenHandler 把 window.open 一律 deny，blob:/about:blank 窗口都被拦 → 改走主进程：
       把内容写成 userData/preview-open/ 下的临时 .html，再用系统默认浏览器打开（同样的内容、同样的交互）。
     - 网页版（双击 file:// 打开）之前点完不显示内容：file:// 页面拿 window.open(blob:) 顶层导航会被拦 / 空白 → 改为先开空白页再 document.write 写入内容；
       弹窗被拦时退回 blob: 再试一次。 */
  function openInNewTab() {
    if (!curData) { toast('还没打开文件'); return; }
    const name = baseName(curData.path);
    const kind = curData.kind;
    try {
      if (window.WBDESKTOP && WBDESKTOP.app && typeof WBDESKTOP.app.openPreviewTab === 'function') {
        const html = docForTab(name, kind);
        WBDESKTOP.app.openPreviewTab({ name: name, html: html }).then(function (r) {
          if (r && r.ok) toast('已用默认浏览器在新标签页打开：' + name);
          else toast('打开失败：' + ((r && r.error) || '未知错误'));
        }, function (e) { toast('打开失败：' + ((e && e.message) || e)); });
        return;
      }
      /* 网页版：开空白窗口 → 写入内容（同源继承，不会空页） */
      const w = window.open('', '_blank');
      if (w) {
        try {
          const html = docForTab(name, kind);
          w.document.open();
          w.document.write(html);
          w.document.close();
          return;
        } catch (e1) {
          try { w.close(); } catch (e2) {}
        }
      }
      /* 弹窗被拦 / 写入失败 → 退回 blob: */
      const blob = (kind === 'image' && curUrl) ? null : new Blob([docForTab(name, kind)], { type: 'text/html;charset=utf-8' });
      const url = blob ? URL.createObjectURL(blob) : curUrl;
      const w2 = window.open(url, '_blank');
      if (!w2) toast('浏览器拦住了新标签页，请允许本站弹出窗口后重试');
      if (blob) setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 60000);
    } catch (e) { toast('打开失败：' + ((e && e.message) || e)); }
  }

  function bindUi() {
    if (inited) return;
    inited = true;
    const panel = $('#wbPanel');
    if (!panel) return;
    const bind = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    bindTabWheel();
    bind('wpReload', 'click', refresh);
    bind('wpOpenTab', 'click', openInNewTab);
    bind('wpDownload', 'click', () => { if (st.cur && window.Workspace) Workspace.download(st.cur); });
    bind('wpClose', 'click', close);
    panel.addEventListener('click', (e) => {
      const x = e.target.closest('[data-wp-close]');
      if (x) { e.stopPropagation(); closeTab(x.dataset.wpClose); return; }
      const tab = e.target.closest('[data-wp-tab]');
      if (tab) {
        const p = tab.dataset.wpTab;
        if (p !== st.cur) { st.cur = p; save(); loadCur(); }
        return;
      }
      const pick = e.target.closest('[data-wp-open-file]');
      if (pick) { open(pick.dataset.wpOpenFile); return; }
      const dl = e.target.closest('[data-wp-dl-cur]');
      if (dl && window.Workspace) { Workspace.download(dl.dataset.wpDlCur); return; }
    });

    /* 拖拽调整宽度（桌面） */
    const rz = $('#wpResize');
    if (rz) {
      let startX = 0, startW = 0, moving = false;
      const onMove = (ev) => {
        if (!moving) return;
        const dx = startX - (ev.clientX || 0);
        const max = Math.round(window.innerWidth * 0.62);
        st.width = Math.max(300, Math.min(max, Math.round(startW + dx)));
        applyWidth();
      };
      const onUp = () => {
        if (!moving) return;
        moving = false;
        document.body.classList.remove('wp-resizing');
        save();
      };
      rz.addEventListener('pointerdown', (ev) => {
        if (window.innerWidth <= 960) return;
        ev.preventDefault();
        moving = true; startX = ev.clientX || 0;
        startW = panel.getBoundingClientRect().width;
        document.body.classList.add('wp-resizing');
        try { rz.setPointerCapture(ev.pointerId); } catch (e) {}
      });
      rz.addEventListener('pointermove', onMove);
      rz.addEventListener('pointerup', onUp);
      rz.addEventListener('pointercancel', onUp);
      rz.addEventListener('dblclick', () => { st.width = 0; applyWidth(); save(); });
    }
  }

  function init() {
    bindUi();
    const panel = $('#wbPanel');
    if (!panel) return;
    if (st.open && st.tabs.length) {
      panel.hidden = false;
      renderTabs();
      applyWidth();
      loadCur();
    } else {
      panel.hidden = true;
    }
    refreshActionButtons();
    setTimeout(() => { if (st.open && st.cur) refreshActionButtons(); }, 50);
  }

  init();

  return {
    open: open,
    close: close,
    toggle: toggle,
    refresh: refresh,
    notify: notify,
    isOpen: function () { return !!st.open; },
    current: function () { return st.cur || ''; },
    tabs: function () { return st.tabs.slice(); },
    canPreview: canPreview,
    isHtmlPath: isHtmlPath,
    kindOf: kindOf,
    assemble: assemble,
    checkPage: checkPage,
    _debug: {
      state: function () {
        return {
          open: st.open, tabs: st.tabs.slice(), cur: st.cur, width: st.width,
          panelHidden: !!(document.getElementById('wbPanel') && document.getElementById('wbPanel').hidden),
          hasIframe: !!document.querySelector('#wpBody iframe.wp-frame'),
          hasImg: !!document.querySelector('#wpBody img.wp-img'),
          hasCode: !!document.querySelector('#wpBody pre.wp-code'),
          hasMd: !!document.querySelector('#wpBody .wp-mdbox'),
          iframeSrcdoc: (function () { const f = document.querySelector('#wpBody iframe.wp-frame'); return f ? String(f.srcdoc || '') : ''; })(),
          asm: curAsm ? { inlined: curAsm.inlined.slice(), missing: curAsm.missing.slice(), notes: curAsm.notes.slice(), vfsCount: curAsm.vfsCount } : null,
          foot: (document.getElementById('wpFoot') || {}).textContent || ''
        };
      },
      reset: function () { st = { open: false, tabs: [], cur: '', width: 0 }; save(); renderPanel(); }
    }
  };
})();
