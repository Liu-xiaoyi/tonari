/* =========================================================
   Tonari · 伙伴区内置联机游戏：五子棋（0.29；0.33 自动存档 / 恢复）
   单文件 HTML（内联 CSS/JS），通过 window.WBParty 与伙伴区房间通信：
     WBParty.info   = { me:{id,nick}, table:{id,title,owner,members}, members:[{id,nick}] }
     WBParty.send(data)        → 发给同桌所有人
     WBParty.onEvent(fn)       → ev: {t:'msg', from, nick, data, seq} / {t:'table', table} / {t:'hello'}
   规则：桌前成员按加入顺序，前两位为棋手（第 1 位执黑先手），其余观战；黑棋先手，五连即胜。
   存档（0.33）：每落一子立即存本机 localStorage；开桌的人同时经 WBParty.save(snap) 交给
     房间服务端（party-state.json），关房 / 刷新 / 重启应用后，再进这一桌会自动恢复棋局与座位。
   ========================================================= */
window.WBPartyGomoku = (function () {
  'use strict';
  var HTML = '<!DOCTYPE html>\n' +
'<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>联机五子棋</title>\n' +
'<style>\n' +
'  *{box-sizing:border-box} html,body{height:100%;margin:0}\n' +
'  body{display:flex;align-items:center;justify-content:center;background:radial-gradient(1200px 800px at 50% 0%,#20213a 0%,#0e0f1a 62%,#08090f 100%);color:#f0ece2;font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif;overflow:hidden}\n' +
'  .wrap{display:flex;flex-direction:column;align-items:center;gap:12px;width:100%;max-width:760px;padding:14px 16px}\n' +
'  .top{display:flex;align-items:center;gap:12px;width:100%;flex-wrap:wrap}\n' +
'  .brand{font-weight:800;letter-spacing:1px;font-size:17px}\n' +
'  .who{font-size:13px;color:#d8d2c2;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:3px 12px}\n' +
'  .who b{color:#ffd68a}\n' +
'  .acts{margin-left:auto;display:flex;align-items:center;gap:10px}\n' +
'  .hint{font-size:12px;color:rgba(240,236,226,.55)}\n' +
'  button{cursor:pointer;font:inherit}\n' +
'  #restart{background:linear-gradient(180deg,#7c5cff,#5a3fe0);border:0;color:#fff;font-weight:700;padding:7px 14px;border-radius:10px;box-shadow:0 6px 18px -6px rgba(110,80,255,.8)}\n' +
'  #restart:hover{filter:brightness(1.1)}\n' +
'  .board-wrap{position:relative;border-radius:16px;padding:10px;background:linear-gradient(155deg,#e7c08a,#d2a063 55%,#b98a4f);box-shadow:0 22px 50px -18px rgba(0,0,0,.85), inset 0 1px 0 rgba(255,255,255,.45)}\n' +
'  canvas{display:block;width:min(86vw,64vh,600px);height:min(86vw,64vh,600px);border-radius:8px;cursor:pointer;touch-action:manipulation}\n' +
'  .toast{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);background:rgba(14,15,26,.92);border:1px solid rgba(255,255,255,.16);padding:7px 14px;border-radius:999px;font-size:13px;white-space:nowrap}\n' +
'  .ft{font-size:13px;color:rgba(240,236,226,.78);min-height:22px;text-align:center}\n' +
'  .ft b{color:#ffd68a}\n' +
'  @media (max-width:520px){ .top{gap:8px} .brand{font-size:15px} .hint{display:none} }\n' +
'</style></head>\n' +
'<body>\n' +
'<div class="wrap">\n' +
'  <div class="top">\n' +
'    <span class="brand">⚫⚪ 联机五子棋</span>\n' +
'    <span class="who" id="who">连接中…</span>\n' +
'    <div class="acts"><span class="hint" id="saveTip" style="color:#8fe3b0"></span><span class="hint" id="hint"></span><button id="restart" type="button" hidden>↺ 再来一局</button></div>\n' +
'  </div>\n' +
'  <div class="board-wrap"><canvas id="cv" width="600" height="600"></canvas><div class="toast" id="toast" hidden></div></div>\n' +
'  <div class="ft" id="ft">等待伙伴加入…</div>\n' +
'</div>\n' +
'<script>\n' +
'(function(){\n' +
'  "use strict";\n' +
'  var SIZE = 15;\n' +
'  var cv = document.getElementById("cv");\n' +
'  var ctx = cv.getContext("2d");\n' +
'  var W = 600, pad = 28, gap = (W - pad * 2) / (SIZE - 1);\n' +
'  var st = { moves: [], players: [], seats: null, me: null, table: null, members: [], board: [], turn: 1, winner: 0, last: null, over: false };\n' +
'  var P = window.WBParty || null;\n' +
'  /* 0.30.2：自动存档（按桌 id 存在本机 localStorage；房主另外提交给房间服务端，关房/重启后还在） */\n' +
'  var SAVE_PREFIX = "ai-wb-party-gomoku-save-v1:";\n' +
'  function saveKey() { return SAVE_PREFIX + ((st.table && st.table.id) || "default"); }\n' +
'  function lsGet(k) { try { var v = window.localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }\n' +
'  function lsSet(k, v) { try { window.localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }\n' +
'  function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) {} }\n' +
'  function snapshot() {\n' +
'    var seats = [];\n' +
'    for (var i = 0; i < 2; i++) seats.push(st.players[i] ? nickOf(st.players[i]) : ((st.seats && st.seats[i]) || ""));\n' +
'    return { v: 1, moves: st.moves.map(function (m) { return { x: m.x, y: m.y, c: m.c || 0 }; }), seats: seats, at: Date.now() };\n' +
'  }\n' +
'  function paintSaved(txt) { var el = $("saveTip"); if (!el) return; el.textContent = txt || (st.moves.length ? "💾 已自动存档" : ""); }\n' +
'  function saveAll() {\n' +
'    if (!st.me || !st.table || !st.moves.length) return;\n' +
'    var snap = snapshot();\n' +
'    lsSet(saveKey(), snap);\n' +
'    if (isOwner() && P && typeof P.save === "function") { try { P.save(snap); } catch (e) {} }\n' +
'    paintSaved();\n' +
'  }\n' +
'  function clearSaved() {\n' +
'    lsDel(saveKey());\n' +
'    if (isOwner() && P && typeof P.save === "function") { try { P.save({ v: 1, moves: [], seats: [] }); } catch (e) {} }\n' +
'    paintSaved("");\n' +
'  }\n' +
'  function $(id) { return document.getElementById(id); }\n' +
'  function initBoard() { st.board = []; for (var i = 0; i < SIZE * SIZE; i++) st.board.push(0); st.turn = 1; st.winner = 0; st.last = null; st.over = false; }\n' +
'  initBoard();\n' +
'  function send(d) { if (P && P.send) P.send(d); }\n' +
'  function toast(t) { var el = $("toast"); if (!el) return; el.textContent = t; el.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(function () { el.hidden = true; }, 2200); }\n' +
'  function isOwner() { return !!(st.me && st.table && st.table.owner === st.me.id); }\n' +
'  function mySeat() { if (!st.me) return -1; return st.players.indexOf(st.me.id); }\n' +
'  function colorOf(id) { var i = st.players.indexOf(id); return i === 0 ? 1 : (i === 1 ? 2 : 0); }\n' +
'  function nickOf(id) { for (var i = 0; i < st.members.length; i++) if (st.members[i].id === id) return st.members[i].nick; return "?"; }\n' +
'  function refreshMeta() {\n' +
'    var ids = (st.table && st.table.members) || [];\n' +
'    var seats = (st.seats && st.seats.length) ? st.seats : null;\n' +
'    var out = [], used = [];\n' +
'    if (seats) {\n' +
'      for (var s = 0; s < 2; s++) {\n' +
'        var hit = null;\n' +
'        if (seats[s]) for (var i = 0; i < ids.length; i++) { if (used.indexOf(ids[i]) < 0 && nickOf(ids[i]) === seats[s]) { hit = ids[i]; break; } }\n' +
'        if (hit) used.push(hit);\n' +
'        out.push(hit);\n' +
'      }\n' +
'    }\n' +
'    ids.forEach(function (id) {\n' +
'      if (used.indexOf(id) >= 0) return;\n' +
'      var slot = out.indexOf(null);\n' +
'      if (slot >= 0) { out[slot] = id; used.push(id); }\n' +
'      else if (out.length < 2) { out.push(id); used.push(id); }\n' +
'    });\n' +
'    while (out.length < 2) out.push(null);\n' +
'    st.players = out.slice(0, 2);\n' +
'  }\n' +
'  function checkWin(x, y, col) {\n' +
'    var dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];\n' +
'    for (var d = 0; d < dirs.length; d++) {\n' +
'      var dx = dirs[d][0], dy = dirs[d][1], n = 1;\n' +
'      for (var s = -1; s <= 1; s += 2) {\n' +
'        var cx = x + dx * s, cy = y + dy * s;\n' +
'        while (cx >= 0 && cy >= 0 && cx < SIZE && cy < SIZE && st.board[cy * SIZE + cx] === col) { n++; cx += dx * s; cy += dy * s; }\n' +
'      }\n' +
'      if (n >= 5) return true;\n' +
'    }\n' +
'    return false;\n' +
'  }\n' +
'  function replay(list) {\n' +
'    initBoard(); st.moves = [];\n' +
'    (list || []).forEach(function (m) {\n' +
'      if (!m || st.winner) return;\n' +
'      var x = Number(m.x), y = Number(m.y);\n' +
'      if (!(x >= 0 && y >= 0 && x < SIZE && y < SIZE)) return;\n' +
'      if (st.board[y * SIZE + x]) return;\n' +
'      var col = (m.c === 1 || m.c === 2) ? m.c : colorOf(m.by);\n' +
'      if (!col) return;\n' +
'      st.board[y * SIZE + x] = col;\n' +
'      st.moves.push({ x: x, y: y, by: m.by, c: col });\n' +
'      st.last = { x: x, y: y };\n' +
'      if (checkWin(x, y, col)) st.winner = col;\n' +
'      else st.turn = col === 1 ? 2 : 1;\n' +
'    });\n' +
'    if (!st.winner && st.moves.length >= SIZE * SIZE) st.over = true;\n' +
'    draw(); paintMeta();\n' +
'  }\n' +
'  function place(m) {\n' +
'    if (!m || st.winner) return;\n' +
'    var x = Number(m.x), y = Number(m.y);\n' +
'    if (!(x >= 0 && y >= 0 && x < SIZE && y < SIZE)) return;\n' +
'    if (st.board[y * SIZE + x]) return;\n' +
'    var col = colorOf(m.by);\n' +
'    if (!col || col !== st.turn) return;\n' +
'    st.board[y * SIZE + x] = col;\n' +
'    st.moves.push({ x: x, y: y, by: m.by, c: col });\n' +
'    st.last = { x: x, y: y };\n' +
'    if (checkWin(x, y, col)) st.winner = col;\n' +
'    else st.turn = col === 1 ? 2 : 1;\n' +
'    if (!st.winner && st.moves.length >= SIZE * SIZE) st.over = true;\n' +
'    draw(); paintMeta(); saveAll();\n' +
'  }\n' +
'  function sendSync() {\n' +
'    if (!isOwner()) return;\n' +
'    send({ type: "sync", moves: st.moves.map(function (m) { return { x: m.x, y: m.y, by: m.by, c: m.c || colorOf(m.by) }; }) });\n' +
'  }\n' +
'  function draw() {\n' +
'    var dpr = Math.min(2, window.devicePixelRatio || 1);\n' +
'    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(W * dpr); }\n' +
'    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);\n' +
'    ctx.clearRect(0, 0, W, W);\n' +
'    var g = ctx.createLinearGradient(0, 0, W, W);\n' +
'    g.addColorStop(0, "#f0cf9d"); g.addColorStop(0.55, "#e3b878"); g.addColorStop(1, "#d2a05e");\n' +
'    ctx.fillStyle = g; ctx.fillRect(0, 0, W, W);\n' +
'    /* 木纹 */\n' +
'    ctx.globalAlpha = 0.06; ctx.strokeStyle = "#7a4d1d"; ctx.lineWidth = 1;\n' +
'    for (var w = 0; w < 26; w++) { ctx.beginPath(); ctx.moveTo(0, (w * 37) % W); ctx.bezierCurveTo(W * 0.3, ((w * 53) % W), W * 0.6, ((w * 29) % W), W, ((w * 43) % W)); ctx.stroke(); }\n' +
'    ctx.globalAlpha = 1;\n' +
'    level();\n' +
'    /* 网格 */\n' +
'    ctx.strokeStyle = "rgba(60,36,10,.72)"; ctx.lineWidth = 1.4;\n' +
'    for (var i = 0; i < SIZE; i++) {\n' +
'      var p = pad + i * gap;\n' +
'      ctx.beginPath(); ctx.moveTo(pad, p); ctx.lineTo(W - pad, p); ctx.stroke();\n' +
'      ctx.beginPath(); ctx.moveTo(p, pad); ctx.lineTo(p, W - pad); ctx.stroke();\n' +
'    }\n' +
'    ctx.lineWidth = 2.2; ctx.strokeRect(pad, pad, W - pad * 2, W - pad * 2);\n' +
'    /* 星位 */\n' +
'    [[3, 3], [11, 3], [7, 7], [3, 11], [11, 11]].forEach(function (s) {\n' +
'      ctx.beginPath(); ctx.arc(pad + s[0] * gap, pad + s[1] * gap, 3.6, 0, Math.PI * 2); ctx.fillStyle = "rgba(50,28,6,.85)"; ctx.fill();\n' +
'    });\n' +
'    /* 棋子 */\n' +
'    for (var y = 0; y < SIZE; y++) for (var x = 0; x < SIZE; x++) {\n' +
'      var v = st.board[y * SIZE + x]; if (!v) continue;\n' +
'      stone(pad + x * gap, pad + y * gap, v);\n' +
'    }\n' +
'    if (st.last) {\n' +
'      var lx = pad + st.last.x * gap, ly = pad + st.last.y * gap;\n' +
'      ctx.beginPath(); ctx.arc(lx, ly, 4, 0, Math.PI * 2); ctx.strokeStyle = st.board[st.last.y * SIZE + st.last.x] === 1 ? "#ffb347" : "#ff5c5c"; ctx.lineWidth = 2.2; ctx.stroke();\n' +
'    }\n' +
'  }\n' +
'  function level() { /* 预留：棋盘木面高光 */ }\n' +
'  function stone(cx, cy, col) {\n' +
'    var r = gap * 0.42;\n' +
'    ctx.save();\n' +
'    ctx.beginPath(); ctx.arc(cx + 1.5, cy + 2.5, r, 0, Math.PI * 2); ctx.fillStyle = "rgba(40,22,4,.28)"; ctx.fill();\n' +
'    var g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.15, cx, cy, r);\n' +
'    if (col === 1) { g.addColorStop(0, "#6f7380"); g.addColorStop(0.45, "#2b2e38"); g.addColorStop(1, "#08090d"); }\n' +
'    else { g.addColorStop(0, "#ffffff"); g.addColorStop(0.55, "#f1ede4"); g.addColorStop(1, "#bfb8a8"); }\n' +
'    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();\n' +
'    ctx.lineWidth = 1; ctx.strokeStyle = col === 1 ? "rgba(0,0,0,.7)" : "rgba(90,80,60,.45)"; ctx.stroke();\n' +
'    ctx.restore();\n' +
'  }\n' +
'  function paintMeta() {\n' +
'    var who = $("who"), ft = $("ft"), hint = $("hint"), rb = $("restart");\n' +
'    var seat = mySeat();\n' +
'    if (!st.me) { who.textContent = "连接中…"; return; }\n' +
'    who.textContent = seat === 0 ? "你执黑（先手）" : (seat === 1 ? "你执白（后手）" : "你在观战");\n' +
'    var b = st.players[0] ? nickOf(st.players[0]) : null;\n' +
'    var wt = st.players[1] ? nickOf(st.players[1]) : null;\n' +
'    var tail = b ? ("⚫ " + b + (wt ? ("　⚪ " + wt) : "　· 等另一位伙伴")) : "";\n' +
'    if (st.winner === 1) ft.innerHTML = "🏆 <b>" + esc(b || "黑棋") + "</b>（黑）五连获胜！ " + tail;\n' +
'    else if (st.winner === 2) ft.innerHTML = "🏆 <b>" + esc(wt || "白棋") + "</b>（白）五连获胜！ " + tail;\n' +
'    else if (st.over) ft.innerHTML = "棋逢对手，和棋。 " + tail;\n' +
'    else if (!wt) ft.innerHTML = "轮到 <b>" + esc(b || "黑棋") + "</b> 落子；等第二位伙伴加入后就能开下。";\n' +
'    else ft.innerHTML = "轮到 <b>" + (st.turn === 1 ? "⚫ " + esc(b) : "⚪ " + esc(wt)) + "</b> 落子　" + tail;\n' +
'    hint.textContent = seat < 0 ? "观战中" : (mySeat() === 0 ? "黑先" : "白后");\n' +
'    rb.hidden = !isOwner();\n' +
'  }\n' +
'  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\\"": "&quot;" }[c]; }); }\n' +
'  cv.addEventListener("click", function (e) {\n' +
'    if (!st.me) { toast("还没连上房间"); return; }\n' +
'    var seat = mySeat();\n' +
'    if (seat < 0) { toast("你在观战，等下一局或让开桌的人重开"); return; }\n' +
'    if (st.winner) { toast("这一局结束了，点右上角「再来一局」"); return; }\n' +
'    if (st.over) { toast("棋盘满了，和棋"); return; }\n' +
'    var myCol = seat === 0 ? 1 : 2;\n' +
'    if (st.turn !== myCol) { toast("还没轮到你"); return; }\n' +
'    var r = cv.getBoundingClientRect();\n' +
'    var lx = (e.clientX - r.left) / r.width * W, ly = (e.clientY - r.top) / r.height * W;\n' +
'    var xi = Math.round((lx - pad) / gap), yi = Math.round((ly - pad) / gap);\n' +
'    if (xi < 0 || yi < 0 || xi >= SIZE || yi >= SIZE) return;\n' +
'    if (Math.hypot(lx - (pad + xi * gap), ly - (pad + yi * gap)) > gap * 0.48) return;\n' +
'    if (st.board[yi * SIZE + xi]) { toast("这里已经有子了"); return; }\n' +
'    send({ type: "move", x: xi, y: yi });\n' +
'  });\n' +
'  $("restart").addEventListener("click", function () { if (!isOwner()) return; send({ type: "restart" }); });\n' +
'  if (P && P.onEvent) {\n' +
'    P.onEvent(function (ev) {\n' +
'      if (!ev) return;\n' +
'      if (ev.t === "hello") {\n' +
'        st.me = ev.me || st.me; st.table = ev.table || st.table; st.members = ev.members || st.members;\n' +
'        var hasSrv = !!(ev.state && typeof ev.state === "object");\n' +
'        var saved = hasSrv ? ((ev.state.moves && ev.state.moves.length) ? ev.state : null) : lsGet(saveKey());\n' +
'        if (saved && saved.moves && saved.moves.length) {\n' +
'          if (saved.seats && saved.seats.length) st.seats = saved.seats.slice(0, 2);\n' +
'          refreshMeta(); replay(saved.moves); lsSet(saveKey(), snapshot());\n' +
'        } else {\n' +
'          if (hasSrv || !st.moves.length) { st.seats = null; refreshMeta(); replay([]); }\n' +
'        }\n' +
'        if (isOwner()) sendSync();\n' +
'        paintSaved();\n' +
'        return;\n' +
'      }\n' +
'      if (ev.t === "table") {\n' +
'        var nb = ev.table || st.table;\n' +
'        var oldSig = st.table ? ((st.table.owner || "") + "|" + (st.table.members || []).join(",")) : "";\n' +
'        var newSig = nb ? ((nb.owner || "") + "|" + (nb.members || []).join(",")) : "";\n' +
'        st.table = nb || st.table; st.members = ev.members || st.members;\n' +
'        refreshMeta(); draw(); paintMeta();\n' +
'        /* 只在“人变了 / 桌主换了”时同步全盘；存档更新引起的 table 广播不用回一遍 sync */\n' +
'        if (isOwner() && oldSig !== newSig) sendSync();\n' +
'        return;\n' +
'      }\n' +
'      if (ev.t === "table_gone") { $("ft").textContent = "这一桌已经收了，可以点「返回伙伴区」"; return; }\n' +
'      if (ev.t === "members") { st.members = ev.members || st.members; paintMeta(); return; }\n' +
'      if (ev.t === "msg") {\n' +
'        var d = ev.data || {};\n' +
'        if (d.type === "move") place({ x: d.x, y: d.y, by: ev.from });\n' +
'        else if (d.type === "restart") { st.seats = null; refreshMeta(); replay([]); clearSaved(); toast(ev.nick + " 开了新一局"); }\n' +
'        else if (d.type === "sync") { if (!isOwner() && Array.isArray(d.moves)) { replay(d.moves); if (d.moves.length) saveAll(); else clearSaved(); } }\n' +
'      }\n' +
'    });\n' +
'  }\n' +
'  window.addEventListener("resize", function () { draw(); });\n' +
'  paintMeta(); draw();\n' +
'})();\n' +
'<\/script></body></html>';

  function esc() {}
  return { name: '联机五子棋', html: HTML };
})();
