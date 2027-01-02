/* =========================================================
   AI 工作台 · 设置中心（0.14）
   设置中心：左侧分类 + 右侧面板，全部真实生效
     通用：对话字号、界面动效、界面语言（信息）
     外观：对话背景（5 套渐变 / 自定义图片 / 图片链接）+ 模糊 / 压暗 / 气泡底色强度
     智能体：允许工具、单轮最多步数、写网页自动侧栏预览、报错自动展开、本地桥接
     对话：发送键（Enter / Ctrl+Enter）、上下文携带历史条数
     模型：各角色接通状态 + 跳转接口设置
     快捷键：速查表
     数据与安全：存储占用、导出 / 导入备份、清空虚拟工作区、清空对话、重置设置
     关于：版本与说明
   - 存 localStorage：ai-wb-ui-v1
   ========================================================= */
window.Settings = (function () {
  'use strict';

  const KEY = 'ai-wb-ui-v1';
  const VERSION = '0.35.0';
  const TAB_KEY = 'ai-wb-set-tab';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const BG_IDS = ['aurora', 'deep', 'forest', 'paper', 'black', 'image', 'url'];
  const BG_PRESETS = [
    { id: 'aurora', name: '默认极光', cls: 'sbg-aurora' },
    { id: 'deep', name: '深海蓝', cls: 'sbg-deep' },
    { id: 'forest', name: '墨绿', cls: 'sbg-forest' },
    { id: 'paper', name: '暖褐', cls: 'sbg-paper' },
    { id: 'black', name: '纯黑', cls: 'sbg-black' },
    { id: 'image', name: '自定义图片', cls: 'sbg-image' }
  ];

  const DEFAULTS = {
    v: 1,
    general: { fontSize: 13.5, motion: true, notify: true },
    look: { theme: 'dark', accent: 'blue', bg: 'aurora', img: '', url: '', blur: 0, dim: 32, bubble: 1 },
    agent: { maxSteps: 48, autoPreview: true, autoOpenErr: true, fallback: true, permConfirm: true, autoContinue: true, trustedTools: [], custom: '' },
    chat: { enterSend: true, ctxN: 24, ctxWindow: 131072, autoRead: false, ttsRate: 1, showCost: true }
  };

  const THEMES = ['dark', 'light', 'auto'];
  const THEME_LABEL = { dark: '深色', light: '浅色', auto: '跟随系统' };
  const ACCENTS = [
    { id: 'blue', name: '极光蓝', a: '#5b8cff', b: '#a8d4ff' },
    { id: 'violet', name: '星云紫', a: '#8b6cff', b: '#d2c4ff' },
    { id: 'green', name: '薄荷绿', a: '#2fb583', b: '#a8f0cf' },
    { id: 'orange', name: '落日橙', a: '#ee8437', b: '#ffd0a0' },
    { id: 'rose', name: '蔷薇粉', a: '#e85c84', b: '#ffc0d2' },
    { id: 'gold', name: '琥珀金', a: '#c28c24', b: '#ffe1a0' }
  ];

  const TABS = [
    { id: 'general', ico: '⚙', label: '通用' },
    { id: 'profile', ico: '👤', label: '档案' },
    { id: 'look', ico: '🎨', label: '外观' },
    { id: 'agent', ico: '🤖', label: '智能体' },
    { id: 'schedule', ico: '⏰', label: '定时任务' },
    { id: 'mcp', ico: '🔌', label: 'MCP' },
    { id: 'chat', ico: '💬', label: '对话' },
    { id: 'models', ico: '🧠', label: '模型' },
    { id: 'desktop', ico: '🖥', label: '桌面与桌宠' },
    { id: 'keys', ico: '⌨', label: '快捷键' },
    { id: 'data', ico: '🛡', label: '数据与安全' },
    { id: 'about', ico: 'ℹ', label: '关于' }
  ];
  function visibleTabs() {
    return TABS.filter(function (t) { return t.id !== 'desktop' || !!window.WBDESKTOP; });
  }

  const clone = (o) => JSON.parse(JSON.stringify(o));
  function mergeInto(base, extra) {
    if (!extra || typeof extra !== 'object') return base;
    Object.keys(extra).forEach((k) => {
      const v = extra[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) mergeInto(base[k], v);
      else if (v !== undefined) base[k] = v;
    });
    return base;
  }
  function clampNum(v, a, b, d) {
    v = Number(v);
    if (!isFinite(v)) return d;
    return Math.max(a, Math.min(b, v));
  }
  function sanitize(d) {
    d.v = 1;
    d.general = d.general || {};
    d.general.fontSize = Math.round(clampNum(d.general.fontSize, 12, 18, 13.5) * 2) / 2;
    d.general.motion = d.general.motion !== false;
    d.general.notify = d.general.notify !== false;
    d.look = d.look || {};
    d.look.theme = THEMES.indexOf(d.look.theme) >= 0 ? d.look.theme : 'dark';
    if (!ACCENTS.some(function (x) { return x.id === d.look.accent; })) d.look.accent = 'blue';
    if (BG_IDS.indexOf(d.look.bg) < 0) d.look.bg = 'aurora';
    d.look.img = typeof d.look.img === 'string' && /^data:image\//.test(d.look.img) ? d.look.img : '';
    d.look.url = typeof d.look.url === 'string' && /^https?:\/\//i.test(d.look.url.trim()) ? d.look.url.trim() : '';
    if (d.look.bg === 'image' && !d.look.img) d.look.bg = 'aurora';
    if (d.look.bg === 'url' && !d.look.url) d.look.bg = 'aurora';
    d.look.blur = Math.round(clampNum(d.look.blur, 0, 24, 0));
    d.look.dim = Math.round(clampNum(d.look.dim, 0, 85, 32));
    d.look.bubble = Math.round(clampNum(d.look.bubble, 0.4, 2.2, 1) * 10) / 10;
    d.agent = d.agent || {};
    d.agent.maxSteps = Math.round(clampNum(d.agent.maxSteps, 4, 200, 48));
    /* 0.24 迁移：旧默认 24 步 → 新默认 48 步（只迁一次；自己改成别的值不动） */
    if (!d.agent.segV2) { if (d.agent.maxSteps === 24) d.agent.maxSteps = 48; d.agent.segV2 = true; }
    d.agent.autoPreview = d.agent.autoPreview !== false;
    d.agent.autoOpenErr = d.agent.autoOpenErr !== false;
    d.agent.fallback = d.agent.fallback !== false;
    d.agent.permConfirm = d.agent.permConfirm !== false;
    d.agent.autoContinue = d.agent.autoContinue !== false;
    d.agent.custom = typeof d.agent.custom === 'string' ? d.agent.custom.slice(0, 3000) : '';
    /* 0.28：权限弹窗里选了「以后都允许」的工具（最多 20 个） */
    d.agent.trustedTools = Array.isArray(d.agent.trustedTools) ? d.agent.trustedTools.filter(function (x) { return typeof x === 'string' && x; }).slice(0, 20) : [];
    d.chat = d.chat || {};
    d.chat.enterSend = d.chat.enterSend !== false;
    d.chat.ctxN = Math.round(clampNum(d.chat.ctxN, 6, 60, 24));
    /* 0.27：上下文窗口 8K–1M（默认 128K），按 1K 对齐 */
    d.chat.ctxWindow = Math.round(clampNum(d.chat.ctxWindow, 8192, 1048576, 131072) / 1024) * 1024;
    if (d.chat.ctxWindow < 8192) d.chat.ctxWindow = 8192;
    d.chat.autoRead = d.chat.autoRead === true;
    d.chat.ttsRate = Math.round(clampNum(d.chat.ttsRate, 0.6, 1.6, 1) * 10) / 10;
    d.chat.showCost = d.chat.showCost !== false;
    return d;
  }
  function load() {
    const d = clone(DEFAULTS);
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (raw && typeof raw === 'object') mergeInto(d, raw);
    } catch (e) {}
    return sanitize(d);
  }
  let db = load();
  let tab = 'general';
  try {
    const t = localStorage.getItem(TAB_KEY);
    if (visibleTabs().some(function (x) { return x.id === t; })) tab = (t === 'desktop' && !window.WBDESKTOP) ? 'general' : t;
  } catch (e) {}
  const listeners = [];

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e) { return false; }
  }
  function emit() {
    listeners.forEach((fn) => { try { fn(db); } catch (e) {} });
  }
  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }
  function getPath(o, path) {
    return String(path || '').split('.').reduce((a, k) => (a && a[k] !== undefined ? a[k] : undefined), o);
  }
  function buildPatch(path, value) {
    const parts = String(path || '').split('.');
    const root = {};
    let cur = root;
    parts.forEach((k, i) => {
      if (i === parts.length - 1) cur[k] = value;
      else { cur[k] = {}; cur = cur[k]; }
    });
    return root;
  }
  function set(patch) {
    const prev = clone(db);
    mergeInto(db, patch || {});
    sanitize(db);
    if (!save()) {
      db = prev;
      apply();
      toast('保存失败：本地存储空间不足（背景图太大或旧对话占满了），换张小一点的图或清理旧对话');
      return false;
    }
    apply();
    emit();
    return true;
  }
  function resetAll() {
    db = clone(DEFAULTS);
    try { localStorage.removeItem(KEY); } catch (e) {}
    apply();
    emit();
  }

  function toast(msg) {
    if (window.Workbench && Workbench.bridge && Workbench.bridge.toast) { try { Workbench.bridge.toast(msg); return; } catch (e) {} }
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function sfx(n) { if (window.Sfx) { try { Sfx.play(n); } catch (e) {} } }

  function hintText() {
    return db.chat.enterSend ? 'Enter 发送 · Shift+Enter 换行' : 'Ctrl+Enter 发送 · Enter 换行';
  }
  function sendKeyName() { return db.chat.enterSend ? 'Enter' : 'Ctrl+Enter'; }

  /* ---------------- 应用到界面 ---------------- */
  function effectiveTheme() {
    if (db.look.theme === 'auto') {
      try { return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (e) { return 'dark'; }
    }
    return db.look.theme === 'light' ? 'light' : 'dark';
  }
  let themeMediaBound = false;
  function apply() {
    const rootEl = document.documentElement;
    try {
      rootEl.dataset.theme = effectiveTheme();
      rootEl.dataset.themePref = db.look.theme;
      const acc = ACCENTS.find(function (x) { return x.id === db.look.accent; }) || ACCENTS[0];
      rootEl.style.setProperty('--accent', acc.a);
      rootEl.style.setProperty('--accent2', acc.b);
    } catch (e) {}
    if (!themeMediaBound) {
      themeMediaBound = true;
      try {
        const mq = window.matchMedia('(prefers-color-scheme: light)');
        const onMq = function () {
          if (db.look.theme !== 'auto') return;
          apply();
          if (isOpen() && tab === 'look') renderPane();
        };
        if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
      } catch (e) {}
    }
    const wb = document.getElementById('workbench');
    if (wb) {
      wb.style.setProperty('--wb-fs', db.general.fontSize + 'px');
      wb.style.setProperty('--wb-bub-k', String(db.look.bubble));
      wb.classList.toggle('no-motion', !db.general.motion);
      ['bg-aurora', 'bg-deep', 'bg-forest', 'bg-paper', 'bg-black', 'bg-image', 'bg-url'].forEach((c) => wb.classList.remove(c));
      wb.classList.add('bg-' + db.look.bg);
      const bgEl = document.getElementById('wbBgImg');
      if (bgEl) {
        let url = '';
        if (db.look.bg === 'image') url = db.look.img;
        else if (db.look.bg === 'url') url = db.look.url;
        if (url) {
          const dim = Math.round(db.look.dim) / 100;
          bgEl.style.backgroundImage = 'linear-gradient(rgba(6,7,15,' + dim + '), rgba(6,7,15,' + dim + ')), url("' + String(url).replace(/"/g, '%22') + '")';
          bgEl.style.filter = db.look.blur > 0 ? 'blur(' + db.look.blur + 'px)' : 'none';
        } else {
          bgEl.style.backgroundImage = '';
          bgEl.style.filter = 'none';
        }
      }
    }
    const kb = hintText();
    document.querySelectorAll('.wb-kbd').forEach((el) => { el.textContent = kb; });
  }

  /* ---------------- 设置界面 ---------------- */
  let bound = false;
  let armTimer = 0;

  function fmtVal(path, v) {
    if (path === 'general.fontSize') return Number(v) + ' px';
    if (path === 'look.blur') return Number(v) + ' px';
    if (path === 'look.dim') return Number(v) + '%';
    if (path === 'look.bubble') return '× ' + Number(v).toFixed(1);
    if (path === 'agent.maxSteps') return Number(v) + ' 步';
    if (path === 'chat.ctxN') return Number(v) + ' 条';
    if (path === 'chat.ctxWindow') return (window.CtxWin ? CtxWin.fmt(v) : Math.round(Number(v) / 1024) + 'K');
    if (path === 'chat.ttsRate') return '× ' + Number(v).toFixed(1);
    return String(v);
  }
  function rangeRow(label, desc, path, min, max, step) {
    const v = getPath(db, path);
    return '<div class="set-row"><div class="set-row-txt"><b>' + label + '</b><p>' + desc + '</p></div>' +
      '<div class="set-row-ctl"><input type="range" class="set-range" data-set="' + path + '" data-type="num" min="' + min + '" max="' + max + '" step="' + step + '" value="' + v + '" aria-label="' + label + '">' +
      '<b class="set-val" data-out="' + path + '">' + fmtVal(path, v) + '</b></div></div>';
  }
  function switchRow(label, desc, togglePath, pressed, extra) {
    return '<div class="set-row"><div class="set-row-txt"><b>' + label + '</b><p>' + desc + '</p></div>' +
      '<div class="set-row-ctl"' + (extra || '') + '><button type="button" class="set-sw" data-toggle="' + togglePath + '" aria-pressed="' + (pressed ? 'true' : 'false') + '" aria-label="' + label + '"></button></div></div>';
  }
  /* 桌面端专用行 */
  function dSwitch(label, desc, key, on) {
    return '<div class="set-row"><div class="set-row-txt"><b>' + label + '</b><p>' + desc + '</p></div>' +
      '<div class="set-row-ctl"><button type="button" class="set-sw" data-dtoggle="' + key + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + label + '"></button></div></div>';
  }
  function fmtD(key, v) {
    v = Number(v);
    if (key === 'scale') return String(Math.round(v * 100) / 100) + '×';
    if (key === 'opacity') return Math.round(v * 100) + '%';
    return String(v);
  }
  function dRange(label, desc, key, min, max, step) {
    const v = Number(getD(key));
    return '<div class="set-row"><div class="set-row-txt"><b>' + label + '</b><p>' + desc + '</p></div>' +
      '<div class="set-row-ctl"><input type="range" class="set-range" data-drange="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + v + '" aria-label="' + label + '">' +
      '<b class="set-val" data-dout="' + key + '">' + fmtD(key, v) + '</b></div></div>';
  }
  function prettyAccel(a) { return String(a || '').replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl').replace(/\+/g, ' + '); }

  function desktopState() {
    if (!window.WBDESKTOP) return null;
    try { return WBDESKTOP.app.info() || null; } catch (e) { return null; }
  }
  function getD(key) {
    const st = desktopState();
    if (!st || !st.pet) return 1;
    return st.pet[key];
  }
  function paneHtml(id) {
    if (id === 'profile') return (window.WBProfile && typeof WBProfile.paneHtml === 'function') ? WBProfile.paneHtml() : '<p class="set-note">档案模块未加载。</p>';
    if (id === 'schedule') return (window.WBCron && typeof WBCron.paneHtml === 'function') ? WBCron.paneHtml() : '<p class="set-note">定时任务模块未加载。</p>';
    if (id === 'general') {
      return '<h3 class="set-pane-h">通用</h3><p class="set-pane-sub">对话区的阅读舒适度与界面表现。</p>' +
        '<div class="set-sec"><div class="set-sec-h"><b>显示</b><span>改动立即生效并自动保存</span></div>' +
        rangeRow('对话正文字号', '只影响对话气泡里的文字大小（12–18 px），代码块与工具卡片不变。', 'general.fontSize', 12, 18, 0.5) +
        switchRow('界面动效', '消息淡入、弹层过渡、打字光标等动画。电脑卡顿或不喜欢动效时可以关掉。', 'general.motion', db.general.motion) +
        switchRow('回复完成时发系统通知（窗口在后台时）', 'AI 回复好了而窗口没在前台时，弹一条系统通知；桌面端用 Windows 原生通知，浏览器里会先请求通知权限。', 'general.notify', db.general.notify) +
        '<div class="set-row"><div class="set-row-txt"><b>界面语言 · Language</b><p>简体中文 / English / 日本語，点一下立即切换并记住。界面文字实时翻译；卡册故事、千核市剧情、游戏正文与更新日志仍是中文原文。</p></div><div class="set-row-ctl"><span class="set-seg" id="setLangSeg" role="group" aria-label="界面语言"><button type="button" data-lang-set="zh">简体中文</button><button type="button" data-lang-set="en">English</button><button type="button" data-lang-set="ja">日本語</button></span></div></div>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>给用户的提示</b><span>工具与桥接</span></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>接口与工作区</b><p>每个角色的 API Key、协议、思考强度在顶栏「接口设置」；本地文件夹桥接与工具开关在「🗂 工作区」或本设置「智能体」里。</p></div><div class="set-row-ctl"><button type="button" class="set-btn ghost" data-act="open-api-cur">配置当前角色接口</button></div></div>' +
        '</div>';
    }
    if (id === 'look') {
      const curBg = db.look.bg;
      let sw = '<div class="set-bgs">';
      BG_PRESETS.forEach((b) => {
        const sel = curBg === b.id || (b.id === 'image' && curBg === 'url');
        sw += '<button type="button" class="set-bg ' + b.cls + (sel ? ' on' : '') + '" data-choice="look.bg" data-val="' + b.id + '"' + (b.id === 'image' && curBg === 'url' ? ' data-url-cur="1"' : '') + ' aria-label="' + b.name + '" aria-pressed="' + (sel ? 'true' : 'false') + '"><span>' + b.name + '</span></button>';
      });
      sw += '</div>';
      const hasImg = !!(db.look.img || db.look.url);
      const thumb = db.look.img || db.look.url || '';
      const isImgBg = curBg === 'image' && db.look.img;
      const isUrlBg = curBg === 'url' && db.look.url;
      const effTheme = effectiveTheme();
      let accSw = '';
      ACCENTS.forEach(function (a) {
        const on = db.look.accent === a.id;
        accSw += '<button type="button" class="set-accent' + (on ? ' on' : '') + '" data-choice="look.accent" data-val="' + a.id + '" title="' + a.name + '" aria-label="' + a.name + '" aria-pressed="' + (on ? 'true' : 'false') + '" style="--sw:' + a.a + ';--sw2:' + a.b + '"><i></i></button>';
      });
      return '<h3 class="set-pane-h">外观</h3><p class="set-pane-sub">换主题配色与对话背景，或者调一调让文字更好读。</p>' +
        '<div class="set-sec"><div class="set-sec-h"><b>主题与强调色</b><span>当前显示：' + (effTheme === 'light' ? '浅色' : '深色') + '（' + (THEME_LABEL[db.look.theme] || '深色') + '）</span></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>界面配色</b><p>深色（默认）/ 浅色（米纸色，和设置面板一致）/ 跟随系统。卡册、工作台、侧栏、弹窗都会跟着变；千核市街道画面保留自己的美术配色。</p></div>' +
        '<div class="set-row-ctl"><span class="set-seg" data-seg="look.theme">' +
        '<button type="button" data-val="dark" class="' + (db.look.theme === 'dark' ? 'on' : '') + '">深色</button>' +
        '<button type="button" data-val="light" class="' + (db.look.theme === 'light' ? 'on' : '') + '">浅色</button>' +
        '<button type="button" data-val="auto" class="' + (db.look.theme === 'auto' ? 'on' : '') + '">跟随系统</button>' +
        '</span></div></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>强调色</b><p>按钮、选中态、进度条、卡册光晕用的颜色（六种氛围）。</p></div><div class="set-row-ctl"><div class="set-accents">' + accSw + '</div></div></div>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>对话背景</b><span>当前：' + (isImgBg ? '本地图片' : (isUrlBg ? '图片链接' : (BG_PRESETS.find((x) => x.id === curBg) || {}).name || '默认极光')) + '</span></div>' +
        sw +
        '<div class="set-bg-extra">' +
        '<div class="set-bg-line">' +
        (thumb ? '<div class="set-bg-thumb" style="background-image:url(&quot;' + esc(thumb) + '&quot;)" title="当前自定义背景"></div>' : '') +
        '<button type="button" class="set-btn" data-act="pick-bg">🖼 本地上传图片…</button>' +
        '<input type="file" id="setBgFile" accept="image/*" hidden>' +
        (hasImg ? '<button type="button" class="set-btn ghost" data-act="clear-bg">清除自定义背景</button>' : '') +
        '</div>' +
        '<div class="set-bg-line"><input type="text" class="set-input" id="setBgUrl" spellcheck="false" placeholder="或贴一个图片直链：https://…" value="' + esc(db.look.url || '') + '"><button type="button" class="set-btn" data-act="apply-bg-url">用这条链接</button></div>' +
        '<p class="set-note">本地上传的图片会自动压缩到长边 ≤1600px 并以 JPEG 存进这台电脑的浏览器（不上传云端）；若提示保存失败，换一张小一点的图。</p>' +
        '</div></div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>背景调节</b><span>只有自定义图片时模糊 / 压暗才起作用</span></div>' +
        rangeRow('背景模糊', '把图片背景柔化（0–24 px），让文字更清楚。', 'look.blur', 0, 24, 1) +
        rangeRow('背景压暗', '在图片上盖一层深色蒙版（0–85%）。', 'look.dim', 0, 85, 1) +
        rangeRow('气泡底色强度', 'AI 回复气泡的底色浓度（×0.4 更透，×2.2 更实）。背景很花时调高一点更易读。', 'look.bubble', 0.4, 2.2, 0.1) +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>恢复</b><span></span></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>恢复默认外观</b><p>背景回到「默认极光」，模糊 / 压暗 / 气泡强度回到初始值。</p></div><div class="set-row-ctl"><button type="button" class="set-btn ghost" data-act="reset-look">恢复默认外观</button></div></div>' +
        '</div>';
    }
    if (id === 'agent') {
      const tools = !!(window.Workspace && Workspace.toolsEnabled());
      const bi = window.Workspace && Workspace.bridgeInfo ? Workspace.bridgeInfo() : null;
      const bridgeTxt = bi ? ('已连接本地桥接 · ' + esc((bi.info && bi.info.root) || '')) : '未连接本地桥接 · 当前用浏览器虚拟工作区（文件可读写 / 预览 / 下载，不能跑 shell）';
      return '<h3 class="set-pane-h">智能体</h3><p class="set-pane-sub">AI 动手干活：这些选项决定它能走多远、怎么展示过程。</p>' +
        '<div class="set-sec"><div class="set-sec-h"><b>工具与步数</b><span>Agent 循环</span></div>' +
        switchRow('允许 AI 调用工具（Agent 模式）', '读写工作区文件、改代码、执行命令、抓网页、搜索、跑 JS、列待办。关闭后它只聊天、不动文件。', 'ws.tools', tools) +
        rangeRow('单段最多工具步数', '一段里模型最多连续调用多少步工具（4–200，默认 48）。到顶不再硬停：下面开着「自动续段」时会自动接着跑（最多再续 6 段，单轮总步数硬顶 300 步）；全部用完才标「步数上限」并给「▶ 继续」按钮，不会丢内容。', 'agent.maxSteps', 4, 200, 1) +
        switchRow('到单段上限自动续段（0.24）', '默认开启：一段步数到顶后自动把「继续、别停半路」的提醒塞进工具结果，让模型接着跑，不再每次 24 步就停下等你点继续。关掉后回到旧行为（到单段上限就停，需手动点「▶ 继续」）。怕费用失控时可关掉或调小上面的步数。', 'agent.autoContinue', db.agent.autoContinue) +
        switchRow('执行命令 / 删除 / 移动前先问我（0.23）', '默认开启：Agent 想运行 shell 命令（run_command）、跑 Node / Python（run_node / run_python）、启动后台任务（job）、删除文件（delete_file）、移动 / 重命名（move_file）或回滚快照（rollback_snapshot）前，会先弹出确认框：拒绝 / 允许一次 / 本轮对话全部允许 / 以后都允许此工具（0.28，持久记住）/ 允许完全访问（以后所有敏感操作都不再问，持久化）。关闭这个开关 = 完全访问模式，不推荐，可随时在这里重新打开。定时任务保持自动放行。', 'agent.permConfirm', db.agent.permConfirm) +
        (function () {
          const tt = Array.isArray(db.agent.trustedTools) ? db.agent.trustedTools : [];
          const memN = (window.WBMemory && WBMemory.count) ? WBMemory.count() : 0;
          return '<div class="set-row"><div class="set-row-txt"><b>已记住放行的工具（0.28）</b><p>' +
            (tt.length ? ('权限弹窗里点过「以后都允许」：<code>' + esc(tt.join('</code> <code>')) + '</code>，这些工具以后不再询问。') : '还没有。权限弹窗里有「以后都允许」按钮，点了之后同类工具不再弹窗（不用被迫开完全访问）。') +
            '</p></div><div class="set-row-ctl">' + (tt.length ? '<button type="button" class="set-btn ghost" data-act="clear-trusted">全部恢复询问</button>' : '') + '</div></div>' +
            '<div class="set-row"><div class="set-row-txt"><b>跨会话长期记忆（0.28）</b><p>' + (memN ? ('已记下 <b>' + memN + '</b> 条（Agent 用 memory 工具记的偏好 / 约定 / 坑；新对话会自动带上最近的一部分）。') : '还没有记忆。Agent 用 memory 工具记下值得跨对话保留的信息（也可以直接对它说「记住…」）。') + '</p></div><div class="set-row-ctl">' + (memN ? '<button type="button" class="set-btn ghost" data-act="clear-memory">清空记忆</button>' : '') + '</div></div>';
        })() +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>限流与稳定性</b><span>0.17</span></div>' +
        switchRow('被限流（429）时自动改用其他已配置接口', '当前接口自动重试 3 次仍被限流时，如果还有别的角色配了不同的接口，本轮临时借用它的接口继续（人设、上下文、工作区不变），消息里会注明。', 'agent.fallback', db.agent.fallback) +
        '<p class="set-note">对所有接口生效的自动重试：429 / 5xx / 断网会按 <code>Retry-After</code> 或 1.5s → 3s → 6s 指数退避最多重试 3 次，等待时输入框上方显示倒计时；流式输出一旦开始就不再重试，避免重复内容。长对话会自动把更早的消息压成摘要、长任务运行中会自动保存断点。</p>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>过程展示</b><span></span></div>' +
        switchRow('写出网页后自动在侧栏打开预览', 'AI 写 / 改 .html / .htm 文件时，右侧栏自动打开并运行这个页面（不用下载）。', 'agent.autoPreview', db.agent.autoPreview) +
        switchRow('工具报错时自动展开卡片', '工具执行失败时自动展开这张卡片，方便直接看参数与报错；关闭后需要自己点开。', 'agent.autoOpenErr', db.agent.autoOpenErr) +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>本地工作区</b><span>真实文件夹 / shell</span></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>桥接状态</b><p>' + bridgeTxt + '</p></div><div class="set-row-ctl"><button type="button" class="set-btn" data-act="open-workspace">打开工作区与工具…</button></div></div>' +
        '<p class="set-note">' + (window.WBDESKTOP ? '桌面端已内置本地桥接：启动即连接、不用跑 Python；在「桌面与桌宠」里可更换工作区文件夹。' : '连接本地桥接后，AI 直接读写你电脑上的真实文件夹并解锁命令 / 抓取 / 搜索。启动方式见工作区弹窗里的命令（<code>python bridge/agent_bridge.py --root "文件夹"</code>）。') + '</p>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>自定义指令</b><span>追加到系统提示词，对所有角色生效</span></div>' +
        '<textarea class="set-textarea" id="setCustom" data-set="agent.custom" data-type="text" maxlength="3000" rows="4" spellcheck="false" placeholder="例：回答尽量用中文，先给结论再解释；写代码时加中文注释；别用太多感叹号…"></textarea>' +
        '<p class="set-note">每次接通 API 的回复都会把这段指令放在人设之后（最多 3000 字），改完自动保存，下一条消息起生效。离线人格不读接口，因此不生效。</p>' +
        '</div>' +
        (function () {
          const tools = (window.PluginHost && PluginHost.toolList) ? PluginHost.toolList() : [];
          let h = '<div class="set-sec"><div class="set-sec-h"><b>插件提供的模型工具</b><span>' + tools.length + ' 个 · 来自 🧩 插件（ctx.tools）</span></div>';
          if (!tools.length) h += '<p class="set-note">还没有插件注册工具。去顶栏「🧩 插件」→ 工坊套用「模型工具」模板，保存后 Agent 就能调用它。</p>';
          else h += '<div class="set-tool-list">' + tools.map(function (t) { return '<div class="set-tool-row"><code>' + esc(t.name) + '</code><span>' + esc(t.desc || '') + '</span><i>' + esc(t.pluginId) + '</i></div>'; }).join('') + '</div>';
          h += '<p class="set-note">插件工具和内置 12 个工具一起交给模型；例如内置示例「文本统计工具」会提供 <code>text_stats</code>，AI 需要数精确字数时会主动调用。</p></div>';
          return h;
        })();
    }
    if (id === 'chat') {
      return '<h3 class="set-pane-h">对话</h3><p class="set-pane-sub">输入与上下文相关的偏好；群聊 / 卡包 / 思考强度仍在工作台顶栏和接口设置里。</p>' +
        '<div class="set-sec"><div class="set-sec-h"><b>输入</b><span></span></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>发送消息的按键</b><p>Enter 发送时 Shift+Enter 换行；Ctrl+Enter 发送时 Enter 直接换行（适合经常写长段落的人）。</p></div>' +
        '<div class="set-row-ctl"><span class="set-seg" data-seg="chat.enterSend">' +
        '<button type="button" data-val="1" class="' + (db.chat.enterSend ? 'on' : '') + '">Enter 发送</button>' +
        '<button type="button" data-val="0" class="' + (!db.chat.enterSend ? 'on' : '') + '">Ctrl+Enter 发送</button>' +
        '</span></div></div>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>费用显示</b><span>0.32</span></div>' +
        switchRow('每条回复显示本轮预估费用', '完成后在消息底部显示「💰 ≈ ¥…」：优先按接口返回的 usage（prompt / completion tokens）× 公开价目估算；接口没返回 usage 时按字符数粗估并标「粗估」。本地模型显示 ¥0；未计缓存折扣、优惠活动与汇率波动，仅供参考。', 'chat.showCost', db.chat.showCost !== false) +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>上下文</b><span>窗口 8K – 1M 可调</span></div>' +
        (function () {
          const cw = (window.CtxWin ? CtxWin.norm(db.chat.ctxWindow) : 131072);
          const sl = window.CtxWin ? CtxWin.tokensToSlider(cw) : 50;
          const f = window.CtxWin ? CtxWin : { fmt: function (v) { return Math.round(v / 1024) + 'K'; }, level: function () { return '适中'; } };
          return '<div class="set-row set-row-ctx"><div class="set-row-txt"><b>上下文窗口大小（0.27）</b><p>决定本地「自动压缩」的阈值与用量面板的百分比：8K – 1M 自由调，默认 128K（适中）。窗口越大，带给模型的历史越多、长任务越不容易被压缩，但每次请求也更贵；窗口越小越省 token、越早开始压缩旧消息。也可以在工作台输入框下方点「用量」环随时调。</p></div>' +
            '<div class="set-row-ctl set-ctx-ctl"><input type="range" class="set-range" id="setCtxRange" min="0" max="100" step="0.5" value="' + sl.toFixed(1) + '" aria-label="上下文窗口大小">' +
            '<b class="set-val" id="setCtxVal">' + f.fmt(cw) + ' · ' + f.level(cw) + '</b></div></div>' +
            '<div class="set-ctx-chips" id="setCtxChips">' + [8192, 32768, 131072, 262144, 524288, 1048576].map(function (v) {
              return '<button type="button" data-ctx="' + v + '"' + (v === cw ? ' class="on"' : '') + '>' + f.fmt(v) + '</button>';
            }).join('') + '</div>' +
            '<p class="set-note">这里的 token 数是按中英混合粗估的（中文 ≈ 0.68 token/字，英文 ≈ 0.3 token/字符，图片 ≈ 1100 token/张），只用于本地显示「用了多少」与决定何时压缩；模型真正能吃多少由接口上限决定——接口报上下文过长时会自动压缩后重试，也可以把窗口调小。</p>';
        })() +
        rangeRow('共享记忆携带的历史条数', '每次发给模型最近多少条消息（6–60，默认 24；会随上面选择的窗口按比例放大 / 缩小，上限 240）。调小更省 token，调大记得更多但更贵。工具调用记录也会一起回放。', 'chat.ctxN', 6, 60, 2) +
        '<p class="set-note">「思考过程 / 强度」「模型 / 协议」「视觉（看图）」是按角色单独存的，在顶栏「接口设置」里改。</p>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>朗读（语音合成）</b><span>用系统自带的中文语音把回复念出来</span></div>' +
        switchRow('自动朗读 AI 回复', '每条回复完成后自动朗读（也可点每条 AI 消息下方的「🔊 朗读」手动听；朗读时再点一次停止）。', 'chat.autoRead', db.chat.autoRead) +
        rangeRow('朗读语速', '0.6×（慢）到 1.6×（快）；只影响朗读，不影响文字。', 'chat.ttsRate', 0.6, 1.6, 0.1) +
        '<p class="set-note">用的是浏览器的 Web Speech 语音（Windows 上通常是中文 Huihui / Yaoyao 等），不需要联网；系统没有中文语音包时可能读不出来。</p>' +
        '</div>';
    }
    if (id === 'models') {
      const CH = window.CHARACTERS || [];
      let rows = '';
      CH.forEach((c) => {
        const live = !!(window.LLM && LLM.configured(c.id));
        let st = '离线人格（未配置接口）';
        if (live) {
          const a = LLM.api(c.id);
          st = '已接通 · ' + (a.model || '未填模型') + ' · 思考 ' + (a.think === false ? '关' : (a.effort || 'high')) + (a.vision ? ' · 可看图' : '');
        }
        const av = (window.CardCover && window.CardCover.url) ? CardCover.url(c.id) : ('assets/chars/' + c.id + '.png');
        rows += '<div class="set-model-row"><img src="' + esc(av) + '" alt=""><div class="sm-txt"><b>' + esc(c.name) + ' · ' + esc(c.cn || '') + '</b><i class="' + (live ? 'live' : '') + '">' + esc(st) + '</i></div>' +
          '<button type="button" class="set-btn ghost" data-act="open-api" data-id="' + esc(c.id) + '">' + (live ? '修改' : '配置') + '</button></div>';
      });
      return '<h3 class="set-pane-h">模型与接口</h3><p class="set-pane-sub">每个角色各接各的 API：只配了谁，谁才接通并拥有 Agent 工具能力；没配的走离线人格。</p>' +
        '<div class="set-sec"><div class="set-sec-h"><b>' + CH.length + ' 位同事</b><span>支持 OpenAI 兼容 / Anthropic / Google Gemini 三协议</span></div>' +
        '<div class="set-models">' + rows + '</div>' +
        '<p class="set-note">接口弹窗里还能设协议、思考参数适配、思考强度（低 / 高 / 最高）、是否支持图片，以及「拉取模型列表」。Key 只保存在本机浏览器。</p>' +
        '</div>';
    }
    if (id === 'desktop') {
      const st = desktopState();
      if (!st || !st.pet) return '<h3 class="set-pane-h">桌面与桌宠</h3><p class="set-pane-sub">这些设置在桌面端里才可用。</p>';
      const pet = st.pet, d = st.desktop || {};
      return '<h3 class="set-pane-h">桌面与桌宠</h3><p class="set-pane-sub">桌面端独有：桌宠、托盘、开机自启、全局快捷键与内置本地桥接。改动立即生效并自动保存。</p>' +
        '<div class="set-sec"><div class="set-sec-h"><b>桌宠 · 大肥鱼</b><span>独立透明置顶小窗 · 双击打开工作台</span></div>' +
        dSwitch('显示桌宠', '在桌面角落放一只「大肥鱼」：点它会有反应、可以拖动、右键有更多选项。关掉后也能从托盘菜单重新打开。', 'enabled', pet.enabled) +
        '<div class="set-row"><div class="set-row-txt"><b>桌宠形象</b><p>默认显示静态占位图（<code>desktop/pet-fallback.svg</code>）；把自备的 640×360 透明 WebM 动作视频放进 <code>desktop/clips/</code>（文件名见该目录 README）即可播动作。换形象 / 动作包等「创意工坊」接口开放后可自定义。</p></div><div class="set-row-ctl"><span class="set-seg"><button type="button" class="on" disabled style="cursor:default">大肥鱼</button></span></div></div>' +
        dRange('桌宠大小', '0.55×–1.6×；拖动滑杆，松手后生效。右键桌宠菜单里也有 迷你 / 小 / 中 / 大 / 特大 五档。窗口宽度按完整画面计算（0.23.1 起为 480×scale，两侧透明区域鼠标可穿透）。', 'scale', 0.55, 1.6, 0.05) +
        dRange('桌宠不透明度', '40%（半透明）–100%（不透明）。', 'opacity', 0.4, 1, 0.05) +
        dSwitch('始终置顶', '让桌宠浮在其他窗口上面；关闭后会被普通窗口挡住。', 'topMost', pet.topMost) +
        dSwitch('鼠标穿透（锁定）', '开启后鼠标完全穿过桌宠，不能点也不能拖（防止挡到桌面上的东西）；要解锁请回到这里或托盘菜单关掉。', 'locked', pet.locked) +
        dSwitch('待机时偶尔说话', '没事的时候隔一会儿冒一句短话；嫌吵可以关掉。', 'idleTalk', pet.idleTalk) +
        '<div class="set-row"><div class="set-row-txt"><b>和 AI 联动</b><p>AI 思考时她会托腮、写代码 / 写文件时敲键盘、回复好了会开心挥手并把<strong>回复摘要</strong>念在气泡里；出错会吓一跳。点右边按钮可让她用已配置的模型现想一句话（会花一次调用）。</p></div><div class="set-row-ctl"><button type="button" class="set-btn" data-dact="pet-say">让大肥鱼想句话（AI）</button></div></div>' +
        '<p class="set-note">在桌宠上：单击 = 互动反应，拖动 = 换位置，双击 = 打开工作台，右键 = 菜单（AI 想句话 / 大小 / 透明度 / 置顶 / 穿透 / 隐藏 / 退出）；待机时她会自己转头、伸懒腰、吃米饭 / token、转圈；90 秒不理她会打盹。</p>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>桌面窗口</b><span>托盘 · 自启 · 快捷键</span></div>' +
        dSwitch('关闭窗口时最小化到托盘', '点 × 只是把窗口收进系统托盘，AI 任务与桌宠继续运行；在托盘右键「退出」才真正退出。', 'closeToTray', d.closeToTray) +
        dSwitch('开机自动启动', '登录 Windows 后自动打开 Tonari。', 'autoLaunch', d.autoLaunch) +
        '<div class="set-row"><div class="set-row-txt"><b>全局快捷键</b><p>在任何程序里按 <code>' + esc(prettyAccel(d.shortcut)) + '</code> 显示 / 隐藏工作台；被占用时可以换一个。</p></div><div class="set-row-ctl"><button type="button" class="set-btn ghost" data-dact="shortcut">换一个快捷键…</button></div></div>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>本地工作区（内置桥接）</b><span>' + esc(st.bridgeUrl || '') + ' · ' + esc(st.bridgeShell || 'shell') + '</span></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>AI 可操作的真实文件夹</b><p class="set-path">' + esc(st.bridgeRoot || '') + '</p><p>想省 C 盘空间 / 不想进 OneDrive：换到别的目录即可。「更换并复制文件」会把旧工作区里的文件复制过去（旧文件夹保留作备份）。</p></div><div class="set-row-ctl"><button type="button" class="set-btn" data-dact="pick-root">更换文件夹…</button><button type="button" class="set-btn" data-dact="pick-root-copy" title="换到新文件夹并把旧工作区的文件一起复制过去（旧文件夹保留作备份）">更换并复制文件…</button><button type="button" class="set-btn ghost" data-dact="open-root">打开</button></div></div>' +
        '<p class="set-note">桌面端启动时已自动开好本地桥接（127.0.0.1:' + esc(String(st.bridgePort || '')) + '），不用再运行 Python 脚本：AI 直接读写这个文件夹、跑命令、抓网页。系统托盘右键也能「更换工作区文件夹…」。</p>' +
        '<div class="set-row"><div class="set-row-txt"><b>数据文件夹（应用数据目录）</b><p>对话、设置、API Key、卡册、游戏存档、缓存与窗口位置保存在这里（<code>' + esc(st.userData || '') + '</code>）。想换到别的盘可在「数据与安全」里更改数据目录。</p></div><div class="set-row-ctl"><button type="button" class="set-btn" data-dact="change-data-dir">更改数据目录…</button><button type="button" class="set-btn ghost" data-dact="open-data">打开数据文件夹</button></div></div>' +
        '</div>';
    }
    if (id === 'mcp') {
      if (window.MCPBridge && MCPBridge.paneHtml) {
        try { return MCPBridge.paneHtml(); } catch (e) { return '<p class="set-note">MCP 面板出错：' + esc(String((e && e.message) || e)) + '</p>'; }
      }
      return '<h3 class="set-pane-h">MCP 连接器</h3><p class="set-note">js/mcp.js 还没加载：请确认 index.html 里引用了它。</p>';
    }
    if (id === 'keys') {
      const rows = [
        [hintText(), '发送消息（可在「对话」里改发送键）'],
        ['Shift + Enter', '换行（Enter 发送模式下）'],
        ['@', '行首 / 空白后输入：指名同事接话、引用文件或整个文件夹'],
        ['/', '行首输入：插件斜杠命令菜单'],
        ['Ctrl + V', '粘贴截图（会作为图片附件发给支持视觉的模型）'],
        ['Esc', '关闭弹层 / 菜单 / 侧栏标签（需点 ×）'],
        ['Ctrl + F5', '强制刷新页面（更新版本后用）'],
        ['← → / 滚轮', '卡册里翻卡（工作台外）'],
        ['点击文件名', '工作区弹窗里在下方预览；▭ / ▶ 在右侧栏打开 / 运行'],
        ['Ctrl + Alt + W', '桌面端全局快捷键：在任何程序里显示 / 隐藏工作台（可换）'],
        ['桌宠 · 单击 / 拖动 / 双击 / 右键', '互动反应 / 换位置 / 打开工作台 / 菜单（AI 想句话、大小、透明度、穿透）'],
        ['每条消息下方按钮', '复制 · 朗读 · 重新生成（AI）；复制 · 编辑重发（你）']
      ];
      let h = '';
      rows.forEach((r) => { h += '<div class="set-key-row"><span>' + esc(r[1]) + '</span><kbd>' + esc(r[0]) + '</kbd></div>'; });
      return '<h3 class="set-pane-h">快捷键</h3><p class="set-pane-sub">常用操作的按键速查。</p>' +
        '<div class="set-sec"><div class="set-keys">' + h + '</div></div>';
    }
    if (id === 'data') {
      let bytes = 0, n = 0;
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k) continue;
          if (/^ai-/.test(k)) { bytes += (k.length + String(localStorage.getItem(k) || '').length) * 2; n++; }
        }
      } catch (e) {}
      const kb = Math.round(bytes / 1024);
      const sizeTxt = kb >= 1024 ? (kb / 1024).toFixed(2) + ' MB' : kb + ' KB';
      const bs = (window.WBStore && typeof WBStore.info === 'function') ? WBStore.info() : { mode: 'local', quota: 5 * 1024 * 1024 };
      const bigOk = bs.mode === 'idb';
      const quota = Number(bs.quota) || 0;
      const quotaTxt = quota > 0 ? ((quota >= 1073741824 ? (quota / 1073741824).toFixed(1) + ' GB' : Math.round(quota / 1048576) + ' MB')) : '数百 MB 起（动态）';
      const pct = quota > 0 ? Math.min(100, Math.max(0.4, Math.round(bytes / quota * 1000) / 10)) : Math.min(100, Math.round(bytes / (5 * 1024 * 1024) * 100));
      const headTxt = bigOk ? ('本地大容量存储（IndexedDB）· 浏览器配额约 ' + quotaTxt) : '浏览器 localStorage 上限约 5 MB';
      const noteTxt = bigOk
        ? '0.20 起对话、附件、虚拟工作区与快照等改存 IndexedDB，配额由浏览器按磁盘空间动态分配（通常数百 MB～数 GB），不再受 5 MB localStorage 限制；浏览器禁用 IndexedDB 时会自动回退 localStorage。若写入报错（如磁盘满 / 配额耗尽）请清理旧对话或备份后重装。'
        : '当前回退在 localStorage（约 5 MB）：占满后新消息 / 背景图可能保存失败，可清理旧对话或虚拟工作区。';
      let deskDataHtml = '';
      if (window.WBDESKTOP) {
        const dst = desktopState() || {};
        deskDataHtml = '<div class="set-sec"><div class="set-sec-h"><b>应用数据目录（桌面端）</b><span id="setDataInfo">计算占用中…</span></div>' +
          '<div class="set-row"><div class="set-row-txt"><b>数据目录</b><p class="set-path">' + esc(dst.userData || '') + '</p><p>对话、设置、API Key、卡册、游戏存档与缓存默认存在这里（Electron userData）。想腾 C 盘或换到别的盘，可以更改目录：会把现有数据复制过去并自动重启；旧目录保留，确认无误后可自行删除。</p></div><div class="set-row-ctl"><button type="button" class="set-btn" data-dact="change-data-dir">更改数据目录…</button>' + (dst.dataCustom ? '<button type="button" class="set-btn ghost" data-dact="reset-data-dir">恢复默认位置</button>' : '') + '</div></div>' +
          '<div class="set-row"><div class="set-row-txt"><b>工作区（AI 产物）</b><p class="set-path">' + esc(dst.bridgeRoot || '') + '</p><p>AI 读写文件的真实文件夹。默认在 OneDrive 文档里（会自动云同步）；不想同步或想省 C 盘空间，可以换到 D:\\ 下的普通文件夹，并可把旧文件一起复制过去。</p></div><div class="set-row-ctl"><button type="button" class="set-btn" data-dact="pick-root-copy">更换并复制文件…</button><button type="button" class="set-btn ghost" data-dact="open-root">打开工作区</button></div></div>' +
          '<p class="set-note">⚠ 工作区在 OneDrive 同步目录里时，任务原文与产物会自动上云同步；介意隐私可以换到非 OneDrive 目录。更改数据目录后旧版本不要再继续使用，避免两份数据分叉。</p>' +
          '</div>';
      }
      return '<h3 class="set-pane-h">数据与安全</h3><p class="set-pane-sub">所有数据（对话、卡包、接口 Key、游戏存档、设置）都只存在这台电脑的浏览器里，不上传云端。</p>' +
        deskDataHtml +
        '<div class="set-sec"><div class="set-sec-h"><b>本地存储</b><span>' + headTxt + '</span></div>' +
        '<div class="set-stat"><span>工作台相关数据 · ' + n + ' 项</span><b>' + sizeTxt + '</b></div>' +
        '<div class="set-bar"><i style="width:' + pct + '%"></i></div>' +
        '<p class="set-note">' + noteTxt + '</p>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>备份与迁移</b><span>换浏览器 / 换电脑时用</span></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>导出全部数据</b><p>把对话、接口配置、卡包、插件、游戏存档与设置打包成一个 JSON 下载。⚠ 文件里包含你的 API Key，请勿分享给别人。</p></div><div class="set-row-ctl"><button type="button" class="set-btn primary" data-act="export">⬇ 导出备份</button></div></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>导入备份</b><p>选择之前导出的 JSON，覆盖当前浏览器里的数据并自动刷新页面。导入前会请你再点一次确认。</p></div><div class="set-row-ctl"><button type="button" class="set-btn" data-act="import">⬆ 导入备份…</button><input type="file" id="setImportFile" accept=".json,application/json" hidden></div></div>' +
        '</div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>清理</b><span>危险操作均需点两次确认</span></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>清空浏览器虚拟工作区</b><p>删除 OPFS / localStorage 虚拟盘里 AI 写过的所有文件（不影响已连接的真实文件夹）。</p></div><div class="set-row-ctl"><button type="button" class="set-btn danger" data-act="clear-vfs">清空虚拟工作区</button></div></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>清空全部对话</b><p>删除工作台的所有对话与卡包挂载（<code>ai-wb-chat-v1</code>），页面会刷新；角色接口、设置与游戏存档保留。</p></div><div class="set-row-ctl"><button type="button" class="set-btn danger" data-act="reset-chats">清空全部对话</button></div></div>' +
        '<div class="set-row"><div class="set-row-txt"><b>重置所有设置</b><p>把本页的设置（外观、字号、步数、发送键等）恢复默认，不影响对话和存档。</p></div><div class="set-row-ctl"><button type="button" class="set-btn ghost" data-act="reset-settings">重置设置</button></div></div>' +
        '</div>' +
        (function () {
          const audits = (window.Workspace && Workspace.auditLog) ? Workspace.auditLog(12) : [];
          let rows = '';
          audits.forEach(function (x) {
            const d = new Date(x.t || 0);
            const hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
            rows += '<div class="set-audit-row"><i>' + hh + '</i><b class="' + (x.ok ? 'ok' : 'bad') + '">' + esc(x.name || '') + '</b><span>' + esc(x.target || '') + '</span><em>' + esc(x.summary || '') + '</em></div>';
          });
          if (!rows) rows = '<p class="set-note">还没有工具调用记录。AI 每调用一次工具（读 / 写文件、跑命令、抓网页…）都会记一条；桌面端内置桥接还会把全部文件 / 命令操作写到数据文件夹的 <code>bridge-audit.log</code>（JSONL，可导出）。</p>';
          return '<div class="set-sec"><div class="set-sec-h"><b>工具审计日志</b><span>' + audits.length + ' 条最近记录 · 0.17</span></div>' +
            '<div class="set-audit">' + rows + '</div>' +
            '<div class="set-row"><div class="set-row-txt"><b>导出 / 清空</b><p>导出会合并前端工具记录与桌面端桥接审计（含时间、操作、路径 / 命令、成功与否）。</p></div>' +
            '<div class="set-row-ctl"><button type="button" class="set-btn" data-act="audit-export">⬇ 导出审计</button><button type="button" class="set-btn ghost" data-act="audit-clear">清空记录</button></div></div>' +
            '<p class="set-note">⚠ 脚本命令是启发式安全策略：拦截常见危险命令（格式化 / 关机 / 删根目录 / 下载即执行）与工作区外路径，但不是操作系统级沙箱；插件已改为沙箱 iframe（独立源 + CSP，读不到页面 DOM / localStorage / API Key，联网需声明权限），但仍是浏览器内隔离而非独立进程；MCP 服务器是你在本机显式添加的子进程，只添加信任的服务器（启动命令同样过危险命令拦截，并写入审计日志）。</p>' +
            '</div>';
        })();
    }
    if (id === 'about') {
      const desktop = !!window.WBDESKTOP;
      return '<h3 class="set-pane-h">关于</h3><p class="set-pane-sub">Tonari · 你的桌边 AI 搭子 — AI 卡册 + Agent 工作台 + 游戏工坊 + 伙伴区' + (desktop ? '（桌面端）' : '（网页版）') + '。</p>' +
        '<div class="set-about"><b>🛟 遇到问题？直接在工作台里跟 AI 说</b><ul>' +
        '<li>接上 API 后，它能读工作区文件、打开设置、跑检查、改文件、看报错——日常使用问题（接口 401、不会配、功能在哪、预览打不开）<b>大多能自己查、自己改</b>。把它当成随叫随到的技术支持就行；还没接通或软件打不开时，再到 GitHub 的 Issues 提问题。</li>' +
        '<li>不会申请 API Key？看仓库里的 <code>API_GUIDE.md</code>：新手安装 + 各家（DeepSeek / 硅基流动 / 通义千问 / 智谱 / Kimi / 豆包·火山方舟 / OpenAI / Claude / Gemini / Grok / OpenRouter / Ollama）申请步骤 + 常见报错对照表。</li>' +
        '</ul></div>' +
        '<div class="set-sec"><div class="set-sec-h"><b>Tonari</b><span>版本 ' + VERSION + (desktop ? ' · Electron 桌面端' : ' · 纯静态网页') + '</span></div>' +
        '<div class="set-about"><b>0.35.0 更新 · 稳定性与安全加固 / 仓库瘦身 / 自带测试</b><ul>' +
        '<li><b>静默换盘修复</b>：桥接请求超时或返回错误时，不再把文件悄悄写进浏览器虚拟工作区（工具回报「已写入」但真磁盘没有）；只有确认桥接连不上才回退。</li>' +
        '<li><b>安全加固</b>：工作区路径校验拦住经符号链接 / junction 写到工作区外的情况；命令防护的「只读名单」去掉 node / python / git / curl / tar / npm / pip 等能写文件的工具；OPFS 移动不再静默覆盖目标，失败会清理半成品；CRLF 文件也能用 edit_file 修改（保留原换行）。</li>' +
        '<li><b>存储写入失败会提示</b>：配额满或 IndexedDB 写入失败时弹出提示，不再只吞在控制台。</li>' +
        '<li><b>仓库整理</b>：README 瘦身（把逐版本记录移到 docs/HISTORY.md，玩法与文件结构移到 docs/HOW_TO_PLAY.md），并新增 node:test 测试套件（tests/）。</li>' +
        '</ul></div>' +
        '<div class="set-about"><b>0.34.2 更新 · 拖卡接力提示修复 / 组包 · 接力 · 伙伴区演示动图</b><ul>' +
        '<li><b>拖卡接力不再误弹提示</b>：在卡包条里把卡拖到某条回复上时，文件拖放入口也会收到同一个落点，以前会误弹「没有读到可用的文件」并把「✨ 已交给 X 接力 Y 的结果」盖掉；现在拖放入口先判断拖进来的是不是文件，卡片拖放只走接力。</li>' +
        '<li><b>第二条演示动图</b>：27 秒，演示抽卡组包 → 把卡拖到回复上让下一位 AI 接力 → 局域网伙伴区开房、同学加入、来一局联机五子棋（README 中 / 英 / 日都加了「组卡包 · 拖卡接力 · 伙伴区」小节）。</li>' +
        '</ul></div>' +
        '<div class="set-about"><b>0.34.1 更新 · 开源版占位立绘升级 / 演示动图 / 首屏重做</b><ul>' +
        '<li><b>占位立绘重画</b>：开源版默认显示的 10 张占位立绘，每位角色换成独立发型（长直 / 双马尾 / 波波头 / 卷发 / 丸子头 / 双丸子 / 马尾）、刘海、眼睛（睁眼 / 笑眼 / 眨眼）、领口与发饰，仍是本项目原创 SVG（MIT）。放进自己的 3:4 立绘 PNG 后优先显示你的图。</li>' +
        '<li><b>演示动图与 README 重写</b>：新增 13 秒演示动图（卡册 → 工作中插话 → 千核市），中 / 英 / 日首屏改为一句话钩子 + 动图 + 「和又一个 AI 聊天客户端有什么不一样」对比表。</li>' +
        '</ul><br><b>0.34 新增 · 干活中可插话（steer）</b><ul>' +

        '<li><b>AI 正在干活时，直接回车 = 插话</b>：不用等这一轮结束，也不用先点停止。它正在打字/思考的那半句会被截住，你新说的这句话立刻生效——模型下一步就读到并按新要求调整；原来那条回复会单独收尾并标「⚡ 插话打断」，接着新开一条气泡写调整后的内容。</li>' +
        '<li><b>正在调工具时插话</b>：工具不会被打断，等这个工具跑完、下一步开始前把你的话喂给模型，不用重来。</li>' +
        '<li><b>想排队就 Alt+Enter</b>：仍然保留「等这一轮干完再发」的旧行为（带附件时自动排队）；切到别的角色或别的对话、离线人格模拟时也自动排队。</li>' +
        '<li><b>插件也可用</b>：<code>ctx.workbench.steer(text)</code>（忙时插话，空闲返回 false），配合 <code>ctx.workbench.send</code> 可写「一键插话」按钮。</li>' +
        '</ul><br><b>0.33 新增 · 联机进度自动存档 / 不限在线人数</b><ul>' +
        '<li><b>联机游戏进度自动保存</b>：联机五子棋每落一子立即存档——本机 localStorage 留一份，开桌的人同时把棋局和座位（谁执黑谁执白）交给房主端的房间服务，写进 <code>party-state.json</code>。中途「返回伙伴区」、刷新页面、关房、甚至重启应用后，再进这一桌都能接着下；关房重开时大厅里会看到带「💾 存档 N 手」的桌子。开桌的人离开时，桌主自动移交给桌前第一位伙伴，仍可继续落子与存档。</li>' +
        '<li><b>不再限制同时在线人数</b>：房间人数上限（原来 24 人）与每桌人数上限（原来 16 人）都已取消，同一 Wi-Fi 下多少人加入、观战都可以（仅保留桌数 12、文件 80 个、单文件 48MB 这类资源上限）。</li>' +
        '<li><b>卡册立绘保持原样</b>：没有找到整套许可明确、可免费使用的开源 AI 娘立绘，按「没有就算了」继续使用原立绘。</li>' +
        '</ul><br><b>0.32.1 修复 · 后台任务 / 命令里的嵌套 PowerShell</b><ul>' +
        '<li><b>修好 <code>job</code> / <code>run_command</code> 里 <code>powershell -Command "… $_ …"</code> 报 ParserError</b>：内层脚本自动改写成 <code>-EncodedCommand</code>（base64 不含 <code>$</code> 与引号），外层 PowerShell 或 Git Bash 都不会提前吃掉 <code>$_</code>、<code>$x</code>；<code>$_</code> 也不再被误判成「工作区外的路径」而被安全拦截。不需要再手写 <code>.ps1</code> 文件绕开。</li>' +
        '</ul><br><b>0.32 新增 · 全应用操控 / 拖入 PDF / 预估费用 / 数据目录 / 右键菜单</b><ul>' +
        '<li><b>拖入 PDF 等任意文件</b>：输入框附件不再只认图片和文本——PDF / Office / 压缩包 / 音视频拖进来会先存进工作区 <code>附件/</code>，在输入框上方和消息气泡里显示为可点击的附件条（点一下侧栏预览或下载），发给 AI 时附带路径与「请用 read_pdf 等工具读取」提示，不再「添加了却看不见、AI 也收不到」。</li>' +
        '<li><b>📱 手机扫码页支持从微信聊天记录选文件</b>：手机页新增绿色「💬 从微信聊天记录选文件」按钮；用微信扫码打开（或复制链接发到微信里点开）时由微信文件选择器直接选聊天文件；普通手机浏览器会提示用微信扫码并给「复制本页链接」。</li>' +
        '<li><b>AI 能碰到整个 APP（5 个新工具，共 33 个工具）</b>：<code>ui</code>（界面快照 / 真实点击 / 填表 / 打开设置·接口设置·玩法工坊·伙伴区·千核市·夜巡·侧栏预览·工作区·插件·卡包·档案 / 滚动 / 页面 JS / 等待）、<code>app_settings</code>（读写设置中心并立即生效）、<code>app_config</code>（desktop-config、各角色接口 Key、MCP 服务器与粘贴 JSON 导入、localStorage 键值、工坊 / 伙伴区 / 档案 / 日志）、<code>app_game</code>（查看 / 打开 / 替换 / 恢复 / 关闭游戏槽位）、<code>app_control</code>（信息 / 运行时 / 刷新 / 重启 / 退出 / 打开数据目录 / 换工作区 / 换数据目录 / 导出导入备份）。</li>' +
        '<li><b>MCP 自动连接修好</b>：桥接晚就绪时不再只试 1.5 秒那一次——每 3 秒检查、桥接一就绪立即自动连上；连失败 15 秒后自动重试；设置 → MCP 新增「粘贴 JSON 导入」（支持 <code>{ "mcpServers": { … } }</code>），贴进去就自动连接。</li>' +
        '<li><b>运行时补齐</b>：<code>run_command</code> 里的 <code>node</code> 通过内置 shim 直接可用（无需装 Node）；命令行改用 <code>-ExecutionPolicy Bypass</code> + <code>-EncodedCommand</code> 解决引号 / 脚本策略问题；应用数据目录加入路径白名单；新增 <code>install_runtime</code> 工具——需要时由 AI 自己下载便携版 Python（约 11MB）或 Node（约 33MB，含 npm）到应用数据目录，装完 <code>run_python</code> / <code>python</code> / <code>npm</code> 直接用。</li>' +
        '<li><b>每轮预估费用</b>：每条 AI 回复底部显示「💰 ≈ ¥…」——优先按接口返回的 usage（三类协议都已解析）× 公开价目估算，没有 usage 时按字符粗估并标「粗估」；悬停看输入 / 输出 token 与单价；本地模型 ¥0；可在 设置 → 对话 关闭。</li>' +
        '<li><b>右键复制 / 粘贴</b>：桌面端输入框右键有 撤销 / 重做 / 剪切 / 复制 / 粘贴 / 粘贴为纯文本 / 全选；选中文字右键可复制、全选或搜索。卡包条在侧栏打开变窄时也能用滚轮横向滚动（带细滚动条）。</li>' +
        '<li><b>数据目录可迁移</b>：设置 → 数据与安全新增「应用数据目录」：显示占用与文件数，可更改目录（复制现有对话 / 设置 / Key / 存档过去并自动重启）、恢复默认位置；「更换并复制文件」把旧工作区文件一起复制到新工作区；备份导出覆盖当前档案的全部键。</li>' +
        '<li><b>隐私审计</b>：安装包只打包白名单文件（不含工作区、聊天记录、localStorage、API Key、桌面配置）；不再打包 <code>bridge/__pycache__</code>；源码与打包产物扫描见发布说明。</li>' +
        '</ul><br><b>0.31 新增 · 改名 Tonari + English / 日本語</b><ul>' +
        '<li><b>改名 Tonari</b>（日语「隣」：旁边、邻居）：窗口 / 托盘 / 安装包 / 快捷方式 / 顶栏 / README 统一更名；内部 name / appId / 存档键 / userData 路径不变，旧数据与旧工作区继续沿用；安装包改为 <code>Tonari-Setup-*.exe</code> / <code>Tonari-Portable-*.exe</code>。</li>' +
        '<li><b>界面多语言（简体中文 / English / 日本語）</b>：顶栏 ⋯ 或 设置 → 通用 切换，实时翻译并记住；覆盖顶栏、工作台主要界面、帮助弹窗、设置导航与通用页、伙伴区、玩法工坊、角色昵称，AI 回复语言也会跟随；卡册故事 / 游戏正文 / 设置其它分页仍为中文。</li>' +
        '</ul><br><b>0.30 新增 · 伙伴区搬进工作台 + 手机扫码传文件 + 伙伴文件拖给 AI</b><ul>' +
        '<li><b>伙伴区在工作台里</b>：入口从「⋯ 更多」搬到 <b>工作台顶栏 → 👥 伙伴区</b>，以右侧停靠栏打开（不挡左边的 AI 对话和输入框）；打开侧栏预览会自动收起伙伴区，反之亦然。关掉工作台或点 × 只收起面板，房间照常连着，再点一下就回到房间。</li>' +
        '<li><b>📱 手机扫码传文件</b>：房主房间里有一张二维码（只显示在同一 Wi-Fi 的局域网地址，并带随机上传码）。手机相机 / 微信扫一下打开网页 → 「📷 拍照 / 选照片」或「📎 选文件」→ 直接传进房间「房间文件」，手机页还能顺手发一句话；二维码可随时「🔄 换一张码」（旧码立即失效）或收起。公开的房间信息里不会出现上传码。</li>' +
        '<li><b>伙伴文件拖给 AI</b>：房间文件列表每一行都能<b>按住拖到左边的 AI 输入框</b>，或点「🤖 交给 AI」。图片、文本 / 代码直接变成输入框附件；PDF、Office、压缩包等先存进工作区 <code>伙伴文件/房间名/</code>，再作为「工作区附件」交给 AI（发送时会告诉模型用 <code>read_pdf</code> 等工具去读，不能假装看过）。</li>' +
        '<li><b>修「创建房间失败：No handler registered for party:hostStart」</b>：那是桌面端从旧版启动后页面被刷新，主进程还是旧的。现在 preload 会同步探测主进程是否支持伙伴区，缺能力时给出「完全退出应用（托盘右键 → 退出）再重开」的明确提示。</li>' +
        '</ul><br><b>0.29 新增 · 伙伴区（局域网房间）+ 联机游戏工坊 + 应用图标</b><ul>' +
        '<li><b>伙伴区</b>：顶栏「⋯ 更多 → 👥 伙伴区」（0.30 已搬进工作台顶栏）。桌面端当房主设密码开房间（HTTP + SSE 服务由主进程提供，最小化到托盘也继续服务），局域网伙伴输入 <code>IP:端口</code> 加入；同一 Wi-Fi 下桌面端还能自动搜索附近房间（UDP 广播）。房间里能聊天、传文件（≤48MB/个，房主电脑暂存，点保存写入自己的 <code>伙伴文件/</code>，关房清理）、一起玩联机游戏。</li>' +
        '<li><b>联机游戏</b>：游戏大厅可开「联机五子棋」桌（前两位加入者执黑 / 执白，其余观战，支持观战同步与再来一局）；游戏工坊新增「🎲 联机游戏（伙伴区）」位置，可导入自己的联机 HTML，游戏里用 <code>WBParty.send()</code> / <code>WBParty.onEvent()</code> 与同桌伙伴通信，宿主会随桌把 HTML 分发给加入者。</li>' +
        '<li><b>安全</b>：只允许私有 / 本机地址连接（拒绝公网 IP）；房间密码 scrypt + 恒定时间比较；同 IP 连续输错 6 次锁 1 分钟；SSE 令牌随机 24 字节；离开 / 被移出即失效。数据只在局域网内，不经过外网服务器。</li>' +
        '<li><b>应用图标</b>：窗口 / 托盘 / 安装包 / 浏览器标签页统一换成新图标；同时清理了界面里所有借用其他产品名字的文案。</li>' +
        '</ul><br><b>0.28 新增 · 把「环境报告」里的缺口补上</b><ul>' +
        '<li><b>真实浏览器验证（browser 工具）</b>：桌面端用隐藏的 Electron 窗口经 <code>/site/</code> 同源加载工作区页面（相对路径 JS / CSS / 模块 / fetch / WebGL 都按真实站点工作），返回 <b>console 日志（带级别与源码行号）</b>、未捕获异常、加载失败的请求、标题 / 可见文字 / DOM 统计 / canvas / WebGL，支持 <code>eval</code> 断言，并把截图存到 <code>_wb_shots/</code> 可在侧栏直接看。写前端不用再「盲写」。网页版 / Python 桥接会提示改用 check_page。</li>' +
        '<li><b>Node / Python 运行时</b>：<code>run_node</code>（桌面端用 Electron 内置 Node，无需安装，可 <code>--check</code> 语法检查 / <code>--test</code> 跑测试 / 跑脚本）与 <code>run_python</code>（自动跳过 WindowsApps 存根，找 PATH / py 启动器 / 常见安装目录里真正的 Python 3）。系统提示会动态写明本机有没有、版本多少。</li>' +
        '<li><b>后台任务 + 持久 shell 会话</b>：<code>job</code> 工具 start / poll / wait / stop / list——输出落盘、能拿退出码、可杀进程树（替代 Start-Process 写日志的土办法）；<code>run_command</code> 新增 <code>cwd</code>（子目录）与 <code>session</code>（同名会话共享 cwd / 变量，像开着同一个终端）。</li>' +
        '<li><b>没有 git 也能看差异</b>：<code>snapshot_diff</code> 输出「快照 → 当前工作区」的 unified diff（A / M / D 文件列表 + 增删行数 + 逐行 diff），配合 rollback_snapshot 就是提交 / 回滚。</li>' +
        '<li><b>二进制写入 & PDF 读取</b>：<code>write_file</code> 支持 <code>encoding:"base64"</code> 写二进制；<code>read_pdf</code> 本地解析 PDF 文本（FlateDecode + ToUnicode + Tj/TJ；扫描件会如实说明）。</li>' +
        '<li><b>剪贴板 / 整屏截图</b>：<code>clipboard</code>（get / set）与 <code>screen_shot</code>（存到 <code>_wb_shots/</code>，可选窗口标题）——需要桌面端。</li>' +
        '<li><b>跨会话长期记忆</b>：<code>memory</code> 工具（add / list / search / forget / clear），存在本机（按档案隔离），新对话的系统提示自动带上最近的一部分；上面「智能体」页可以清空。</li>' +
        '<li><b>权限确认更省心</b>：弹窗新增「以后都允许此工具」（持久记住，可一键恢复询问）；命令黑名单不再误杀 <code>Get-Date -Format o</code> / <code>Format-Table</code> / <code>Get-ChildItem -Force</code>，<code>Test-Path "C:\Program Files\..."</code> 这类只读探测也放行。</li>' +
        '<li><b>答复结尾直接给产物</b>：最终答复要求单独列「## 产物」小节（<code>- [文件名](相对路径)</code> 可点击直接预览）；每条 AI 回复底部还会自动出现「📦 本轮产物」卡片条（把这一轮写 / 改的文件、截图汇总成可点开的按钮），不用在几十张工具卡片里翻。</li>' +
        '</ul><br><b>0.27 新增</b><ul>' +
        '<li><b>上下文用量面板 + 8K–1M 窗口自由调</b>：输入框下方多了一个用量环（如「3.0%」），点开能看到已用 / 总上下文（估算）、系统提示词 / 工具定义 / 对话消息 / 工具结果 / 草稿附件各占多少，底部滑杆 + 快捷档（8K / 32K / 128K / 512K / 1M）随时调；默认 128K 适中，设置 → 对话里也有同一套。窗口越大，历史带得越多、长任务越晚被压缩；越小越省 token。本地历史条数 / 每条截断 / 摘要长度 / 工具回放条数都跟着窗口缩放；接口报「上下文超长（400）」时会自动强制压缩较早记录后重试一次。</li>' +
        '<li><b>草稿里的图片能点开看大图了</b>：输入框上方的图片附件缩略图（以前只有 22px 小图、点了没反应）现在点一下就是大图查看器，带文件名 / 尺寸，Esc 或点任意处关闭；发送后的图片照旧可点开。</li>' +
        '<li><b>侧栏预览「一直加载中」修好了</b>：根因是网页里 <code>&lt;script src="app.js"&gt;</code> 这类相对路径在预览里被解析到了应用目录而不是工作区，导致脚本全没加载。现在预览会先把同工作区的 JS / CSS 静态内联、图片转 data: URL，并用虚拟文件表接管脚本动态加载的 <code>three.min.js</code>、fetch、XHR 等相对路径；缺失文件、脚本报错、外链超过 8 秒卡住会在预览右下角给出明确提示，底栏也会写明内联 / 缺失了哪些文件。</li>' +
        '<li><b>Agent 能真实渲染验证网页了（check_page）</b>：以前系统提示禁止无头浏览器，模型就说「我没法渲染、只做了静态检查」。现在新增 <code>check_page</code> 工具：在应用内置隐藏 iframe 里真实渲染（同一套内联 / 虚拟文件机制），2–4 秒返回脚本报错、Promise 异常、缺失文件、卡住的外链、页面文字、canvas / button 统计与 WebGL 是否可用，Agent 按报错改完再来一遍。</li>' +
        '</ul><br><b>0.26 新增</b><ul>' +
        '<li><b>等待条全程常驻 + 游戏入口不再消失</b>：以前模型一开始「思考」，输入框上方的等待条（含「🌇 去「明天见」转一圈」「🧠 进入 TA 的脑子 · 夜巡档案」两个入口）就被收起来，思考期间找不到地方玩游戏。现在思考 / 调工具 / 写回复全程显示，并写明当前在干什么（正在思考… / 正在调用 read_file… / 正在写回复…）+ 已等待秒数持续累加。</li>' +
        '<li><b>思考过程不再停在 16000 字像卡住</b>：显示上限提到 <b>4 万字</b>，超出后会显示「45000 字（只显示前 40000 字，仍在继续生成…）」，不会再一动不动地停在「思考中… 16000 字」。</li>' +
        '<li><b>「输出被截断」修好</b>：① OpenAI 兼容协议显式给足 max_tokens（DeepSeek 32768 / 其它 16384；模型嫌大报 400 会自动去掉该字段重试）；② 真的碰到长度上限（finish_reason=length）时<b>自动接着写</b>（最多续 2 次，中间显示「输出达到长度上限，已自动接着写 ↓」）；③ 仍被截断才标「输出被截断」并给「▶ 继续写」按钮，不再只能干瞪眼。</li>' +
        '<li><b>玩法工坊 · 本地分享</b>：自定义游戏旁新增「📤 分享」——可下载 <b>.wbgame</b> 分享文件（发给朋友，对方在工坊「换成一个游戏… → 选择本机文件」选它即可），或复制一段 <b>WBGAME1:…</b> 分享码（对方粘进粘贴框）。不经过网络、不上传；自定义游戏全屏条上也有「📤 分享」。</li>' +
        '</ul><br><b>0.25 新增</b><ul>' +
        '<li><b>🎮 玩法工坊（可换游戏）</b>：「⋯ 更多 → 玩法工坊」——默认自带的 4 个游戏位置（千核市：明天见 / 第 1 天之后 / 夜巡档案 / 对账簿）都保留、不删；可以把<b>你自己的网页小游戏</b>（单个 HTML，≤2 MB）换到任意一个位置上，入口照旧、点开就是你的游戏，随时「恢复默认」。支持选本机文件、从工作区导入（AI 写的游戏）、粘贴 HTML 代码；保存在当前档案（跨刷新 / 重启都在）。</li>' +
        '<li><b>夜巡档案 ↔ 明天见 打通</b>：四桩旧案本来就是《明天见》同一条街、同四家店、同四位街坊的<b>前传</b>——异常档案里写明关联；夜巡沙盘 / 案例页 / 异常档案都加了「🌇 去千核市 · 明天见」；千核市顶栏新增「🗂 旧案」直接进夜巡。</li>' +
        '<li><b>工作完成必提醒</b>：正在玩游戏（或右侧预览看图 / 网页）时这一轮做完，会在右上角弹出置顶提醒条「✓ XX 这一轮完成了 · N 步 · 时长」，点「回到工作台」直接收起游戏并回到对话。</li>' +
        '<li><b>预览「在新标签页打开」修好</b>：桌面端之前点了没反应（Electron 拦截了 window.open）→ 改为主进程写入临时文件用默认浏览器打开；网页版之前打开是空白 → 改为开新窗口写入完整内容（HTML 可交互、Markdown 渲染、代码高亮）。</li>' +
        '</ul><br><b>0.24 新增</b><ul>' +
        '<li><b>不再 24 步就停</b>：单段步数默认 48、可调 4–200；一段到顶后自动续段（最多再续 6 段，单轮总步数硬顶 300），把「接着做、别停半路」的提醒附在工具结果里让模型继续，不用手动点「继续」；全部用完才标「步数上限」。设置 → 智能体里可关「到单段上限自动续段」或调步数。</li>' +
        '<li><b>权限四选项</b>：确认框改为「拒绝 / 允许一次 / 本轮对话全部允许（本对话后续同类不再问）/ 允许完全访问（以后都不再问，持久化，可在 设置 → 智能体 重新打开）」。系统提示里也告诉模型已授权的情况。</li>' +
        '<li><b>桌面端每次重启都是新数据——已修</b>：旧版主窗口用每次随机的 http 端口（来源每次都变，本地存储按来源隔离）。现在主窗口改用固定来源 file://；启动时自动把散落在旧端口来源里的数据合并回来（对话按会话 id 合并、设置/卡册/剧情/API 取最新），只迁一次（legacy-migration.json），旧来源多时首次启动慢几秒。</li>' +
        '<li><b>更省上下文 / 长任务更不易失忆</b>：Agent 模式系统提示改用轻量人设（完整卡册人设里的长篇离线排错说明不再塞给模型）；对话里可回放的旧工具调用 16 → 28 条。</li>' +
        '</ul><br><b>0.23.1 修复</b><ul>' +
        '<li><b>桌宠图像显示不全</b>：桌宠窗口基准宽从 240 改为 480（高度 330 不变，角色在桌面上的大小不变）——源视频是 640×360 横屏，思考气泡 / 害羞惊讶 / 鲸鱼特效等动作比旧窗口宽得多，左右一直被裁掉。现在显示整帧 x 9.1%–90.9%，25 段动作全部包住；旧位置自动平移让角色中心不动（迷你 0.55 档窗口 132×182 → 264×182）。</li>' +
        '<li><b>「这是完了还是没完」更明确</b>：老会话里带工具卡的消息现在也认作「API · Agent」并亮绿色「✓ 本轮完成 · N 步 · Ns」（之前旧存档没记 toolsUsed 就不显示）；步数 / 耗时 / 工具次数现在会写进存档，刷新不丢。</li>' +
        '<li><b>值班同事条可滚</b>：右侧栏打开把工作台挤窄后，头像条可以用鼠标滚轮横向滚动（并显示细滚动条），切到被挡住的同事时自动滚进可见区。</li>' +
        '</ul><br><b>0.23 新增</b><ul>' +
        '<li><b>干活时不再卡界面</b>：思考过程改成增量追加 + 每 100ms 合并刷新（不再每来几个字就重写 1.6 万字），流式正文 130ms 合并一次、Markdown 160ms 节流；用户往上翻时不再抢滚（右下出现「↓ 回到最新」）。工作台打开时卡册舞台与氛围背景停止渲染。</li>' +
        '<li><b>权限确认</b>：默认在执行命令（run_command）、删除文件、移动 / 重命名、回滚快照前弹出确认框——「拒绝 / 本轮内都允许 / 允许一次」，拒绝后模型不能硬来；可在设置 → 智能体关闭（定时任务保持自动放行）。</li>' +
        '<li><b>完成状态更清楚</b>：有工具调用的回复会在底部盖绿色「✓ 本轮完成 · N 步 · 秒」牌、运行中显示「⏳ 进行中」，并弹提示；待办清单没勾完时会在工具结果里轻提醒模型更新（0/4 卡住不动的情况）。</li>' +
        '<li><b>干活期间不锁死</b>：可以随时点别的值班同事（正在跑的那条继续实时更新），也能直接打字回车排队，这一轮结束自动发出去。命令超时改为连子进程树一起清理，并提醒模型不要用无头浏览器截图（又慢又吃 CPU / 内存）。</li>' +
        '</ul><br><b>0.22 新增</b><ul>' +
        '<li><b>界面精简</b>：卡册顶栏从 10 个文字胶囊收成「▸ 工作台 / 🌇 千核市」两个主入口 + 一排轻量图标（2.5D 演出 / 卡包 / 插件 / 档案）+ 「⋯ 更多」菜单（异档、音效、自动轮播开关与间隔、玩法说明）；计数变成左侧纯文字，侧边非当前卡不再堆「进入脑子 / 换封面」按钮（悬停才出现）。</li>' +
        '<li><b>2.5D 选角演出真·全屏</b>：改掉遮罩与按钮类名冲突（原来遮罩缩成 1253×898、四周漏黑边），现在 100vw × 100vh 铺满；「镜头推近 / 拉回」收到右上角，关闭按钮同排。</li>' +
        '<li><b>两处修复</b>：切到第 10 位角色（豆包）时不再因 scrollIntoView 把整页横向滚走、左侧信息被裁；内嵌模式初始化前不再有 drawFx 取空角色报错。</li>' +
        '</ul><br><b>0.21 新增</b><ul>' +
        '<li><b>每张卡牌 2.5D 动态</b>：卡册里每张卡都会呼吸浮动、自动光扫、光晕呼吸；鼠标移到当前卡附近，整张牌跟着倾斜（透视），立绘 / 文字 / 角标分层视差、高光跟随。</li>' +
        '<li><b>第 1 天之后 · 完整三章 & 变体</b>：第二章《长大》（第二环 6 块公共建筑 · 外来者访客 · 城望 60 · 第 100 天钟楼章末）→ 第三章《当家》（第三环 4 块梦想建筑 · 十店三级 · 大型合议审计 · 「登记 / 自己当家」）→ 无尽沙盒（四季、每 14 天节日、城市性格）；E1/E2/E4/E5 四个变体开局与各自目标；十位街坊 2 级 / 3 级后日谈及市长小剧场；第二环城门登记处接待新居民（数据卡新建店）；账本可重读旧案。</li>' +
        '<li><b>对账续作</b>：每日小对账（一天一条，驳回成功口粮 +1）、账塔 100 层无尽挑战（不掉层、每 5 层装订票 +1）；二周目显示「第 N 轮」并保留图鉴。</li>' +
        '</ul><br><b>0.20 新增</b><ul>' +
        '<li><b>大容量存储（IndexedDB）</b>：不再受浏览器 localStorage 约 5 MB 上限——对话、附件、虚拟工作区、快照等改存 IndexedDB（配额通常数百 MB～数 GB），<code>localStorage</code> 同步接口照旧可用；首次启动会自动把旧数据迁进来。设置 → 数据与安全可看实际配额。</li>' +
        '<li><b>封面联动</b>：给角色换封面后，剧情对话立绘 / 头像（千核市、明天见）、工作台头像、卡册以及新增的 <b>2.5D 选角演出</b>都会跟着换；没换封面的仍用默认立绘。舞台左下「✦ 2.5D 演出」可看带透视 / 浮空 / 运镜的演出并直接换人。</li>' +
        '<li><b>第 28 夜 · 总对账</b>：熄灯夜多了一场可选的终局对账（5 条：三勺米 / 第 1025 格 / 第十一件失物 / 第 1 天 / 空着的位置），计 S 评、不卡主线；对完后终局页会记下成绩。</li>' +
        '</ul><br><b>0.19 新增</b><ul>' +
        '<li><b>多档案（Profile）</b>：顶栏点击「👤 档案名」或 设置 → 档案。每个档案有自己独立的对话、角色接口与 API Key、设置、虚拟工作区、插件、MCP 配置；支持新建（可选复制当前档案）、切换、改名、删除、导出 / 导入 JSON（导出文件含 API Key 明文，注意保管）。</li>' +
        '<li><b>定时任务</b>：设置 → 定时任务。每天 / 每周 / 每隔 N 分钟自动给 AI 发一条提示词，把回复摘要用系统通知告诉你；到点时如果正在跑别的任务会自动延后。只在工作台开着时触发（桌面端最小化到托盘仍算开着）。</li>' +
        '<li><b>子 Agent 并行</b>：Agent 新增 dispatch_subagent 工具，可把 2–4 个互不依赖的子任务同时交给子 Agent 各自干活再汇总（子任务里不能再派发；会多花接口额度）。</li>' +
        '<li><b>桌宠缩放修复</b>：小 / 中 / 大 / 特大 现在按比例整体缩放、全身完整显示，不再只是把窗口裁小切掉腿。</li>' +
        '<li><b>跨平台</b>：桌面端补齐 macOS / Linux 的托盘、菜单与构建配置（Windows 已实测，其他系统未实机验证）。</li>' +
        '</ul><br><b>0.18 新增</b><ul>' +
        '<li><b>MCP 连接器</b>：设置 → MCP 可添加外部 MCP 服务器（文件系统、浏览器、数据库……），由本地桥接以 stdio 子进程启动并握手，工具自动接进 Agent（<code>mcp__服务器__工具</code>）。内置一键示例服务器（回显 / 求和 / 倒序 / 本机时间）可先试玩；启动 / 调用全进审计日志。</li>' +
        '<li><b>文件快照与回滚</b>：AI 写 / 改 / 删 / 移动文件或跑命令前自动给工作区存快照（桥接模式存磁盘，最多 40 份；虚拟工作区存浏览器，最多 8 份），「🗂 工作区」弹窗里可一键立即快照、回滚（点两次确认）、删除；Agent 新增 <code>snapshot_workspace</code> / <code>list_snapshots</code> / <code>rollback_snapshot</code> 三个工具，改坏了能撤销。</li>' +
        '<li><b>真插件沙箱</b>：每个插件改在独立的 sandbox iframe（不透明源 + CSP）里运行，通过 postMessage RPC 与工作台通信；插件拿不到页面 DOM、localStorage、API Key，<code>eval</code> / <code>new Function</code> 被 CSP 拦、联网需声明权限且不能访问本机回环。面板类插件（便签）仍能嵌入侧边抽屉，交互不受影响。</li>' +
        '</ul><br><b>0.17 新增</b><ul>' +
        '<li><b>拖放 / 限流 / 安全</b>：文件、文件夹拖入与拖进工作区；429 / 5xx 指数退避重试与自动降级；长对话自动压缩、长任务断点续跑；命令拦截与审计日志。</li>' +
        '</ul><br><b>0.16 新增</b><ul>' +
        '<li><b>桌宠换新 + 修放大</b>：像素小猫换成「大肥鱼」（透明动作视频自备：待机呼吸 / 打盹 / 拖动 / 思考 / 写码 / 敲笔记 / 点击反应 / 回复开心 / 出错），状态跟着工作台走，回复时气泡念出回复摘要；右键或设置里可让大肥鱼用已配置模型<strong>现想一句话</strong>（桌宠本身就是个会说话的 AI）。拖动改用固定尺寸 setBounds，Windows 分数缩放下不再越拖越大。</li>' +
        '<li><b>桌面端 APP</b>（Electron）：内置本地桥接（启动即连，不用装 Python）、系统托盘、全局快捷键、开机自启、关闭到托盘、系统通知、记住窗口位置；工作区文件夹可在界面里换；仍保留「双击 index.html」的纯网页版。</li>' +
        '<li><b>桌宠</b>：透明置顶的像素小猫（橘子 / 芝麻 / 米粒 / 小西柚），单击互动、拖动换位置、双击叫出工作台、右键菜单；AI 干活时冒汗、回好了冒爱心；会自己打盹、待机偶尔说话；透明区域鼠标穿透，不挡桌面。</li>' +
        '<li><b>主题与强调色</b>：深色 / 浅色 / 跟随系统，六种强调色；卡册、工作台、侧栏、弹窗一起换肤。</li>' +
        '<li><b>更顺手的对话</b>：每条消息可复制、朗读（TTS，可自动朗读 + 调语速）、重新生成、编辑重发；对话可导出 Markdown；回复完成可发系统通知。</li>' +
        '<li><b>自定义指令</b>：在「智能体」里写全局规则，追加到每个角色的系统提示词。</li>' +
        '<li><b>插件 M2</b>：插件可用 <code>ctx.tools.register</code> 给 Agent 加工具（内置「文本统计工具」示例；工坊新增「模型工具」模板）。</li>' +
        '</ul><br><b>怎么用</b><ul>' +
        '<li>纯网页：双击 <code>index.html</code> 用 Edge 打开即可（接真实 API 建议这样打开；预览面板的 CSP 会拦外部请求）。</li>' +
        '<li>桌面端：双击项目根目录的 <code>启动桌面端.bat</code>（或 <code>desktop/node_modules/electron/dist/electron.exe desktop</code>）。桌面端与网页版的存档互不相通，可用设置里的「导出 / 导入备份」搬运。</li>' +
        '<li>工作台以外还有卡册、协作卡包、插件工坊、千核市「明天见」与「第 1 天之后」。</li>' +
        '</ul></div>' +
        '</div>';
    }
    return '';
  }

  function renderNav() {
    const nav = $('#setNav');
    if (!nav) return;
    nav.innerHTML = visibleTabs().map((t) => '<button type="button" data-set-tab="' + t.id + '" class="' + (t.id === tab ? 'on' : '') + '" role="tab" aria-selected="' + (t.id === tab ? 'true' : 'false') + '"><i>' + t.ico + '</i>' + t.label + '</button>').join('');
  }
  function renderPane() {
    const pane = $('#setPane');
    if (!pane) return;
    pane.innerHTML = paneHtml(tab);
    pane.scrollTop = 0;
    if (tab === 'data' && window.WBDESKTOP && WBDESKTOP.app && WBDESKTOP.app.dataInfo) {
      try {
        WBDESKTOP.app.dataInfo().then(function (info) {
          const el = document.getElementById('setDataInfo');
          if (!el || !info || !info.ok) return;
          const stt = info.stats || {};
          const b = Number(stt.bytes) || 0;
          const sz = b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');
          el.textContent = '占用约 ' + sz + ' · ' + (stt.files || 0) + ' 个文件（不含缓存目录）';
        }, function () {});
      } catch (e) {}
    }
  }
  function refreshOut(path) {
    const pane = $('#setPane');
    if (!pane) return;
    const out = pane.querySelector('[data-out="' + path + '"]');
    if (out) out.textContent = fmtVal(path, getPath(db, path));
  }

  /* ---------------- 动作 ---------------- */
  function exportBackup() {
    const keys = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k !== '__wb_profiles_v1') keys[k] = localStorage.getItem(k);
      }
    } catch (e) {}
    const data = { app: 'tonari', version: VERSION, at: new Date().toISOString(), keys: keys };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    const name = 'Tonari-backup-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 5000);
    toast('已导出备份（含 ' + Object.keys(keys).length + ' 项数据，注意里面含 API Key）');
  }
  function importBackupFile(file) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      let obj;
      try { obj = JSON.parse(String(fr.result || '')); } catch (e) { toast('备份文件不是合法 JSON'); return; }
      if (!obj || typeof obj !== 'object' || !obj.keys || typeof obj.keys !== 'object') { toast('这不是工作台导出的备份文件'); return; }
      let n = 0;
      try {
        Object.keys(obj.keys).forEach((k) => {
          if (/^p:|^__wb_profiles_v1$/.test(k)) return;
          const v = obj.keys[k];
          if (typeof v !== 'string') return;
          localStorage.setItem(k, v);
          n++;
        });
      } catch (e) { toast('写入失败：本地存储空间不足，只导入了 ' + n + ' 项'); return; }
      toast('已导入 ' + n + ' 项数据，即将刷新页面…');
      setTimeout(() => { try { location.reload(); } catch (e) {} }, 700);
    };
    fr.onerror = () => toast('备份文件读取失败');
    fr.readAsText(file);
  }
  function handleBgFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) { toast('请选择图片文件（png / jpg / webp 等）'); return; }
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const MAX = 1600;
          let w = img.naturalWidth || 1600, h = img.naturalHeight || 900;
          const k = Math.min(1, MAX / Math.max(w, h));
          w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#0b0c16'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let q = 0.82;
          let data = cv.toDataURL('image/jpeg', q);
          while (data.length > 1100000 && q > 0.42) { q -= 0.12; data = cv.toDataURL('image/jpeg', q); }
          if (data.length > 1700000) { toast('这张图压缩后还是太大，换一张小一点的吧'); return; }
          if (set({ look: { bg: 'image', img: data } })) {
            toast('已设为对话背景（' + w + '×' + h + ' · 约 ' + Math.round(data.length / 1024) + ' KB）');
            renderPane();
          }
        } catch (e) { toast('处理图片失败：' + ((e && e.message) || e)); }
      };
      img.onerror = () => toast('图片读不出来，换一张试试');
      img.src = String(fr.result);
    };
    fr.onerror = () => toast('图片读取失败');
    fr.readAsDataURL(file);
  }

  function arm(btn, fn) {
    if (!btn) return;
    if (btn.dataset.arm === '1') {
      clearTimeout(armTimer);
      btn.dataset.arm = '';
      const old = btn.dataset.oldText || '';
      if (old) btn.textContent = old;
      btn.classList.remove('arm');
      fn();
      return;
    }
    const old = btn.textContent;
    btn.dataset.oldText = old;
    btn.dataset.arm = '1';
    btn.classList.add('arm');
    btn.textContent = '再点一次确认';
    clearTimeout(armTimer);
    armTimer = setTimeout(() => {
      try {
        if (btn.dataset.arm === '1') { btn.dataset.arm = ''; btn.textContent = btn.dataset.oldText || old; btn.classList.remove('arm'); }
      } catch (e) {}
    }, 2800);
  }

  function onPaneClick(e) {
    /* 0.27：上下文窗口预设按钮（8K / 32K / 128K / 256K / 512K / 1M） */
    const ctxChip = e.target.closest('#setCtxChips [data-ctx]');
    if (ctxChip && window.CtxWin) {
      const win = CtxWin.set(Number(ctxChip.dataset.ctx));
      const range = document.getElementById('setCtxRange');
      if (range) range.value = String(CtxWin.tokensToSlider(win));
      const out = document.getElementById('setCtxVal');
      if (out) out.textContent = CtxWin.fmt(win) + ' · ' + CtxWin.level(win);
      const chips = document.getElementById('setCtxChips');
      if (chips) chips.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.ctx) === win); });
      return;
    }
    /* 0.19 档案 / 定时任务面板 */
    if (window.WBProfile && WBProfile.onPaneClick && WBProfile.onPaneClick(e, { rerender: renderPane, toast: toast })) return;
    if (window.WBCron && WBCron.onPaneClick && WBCron.onPaneClick(e, { rerender: renderPane, toast: toast })) return;
    /* 0.18 MCP 连接器面板 */
    if (window.MCPBridge && MCPBridge.onPaneClick && MCPBridge.onPaneClick(e, { rerender: renderPane, toast: toast })) return;
    /* 背景选择 */
    const ch = e.target.closest('[data-choice]');
    if (ch) {
      const val = ch.dataset.val;
      if (ch.dataset.choice === 'look.accent') {
        if (set({ look: { accent: val } })) { toast('强调色已切换'); renderPane(); }
        return;
      }
      const patch = { look: { bg: val } };
      if (val === 'image' && !db.look.img) {
        /* 选「自定义图片」但还没传图：打开文件选择器 */
        const input = $('#setBgFile');
        if (input) input.click();
        return;
      }
      if (set(patch)) {
        if (val === 'image') toast('已换成自定义图片背景');
        renderPane();
      }
      return;
    }
    /* 桌面端：桌宠 / 窗口设置 */
    const dtg = e.target.closest('[data-dtoggle]');
    if (dtg) { onDesktopToggle(dtg.dataset.dtoggle); return; }
    const dch = e.target.closest('[data-dchoice]');
    if (dch) {
      const key = dch.dataset.dchoice, val = dch.dataset.val;
      if (!window.WBDESKTOP) return;
      const patch = {}; patch[key] = val;
      WBDESKTOP.pet.set(patch).then(function () { toast('桌宠形象已切换'); renderPane(); });
      return;
    }
    const dact = e.target.closest('[data-dact]');
    if (dact) { onDesktopAct(dact.dataset.dact); return; }
    /* 开关 */
    const tg = e.target.closest('[data-toggle]');
    if (tg) {
      const path = tg.dataset.toggle;
      if (path === 'ws.tools') {
        if (!window.Workspace) return;
        const next = !Workspace.toolsEnabled();
        Workspace.setTools(next);
        tg.setAttribute('aria-pressed', next ? 'true' : 'false');
        toast(next ? '已开启 AI 工具调用（Agent 模式）' : '已关闭工具调用：AI 只聊天，不动文件');
        return;
      }
      const cur = !!getPath(db, path);
      const next = !cur;
      if (set(buildPatch(path, next))) {
        tg.setAttribute('aria-pressed', next ? 'true' : 'false');
        if (path === 'general.notify' && next && !window.WBDESKTOP && window.Notification) {
          try {
            if (Notification.permission === 'default') {
              Notification.requestPermission().then(function (p) {
                toast(p === 'granted' ? '已允许系统通知' : '浏览器没有允许通知：回复完成时不会弹窗');
              });
            } else if (Notification.permission === 'denied') {
              toast('浏览器已禁止本页通知：请在地址栏左侧的站点设置里允许通知');
            }
          } catch (e) {}
        }
      }
      return;
    }
    /* 分段选择 */
    const sg = e.target.closest('[data-seg] button');
    if (sg) {
      const seg = sg.closest('[data-seg]');
      const path = seg.dataset.seg;
      if (path === 'look.theme') {
        const th = sg.dataset.val;
        if (set({ look: { theme: th } })) { toast('主题：' + (THEME_LABEL[th] || th)); renderPane(); }
        return;
      }
      const val = sg.dataset.val === '1';
      if (set(buildPatch(path, val))) {
        seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === sg));
        renderPane();
      }
      return;
    }
    /* 动作按钮 */
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'clear-trusted') {
      if (set({ agent: { trustedTools: [] } })) { toast('已清除「以后都允许」的工具，之后敏感操作会重新询问'); renderPane(); }
    } else if (a === 'clear-memory') {
      if (!window.WBMemory) { toast('记忆模块还没加载'); return; }
      const r = WBMemory.clear();
      toast('已清空长期记忆（' + ((r && r.removed) || 0) + ' 条）');
      renderPane();
    } else if (a === 'reset-look') {
      if (set({ look: clone(DEFAULTS.look) })) { toast('外观已恢复默认'); renderPane(); }
    } else if (a === 'pick-bg') {
      const input = $('#setBgFile');
      if (input) input.click();
    } else if (a === 'clear-bg') {
      if (set({ look: { bg: 'aurora', img: '', url: '' } })) { toast('已清除自定义背景'); renderPane(); }
    } else if (a === 'apply-bg-url') {
      const inp = $('#setBgUrl');
      const v = inp ? inp.value.trim() : '';
      if (!/^https?:\/\//i.test(v)) { toast('请填写 http:// 或 https:// 开头的图片链接'); if (inp) inp.focus(); return; }
      if (set({ look: { bg: 'url', url: v } })) { toast('已应用图片链接作为对话背景'); renderPane(); }
    } else if (a === 'open-workspace') {
      close();
      if (window.Workspace) Workspace.openModal();
    } else if (a === 'open-api') {
      close();
      const id = act.dataset.id;
      if (window.Workbench) {
        if (Workbench.openApiFor) Workbench.openApiFor(id);
        else if (Workbench.bridge && Workbench.bridge.openApiFor) Workbench.bridge.openApiFor(id);
      }
    } else if (a === 'open-api-cur') {
      close();
      if (window.Workbench) { if (Workbench.openApiFor) Workbench.openApiFor(Workbench.getChar ? Workbench.getChar() : ''); }
    } else if (a === 'export') {
      exportBackup();
    } else if (a === 'import') {
      arm(act, () => { const f = $('#setImportFile'); if (f) f.click(); });
    } else if (a === 'clear-vfs') {
      arm(act, () => {
        if (!window.Workspace) { toast('工作区模块还没加载'); return; }
        Workspace.clearVfs().then((r) => {
          toast(r && r.ok ? ('虚拟工作区已清空' + (r.removed ? '（删除 ' + r.removed + ' 项）' : '')) : ('清空失败：' + ((r && r.error) || '未知错误')));
        });
      });
    } else if (a === 'reset-chats') {
      arm(act, () => {
        try { localStorage.removeItem('ai-wb-chat-v1'); } catch (err) {}
        toast('已清空全部对话，即将刷新页面…');
        setTimeout(() => { try { location.reload(); } catch (err) {} }, 650);
      });
    } else if (a === 'reset-settings') {
      arm(act, () => { resetAll(); renderPane(); toast('设置已恢复默认'); });
    } else if (a === 'audit-clear') {
      arm(act, () => { if (window.Workspace && Workspace.clearAudit) Workspace.clearAudit(); renderPane(); toast('已清空前端工具审计记录'); });
    } else if (a === 'audit-export') {
      (async function () {
        const data = { exportedAt: new Date().toISOString(), toolAudit: (window.Workspace && Workspace.auditRaw) ? Workspace.auditRaw() : [], bridgeAudit: null };
        if (window.Workspace && Workspace.fetchBridgeAudit) {
          try {
            const r = await Workspace.fetchBridgeAudit(600);
            if (r && r.ok) data.bridgeAudit = r.items || [];
          } catch (e) {}
        }
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a2 = document.createElement('a');
        a2.href = url; a2.download = 'pixel-classroom-audit-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a2); a2.click(); a2.remove();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 5000);
        toast('已导出审计：工具 ' + data.toolAudit.length + ' 条' + (data.bridgeAudit ? ' · 桥接 ' + data.bridgeAudit.length + ' 条' : '（桥接未连接，只导出了前端记录）'));
      })();
    }
  }

  function onPaneInput(e) {
    /* 0.27：上下文窗口滑块（指数刻度 0–100 → 8K–1M） */
    if (e.target && e.target.id === 'setCtxRange' && window.CtxWin) {
      const win = CtxWin.sliderTo(e.target.value);
      CtxWin.set(win);
      const out = document.getElementById('setCtxVal');
      if (out) out.textContent = CtxWin.fmt(win) + ' · ' + CtxWin.level(win);
      const chips = document.getElementById('setCtxChips');
      if (chips) chips.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', Number(b.dataset.ctx) === win); });
      return;
    }
    const dr = e.target.closest('[data-drange]');
    if (dr) {
      const pane = $('#setPane');
      const out = pane && pane.querySelector('[data-dout="' + dr.dataset.drange + '"]');
      if (out) out.textContent = fmtD(dr.dataset.drange, dr.value);
      return;
    }
    const el = e.target.closest('[data-set]');
    if (!el) return;
    const path = el.dataset.set;
    const type = el.dataset.type || 'num';
    const val = type === 'num' ? Number(el.value) : (type === 'bool' ? el.checked : el.value);
    if (set(buildPatch(path, val))) refreshOut(path);
  }
  function onPaneChange(e) {
    const t = e.target;
    if (!t) return;
    if (window.WBProfile && WBProfile.onPaneChange && WBProfile.onPaneChange(e, { rerender: renderPane, toast: toast })) return;
    if (window.WBCron && WBCron.onPaneChange && WBCron.onPaneChange(e, { rerender: renderPane, toast: toast })) return;
    const dr = t.closest && t.closest('[data-drange]');
    if (dr && window.WBDESKTOP) {
      const key = dr.dataset.drange;
      const patch = {}; patch[key] = Number(dr.value);
      WBDESKTOP.pet.set(patch).then(function () {
        toast(key === 'scale' ? ('桌宠大小：' + fmtD('scale', patch.scale)) : ('桌宠不透明度：' + fmtD('opacity', patch.opacity)));
        renderPane();
      });
      return;
    }
    if (t.id === 'setBgFile') {
      const f = t.files && t.files[0];
      t.value = '';
      handleBgFile(f);
      return;
    }
    if (t.id === 'setImportFile') {
      const f = t.files && t.files[0];
      t.value = '';
      importBackupFile(f);
      return;
    }
    const el = t.closest('[data-set]');
    if (el && el.dataset.type === 'num') { /* range 已实时保存 */ }
  }

  /* ---------------- 桌面端控制 ---------------- */
  function onDesktopToggle(key) {
    if (!window.WBDESKTOP) return;
    const st = desktopState();
    if (!st) return;
    if (key === 'autoLaunch') {
      const next = !st.desktop.autoLaunch;
      WBDESKTOP.app.setAutoLaunch(next).then(function (r) {
        if (r && r.ok) toast(next ? '已开启开机自动启动' : '已关闭开机自动启动'); else toast('设置失败：' + ((r && r.error) || '未知错误'));
        renderPane();
      });
      return;
    }
    if (key === 'closeToTray') {
      const next = !st.desktop.closeToTray;
      WBDESKTOP.desktop.set({ closeToTray: next }).then(function () {
        toast(next ? '关闭窗口时将收进系统托盘' : '关闭窗口将直接退出');
        renderPane();
      });
      return;
    }
    const cur = !!(st.pet && st.pet[key]);
    const next = !cur;
    const patch = {}; patch[key] = next;
    WBDESKTOP.pet.set(patch).then(function () {
      if (key === 'enabled') toast(next ? '桌宠已出现' : '桌宠已隐藏（可在托盘菜单重新显示）');
      else if (key === 'locked') toast(next ? '已开启鼠标穿透：桌宠暂时点不到' : '已解除穿透');
      else if (key === 'topMost') toast(next ? '桌宠已置顶' : '已取消置顶');
      else if (key === 'idleTalk') toast(next ? '待机说话：开' : '待机说话：关');
      renderPane();
    });
  }
  function onDesktopAct(act) {
    if (!window.WBDESKTOP) return;
    const st = desktopState();
    if (act === 'pet-say') {
      if (!st.pet.enabled) { toast('先打开「显示桌宠」再让它说话'); return; }
      if (WBDESKTOP.pet.aiSay) { try { WBDESKTOP.pet.aiSay(); } catch (e) {} }
      else WBDESKTOP.pet.event('say', { text: '我在呢，有事就叫我。' });
      return;
    }
    if (act === 'pick-root' || act === 'pick-root-copy') {
      const copy = act === 'pick-root-copy';
      WBDESKTOP.workspace.pickFolder({ copy: copy }).then(function (r) {
        if (r && r.ok) {
          if (window.Workspace && Workspace.refreshBridge) { try { Workspace.refreshBridge(); } catch (e) {} }
          toast('工作区已切换到：' + r.root + (copy ? ('（已复制旧文件 ' + (r.copied == null ? '?' : r.copied) + ' 个' + (r.skipped ? '，跳过 ' + r.skipped + ' 个依赖/缓存目录' : '') + '；旧文件夹保留作备份）' + (r.note ? ' · ' + r.note : '')) : ''), 5200);
          renderPane();
        } else if (r && r.error) toast('切换失败：' + r.error);
      });
      return;
    }
    if (act === 'change-data-dir') {
      WBDESKTOP.app.pickDataDir().then(function (r) {
        if (!r || !r.ok) { if (r && r.error) toast('选择目录失败：' + r.error); return; }
        if (!window.confirm('将把当前应用数据（对话 / 设置 / API Key / 卡册 / 存档）复制到：\n' + r.dir + '\n\n完成后应用会自动重启；旧目录会保留作备份。继续吗？')) return;
        toast('正在搬迁数据并重启，请稍候…', 6000);
        WBDESKTOP.app.setDataDir(r.dir, { move: true }).then(function (res) {
          if (res && res.ok) toast('数据目录已设为：' + res.dir + '（复制 ' + (res.copied || 0) + ' 个文件），应用即将重启…', 6000);
          else toast('设置失败：' + ((res && res.error) || '未知错误'));
        });
      });
      return;
    }
    if (act === 'reset-data-dir') {
      if (!window.confirm('恢复默认数据目录（%APPDATA%\\pixel-classroom-desktop）？\n\n会把当前数据复制回默认目录并重启；原自定义目录会保留作备份。继续吗？')) return;
      toast('正在复制回默认目录并重启，请稍候…', 6000);
      WBDESKTOP.app.setDataDir('', { move: true }).then(function (res) {
        if (res && res.ok) toast('已恢复默认数据目录，应用即将重启…', 5000);
        else toast('设置失败：' + ((res && res.error) || '未知错误'));
      });
      return;
    }
    if (act === 'open-root') { WBDESKTOP.workspace.openFolder(); return; }
    if (act === 'open-data') { WBDESKTOP.app.openData(); return; }
    if (act === 'shortcut') {
      const presets = ['CommandOrControl+Alt+W', 'CommandOrControl+Shift+Space', 'Alt+Shift+W', 'CommandOrControl+Alt+K', 'F9'];
      const cur = st.desktop.shortcut || presets[0];
      const next = presets[(presets.indexOf(cur) + 1) % presets.length];
      WBDESKTOP.desktop.setShortcut(next).then(function (r) {
        if (r && r.ok) { toast('快捷键已改为：' + prettyAccel(next)); renderPane(); }
        else { toast('设置失败：' + ((r && r.error) || '未知错误')); renderPane(); }
      });
    }
  }

  function bindUi() {
    if (bound) return;
    bound = true;
    const m = $('#setModal');
    if (!m) return;
    const nav = $('#setNav');
    if (nav) nav.addEventListener('click', (e) => {
      const b = e.target.closest('[data-set-tab]');
      if (!b) return;
      tab = b.dataset.setTab;
      try { localStorage.setItem(TAB_KEY, tab); } catch (err) {}
      renderNav();
      renderPane();
    });
    const pane = $('#setPane');
    if (pane) {
      pane.addEventListener('click', onPaneClick);
      pane.addEventListener('input', onPaneInput);
      pane.addEventListener('change', onPaneChange);
    }
    const x = $('#setClose');
    if (x) x.addEventListener('click', close);
    m.addEventListener('click', (e) => { if (e.target === m) close(); });
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || m.hidden) return;
      const open = m.classList.contains('open');
      if (open) close();
    });
  }

  function open(tabId) {
    bindUi();
    if (tabId && visibleTabs().some((t) => t.id === tabId)) tab = tabId;
    const m = $('#setModal');
    if (!m) return;
    renderNav();
    renderPane();
    m.hidden = false;
    void m.offsetWidth;
    m.classList.add('open');
    document.body.classList.add('overlay-open');
    sfx('open');
    setTimeout(() => { try { const x = $('#setClose'); if (x) x.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function close() {
    const m = $('#setModal');
    if (!m || m.hidden) return;
    m.classList.remove('open');
    setTimeout(() => {
      if (m.classList.contains('open')) return;
      m.hidden = true;
      if (window.syncOverlayLock) { try { syncOverlayLock(); } catch (e) {} }
    }, 200);
  }
  function isOpen() {
    const m = $('#setModal');
    return !!(m && !m.hidden && m.classList.contains('open'));
  }
  function currentTab() { return tab; }

  bindUi();
  apply();
  if (window.WBDESKTOP && WBDESKTOP.onConfig) {
    WBDESKTOP.onConfig(function () {
      if (isOpen() && (tab === 'desktop')) { try { renderPane(); } catch (e) {} }
    });
  }

  return {
    VERSION: VERSION,
    get: function () { return clone(db); },
    set: set,
    reset: function () { resetAll(); renderPane(); },
    apply: apply,
    open: open,
    close: close,
    isOpen: isOpen,
    currentTab: currentTab,
    hintText: hintText,
    sendKeyName: sendKeyName,
    onChange: onChange,
    isAutoOpenErr: function () { return db.agent.autoOpenErr !== false; },
    _debug: {
      openTab: function (id) { open(id); },
      rerender: renderPane,
      exportData: function () {
        const keys = {};
        for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k !== '__wb_profiles_v1') keys[k] = localStorage.getItem(k); }
        return { app: 'tonari', version: VERSION, keys: keys };
      },
      importText: function (text) {
        try {
          const obj = JSON.parse(text);
          if (!obj || !obj.keys) return { ok: false, error: 'bad backup' };
          let n = 0;
          Object.keys(obj.keys).forEach((k) => { if (!/^p:|^__wb_profiles_v1$/.test(k) && typeof obj.keys[k] === 'string') { localStorage.setItem(k, obj.keys[k]); n++; } });
          return { ok: true, n: n };
        } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
      }
    }
  };
})();
