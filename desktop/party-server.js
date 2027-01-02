/* =========================================================
   Tonari · 伙伴区 · 局域网房间服务（0.29）
   纯 Node 内置模块（http / crypto / dgram / fs），不依赖任何第三方包：
     - HTTP + SSE：加入（密码校验）、聊天、成员列表、文件互传、联机游戏桌前中继
     - UDP 广播：同一局域网自动发现房间（默认 45888 端口）
     - 安全：只接受私有 / 本机地址（192.168.* / 10.* / 172.16-31.* / 127.* / ::1）；
             房主必须设密码，scrypt 校验 + 恒定时间比较；同一 IP 连续输错限速
     - 文件：由房主电脑内存 + 临时目录暂存（上限 48MB / 个），房间关闭即清理
     - 0.30：手机扫码传文件——房主房间带一个随机上传码（phoneKey），/party/phone 是手机网页，
             扫码打开就能拍照 / 选文件上传、发一句话；上传码可一键换新（旧码立即失效）
   0.33：联机游戏桌 / 对局进度自动存档（stateFile：party-state.json），关房 / 重启应用后恢复；
         房间与每一桌都不再限制人数（0.29–0.32 是房间 24 人、每桌 16 人）
   桌面端由 Electron 主进程 require 后在后台启动；测试时可直接 node 使用
   ========================================================= */
'use strict';
const http = require('http');
const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const path = require('path');
const os = require('os');

const DISCOVERY_PORT = 45888;
const ROOM_TAG = 'wb-party';
const MAX_UPLOAD = 48 * 1024 * 1024;
const MAX_TEXT = 4000;
const MAX_NICK = 16;
/* 0.33：房间人数、每桌人数都不设上限（原来 MAX_MEMBERS=24 / 每桌 16 人） */
const MAX_FILES = 80;
const MAX_MSGS = 200;
const MAX_TABLES = 12;

function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max || 200);
}
function cleanNick(s) {
  let n = cleanText(s, 40).replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ');
  if (!n) n = '路人';
  return n.slice(0, MAX_NICK);
}
function cleanFileName(s) {
  let n = String(s == null ? '' : s).replace(/\\/g, '/').split('/').pop();
  n = n.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim();
  if (!n) n = 'file';
  return n.slice(0, 80);
}
function isPrivateAddr(addr) {
  let a = String(addr || '');
  if (a.indexOf('::ffff:') === 0) a = a.slice(7);
  if (!a) return false;
  if (a === '::1' || a === '127.0.0.1' || a.indexOf('127.') === 0) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (m) {
    const p = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    if (p.some((x) => x < 0 || x > 255)) return false;
    if (p[0] === 10) return true;
    if (p[0] === 127) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    return false;
  }
  const low = a.toLowerCase();
  if (low.indexOf('fe80:') === 0) return true;          /* IPv6 链路本地 */
  return /^f[cd][0-9a-f]{2}:/.test(low);                /* IPv6 唯一本地地址 fc00::/7 */
}
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
/* 0.30：手机扫码页（自包含 HTML，无外链；房主房间的二维码指向它） */
const PHONE_HTML = `<!DOCTYPE html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#1b1829">
<title>传到「__ROOM__」· 伙伴区</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:#f5efe2;color:#241f2c;padding:0 0 28px}
header{background:linear-gradient(135deg,#2a2540,#15131f);color:#fff6e6;padding:18px 16px 20px;border-radius:0 0 22px 22px}
header small{display:block;font-size:11px;letter-spacing:1.6px;opacity:.65;margin-bottom:4px}
header b{display:block;font-size:19px;line-height:1.35}
header p{margin:6px 0 0;font-size:12px;line-height:1.6;opacity:.78}
main{padding:14px 12px 0;display:flex;flex-direction:column;gap:12px;max-width:560px;margin:0 auto}
.card{background:#fffdf8;border:1px solid rgba(110,86,52,.18);border-radius:16px;padding:14px 14px 15px;box-shadow:0 8px 20px -18px rgba(60,40,20,.5)}
.card h2{margin:0 0 4px;font-size:15px}
.card .sub{margin:0 0 12px;font-size:11.5px;color:#8a8090;line-height:1.6}
.btns{display:flex;gap:9px}
.btn{position:relative;overflow:hidden;flex:1 1 0;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:46px;padding:0 12px;border-radius:13px;font-size:14px;font-weight:700;cursor:pointer;border:1px solid rgba(80,60,40,.16);background:rgba(80,60,40,.06);color:#2b2733;text-align:center}
.btn input{position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:0}
.btn.wx{background:linear-gradient(135deg,#22c55e,#0f9d58);color:#fff;border-color:transparent;box-shadow:0 10px 18px -12px rgba(15,157,88,.8)}
.btn.small{flex:0 0 auto;min-height:38px;font-size:12.5px;padding:0 14px;background:#fff}
.wx-help{margin-top:10px;padding:10px 11px;border-radius:12px;background:rgba(34,197,94,.09);border:1px dashed rgba(15,157,88,.35);font-size:12px;line-height:1.65;color:#3d4a40}
.wx-help b{color:#0f7a43}
.wx-help .btn{margin-top:8px}
.btns + .btns{margin-top:9px}
.btn.primary{background:linear-gradient(135deg,#2a2540,#15131f);color:#fff7e8;border-color:transparent;box-shadow:0 10px 18px -12px rgba(20,16,40,.8)}
.btn:active{transform:translateY(1px)}
.prog{height:8px;border-radius:999px;background:rgba(80,60,40,.12);overflow:hidden;margin-top:12px}
.prog i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#6a5cff,#b88cff);transition:width .15s}
.msg{margin:10px 0 0;font-size:12px;line-height:1.6;color:#6b6270;min-height:18px;word-break:break-word}
.msg.err{color:#a3322a}
.msg.ok{color:#1c6b3a}
form{display:flex;gap:8px;margin-top:8px}
form input{flex:1 1 auto;min-width:0;height:44px;border-radius:12px;border:1px solid rgba(110,86,52,.26);background:#fff;padding:0 12px;font-size:14px;color:#241f2c;outline:none}
form input:focus{border-color:#c58a3c;box-shadow:0 0 0 3px rgba(210,150,70,.18)}
form .btn{flex:0 0 auto;min-width:74px}
#sent{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
#sent li{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:11px;background:rgba(80,60,40,.05);font-size:12.5px}
#sent li b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sent li i{font-style:normal;flex:0 0 auto;font-size:11px;color:#8a8090}
#sent li.empty{color:#9a8f84;justify-content:center}
footer{max-width:560px;margin:12px auto 0;padding:0 16px;font-size:11px;line-height:1.7;color:#9a8f84;text-align:center}
</style>
</head>
<body>
<header>
  <small>PARTY ZONE · 手机传文件</small>
  <b>📱 传到「__ROOM__」</b>
  <p>手机和房主连同一个 Wi-Fi，选好文件就会立刻出现在房间的「房间文件」里。</p>
</header>
<main>
  <section class="card">
    <h2>📤 传文件到房间</h2>
    <p class="sub">单个文件 ≤ 48MB · 照片、文档、压缩包都行</p>
    <div class="btns">
      <label class="btn wx">💬 从微信聊天记录选文件<input id="fWx" type="file" multiple></label>
    </div>
    <div class="btns">
      <label class="btn primary">📷 拍照 / 选照片<input id="fCam" type="file" accept="image/*" capture="environment"></label>
      <label class="btn">📎 选任意文件<input id="fFile" type="file" multiple></label>
    </div>
    <p id="wxTip" class="sub" style="margin:10px 0 0"></p>
    <div id="wxHelp" class="wx-help" hidden>
      <p style="margin:0">当前是手机浏览器，不是微信内置浏览器。想直接选微信聊天里的文件：<b>用微信扫桌面上的二维码</b>打开本页（或把本页链接发到微信里点开）。</p>
      <button type="button" class="btn small" id="copyLink">📋 复制本页链接</button>
    </div>
    <div id="prog" class="prog" hidden><i id="progBar"></i></div>
    <p id="msg" class="msg"></p>
  </section>
  <section class="card">
    <h2>💬 顺手说一句</h2>
    <form id="sayForm" autocomplete="off">
      <input id="sayText" maxlength="2000" placeholder="比如：照片发过去啦">
      <button class="btn primary" type="submit">发送</button>
    </form>
  </section>
  <section class="card">
    <h2>✅ 已从这台手机发出</h2>
    <ul id="sent"><li class="empty">还没有</li></ul>
  </section>
</main>
<footer>文件只在你家的局域网里传，不上传到外网。房间关闭后暂存的文件会被清理。</footer>
<script>
(function(){
  var KEY = '__KEY__';
  var msgEl = document.getElementById('msg');
  var prog = document.getElementById('prog');
  var bar = document.getElementById('progBar');
  var sentEl = document.getElementById('sent');
  var sentN = 0;
  var inWX = /MicroMessenger/i.test(navigator.userAgent || '');
  var wxTip = document.getElementById('wxTip');
  var wxHelp = document.getElementById('wxHelp');
  if (inWX) {
    wxTip.textContent = '已检测到微信：点上方绿色按钮会打开微信文件选择器，可切到「聊天记录」选文件。';
  } else {
    wxTip.textContent = '💡 在微信里打开本页（用微信扫桌面二维码）可直接从微信聊天记录选文件。';
    wxHelp.hidden = false;
  }
  function fmtSize(n){ n = Number(n)||0; if(n>=1048576) return (n/1048576).toFixed(2)+' MB'; if(n>=1024) return Math.round(n/102.4)/10+' KB'; return n+' B'; }
  function say(text, cls){ msgEl.textContent = text || ''; msgEl.className = 'msg' + (cls ? ' ' + cls : ''); }
  function addSent(name, size){
    if (sentN === 0) sentEl.innerHTML = '';
    sentN++;
    var li = document.createElement('li');
    var b = document.createElement('b'); b.textContent = name;
    var i = document.createElement('i'); i.textContent = fmtSize(size) + ' · 已送达';
    li.appendChild(b); li.appendChild(i);
    sentEl.insertBefore(li, sentEl.firstChild);
  }
  function upload(file){
    return new Promise(function(resolve){
      var xhr = new XMLHttpRequest();
      xhr.open('POST', '/party/phone/upload?k=' + encodeURIComponent(KEY));
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-Party-Name', encodeURIComponent(file.name || 'file'));
      xhr.upload.onprogress = function(e){ if (e.lengthComputable) { prog.hidden = false; bar.style.width = Math.max(2, Math.round(e.loaded / e.total * 100)) + '%'; } };
      xhr.onload = function(){
        var j = null; try { j = JSON.parse(xhr.responseText); } catch (e) {}
        resolve(j || { ok: false, error: '服务器返回异常（HTTP ' + xhr.status + '）' });
      };
      xhr.onerror = function(){ resolve({ ok: false, error: '网络断开了：确认手机还连着房主所在的同一个 Wi-Fi' }); };
      xhr.send(file);
    });
  }
  async function handleFiles(list){
    var arr = Array.prototype.slice.call(list || []);
    if (!arr.length) return;
    for (var i = 0; i < arr.length; i++) {
      var f = arr[i];
      if (f.size > 48 * 1048576) { say('「' + f.name + '」太大了（单个上限 48 MB）', 'err'); continue; }
      say('正在发送「' + f.name + '」（' + fmtSize(f.size) + '）…');
      prog.hidden = false; bar.style.width = '2%';
      var r = await upload(f);
      prog.hidden = true; bar.style.width = '0%';
      if (r && r.ok) { addSent((r.file && r.file.name) || f.name, f.size); say('已传到房间：「' + ((r.file && r.file.name) || f.name) + '」', 'ok'); }
      else { say('发送失败：' + ((r && r.error) || '未知错误'), 'err'); }
    }
  }
  function bindFile(id){ var el = document.getElementById(id); if (el) el.addEventListener('change', function(e){ handleFiles(e.target.files); e.target.value = ''; }); }
  bindFile('fWx'); bindFile('fCam'); bindFile('fFile');
  var copyBtn = document.getElementById('copyLink');
  if (copyBtn) copyBtn.addEventListener('click', function(){
    var link = location.href;
    function fallback(){
      try {
        var ta = document.createElement('textarea');
        ta.value = link; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        say(ok ? '已复制本页链接：粘贴到微信聊天里点开即可' : '复制失败，请长按地址栏手动复制', ok ? 'ok' : 'err');
      } catch (e) { say('复制失败，请长按地址栏手动复制', 'err'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(function(){ say('已复制本页链接：粘贴到微信聊天里点开即可', 'ok'); }, fallback);
    } else fallback();
  });
  document.getElementById('sayForm').addEventListener('submit', async function(e){
    e.preventDefault();
    var inp = document.getElementById('sayText');
    var t = String(inp.value || '').trim();
    if (!t) return;
    try {
      var r = await fetch('/party/phone/say?k=' + encodeURIComponent(KEY), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: t }) });
      var j = await r.json();
      if (j && j.ok) { inp.value = ''; say('已发到房间聊天', 'ok'); }
      else say((j && j.error) || '发送失败', 'err');
    } catch (err) { say('发送失败：网络断了（还在同一个 Wi-Fi 吗？）', 'err'); }
  });
})();
<\/script>
</body></html>`;

const PHONE_BAD_HTML = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>二维码已失效</title>
<style>body{margin:0;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#f5efe2;color:#241f2c;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;text-align:center}div{max-width:360px}p{color:#6b6270;font-size:13px;line-height:1.7}</style></head>
<body><div><h2>😵 这个二维码已经失效了</h2><p>房主可能在伙伴区里点过「换一张码」，或者房间已经重开。请让房主重新出示手机传文件二维码，再扫一次。</p></div></body></html>`;

function lanAddrs() {
  const out = [];
  try {
    const ifs = os.networkInterfaces();
    Object.keys(ifs).forEach((name) => {
      (ifs[name] || []).forEach((ni) => {
        if (!ni || ni.internal) return;
        if (ni.family !== 'IPv4' && ni.family !== 4) return;
        if (!isPrivateAddr(ni.address)) return;
        out.push({ name: name, address: ni.address });
      });
    });
  } catch (e) {}
  if (!out.length) out.push({ name: '本机', address: '127.0.0.1' });
  return out;
}

/* ---------------- 房间（房主端） ---------------- */
class PartyRoom {
  constructor(opts) {
    opts = opts || {};
    this.name = cleanText(opts.name, 40) || '伙伴区';
    this.hostNick = cleanNick(opts.hostNick || '房主');
    this.password = String(opts.password == null ? '' : opts.password);
    if (!this.password) throw new Error('房主必须设置房间密码');
    this.filesDir = opts.filesDir || fs.mkdtempSync(path.join(os.tmpdir(), 'wb-party-'));
    this.ownFilesDir = !opts.filesDir;
    this.log = typeof opts.log === 'function' ? opts.log : function () {};
    this.id = crypto.randomBytes(6).toString('hex');
    /* 0.30：手机扫码传文件的随机上传码（只给房主看，不出现在公开的 /party/info 里） */
    this.phoneKey = crypto.randomBytes(8).toString('hex');
    this.salt = crypto.randomBytes(16);
    this.passHash = crypto.scryptSync(this.password, this.salt, 32);
    this.members = new Map();       /* token -> member { id, nick, host, ip, at, lastSeen } */
    this.byId = new Map();          /* id -> member */
    this.clients = new Map();       /* member id -> Set<res> (SSE) */
    this.messages = [];
    this.files = [];
    this.tables = new Map();        /* tableId -> { id, kind, owner, members:[], at, html, state, stateAt } */
    this.stateFile = opts.stateFile ? String(opts.stateFile) : '';   /* 0.33：联机游戏桌 / 对局存档写这里（空 = 不存盘） */
    this.failByIp = new Map();      /* ip -> { n, until } */
    this.seq = 0;
    this.server = null;
    this.port = 0;
    this.beacon = null;
    this.beaconTimer = null;
    this.gcTimer = null;
    this.closed = false;
    this.startedAt = Date.now();
    /* 房主自身也是成员 */
    const host = this._addMember(this.hostNick, '127.0.0.1', true);
    this.hostId = host.member.id;
    this.hostToken = host.token;
    /* 0.33：把上次没下完的桌子（含对局存档）恢复出来 */
    this._restoreState();
  }

  _addMember(nick, ip, isHost) {
    const id = 'm' + crypto.randomBytes(4).toString('hex');
    const token = crypto.randomBytes(24).toString('hex');
    const member = { id: id, nick: cleanNick(nick), host: !!isHost, ip: ip || '', at: Date.now(), lastSeen: Date.now() };
    this.members.set(token, member);
    this.byId.set(id, member);
    return { token: token, member: member };
  }
  _public(m) { return { id: m.id, nick: m.nick, host: !!m.host, at: m.at }; }
  _pubTable(tb) { return { id: tb.id, kind: tb.kind, title: tb.title, owner: tb.owner, ownerNick: tb.ownerNick, members: tb.members.slice(), at: tb.at, hasHtml: !!tb.html, stateMoves: (tb.state && Array.isArray(tb.state.moves)) ? tb.state.moves.length : 0, stateAt: tb.stateAt || 0 }; }
  /* 0.33：游戏桌 / 对局存档 —— 存到 stateFile，关房 / 重启后大厅里桌子还在、进度也能接着下 */
  _stateLoad() {
    if (!this.stateFile) return null;
    try {
      const o = JSON.parse(fs.readFileSync(this.stateFile, 'utf8') || 'null');
      return (o && typeof o === 'object') ? o : null;
    } catch (e) { return null; }
  }
  _stateSave() {
    if (!this.stateFile) return;
    try {
      const tables = [];
      this.tables.forEach((tb) => {
        tables.push({ id: tb.id, kind: tb.kind, title: tb.title, ownerNick: tb.ownerNick, at: tb.at, html: tb.html || '', state: tb.state || null, stateAt: tb.stateAt || 0 });
      });
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
      fs.writeFileSync(this.stateFile, JSON.stringify({ v: 1, at: Date.now(), tables: tables }), 'utf8');
    } catch (e) {}
  }
  _restoreState() {
    const o = this._stateLoad();
    if (!o || !Array.isArray(o.tables)) return;
    let changed = false;
    o.tables.forEach((t) => {
      if (!t || !t.id || this.tables.size >= MAX_TABLES) return;
      const id = String(t.id).slice(0, 40);
      if (this.tables.has(id)) return;
      const st = (t.state && typeof t.state === 'object') ? t.state : null;
      const hasMoves = !!(st && Array.isArray(st.moves) && st.moves.length);
      const hasOther = !!(st && !Array.isArray(st.moves));
      const html = (typeof t.html === 'string' && t.html.length <= 2 * 1024 * 1024) ? t.html : '';
      /* 没有进度的空桌（一子未落、也不是自定义游戏）不恢复，免得大厅里堆一堆空桌 */
      if (!hasMoves && !hasOther && !html) return;
      const tb = {
        id: id, kind: cleanText(t.kind, 24) || 'party', title: cleanText(t.title, 30) || '联机游戏',
        owner: this.hostId, ownerNick: this.hostNick, members: [this.hostId],
        at: Number(t.at) || Date.now(), html: html, state: st, stateAt: Number(t.stateAt) || 0
      };
      this.tables.set(id, tb);
      changed = true;
    });
    if (changed) this._stateSave();
  }
  /* 0.33：开桌的人离开后，把桌主转给还在桌前的第一位伙伴（对局可以继续、存档也能接着写） */
  _fixOwner(tb) {
    if (!tb || tb.members.indexOf(tb.owner) >= 0) return;
    const nid = tb.members[0];
    if (!nid) return;
    tb.owner = nid;
    const mm = this.byId.get(nid);
    tb.ownerNick = mm ? mm.nick : (tb.ownerNick || '');
  }
  _memberList() { return Array.from(this.byId.values()).map((m) => this._public(m)); }
  _pushSys(text) {
    const msg = { t: 'msg', id: 's' + (++this.seq), sys: true, from: '', nick: '', text: cleanText(text, 200), at: Date.now() };
    this._addMsg(msg);
    return msg;
  }
  _addMsg(msg) {
    this.messages.push(msg);
    if (this.messages.length > MAX_MSGS) this.messages.splice(0, this.messages.length - MAX_MSGS);
  }
  _broadcast(ev, onlyIds) {
    const data = 'data: ' + JSON.stringify(ev) + '\n\n';
    this.clients.forEach((set, mid) => {
      if (onlyIds && onlyIds.indexOf(mid) < 0) return;
      set.forEach((res) => { try { res.write(data); } catch (e) {} });
    });
  }
  _broadcastSys(text) { this._broadcast(this._pushSys(text)); }
  _send(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    });
    res.end(body);
  }
  _cookieMember(req, urlObj) {
    let token = '';
    try { token = String(req.headers['x-party-token'] || (urlObj && urlObj.searchParams.get('token')) || ''); } catch (e) {}
    if (!token) return null;
    const m = this.members.get(token);
    if (!m) return null;
    m.lastSeen = Date.now();
    return m;
  }
  _readBody(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let done = false;
      req.on('data', (c) => {
        if (done) return;
        const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
        size += buf.length;
        if (size > limit) { done = true; try { req.destroy(); } catch (e) {} reject(Object.assign(new Error('内容过大'), { code: 'TOO_BIG' })); return; }
        chunks.push(buf);
      });
      req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
      req.on('error', (e) => { if (!done) { done = true; reject(e); } });
    });
  }
  async _readJson(req) {
    const buf = await this._readBody(req, 256 * 1024);
    if (!buf.length) return {};
    try { return JSON.parse(buf.toString('utf8')); } catch (e) { throw Object.assign(new Error('JSON 格式不对'), { code: 'BAD_JSON' }); }
  }
  _rateCheck(ip) {
    const r = this.failByIp.get(ip);
    if (r && r.n >= 6 && r.until > Date.now()) return false;
    return true;
  }
  _rateFail(ip) {
    const now = Date.now();
    const r = this.failByIp.get(ip);
    if (!r || r.until <= now) this.failByIp.set(ip, { n: 1, until: now + 60000 });
    else { r.n++; if (r.n >= 6) r.until = now + 60000; }
  }
  _checkPass(pass) {
    let h;
    try { h = crypto.scryptSync(String(pass == null ? '' : pass), this.salt, 32); } catch (e) { return false; }
    return h.length === this.passHash.length && crypto.timingSafeEqual(h, this.passHash);
  }

  /* ---------------- HTTP ---------------- */
  _handle(req, res) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Party-Token, X-Party-Name, X-Party-Phone',
      'Access-Control-Max-Age': '600'
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    const remote = String((req.socket && req.socket.remoteAddress) || '');
    /* 只允许同一局域网 / 本机连接 */
    if (!isPrivateAddr(remote)) {
      this._send(res, 403, { ok: false, error: '伙伴区只允许同一局域网（私有地址）的设备连接' });
      return;
    }
    let url;
    try { url = new URL(req.url, 'http://127.0.0.1'); } catch (e) { this._send(res, 400, { ok: false, error: '请求地址不对' }); return; }
    const p = url.pathname;
    const route = (req.method || 'GET').toUpperCase() + ' ' + p;
    try {
      if (p === '/party/ping') { this._send(res, 200, { ok: true, app: ROOM_TAG, v: 1 }); return; }
      if (p === '/party/info') {
        this._send(res, 200, {
          ok: true, app: ROOM_TAG, v: 1, id: this.id, name: this.name, host: this.hostNick,
          needPass: true, count: this.byId.size, max: 0, unlimited: true, ver: 1
        });
        return;
      }
      if (route === 'POST /party/join') { this._onJoin(req, res, remote).catch((e) => this._send(res, 400, { ok: false, error: e.message || String(e) })); return; }
      if (route === 'GET /party/events') { this._onEvents(req, res, url); return; }
      if (route === 'POST /party/say') { this._onSay(req, res, url).catch((e) => this._send(res, 400, { ok: false, error: e.message || String(e) })); return; }
      if (route === 'POST /party/upload') { this._onUpload(req, res, url, remote).catch((e) => this._send(res, 400, { ok: false, error: e.message || String(e) })); return; }
      if (req.method === 'GET' && p.indexOf('/party/file/') === 0) { this._onDownload(req, res, url, p.slice('/party/file/'.length)); return; }
      /* 0.30：手机扫码传文件（手机网页 + 上传 / 发一句话 / 房主查码与换码） */
      if (req.method === 'GET' && p === '/party/phone') { this._onPhonePage(res, url); return; }
      if (route === 'POST /party/phone/upload') { this._onUpload(req, res, url, remote).catch((e) => this._send(res, 400, { ok: false, error: e.message || String(e) })); return; }
      if (route === 'POST /party/phone/say') { this._onSay(req, res, url).catch((e) => this._send(res, 400, { ok: false, error: e.message || String(e) })); return; }
      if (p === '/party/phone/info' && (req.method === 'GET' || req.method === 'POST')) { this._onPhoneInfo(req, res, url); return; }
      if (route === 'POST /party/phone/rotate') { this._onPhoneRotate(req, res, url); return; }
      if (route === 'POST /party/leave') { this._onLeave(req, res, url); return; }
      if (route === 'POST /party/kick') { this._onKick(req, res, url).catch((e) => this._send(res, 400, { ok: false, error: e.message || String(e) })); return; }
      if (route === 'POST /party/game') { this._onGame(req, res, url).catch((e) => this._send(res, 400, { ok: false, error: e.message || String(e) })); return; }
      this._send(res, 404, { ok: false, error: '没有这个接口' });
    } catch (e) {
      this._send(res, 500, { ok: false, error: String((e && e.message) || e) });
    }
  }
  /* ---------------- 0.30 手机扫码传文件 ---------------- */
  _checkPhoneKey(k) {
    try {
      const a = Buffer.from(String(k == null ? '' : k));
      const b = Buffer.from(this.phoneKey);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch (e) { return false; }
  }
  _phoneActor(url) {
    const k = url.searchParams.get('k');
    if (k == null) return { ok: false, state: 'none' };
    if (!this._checkPhoneKey(k)) return { ok: false, state: 'bad' };
    return { ok: true, actor: { id: 'phone', nick: '📱 手机', host: false, phone: true } };
  }
  _onPhonePage(res, url) {
    const k = String(url.searchParams.get('k') || '');
    if (!this._checkPhoneKey(k)) {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(PHONE_BAD_HTML);
      return;
    }
    const html = PHONE_HTML.replace(/__ROOM__/g, escHtml(this.name)).replace(/__KEY__/g, escHtml(k));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  }
  _onPhoneInfo(req, res, url) {
    const m = this._cookieMember(req, url);
    if (!m) { this._send(res, 401, { ok: false, error: '还没加入房间' }); return; }
    if (!m.host) { this._send(res, 403, { ok: false, error: '只有房主可以查看手机传文件码（让房主出示一下二维码）' }); return; }
    this._send(res, 200, { ok: true, phone: this.phoneInfo() });
  }
  _onPhoneRotate(req, res, url) {
    const m = this._cookieMember(req, url);
    if (!m) { this._send(res, 401, { ok: false, error: '还没加入房间' }); return; }
    if (!m.host) { this._send(res, 403, { ok: false, error: '只有房主可以换手机传文件的二维码' }); return; }
    this.phoneKey = crypto.randomBytes(8).toString('hex');
    this._send(res, 200, { ok: true, phone: this.phoneInfo() });
  }
  /* 房主端拿到的手机上传信息（含上传码；不能放进公开的 info()） */
  phoneInfo() {
    const addrs = lanAddrs();
    return {
      key: this.phoneKey,
      urls: addrs.map((a) => 'http://' + a.address + ':' + this.port + '/party/phone?k=' + this.phoneKey)
    };
  }

  async _onJoin(req, res, remote) {
    const ip = remote.replace(/^::ffff:/, '');
    if (!this._rateCheck(ip)) { this._send(res, 429, { ok: false, error: '密码错误次数太多，请 1 分钟后再试' }); return; }
    let body;
    try { body = await this._readJson(req); } catch (e) { this._send(res, 400, { ok: false, error: '请求格式不对' }); return; }
    /* 0.33：房间不限制同时在线人数 */
    if (!this._checkPass(body.password)) {
      this._rateFail(ip);
      this._send(res, 403, { ok: false, error: '房间密码不对' });
      return;
    }
    const nick0 = cleanNick(body.nick);
    /* 昵称重名加序号 */
    let nick = nick0;
    const used = new Set(Array.from(this.byId.values()).map((m) => m.nick));
    if (used.has(nick)) { let i = 2; while (used.has(nick0 + '·' + i)) i++; nick = nick0 + '·' + i; }
    const made = this._addMember(nick, ip, false);
    const sysMsg = this._pushSys(nick + ' 加入了伙伴区');
    this._broadcast(sysMsg);
    this._broadcast({ t: 'members', members: this._memberList() });
    this._send(res, 200, {
      ok: true, token: made.token, me: this._public(made.member),
      room: { id: this.id, name: this.name, host: this.hostNick, needPass: true },
      members: this._memberList(), messages: this.messages.slice(-80), files: this.files.slice(-60),
      tables: Array.from(this.tables.values()).map((tb) => this._pubTable(tb))
    });
  }
  _onEvents(req, res, url) {
    const m = this._cookieMember(req, url);
    if (!m) { this._send(res, 401, { ok: false, error: '还没加入房间（或登录已失效）' }); return; }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no'
    });
    try { res.write(': connected\n\n'); } catch (e) {}
    let set = this.clients.get(m.id);
    if (!set) { set = new Set(); this.clients.set(m.id, set); }
    set.add(res);
    m.lastSeen = Date.now();
    const snap = { t: 'members', members: this._memberList() };
    try { res.write('data: ' + JSON.stringify(snap) + '\n\n'); } catch (e) {}
    const ping = setInterval(() => { try { res.write(': ping ' + Date.now() + '\n\n'); } catch (e) {} }, 15000);
    const cleanup = () => {
      clearInterval(ping);
      const s = this.clients.get(m.id);
      if (s) { s.delete(res); if (!s.size) this.clients.delete(m.id); }
    };
    req.on('close', cleanup);
    res.on('error', cleanup);
  }
  async _onSay(req, res, url) {
    let m = this._cookieMember(req, url);
    if (!m) {
      const pa = this._phoneActor(url);
      if (pa.state === 'bad') { this._send(res, 403, { ok: false, error: '手机上传码已失效，请让房主刷新二维码' }); return; }
      if (pa.ok) m = pa.actor;
    }
    if (!m) { this._send(res, 401, { ok: false, error: '还没加入房间' }); return; }
    let body;
    try { body = await this._readJson(req); } catch (e) { this._send(res, 400, { ok: false, error: '请求格式不对' }); return; }
    const text = cleanText(body.text, MAX_TEXT);
    if (!text) { this._send(res, 400, { ok: false, error: '消息是空的' }); return; }
    const msg = { t: 'msg', id: 'c' + (++this.seq), from: m.id, nick: m.nick, text: text, at: Date.now(), host: !!m.host };
    this._addMsg(msg);
    this._broadcast(msg);
    this._send(res, 200, { ok: true, id: msg.id });
  }
  async _onUpload(req, res, url, remote) {
    let m = this._cookieMember(req, url);
    if (!m) {
      const pa = this._phoneActor(url);
      if (pa.state === 'bad') { this._send(res, 403, { ok: false, error: '手机上传码已失效，请让房主刷新二维码' }); return; }
      if (pa.ok) m = pa.actor;
    }
    if (!m) { this._send(res, 401, { ok: false, error: '还没加入房间' }); return; }
    if (this.files.length >= MAX_FILES) { this._send(res, 507, { ok: false, error: '房间里的文件太多了（最多 ' + MAX_FILES + ' 个），让房主重开一个房间' }); return; }
    const len = Number(req.headers['content-length'] || 0);
    if (len > MAX_UPLOAD) { this._send(res, 413, { ok: false, error: '文件太大了（单个上限 ' + Math.round(MAX_UPLOAD / 1048576) + ' MB）' }); return; }
    let rawName = '';
    try { rawName = decodeURIComponent(String(req.headers['x-party-name'] || '')); } catch (e) { rawName = String(req.headers['x-party-name'] || ''); }
    const name = cleanFileName(rawName);
    const id = 'f' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
    const full = path.join(this.filesDir, id + '.bin');
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(full);
      let size = 0;
      let rejected = false;
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_UPLOAD && !rejected) { rejected = true; try { out.destroy(); } catch (e) {} try { req.destroy(); } catch (e) {} reject(Object.assign(new Error('文件超过上限'), { code: 'TOO_BIG' })); }
      });
      req.on('end', () => { if (!rejected) out.end(() => resolve(size)); });
      req.on('error', (e) => { if (!rejected) { rejected = true; try { out.destroy(); } catch (e2) {} reject(e); } });
      out.on('error', (e) => { if (!rejected) { rejected = true; reject(e); } });
      req.pipe(out);
    }).then((size) => {
      const rec = { t: 'file', id: id, name: name, size: size, from: m.id, nick: m.nick, at: Date.now() };
      this.files.push(rec);
      if (this.files.length > MAX_FILES) {
        const old = this.files.shift();
        try { fs.unlinkSync(path.join(this.filesDir, old.id + '.bin')); } catch (e) {}
      }
      this._broadcast(rec);
      this._send(res, 200, { ok: true, file: rec });
    }).catch((e) => {
      try { fs.unlinkSync(full); } catch (e2) {}
      if (!res.headersSent) this._send(res, e && e.code === 'TOO_BIG' ? 413 : 500, { ok: false, error: e.message || '上传失败' });
    });
  }
  _onDownload(req, res, url, fid) {
    const m = this._cookieMember(req, url);
    if (!m) { this._send(res, 401, { ok: false, error: '还没加入房间' }); return; }
    const rec = this.files.find((f) => f.id === fid);
    if (!rec) { this._send(res, 404, { ok: false, error: '文件不存在（可能房间已关闭或文件被清理）' }); return; }
    const full = path.join(this.filesDir, rec.id + '.bin');
    let st = null;
    try { st = fs.statSync(full); } catch (e) { st = null; }
    if (!st) { this._send(res, 404, { ok: false, error: '文件已被清理' }); return; }
    const ascii = rec.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(st.size),
      'Content-Disposition': 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(rec.name),
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(full).on('error', () => { try { res.end(); } catch (e) {} }).pipe(res);
  }
  _dropMember(m, why) {
    if (!m) return;
    this.byId.delete(m.id);
    this.members.forEach((mm, tk) => { if (mm.id === m.id) this.members.delete(tk); });
    const set = this.clients.get(m.id);
    if (set) { set.forEach((r) => { try { r.end(); } catch (e) {} }); this.clients.delete(m.id); }
    /* 从桌前移除 */
    let changed = false;
    this.tables.forEach((tb, tid) => {
      const i = tb.members.indexOf(m.id);
      if (i >= 0) {
        tb.members.splice(i, 1);
        if (tb.owner === m.id) this._fixOwner(tb);
        changed = true;
        if (!tb.members.length) { this.tables.delete(tid); this._broadcast({ t: 'table_gone', id: tid }); }
        else this._broadcast({ t: 'table', table: this._pubTable(tb) });
      }
    });
    if (changed) this._stateSave();
    if (!m.host) {
      const ev = this._pushSys(m.nick + ' 离开了伙伴区' + (why ? '（' + why + '）' : ''));
      this._broadcast(ev);
    }
    this._broadcast({ t: 'members', members: this._memberList() });
  }
  _onLeave(req, res, url) {
    const m = this._cookieMember(req, url);
    if (m && !m.host) this._dropMember(m, '');
    this._send(res, 200, { ok: true });
  }
  async _onKick(req, res, url) {
    const m = this._cookieMember(req, url);
    if (!m) { this._send(res, 401, { ok: false, error: '还没加入房间' }); return; }
    if (!m.host) { this._send(res, 403, { ok: false, error: '只有房主可以移出伙伴' }); return; }
    let body;
    try { body = await this._readJson(req); } catch (e) { this._send(res, 400, { ok: false, error: '请求格式不对' }); return; }
    const target = this.byId.get(String(body.id || ''));
    if (!target || target.host) { this._send(res, 400, { ok: false, error: '找不到这个伙伴' }); return; }
    target.nick += '';
    this._dropMember(target, '被房主移出');
    this._send(res, 200, { ok: true });
  }
  async _onGame(req, res, url) {
    const m = this._cookieMember(req, url);
    if (!m) { this._send(res, 401, { ok: false, error: '还没加入房间' }); return; }
    let body;
    try { body = await this._readJson(req); } catch (e) { this._send(res, 400, { ok: false, error: '请求格式不对' }); return; }
    const act = String(body.action || '');
    if (act === 'create') {
      if (this.tables.size >= MAX_TABLES) { this._send(res, 507, { ok: false, error: '联机游戏桌太多了（最多 ' + MAX_TABLES + ' 桌）' }); return; }
      const kind = cleanText(body.kind, 24) || 'game';
      const title = cleanText(body.title, 30) || '联机游戏';
      const id = 't' + crypto.randomBytes(4).toString('hex');
      const tb = { id: id, kind: kind, title: title, owner: m.id, ownerNick: m.nick, members: [m.id], at: Date.now(), html: '', state: null, stateAt: 0 };
      if (typeof body.html === 'string' && body.html) {
        if (body.html.length > 2 * 1024 * 1024) { this._send(res, 413, { ok: false, error: '自定义联机游戏 HTML 太大（上限 2MB）' }); return; }
        tb.html = body.html;
      }
      this.tables.set(id, tb);
      this._stateSave();
      this._broadcast({ t: 'table', table: this._pubTable(tb), fresh: true });
      this._broadcastSys(m.nick + ' 开了一桌「' + title + '」，点游戏大厅加入');
      this._send(res, 200, { ok: true, table: this._pubTable(tb) });
      return;
    }
    if (act === 'join') {
      const tb = this.tables.get(String(body.tableId || ''));
      if (!tb) { this._send(res, 404, { ok: false, error: '这一桌已经不在了' }); return; }
      if (tb.members.indexOf(m.id) < 0) {
        /* 0.33：每桌也不限制人数（观战不限） */
        tb.members.push(m.id);
        this._stateSave();
        this._broadcast({ t: 'table', table: this._pubTable(tb) });
        this._broadcastSys(m.nick + ' 加入了「' + tb.title + '」');
      }
      this._send(res, 200, { ok: true, table: this._pubTable(tb), state: tb.state || null });
      return;
    }
    if (act === 'get_html') {
      const tb = this.tables.get(String(body.tableId || ''));
      if (!tb) { this._send(res, 404, { ok: false, error: '这一桌已经不在了' }); return; }
      if (tb.members.indexOf(m.id) < 0) { this._send(res, 403, { ok: false, error: '你没在这桌' }); return; }
      this._send(res, 200, { ok: true, html: tb.html || '', hasHtml: !!tb.html, title: tb.title, kind: tb.kind, state: tb.state || null });
      return;
    }
    if (act === 'leave') {
      const tb = this.tables.get(String(body.tableId || ''));
      if (!tb) { this._send(res, 200, { ok: true }); return; }
      const i = tb.members.indexOf(m.id);
      if (i >= 0) { tb.members.splice(i, 1); if (tb.owner === m.id) this._fixOwner(tb); }
      if (!tb.members.length) { this.tables.delete(tb.id); this._broadcast({ t: 'table_gone', id: tb.id }); }
      else this._broadcast({ t: 'table', table: this._pubTable(tb) });
      this._stateSave();
      this._send(res, 200, { ok: true });
      return;
    }
    if (act === 'close') {
      const tb = this.tables.get(String(body.tableId || ''));
      if (!tb) { this._send(res, 200, { ok: true }); return; }
      if (tb.owner !== m.id && !m.host) { this._send(res, 403, { ok: false, error: '只有开桌的人可以收桌' }); return; }
      this.tables.delete(tb.id);
      this._stateSave();
      this._broadcast({ t: 'table_gone', id: tb.id });
      this._send(res, 200, { ok: true });
      return;
    }
    if (act === 'state') {
      /* 0.33：保存对局进度（JSON ≤ 64KB）。只有开桌的人或房主能写 */
      const tb = this.tables.get(String(body.tableId || ''));
      if (!tb) { this._send(res, 404, { ok: false, error: '这一桌已经不在了' }); return; }
      if (tb.members.indexOf(m.id) < 0) { this._send(res, 403, { ok: false, error: '你没在这桌' }); return; }
      if (tb.owner !== m.id && !m.host) { this._send(res, 403, { ok: false, error: '只有开桌的人可以保存进度' }); return; }
      const st = body.state;
      if (st !== null && typeof st !== 'object') { this._send(res, 400, { ok: false, error: '存档格式不对' }); return; }
      let sraw = '';
      try { sraw = JSON.stringify(st); } catch (e) { sraw = ''; }
      if (sraw.length > 64 * 1024) { this._send(res, 413, { ok: false, error: '存档太大（上限 64KB）' }); return; }
      tb.state = st;
      tb.stateAt = Date.now();
      this._stateSave();
      this._broadcast({ t: 'table', table: this._pubTable(tb) });
      this._send(res, 200, { ok: true, stateMoves: (st && Array.isArray(st.moves)) ? st.moves.length : 0 });
      return;
    }
    if (act === 'msg') {
      const tb = this.tables.get(String(body.tableId || ''));
      if (!tb) { this._send(res, 404, { ok: false, error: '这一桌已经不在了' }); return; }
      if (tb.members.indexOf(m.id) < 0) { this._send(res, 403, { ok: false, error: '你没在这桌' }); return; }
      let data = body.data;
      let raw = '';
      try { raw = JSON.stringify(data === undefined ? null : data); } catch (e) { raw = 'null'; }
      if (raw.length > 64 * 1024) { this._send(res, 413, { ok: false, error: '游戏消息太大' }); return; }
      const seq = ++this.seq;
      this._broadcast({ t: 'game', tableId: tb.id, from: m.id, nick: m.nick, data: data === undefined ? null : data, seq: seq, at: Date.now() });
      this._send(res, 200, { ok: true, seq: seq });
      return;
    }
    this._send(res, 400, { ok: false, error: '不认识的操作：' + act });
  }

  /* ---------------- 启动 / 关闭 ---------------- */
  listen(ports) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this._handle(req, res));
      this.server = srv;
      const tryList = (Array.isArray(ports) && ports.length ? ports : [0, 0, 0]).concat([0]);
      let idx = 0;
      const attempt = () => {
        const p = tryList[idx] != null ? tryList[idx] : 0;
        idx++;
        const onErr = (err) => {
          srv.removeListener('listening', onOk);
          if (idx < tryList.length) attempt(); else reject(err);
        };
        const onOk = () => {
          srv.removeListener('error', onErr);
          this.port = srv.address().port;
          this._startBeacon();
          this.gcTimer = setInterval(() => {
            /* 清理长时间没有 SSE 且 2 分钟没请求的成员（房主除外） */
            const now = Date.now();
            Array.from(this.byId.values()).forEach((m) => {
              if (m.host) return;
              if (!this.clients.has(m.id) && now - m.lastSeen > 120000) this._dropMember(m, '超时');
            });
          }, 30000);
          if (this.gcTimer.unref) this.gcTimer.unref();
          resolve(this.port);
        };
        srv.once('error', onErr);
        srv.once('listening', onOk);
        try { srv.listen(p, '0.0.0.0'); } catch (e) { reject(e); }
      };
      attempt();
    });
  }
  _startBeacon() {
    if (process.env.WB_PARTY_NO_BEACON) return;
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', () => {});
      sock.bind(() => { try { sock.setBroadcast(true); } catch (e) {} });
      this.beacon = sock;
      const send = () => {
        if (this.closed) return;
        const info = Buffer.from(JSON.stringify({
          wb: ROOM_TAG, v: 1, id: this.id, name: this.name, port: this.port,
          needPass: true, host: this.hostNick, count: this.byId.size
        }));
        try { sock.send(info, 0, info.length, DISCOVERY_PORT, '255.255.255.255'); } catch (e) {}
        /* 有些路由器不转发 255.255.255.255，再向本机各网卡所在 /24 的广播地址发一份 */
        lanAddrs().forEach((a) => {
          if (!/^\d+\.\d+\.\d+\.\d+$/.test(a.address)) return;
          const seg = a.address.split('.').slice(0, 3).join('.') + '.255';
          try { sock.send(info, 0, info.length, DISCOVERY_PORT, seg); } catch (e) {}
        });
      };
      send();
      this.beaconTimer = setInterval(send, 800);   /* 800ms 一次：搜索方 1.8 秒内至少能收到 2 个广播，不会错过 */
      if (this.beaconTimer.unref) this.beaconTimer.unref();
    } catch (e) {}
  }
  info() {
    const addrs = lanAddrs();
    return {
      id: this.id, name: this.name, host: this.hostNick, hostId: this.hostId, port: this.port,
      addrs: addrs, urls: addrs.map((a) => 'http://' + a.address + ':' + this.port),
      pass: this.password, count: this.byId.size, max: 0, members: this._memberList(),
      tables: Array.from(this.tables.values()).map((tb) => this._pubTable(tb))
    };
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    try { if (this.beaconTimer) clearInterval(this.beaconTimer); } catch (e) {}
    try { if (this.gcTimer) clearInterval(this.gcTimer); } catch (e) {}
    try { if (this.beacon) this.beacon.close(); } catch (e) {}
    try {
      this.clients.forEach((set) => set.forEach((r) => { try { r.end(); } catch (e) {} }));
      this.clients.clear();
    } catch (e) {}
    try { if (this.server) this.server.close(); } catch (e) {}
    this.server = null;
    /* 0.33：关房前把当前游戏桌 / 对局进度落盘，下次开房恢复 */
    try { this._stateSave(); } catch (e) {}
    /* 清理房间内上传的临时文件 */
    try {
      const files = fs.readdirSync(this.filesDir);
      files.forEach((f) => { if (/^f[a-z0-9]+\.bin$/.test(f)) { try { fs.unlinkSync(path.join(this.filesDir, f)); } catch (e) {} } });
      if (this.ownFilesDir) { try { fs.rmdirSync(this.filesDir); } catch (e) {} }
    } catch (e) {}
  }
}

/* ---------------- 客户端发现（UDP 听广播） ---------------- */
function discover(opts) {
  opts = opts || {};
  const timeout = Math.max(300, Math.min(5000, Number(opts.timeout) || 1600));
  return new Promise((resolve) => {
    const found = new Map();
    let sock = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { clearTimeout(tm); } catch (e) {}
      try { if (sock) sock.close(); } catch (e) {}
      const list = Array.from(found.values()).map((x) => {
        let url = '';
        try { url = 'http://' + x.ip + ':' + x.port; } catch (e) {}
        return Object.assign({}, x, { url: url, addr: x.ip + ':' + x.port });
      });
      list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      resolve(list);
    };
    const tm = setTimeout(finish, timeout);
    try {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('error', () => { finish(); });
      sock.on('message', (msg, rinfo) => {
        let o = null;
        try { o = JSON.parse(msg.toString('utf8')); } catch (e) { return; }
        if (!o || o.wb !== ROOM_TAG || o.v !== 1) return;
        if (!o.id || !o.port) return;
        if (!isPrivateAddr(rinfo.address)) return;
        found.set(String(o.id) + '@' + rinfo.address + ':' + o.port, {
          id: String(o.id), name: String(o.name || '伙伴区').slice(0, 40), host: String(o.host || '房主').slice(0, 20),
          port: Number(o.port), ip: rinfo.address, needPass: true, count: Number(o.count) || 0
        });
      });
      sock.bind(DISCOVERY_PORT, () => {
        try { sock.setBroadcast(true); } catch (e) {}
      });
      /* 再主动发一个探测包，房主收到后可以立刻回（可选；这里只靠房主定时广播，1.6 秒足够） */
    } catch (e) { finish(); }
  });
}

module.exports = {
  PartyRoom: PartyRoom,
  discover: discover,
  isPrivateAddr: isPrivateAddr,
  lanAddrs: lanAddrs,
  cleanFileName: cleanFileName,
  DISCOVERY_PORT: DISCOVERY_PORT,
  MAX_UPLOAD: MAX_UPLOAD,
  ROOM_TAG: ROOM_TAG
};
