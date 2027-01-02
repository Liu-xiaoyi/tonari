/* =========================================================
   像素教室工作台 · 伙伴区（0.29 起；0.30 搬进工作台右侧停靠栏 + 手机扫码 + 文件拖给 AI）
   同一局域网里开房间：房主设密码 → 伙伴加入 → 聊天 / 互传文件 / 一起玩联机游戏
     - 入口：工作台顶栏「👥 伙伴区」→ 右侧停靠栏 #wbPartyDock（不挡左边 AI 对话与输入框）
     - 房主：桌面端由主进程起房间服务（WBDESKTOP.party.hostStart）；网页版只能加入
     - 手机扫码：房主房间显示二维码 → 手机打开 /party/phone?k=… 上传文件 / 发一句话
     - 文件：房主电脑暂存（≤48MB/个）；可拖动 / 点「交给 AI」直接进 AI 输入框；「保存」写进 伙伴文件/
     - 联机游戏：游戏大厅开一桌 → 全屏 iframe；工坊的自定义 HTML 可用 window.WBParty
   ========================================================= */
window.Party = (function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const MAX_UP = 48 * 1024 * 1024;
  const KEY_NICK = 'ai-wb-party-nick';
  const KEY_ADDR = 'ai-wb-party-addr';
  const KEY_HOST = 'ai-wb-party-host';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(2) + ' MB';
    if (n >= 1024) return Math.round(n / 102.4) / 10 + ' KB';
    return n + ' B';
  }
  function fmtTime(ts) {
    try { const d = new Date(ts); const p = (x) => String(x).padStart(2, '0'); return p(d.getHours()) + ':' + p(d.getMinutes()); } catch (e) { return ''; }
  }
  function safeSeg(s) {
    return String(s == null ? '' : s).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').trim().slice(0, 60) || '未命名';
  }
  function ls(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  const S = {
    view: 'home',
    hosting: false, hostInfo: null,
    base: '', token: '', me: null, room: null,
    members: [], msgs: [], files: [], tables: [],
    online: false, es: null,
    game: null, scanning: false, joinedAt: 0,
    phone: null, phoneHidden: false     /* 0.30：房主的手机扫码上传码 / 是否收起二维码 */
  };

  let modal = null, bodyEl = null, titleEl = null, kickEl = null, toastEl = null;
  let dockEl = null;
  let gameEl = null, gameFrame = null;
  let viewEl = null, viewUrl = '', viewOpenId = '';   /* 0.30.1：房间文件预览层 */

  function toast(msg, ms) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'pm-toast';
      toastEl.id = 'pmToast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = String(msg == null ? '' : msg);
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { try { toastEl.classList.remove('show'); } catch (e) {} }, ms || 3000);
  }

  function isDesktop() { return !!(window.WBDESKTOP && WBDESKTOP.party && typeof WBDESKTOP.party.hostStart === 'function'); }
  function isOpen() { return !!(modal && !modal.hidden); }
  function inRoom() { return !!(S.token && S.base); }

  /* ---------------- 网络 ---------------- */
  function api(path, body, opts) {
    opts = opts || {};
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tm = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) {} }, opts.timeout || 15000);
    const headers = {};
    if (S.token) headers['X-Party-Token'] = S.token;
    let init = { method: 'POST', headers: headers, signal: ctrl ? ctrl.signal : undefined };
    if (opts.raw) {
      Object.keys(opts.headers || {}).forEach((k) => { headers[k] = opts.headers[k]; });
      init.body = opts.raw;
    } else {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body || {});
    }
    return fetch(S.base + path, init).then((r) => r.text().then((t) => {
      clearTimeout(tm);
      let j = null;
      try { j = JSON.parse(t); } catch (e) {}
      if (!j) j = { ok: false, error: '服务器返回了意外内容（HTTP ' + r.status + '）' };
      if (!r.ok && j.ok !== false) j.ok = false;
      return j;
    })).catch((e) => {
      clearTimeout(tm);
      return { ok: false, error: (e && e.name === 'AbortError') ? '连接超时（地址对吗？在同一 Wi-Fi 下吗？）' : ('连不上：' + ((e && e.message) || e)) };
    });
  }
  function fetchInfo(base, timeout) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tm = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) {} }, timeout || 2600);
    return fetch(base + '/party/info', { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' })
      .then((r) => r.json()).then((j) => {
        clearTimeout(tm);
        if (j && j.app === 'wb-party' && j.v === 1) return j;
        return null;
      }).catch(() => { clearTimeout(tm); return null; });
  }
  async function resolveBase(addr) {
    let a = String(addr || '').trim().replace(/\/+$/, '');
    if (!a) return null;
    if (!/^https?:\/\//i.test(a)) a = 'http://' + a;
    const m = /^(https?:\/\/)?([^\/]+?)(?::(\d+))?(?:\/|$)/.exec(a);
    if (!m) return null;
    const host = m[2];
    if (!host) return null;
    let ports = [];
    if (m[3]) ports = [Number(m[3])];
    else ports = [45900, 45901, 45902, 45903, 45904, 45905];
    for (let i = 0; i < ports.length; i++) {
      const b = 'http://' + host + ':' + ports[i];
      const info = await fetchInfo(b, 2000);
      if (info) return { base: b, info: info };
    }
    return null;
  }

  /* ---------------- 房间生命周期 ---------------- */
  function dropLocal() {
    if (S.es) { try { S.es.close(); } catch (e) {} }
    S.es = null;
    S.view = 'home';
    S.hosting = false; S.hostInfo = null;
    S.base = ''; S.token = ''; S.me = null; S.room = null;
    S.members = []; S.msgs = []; S.files = []; S.tables = [];
    S.online = false; S.game = null; S.probeFails = 0;
    S.phone = null; S.phoneHidden = false;
    if (S.probeTimer) { clearTimeout(S.probeTimer); S.probeTimer = 0; }
  }
  function connect() {
    if (S.es) { try { S.es.close(); } catch (e) {} S.es = null; }
    if (!S.base || !S.token) return;
    try {
      const es = new EventSource(S.base + '/party/events?token=' + encodeURIComponent(S.token));
      S.es = es;
      es.onopen = () => { S.online = true; S.probeFails = 0; renderOnline(); };
      es.onerror = () => {
        S.online = false; renderOnline();
        if (S.probeTimer) return;
        S.probeTimer = setTimeout(async () => {
          S.probeTimer = 0;
          if (!inRoom()) return;
          const info = await fetchInfo(S.base, 2500);
          if (info) { S.probeFails = 0; return; }
          S.probeFails = (S.probeFails || 0) + 1;
          if (S.probeFails >= 2) { S.probeFails = 0; leaveLocalThenHome(S.hosting ? '房间服务停了' : '房主关闭了房间，或者你掉出了同一个局域网'); }
        }, 1400);
      };
      es.onmessage = (e) => {
        let ev = null;
        try { ev = JSON.parse(e.data); } catch (err) { return; }
        if (ev) onEvent(ev);
      };
    } catch (e) { toast('EventSource 不可用：' + ((e && e.message) || e)); }
  }
  function onEvent(ev) {
    const t = ev.t;
    if (t === 'members') {
      S.members = Array.isArray(ev.members) ? ev.members : [];
      if (S.me) {
        const me2 = S.members.find((m) => m.id === S.me.id);
        if (!me2) { /* 自己被移出 / 房间关了 */ leaveLocalThenHome('你已不在房间里（可能被房主移出，或房间关闭了）'); return; }
      }
      if (S.view === 'room') { renderMembers(); renderTables(); renderFiles(); }
      if (S.game) { syncGameBar(); postToFrame({ t: 'members', members: S.members }); }
      return;
    }
    if (t === 'msg') {
      S.msgs.push(ev);
      if (S.msgs.length > 200) S.msgs.splice(0, S.msgs.length - 200);
      if (S.view === 'room') appendMsg(ev);
      else if (!ev.sys && !(S.me && ev.from === S.me.id)) toast('💬 ' + ev.nick + '：' + String(ev.text || '').slice(0, 60));
      return;
    }
    if (t === 'file') {
      S.files.push(ev);
      if (S.files.length > 80) S.files.shift();
      if (S.view === 'room') renderFiles();
      if (!(S.me && ev.from === S.me.id)) toast('📎 ' + ev.nick + ' 分享了文件：' + ev.name);
      return;
    }
    if (t === 'table') {
      const tb = ev.table;
      if (!tb || !tb.id) return;
      const i = S.tables.findIndex((x) => x.id === tb.id);
      if (i >= 0) S.tables[i] = tb; else S.tables.push(tb);
      if (S.me && tb.owner === S.me.id && i < 0) { /* 自己开的桌会在 openGame 里处理 */ }
      if (S.view === 'room') renderTables();
      if (S.game && S.game.tableId === tb.id) { S.game.table = tb; syncGameBar(); postToFrame({ t: 'table', table: tb }); }
      if (ev.fresh && !(S.me && tb.owner === S.me.id)) toast('🎲 ' + tb.ownerNick + ' 开了一桌「' + tb.title + '」');
      return;
    }
    if (t === 'table_gone') {
      const i = S.tables.findIndex((x) => x.id === ev.id);
      if (i >= 0) S.tables.splice(i, 1);
      if (S.view === 'room') renderTables();
      if (S.game && S.game.tableId === ev.id) { leaveGame(true); toast('这一桌已经收了'); }
      return;
    }
    if (t === 'game') {
      if (S.game && S.game.tableId === ev.tableId) {
        postToFrame({ t: 'msg', tableId: ev.tableId, from: ev.from, nick: ev.nick, data: ev.data, seq: ev.seq, at: ev.at });
      }
      return;
    }
  }
  function leaveLocalThenHome(msg) {
    closeGameNow();
    closeView();
    dropLocal();
    if (msg) toast(msg);
    render();
  }

  /* ---------------- 动作 ---------------- */
  async function hostStart() {
    if (!isDesktop()) { toast('创建房间需要桌面端（伙伴区主机由桌面端提供）；网页版可以作为伙伴加入别人的房间'); return; }
    if (WBDESKTOP.party.available === false) {
      toast('桌面端主进程还是旧版本（应用启动后页面被刷新过）：请完全退出应用（托盘图标右键 → 退出）再重新打开', 9000);
      return;
    }
    const name = (($('#pmRoomName') || {}).value || '').trim() || 'Tonari · 伙伴区';
    const nick = (($('#pmHostNick') || {}).value || '').trim() || '房主';
    const pass = String(($('#pmPass') || {}).value || '');
    const port = parseInt((($('#pmPort') || {}).value || '0'), 10) || 0;
    if (pass.length < 4) { toast('房间密码至少 4 位（为了保护房间，不能为空）'); return; }
    const btn = $('#pmHostStart');
    if (btn) { btn.disabled = true; btn.textContent = '正在开房间…'; }
    let r = null;
    try { r = await WBDESKTOP.party.hostStart({ name: name, hostNick: nick, password: pass, port: port }); } catch (e) {
      let msg = String((e && e.message) || e);
      if (/No handler registered/i.test(msg)) msg = '桌面端主进程还是旧版本（应用启动后没有完全重启）：请完全退出应用（托盘图标右键 → 退出）再重新打开';
      r = { ok: false, error: msg };
    }
    if (btn) { btn.disabled = false; }
    if (!r || !r.ok) { toast('创建房间失败：' + ((r && r.error) || '未知错误'), 6000); return; }
    lsSet(KEY_NICK, nick); lsSet(KEY_HOST, JSON.stringify({ name: name, nick: nick, port: port || '' }));
    dropLocal();
    S.hosting = true; S.hostInfo = r.info; S.phone = r.phone || null;
    S.base = 'http://127.0.0.1:' + r.info.port;
    S.token = r.token; S.me = r.me; S.room = r.room;
    S.members = r.info.members || [{ id: r.me.id, nick: r.me.nick, host: true }];
    S.tables = Array.isArray(r.info.tables) ? r.info.tables : [];   /* 0.33：恢复上次没下完的桌子 */
    S.view = 'room';
    S.msgs = [{ t: 'msg', sys: true, text: '房间开好了！把上面的地址发给同一局域网里的伙伴，密码是你设的那个；手机想传文件的话扫左边的码就行。', at: Date.now(), id: 'local1' }];
    connect();
    render();
    toast('房间已开始 · 本机 ' + ((r.info.addrs && r.info.addrs[0]) ? r.info.addrs[0].address + ':' + r.info.port : ('端口 ' + r.info.port)));
  }
  async function joinRoom(addr, nick, pass) {
    const a = String(addr || '').trim();
    if (!a) { toast('先填房主给你的地址（比如 192.168.1.5:45900）'); return; }
    if (!String(nick || '').trim()) { toast('填一个昵称，让伙伴认出你'); return; }
    const btn = $('#pmJoinBtn');
    if (btn) { btn.disabled = true; btn.textContent = '正在连接…'; }
    const res = await resolveBase(a);
    if (!res) {
      if (btn) { btn.disabled = false; btn.textContent = '加入房间'; }
      toast('找不到这个房间：确认地址 / 端口没写错、和房主在同一个 Wi-Fi，以及房主那边防火墙放行了');
      return;
    }
    const r2 = await joinRaw(res.base, String(nick).trim(), String(pass || ''));
    if (btn) { btn.disabled = false; btn.textContent = '加入房间'; }
    if (!r2.ok) { toast('加入失败：' + (r2.error || '未知错误')); return; }
    lsSet(KEY_NICK, String(nick).trim()); lsSet(KEY_ADDR, a);
    dropLocal();
    S.base = res.base; S.token = r2.token; S.me = r2.me; S.room = r2.room; S.hostInfo = null;
    S.members = r2.members || []; S.msgs = r2.messages || []; S.files = r2.files || []; S.tables = r2.tables || [];
    S.view = 'room';
    connect();
    render();
    toast('已加入「' + r2.room.name + '」');
  }
  function joinRaw(base, nick, pass) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tm = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) {} }, 12000);
    return fetch(base + '/party/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nick: nick, password: pass }), signal: ctrl ? ctrl.signal : undefined })
      .then((r) => r.json()).then((j) => { clearTimeout(tm); if (!j || typeof j !== 'object') return { ok: false, error: '服务器无响应' }; return j; })
      .catch((e) => { clearTimeout(tm); return { ok: false, error: '连接失败：' + ((e && e.message) || e) }; });
  }
  async function doLeave() {
    const wasHost = S.hosting;
    if (inRoom() && S.token) { try { await api('/party/leave', {}, { timeout: 3000 }); } catch (e) {} }
    if (wasHost && isDesktop()) { try { await WBDESKTOP.party.hostStop(); } catch (e) {} }
    leaveLocalThenHome(wasHost ? '房间已关闭，伙伴们会看到你离开了' : '已离开房间');
  }
  async function kick(id) {
    if (!S.hosting) return;
    const m = S.members.find((x) => x.id === id);
    if (!m) return;
    const r = await api('/party/kick', { id: id });
    if (!r.ok) toast('移出失败：' + (r.error || ''));
    else toast('已把 ' + m.nick + ' 移出房间');
  }
  async function sendText() {
    const inp = $('#pmText');
    if (!inp) return;
    const text = String(inp.value || '').trim();
    if (!text) return;
    if (!S.online) { toast('正在重连，稍等一下再发'); return; }
    inp.value = '';
    const r = await api('/party/say', { text: text });
    if (!r.ok) { toast('发送失败：' + (r.error || '')); inp.value = text; }
  }
  async function uploadFiles(files) {
    if (!files || !files.length) return;
    if (!S.online) { toast('正在重连，稍等一下再发'); return; }
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.size > MAX_UP) { toast('「' + f.name + '」太大了（单个上限 ' + Math.round(MAX_UP / 1048576) + ' MB）'); continue; }
      if (f.size === 0) { toast('「' + f.name + '」是空文件'); continue; }
      toast('正在发送「' + f.name + '」（' + fmtSize(f.size) + '）…', 60000);
      const r = await api('/party/upload', null, { raw: f, headers: { 'Content-Type': 'application/octet-stream', 'X-Party-Name': encodeURIComponent(f.name) }, timeout: 120000 });
      if (!r.ok) toast('发送失败：' + (r.error || ''));
      else toast('已发送「' + f.name + '」');
    }
  }
  function blobToB64(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => { resolve(String(fr.result || '').replace(/^data:[^,]*,/, '')); };
      fr.onerror = () => reject(fr.error || new Error('读取文件失败'));
      fr.readAsDataURL(blob);
    });
  }
  async function saveFile(id) {
    const rec = S.files.find((f) => f.id === id);
    if (!rec) return;
    toast('正在取「' + rec.name + '」…', 60000);
    let blob = null;
    try {
      const res = await fetch(S.base + '/party/file/' + encodeURIComponent(rec.id) + '?token=' + encodeURIComponent(S.token), { cache: 'no-store' });
      if (!res.ok) { toast('取文件失败（HTTP ' + res.status + '）'); return; }
      blob = await res.blob();
    } catch (e) { toast('取文件失败：' + ((e && e.message) || e)); return; }
    const rel = '伙伴文件/' + safeSeg(S.room && S.room.name ? S.room.name : '伙伴区') + '/' + safeSeg(rec.name);
    if (window.Workspace && typeof Workspace.write === 'function') {
      try {
        const b64 = await blobToB64(blob);
        const r = await Workspace.write(rel, b64, { encoding: 'base64' });
        if (r && r.ok) { toast('已保存到工作区：' + rel); return; }
      } catch (e2) {}
    }
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = rec.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e3) {} }, 4000);
      toast('已开始下载：' + rec.name);
    } catch (e4) { toast('保存失败：' + ((e4 && e4.message) || e4)); }
  }

  /* ---------------- 0.30 手机扫码传文件（房主） ---------------- */
  function phoneUrl() {
    if (!S.phone) return '';
    const urls = [].concat(S.phone.urls || []);
    const good = urls.find((u) => !/\/\/127\./.test(u)) || urls[0] || '';
    return good;
  }
  function phoneIsLocal() {
    const u = phoneUrl();
    return !u || /\/\/127\./.test(u);
  }
  function qrSvg(url) {
    try {
      if (typeof window.qrcode !== 'function') return '';
      if (window.qrcode.stringToBytesFuncs && window.qrcode.stringToBytesFuncs['UTF-8']) window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
      const q = window.qrcode(0, 'M');
      q.addData(url);
      q.make();
      return q.createSvgTag({ cellSize: 4, margin: 12, scalable: true });
    } catch (e) { return ''; }
  }
  async function ensurePhone() {
    if (!S.hosting) return null;
    if (S.phone && S.phone.key) return S.phone;
    try {
      const r = await api('/party/phone/info', {});
      if (r && r.ok && r.phone) S.phone = r.phone;
    } catch (e) {}
    return S.phone;
  }
  async function rotatePhone() {
    const r = await api('/party/phone/rotate', {});
    if (!r || !r.ok) { toast('换码失败：' + ((r && r.error) || '未知错误')); return; }
    S.phone = r.phone; S.phoneHidden = false;
    renderPhone();
    toast('已换新码：旧二维码立刻失效');
  }
  function renderPhone() {
    const box = $('#pmPhone');
    const showBtn = $('#pmQrShow');
    if (showBtn) showBtn.hidden = !(S.hosting && S.phoneHidden);
    if (!box) return;
    if (!S.hosting || !S.phone) { box.hidden = true; box.innerHTML = ''; return; }
    if (S.phoneHidden) { box.hidden = true; return; }
    box.hidden = false;
    const url = phoneUrl();
    const local = phoneIsLocal();
    const svg = (!local && url) ? qrSvg(url) : '';
    box.innerHTML =
      '<div class="pm-phone-qr" id="pmQr" title="手机扫码打开 → 选文件 / 拍照就能传到房间">' + (svg || '<span>📱</span>') + '</div>' +
      '<div class="pm-phone-tx">' +
        '<b>📱 手机扫码传文件</b>' +
        '<span>手机连同一个 Wi-Fi，用相机 / 微信扫左边的码 → 打开网页点「拍照 / 选文件」就传到房间；不用装 App、不用输密码，还能顺手发一句话。</span>' +
        (local
          ? '<em class="pm-phone-warn">没检测到局域网地址（电脑没连 Wi-Fi？）—— 手机暂时扫不了，连上同一个路由器后再试。</em>'
          : '<em>同一 Wi-Fi 才能打开；也可以手动输入下面的链接：</em>') +
        '<code class="pm-phone-url" id="pmPhoneUrl">' + esc(local ? '（未检测到局域网地址）' : url) + '</code>' +
        '<div class="pm-phone-acts">' +
          '<button class="pm-btn sm" type="button" data-copy-phone="1"' + (local ? ' disabled' : '') + '>📋 复制链接</button>' +
          '<button class="pm-btn sm" id="pmQrRefresh" type="button" title="换一张新码：旧二维码立刻失效">🔄 换一张码</button>' +
          '<button class="pm-btn sm" id="pmQrHide" type="button">收起二维码</button>' +
        '</div>' +
      '</div>';
  }

  /* ---------------- 0.30 伙伴文件 → AI 输入框（拖放 / 点「交给 AI」） ---------------- */
  async function fetchFile(id) {
    const rec = S.files.find((f) => f.id === id);
    if (!rec) return { ok: false, error: '文件不在了（可能房间已关闭或文件被清理）' };
    if (!S.base || !S.token) return { ok: false, error: '还没加入房间' };
    try {
      const res = await fetch(S.base + '/party/file/' + encodeURIComponent(rec.id) + '?token=' + encodeURIComponent(S.token), { cache: 'no-store' });
      if (!res.ok) return { ok: false, error: '取文件失败（HTTP ' + res.status + '）' };
      const blob = await res.blob();
      return { ok: true, blob: blob, name: rec.name, size: rec.size || blob.size, rec: rec };
    } catch (e) { return { ok: false, error: '取文件失败：' + ((e && e.message) || e) }; }
  }
  /* ---------------- 0.30.1 点文件直接预览（图片 / 文本 / 音频 / 视频 / PDF） ---------------- */
  const VIEW_TXT_MAX = 512 * 1024;
  function viewKind(name) {
    const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    const e = m ? m[1].toLowerCase() : '';
    if (/^(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/.test(e)) return 'image';
    if (/^(txt|md|markdown|json|jsonl|csv|tsv|log|ini|conf|cfg|yml|yaml|xml|html?|css|js|mjs|cjs|ts|tsx|jsx|py|java|c|cc|cpp|h|hpp|cs|go|rs|rb|php|sql|sh|bat|ps1|vue|srt|lrc)$/.test(e)) return 'text';
    if (/^(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(e)) return 'audio';
    if (/^(mp4|m4v|webm|mov|ogv)$/.test(e)) return 'video';
    if (e === 'pdf') return 'pdf';
    return '';
  }
  function closeView() {
    if (!viewEl) return;
    viewEl.hidden = true;
    viewEl.classList.remove('open');
    const body = $('#pmViewBody');
    if (body) body.innerHTML = '';
    if (viewUrl) { try { URL.revokeObjectURL(viewUrl); } catch (e) {} viewUrl = ''; }
    viewOpenId = '';
  }
  function ensureView() {
    if (viewEl) return viewEl;
    viewEl = document.createElement('div');
    viewEl.className = 'pm-view';
    viewEl.id = 'pmView';
    viewEl.hidden = true;
    viewEl.innerHTML =
      '<div class="pm-view-box" role="dialog" aria-modal="true" aria-label="文件预览">' +
        '<header class="pm-view-head">' +
          '<div class="pm-view-tx"><b id="pmViewName"></b><small id="pmViewMeta"></small></div>' +
          '<div class="pm-view-acts">' +
            '<button class="pm-btn sm pm-toai" type="button" id="pmViewAi" title="作为附件加到 AI 输入框">🤖 交给 AI</button>' +
            '<button class="pm-btn sm" type="button" id="pmViewSave" title="保存到工作区 伙伴文件/">⬇ 保存</button>' +
            '<button class="pm-btn sm" type="button" id="pmViewClose" title="关闭（Esc）">✕</button>' +
          '</div>' +
        '</header>' +
        '<div class="pm-view-body" id="pmViewBody"></div>' +
        '<div class="pm-view-foot" id="pmViewFoot"></div>' +
      '</div>';
    document.body.appendChild(viewEl);
    viewEl.addEventListener('click', (e) => {
      const t = e.target;
      if (t === viewEl) { closeView(); return; }
      if (!t || !t.closest) return;
      if (t.closest('#pmViewClose')) { closeView(); return; }
      if (t.closest('#pmViewAi')) { const id = viewOpenId; closeView(); if (id) toAI(id); return; }
      if (t.closest('#pmViewSave')) { const id = viewOpenId; if (id) saveFile(id); return; }
    });
    document.addEventListener('keydown', (e) => {
      if (!viewEl || viewEl.hidden) return;
      if (e.key === 'Escape' || e.key === 'Esc') { e.stopPropagation(); e.preventDefault(); closeView(); }
    }, true);
    return viewEl;
  }
  async function viewFile(id) {
    const rec = S.files.find((f) => f.id === id);
    if (!rec) { toast('文件不在了（可能房间已关闭或文件被清理）'); return; }
    const kind = viewKind(rec.name);
    if (!kind) {
      toast('「' + rec.name + '」这种格式不能直接预览，可以点「保存」下载，或「交给 AI」让它读', 4600);
      return;
    }
    const v = ensureView();
    const body = $('#pmViewBody', v);
    const foot = $('#pmViewFoot', v);
    $('#pmViewName', v).textContent = rec.name;
    $('#pmViewMeta', v).textContent = (rec.nick || '') + ' · ' + fmtSize(rec.size) + ' · ' + fmtTime(rec.at);
    foot.textContent = '';
    body.innerHTML = '<div class="pm-view-wait">正在加载「' + esc(rec.name) + '」…</div>';
    v.hidden = false;
    void v.offsetWidth;
    v.classList.add('open');
    viewOpenId = id;
    if (viewUrl) { try { URL.revokeObjectURL(viewUrl); } catch (e) {} viewUrl = ''; }
    const r = await fetchFile(id);
    if (viewOpenId !== id || v.hidden) return;      /* 加载期间已经关掉了 */
    if (!r || !r.ok) { body.innerHTML = '<div class="pm-view-wait">😵 ' + esc((r && r.error) || '读取失败') + '</div>'; return; }
    const blob = r.blob;
    if (kind === 'text') {
      let txt = '';
      try {
        const part = blob.size > VIEW_TXT_MAX ? blob.slice(0, VIEW_TXT_MAX) : blob;
        txt = await part.text();
      } catch (e) { body.innerHTML = '<div class="pm-view-wait">😵 读取失败：' + esc((e && e.message) || e) + '</div>'; return; }
      if (viewOpenId !== id || v.hidden) return;
      const pre = document.createElement('pre');
      pre.className = 'pm-view-text';
      pre.textContent = txt || '（空文件）';
      body.innerHTML = '';
      body.appendChild(pre);
      foot.textContent = (blob.size > VIEW_TXT_MAX ? '文本较长，只显示前 ' + Math.round(VIEW_TXT_MAX / 1024) + ' KB（共 ' + fmtSize(blob.size) + '） · ' : '') + '点空白处或按 Esc 关闭';
      return;
    }
    viewUrl = URL.createObjectURL(blob);
    if (kind === 'image') {
      const im = new Image();
      im.alt = rec.name;
      im.className = 'pm-view-img';
      im.onload = () => { if (viewOpenId === id) foot.textContent = im.naturalWidth + ' × ' + im.naturalHeight + ' 像素 · 共 ' + fmtSize(blob.size) + ' · 点空白处或按 Esc 关闭'; };
      im.onerror = () => { if (viewOpenId === id) { body.innerHTML = '<div class="pm-view-wait">😵 这个图片浏览器解不开（HEIC 等格式请先转成 JPG / PNG）</div>'; foot.textContent = ''; } };
      im.src = viewUrl;
      body.innerHTML = '';
      body.appendChild(im);
    } else if (kind === 'audio') {
      const au = document.createElement('audio');
      au.controls = true; au.src = viewUrl; au.className = 'pm-view-audio';
      body.innerHTML = '';
      body.appendChild(au);
      foot.textContent = '点播放试听 · 点空白处或按 Esc 关闭';
    } else if (kind === 'video') {
      const vd = document.createElement('video');
      vd.controls = true; vd.playsInline = true; vd.src = viewUrl; vd.className = 'pm-view-video';
      body.innerHTML = '';
      body.appendChild(vd);
      foot.textContent = '点播放 · 点空白处或按 Esc 关闭';
    } else if (kind === 'pdf') {
      const fr = document.createElement('iframe');
      fr.className = 'pm-view-pdf'; fr.title = rec.name; fr.src = viewUrl;
      body.innerHTML = '';
      body.appendChild(fr);
      foot.textContent = 'PDF 预览 · 如果一片空白，说明本机没有 PDF 查看组件，点右上「⬇ 保存」后在电脑上打开';
    }
  }

  async function toAI(id) {
    const rec = S.files.find((f) => f.id === id);
    if (!rec) { toast('文件不在了'); return; }
    if (!window.Workbench || typeof Workbench.receivePartyFile !== 'function') { toast('工作台还没准备好，稍后再试'); return; }
    try { if (Workbench.isOpen && !Workbench.isOpen()) Workbench.open(); } catch (e) {}
    await Workbench.receivePartyFile({ id: rec.id, name: rec.name, size: rec.size, nick: rec.nick || '' });
  }
  function onFileDragStart(e) {
    const t = e.target;
    const it = t && t.closest ? t.closest('.pm-file-item[data-pf-id]') : null;
    if (!it) return;
    const rec = S.files.find((f) => f.id === it.dataset.pfId);
    if (!rec) { e.preventDefault(); return; }
    try {
      e.dataTransfer.setData('application/x-wb-party-file', JSON.stringify({ v: 1, id: rec.id, name: rec.name, size: rec.size, nick: rec.nick || '' }));
      e.dataTransfer.setData('text/plain', rec.name || 'file');
      e.dataTransfer.effectAllowed = 'copy';
    } catch (err) {}
    it.classList.add('dragging');
  }
  function onFileDragEnd(e) {
    const t = e.target;
    const it = t && t.closest ? t.closest('.pm-file-item') : null;
    if (it) it.classList.remove('dragging');
  }

  /* ---------------- 联机游戏 ---------------- */
  function gameInfo() {
    try {
      if (window.GameShop && typeof GameShop.customOf === 'function') {
        const c = GameShop.customOf('party');
        if (c && c.html) return { name: c.name || '自定义联机游戏', html: c.html, custom: true };
      }
    } catch (e) {}
    const g = window.WBPartyGomoku;
    return { name: (g && g.name) || '联机五子棋', html: (g && g.html) || '', custom: false };
  }
  const BOOT_JS = '(function(){' +
    'var handlers=[],info={me:null,table:null,members:[]};' +
    'function sub(fn){if(typeof fn!=="function")return;handlers.push(fn);if(info.me){setTimeout(function(){try{fn({t:"hello",me:info.me,table:info.table,members:info.members,state:info.state||null});}catch(e){}},0);}}' +
    'var api={' +
      'send:function(data){try{parent.postMessage({__wbp:1,type:"send",data:data},"*");}catch(e){}},' +
      '/* 0.33：保存对局进度（仅开桌的人 / 房主有效；父页面转交房间服务端持久化，关房 / 重启后恢复） */' +
      'save:function(state){try{parent.postMessage({__wbp:1,type:"save",state:state===undefined?null:state},"*");}catch(e){}},' +
      'onEvent:sub,' +
      'on:sub,' +
      'onMessage:sub,' +
      'get me(){return info.me;},get table(){return info.table;},get members(){return info.members;},get info(){return info;},get state(){return info.state||null;}' +
    '};' +
    'try{Object.defineProperty(window,"WBParty",{value:api,configurable:true});}catch(e){try{window.WBParty=api;}catch(e2){}}' +
    'window.addEventListener("message",function(e){var d=e.data;if(!d||d.__wbp!==1||d.type!=="event")return;var ev=d.ev||{};' +

      'if(ev.t==="hello"){info.me=ev.me||null;info.table=ev.table||null;info.members=ev.members||[];if(ev.state!==undefined)info.state=ev.state;}' +
      'if(ev.t==="table"){info.table=ev.table||info.table;}' +
      'if(ev.t==="members"){info.members=ev.members||info.members;}' +
      'handlers.forEach(function(fn){try{fn(ev);}catch(err){try{console.error(err);}catch(e2){}}});' +
    '});' +
    'function ready(){try{parent.postMessage({__wbp:1,type:"ready"},"*");}catch(e){}}' +
    'if(document.readyState==="loading"){window.addEventListener("DOMContentLoaded",function(){setTimeout(ready,0);});}else{setTimeout(ready,0);}' +
  '})();';
  function injectBridge(html) {
    const boot = '<script>' + BOOT_JS + '<\/script>';
    const s = String(html || '');
    const h = /<head[^>]*>/i.exec(s);
    if (h) return s.slice(0, h.index + h[0].length) + boot + s.slice(h.index + h[0].length);
    const d = /<!doctype[^>]*>/i.exec(s);
    if (d) return s.slice(0, d.index + d[0].length) + boot + s.slice(d.index + d[0].length);
    return boot + s;
  }
  function ensureGame() {
    if (gameEl) return;
    gameEl = document.createElement('div');
    gameEl.className = 'party-game';
    gameEl.id = 'partyGame';
    gameEl.hidden = true;
    gameEl.innerHTML =
      '<header class="pg-bar">' +
        '<div class="pg-l"><span class="pg-badge">🎲 联机</span><b id="pgTitle">联机游戏</b><i id="pgSub"></i></div>' +
        '<div class="pg-r">' +
          '<button class="pg-btn" id="pgClose" type="button" title="离开这一桌，回到伙伴区">↩ 返回伙伴区</button>' +
          '<button class="pg-btn danger" id="pgCloseTable" type="button" hidden title="收掉这一桌（其他人会退出游戏）">✕ 收桌</button>' +
        '</div>' +
      '</header>' +
      '<iframe id="pgFrame" class="pg-frame" title="联机游戏" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock"></iframe>';
    document.body.appendChild(gameEl);
    gameFrame = $('#pgFrame', gameEl);
    $('#pgClose', gameEl).addEventListener('click', () => { leaveGame(false); });
    $('#pgCloseTable', gameEl).addEventListener('click', () => closeTable());
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d.__wbp !== 1) return;
      if (!gameFrame || !gameEl || gameEl.hidden) return;
      if (d.type === 'ready') { sendHello(); return; }
      if (d.type === 'save' && S.game) {
        S.game.state = (d.state && typeof d.state === 'object') ? d.state : null;
        api('/party/game', { action: 'state', tableId: S.game.tableId, state: S.game.state }).then((r) => {
          if (!r.ok) toast('进度保存失败：' + (r.error || ''));
        });
        return;
      }
      if (d.type === 'send' && S.game) {
        api('/party/game', { action: 'msg', tableId: S.game.tableId, data: d.data == null ? null : d.data }).then((r) => {
          if (!r.ok) toast('游戏消息发送失败：' + (r.error || ''));
        });
      }
    });
  }
  function postToFrame(ev) {
    if (!gameFrame || !gameEl || gameEl.hidden) return;
    try { gameFrame.contentWindow.postMessage({ __wbp: 1, type: 'event', ev: ev }, '*'); } catch (e) {}
  }
  function sendHello() {
    if (!S.game) return;
    const tb = S.tables.find((x) => x.id === S.game.tableId) || S.game.table || null;
    postToFrame({ t: 'hello', me: S.me, table: tb, members: S.members, state: S.game.state || null });
  }
  function syncGameBar() {
    if (!gameEl || !S.game) return;
    const tb = S.tables.find((x) => x.id === S.game.tableId) || S.game.table || {};
    $('#pgTitle', gameEl).textContent = tb.title || '联机游戏';
    const ppl = (tb.members || []).map((id) => { const m = S.members.find((x) => x.id === id); return m ? m.nick : '?'; });
    $('#pgSub', gameEl).textContent = '桌上 ' + ppl.length + ' 人：' + ppl.join(' · ');
    const own = S.me && (tb.owner === S.me.id || (S.hostInfo && S.hostInfo.hostId && tb.owner === S.hostInfo.hostId));
    $('#pgCloseTable', gameEl).hidden = !own;
  }
  function openGame(table, html, state) {
    ensureGame();
    S.game = { tableId: table.id, table: table, state: (state && typeof state === 'object') ? state : null };
    const i = S.tables.findIndex((x) => x.id === table.id);
    if (i >= 0) S.tables[i] = table; else S.tables.push(table);
    syncGameBar();
    if (!html) {
      /* 自定义联机游戏没带 HTML：等开桌的人同步（或抓一下） */
      html = '<!doctype html><html><head><meta charset="utf-8"><style>body{background:#10111c;color:#eee;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}p{opacity:.8}</style></head><body><p>正在接收这一桌的游戏…</p></body></html>';
    }
    gameFrame.srcdoc = injectBridge(html);
    gameEl.hidden = false;
    if (S.view === 'room') renderTables();
    if (window.syncOverlayLock) { try { syncOverlayLock(); } catch (e) {} }
  }
  function closeGameNow() {
    if (gameFrame) { try { gameFrame.srcdoc = ''; } catch (e) {} }
    if (gameEl) gameEl.hidden = true;
    S.game = null;
    if (window.syncOverlayLock) { try { syncOverlayLock(); } catch (e2) {} }
  }
  function leaveGame(silent) {
    const g = S.game;
    if (!g) return;
    const tid = g.tableId;
    closeGameNow();
    if (!silent) { api('/party/game', { action: 'leave', tableId: tid }).then((r) => { if (!r.ok) toast('离开桌前失败：' + (r.error || '')); }); }
    if (S.view === 'room') renderTables();
  }
  async function closeTable() {
    if (!S.game) return;
    const tid = S.game.tableId;
    closeGameNow();
    await api('/party/game', { action: 'close', tableId: tid });
    if (S.view === 'room') renderTables();
    toast('已收桌');
  }
  async function startTable() {
    if (!S.online) { toast('正在重连，稍等再开桌'); return; }
    const gi = gameInfo();
    const r = await api('/party/game', { action: 'create', kind: 'party', title: gi.name, html: gi.custom ? gi.html : '' });
    if (!r.ok) { toast('开桌失败：' + (r.error || '')); return; }
    const tb = r.table;
    openGame(tb, gi.html);
  }
  async function joinTable(tid) {
    if (!S.online) { toast('正在重连，稍等再加入'); return; }
    const r = await api('/party/game', { action: 'join', tableId: tid });
    if (!r.ok) { toast('加入失败：' + (r.error || '')); return; }
    const tb = r.table;
    let state = (r.state && typeof r.state === 'object') ? r.state : null;
    let html = '';
    if (tb.hasHtml) {
      const hr = await api('/party/game', { action: 'get_html', tableId: tid });
      if (hr.ok && hr.html) html = hr.html;
      if (hr.ok && hr.state) state = hr.state;
    }
    if (!html) html = (window.WBPartyGomoku && WBPartyGomoku.html) || '';   /* 对方用默认五子棋：取内置那份 */
    openGame(tb, html, state);
  }

  /* ---------------- 界面：骨架（0.30 起嵌在工作台的右侧停靠栏 #wbPartyDock 里） ---------------- */
  function ensureUI() {
    if (modal) return;
    dockEl = $('#wbPartyDock');
    const host = dockEl ? $('#wbPartyBody', dockEl) : null;
    if (!host) { return; }
    titleEl = $('#wbPartySub', dockEl);
    modal = document.createElement('div');
    modal.className = 'pm-dock-inner';
    modal.id = 'partyModal';
    modal.innerHTML = '<div class="pm-body" id="partyBody"></div>';
    host.appendChild(modal);
    bodyEl = $('#partyBody', modal);
    modal.addEventListener('click', onModalClick);
    modal.addEventListener('submit', (e) => {
      if (e.target && e.target.id === 'pmCompose') { e.preventDefault(); sendText(); }
    });
    modal.addEventListener('change', (e) => {
      if (e.target && e.target.id === 'pmFile') { const f = e.target.files; uploadFiles(f); e.target.value = ''; }
    });
    modal.addEventListener('input', (e) => {
      if (e.target && (e.target.id === 'pmRoomName' || e.target.id === 'pmHostNick')) {
        try { lsSet(KEY_HOST, JSON.stringify({ name: ($('#pmRoomName') || {}).value || '', nick: ($('#pmHostNick') || {}).value || '', port: ($('#pmPort') || {}).value || '' })); } catch (err) {}
      }
    });
    modal.addEventListener('dragstart', onFileDragStart);
    modal.addEventListener('dragend', onFileDragEnd);
    window.addEventListener('beforeunload', () => { if (S.es) { try { S.es.close(); } catch (e) {} } });
  }

  function render() {
    ensureUI();
    if (S.view === 'room' && inRoom()) renderRoom(); else { S.view = 'home'; renderHome(); }
  }
  function setHead(title) {
    if (!titleEl) titleEl = $('#wbPartySub');
    if (titleEl) titleEl.textContent = title || '同一局域网 · 聊天 / 传文件 / 联机';
  }

  /* ---------------- 首页：创建 / 加入 ---------------- */
  function renderHome() {
    setHead('伙伴区 · 同一局域网一起玩', 'PARTY ZONE · 伙伴区');
    const nick = esc(ls(KEY_NICK, ''));
    let hs = {};
    try { hs = JSON.parse(ls(KEY_HOST, '{}') || '{}') || {}; } catch (e) { hs = {}; }
    const addr = esc(ls(KEY_ADDR, ''));
    const d = isDesktop();
    bodyEl.innerHTML =
      '<p class="pm-lead" id="pmHomeLead">和你在<b>同一个 Wi-Fi / 局域网</b>里的伙伴一起开房间：房主设一个密码，伙伴输入地址就能加入——<b>聊天、互传文件、一起玩联机游戏</b>。房主还能显示<strong>手机二维码</strong>，手机扫码就能传照片 / 文件到房间；房间里的文件可以<strong>直接拖到左边 AI 输入框</strong>。所有数据只在你们自己的局域网里走；房间只在房主开着这个应用的时候存在。</p>' +
      '<div class="pm-cards">' +
        '<section class="pm-box">' +
          '<h3><span>🏠</span>我当房主 · 创建房间</h3>' +
          '<div class="pm-field"><label for="pmRoomName">房间名</label><input id="pmRoomName" type="text" maxlength="40" placeholder="Tonari · 伙伴区" value="' + esc(hs.name || '') + '"></div>' +
          '<div class="pm-row2">' +
            '<div class="pm-field"><label for="pmHostNick">你的昵称</label><input id="pmHostNick" type="text" maxlength="16" placeholder="房主" value="' + esc(hs.nick || nick) + '"></div>' +
            '<div class="pm-field"><label for="pmPass">房间密码 <i>至少 4 位</i></label><input id="pmPass" type="password" maxlength="32" placeholder="只有知道密码的人能进" autocomplete="new-password"></div>' +
          '</div>' +
          '<div class="pm-field pm-field-sm"><label for="pmPort">端口 <i>可不填（默认 45900 起自动找）</i></label><input id="pmPort" type="number" min="1024" max="65535" placeholder="自动" value="' + esc(hs.port || '') + '"></div>' +
          '<button class="pm-btn primary" id="pmHostStart" type="button" ' + (d ? '' : 'disabled') + '>🏠 创建并进入房间</button>' +
          (d
            ? '<p class="pm-tip" id="pmHomeTip">💡 第一次创建时 Windows 可能弹出「Windows 安全中心警报」，请勾选<b>专用网络</b>并点<b>允许访问</b>，否则同一 Wi-Fi 的伙伴连不上。房主最小化到托盘 / 关闭窗口（收进托盘）时房间照常运行。</p>'
            : '<p class="pm-tip warn">⚠ 当前是网页版（没有桌面端主进程），<b>不能当房主创建房间</b>；你可以加入桌面端房主开的房间。想当房主 / 联机开桌，请用桌面端（开始菜单里的「Tonari」）。</p>') +
        '</section>' +
        '<section class="pm-box">' +
          '<h3><span>🚪</span>加入伙伴的房间</h3>' +
          (d
            ? '<div class="pm-near"><div class="pm-near-h"><b>附近的房间</b><button class="pm-btn sm" id="pmScan" type="button">' + (S.scanning ? '搜索中…' : '🔎 搜索同一 Wi-Fi 里的房间') + '</button></div><div id="pmNearList" class="pm-near-list"><p class="pm-near-empty">点「搜索」自动找同一局域网里正在开房的伙伴（走 UDP 发现，不用知道 IP）。</p></div></div>'
            : '<p class="pm-tip">网页版没法自动搜索，直接问房主要「地址」（形如 <code>192.168.1.5:45900</code>）填在下面就行。</p>') +
          '<div class="pm-field"><label for="pmJoinAddr">房主地址 <i>IP:端口，也支持完整 http:// 地址</i></label><input id="pmJoinAddr" type="text" maxlength="100" placeholder="192.168.1.5:45900" value="' + addr + '"></div>' +
          '<div class="pm-row2">' +
            '<div class="pm-field"><label for="pmJoinNick">你的昵称</label><input id="pmJoinNick" type="text" maxlength="16" placeholder="起个名字" value="' + nick + '"></div>' +
            '<div class="pm-field"><label for="pmJoinPass">房间密码</label><input id="pmJoinPass" type="password" maxlength="32" placeholder="房主设的密码" autocomplete="off"></div>' +
          '</div>' +
          '<button class="pm-btn primary" id="pmJoinBtn" type="button">🚪 加入房间</button>' +
          '<p class="pm-tip">🔒 只能连<b>本机 / 同一局域网（192.168.*、10.*、172.16–31.*）</b>的地址；房主会看到你的昵称，输错密码 6 次会被临时挡住 1 分钟。</p>' +
        '</section>' +
      '</div>';
    if (S.scanning) paintNearby();
  }
  let nearList = [];
  function paintNearby() {
    const box = $('#pmNearList');
    if (!box) return;
    if (!nearList.length) { box.innerHTML = '<p class="pm-near-empty">没搜到房间。确认对方已经点了「创建房间」，并且在同一个 Wi-Fi / 路由器下（有些校园网 / 访客 Wi-Fi 会禁止设备互访，那就连同一个手机热点）。</p>'; return; }
    box.innerHTML = nearList.map((n, i) =>
      '<div class="pm-near-item"><div class="pm-near-tx"><b>' + esc(n.name) + '</b><small>房主 ' + esc(n.host || '房主') + ' · ' + (n.count || 1) + ' 人在线 · ' + esc(n.addr) + '</small></div>' +
      '<button class="pm-btn sm" type="button" data-near="' + i + '">填地址</button></div>').join('');
  }
  async function scanNearby() {
    if (!isDesktop() || S.scanning) return;
    S.scanning = true;
    const b = $('#pmScan'); if (b) b.textContent = '搜索中…';
    nearList = [];
    try {
      const r = await WBDESKTOP.party.discover({ timeout: 1900 });
      nearList = (r && r.list) || [];
    } catch (e) { nearList = []; }
    S.scanning = false;
    if (S.view !== 'home') return;
    const b2 = $('#pmScan'); if (b2) b2.textContent = '🔎 搜索同一 Wi-Fi 里的房间';
    paintNearby();
    if (!nearList.length) toast('没搜到附近的房间');
  }

  /* ---------------- 房间界面 ---------------- */
  function renderOnline() {
    const el = $('#pmNet');
    if (!el) return;
    el.classList.toggle('off', !S.online);
    el.textContent = S.online ? '已连接' : '重连中…';
  }
  function renderRoom() {
    if (!inRoom()) { S.view = 'home'; renderHome(); return; }
    const room = S.room || { name: '伙伴区', host: '' };
    setHead((room.name || '伙伴区') + ' · ' + (S.hosting ? '你是房主' : '已加入房间'));
    const invites = (S.hostInfo && S.hostInfo.urls || []).map((u) => u.replace(/^http:\/\//, ''));
    bodyEl.innerHTML =
      '<div class="pm-room">' +
        '<div class="pm-room-head">' +
          '<div class="pm-room-id"><span class="pm-badge">' + (S.hosting ? '🏠 房主' : '🚪 伙伴') + '</span><span class="pm-net" id="pmNet">' + (S.online ? '已连接' : '重连中…') + '</span><span class="pm-me">我是 <b>' + esc(S.me ? S.me.nick : '') + '</b></span></div>' +
          '<div class="pm-room-acts">' +
            (S.hosting ? '<button class="pm-btn" id="pmQrShow" type="button"' + (S.phoneHidden ? '' : ' hidden') + ' title="重新显示手机扫码传文件的二维码">📱 扫码传文件</button>' : '') +
            '<button class="pm-btn" id="pmLeave" type="button">' + (S.hosting ? '✕ 关闭房间' : '↩ 离开房间') + '</button>' +
          '</div>' +
        '</div>' +
        (S.hosting
          ? '<div class="pm-invite"><span>📮 邀请伙伴（同一 Wi-Fi）输入这个地址：</span>' + (invites.length ? invites.map((x) => '<button type="button" class="pm-addr" data-copy="' + esc(x) + '" title="点一下复制">' + esc(x) + ' 📋</button>').join('') : '<code class="pm-addr">端口 ' + (S.hostInfo ? S.hostInfo.port : '?') + '</code>') + '<em>密码：你刚才设的那个 · 桌面端 / 网页版都能加入</em></div>'
          : '') +
        (S.hosting ? '<div class="pm-phone" id="pmPhone" hidden></div>' : '') +
        '<div class="pm-room-grid">' +
          '<aside class="pm-side">' +
            '<section class="pm-sec"><h4>📎 房间文件 <b id="pmFileN">' + S.files.length + '</b></h4><div class="pm-files" id="pmFiles"></div><p class="pm-tip sm" id="pmFilesTip">点文件即可预览（图片 / 文本 / 音视频 / PDF）；按住文件拖到左边 AI 输入框，或点「交给 AI」；「保存」存进工作区 <code>伙伴文件/</code>。文件由房主电脑暂存，关房清理（单个 ≤ 48MB）。</p></section>' +
            '<section class="pm-sec"><h4>🎲 游戏大厅</h4><button class="pm-btn primary sm" id="pmStartTable" type="button">🎲 开一桌：' + esc(gameInfo().name) + '</button><div class="pm-tables" id="pmTables"></div><p class="pm-tip sm" id="pmGamesTip">开桌后伙伴点「加入」，前两位加入的对弈、其他人观战；游戏工坊里可以换成自己写的联机 HTML（用 <code>WBParty</code> 收发消息）。</p><p class="pm-tip sm" id="pmSaveTip">💾 对局自动存档：离开、刷新、关房重开都会接着下</p></section>' +
            '<section class="pm-sec"><h4>👥 在线伙伴 <b id="pmMemberN">' + S.members.length + '</b></h4><ul class="pm-members" id="pmMembers"></ul></section>' +
          '</aside>' +
          '<main class="pm-chat">' +
            '<div class="pm-msgs" id="pmMsgs"></div>' +
            '<form class="pm-compose" id="pmCompose" autocomplete="off">' +
              '<button class="pm-attach" id="pmAttach" type="button" title="传文件给房间里的伙伴（≤48MB）">📎</button>' +
              '<input type="file" id="pmFile" multiple hidden>' +
              '<input id="pmText" type="text" maxlength="2000" placeholder="说点什么…（Enter 发送）">' +
              '<button class="pm-btn primary" type="submit">发送</button>' +
            '</form>' +
          '</main>' +
        '</div>' +
      '</div>';
    renderMembers(); renderTables(); renderFiles(); renderMsgs();
    renderOnline();
    if (S.hosting) {
      if (S.phone) renderPhone();
      else {
        const sh = $('#pmQrShow'); if (sh) sh.hidden = true;
        ensurePhone().then(() => { if (S.view === 'room') renderPhone(); }).catch(() => {});
      }
    }
  }
  function renderMembers() {
    const ul = $('#pmMembers');
    if (!ul) return;
    const nEl = $('#pmMemberN'); if (nEl) nEl.textContent = String(S.members.length);
    ul.innerHTML = S.members.map((m) =>
      '<li class="pm-member' + (S.me && m.id === S.me.id ? ' me' : '') + '"><span class="pm-dot"></span><b>' + esc(m.nick) + '</b>' +
      (m.host ? '<i class="pm-crown">房主</i>' : '') +
      (S.me && m.id === S.me.id ? '<i class="pm-you">我</i>' : '') +
      (S.hosting && !m.host ? '<button type="button" class="pm-kick" data-kick="' + esc(m.id) + '" title="把 TA 移出房间">移出</button>' : '') +
      '</li>').join('') || '<li class="pm-empty">还没有伙伴，把地址发给他们吧</li>';
  }
  function renderTables() {
    const box = $('#pmTables');
    if (!box) return;
    const startBtn = $('#pmStartTable');
    if (startBtn) startBtn.textContent = '🎲 开一桌：' + gameInfo().name;
    if (!S.tables.length) { box.innerHTML = '<p class="pm-empty">现在没有进行中的对局，点上面开一桌。</p>'; return; }
    box.innerHTML = S.tables.map((tb) => {
      const inIt = tb.members.indexOf(S.me ? S.me.id : '') >= 0;
      const playing = S.game && S.game.tableId === tb.id;
      return '<div class="pm-table-item' + (playing ? ' on' : '') + '"><div class="pm-table-tx"><b>🎲 ' + esc(tb.title || '联机游戏') + '</b><small>' + esc(tb.ownerNick || '') + ' 开的 · ' + (tb.members.length) + ' 人在桌' + (tb.hasHtml ? ' · 自定义游戏' : '') + (tb.stateMoves ? ' · 💾 存档 ' + tb.stateMoves + ' 手' : '') + '</small></div>' +
        (playing ? '<span class="pm-chip">进行中</span>' : (inIt ? '<button class="pm-btn sm" type="button" data-tjoin="' + esc(tb.id) + '">进入</button>' : '<button class="pm-btn sm" type="button" data-tjoin="' + esc(tb.id) + '">加入</button>')) +
        '</div>';
    }).join('');
  }
  function fileIco(name) {
    return /\.(png|jpe?g|gif|webp|svg|bmp|heic)$/i.test(name) ? '🖼' : /\.(mp3|wav|ogg|m4a)$/i.test(name) ? '🎵' : /\.(mp4|mov|webm)$/i.test(name) ? '🎬' : /\.(zip|rar|7z)$/i.test(name) ? '🗜' : /\.(md|txt|pdf|docx?|xlsx?|pptx?)$/i.test(name) ? '📄' : '📦';
  }
  function renderFiles() {
    const box = $('#pmFiles');
    if (!box) return;
    const nEl = $('#pmFileN'); if (nEl) nEl.textContent = String(S.files.length);
    if (!S.files.length) { box.innerHTML = '<p class="pm-empty">还没有文件。点聊天框左边的 📎 发一个' + (S.hosting ? '，或者用上面的「📱 手机扫码」从手机传' : '') + '。</p>'; return; }
    box.innerHTML = S.files.slice().reverse().map((f) =>
      '<div class="pm-file-item" draggable="true" data-pf-id="' + esc(f.id) + '" title="点一下预览；按住拖到左边 AI 输入框，交给 AI 看 / 处理">' +
        '<span class="pm-file-grip" aria-hidden="true">⋮⋮</span>' +
        '<span class="pm-file-ico">' + fileIco(f.name) + '</span>' +
        '<div class="pm-file-tx"><b title="' + esc(f.name) + '">' + esc(f.name) + '</b><small>' + esc(f.nick || '') + ' · ' + fmtSize(f.size) + ' · ' + fmtTime(f.at) + '</small></div>' +
        '<button class="pm-btn sm pm-toai" type="button" data-toai="' + esc(f.id) + '" title="作为附件加到左边 AI 输入框">🤖 交给 AI</button>' +
        '<button class="pm-btn sm" type="button" data-save="' + esc(f.id) + '" title="保存到工作区 伙伴文件/">保存</button>' +
      '</div>').join('');
  }
  function renderMsgs() {
    const box = $('#pmMsgs');
    if (!box) return;
    box.innerHTML = '';
    S.msgs.forEach((m) => appendMsg(m, true));
    box.scrollTop = box.scrollHeight;
  }
  function appendMsg(m, noScroll) {
    const box = $('#pmMsgs');
    if (!box) return;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    const d = document.createElement('div');
    if (m.sys) { d.className = 'pm-msg sys'; d.innerHTML = '<span>' + esc(m.text) + '</span>'; }
    else {
      const mine = S.me && m.from === S.me.id;
      d.className = 'pm-msg' + (mine ? ' me' : '');
      d.innerHTML = '<div class="pm-msg-h"><b>' + esc(m.nick || '') + '</b>' + (m.host ? '<i class="pm-crown">房主</i>' : '') + '<time>' + fmtTime(m.at) + '</time></div><div class="pm-msg-b">' + esc(m.text).replace(/\n/g, '<br>') + '</div>';
    }
    box.appendChild(d);
    if (!noScroll && (near || (S.me && m.from === S.me.id))) box.scrollTop = box.scrollHeight;
    /* 只保留最近 250 条 DOM */
    while (box.children.length > 250) box.removeChild(box.firstChild);
  }

  /* ---------------- 事件委托 ---------------- */
  function onModalClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#pmHostStart')) { hostStart(); return; }
    if (t.closest('#pmJoinBtn')) {
      joinRoom((($('#pmJoinAddr') || {}).value || '').trim(), (($('#pmJoinNick') || {}).value || '').trim(), (($('#pmJoinPass') || {}).value || ''));
      return;
    }
    if (t.closest('#pmScan')) { scanNearby(); return; }
    if (t.closest('#pmLeave')) { doLeave(); return; }
    /* 0.30：手机二维码 换码 / 收起 / 再显示 / 复制链接 / 交给 AI */
    if (t.closest('#pmQrRefresh')) { rotatePhone(); return; }
    if (t.closest('#pmQrHide')) { S.phoneHidden = true; renderPhone(); return; }
    if (t.closest('#pmQrShow')) { S.phoneHidden = false; renderPhone(); return; }
    if (t.closest('[data-copy-phone]')) {
      const u = phoneUrl();
      if (u) {
        const done = () => toast('已复制手机传文件链接：' + u);
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(done, () => fallbackCopy(u, done));
          else fallbackCopy(u, done);
        } catch (err) { fallbackCopy(u, done); }
      }
      return;
    }
    const ai = t.closest('[data-toai]');
    if (ai) { toAI(ai.dataset.toai); return; }
    if (t.closest('#pmAttach')) { const f = $('#pmFile'); if (f) { f.value = ''; f.click(); } return; }
    if (t.closest('#pmStartTable')) { startTable(); return; }
    const nb = t.closest('[data-near]');
    if (nb) {
      const n = nearList[Number(nb.dataset.near)];
      if (n) {
        const inp = $('#pmJoinAddr');
        if (inp) { inp.value = n.addr || (n.ip + ':' + n.port); inp.focus(); }
        const np = $('#pmJoinNick'); if (np && !np.value) np.value = ls(KEY_NICK, '');
        toast('已填入地址 ' + (n.addr || '') + '，再填昵称和密码就能加入');
      }
      return;
    }
    const cp = t.closest('[data-copy]');
    if (cp) {
      const txt = cp.dataset.copy || '';
      const done = () => toast('已复制地址：' + txt);
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, () => fallbackCopy(txt, done));
        else fallbackCopy(txt, done);
      } catch (err) { fallbackCopy(txt, done); }
      return;
    }
    const kb = t.closest('[data-kick]');
    if (kb) { kick(kb.dataset.kick); return; }
    const sb = t.closest('[data-save]');
    if (sb) { saveFile(sb.dataset.save); return; }
    const fi = t.closest('.pm-file-item[data-pf-id]');
    if (fi) { viewFile(fi.dataset.pfId); return; }
    const jb = t.closest('[data-tjoin]');
    if (jb) { joinTable(jb.dataset.tjoin); return; }
  }
  function fallbackCopy(txt, ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      const good = document.execCommand('copy');
      ta.remove();
      if (good) ok(); else toast('复制失败，请手动抄下地址：' + txt);
    } catch (e) { toast('复制失败：' + txt); }
  }

  /* ---------------- 打开 / 关闭（工作台右侧停靠栏） ---------------- */
  function isOpen() { return !!(dockEl && !dockEl.hidden); }
  function open() {
    /* 0.30：伙伴区在工作台里 —— 没打开工作台就顺便打开工作台 */
    if (window.Workbench && typeof Workbench.isOpen === 'function' && !Workbench.isOpen()) {
      try { Workbench.open(); } catch (e) {}
    }
    ensureUI();
    if (!modal) return false;
    dockEl = $('#wbPartyDock');
    if (window.Preview && Preview.isOpen && Preview.isOpen()) { try { Preview.close(); } catch (e) {} }
    if (dockEl) dockEl.hidden = false;
    const pb = $('#wbPartyBtn'); if (pb) { pb.classList.add('on'); pb.setAttribute('aria-pressed', 'true'); }
    if (inRoom()) { S.view = 'room'; renderRoom(); }
    else { S.view = 'home'; renderHome(); }
    if (window.syncOverlayLock) { try { syncOverlayLock(); } catch (e) {} }
    return true;
  }
  function hideDock() {
    if (!dockEl) dockEl = $('#wbPartyDock');
    if (!dockEl || dockEl.hidden) return;
    dockEl.hidden = true;
    const pb = $('#wbPartyBtn'); if (pb) { pb.classList.remove('on'); pb.setAttribute('aria-pressed', 'false'); }
    if (window.syncOverlayLock) { try { syncOverlayLock(); } catch (e) {} }
  }
  function toggle() { if (isOpen()) hideDock(); else open(); }
  function onWorkbenchOpen() {
    if (!isOpen()) return;
    ensureUI();
    if (inRoom()) renderRoom(); else renderHome();
  }
  function forceClose() {
    hideDock();
    if (viewEl && !viewEl.hidden) closeView();
    if (gameEl && !gameEl.hidden) leaveGame(false);
  }

  return {
    open: open,
    close: function () { hideDock(); },
    hideDock: hideDock,
    toggle: toggle,
    isOpen: isOpen,
    inRoom: inRoom,
    toast: toast,
    onWorkbenchOpen: onWorkbenchOpen,
    refreshLobby: function () { if (S.view === 'room') renderTables(); },
    fetchFile: fetchFile,
    toAI: toAI,
    viewFile: viewFile,
    closeView: closeView,
    _debug: {
      state: function () {
        return {
          view: S.view, hosting: S.hosting, online: S.online, base: S.base, room: S.room, me: S.me,
          members: S.members.map((m) => ({ id: m.id, nick: m.nick, host: !!m.host })),
          msgs: S.msgs.length, files: S.files.map((f) => ({ id: f.id, name: f.name, size: f.size, nick: f.nick })),
          tables: S.tables.map((t) => ({ id: t.id, title: t.title, members: t.members.length, owner: t.owner, hasHtml: !!t.hasHtml, stateMoves: t.stateMoves || 0 })),
          game: S.game ? { tableId: S.game.tableId, state: S.game.state || null } : null,
          modalOpen: isOpen(), docked: isOpen(), scanning: S.scanning,
          phone: S.phone ? { key: S.phone.key, urls: (S.phone.urls || []).slice() } : null,
          phoneHidden: !!S.phoneHidden
        };
      },
      near: function () { return nearList.slice(); },
      pollMsg: function () { return S.msgs[S.msgs.length - 1] || null; },
      joinRaw: joinRaw,
      setNear: function (list) { nearList = list || []; paintNearby(); },
      phoneUrl: phoneUrl,
      qrSvg: qrSvg,
      renderPhone: renderPhone
    }
  };
})();
