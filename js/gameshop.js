/* =========================================================
   AI 工作台 · 玩法工坊（0.25）
   用户自己的网页小游戏，替换掉默认自带的游戏「位置」——入口照旧，点开就是你的游戏；默认永远保留、随时恢复
     - 槽位：town 千核市：明天见 / city 第 1 天之后 / mind 夜巡档案 / ledger 对账簿
     - 数据：localStorage ai-wb-gameshop-v1 { v, custom: { slot: { name, html, bytes, at, from } } }
     - 打补丁：加载时包一层 Town.open / City.open / Mind.open|openCity|openArchive / Duel.openBuilder
     - 运行：全屏 #gsPlay（顶部细条 + sandbox iframe srcdoc）；关闭时清空 srcdoc 停掉游戏
     - 依赖：Town / City / Mind / Duel 已加载（index.html 里排在 city.js 之后）；Workspace（可选，读工作区 html）
   ========================================================= */
window.GameShop = (function () {
  'use strict';

  const KEY = 'ai-wb-gameshop-v1';
  const MAX_CHARS = 2 * 1024 * 1024;   /* 2 MB（按字符计，中文偏保守） */
  const SHARE_PREFIX = 'WBGAME1:';      /* 0.26：本地分享码前缀（base64 的 JSON）*/
  const $ = (s, r) => (r || document).querySelector(s);

  const SLOTS = [
    { id: 'town', ico: '🌇', name: '千核市：明天见', desc: '第五家店收件铺 · 28 天经营 × 剧情 × 对账', where: '顶栏「🌇 千核市」、工作台等待面板' },
    { id: 'city', ico: '🏙', name: '第 1 天之后', desc: '城图三章 · 补圈 / 长大 / 当家 · 无尽沙盒', where: '第 1 天之后结局、千核市账本「进城」' },
    { id: 'mind', ico: '🗂', name: '夜巡档案', desc: '四桩旧案 · 四个街区搜证推理（同一条街的前传）', where: '「⋯ → 异档」、工作台「进入 TA 的脑子」、千核市「旧案重读」' },
    { id: 'ledger', ico: '📒', name: '对账簿', desc: '组簿 / 装订 / 撕页（账本里的对账簿入口）', where: '千核市 / 城内 账本 → 对账簿' },
    { id: 'party', ico: '🎲', name: '联机游戏（伙伴区）', desc: '同一局域网的伙伴一起玩 · 内置联机五子棋；可换成自己写的联机 HTML（用 window.WBParty 收发消息）', where: '顶部「⋯ → 👥 伙伴区」→ 游戏大厅 开一桌' }
  ];

  let st = { v: 1, custom: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && raw.custom && typeof raw.custom === 'object') st.custom = raw.custom;
  } catch (e) { st.custom = {}; }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); return true; } catch (e) { return false; }
  }
  function slotOf(id) { for (let i = 0; i < SLOTS.length; i++) if (SLOTS[i].id === id) return SLOTS[i]; return null; }
  function customOf(id) { const c = st.custom[id]; return (c && typeof c.html === 'string' && c.html) ? c : null; }
  function isReplaced(id) { return !!customOf(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(2) + ' MB';
    if (n >= 1024) return Math.round(n / 102.4) / 10 + ' KB';
    return n + ' 字符';
  }
  function fmtTime(ts) {
    try {
      const d = new Date(ts);
      const p = (x) => String(x).padStart(2, '0');
      return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    } catch (e) { return ''; }
  }
  function toast(msg) {
    if (window.Workbench && Workbench.bridge && Workbench.bridge.toast) { try { Workbench.bridge.toast(msg); return; } catch (e) {} }
    if (window.Town && Town.notify && Town.isOpen && Town.isOpen()) { try { Town.notify(msg); return; } catch (e2) {} }
    if (window.City && City.notify && City.isOpen && City.isOpen()) { try { City.notify(msg); return; } catch (e3) {} }
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* ---------------- 校验 / 增删改 ---------------- */
  function validate(html) {
    if (typeof html !== 'string' || !html.trim()) return { ok: false, error: '内容是空的' };
    if (html.length > MAX_CHARS) return { ok: false, error: '太大了（' + fmtSize(html.length) + '，上限 2 MB）——把图片 / 音频压小，或改成单个 HTML（内联 CSS/JS）' };
    const low = html.toLowerCase();
    if (low.indexOf('<html') < 0 && low.indexOf('<body') < 0 && low.indexOf('<script') < 0 && low.indexOf('<!doctype') < 0) {
      return { ok: false, error: '这看起来不是网页文件（没有 <html> / <body> / <script>）' };
    }
    return { ok: true };
  }
  function cleanName(name, fallback) {
    let n = String(name == null ? '' : name).replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\.(html?|wbgame)$/i, '').replace(/\s+/g, ' ').trim();
    if (!n) n = fallback || '自定义游戏';
    return n.slice(0, 40);
  }
  function setCustom(id, data, opts) {
    const slot = slotOf(id);
    if (!slot) return { ok: false, error: '没有这个游戏位置：' + id };
    data = data || {};
    const html = String(data.html == null ? '' : data.html);
    const v = validate(html);
    if (!v.ok) return v;
    const rec = {
      name: cleanName(data.name, '我的小游戏'),
      html: html,
      bytes: html.length,
      at: Date.now(),
      from: String(data.from || 'paste').slice(0, 30)
    };
    st.custom[id] = rec;
    if (!save()) { delete st.custom[id]; return { ok: false, error: '保存失败：存储空间不足或被浏览器禁用' }; }
    if (!opts || !opts.silent) { renderSlots(); }
    try { if (window.Party && Party.refreshLobby) Party.refreshLobby(); } catch (eP) {}
    return { ok: true, name: rec.name, bytes: rec.bytes };
  }
  function restore(id) {
    if (!slotOf(id)) return { ok: false, error: '没有这个位置' };
    const had = !!st.custom[id];
    delete st.custom[id];
    save();
    renderSlots();
    try { if (window.Party && Party.refreshLobby) Party.refreshLobby(); } catch (eP) {}
    return { ok: true, had: had };
  }

  /* ---------------- 0.26 本地分享（不经过网络） ----------------
     ① .wbgame 文件：一段 JSON { format:'wbgameshare', v:1, name, html, ... }，下载发给朋友 → 对方在工坊「换成一个游戏… → 选本机文件」选它
     ② 分享码：WBGAME1:<base64(JSON)>，复制发给朋友 → 对方粘贴进「粘贴 HTML 代码 / 分享码」框
     ③ 同一台电脑 / 同一个工作区：把 .wbgame 导进另一个档案即可 */
  function b64enc(str) {
    const bytes = new TextEncoder().encode(String(str));
    let bin = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(bin);
  }
  function b64dec(b64) {
    const bin = atob(String(b64).replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function makeShare(id) {
    const c = customOf(id);
    if (!c) return null;
    const slot = slotOf(id);
    return { format: 'wbgameshare', v: 1, from: 'Tonari · 玩法工坊', slot: slot ? slot.id : '', slotName: slot ? slot.name : '', name: c.name, at: c.at || Date.now(), bytes: c.bytes || c.html.length, html: c.html };
  }
  function shareText(id) {
    const o = makeShare(id);
    if (!o) return '';
    try { return SHARE_PREFIX + b64enc(JSON.stringify(o)); } catch (e) { return ''; }
  }
  /* 解析分享文件 / 分享码；不是分享内容返回 null；是但坏了返回 { error } */
  function parseShare(raw) {
    let t = String(raw == null ? '' : raw).replace(/^\uFEFF/, '').trim();
    if (!t) return null;
    if (t.indexOf(SHARE_PREFIX) === 0) {
      try { t = b64dec(t.slice(SHARE_PREFIX.length)); } catch (e) { return { error: '分享码损坏了（base64 解不开），让对方重新复制一份' }; }
    }
    if (t.charAt(0) !== '{') return null;
    let o = null;
    try { o = JSON.parse(t); } catch (e) { return { error: '这段内容像分享文件，但 JSON 解析失败（可能被截断了）' }; }
    if (!o || typeof o !== 'object') return null;
    const isShare = (o.format === 'wbgameshare' || o.format === 'wbgame' || o.type === 'wbgameshare');
    if (!isShare) return null;
    if (typeof o.html !== 'string' || !o.html) return { error: '分享文件里没有游戏内容（html 为空）' };
    return { name: cleanName(o.name, '分享的游戏'), html: o.html, from: 'share', slotName: String(o.slotName || '') };
  }
  function downloadShare(id) {
    const o = makeShare(id);
    if (!o) { toast('这个位置还没有自定义游戏'); return false; }
    try {
      const blob = new Blob([JSON.stringify(o)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = cleanName(o.name, 'game') + '.wbgame';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e0) {} }, 3000);
      return true;
    } catch (e) { toast('导出失败：' + ((e && e.message) || e)); return false; }
  }
  function fallbackCopy(txt, ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta); ta.select();
      const good = document.execCommand('copy');
      ta.remove();
      if (good) ok(); else toast('复制失败：请点开「分享」里的文本框手动全选复制');
    } catch (e) { toast('复制失败：请手动复制分享码'); }
  }
  function copyShareCode(id, okMsg) {
    const code = shareText(id);
    if (!code) { toast('没有可分享的自定义游戏'); return; }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => toast(okMsg || '分享码已复制'), () => fallbackCopy(code, () => toast(okMsg || '分享码已复制')));
        return;
      }
    } catch (e) {}
    fallbackCopy(code, () => toast(okMsg || '分享码已复制'));
  }

  /* ---------------- 自定义游戏全屏层 ---------------- */
  let playEl = null, playName = null, playSub = null, frame = null, playCur = null;
  function ensurePlay() {
    if (playEl) return;
    playEl = document.createElement('div');
    playEl.className = 'gs-play';
    playEl.id = 'gsPlay';
    playEl.hidden = true;
    playEl.innerHTML =
      '<header class="gs-bar">' +
        '<div class="gs-bar-l"><span class="gs-badge">🎮 自定义游戏</span><b id="gsPlayName">自定义游戏</b><i id="gsPlaySub"></i></div>' +
        '<div class="gs-bar-r">' +
          '<button class="gs-bbtn" id="gsPlayShare" type="button" title="本地分享：下载 .wbgame 文件（发给朋友，对方在玩法工坊导入即可）">📤 分享</button>' +
          '<button class="gs-bbtn" id="gsPlayRestore" type="button" title="删掉这个自定义游戏，换回默认自带的那个">↩ 恢复默认</button>' +
          '<button class="gs-bbtn primary" id="gsPlayExit" type="button" title="退出自定义游戏">✕ 退出游戏</button>' +
        '</div>' +
      '</header>' +
      '<iframe id="gsFrame" class="gs-frame" title="自定义游戏" ' +
        'sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock"></iframe>';
    document.body.appendChild(playEl);
    playName = $('#gsPlayName', playEl);
    playSub = $('#gsPlaySub', playEl);
    frame = $('#gsFrame', playEl);
    $('#gsPlayExit', playEl).addEventListener('click', () => closePlay());
    $('#gsPlayShare', playEl).addEventListener('click', () => {
      const id = playCur && playCur.slot;
      if (!id) return;
      const c = customOf(id);
      if (downloadShare(id)) {
        const kb = c ? Math.max(1, Math.round(c.bytes / 102.4) / 10) : 0;
        toast('已下载分享文件「' + cleanName((c && c.name) || 'game', 'game') + '.wbgame」（' + kb + ' KB）—— 发给朋友，对方在 玩法工坊 → 换成一个游戏… 里选这个文件即可');
      }
    });
    $('#gsPlayRestore', playEl).addEventListener('click', () => {
      const id = playCur && playCur.slot;
      if (!id) return;
      const slot = slotOf(id);
      restore(id);
      closePlay(true);
      toast('已恢复默认：' + (slot ? slot.name : id));
      openDefault(id);
    });
  }
  function play(id, opts) {
    opts = opts || {};
    const c = customOf(id);
    if (!c) return false;
    ensurePlay();
    const slot = slotOf(id);
    playCur = { slot: id, onClose: typeof opts.onClose === 'function' ? opts.onClose : null };
    playName.textContent = c.name;
    playSub.textContent = '替换的是：' + (slot ? slot.ico + ' ' + slot.name : id);
    frame.srcdoc = c.html;
    playEl.hidden = false;
    document.body.classList.add('overlay-open');
    if (window.syncOverlayLock) { try { window.syncOverlayLock(); } catch (e) {} }
    return true;
  }
  function closePlay(silent) {
    if (!playEl || playEl.hidden) return;
    playEl.hidden = true;
    try { frame.srcdoc = ''; } catch (e) {}
    const cb = playCur && playCur.onClose;
    playCur = null;
    if (window.syncOverlayLock) { try { window.syncOverlayLock(); } catch (e2) {} }
    if (!silent && cb) { try { cb(); } catch (e3) {} }
  }
  function isPlaying() { return !!(playEl && !playEl.hidden); }

  /* ---------------- 包一层默认入口（加载时执行一次） ---------------- */
  const orig = { townOpen: null, cityOpen: null, mindOpen: null, mindOpenCity: null, mindOpenArchive: null, duelBuilder: null };
  function passedOnClose(o) { return (o && typeof o.onClose === 'function') ? o.onClose : null; }
  function wrapAll() {
    if (window.Town && typeof Town.open === 'function' && !orig.townOpen) {
      orig.townOpen = Town.open;
      Town.open = function (opts) {
        if (customOf('town')) { play('town', { onClose: passedOnClose(opts) }); return; }
        return orig.townOpen.apply(Town, arguments);
      };
    }
    if (window.City && typeof City.open === 'function' && !orig.cityOpen) {
      orig.cityOpen = City.open;
      City.open = function (opts) {
        if (customOf('city')) { play('city', { onClose: passedOnClose(opts) }); return; }
        return orig.cityOpen.apply(City, arguments);
      };
    }
    if (window.Mind && typeof Mind.open === 'function' && !orig.mindOpen) {
      orig.mindOpen = Mind.open;
      orig.mindOpenCity = Mind.openCity;
      orig.mindOpenArchive = Mind.openArchive;
      Mind.open = function (id, from, cb) {
        if (customOf('mind')) { play('mind', { onClose: typeof cb === 'function' ? cb : null }); return; }
        return orig.mindOpen.apply(Mind, arguments);
      };
      Mind.openCity = function (from, cb) {
        if (customOf('mind')) { play('mind', { onClose: typeof cb === 'function' ? cb : null }); return; }
        return orig.mindOpenCity.apply(Mind, arguments);
      };
      Mind.openArchive = function () {
        if (customOf('mind')) { play('mind', {}); return; }
        return orig.mindOpenArchive.apply(Mind, arguments);
      };
    }
    if (window.Duel && typeof Duel.openBuilder === 'function' && !orig.duelBuilder) {
      orig.duelBuilder = Duel.openBuilder;
      Duel.openBuilder = function (opts) {
        if (customOf('ledger')) { play('ledger', { onClose: passedOnClose(opts) }); return; }
        return orig.duelBuilder.apply(Duel, arguments);
      };
    }
  }
  function openDefault(id) {
    try {
      if (id === 'town' && orig.townOpen) { orig.townOpen.call(window.Town, {}); return; }
      if (id === 'city' && orig.cityOpen) { orig.cityOpen.call(window.City, { from: 'workshop' }); return; }
      if (id === 'mind' && orig.mindOpenCity) { orig.mindOpenCity.call(window.Mind, 'workbench'); return; }
      if (id === 'ledger' && orig.duelBuilder) { orig.duelBuilder.call(window.Duel, {}); return; }
      if (id === 'party') { if (window.Party) Party.open(); return; }
    } catch (e) {}
  }

  /* ---------------- 工坊弹窗 ---------------- */
  let modal = null, slotsBox = null, imp = null, impSlot = null, wsListCache = null;
  let shareBox = null, shareSlot = null;
  let uiBuilt = false;

  function ensureModal() {
    if (modal) return;
    modal = document.createElement('div');
    modal.className = 'modal gs-modal';
    modal.id = 'gsModal';
    modal.hidden = true;
    modal.innerHTML =
      '<div class="modal-card gs-card" role="dialog" aria-modal="true" aria-labelledby="gsTitle">' +
        '<button class="modal-x" id="gsClose" type="button" aria-label="关闭">×</button>' +
        '<p class="modal-kicker">GAME WORKSHOP · 玩法工坊</p>' +
        '<h2 id="gsTitle">换一个游戏来玩</h2>' +
        '<p class="gs-lead" id="gsLead">默认自带的游戏都留着、不删。把你自己的网页小游戏（<b>单个 HTML 文件</b>，可带内联 CSS / JS）放到任意一个游戏的位置上：<b>入口照旧</b>，点开就是你的游戏；随时「恢复默认」。用 AI 写的网页游戏（比如右侧预览里的 snake.html）直接导入就行；做好的还能<strong>本地分享</strong>（下载 .wbgame 文件或复制分享码给朋友，不经过网络）。最下面新增的 <strong>🎲 联机游戏（伙伴区）</strong>位置可以放联机小游戏（用 <code>WBParty</code> 收发消息），在伙伴区开一桌全房间一起玩。</p>' +
        '<div class="gs-slots" id="gsSlots"></div>' +
        '<div class="gs-import" id="gsImport" hidden></div>' +
        '<div class="gs-share" id="gsShare" hidden></div>' +
        '<p class="gs-tip" id="gsTip">上限 2 MB / 个；离线运行；支持键盘、触屏、Canvas、localStorage 存档（存在当前档案里）。想换一个就再导入一次，旧的自定义会被覆盖。</p>' +
      '</div>';
    document.body.appendChild(modal);
    slotsBox = $('#gsSlots', modal);
    imp = $('#gsImport', modal);
    shareBox = $('#gsShare', modal);

    $('#gsClose', modal).addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    modal.addEventListener('click', onModalClick);
    modal.addEventListener('change', onModalChange);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal && !modal.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
    }, true);
  }

  function slotCard(slot) {
    const c = customOf(slot.id);
    let acts = '';
    if (c) {
      acts += '<button class="gs-btn primary" type="button" data-gs="open" data-slot="' + slot.id + '">▶ 打开</button>';
      acts += '<button class="gs-btn" type="button" data-gs="import" data-slot="' + slot.id + '">↺ 换一个…</button>';
      acts += '<button class="gs-btn" type="button" data-gs="share" data-slot="' + slot.id + '" title="本地分享：下载 .wbgame 文件或复制分享码，不经过网络">📤 分享</button>';
      acts += '<button class="gs-btn ghost" type="button" data-gs="restore" data-slot="' + slot.id + '">↩ 恢复默认</button>';
    } else {
      acts += '<button class="gs-btn primary" type="button" data-gs="import" data-slot="' + slot.id + '">＋ 换成我的游戏…</button>';
    }
    return '<div class="gs-slot' + (c ? ' is-custom' : '') + '" data-slot="' + slot.id + '">' +
      '<div class="gs-slot-ico" aria-hidden="true">' + slot.ico + '</div>' +
      '<div class="gs-slot-main">' +
        '<div class="gs-slot-h"><b>' + esc(slot.name) + '</b>' +
          (c ? '<span class="gs-chip custom">已替换 · 自定义</span>' : '<span class="gs-chip">默认自带</span>') +
        '</div>' +
        '<p class="gs-slot-desc">' + esc(slot.desc) + '</p>' +
        (c
          ? '<p class="gs-cur">现在打开的是：<b>🎮 ' + esc(c.name) + '</b><i> · ' + fmtSize(c.bytes) + ' · ' + fmtTime(c.at) + ' · 入口：' + esc(slot.where) + '</i></p>'
          : '<p class="gs-cur default">入口：' + esc(slot.where) + '</p>') +
        '<div class="gs-slot-acts">' + acts + '</div>' +
      '</div>' +
    '</div>';
  }
  function renderSlots() {
    if (!slotsBox) return;
    slotsBox.innerHTML = SLOTS.map(slotCard).join('');
  }

  function open() {
    ensureModal();
    closeImport();
    closeShare();
    renderSlots();
    modal.hidden = false;
    void modal.offsetWidth;
    modal.classList.add('open');
  }
  function close() {
    if (!modal || modal.hidden) return;
    modal.classList.remove('open');
    closeImport();
    closeShare();
    setTimeout(() => { if (modal && !modal.classList.contains('open')) modal.hidden = true; }, 200);
  }

  /* ---------- 导入面板 ---------- */
  function openImport(slotId) {
    const slot = slotOf(slotId);
    if (!slot) return;
    impSlot = slotId;
    const c = customOf(slotId);
    imp.hidden = false;
    imp.innerHTML =
      '<div class="gs-imp-h"><b>把游戏放进「' + slot.ico + ' ' + esc(slot.name) + '」的位置</b>' +
        '<button class="gs-imp-x" type="button" data-gs="cancel-import" aria-label="收起导入">×</button></div>' +
      '<label class="gs-field"><span>游戏名字</span>' +
        '<input id="gsName" type="text" maxlength="40" placeholder="我的小游戏（不填就用文件名）" value="' + esc(c ? '' : '') + '"></label>' +
      '<div class="gs-imp-ways">' +
        '<div class="gs-way">' +
          '<div class="gs-way-t"><b>A · 选一个游戏文件</b><small>HTML 单文件（≤ 2 MB）或 .wbgame 分享文件</small></div>' +
          '<div class="gs-way-b"><input type="file" id="gsFile" accept=".html,.htm,.wbgame,.json,text/html,application/json" hidden>' +
            '<button class="gs-btn" type="button" data-gs="pick-file">📁 选择本机文件…</button></div>' +
        '</div>' +
        '<div class="gs-way">' +
          '<div class="gs-way-t"><b>B · 从右侧工作区导入</b><small>Agent 写出来的网页游戏</small></div>' +
          '<div class="gs-way-b"><button class="gs-btn" type="button" data-gs="pick-ws">🗂 刷新工作区列表</button></div>' +
          '<div class="gs-wslist" id="gsWsList" hidden></div>' +
        '</div>' +
        '<div class="gs-way">' +
          '<div class="gs-way-t"><b>C · 粘贴 HTML 代码 / 分享码</b><small>整段 HTML 或 WBGAME1:… 分享码都能贴</small></div>' +
          '<div class="gs-way-b"><textarea id="gsPaste" rows="4" placeholder="&lt;!doctype html&gt; …（整段 HTML） 或  WBGAME1:…（别人发来的分享码）" spellcheck="false"></textarea>' +
            '<button class="gs-btn primary" type="button" data-gs="save-paste">保存并替换</button></div>' +
        '</div>' +
      '</div>';
    $('#gsName', imp).focus({ preventScroll: true });
    $('#gsImport', modal).scrollIntoView({ block: 'nearest' });
  }
  function closeImport() {
    if (!imp) return;
    imp.hidden = true;
    imp.innerHTML = '';
    impSlot = null;
    wsListCache = null;
  }
  function closeShare() {
    if (!shareBox) return;
    shareBox.hidden = true;
    shareBox.innerHTML = '';
    shareSlot = null;
  }
  function openShare(slotId) {
    const c = customOf(slotId);
    const slot = slotOf(slotId);
    if (!c || !slot) return;
    closeImport();
    shareSlot = slotId;
    const code = shareText(slotId);
    shareBox.hidden = false;
    shareBox.innerHTML =
      '<div class="gs-imp-h"><b>📤 本地分享 ·「' + esc(c.name) + '」</b>' +
        '<button class="gs-imp-x" type="button" data-gs="cancel-share" aria-label="收起分享">×</button></div>' +
      '<p class="gs-share-lead">不经过网络、不上传。任选一种发给朋友 / 拷到自己的另一个档案：</p>' +
      '<ol class="gs-share-ways">' +
        '<li><b>下载 .wbgame 分享文件</b>：对方在 玩法工坊 →「换成一个游戏…」→「选择本机文件」选它，就能装到任意一个游戏位置。</li>' +
        '<li><b>复制分享码</b>（一串 <code>WBGAME1:…</code> 文本）：对方在 玩法工坊 → 粘贴框里粘进去 → 保存并替换。</li>' +
        '<li>同一个工作区 / 同一个浏览器里：换个档案后按上面任一方式导入即可。</li>' +
      '</ol>' +
      '<div class="gs-share-acts">' +
        '<button class="gs-btn primary" type="button" data-gs="share-dl">⬇ 下载 .wbgame 文件</button>' +
        '<button class="gs-btn" type="button" data-gs="share-copy">📋 复制分享码</button>' +
        '<span class="gs-share-meta">' + fmtSize(c.bytes) + ' · 分享码约 ' + Math.ceil(code.length / 1024) + ' KB</span>' +
      '</div>' +
      '<textarea id="gsShareCode" class="gs-share-code" rows="3" readonly spellcheck="false">' + esc(code) + '</textarea>';
    const ta = $('#gsShareCode', shareBox);
    if (ta) ta.addEventListener('focus', () => { try { ta.select(); } catch (e) {} });
    shareBox.scrollIntoView({ block: 'nearest' });
  }

  function imported(slotId, name, html, from) {
    const r = setCustom(slotId, { name: name, html: html, from: from });
    if (!r.ok) { toast('导入失败：' + r.error); return false; }
    renderSlots();
    closeImport();
    closeShare();
    close();   /* 先收起工坊弹窗（它比游戏层高），否则试玩会被挡住 */
    toast('已替换「' + slotOf(slotId).name + '」→「' + r.name + '」' + (slotId === 'party' ? '，去伙伴区开一桌试试' : '，入口照旧，点开就是它'));
    if (slotId === 'party') { try { if (window.Party) Party.open(); } catch (e0) {} return true; }
    /* 立刻试玩，确认能跑 */
    try { play(slotId, {}); } catch (e) {}
    return true;
  }
  function onModalClick(e) {
    const b = e.target.closest('[data-gs]');
    if (!b) return;
    const act = b.dataset.gs;
    const slotId = b.dataset.slot;
    if (act === 'open') { close(); play(slotId, {}); return; }
    if (act === 'import') { openImport(slotId); return; }
    if (act === 'restore') {
      const slot = slotOf(slotId);
      restore(slotId);
      toast('已恢复默认：' + (slot ? slot.name : slotId));
      return;
    }
    if (act === 'export') {
      const c = customOf(slotId);
      if (!c) return;
      try {
        const blob = new Blob([c.html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = cleanName(c.name, 'game') + '.html';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e0) {} }, 3000);
      } catch (err) { toast('导出失败：' + ((err && err.message) || err)); }
      return;
    }
    if (act === 'cancel-import') { closeImport(); return; }
    if (act === 'share') { openShare(slotId); return; }
    if (act === 'cancel-share') { closeShare(); return; }
    if (act === 'share-dl') {
      if (shareSlot && downloadShare(shareSlot)) toast('已下载分享文件：' + cleanName((customOf(shareSlot) || {}).name || 'game', 'game') + '.wbgame');
      return;
    }
    if (act === 'share-copy') { if (shareSlot) copyShareCode(shareSlot, '分享码已复制 · 发给朋友，让对方粘贴进玩法工坊的 HTML / 分享码框'); return; }
    if (act === 'pick-file') { const f = $('#gsFile', imp); if (f) { f.value = ''; f.click(); } return; }
    if (act === 'pick-ws') { loadWsList(); return; }
    if (act === 'save-paste') {
      const ta = $('#gsPaste', imp);
      const nm = $('#gsName', imp);
      const raw = ta ? ta.value : '';
      if (!raw.trim()) { toast('先粘贴 HTML 代码或分享码'); return; }
      const sh = parseShare(raw);
      if (sh && sh.error) { toast(sh.error); return; }
      if (sh) { imported(impSlot, (nm && nm.value) || sh.name, sh.html, 'share-code'); return; }
      imported(impSlot, nm ? nm.value : '', raw, 'paste');
      return;
    }
    if (act === 'ws-file') {
      const path = b.dataset.path || '';
      const nm = $('#gsName', imp);
      if (!path || !window.Workspace) return;
      b.disabled = true;
      Promise.resolve(Workspace.readAll(path, MAX_CHARS + 1024)).then((r) => {
        b.disabled = false;
        if (!r || !r.ok) { toast('读取失败：' + ((r && r.error) || '未知错误')); return; }
        imported(impSlot, (nm && nm.value) || path.split('/').pop(), r.text || '', 'workspace:' + path);
      }, (err) => { b.disabled = false; toast('读取失败：' + ((err && err.message) || err)); });
      return;
    }
  }
  function onModalChange(e) {
    const t = e.target;
    if (!t || t.id !== 'gsFile') return;
    const f = t.files && t.files[0];
    if (!f) return;
    const isShareFile = /\.(wbgame|json)$/i.test(f.name || '');
    if (!isShareFile && f.size > MAX_CHARS + 1024) { toast('文件太大了（' + fmtSize(f.size) + '，上限 2 MB）'); return; }
    if (f.size > 4 * 1024 * 1024) { toast('文件太大了（' + fmtSize(f.size) + '，分享文件也不会超过 4 MB）'); return; }
    const nm = $('#gsName', imp);
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const typed = nm && nm.value ? nm.value : '';
      const sh = parseShare(raw);
      if (sh && sh.error) { toast(sh.error); return; }
      if (sh) { imported(impSlot, typed || sh.name, sh.html, 'share-file:' + f.name); return; }
      if (isShareFile) { toast('这不是玩法工坊的分享文件（缺 format: wbgameshare / html）'); return; }
      imported(impSlot, typed || f.name, raw, 'file:' + f.name);
    };
    reader.onerror = () => { toast('文件读取失败'); };
    reader.readAsText(f, 'utf-8');
  }
  function loadWsList() {
    const box = $('#gsWsList', imp);
    if (!box) return;
    box.hidden = false;
    box.innerHTML = '<p class="gs-ws-note">正在读工作区…</p>';
    if (!window.Workspace) { box.innerHTML = '<p class="gs-ws-note">工作区模块还没加载</p>'; return; }
    Promise.resolve(Workspace.list('', 2)).then((r) => {
      const files = (r && r.ok && r.entries ? r.entries : []).filter((en) => !en.dir && /\.html?$/i.test(en.path || ''));
      files.sort((a, b) => String(b.path).localeCompare(String(a.path)));
      wsListCache = files.slice(0, 24);
      if (!wsListCache.length) { box.innerHTML = '<p class="gs-ws-note">工作区里没有 HTML 文件（可以让 AI 先在「🗂 工作区」里写一个）</p>'; return; }
      box.innerHTML = wsListCache.map((en) =>
        '<button class="gs-ws-item" type="button" data-gs="ws-file" data-path="' + esc(en.path) + '">' +
          '<span>🌐</span><b>' + esc(en.path) + '</b><small>' + fmtSize(en.size) + '</small></button>').join('');
    }, (err) => { box.innerHTML = '<p class="gs-ws-note">读不到工作区：' + esc((err && err.message) || err) + '</p>'; });
  }

  wrapAll();

  return {
    SLOTS: SLOTS,
    open: open,
    close: close,
    isOpen: function () { return !!(modal && !modal.hidden); },
    isPlaying: isPlaying,
    play: play,
    closePlay: function () { closePlay(); },
    customOf: customOf,
    isReplaced: isReplaced,
    setCustom: setCustom,
    restore: restore,
    validate: validate,
    shareText: shareText,
    parseShare: parseShare,
    makeShare: makeShare,
    downloadShare: downloadShare,
    openDefault: openDefault,
    _debug: {
      state: function () {
        const o = {};
        SLOTS.forEach((s) => { const c = customOf(s.id); o[s.id] = c ? { name: c.name, bytes: c.bytes, at: c.at, from: c.from } : null; });
        return { slots: o, playing: isPlaying(), current: playCur ? playCur.slot : '', modalOpen: !!(modal && !modal.hidden), importSlot: impSlot, frameSrcdocLen: frame ? String(frame.srcdoc || '').length : 0 };
      },
      reset: function () { st = { v: 1, custom: {} }; save(); renderSlots(); closePlay(true); },
      origHandlers: function () { return Object.keys(orig).filter((k) => !!orig[k]); }
    }
  };
})();
