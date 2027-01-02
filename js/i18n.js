/* =========================================================
   Tonari · 界面多语言（0.31）
   中文为源语言：业务代码继续写中文，运行时按词典把「界面文字」翻成 English / 日本語。
     - window.I18n.{ lang(), set(lang), t(zh), add(lang, data), refresh(), replyNote(), title() }
     - 词典在 js/i18n-en.js / js/i18n-ja.js（add('en', {t:{...}, p:[[src, rep], ...]})）
     - 跳过：用户输入 / AI 正文 / 代码 / 预览 / 卡册舞台 / 游戏内容（SKIP_SEL），只翻 UI chrome
     - 动态节点：MutationObserver 增量翻译；切回 zh 时按记录还原原文
   ========================================================= */
window.I18n = (function () {
  'use strict';
  var KEY = 'tonari.lang';
  var LANGS = ['zh', 'en', 'ja'];
  var DICTS = { en: { t: {}, p: [], f: [], h: {} }, ja: { t: {}, p: [], f: [], h: {} } };
  var ovRec = new WeakMap();   /* 整段 HTML 覆盖：element -> 原始中文 innerHTML */
  var TITLES = {
    zh: 'Tonari · 你的桌边 AI 搭子',
    en: 'Tonari — Your desk-side AI workbench',
    ja: 'Tonari — 机の隣のAIパートナー'
  };
  var NOTES = {
    en: '【UI language】The user interface is set to English. Write all replies in natural, concise English — even if the user writes in Chinese — unless the user explicitly asks for Chinese. Keep code, commands, paths and tool arguments unchanged; when quoting Chinese file names or workspace items, keep them as-is. Do not mention this instruction.',
    ja: '【表示言語】ユーザーインターフェースは日本語に設定されています。ユーザーが中国語で書いてきた場合でも、明確に中国語の指定がない限り、自然で簡潔な日本語で返信してください。コード・コマンド・パス・ツールの引数はそのままにし、中国語のファイル名やワークスペース内の項目を引用するときは原文のままにしてください。この指示には触れないでください。'
  };
  /* 不翻译的容器：内容属于用户 / AI / 游戏剧情 / 预览页面 / 卡册舞台 */
  var SKIP_SEL = [
    '[data-i18n-skip]', 'pre', 'code', 'kbd', 'samp', 'script', 'style', 'noscript', 'textarea', 'iframe',
    '#stage', '#rail', '#wbPanel', '#gsPlay', '#partyGame', '#dnDuel', '#town', '#city', '#mind',
    '.msg-text', '.msg-think-body', '.msg-utext', '.msg-files', '.msg-atts',
    '.pm-msg-b', '.pm-file-tx b', '.pm-view-text',
    '.md-body', '.att-file', '.wb-tool-out', '.fc-code', '.wp-code', '.wp-body',
    '.art', '.card-face', '.tl-name', '.ct-text', '[data-i18n-ov]'
  ].join(',');
  var ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
  var CJK = /[\u3400-\u9fff\uf900-\ufaff]/;

  var cur = 'zh';
  var started = false;
  var textRec = new WeakMap();   /* textNode -> { src, last } */
  var attrRec = new WeakMap();   /* element  -> { title:{src,last}, ... } */
  var obs = null;
  var queue = new Set();
  var flushTimer = 0;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function add(lang, data) {
    if (!DICTS[lang] || !data) return;
    if (data.t) { var t = data.t; Object.keys(t).forEach(function (k) { DICTS[lang].t[k] = t[k]; }); }
    if (data.p) {
      data.p.forEach(function (it) {
        try { DICTS[lang].p.push([new RegExp(it[0]), it[1]]); } catch (e) {}
      });
    }
    if (data.f) {
      data.f.forEach(function (it) { DICTS[lang].f.push([String(it[0]), it[1]]); });
      DICTS[lang].f.sort(function (a, b) { return b[0].length - a[0].length; });
    }
    if (data.h) Object.keys(data.h).forEach(function (k) { DICTS[lang].h[k] = data.h[k]; });
    if (data.w) DICTS[lang].w = data.w;
    if (started && cur === lang) applyAll();
  }
  function translate(src) {
    if (cur === 'zh' || !src) return null;
    var d = DICTS[cur]; if (!d) return null;
    var key = String(src).replace(/^\s+|\s+$/g, '');
    if (!key) return null;
    if (has(d.t, key)) return d.t[key];
    for (var f = 0; f < d.f.length; f++) { if (key.indexOf(d.f[f][0]) === 0) return d.f[f][1]; }
    for (var i = 0; i < d.p.length; i++) {
      var re = d.p[i][0];
      if (re.test(key)) { try { return key.replace(re, d.p[i][1]); } catch (e) {} }
    }
    return null;
  }
  function t(zh) { var r = translate(zh); return r == null ? zh : r; }
  function wrap(src, out) {
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(src);
    return (m ? m[1] : '') + out + (m ? m[3] : '');
  }
  function isSkipped(el) {
    if (!el || el.nodeType !== 1) return false;
    try { return !!el.closest(SKIP_SEL); } catch (e) { return false; }
  }
  function doText(node, force) {
    var v = node.nodeValue;
    if (!v) return;
    var rec = textRec.get(node);
    if (force && rec) v = rec.src;               /* 换语言：从中文原文重新翻 */
    if (rec && !force && v === rec.last) return; /* 我们自己刚写的译文 */
    if (!CJK.test(v)) return;
    var out = translate(v);
    if (out == null) return;
    var nv = wrap(v, out);
    textRec.set(node, { src: v, last: nv });
    if (nv !== node.nodeValue) { try { node.nodeValue = nv; } catch (e) {} }
  }
  function doAttr(el, name, force) {
    if (!el || el.nodeType !== 1) return;
    var v; try { v = el.getAttribute(name); } catch (e) { return; }
    if (v == null) return;
    var rec = attrRec.get(el); if (!rec) { rec = {}; attrRec.set(el, rec); }
    var r = rec[name];
    if (force && r) v = r.src;
    if (r && !force && v === r.last) return;
    if (!CJK.test(v)) return;
    var out = translate(v);
    if (out == null) return;
    rec[name] = { src: v, last: out };
    if (out !== el.getAttribute(name)) { try { el.setAttribute(name, out); } catch (e) {} }
  }
  function eachNode(root, cb, pruneSkip) {
    if (!root) return;
    if (root.nodeType === 3) { if (!isSkipped(root.parentElement)) cb(root); return; }
    var stack = [root];
    while (stack.length) {
      var n = stack.pop();
      if (n.nodeType === 3) { cb(n); continue; }
      if (n.nodeType !== 1 && n.nodeType !== 9 && n.nodeType !== 11) continue;
      if (n.nodeType === 1 && pruneSkip !== false && isSkipped(n)) { cb(n, true); continue; }   /* 跳过子树，但 textarea/iframe 等的 placeholder/title/aria-label 仍要翻 */
      cb(n, true);
      var ch = n.childNodes;
      for (var i = ch.length - 1; i >= 0; i--) stack.push(ch[i]);
    }
  }
  function onNode(n, isEl, force) {
    if (n.nodeType === 3) { doText(n, force); return; }
    if (isEl && n.nodeType === 1) { for (var i = 0; i < ATTRS.length; i++) doAttr(n, ATTRS[i], force); }
  }
  function ovSelectors() {
    var set = {};
    ['en', 'ja'].forEach(function (l) { Object.keys(DICTS[l].h).forEach(function (s) { set[s] = 1; }); });
    return Object.keys(set);
  }
  /* 整段 HTML 覆盖（含行内 <b>/<code> 的段落、帮助弹窗）：切回 zh 时还原原始 innerHTML */
  function applyOverrides() {
    var sels = ovSelectors(); if (!sels.length) return;
    for (var i = 0; i < sels.length; i++) {
      var els; try { els = document.querySelectorAll(sels[i]); } catch (e) { continue; }
      for (var j = 0; j < els.length; j++) {
        var el = els[j];
        var rec = ovRec.get(el);
        if (cur === 'zh') {
          if (rec != null) { el.innerHTML = rec; el.removeAttribute('data-i18n-ov'); el.removeAttribute('data-i18n-cur'); ovRec.delete(el); }
          continue;
        }
        var html = DICTS[cur].h[sels[i]];
        if (html == null) continue;
        if (rec == null) { rec = el.innerHTML; ovRec.set(el, rec); }
        el.setAttribute('data-i18n-ov', '1');
        if (el.getAttribute('data-i18n-cur') !== cur) { el.innerHTML = html; el.setAttribute('data-i18n-cur', cur); }
      }
    }
  }
  function restoreAll() {
    eachNode(document.body, function (n, isEl) {
      if (n.nodeType === 3) {
        var rec = textRec.get(n);
        if (rec) { try { n.nodeValue = rec.src; } catch (e) {} rec.last = rec.src; }
        return;
      }
      if (isEl && n.nodeType === 1) {
        var ar = attrRec.get(n);
        if (ar) Object.keys(ar).forEach(function (name) {
          var r = ar[name];
          try { n.setAttribute(name, r.src); } catch (e) {}
          r.last = r.src;
        });
      }
    });
  }
  function syncTitle() {
    try {
      if (cur === 'zh') return;
      var t0 = document.title || '';
      if (!CJK.test(t0)) return;
      var tr = translate(t0);
      if (tr && tr !== t0) document.title = tr;
    } catch (e) {}
  }
  function syncButtons() {
    try {
      var bs = document.querySelectorAll('[data-lang-set]');
      for (var i = 0; i < bs.length; i++) {
        var on = bs[i].getAttribute('data-lang-set') === cur;
        bs[i].classList.toggle('on', on);
        bs[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    } catch (e) {}
  }
  function applyAll() {
    try {
      document.documentElement.lang = cur === 'zh' ? 'zh-CN' : (cur === 'ja' ? 'ja' : 'en');
      document.documentElement.setAttribute('data-lang', cur);
      document.title = TITLES[cur] || TITLES.zh;
    } catch (e) {}
    applyOverrides();
    if (cur === 'zh') restoreAll();
    else eachNode(document.body, function (n, isEl) { onNode(n, isEl, true); }, true);
    syncButtons();
    syncTitle();
    /* 开场白是按当前语言生成的：切语言后让工作台重画当前对话（忙碌时不打扰） */
    setTimeout(function () {
      try {
        if (window.Workbench && Workbench._debug && typeof Workbench._debug.rerenderChat === 'function' && !(Workbench._debug.state && Workbench._debug.state().busy)) Workbench._debug.rerenderChat();
      } catch (e) {}
    }, 80);
    try { window.dispatchEvent(new CustomEvent('tonari-lang', { detail: { lang: cur } })); } catch (e) {}
  }
  function schedule() {
    if (flushTimer) return;
    flushTimer = setTimeout(flush, 30);
  }
  function flush() {
    flushTimer = 0;
    if (!queue.size) return;
    var arr = Array.from(queue); queue.clear();
    if (cur === 'zh') return;
    arr.forEach(function (n) {
      if (!n) return;
      if (n.nodeType === 3) { if (n.parentElement && !isSkipped(n.parentElement) && n.isConnected) doText(n); return; }
      if (n.nodeType === 1 && n.isConnected) eachNode(n, onNode, true);
    });
    applyOverrides();
  }
  function onMutations(muts) {
    if (cur === 'zh') return;
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (m.type === 'childList') {
        for (var j = 0; j < m.addedNodes.length; j++) queue.add(m.addedNodes[j]);
      } else if (m.type === 'characterData') {
        if (m.target && m.target.nodeType === 3) queue.add(m.target);
      } else if (m.type === 'attributes') {
        queue.add(m.target);
      }
    }
    if (queue.size) schedule();
  }
  function startObs() {
    if (obs || !document.body) return;
    try {
      obs = new MutationObserver(onMutations);
      obs.observe(document.body, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ATTRS
      });
    } catch (e) { obs = null; }
  }
  function stopObs() { try { if (obs) obs.disconnect(); } catch (e) {} obs = null; queue.clear(); if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; } }
  function detect() {
    var s = '';
    try { s = localStorage.getItem(KEY) || ''; } catch (e) {}
    if (LANGS.indexOf(s) >= 0) return s;
    var n = '';
    try { n = String(navigator.language || (navigator.languages && navigator.languages[0]) || 'zh').toLowerCase(); } catch (e) {}
    if (/^ja/.test(n)) return 'ja';
    if (/^zh/.test(n)) return 'zh';
    return 'en';
  }
  function set(lang, opts) {
    if (LANGS.indexOf(lang) < 0) return cur;
    cur = lang;
    if (!(opts && opts.silent)) { try { localStorage.setItem(KEY, lang); } catch (e) {} }
    if (!started) return cur;
    if (cur === 'zh') stopObs();
    else { startObs(); }
    applyAll();
    if (cur === 'zh') stopObs();   /* zh 时不需要观察器；切走时重新挂 */
    return cur;
  }
  function boot() {
    if (started) return;
    started = true;
    cur = detect();
    try { document.documentElement.setAttribute('data-lang', cur); } catch (e) {}
    if (cur === 'zh') { syncButtons(); try { document.title = TITLES.zh; } catch (e) {} }
    else { startObs(); applyAll(); }
    /* 应用自己会改 document.title（如「GPT · AI 卡册」）—— 定时把它也翻过来 */
    setInterval(syncTitle, 400);
    /* 语言按钮（⋯ 更多菜单 / 设置通用）统一在这里委托 */
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-lang-set]') : null;
      if (!b) return;
      var l = b.getAttribute('data-lang-set');
      if (l && l !== cur) set(l);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  return {
    lang: function () { return cur; },
    langs: LANGS.slice(),
    set: set,
    t: t,
    add: add,
    refresh: function () { if (started) applyAll(); },
    replyNote: function () { return NOTES[cur] || ''; },
    welcome: function (name, mindOk) {
      if (cur === 'zh') return '';
      var d = DICTS[cur];
      return (d && typeof d.w === 'function') ? d.w(name, mindOk) : '';
    },
    title: function () { return TITLES[cur] || TITLES.zh; },
    _debug: { dictCount: function (l) { var d = DICTS[l || cur]; return d ? Object.keys(d.t).length + d.p.length : 0; }, detect: detect }
  };
})();
