/* =========================================================
   《千核市：明天见》0.10 · 夜巡对账（正式构筑）
   window.Duel：组簿 / 装订 / 撕页 / 多回合对账 / S 评 / 翻页彩头
   被 town.js 在第 7 / 14 / 21 / 27 夜调用：
     Duel.open({ night, st, save, onDone(res), onAbort() })
     Duel.openBuilder({ st, save, onClose })   // 账本里翻对账簿
   ========================================================= */
window.Duel = (function () {
  'use strict';
  const DD = window.DUEL_DATA;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  let rootEl = null;
  let ctx = null;          // { st, save, night, onDone, onAbort, toast }
  let duel = null;         // 本场夜巡的 run state
  let view = 'builder';    // builder | play | result | reward | summary
  let builderMode = 'start'; // start | browse
  let pending = null;      // 上一条目的结果
  let rewardOpts = null;   // 三选一彩头
  let confirmRm = null;    // 撕页二次确认
  let bonusSeq = 0;
  let inited = false;

  function S() { return ctx && ctx.st; }
  function save() { if (ctx && ctx.save) ctx.save(); }
  function notify(msg) {
    if (ctx && ctx.toast) { ctx.toast(msg); return; }
    const el = $('#twToast');
    if (el) { el.textContent = String(msg || ''); el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2400); }
  }
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  /* =========================================================
     牌池 / 组簿
     ========================================================= */
  function freshDuel() { return { book: [], upgrades: {}, removed: [], tickets: 0, grades: {}, owes: 0, soft: false, seen: false }; }
  function ensureDuel() {
    const s = S();
    if (!s.duel || typeof s.duel !== 'object') s.duel = freshDuel();
    const d = s.duel;
    if (!Array.isArray(d.book)) d.book = [];
    if (!d.upgrades || typeof d.upgrades !== 'object') d.upgrades = {};
    if (!Array.isArray(d.removed)) d.removed = [];
    if (!d.grades || typeof d.grades !== 'object') d.grades = {};
    d.tickets = Math.max(0, parseInt(d.tickets, 10) || 0);
    d.owes = Math.max(0, parseInt(d.owes, 10) || 0);
    d.soft = !!d.soft; d.seen = !!d.seen;
    return d;
  }
  function kindOfUid(uid) {
    if (uid.indexOf('w:') === 0) return 'white';
    if (uid.indexOf('ev:') === 0) return 'blue';
    if (uid.indexOf('gd:') === 0) return 'gold';
    return 'other';
  }
  function poolOf(s) {
    const out = [];
    DD.BASE_POOL.forEach((p) => out.push(p[0]));
    Object.keys(DD.EV_DISH).forEach((id) => { if (s.items && s.items[id]) out.push('ev:' + id); });
    Object.keys(DD.EV_SPECIAL).forEach((k) => { if (s.flags && s.flags[DD.EV_SPECIAL[k].flag]) out.push('ev:' + k); });
    DD.ORDER.forEach((id) => { if (s.trust && s.trust[id] && s.trust[id].lv >= 3) out.push('gd:' + id); });
    const removed = (s.duel && s.duel.removed) || [];
    return out.filter((u) => removed.indexOf(u) < 0);
  }
  function bookOf(s) { return ensureDuel().book; }
  function goldIds() { return DD.ORDER.map((id) => 'gd:' + id); }
  function countsOfBook(book) {
    const c = { gold: 0, blue: 0, white: 0 };
    book.forEach((u) => { const k = kindOfUid(u); if (c[k] != null) c[k] += 1; });
    return c;
  }
  function bookSizeFor(s) { return 12; }
  function bookValid(s, book) {
    const pool = poolOf(s);
    if (!book.length) return false;
    if (book.some((u) => pool.indexOf(u) < 0)) return false;
    if (book.length > 12) return false;
    const c = countsOfBook(book);
    return c.gold <= 4 && c.blue <= 6 && c.white >= 2;
  }
  function kindOrder(u) { const k = kindOfUid(u); return k === 'gold' ? 0 : k === 'blue' ? 1 : 2; }
  function sortBook(book) { return book.slice().sort((a, b) => kindOrder(a) - kindOrder(b)); }
  function recommendBook(s) {
    const pool = poolOf(s);
    const golds = pool.filter((u) => kindOfUid(u) === 'gold');
    const blues = pool.filter((u) => kindOfUid(u) === 'blue');
    const whiteRank = { nian: 0, ji: 1, chuang: 2, cang: 3, song: 9 };
    const wkey = (u) => whiteRank[u.split(':')[1]] != null ? whiteRank[u.split(':')[1]] : 5;
    const whites = pool.filter((u) => kindOfUid(u) === 'white').sort((a, b) => wkey(a) - wkey(b) || (a < b ? -1 : 1));
    const book = [];
    golds.slice(0, 4).forEach((u) => book.push(u));
    blues.slice(0, 6).forEach((u) => { if (book.length < 12) book.push(u); });
    whites.forEach((u) => { if (book.length < 12) book.push(u); });
    // 若白牌不足 2（理论上不会），把多余的蓝换成白
    while (countsOfBook(book).white < 2 && countsOfBook(book).blue > 0) {
      const idx = book.map((u) => kindOfUid(u)).lastIndexOf('blue');
      if (idx < 0) break;
      const w = whites.find((x) => book.indexOf(x) < 0);
      if (!w) break;
      book.splice(idx, 1); book.push(w);
    }
    return sortBook(book.slice(0, 12));
  }
  function sanitizeBook(s) {
    const d = ensureDuel();
    const pool = poolOf(s);
    let book = (d.book || []).filter((u, i, a) => typeof u === 'string' && pool.indexOf(u) >= 0 && a.indexOf(u) === i);
    if (!bookValid(s, book)) book = recommendBook(s);
    d.book = sortBook(book);
    return d.book;
  }
  function refillBook(s) {
    const d = ensureDuel();
    const pool = poolOf(s);
    let book = sanitizeBook(s).slice();
    const target = Math.min(12, pool.length);
    const caps = { gold: 4, blue: 6, white: 99 };
    const tryAdd = (u) => {
      if (book.length >= target) return false;
      if (book.indexOf(u) >= 0) return false;
      const c = countsOfBook(book);
      const k = kindOfUid(u);
      if (k === 'gold' && c.gold >= caps.gold) return false;
      if (k === 'blue' && c.blue >= caps.blue) return false;
      book.push(u); return true;
    };
    const order = recommendBook(s).concat(pool);
    order.forEach((u) => tryAdd(u));
    if (countsOfBook(book).white < 2 || book.length < target) book = recommendBook(s);
    d.book = sortBook(book);
    return d.book;
  }

  /* =========================================================
     牌面定义
     ========================================================= */
  function baseDef(uid) {
    if (uid.indexOf('w:') === 0) {
      const key = uid.split(':')[1];
      if (!DD.BASE[key]) return null;
      return Object.assign({ uid: uid }, DD.BASE[key]);
    }
    if (uid.indexOf('ev:') === 0) {
      const id = uid.slice(3);
      if (DD.EV_DISH[id]) {
        const info = DD.EV_DISH[id];
        const s = S();
        const form = s && s.items ? s.items[id] : '';
        if (!form || !DD.EV_FORM[form]) return null;
        const f = DD.EV_FORM[form];
        const c = { uid: uid, kind: 'blue', kindLabel: '证物 · 蓝', name: info.name, sub: info.sub + ' · ' + f.label, tags: [info.tag], cost: f.cost, val: f.val, text: DD.evText(form, info.tag) };
        if (f.hitVal != null) c.hitVal = f.hitVal;
        if (f.drawOnHit) c.drawOnHit = f.drawOnHit;
        if (f.cycle) c.cycle = true;
        if (f.onceScene) c.onceScene = true;
        if (f.exhaustEntry) c.exhaustEntry = true;
        return c;
      }
      const sp = DD.EV_SPECIAL[id];
      if (!sp) return null;
      return { uid: uid, kind: 'blue', kindLabel: '证物 · 蓝', name: sp.name, sub: sp.sub, tags: [sp.tag], cost: 1, val: 2, hitVal: 4, text: '残页证物：证言 +2；对题「' + sp.tag + '」+4。' };
    }
    if (uid.indexOf('gd:') === 0) {
      const id = uid.slice(3), g = DD.GOLD[id];
      if (!g) return null;
      return Object.assign({ uid: uid, kind: 'gold', kindLabel: '底牌 · 金', sub: DD.RES_NAMES[id] || id, owner: id }, g);
    }
    if (uid.indexOf('bn:') === 0) {
      const k = uid.split(':')[1], b = DD.BONUS[k];
      if (!b) return null;
      return Object.assign({ uid: uid, kind: 'bonus', kindLabel: b.kindLabel || '彩头 · 页' }, b);
    }
    if (uid.indexOf('junk:') === 0) {
      return Object.assign({ uid: uid, kind: 'junk' }, DD.JUNK);
    }
    return null;
  }
  function defOf(uid, s) {
    const c = baseDef(uid);
    if (!c) return null;
    const d = s && s.duel ? s.duel : null;
    const up = d && d.upgrades && d.upgrades[uid] ? 1 : 0;
    c.up = up;
    if (up && c.val != null && !c.special && !c.instant) {
      c.val += 1;
      if (c.hitVal != null) c.hitVal += 1;
    }
    return c;
  }
  function canUp(c) {
    return !!c && !c.up && c.val != null && !c.instant && !c.special && (c.kind === 'white' || c.kind === 'blue');
  }

  /* =========================================================
     对局引擎
     ========================================================= */
  function wActive(k) {
    const cur = duel && duel.cur;
    if (!cur || cur.wordOff) return false;
    return cur.words.indexOf(k) >= 0;
  }
  function findPrev(kind) {
    if (!duel) return -1;
    for (let i = duel.results.length - 1; i >= 0; i--) {
      if (duel.results[i].kind === kind) return i;
    }
    return -1;
  }
  function kindLabel(k) { return k === 'clear' ? '驳回' : k === 'post' ? '挂账' : k === 'writeoff' ? '核销' : k === 'deliver' ? '已交付' : k === 'blank' ? '留白' : k; }
  function curFlash(msg) {
    if (!duel || !duel.cur) return;
    duel.cur.flash.push(msg);
    if (duel.cur.flash.length > 4) duel.cur.flash.shift();
  }
  function applyCut(n) {
    const cur = duel.cur;
    const cut = Math.min(cur.pressure, Math.max(0, n));
    cur.pressure -= cut;
    cur.cut += cut;
    return cut;
  }
  function applyCutToBase(n) {
    applyCut(n);
  }
  function isHit(c) {
    const cur = duel.cur;
    if (!c || !c.tags || !c.tags.length) return false;
    return c.tags.some((t) => cur.keywords.indexOf(t) >= 0);
  }
  function valueOf(c) {
    const hit = isHit(c) && (c.hitVal != null || c.drawOnHit || c.onHitCut);
    let v = c.val || 0;
    if (hit) {
      if (wActive('hit1')) v = 1;
      else if (c.hitVal != null) v = c.hitVal;
    }
    return { hit: hit, v: v };
  }
  function drawCards(n) {
    const cur = duel.cur;
    let got = 0;
    while (got < n) {
      if (!cur.drawPile.length) {
        if (!cur.discard.length) break;
        cur.drawPile = shuffle(cur.discard.slice());
        cur.discard = [];
      }
      cur.hand.push(cur.drawPile.pop());
      got += 1;
    }
    while (cur.hand.length > 9) cur.discard.push(cur.hand.pop());
    return got;
  }
  function discardRandom(n, why) {
    const cur = duel.cur;
    const names = [];
    for (let k = 0; k < n && cur.hand.length; k++) {
      const i = Math.floor(Math.random() * cur.hand.length);
      const uid = cur.hand.splice(i, 1)[0];
      const d = defOf(uid, S());
      names.push(d ? d.name : '?');
      cur.discard.push(uid);
    }
    if (names.length && why) curFlash(why + '：弃掉「' + names.join('」「') + '」');
    return names.length;
  }
  function actText(a) {
    if (!a) return '（无）';
    if (a.t === 'recheck') return '复核 · 账压 +' + a.v;
    if (a.t === 'seal') return '封口 · 下回合醒 −1';
    if (a.t === 'junk') return '塞纸 · 往弃牌堆塞 1 张「废页」';
    if (a.t === 'steal') return '抽薪 · 随机弃 1 张手牌';
    return '';
  }
  function wordHtml(k) {
    const w = DD.WORDS[k];
    if (!w) return '';
    return '<span class="dn-word" title="' + esc(w.text) + '">词条 · ' + esc(w.name) + '</span>';
  }

  function startRun() {
    const s = S();
    const night = ctx.night;
    const N = ctx.custom || DD.NIGHTS[night];
    if (!N) { notify('这一夜没有对账。'); return; }
    const book = sanitizeBook(s);
    if (book.length < Math.min(12, poolOf(s).length)) { notify('对账簿还没选满 ' + Math.min(12, poolOf(s).length) + ' 张。'); view = 'builder'; render(); return; }
    bonusSeq = 0;
    const soft = !ctx.custom && !!s.duel.soft;
    duel = {
      night: night, title: N.title, sub: N.sub, soft: soft, custom: !!ctx.custom, auditId: ctx.auditId || null, note: ctx.note || null,
      penalized: !ctx.custom && (s.duel.owes || 0) >= 3,
      entries: JSON.parse(JSON.stringify(N.entries)),
      idx: -1, cur: null,
      results: [],
      pairsDone: {}, stats: { hits: 0, pairs: 0, axis: 0, turns: 0 },
      extraCards: [], runRemoved: [],
      gifts: 0, trustMap: {},
      used: {},
      allCut: 0, debtShield: 0,
      nextEntryPlus: 0, nextStartDraw: 0, _pendingCarry: null,
      noCarry: false,
      flags: { noWhiteGold: false, blankCounts: false, grokUsed: false },
      seq: 0,
      summary: null, ticketGained: 0, firstGrade: false
    };
    s.duel.seen = true;
    save();
    view = 'play';
    beginEntry(0);
    render();
  }

  function beginEntry(i) {
    const s = S();
    const e = duel.entries[i];
    duel.idx = i;
    let carryP = 0;
    if (duel._pendingCarry && !duel.noCarry && !duel.soft) carryP = duel._pendingCarry.pressure || 0;
    duel._pendingCarry = null;
    let base = e.pressure + carryP + (duel.nextEntryPlus || 0) + (i === 0 && duel.penalized ? 2 : 0);
    duel.nextEntryPlus = 0;
    if (duel.soft) base = Math.round(e.pressure * 0.7);
    base = Math.max(1, base - (duel.allCut || 0));
    const words = duel.soft ? [] : (e.words || []).slice();
    const cur = {
      e: e, name: e.name, reason: e.reason, keywords: (e.keywords || []).slice(), note: e.note || '', tip: e.tip || '',
      acts: (e.acts || []).slice(),
      words: words, wordOff: false,
      turns: Math.max(2, (e.turns || 3) - (words.indexOf('turnsMinus') >= 0 ? 1 : 0)),
      basePressure: base, pressure: base, cut: 0, pz: 0,
      turn: 1, awake: 2, nextAwake: 0, drawNext: 0,
      shield: 0, hits: 0,
      drawPile: [], discard: [], hand: [], entryExhaust: [], playedThisTurn: [], log: [],
      axisDone: false, goldThisTurn: {}, kmUsed: false,
      flash: []
    };
    duel.cur = cur;
    // 牌堆：簿 + 本场彩头 − 归档已用
    const book = sanitizeBook(s).concat(duel.extraCards || []);
    let pile = book.filter((u) => duel.runRemoved.indexOf(u) < 0);
    cur.drawPile = shuffle(pile);
    cur.discard = [];
    cur.hand = [];
    drawCards(4 + (duel.nextStartDraw || 0));
    duel.nextStartDraw = 0;
  }

  function noWGBlock() {
    if (!duel || !duel.flags.noWhiteGold) return false;
    const at = duel.flags.clAt;
    if (at && at.e === duel.idx && at.t === duel.cur.turn) return false;
    return true;
  }
  function canPlay(uid) {
    if (!duel || !duel.cur || view !== 'play') return { ok: false, why: '' };
    const cur = duel.cur;
    const c = defOf(uid, S());
    if (!c) return { ok: false, why: '' };
    if (cur.hand.indexOf(uid) < 0) return { ok: false, why: '' };
    if (cur.pz >= cur.pressure) return { ok: false, why: '已经够了，点「驳回」' };
    if (c.cost > cur.awake) return { ok: false, why: '醒不够' };
    if (c.kind === 'white' && wActive('noWhite')) return { ok: false, why: '词条「白牌无效」：本条不能出白牌' };
    if ((c.kind === 'white' || c.kind === 'gold') && noWGBlock()) return { ok: false, why: '退稿信代价：从下一页起今夜不能再出白牌 / 金' };
    if (c.instant === 'deliver' && wActive('noDeliver')) return { ok: false, why: '词条「不吃送」：本条不能出「送」' };
    if (c.special) {
      const sp = c.special;
      if (sp === 'km' && cur.kmUsed) return { ok: false, why: '「长夜一页」每回合限一次' };
      if (sp !== 'ds' && duel.used[sp]) return { ok: false, why: '今夜已经用过「' + c.name + '」' };
    }
    return { ok: true, why: '' };
  }

  function flash(msg) { curFlash(msg); }

  function flipPrev(from, to) {
    const i = findPrev(from);
    if (i < 0) return false;
    const r = duel.results[i];
    r.kind = to;
    r.flipped = (r.flipped || []).concat([from + '→' + to]);
    if (to === 'clear') r.note = '翻案 · 改为「驳回」。';
    else if (to === 'blank') r.note = '留白 · 不扣、不算驳回。';
    else if (to === 'post') { r.note = '接住 · 改为「挂账」，先记欠账。'; r.debtForgiven = false; }
    curFlash('翻案 · ' + r.name + '：' + kindLabel(from) + ' → ' + kindLabel(to));
    return true;
  }

  function applySpecial(c, cur) {
    switch (c.special) {
      case 'ds': {
        applyCut(4);
        if (cur.pz >= cur.pressure) curFlash('三勺米 · 吃饱了：这一条驳得干脆');
        break;
      }
      case 'cl': {
        applyCut(cur.pressure);
        duel.used.cl = true;
        duel.flags.noWhiteGold = true;
        duel.flags.clAt = { e: duel.idx, t: cur.turn };
        curFlash('退稿信 · 本条账压视为 0；从下一页起今夜不能再出白牌 / 金');
        break;
      }
      case 'gpt': {
        if (!flipPrev('writeoff', 'post')) { applyCut(2); curFlash('接住 · 没有可捞的核销：账压 −2'); }
        duel.used.gpt = true;
        break;
      }
      case 'grok': {
        applyCut(4);
        cur.wordOff = true;
        duel.noCarry = true;
        duel.used.grok = true;
        duel.flags.grokUsed = true;
        curFlash('黑市通道 · 账压 −4；词条失效、后账无效');
        break;
      }
      case 'gm': {
        applyCut(4);
        duel.nextEntryPlus = (duel.nextEntryPlus || 0) + 2;
        duel.used.gm = true;
        curFlash('换位 · 账压 −4；下一条账压 +2');
        break;
      }
      case 'glm': {
        if (!flipPrev('post', 'clear')) { applyCut(2); drawCards(1); curFlash('边注 · 没有可翻的挂账：账压 −2，抽 1 张'); }
        duel.used.glm = true;
        break;
      }
      case 'qw': {
        applyCut(cur.pressure);
        drawCards(1);
        duel.used.qw = true;
        curFlash('最后一问 · 本条直接驳回，并抽 1 张');
        break;
      }
      case 'km': {
        cur.awake += 1;
        drawCards(1);
        cur.kmUsed = true;
        break;
      }
      case 'wx': {
        if (!flipPrev('writeoff', 'blank')) { applyCut(2); drawCards(1); curFlash('批注 · 没有可改的核销：账压 −2，抽 1 张'); }
        duel.used.wx = true;
        break;
      }
      case 'db': {
        if (!flipPrev('writeoff', 'clear')) { applyCut(2); curFlash('长寿面 · 没有可捞的核销：账压 −2'); }
        duel.used.db = true;
        break;
      }
    }
  }

  function triggerAxis(axis) {
    const cur = duel.cur, A = DD.AXIS[axis];
    if (!A) return;
    cur.axisDone = true;
    duel.stats.axis += 1;
    if (A.cut) applyCut(A.cut);
    if (A.draw) drawCards(A.draw);
    if (A.disableWord) { cur.wordOff = true; curFlash(A.name + ' · ' + A.text + '（词条失效）'); }
    else if (A.debtShield) { duel.debtShield += A.debtShield; curFlash(A.name + ' · ' + A.text); }
    else curFlash(A.name + ' · ' + A.text);
  }

  function addTrust(id, n) {
    duel.trustMap[id] = (duel.trustMap[id] || 0) + n;
  }
  function applyPair(p) {
    const cur = duel.cur;
    switch (p.id) {
      case 'ds|db': applyCut(cur.pressure); duel.gifts += 2; addTrust('deepseek', 1); addTrust('doubao', 1); break;
      case 'ds|gpt': drawCards(2); cur.drawNext += 2; break;
      case 'cl|wx': drawCards(1); duel.flags.blankCounts = true; break;
      case 'gpt|grok': cur.wordOff = true; applyCut(2); duel.noCarry = true; break;
      case 'gm|km': cur.awake += 1; drawCards(1); break;
      case 'glm|km': applyCut(1); duel.allCut = (duel.allCut || 0) + 1; break;
      case 'qw|db': {
        const ok = flipPrev('writeoff', 'blank');
        if (!ok) applyCut(2);
        drawCards(1);
        addTrust('qwen', 1); addTrust('doubao', 1);
        break;
      }
      case 'wx|*': applyCut(3); cur.nextAwake += 1; break;
    }
    curFlash(p.name + ' · ' + p.text);
  }
  function checkPairs(c, cur) {
    if (c.kind !== 'gold' || !c.owner) return;
    if (wActive('noPair')) return;
    const owners = Object.keys(cur.goldThisTurn);
    DD.PAIRS.forEach((p) => {
      if (duel.pairsDone[p.id]) return;
      let ok;
      if (p.b === '*') ok = owners.indexOf(p.a) >= 0 && owners.length >= 2;
      else ok = owners.indexOf(p.a) >= 0 && owners.indexOf(p.b) >= 0;
      if (!ok) return;
      duel.pairsDone[p.id] = true;
      duel.stats.pairs += 1;
      applyPair(p);
    });
  }

  function playCard(uid) {
    if (!duel || view !== 'play') return;
    const chk = canPlay(uid);
    if (!chk.ok) { if (chk.why) { flash(chk.why); render(); } return; }
    const s = S();
    const cur = duel.cur;
    const c = defOf(uid, s);
    cur.hand.splice(cur.hand.indexOf(uid), 1);
    cur.awake -= c.cost;
    cur.playedThisTurn.push(uid);
    cur.log.push(c.name);
    if (c.kind === 'gold' && c.owner) cur.goldThisTurn[c.owner] = true;

    if (c.instant === 'deliver') {
      duel.gifts += 1;
      finishEntry('deliver');
      return;
    }
    if (c.special) {
      applySpecial(c, cur);
    } else {
      const hv = valueOf(c);
      cur.pz += hv.v;
      if (hv.hit) { cur.hits += 1; duel.stats.hits += 1; }
      if (hv.hit && c.drawOnHit) drawCards(c.drawOnHit);
      if (c.draw) drawCards(c.draw);
      if (hv.hit && c.onHitCut) applyCut(c.onHitCut);
      if (c.cut) applyCut(c.cut);
      if (c.shield) cur.shield += c.shield;
      if (c.gainAwake) cur.awake += c.gainAwake;
    }
    // 轴势：同回合第 2 张同轴
    const axis = c.axis || '';
    if (axis && !cur.axisDone) {
      const prev = cur.playedThisTurn.slice(0, -1).filter((u) => {
        const d = defOf(u, s);
        return d && d.axis === axis;
      }).length;
      if (prev >= 1) triggerAxis(axis);
    }
    checkPairs(c, cur);
    // 去向
    if (c.exhaustEntry) cur.entryExhaust.push(uid);
    else if (c.onceScene) duel.runRemoved.push(uid);
    else if (c.cycle) { cur.drawPile.push(uid); shuffle(cur.drawPile); }
    else cur.discard.push(uid);
    render();
  }

  function applyAct(a, cur) {
    if (!a) return;
    if (a.t === 'recheck') { cur.pressure += a.v; cur.basePressure += a.v; curFlash('收尾 · 复核：账压 +' + a.v); }
    else if (a.t === 'seal') { cur.nextAwake -= 1; curFlash('收尾 · 封口：下回合醒 −1'); }
    else if (a.t === 'junk') { duel.seq += 1; cur.discard.push('junk:' + duel.seq); curFlash('收尾 · 塞纸：弃牌堆多了 1 张「废页」'); }
    else if (a.t === 'steal') { discardRandom(1, '收尾 · 抽薪'); }
  }
  function nextActOf(cur) { return cur.acts.length ? cur.acts[(cur.turn - 1) % cur.acts.length] : null; }

  function endTurn() {
    if (!duel || view !== 'play') return;
    const cur = duel.cur;
    if (cur.pz >= cur.pressure) { finishEntry('clear'); return; }
    if (cur.turn >= cur.turns) { finishEntry('writeoff'); return; }
    if (cur.shield > 0) {
      cur.shield -= 1;
      curFlash('藏住了 · 抵消收尾行动（' + actText(nextActOf(cur)) + '）');
    } else {
      if (wActive('recheck1')) { cur.pressure += 1; cur.basePressure += 1; curFlash('词条「追账 +1」：账压 +1'); }
      applyAct(nextActOf(cur), cur);
    }
    if (wActive('discard1')) discardRandom(1, '词条「每回合弃 1 张」');
    cur.turn += 1;
    cur.awake = Math.max(0, 2 + (cur.nextAwake || 0));
    cur.nextAwake = 0;
    cur.kmUsed = false;
    cur.axisDone = false;
    cur.goldThisTurn = {};
    cur.playedThisTurn = [];
    const drawN = 2 + (cur.drawNext || 0);
    cur.drawNext = 0;
    drawCards(drawN);
    render();
  }

  function doHold() {
    if (!duel || view !== 'play') return;
    const cur = duel.cur;
    if (cur.pz >= cur.pressure) { finishEntry('clear'); return; }
    if (wActive('noHold')) { flash('词条「不能挂账」：本条只能驳回或核销'); render(); return; }
    finishEntry('post');
  }

  function finishEntry(kind) {
    const cur = duel.cur, e = cur.e;
    let debtForgiven = false;
    if (kind === 'post' && duel.debtShield > 0) { duel.debtShield -= 1; debtForgiven = true; }
    const r = {
      kind: kind, name: cur.name, pz: cur.pz, pressure: cur.pressure, turns: cur.turn, limit: cur.turns,
      hits: cur.hits, log: cur.log.slice(), debtForgiven: debtForgiven, flipped: [], words: cur.words.slice(),
      ok: e.ok || '', bad: e.bad || '', writeoff: e.writeoff || e.bad || '', note: ''
    };
    duel.results.push(r);
    duel.stats.turns += cur.turn;
    if (kind !== 'clear' && e.carry && !duel.noCarry && !cur.wordOff && !duel.soft) duel._pendingCarry = e.carry;
    if (kind === 'post' && debtForgiven) r.note = '藏住了 · 这一笔不计欠账。';
    pending = r;
    view = 'result';
    render();
  }

  function gotoNext() {
    if (!duel) return;
    pending = null;
    if (duel.idx + 1 < duel.entries.length) {
      rewardOpts = shuffle(DD.BONUS_KEYS.slice()).slice(0, 3);
      view = 'reward';
      render();
    } else {
      finishRun();
    }
  }
  function chooseReward(key) {
    if (!duel) return;
    if (key) {
      bonusSeq += 1;
      duel.extraCards.push('bn:' + key + ':' + bonusSeq);
    } else {
      duel.nextStartDraw = (duel.nextStartDraw || 0) + 1;
    }
    rewardOpts = null;
    beginEntry(duel.idx + 1);
    view = 'play';
    render();
  }

  function countKinds() {
    const c = { clear: 0, hang: 0, deliver: 0, writeoff: 0, blank: 0 };
    duel.results.forEach((r) => { if (r.kind === 'post') c.hang += 1; else if (c[r.kind] != null) c[r.kind] += 1; });
    return c;
  }
  function resultStr() {
    const c = countKinds(), n = duel.results.length;
    let s = '驳回 ' + c.clear + '/' + n + ' · 挂账 ' + c.hang + ' · 核销 ' + c.writeoff;
    if (c.deliver) s += ' · 已交付 ' + c.deliver;
    if (c.blank) s += ' · 留白 ' + c.blank;
    return s;
  }
  function computeGrade() {
    const res = duel.results;
    const blankOk = !!duel.flags.blankCounts;
    const clearAll = res.length > 0 && res.every((r) => r.kind === 'clear' || (r.kind === 'blank' && blankOk));
    const fast = res.every((r) => r.kind === 'clear' && r.turns <= Math.max(1, r.limit - 1));
    const skill = duel.stats.hits >= 2 && (duel.stats.pairs + duel.stats.axis) >= 2;
    const noLoss = res.every((r) => r.kind !== 'deliver' && !(r.kind === 'blank' && !blankOk));
    const score = [clearAll, fast, skill, noLoss].filter(Boolean).length;
    let grade = score === 4 ? 'S' : score === 3 ? 'A' : score === 2 ? 'B' : 'C';
    let downgraded = false;
    if (!duel.soft && duel.penalized && grade !== 'C') {
      grade = grade === 'S' ? 'A' : grade === 'A' ? 'B' : 'C';
      downgraded = true;
    }
    return { dims: { clearAll: clearAll, fast: fast, skill: skill, noLoss: noLoss }, score: score, grade: duel.soft ? '—' : grade, downgraded: downgraded };
  }
  function ironInfo(s) {
    const g = (s.duel && s.duel.grades) || {};
    const nights = [7, 14, 21, 27];
    const done = nights.filter((n) => g[n]).length;
    const allS = nights.every((n) => g[n] === 'S');
    const allA = nights.every((n) => g[n] === 'S' || g[n] === 'A');
    const label = allS ? '铁账' : (done >= 4 ? (allA ? '平账' : '欠账') : (done ? '待评（' + done + '/4）' : '未评'));
    return { done: done, allS: allS, allA: allA, label: label, grades: nights.map((n) => g[n] || '—') };
  }
  function finishRun() {
    const s = S();
    duel.summary = computeGrade();
    duel.counts = countKinds();
    if (!duel.soft && !duel.custom) {
      const d = ensureDuel();
      if (!d.grades[duel.night]) {
        duel.firstGrade = true;
        d.grades[duel.night] = duel.summary.grade;
        if (duel.summary.grade === 'S' || duel.summary.grade === 'A') {
          d.tickets = (d.tickets || 0) + 1;
          duel.ticketGained = 1;
        }
      }
      let owes = d.owes || 0;
      if (duel.penalized) owes = Math.max(0, owes - 3);
      owes += duel.results.filter((r) => r.kind === 'post' && !r.debtForgiven).length;
      d.owes = owes;
      save();
    }
    duel.iron = duel.custom ? null : ironInfo(s);
    view = 'summary';
    render();
  }

  function buildResult() {
    const c = duel.counts || countKinds();
    return {
      clear: c.clear, hang: c.hang, deliver: c.deliver, writeoff: c.writeoff, blank: c.blank,
      total: duel.results.length, result: resultStr(),
      banner: duel.stats.pairs, axis: duel.stats.axis, hits: duel.stats.hits,
      grade: duel.soft ? '' : duel.summary.grade, turns: duel.stats.turns, soft: duel.soft,
      ticket: !!duel.ticketGained, gifts: duel.gifts, trust: duel.trustMap,
      penalized: duel.penalized, grok: !!duel.flags.grokUsed,
      dims: duel.summary.dims, downgraded: duel.summary.downgraded,
      custom: !!duel.custom, auditId: duel.auditId || null,
      details: duel.results.map((r) => ({ name: r.name, kind: r.kind, turns: r.turns, limit: r.limit || r.turns }))
    };
  }

  /* =========================================================
     渲染：通用
     ========================================================= */
  function kindTag(c) {
    return c.kind === 'gold' ? '金' : c.kind === 'blue' ? '蓝' : c.kind === 'bonus' ? '彩' : c.kind === 'junk' ? '废' : '白';
  }
  function fxText(c, hv) {
    if (c.instant === 'deliver') return '已交付 · 立即翻页 · 口粮 +1';
    if (c.special) {
      const map = {
        ds: '账压 −4', cl: '账压视为 0 · 直接驳回', gpt: '核销 → 挂账（无则账压 −2）', grok: '账压 −4 · 词条失效 · 后账无效',
        gm: '账压 −4 · 下一条账压 +2', glm: '挂账 → 驳回（无则账压 −2 抽 1）', qw: '本条直接驳回 · 抽 1 张',
        km: '醒 +1 · 抽 1 张', wx: '核销 → 留白（无则账压 −2 抽 1）', db: '核销 → 驳回（无则账压 −2）'
      };
      return map[c.special] || '';
    }
    const parts = [];
    if (hv) {
      if (hv.hit && wActive('hit1')) parts.push('对题只 +1（词条）');
      else parts.push(hv.hit ? '对题 +' + hv.v : '证言 +' + hv.v);
    }
    if (hv && hv.hit && c.drawOnHit) parts.push('抽 ' + c.drawOnHit + ' 张');
    if (c.draw) parts.push('抽 ' + c.draw + ' 张');
    if (c.cut) parts.push('账压 −' + c.cut);
    if (c.onHitCut) parts.push('对题再削 ' + c.onHitCut);
    if (c.shield) parts.push('藏 +' + c.shield);
    if (c.gainAwake) parts.push('醒 +' + c.gainAwake);
    if (c.cycle) parts.push('洗回牌堆');
    if (c.onceScene) parts.push('每场一次');
    if (c.exhaustEntry) parts.push('本条移出');
    if (c.axis && c.axis !== 'song') parts.push('同回合 2 张 → 轴势');
    return parts.join(' · ');
  }
  function tagsLine(c) {
    if (!c.tags || !c.tags.length) return '';
    return '对题：' + c.tags.join(' / ');
  }
  function cardHtml(c, o) {
    o = o || {};
    const hv = o.inPlay ? valueOf(c) : null;
    const hit = !!hv && hv.hit;
    const weak = hit && wActive('hit1');
    const cls = ['dnc', c.kind || 'white'];
    if (hit && !weak) cls.push('hit');
    if (c.up) cls.push('up');
    if (o.playable === false) cls.push('no');
    if (o.playable === true) cls.push('playable');
    if (o.mini) cls.push('mini');
    const tag = o.tag || 'div';
    const costTxt = c.cost === 0 ? '不耗醒' : '耗 ' + c.cost + ' 醒';
    const fx = fxText(c, hv);
    return '<' + tag + ' class="' + cls.join(' ') + '"' + (o.attrs || '') + (o.disabled ? ' disabled' : '') + '>' +
      '<div class="kind"><span>' + esc(c.kindLabel || '') + '</span><i>' + esc(costTxt) + '</i></div>' +
      '<div class="nm">' + esc(c.name) + (c.up ? '<em>墨印</em>' : '') + '</div>' +
      '<div class="sub">' + esc(c.sub || '') + '</div>' +
      (o.mini ? '' : '<p class="tx">' + esc(c.text || '') + '</p>') +
      (fx ? '<div class="dnc-fx">' + esc(fx) + '</div>' : '') +
      '</' + tag + '>';
  }
  function topBar(opts) {
    opts = opts || {};
    let dots = '';
    if (duel) {
      dots = '<div class="dn-dots">' + duel.entries.map((e, i) => {
        const r = duel.results[i];
        let cls = '';
        if (r) cls = r.kind === 'clear' ? 'ok' : 'bad';
        else if (i === duel.idx && view === 'play') cls = 'on';
        return '<span class="dot ' + cls + '" title="第 ' + (i + 1) + ' 条">' + (i + 1) + '</span>';
      }).join('') + '</div>';
    }
    return '<div class="tw-duel-top dn-top">' +
      '<b>' + esc(opts.title || (duel ? duel.title : '对账簿')) + '</b>' +
      (opts.sub ? '<span class="dn-sub">' + esc(opts.sub) + '</span>' : '') +
      dots + '<span class="grow"></span>' +
      (opts.right || '') +
      '</div>';
  }

  /* =========================================================
     渲染：组簿
     ========================================================= */
  function builderRow(uid, inBook) {
    const s = S();
    const c = defOf(uid, s);
    if (!c) return '';
    const d = ensureDuel();
    const tickets = d.tickets || 0;
    const up = !!c.up;
    const removable = inBook || poolOf(s).indexOf(uid) >= 0;
    let acts = '';
    if (inBook) {
      acts += '<button class="dn-btn" type="button" data-dn-del="' + esc(uid) + '">取出</button>';
    } else {
      acts += '<button class="dn-btn gold" type="button" data-dn-add="' + esc(uid) + '">装入</button>';
    }
    if (canUp(c) || up) {
      if (up) acts += '<span class="dn-btn done">已装订</span>';
      else acts += '<button class="dn-btn" type="button" data-dn-up="' + esc(uid) + '"' + (tickets > 0 ? '' : ' disabled title="没有装订票（初通 S / A 评可得）"') + '>装订 · 1 票</button>';
    }
    if (confirmRm === uid) {
      acts += '<button class="dn-btn red" type="button" data-dn-rm="' + esc(uid) + '">确认撕页 · 1 票</button>';
      acts += '<button class="dn-btn" type="button" data-dn-rmcancel="1">算了</button>';
    } else {
      acts += '<button class="dn-btn" type="button" data-dn-rm="' + esc(uid) + '"' + (tickets > 0 ? '' : ' disabled title="没有装订票"' ) + '>撕页</button>';
    }
    return '<div class="dn-brow" data-brow="' + esc(uid) + '">' +
      cardHtml(c, { mini: true }) +
      '<div class="dn-bacts">' + acts + '</div>' +
      '</div>';
  }
  function renderBuilder() {
    const s = S();
    const d = ensureDuel();
    const book = sanitizeBook(s);
    const pool = poolOf(s);
    const c = countsOfBook(book);
    const target = Math.min(12, pool.length);
    const isStart = builderMode === 'start';
    const night = ctx && ctx.night;
    const isCustom = !!(ctx && ctx.custom);
    const N = (ctx && ctx.custom) || (night ? DD.NIGHTS[night] : null);
    const title = isStart && N ? N.title : '对账簿 · 组簿';
    const sub = isStart && N ? N.sub : '金 ≤4 · 蓝 ≤6 · 白 ≥2 · 共 12 张';
    const right = isStart
      ? (isCustom ? '<button class="tw-pill ghost" type="button" data-dn-abort="1">退出周审计</button>' : '<span class="dn-chip">装订票 <b>' + d.tickets + '</b></span><button class="tw-pill ghost" type="button" data-dn-abort="1">先回柜台</button>')
      : '<span class="dn-chip">装订票 <b>' + d.tickets + '</b></span><button class="tw-pill ghost" type="button" data-dn-builder-close="1">合上</button>';

    const poolRest = pool.filter((u) => book.indexOf(u) < 0);
    const group = (titleG, keys) => {
      const list = poolRest.filter((u) => keys.indexOf(kindOfUid(u)) >= 0);
      if (!list.length) return '';
      return '<div class="dn-bgroup"><h5>' + titleG + '<small>' + list.length + ' 张</small></h5>' + list.map((u) => builderRow(u, false)).join('') + '</div>';
    };
    const bookHtml = book.length
      ? book.map((u) => inBookRow(u)).join('')
      : '<p class="dim dn-empty">对账簿是空的。从右边牌池选 12 张，或点「推荐组簿」。</p>';
    function inBookRow(uid) {
      return builderRow(uid, true);
    }
    let foot;
    if (isStart) {
      const soft = !!d.soft;
      const ready = book.length >= target;
      foot = '<div class="dn-bbar">' +
        '<button class="tw-btn ghost" type="button" data-dn-reco="1">推荐组簿</button>' +
        (isCustom ? '' : '<button class="tw-btn ' + (soft ? 'red' : 'ghost') + ' dn-soft' + (soft ? ' on' : '') + '" type="button" data-dn-soft="1" title="账压 −30%、去词条，但不计成绩、不得装订票">软账本：' + (soft ? '开（不计成绩）' : '关') + '</button>') +
        '<span class="grow"></span>' +
        '<button class="tw-btn gold" type="button" data-dn-start="1"' + (ready ? '' : ' disabled') + '>' + (ready ? (isCustom ? '开始周审计 →' : '开始第 ' + night + ' 夜 · 夜巡对账 →') : '还差 ' + (target - book.length) + ' 张') + '</button>' +
        '</div>';
    } else {
      foot = '<div class="dn-bbar"><span class="dn-foot-note">装订票来自每场初通的 S / A 评。四场全 S = 铁账。</span><span class="grow"></span><button class="tw-btn" type="button" data-dn-builder-close="1">合上对账簿</button></div>';
    }
    const openRules = !d.seen && isStart && (window.innerWidth || 1000) > 720;
    rootEl.innerHTML = '<div class="dn-wrap">' + topBar({ title: title, sub: sub, right: right }) +
      '<div class="dn-body dn-builder">' +
      '<div class="dn-bcol dn-bcol-book">' +
      '<h4>对账簿 <span class="dn-book-n">' + book.length + ' / ' + target + '</span><small>金 ' + c.gold + '/4 · 蓝 ' + c.blue + '/6 · 白 ' + c.white + '（至少 2）</small></h4>' +
      '<div class="dn-blist">' + bookHtml + '</div>' +
      '</div>' +
      '<div class="dn-bcol dn-bcol-pool">' +
      '<h4>牌池 <span class="dn-book-n">' + pool.length + ' 张</span><small>失物归置 / 记得 ≥3 / 残页旗标决定牌池</small></h4>' +
      '<div class="dn-bpool">' +
      group('底牌 · 金（记得 ≥3）', ['gold']) +
      group('证物 · 蓝（失物与残页）', ['blue']) +
      group('立场 · 白（基础牌）', ['white']) +
      (poolRest.length ? '' : '<p class="dim dn-empty">牌池里的牌都已经装进对账簿了。</p>') +
      '</div></div></div>' +
      '<details class="dn-rules"' + (openRules ? ' open' : '') + '><summary>规则速览 · 怎么打</summary><ul>' + DD.RULES.map((x) => '<li>' + x + '</li>').join('') + '</ul></details>' +
      foot + '</div>';
  }

  /* =========================================================
     渲染：对账（play）
     ========================================================= */
  function entryBlock() {
    const cur = duel.cur;
    const target = cur.pressure;
    const cleared = cur.pz >= target;
    const meterW = target <= 0 ? 100 : Math.min(100, Math.round((cur.pz / target) * 100));
    const mods = [];
    if (cur.hits) mods.push('<span class="tw-mod">对题 ×' + cur.hits + '</span>');
    if (cur.axisDone) mods.push('<span class="tw-mod gold">本回合已触发轴势</span>');
    DD.PAIRS.forEach((p) => { if (duel.pairsDone[p.id]) mods.push('<span class="tw-mod gold">' + esc(p.name) + '</span>'); });
    if (cur.wordOff && cur.words.length) mods.push('<span class="tw-mod warn">词条已失效</span>');
    if (cur.shield) mods.push('<span class="tw-mod">藏 ×' + cur.shield + '</span>');
    if (duel.soft) mods.push('<span class="tw-mod warn">软账本 · 不计成绩</span>');
    if (duel.penalized) mods.push('<span class="tw-mod warn">欠账惩罚 · 首条 +2 / 降 1 档</span>');
    if (!mods.length) mods.push('<span class="tw-mod" style="opacity:.55">还没出牌</span>');
    const na = nextActOf(cur);
    const intent = cur.shield > 0
      ? '<span class="dn-shield">藏 ×' + cur.shield + ' · 会抵消下一次收尾行动</span>'
      : '<b>' + esc(actText(na)) + '</b>';
    return '<div class="tw-entry dn-entry">' +
      '<div>' +
      '<div class="ek">待核销条目 · 第 ' + (duel.idx + 1) + ' / ' + duel.entries.length + ' 条 · 期限 第 ' + cur.turn + ' / ' + cur.turns + ' 回合</div>' +
      '<h3>' + esc(cur.name) + '</h3>' +
      '<div class="reason">核销理由 <b>' + esc(cur.reason) + '</b>' + (cur.words.length ? '<span class="dn-words">' + cur.words.map(wordHtml).join('') + '</span>' : '') + '</div>' +
      '<p class="enote">' + esc(cur.note) + '</p>' +
      '<div class="dn-intent">收尾预告：' + intent + '</div>' +
      (cur.e.carry && !duel.noCarry && !duel.soft ? '<div class="dn-carry">后账：未驳回 → ' + esc('下一条账压 +' + (cur.e.carry.pressure || 0)) + '</div>' : '') +
      '</div>' +
      '<div class="eside">' +
      '<div class="pz"><span>账压</span><b>' + target + '</b>' + (cur.cut ? '<i>（' + cur.basePressure + ' − ' + cur.cut + '）</i>' : '') + '</div>' +
      '<div class="vs">证言 <b>' + cur.pz + '</b> <span>/ 需要 ' + target + '</span></div>' +
      '<div class="tw-meter' + (cleared ? ' full' : '') + '"><i style="width:' + meterW + '%"></i></div>' +
      '<div class="mods">' + mods.join('') + '</div>' +
      '</div></div>';
  }
  function renderPlay() {
    const s = S();
    const cur = duel.cur;
    const cleared = cur.pz >= cur.pressure;
    let hint = cur.tip;
    if (cleared) hint = '证言够了！点「驳回 · 翻下一页」。';
    else if (cur.awake <= 0) hint = cur.turn >= cur.turns ? '这是最后一回合，醒也用完了。点「结束回合」会核销——也可以「记我账上」。' : '醒用完了。点「结束回合」，看收尾行动。';
    else if (cur.turn >= cur.turns) hint = '这是最后一回合。驳回不了就只能核销；不想核销可「记我账上」。';
    if (wActive('noHold') && cur.turn >= cur.turns && !cleared) hint = '最后一回合，且词条禁止挂账——只能凑够证言驳回！';

    const awakeSel = Math.max(2, cur.awake);
    let awakeDots = '';
    for (let i = 0; i < awakeSel; i++) awakeDots += '<span class="' + (i < cur.awake ? 'on' : '') + '"></span>';
    const hand = cur.hand.map((uid) => {
      const c = defOf(uid, s);
      if (!c) return '';
      const chk = canPlay(uid);
      return cardHtml(c, { tag: 'button', inPlay: true, attrs: ' data-dn-card="' + esc(uid) + '" title="' + esc(chk.ok ? '打出「' + c.name + '」' : chk.why) + '"', disabled: !chk.ok, playable: chk.ok });
    }).join('');
    const flash = cur.flash.length ? '<div class="dn-flash">' + cur.flash.map((m) => '<span>' + esc(m) + '</span>').join('') + '</div>' : '';
    const endLabel = cleared ? '驳回 · 翻下一页' : (cur.turn >= cur.turns ? (cur.awake > 0 && cur.pz < cur.pressure ? '结束回合 · 期限到 → 核销' : '结束回合 → 核销') : '结束回合 · 合上这一页');
    const endCls = cleared ? 'gold' : '';
    const holdDisabled = wActive('noHold');
    const right = duel.custom ? '<button class="tw-pill ghost" type="button" data-dn-abortplay="1">退出审计</button>' : '<span class="dn-chip">装订票 <b>' + ((s.duel && s.duel.tickets) || 0) + '</b></span><button class="tw-pill ghost" type="button" data-dn-abortplay="1">退出对账</button>';
    rootEl.innerHTML = '<div class="dn-wrap">' +
      topBar({ right: right }) +
      '<div class="tw-duel-body dn-body">' +
      entryBlock() +
      '<div class="dn-mid">' +
      '<div class="tw-awake"><em>醒</em>' + awakeDots + '<span class="dn-awake-n">' + cur.awake + '</span></div>' +
      '<div class="dn-piles">回合 <b>' + cur.turn + ' / ' + cur.turns + '</b> · 抽牌堆 <b>' + cur.drawPile.length + '</b> · 弃牌堆 <b>' + cur.discard.length + '</b>' + (cur.drawNext ? ' · 下回合多摸 <b>' + cur.drawNext + '</b>' : '') + (cur.nextAwake ? ' · 下回合醒 <b>' + Math.max(0, 2 + cur.nextAwake) + '</b>' : '') + '</div>' +
      '<div class="dn-log">已出牌：' + escc(cur.log.length ? cur.log.join('、') : '（还没出牌）') + '</div>' +
      '</div>' +
      '<div class="dn-hint">' + esc(hint) + '</div>' + flash +
      '<div class="tw-hand dn-hand">' + (hand || '<div class="dn-nohand">没有手牌了。</div>') + '</div>' +
      '<div class="dn-actions">' +
      '<button class="tw-btn ' + endCls + '" type="button" id="dnEndTurn" data-dn-endturn="1">' + endLabel + '</button>' +
      (!cleared ? '<button class="tw-btn ghost" type="button" data-dn-hold="1"' + (holdDisabled ? ' disabled title="词条：本条不能挂账"' : '') + '>先记我账上（挂账）</button>' : '') +
      '</div>' +
      '</div></div>';
    function escc(x) { return esc(x); }
  }

  /* =========================================================
     渲染：单条结算 / 翻页彩头 / 本场总结
     ========================================================= */
  function renderResult() {
    const r = pending;
    if (!r) { view = 'play'; render(); return; }
    const label = kindLabel(r.kind);
    const line = r.kind === 'clear' ? r.ok
      : r.kind === 'deliver' ? '「送」—— 你签收了这一条。它被记为「已交付」：不算驳回，也不挂账。口粮 +1。'
        : r.kind === 'post' ? (r.debtForgiven ? '「藏」—— 先记着，这一笔不算欠账。' : (r.bad || '……先记欠账。'))
          : r.kind === 'blank' ? '「批注」—— 它被留白了：不扣、不算驳回，账本上留一页空白。'
            : (r.writeoff || r.bad || '……期限到，核销。');
    const last = duel.idx + 1 >= duel.entries.length;
    const extras = [];
    if (r.hits) extras.push('对题 ×' + r.hits);
    const curNames = duel.cur ? duel.cur.flash.slice(-3) : [];
    rootEl.innerHTML = '<div class="dn-wrap">' + topBar() +
      '<div class="dn-ov"><div class="tw-duel-panel dn-panel">' +
      '<div class="tw-kicker">第 ' + (duel.idx + 1) + ' / ' + duel.entries.length + ' 条 · ' + esc(r.name) + '</div>' +
      '<div class="tw-stampbig ' + r.kind + '">' + label + '</div>' +
      '<p style="text-align:center">' + esc(line) + '</p>' +
      '<p class="dim" style="text-align:center">证言 ' + r.pz + ' / 账压 ' + r.pressure + ' · 第 ' + r.turns + ' / ' + r.limit + ' 回合' + (r.note ? ' · ' + esc(r.note) : '') + '</p>' +
      '<div class="tw-result-log">本轮出牌：' + esc(r.log.join('、') || '—') + (extras.length ? ' · ' + esc(extras.join(' · ')) : '') +
      (curNames.length ? '<br>' + curNames.map((x) => esc(x)).join('<br>') : '') + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ' + (last ? '' : 'gold') + '" type="button" data-dn-next="1">' +
      (last ? '合上这一页 · 本场结算 →' : '翻下一页 · 选一张彩头 →') + '</button></div>' +
      '</div></div></div>';
  }
  function renderReward() {
    const s = S();
    const cards = (rewardOpts || []).map((k, i) => {
      const c = defOf('bn:' + k + ':0', s);
      c.uid = '';
      return '<button class="dn-reward-card" type="button" data-dn-reward="' + esc(k) + '">' + cardHtml(c, { tag: 'div', playable: true }) + '</button>';
    }).join('');
    rootEl.innerHTML = '<div class="dn-wrap">' + topBar() +
      '<div class="dn-ov"><div class="tw-duel-panel dn-panel dn-reward-panel">' +
      '<div class="tw-kicker">翻页彩头 · 第 ' + (duel.idx + 1) + ' / ' + duel.entries.length + ' 条已过</div>' +
      '<h3>下一页之前，挑一张彩头带上</h3>' +
      '<p class="dim">彩头只在本场夜巡里生效，打进弃牌堆跟着你走完今夜。也可以不要，换下一条起手多摸 1 张。</p>' +
      '<div class="dn-reward-grid">' + cards + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-dn-skipreward="1">都不要（下一条起手 +1 张）</button></div>' +
      '</div></div></div>';
  }
  function renderSummary() {
    const s = S();
    const sum = duel.summary || computeGrade();
    const d = sum.dims;
    const counts = duel.counts || countKinds();
    const dimRows = [
      ['驳回率', d.clearAll, counts.clear + ' 条驳回' + (counts.hang || counts.writeoff || counts.deliver || counts.blank ? ' · 挂账 ' + counts.hang + ' · 核销 ' + counts.writeoff + (counts.deliver ? ' · 已交付 ' + counts.deliver : '') + (counts.blank ? ' · 留白 ' + counts.blank : '') : ' · 全部驳回')],
      ['速核', d.fast, '每条都在「期限 −1」回合内驳回'],
      ['技巧', d.skill, '对题 ≥2 次（' + duel.stats.hits + '）· 合议/轴势 ≥2 次（' + duel.stats.pairs + ' + ' + duel.stats.axis + '）'],
      ['无损', d.noLoss, '没用「送」自动过条，没用留白']
    ].map((x) => '<div class="dn-dim ' + (x[1] ? 'ok' : 'bad') + '"><b>' + (x[1] ? '✓' : '✗') + ' ' + x[0] + '</b><span>' + esc(x[2]) + '</span></div>').join('');
    const lines = duel.results.map((r, i) => '<div class="tw-result-line"><span>' + esc(r.name) + ' <small style="color:#7a6a52">· 第 ' + r.turns + ' 回合' + (r.flipped && r.flipped.length ? ' · 翻案' : '') + '</small></span><b class="' + (r.kind === 'clear' ? 'ok' : 'bad') + '">' + kindLabel(r.kind) + '</b></div>').join('');
    const grade = sum.grade;
    const gradeCls = grade === 'S' ? 's' : grade === 'A' ? 'a' : grade === 'B' ? 'b' : grade === 'C' ? 'c' : 'none';
    const ir = duel.custom ? null : (duel.iron || ironInfo(s));
    let ticketTxt;
    if (duel.custom) ticketTxt = (duel.note ? '额外对账 · 只记本场结果，不进夜巡四场评级' : '周审计 · 只记市账本，不进夜巡四场评级（' + (duel.soft ? '软账本' : '评级只作参考') + '）');
    else if (duel.soft) ticketTxt = '软账本 · 不计成绩、不得装订票（可在组簿处关掉）';
    else if (duel.ticketGained) ticketTxt = '<b>装订票 +1</b> · 初通 ' + grade + ' 评（可去组簿装订 / 撕页）';
    else if (duel.firstGrade) ticketTxt = '初通 ' + grade + ' 评 · 未得装订票（S / A 才给）';
    else ticketTxt = '今夜已经计过分了 · 这次是练习，不覆盖首次成绩';
    const trustNames = Object.keys(duel.trustMap || {});
    const trustTxt = trustNames.length ? trustNames.map((id) => (DD.RES_NAMES[id] || id) + ' 记得 +' + duel.trustMap[id]).join(' · ') : '';
    const owe = s.duel ? (s.duel.owes || 0) : 0;
    rootEl.innerHTML = '<div class="dn-wrap">' + topBar() +
      '<div class="dn-ov"><div class="tw-duel-panel dn-panel dn-sum-panel">' +
      '<div class="tw-kicker">' + esc(duel.title) + ' · 结算</div>' +
      '<div class="dn-grade ' + gradeCls + '"><small>评级</small><b>' + esc(grade) + '</b></div>' +
      '<p style="text-align:center"><b>' + esc(resultStr()) + '</b> · 共 ' + duel.stats.turns + ' 回合' + (sum.downgraded ? ' · 欠账惩罚：降 1 档' : '') + '</p>' +
      '<div class="dn-dims">' + dimRows + '</div>' +
      lines +
      '<div class="tw-result-log">对题 ×' + duel.stats.hits + ' · 合议 ×' + duel.stats.pairs + ' · 轴势 ×' + duel.stats.axis + (duel.gifts ? ' · 口粮 +' + duel.gifts : '') + (duel.flags.grokUsed ? ' · 该户有未备案操作' : '') + (trustTxt ? ' · ' + esc(trustTxt) : '') + '</div>' +
      '<div class="dn-ticket">' + ticketTxt + '</div>' +
      (duel.custom
        ? '<div class="dn-iron">' + esc(duel.note || '周审计 · 条目由本周经营生成：有人硬撑 / 透支 →「该户可拆借」；没人透支 →「低效户」。') + '</div>'
        : '<div class="dn-iron">四场夜巡总评：<b>' + ir.label + '</b>（第 7 夜 ' + ir.grades[0] + ' · 第 14 夜 ' + ir.grades[1] + ' · 第 21 夜 ' + ir.grades[2] + ' · 第 27 夜 ' + ir.grades[3] + '）' + (duel.soft ? '' : ' · 欠账累计 ' + Math.min(owe, 3) + '/3') + '</div>') +
      '<div class="tw-btnrow"><button class="tw-btn gold" type="button" data-dn-finish="1">' + (duel.custom ? '合上审计簿 · 听结果' : '合上账本 · 回到柜台') + '</button></div>' +
      '</div></div></div>';
  }
  function render() {
    if (!rootEl) return;
    if (!ctx || !S()) { close(); return; }
    rootEl.hidden = false;
    if (view === 'builder') renderBuilder();
    else if (view === 'play') renderPlay();
    else if (view === 'result') renderResult();
    else if (view === 'reward') renderReward();
    else if (view === 'summary') renderSummary();
  }

  /* =========================================================
     交互
     ========================================================= */
  function onClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const s = S();
    if (!s) return;
    const hit = (sel) => t.closest(sel);

    // 组簿：软账本开关
    if (hit('[data-dn-soft]')) {
      s.duel.soft = !s.duel.soft;
      save();
      render();
      return;
    }
    const addBtn = hit('[data-dn-add]');
    if (addBtn) {
      const uid = addBtn.getAttribute('data-dn-add');
      const book = sanitizeBook(s);
      const c = countsOfBook(book);
      const k = kindOfUid(uid);
      let err = '';
      if (book.indexOf(uid) >= 0) err = '已经在簿里了';
      else if (book.length >= 12) err = '对账簿已满 12 张';
      else if (k === 'gold' && c.gold >= 4) err = '底牌最多 4 张';
      else if (k === 'blue' && c.blue >= 6) err = '证物最多 6 张';
      if (err) { notify(err); return; }
      book.push(uid);
      s.duel.book = sortBook(book);
      save();
      confirmRm = null;
      render();
      return;
    }
    const delBtn = hit('[data-dn-del]');
    if (delBtn) {
      const uid = delBtn.getAttribute('data-dn-del');
      const book = sanitizeBook(s).slice();
      const c = countsOfBook(book);
      if (kindOfUid(uid) === 'white' && c.white <= 2) { notify('白牌至少留 2 张。'); return; }
      s.duel.book = book.filter((u) => u !== uid);
      save();
      confirmRm = null;
      render();
      return;
    }
    const upBtn = hit('[data-dn-up]');
    if (upBtn) {
      const uid = upBtn.getAttribute('data-dn-up');
      const d = ensureDuel();
      const c = defOf(uid, s);
      if (!c || !canUp(c)) { notify('这张牌不能装订。'); return; }
      if (d.tickets < 1) { notify('没有装订票。初通 S / A 评才得。'); return; }
      d.tickets -= 1;
      d.upgrades[uid] = 1;
      save();
      notify('装订好了 · 「' + c.name + '」墨印版（证言 +1）');
      render();
      return;
    }
    if (hit('[data-dn-rmcancel]')) { confirmRm = null; render(); return; }
    const rmBtn = hit('[data-dn-rm]');
    if (rmBtn) {
      const uid = rmBtn.getAttribute('data-dn-rm');
      const d = ensureDuel();
      if (confirmRm !== uid) { confirmRm = uid; render(); return; }
      if (d.tickets < 1) { notify('没有装订票，撕不了页。'); return; }
      const c = defOf(uid, s);
      d.tickets -= 1;
      if (d.removed.indexOf(uid) < 0) d.removed.push(uid);
      delete d.upgrades[uid];
      d.book = (d.book || []).filter((u) => u !== uid);
      confirmRm = null;
      refillBook(s);
      save();
      notify('撕掉了一页 · 「' + (c ? c.name : uid) + '」永久移出牌池');
      render();
      return;
    }
    if (hit('[data-dn-reco]')) {
      s.duel.book = recommendBook(s);
      save(); confirmRm = null; notify('已按当前牌池推荐了 12 张对账簿。');
      render();
      return;
    }
    if (hit('[data-dn-start]')) {
      if (sanitizeBook(s).length < Math.min(12, poolOf(s).length)) { notify('对账簿还没选满 12 张。'); return; }
      startRun();
      return;
    }
    if (hit('[data-dn-abort]')) { abort(); return; }
    if (hit('[data-dn-builder-close]')) { closeBuilder(); return; }
    if (hit('[data-dn-abortplay]')) { abort(); return; }

    // 对账中
    if (view === 'play') {
      const cbtn = hit('[data-dn-card]');
      if (cbtn && !cbtn.disabled) { playCard(cbtn.getAttribute('data-dn-card')); return; }
      if (hit('[data-dn-endturn]')) { endTurn(); return; }
      if (hit('[data-dn-hold]')) { if (!hit('[data-dn-hold]').disabled) doHold(); return; }
    } else if (view === 'result') {
      if (hit('[data-dn-next]')) { gotoNext(); return; }
    } else if (view === 'reward') {
      const rb = hit('[data-dn-reward]');
      if (rb) { chooseReward(rb.getAttribute('data-dn-reward')); return; }
      if (hit('[data-dn-skipreward]')) { chooseReward(null); return; }
    } else if (view === 'summary') {
      if (hit('[data-dn-finish]')) { finish(); return; }
    }
  }

  function onKey(e) {
    if (!isOpen() || !ctx) return;
    if (e.key === 'Escape') {
      if (view === 'builder') {
        e.preventDefault();
        if (builderMode === 'start') abort(); else closeBuilder();
      } else if (view === 'play') {
        e.preventDefault();
        notify('对账进行中——要走的话点右上角「退出对账」。');
      }
      return;
    }
    if (view === 'play' && /^[1-9]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      const cur = duel && duel.cur;
      if (cur && cur.hand[idx]) {
        const chk = canPlay(cur.hand[idx]);
        if (chk.ok) { e.preventDefault(); playCard(cur.hand[idx]); }
      }
    }
  }

  /* =========================================================
     打开 / 关闭
     ========================================================= */
  function open(opts) {
    init();
    ctx = { st: opts.st, save: opts.save, night: opts.night, onDone: opts.onDone, onAbort: opts.onAbort, toast: opts.toast, custom: opts.custom || null, auditId: opts.auditId || null, note: opts.note || null };
    builderMode = 'start';
    confirmRm = null; pending = null; rewardOpts = null; duel = null;
    sanitizeBook(ctx.st);
    view = 'builder';
    render();
  }
  function openBuilder(opts) {
    init();
    ctx = { st: opts.st, save: opts.save, night: null, onDone: null, onAbort: null, onClose: opts.onClose, toast: opts.toast, note: null };
    builderMode = 'browse';
    confirmRm = null; pending = null; rewardOpts = null; duel = null;
    sanitizeBook(ctx.st);
    view = 'builder';
    render();
  }
  function close() {
    if (rootEl) { rootEl.hidden = true; rootEl.innerHTML = ''; }
    ctx = null; duel = null; pending = null; rewardOpts = null; confirmRm = null; view = 'builder';
  }
  function closeBuilder() {
    const cb = ctx && ctx.onClose;
    close();
    if (cb) cb();
  }
  function abort() {
    const cb = ctx && ctx.onAbort;
    close();
    if (cb) cb();
  }
  function finish() {
    const res = buildResult();
    const cb = ctx && ctx.onDone;
    close();
    if (cb) cb(res);
  }
  function isOpen() { return !!(rootEl && !rootEl.hidden); }

  /* =========================================================
     调试 / 测试机器人（只给 _test 用）
     ========================================================= */
  function botScore(uid) {
    const cur = duel.cur;
    const c = defOf(uid, S());
    if (!c) return -99;
    if (c.instant === 'deliver') return -1;
    if (c.kind === 'junk') return 0.1;
    const hand = cur.hand;
    const needSkill = (duel.stats.pairs + duel.stats.axis) < 2;
    const awakeAfter = cur.awake - (c.cost || 0);
    const partnerInHand = (pred) => hand.some((u) => {
      if (u === uid) return false;
      const d = defOf(u, S());
      if (!d || !pred(d)) return false;
      return (d.cost || 0) <= awakeAfter;
    });
    const owners = Object.keys(cur.goldThisTurn);
    if (c.special) {
      const need = cur.pressure - cur.pz;
      let sc = 5;
      switch (c.special) {
        case 'ds': sc = need >= 4 ? 12 : 1; break;
        case 'cl': sc = (duel.idx + 1 >= duel.entries.length || need >= 8) ? 12 : 2; break;
        case 'gpt': sc = duel.results.some((r) => r.kind === 'writeoff') ? 12 : 4; break;
        case 'grok': sc = 12; break;
        case 'gm': sc = duel.idx + 1 < duel.entries.length ? 9 : 11; break;
        case 'glm': sc = duel.results.some((r) => r.kind === 'post') ? 13 : 4; break;
        case 'qw': sc = (duel.idx + 1 >= duel.entries.length || need >= 7) ? 15 : 5; break;
        case 'km': sc = awakeAfter >= 1 ? 9 : 3; break;
        case 'wx': sc = duel.results.some((r) => r.kind === 'writeoff') ? 11 : 4; break;
        case 'db': sc = duel.results.some((r) => r.kind === 'writeoff') ? 16 : (need >= 4 ? 9 : 4); break;
      }
      if (c.owner && !wActive('noPair')) {
        DD.PAIRS.forEach((p) => {
          if (duel.pairsDone[p.id]) return;
          if (p.a !== c.owner && p.b !== c.owner && p.b !== '*') return;
          if (p.a !== c.owner && p.b !== c.owner) {
            // 文心与任一：当前牌不是文心也不是任一 —— 不处理
            return;
          }
          let ok = false;
          if (p.b === '*') {
            ok = owners.length >= 1 || partnerInHand((d) => d && d.kind === 'gold' && d.owner !== c.owner);
          } else {
            const otherId = p.a === c.owner ? p.b : p.a;
            ok = owners.indexOf(otherId) >= 0 || partnerInHand((d) => d && d.kind === 'gold' && d.owner === otherId);
          }
          if (ok) sc += needSkill ? 13 : 9;
        });
      }
      return sc;
    }
    const hv = valueOf(c);
    let sc = hv.v;
    if (c.cut) sc += c.cut;
    if (c.gainAwake) sc += 2 * c.gainAwake;
    if (c.draw) sc += 1.1 * c.draw;
    if (hv.hit && c.drawOnHit) sc += 1.1 * c.drawOnHit;
    if (hv.hit && c.onHitCut) sc += c.onHitCut;
    if (c.shield) sc += 1.2 * c.shield;
    if (c.axis && !cur.axisDone) {
      const prev = cur.playedThisTurn.filter((u) => { const d = defOf(u, S()); return d && d.axis === c.axis; }).length;
      if (prev >= 1) sc += needSkill ? 5 : 3.4;
      else if (partnerInHand((d) => d.axis === c.axis)) sc += needSkill ? 4.2 : 2.6;
    }
    if (c.kind === 'gold') {
      sc += 6;
    }
    if (c.onceScene) sc += 0.5;
    return sc;
  }
  function botStep() {
    if (!isOpen()) return { action: 'none' };
    if (view === 'builder') return { action: 'builder' };
    if (view === 'result') { gotoNext(); return { action: 'next' }; }
    if (view === 'summary') return { action: 'summary' };
    if (view === 'reward') {
      let best = null, bs = -1;
      (rewardOpts || []).forEach((k) => {
        const sc = { hedui: 4, qingyang: 4.5, jiaxi: 2.5, suanpan: 2.2, hongbi: 3.2, dingzhang: 2.4 }[k] || 1;
        if (sc > bs) { bs = sc; best = k; }
      });
      chooseReward(best);
      return { action: 'reward', key: best };
    }
    // play
    const cur = duel.cur;
    if (cur.pz >= cur.pressure) { endTurn(); return { action: 'settle' }; }
    const opts = cur.hand.filter((u) => canPlay(u).ok).map((u) => ({ u: u, s: botScore(u) })).sort((a, b) => b.s - a.s);
    if (opts.length && opts[0].s > 1.6) {
      const before = cur.hand.length;
      playCard(opts[0].u);
      return { action: 'play', uid: opts[0].u, score: opts[0].s };
    }
    // 最后一回合且打不完 → 能挂账就挂账（避免核销）
    if (cur.turn >= cur.turns && !wActive('noHold')) {
      let max = 0;
      opts.forEach((o) => { max += o.s; });
      if (cur.pz + max < cur.pressure && cur.pz < cur.pressure) { doHold(); return { action: 'hold' }; }
    }
    endTurn();
    return { action: 'end' };
  }

  const _debug = {
    get run() { return duel; },
    get cur() { return duel && duel.cur; },
    get view() { return view; },
    get pending() { return pending; },
    get ctx() { return ctx; },
    get summary() { return duel && duel.summary; },
    get iron() { return ctx && ctx.st ? ironInfo(ctx.st) : null; },
    pool: () => { const s = S() || (window.Town && Town._debug && Town._debug.state); return s ? poolOf(s) : []; },
    book: () => { const s = S() || (window.Town && Town._debug && Town._debug.state); return (s && s.duel && s.duel.book) || []; },
    sanitize: () => sanitizeBook(S()).slice(),
    counts: () => countsOfBook(sanitizeBook(S())),
    def: (uid) => defOf(uid, S() || (window.Town && Town._debug && Town._debug.state)),
    canPlay: (uid) => canPlay(uid),
    valueOf: (uid) => { const c = defOf(uid, S()); if (!c) return null; const v = valueOf(c); return { v: v.v, hit: v.hit, score: duel ? botScore(uid) : 0 }; },
    setBook(arr) { const s = S(); s.duel.book = arr.slice(); sanitizeBook(s); save(); if (isOpen()) render(); },
    reco() { const s = S(); s.duel.book = recommendBook(s); save(); if (isOpen()) render(); },
    giveTicket(n) { const d = ensureDuel(); d.tickets = Math.max(0, n | 0); save(); if (isOpen()) render(); },
    restart() { if (!ctx) return; duel = null; pending = null; rewardOpts = null; confirmRm = null; view = 'builder'; render(); },
    setHand(uids) { if (duel && duel.cur) { duel.cur.hand = (uids || []).slice(); render(); } },
    patchCur(obj) { if (duel && duel.cur) { Object.assign(duel.cur, obj || {}); render(); } },
    patchRun(obj) { if (duel) { Object.assign(duel, obj || {}); render(); } },
    finishRun: finishRun,
    entryDefs: () => DD.NIGHTS,
    start() { startRun(); },
    play(uid) { playCard(uid); },
    endTurn: endTurn,
    hold: doHold,
    next: gotoNext,
    reward: chooseReward,
    finish: finish,
    abort: abort,
    close: close,
    openBuilder: openBuilder,
    step: botStep,
    botToEnd(limit) {
      const log = [];
      let n = 0, guard = limit || 400;
      while (isOpen() && n < guard) {
        const info = botStep();
        n += 1;
        if (info.action === 'play') log.push(info.uid);
        if (info.action === 'summary' || info.action === 'finish' || info.action === 'none') break;
      }
      return log;
    }
  };

  function init() {
    if (inited) return;
    inited = true;
    rootEl = document.getElementById('dnDuel');
    if (!rootEl) {
      rootEl = document.createElement('div');
      rootEl.id = 'dnDuel';
      rootEl.className = 'dn';
      rootEl.hidden = true;
      const town = document.getElementById('town');
      (town || document.body).appendChild(rootEl);
    }
    rootEl.addEventListener('click', onClick);
    window.addEventListener('keydown', onKey);
  }

  return { open: open, openBuilder: openBuilder, close: close, isOpen: isOpen, _debug: _debug };
})();
