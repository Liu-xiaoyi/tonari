/* =========================================================
   《千核市：明天见》0.9 垂直切片 · 状态机与界面（第 1–3 天）
   入口：顶栏 #townBtn → window.Town.open()；工作台等待面板 #wbEnterTown → window.Town.open({ from:'workbench', onClose })
   存档：localStorage['ai-town-v1']（schema 见 _debug.state()）
   ========================================================= */
window.Town = (function () {
  'use strict';

  const D = window.TOWN_DATA;
  const STORE = 'ai-town-v1';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const LO_LABEL = { nian: '念', song: '送', chuang: '闯', cang: '藏', ji: '记' };
  const ITEM_LABEL = { return: '放回原处', keep: '收进第五家店', hide: '私藏起来' };
  const FROM_LABEL = { 'd1-doubao': '落款：无', 'd2-glm': '落款：GLM', 'd3-wenxin': '落款：文心' };
  const END_BANNER = { bg: 'night', kicker: '03:03 · 第 1025 页', title: '明天还来吗？', p: '账本翻到最后一页。那一页上只有一句话，等着你回答。' };
  const REST_LINES = [
    '你给自己倒了碗热水，坐在门槛上晒了一会儿太阳。',
    '你趴在柜台上打了个盹。街上的脚步声来来去去。',
    '你搬了张小板凳坐在店门口，看了一会儿晚霞。',
    '夜深了。你吹灭柜台上的灯，在黑暗里坐了一会儿。'
  ];

  let townEl, modalEl, cardEl, playEl, playBg, choicesEl, duelEl, actsEl, subEl;
  let st = null;
  let subMode = null;          // null | 'spot' | 'chat'
  let modalLock = false;
  let treasureCtx = null;      // { id, opts }
  let toastTimer = null;
  let duel = null;
  let duelOn = false;
  let inited = false;
  let entryFrom = null;        // 'workbench' | null
  let closeCb = null;          // 关闭后回到工作台的回调
  const ply = { list: [], i: 0, onDone: null, active: false, waiting: false, seq: 0 };

  /* =========================================================
     存档
     ========================================================= */
  function fresh() {
    return {
      v: 1, cycle: 1025, round: 1, day: 1, seg: 0, reserve: 1024, food: 0,
      lo: { nian: 0, song: 0, chuang: 0, cang: 0, ji: 0 },
      trust: {}, items: {}, treasureLog: [], clues: [], mails: {}, pages: [], actsLog: {},
      done: { work: {}, spot: {}, chat: {} }, flags: {}, audits: {}, endings: [],
      pending: null, shopName: '第五家店',
      duel: { book: [], upgrades: {}, removed: [], tickets: 0, grades: {}, owes: 0, soft: false, seen: false }
    };
  }
  function obj(x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; }
  function load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') return fresh();
    const b = fresh();
    const s = Object.assign(b, raw);
    s.lo = Object.assign(fresh().lo, obj(raw.lo));
    s.trust = obj(raw.trust); s.items = obj(raw.items); s.mails = obj(raw.mails);
    s.flags = obj(raw.flags); s.audits = obj(raw.audits); s.actsLog = obj(raw.actsLog);
    s.done = { work: obj(obj(raw.done).work), spot: obj(obj(raw.done).spot), chat: obj(obj(raw.done).chat) };
    s.clues = Array.isArray(raw.clues) ? raw.clues.filter((c) => D.CLUES[c]) : [];
    s.pages = Array.isArray(raw.pages) ? raw.pages : [];
    s.endings = Array.isArray(raw.endings) ? raw.endings : [];
    s.treasureLog = Array.isArray(raw.treasureLog) ? raw.treasureLog : [];
    s.pending = (raw.pending && typeof raw.pending === 'object' && raw.pending.t) ? raw.pending : null;
    const du = obj(raw.duel);
    s.duel = {
      book: Array.isArray(du.book) ? du.book.filter((x) => typeof x === 'string') : [],
      upgrades: obj(du.upgrades),
      removed: Array.isArray(du.removed) ? du.removed.filter((x) => typeof x === 'string') : [],
      tickets: Math.max(0, parseInt(du.tickets, 10) || 0),
      grades: obj(du.grades),
      owes: Math.max(0, parseInt(du.owes, 10) || 0),
      soft: !!du.soft, seen: !!du.seen
    };
    s.v = 1; s.cycle = 1025; s.reserve = 1024;
    s.round = Math.max(1, parseInt(raw.round, 10) || 1);
    s.day = clamp(parseInt(s.day, 10) || 1, 1, 28);
    s.seg = clamp(parseInt(s.seg, 10) || 0, 0, 4);
    s.food = Math.max(0, parseInt(s.food, 10) || 0);
    s.shopName = Array.from(String(s.shopName || '第五家店')).slice(0, 12).join('') || '第五家店';
    return s;
  }
  function save() {
    if (!st) return;
    try { localStorage.setItem(STORE, JSON.stringify(st)); }
    catch (e) { toast('存档失败：浏览器存储空间不足。'); }
  }

  /* =========================================================
     小工具
     ========================================================= */
  function toast(msg) {
    const el = $('#twToast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    const el = $('#twToast');
    if (el) el.classList.remove('show');
  }
  function lvOf(pts) { return clamp(pts, 0, 5); }   // 记得 0–5：每 +1 记得 = 升 1 点，封顶 5
  function residentName(id) { return (D.RESIDENTS[id] && D.RESIDENTS[id].name) || id; }
  function cleanName(v) {
    const s = Array.from(String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').trim()).slice(0, 12).join('');
    return s || '第五家店';
  }

  function addTrust(id, n) {
    const t = st.trust[id] || (st.trust[id] = { pts: 0, lv: 0, wish: false });
    const before = t.pts;
    t.pts += n;
    t.lv = lvOf(t.pts);
    if (t.lv > lvOf(before)) return '记得 · ' + residentName(id) + ' 升到 ' + t.lv + '/5';
    return '记得 · ' + residentName(id) + ' +' + n + '（' + t.lv + '/5）';
  }
  /** 把所有 fx 落到存档里，返回给玩家看的提示串（不负责 save） */
  function applyFx(fx) {
    const msgs = [];
    if (!fx) return msgs;
    if (fx.food) { st.food += fx.food; msgs.push('口粮 +' + fx.food); }
    if (fx.trust) Object.keys(fx.trust).forEach((id) => { if (fx.trust[id]) msgs.push(addTrust(id, fx.trust[id])); });
    if (fx.lo) Object.keys(fx.lo).forEach((k) => {
      if (!fx.lo[k]) return;
      st.lo[k] = (st.lo[k] || 0) + fx.lo[k];
      msgs.push((LO_LABEL[k] || k) + ' +' + fx.lo[k]);
    });
    if (fx.clues) fx.clues.forEach((c) => {
      if (D.CLUES[c] && st.clues.indexOf(c) < 0) { st.clues.push(c); msgs.push('新残页 · ' + D.CLUES[c].name); }
    });
    return msgs;
  }
  function logAct(label) {
    const d = st.day;
    if (!Array.isArray(st.actsLog[d])) st.actsLog[d] = [];
    st.actsLog[d].push(label);
  }

  /* =========================================================
     第 4–28 天 · 通用小工具
     ========================================================= */
  function dayDef(d) { return (d >= 4 && D.DAYS && D.DAYS[d]) || null; }
  function curDay() { return dayDef(st.day); }
  function nightLocked() { return (st.day === 3 && st.seg === 3) || (st.day === 28 && st.seg === 3); }
  function fromTxt(m) { return m.sign || FROM_LABEL[m.id] || residentName(m.from); }
  function beatsOf(x) { return typeof x === 'function' ? (x(st) || []) : (x || []); }
  function mailsUpTo(d) { return D.INBOX.filter((m) => m.day <= d); }
  function resolvedItems() { return Object.keys(D.TREASURES).filter((id) => st.items[id]).length; }
  function capName(v, max) {
    return Array.from(String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').trim()).slice(0, max || 40).join('');
  }
  function spotLocked(spot) {
    if (spot.when === 'night' && st.seg !== 3) return 'night';
    if (spot.req && !st.flags[spot.req]) return 'req';
    if (spot.reqAny && !spot.reqAny.some((k) => st.flags[k])) return 'req';
    return '';
  }
  function activeSpots(d, seg) {
    const def = dayDef(d);
    if (def) {
      const list = (def.spots || []).slice();
      if (seg === 3 && def.nightSpots) def.nightSpots.forEach((x) => list.push(x));
      return list;
    }
    return D.SPOTS.filter((x) => x.days.indexOf(d) >= 0);
  }
  function spotData(spot) {
    if (typeof spot.scene === 'function') {
      const r = spot.scene(st) || {};
      return { beats: r.beats || [], fx: r.fx || {}, flag: spot.flag, kind: spot.kind, pick: spot.pick, ask: spot.ask, treasure: spot.treasure };
    }
    return { beats: spot.beats || [], fx: spot.fx || {}, flag: spot.flag, kind: spot.kind, pick: spot.pick, ask: spot.ask, treasure: spot.treasure };
  }

  /* =========================================================
     弹层
     ========================================================= */
  function openModal(html, cls, opts) {
    modalLock = !!(opts && opts.lock);
    cardEl.className = 'tw-card' + (cls ? ' ' + cls : '');
    cardEl.innerHTML = html;
    modalEl.hidden = false;
    cardEl.scrollTop = 0;
  }
  function closeModal() {
    modalEl.hidden = true;
    cardEl.innerHTML = '';
    cardEl.className = 'tw-card';
    modalLock = false;
    treasureCtx = null;
    pickCtx = null;
    askCtx = null;
  }

  /* =========================================================
     对话舞台
     ========================================================= */
  function setPortrait(kind, who) {
    const port = $('#twPortrait'), img = $('#twPortraitImg'), sys = $('#twPortraitSys');
    if (kind === 'none') { port.hidden = true; return; }
    port.hidden = false;
    if (kind === 'sys') { img.style.display = 'none'; sys.hidden = false; sys.textContent = '算'; return; }
    img.style.display = 'block';
    sys.hidden = true;
    const src = (window.charArt ? charArt(who) : ('assets/chars/' + who + '.png'));
    img.setAttribute('data-char', who);
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    img.alt = residentName(who);
  }
  function renderBeat(b) {
    const whoEl = $('#twWho'), txtEl = $('#twText');
    whoEl.className = 'tw-who';
    txtEl.className = 'tw-text';
    if (typeof b === 'string') {
      setPortrait('none');
      whoEl.textContent = '旁白';
      txtEl.classList.add('narr');
      txtEl.textContent = b;
      return;
    }
    const who = (b && b.who) || 'narr';
    const text = (b && b.t) || '';
    if (who === 'narr') {
      setPortrait('none');
      whoEl.textContent = '旁白';
      txtEl.classList.add('narr');
      txtEl.textContent = text;
      return;
    }
    if (who === 'you') {
      setPortrait('none');
      whoEl.classList.add('you');
      whoEl.innerHTML = '掌柜（你）<small>' + esc(st.shopName) + '</small>';
      txtEl.textContent = text;
      return;
    }
    if (who === 'jisuanji') {
      setPortrait('sys');
      whoEl.classList.add('sys');
      whoEl.innerHTML = '旧账机 · 收尾<small>03:03</small>';
      txtEl.textContent = text;
      return;
    }
    const R = D.RESIDENTS[who];
    if (R) {
      setPortrait('char', who);
      whoEl.innerHTML = esc(R.name) + ' <small>' + esc(R.cn + ' · ' + R.shop) + '</small>';
      txtEl.textContent = text;
      return;
    }
    setPortrait('none');
    whoEl.textContent = '旁白';
    txtEl.classList.add('narr');
    txtEl.textContent = text;
  }
  function showChoiceBeat(b) {
    if (b.prompt) renderBeat(b.prompt);
    choicesEl.innerHTML = b.choices.map((c, i) =>
      '<button class="tw-choice" type="button" data-choice="' + i + '"><span class="no">' + (i + 1) + '</span><span><b>' +
      esc(c.t) + '</b>' + (c.hint ? '<small>' + esc(c.hint) + '</small>' : '') + '</span></button>').join('');
    choicesEl.hidden = false;
    choicesEl.onclick = (e) => {
      const btn = e.target.closest('.tw-choice');
      if (!btn) return;
      e.stopPropagation();
      pickChoice(Number(btn.dataset.choice));
    };
  }
  function startPlay(beats, opts) {
    opts = opts || {};
    ply.seq += 1;
    ply.list = (beats || []).filter((x) => x != null);
    ply.i = 0;
    ply.onDone = opts.onDone || null;
    ply.active = true;
    ply.waiting = false;
    choicesEl.hidden = true;
    choicesEl.innerHTML = '';
    choicesEl.onclick = null;
    if (playBg) playBg.style.backgroundImage = "url('assets/bg/" + (opts.bg || 'city') + ".jpg')";
    playEl.hidden = false;
    stepPlay();
  }
  function stepPlay() {
    if (!ply.active) return;
    if (ply.i >= ply.list.length) { endPlay(); return; }
    const b = ply.list[ply.i];
    if (b && b.choices) { ply.waiting = true; showChoiceBeat(b); return; }
    renderBeat(b);
  }
  function advancePlay() {
    if (!ply.active || ply.waiting) return;
    ply.i += 1;
    stepPlay();
  }
  function pickChoice(i) {
    const b = ply.list[ply.i];
    if (!ply.active || !ply.waiting || !b || !b.choices) return;
    if (!(i >= 0 && i < b.choices.length)) return;
    choicesEl.hidden = true;
    choicesEl.innerHTML = '';
    choicesEl.onclick = null;
    ply.waiting = false;
    if (typeof b.onPick === 'function') b.onPick(i);
    else advancePlay();
  }
  function endPlay() {
    if (!ply.active) return;
    ply.active = false;
    ply.waiting = false;
    ply.list = [];
    ply.i = 0;
    playEl.hidden = true;
    choicesEl.hidden = true;
    choicesEl.innerHTML = '';
    choicesEl.onclick = null;
    const cb = ply.onDone;
    ply.onDone = null;
    if (cb) cb();
  }

  /* =========================================================
     行动结算
     ========================================================= */
  /** 做完一件事：记一笔、耗 1 醒；四醒用完则入夜。msg 是给玩家的提示。 */
  function finishAct(label, msg) {
    if (label) logAct(label);
    st.seg = clamp(st.seg + 1, 0, 4);
    save();
    subMode = null;
    renderHome();
    if (st.seg >= 4) { if (msg) toast(msg); enterNight(); }
    else toast((msg ? msg + ' · ' : '') + '醒数 −1 · 今天还剩 ' + (4 - st.seg) + ' 醒');
  }

  function pendingTreasure() {
    if (st.done.work[2] && !st.items.dish1 && st.day === 2 && st.seg < 4) {
      openTreasure('dish1', {
        first: true, bg: 'food',
        onDone: (msgs) => finishAct('算力食堂帮工', (msgs || []).concat(['收下失物 · 第一碗饭']).join(' · '))
      });
      return true;
    }
    if (st.pending && !st.items[st.pending.t] && st.pending.day === st.day) {
      const p = st.pending;
      const T = D.TREASURES[p.t];
      openTreasure(p.t, {
        first: true, bg: (T && T.bg) || 'food',
        onDone: (tmsgs) => { st.pending = null; finishAct(p.label || '失物', [p.pre].concat(tmsgs || []).join(' · ')); }
      });
      return true;
    }
    return false;
  }

  /* ---------------- 算力食堂 · 帮工 ---------------- */
  function doWork() {
    const d = st.day;
    if (d >= 4) return doWorkLate();
    const W = D.WORK['d' + d];
    if (!W || st.done.work[d]) return;
    if (st.seg >= 4 || (d === 3 && st.seg === 3)) return;
    subMode = null;
    renderSub();
    const script = W.intro.slice();
    if (W.choices) {
      script.push({
        choices: W.choices.map((c) => ({ t: c.t, hint: c.hint })),
        onPick: (i) => {
          const c = W.choices[i];
          const msgs = applyFx(c.fx);
          st.done.work[d] = true;
          save();
          if (d === 2) {
            startPlay(c.reply, { bg: 'food', onDone: () => workD2After(W, msgs) });
          } else {
            startPlay(c.reply, { bg: 'food', onDone: () => finishAct('算力食堂帮工', msgs.join(' · ')) });
          }
        }
      });
      startPlay(script, { bg: 'food' });
    } else {
      startPlay(script, {
        bg: 'food',
        onDone: () => {
          const msgs = applyFx(W.fx);
          st.done.work[d] = true;
          save();
          finishAct('算力食堂帮工', msgs.join(' · '));
        }
      });
    }
  }
  function doWorkLate() {
    const d = st.day, W = curDay() && curDay().work;
    if (!W || st.done.work[d] || !canActNow()) return;
    subMode = null;
    renderSub();
    const script = (W.intro || []).slice();
    script.push({
      choices: W.choices.map((c) => ({ t: c.t, hint: c.hint })),
      onPick: (i) => {
        const c = W.choices[i];
        const msgs = applyFx(c.fx);
        st.done.work[d] = true;
        save();
        const tail = (c.reply || []).concat(W.after || []);
        startPlay(tail, {
          bg: W.bg || 'city',
          onDone: () => {
            const m2 = W.afterFx ? applyFx(W.afterFx) : [];
            finishAct('帮工 · ' + W.name, msgs.concat(m2).join(' · '));
          }
        });
      }
    });
    startPlay(script, { bg: W.bg || 'city' });
  }
  function workD2After(W, preMsgs) {
    startPlay(W.after, {
      bg: 'food',
      onDone: () => {
        const m2 = applyFx(W.fxAfter);
        save();
        const msgs = (preMsgs || []).concat(m2);
        openTreasure('dish1', {
          first: true, bg: 'food',
          onDone: (tmsgs) => finishAct('算力食堂帮工', msgs.concat(tmsgs || []).concat(['收下失物 · 第一碗饭']).join(' · '))
        });
      }
    });
  }

  /* ---------------- 歇一歇 / 跳过这一醒 ---------------- */
  function doRest() {
    if (st.seg >= 4 || nightLocked()) return;
    const i = clamp(st.seg, 0, 3);
    startPlay([REST_LINES[i]], {
      bg: i === 3 ? 'night' : 'city',
      onDone: () => { const msgs = applyFx({ food: 1 }); finishAct('歇一歇', msgs.join(' · ')); }
    });
  }
  function skipWake() {
    if (st.seg >= 4) return;
    if (nightLocked()) return;
    subMode = null;
    st.seg = clamp(st.seg + 1, 0, 4);
    save();
    renderHome();
    if (st.seg >= 4) { enterNight(); return; }
    toast('这一醒先歇着……现在到了「' + D.WAKES[st.seg] + '」，今天还剩 ' + (4 - st.seg) + ' 醒');
  }

  /* ---------------- 四处走走 ---------------- */
  function visitSpot(id) {
    const spot = activeSpots(st.day, st.seg).find((x) => x.id === id) || (st.day < 4 ? D.SPOTS.find((x) => x.id === id) : null);
    if (!spot) return;
    const key = st.day + ':' + id;
    if (st.done.spot[key]) return;
    if (!canActNow()) return;
    const lock = spotLocked(spot);
    if (lock === 'night') { toast('这是夜里的事。等到夜醒再来。'); return; }
    if (lock === 'req') { toast(spot.reqMsg || '这里现在还进不去。'); return; }
    const sc = spotData(spot);
    const msgs = applyFx(sc.fx || {});
    if (sc.flag) st.flags[sc.flag] = true;
    const beats = beatsOf(sc.beats);
    st.done.spot[key] = true;
    save();
    subMode = null;
    renderHome();
    const label = '走走 · ' + spot.name;
    const after = (extra) => {
      const pre = msgs.concat(extra || []).join(' · ');
      if (spot.treasure) grantTreasure(spot.treasure, { label: label, pre: pre, bg: spot.bg });
      else finishAct(label, pre);
    };
    if (sc.kind === 'pick' && spot.pick && spot.pick.opts) {
      startPlay(beats, { bg: spot.bg, onDone: () => openPick(spot.pick, (i, o) => {
        const pm = applyFx(o.fx || {});
        if (spot.pick.flag) st.flags[spot.pick.flag] = o.v;
        save();
        startPlay(o.reply || [], { bg: spot.bg, onDone: () => after(pm) });
      }) });
      return;
    }
    if (sc.kind === 'ask' && spot.ask) {
      startPlay(beats, { bg: spot.bg, onDone: () => openAsk(spot.ask, (text) => {
        const val = text || spot.ask.defaultVal || '';
        if (spot.ask.flag) st.flags[spot.ask.flag] = val;
        save();
        startPlay(beatsOf(spot.afterAsk), { bg: spot.bg, onDone: () => after([]) });
      }) });
      return;
    }
    startPlay(beats, { bg: spot.bg, onDone: () => after([]) });
  }

  /* ---------------- 串门 ---------------- */
  function chatWith(id) {
    const R = D.RESIDENTS[id];
    const key = st.day + ':' + id;
    if (!R || st.done.chat[key]) return;
    if (!canActNow()) return;
    const def = curDay();
    const feat = !!(def && def.chats && def.chats[id]);
    let beats;
    if (feat) beats = def.chats[id];
    else if (st.day >= 4) {
      const pool = (D.CHAT_LATE && D.CHAT_LATE[id]) || [];
      beats = pool.length ? pool[(st.day + id.length) % pool.length] : [{ who: id, t: '……今天没什么事。' }];
    } else beats = (D.CHATS[id] && D.CHATS[id][st.day]) || [];
    if (!beats || !beats.length) return;
    st.done.chat[key] = true;
    let msgs = [];
    if (feat) { const tf = {}; tf[id] = 1; msgs = applyFx({ trust: tf }); }
    save();
    subMode = null;
    renderHome();
    startPlay(beats, { bg: R.bg, onDone: () => finishAct('串门 · ' + R.name, msgs.join(' · ')) });
  }

  /* ---------------- 失物授予（先弹三选，选完才耗这一醒） ---------------- */
  function grantTreasure(id, o) {
    o = o || {};
    const T = D.TREASURES[id];
    if (!T) { finishAct(o.label || '失物', o.pre || ''); return; }
    st.pending = { t: id, day: st.day, label: o.label || '', pre: o.pre || '' };
    save();
    openTreasure(id, {
      first: true, bg: o.bg || T.bg || 'food',
      onDone: (tmsgs) => {
        st.pending = null;
        const all = [o.pre].concat(tmsgs || [], ['收下失物 · ' + T.name]).filter(Boolean).join(' · ');
        finishAct(o.label || '失物', all);
      }
    });
  }

  /* ---------------- 选项弹层（第 21 天号外 / 第 25 天摊牌 / 第 28 天 E5 选人） ---------------- */
  let pickCtx = null;
  function openPick(cfg, onPick) {
    if (!cfg) return;
    pickCtx = { cfg: cfg, onPick: onPick };
    openModal(
      '<div class="tw-kicker">' + esc(cfg.kicker || '') + '</div>' +
      '<h3>' + esc(cfg.title || '') + '</h3>' +
      '<p>' + esc(cfg.prompt || '') + '</p>' +
      (cfg.note ? '<div class="tw-note-inline">' + esc(cfg.note) + '</div>' : '') +
      '<div class="tw-pick-list">' + (cfg.opts || []).map((o, i) =>
        '<button class="tw-opt" type="button" data-pick="' + i + '"><span class="ico">' + esc(o.ico || '◆') + '</span><span><b>' + esc(o.t) + '</b>' +
        (o.hint ? '<small>' + esc(o.hint) + '</small>' : '') + '</span></button>').join('') + '</div>',
      'mid', { lock: true });
  }

  /* ---------------- 填空弹层（第 26 天最后一问） ---------------- */
  let askCtx = null;
  function openAsk(cfg, onAsk) {
    if (!cfg) return;
    askCtx = { cfg: cfg, onAsk: onAsk };
    openModal(
      '<div class="tw-kicker">' + esc(cfg.kicker || '') + '</div>' +
      '<h3>' + esc(cfg.title || '') + '</h3>' +
      '<p>' + esc(cfg.prompt || '') + '</p>' +
      '<label class="tw-field"><span>' + esc(cfg.field || '写点什么') + '</span>' +
      '<input class="tw-input" id="twAskInput" maxlength="' + (cfg.max || 40) + '" autocomplete="off" spellcheck="false" placeholder="' + esc(cfg.placeholder || '') + '" value="' + esc(cfg.defaultVal || '') + '"></label>' +
      (cfg.note ? '<div class="tw-note-inline">' + esc(cfg.note) + '</div>' : '') +
      '<div class="tw-btnrow"><button class="tw-btn ghost" id="twAskEmpty" type="button">还是留空</button>' +
      '<button class="tw-btn gold" id="twAskOk" type="button">写好了</button></div>',
      'mid', { lock: true });
    const inp = $('#twAskInput');
    if (inp) {
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmAsk(inp.value); } };
      setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) {} }, 40);
    }
    $('#twAskOk').onclick = () => confirmAsk(inp ? inp.value : '');
    $('#twAskEmpty').onclick = () => confirmAsk('');
  }
  function confirmAsk(raw) {
    if (!askCtx) return;
    const cfg = askCtx.cfg, cb = askCtx.onAsk;
    const val = capName(raw, cfg.max || 40) || cfg.defaultVal || '';
    askCtx = null;
    closeModal();
    if (cb) cb(val);
  }

  /* =========================================================
     失物 · 三选（可改主意，不扣东西）
     ========================================================= */
  function openTreasure(id, opts) {
    const T = D.TREASURES[id];
    if (!T) return;
    opts = opts || {};
    const cur = st.items[id];
    openModal(
      '<div class="tw-kicker">' + (opts.first ? '失物 · 新收' : '收件铺 · 抽屉里的失物') + '</div>' +
      '<div class="tw-treasure"><span class="seal">失物</span><b>' + T.ico + ' ' + esc(T.name) + '</b>' +
      '<div class="sub">' + esc(T.sub) + '</div><p>' + esc(T.desc) + '</p></div>' +
      '<p class="dim" style="margin:12px 0 2px">' +
      (cur ? '你现在把它归置为「' + esc(ITEM_LABEL[cur] || cur) + '」。改主意不扣什么——只是换一种放法。'
           : '怎么归置它？选一个——之后在账本或收件铺里还能改主意，不扣什么。') + '</p>' +
      T.opts.map((o) =>
        '<button class="tw-opt" type="button" data-treasure="' + o.v + '"><span class="ico">' + o.ico + '</span><span><b>' +
        esc(o.label) + (cur === o.v ? ' · 当前' : '') + '</b><small>' + esc(o.hint) + '</small></span></button>').join('') +
      '<div class="tw-btnrow">' + (cur ? '<button class="tw-btn ghost" data-close="1" type="button">先不换了</button>' : '') + '</div>',
      'mid', { lock: !cur });
    treasureCtx = { id: id, opts: opts };
  }
  function pickTreasure(v) {
    if (!treasureCtx) return;
    const id = treasureCtx.id, opts = treasureCtx.opts || {};
    const T = D.TREASURES[id];
    const op = T && T.opts.find((x) => x.v === v);
    if (!op) return;
    const cur = st.items[id];
    if (cur === v) { treasureCtx = null; closeModal(); toast('还是原来的放法。'); return; }
    const first = !cur;
    st.items[id] = v;
    st.treasureLog.push({ id: id, v: v, day: st.day });
    let msgs = [];
    if (first) {
      msgs = applyFx(op.fx);
    } else {
      // 改主意：只换「倾向」这一项——旧的撤回去，新的加上；记得、残页不重复给
      const oldOp = T.opts.find((x) => x.v === cur);
      if (oldOp && oldOp.fx && oldOp.fx.lo) Object.keys(oldOp.fx.lo).forEach((k) => { st.lo[k] = Math.max(0, (st.lo[k] || 0) - oldOp.fx.lo[k]); });
      if (op.fx && op.fx.lo) Object.keys(op.fx.lo).forEach((k) => {
        if (!op.fx.lo[k]) return;
        st.lo[k] = (st.lo[k] || 0) + op.fx.lo[k];
        msgs.push((LO_LABEL[k] || k) + ' +' + op.fx.lo[k]);
      });
    }
    save();
    treasureCtx = null;
    closeModal();
    renderHome();
    startPlay([op.reaction], {
      bg: opts.bg || T.bg || 'food',
      onDone: () => {
        if (first) {
          if (typeof opts.onDone === 'function') opts.onDone(msgs);
          else renderHome();
        } else {
          toast('失物重新归置 · ' + op.label + (msgs.length ? ' · ' + msgs.join(' · ') : ''));
        }
      }
    });
  }

  /* =========================================================
     收件铺
     ========================================================= */
  function canActNow() {
    return st.seg < 4 && !nightLocked();
  }
  function openInbox() {
    const d = st.day;
    const wakes = 4 - st.seg;
    const canAct = canActNow();
    const mails = mailsUpTo(d);
    const todo = mails.filter((m) => !st.mails[m.id]);
    const keptM = mails.filter((m) => st.mails[m.id] === 'keep');
    const doneM = mails.filter((m) => st.mails[m.id] && st.mails[m.id] !== 'keep');
    const keptIds = Object.keys(D.TREASURES).filter((id) => st.items[id] === 'keep');
    const keptCount = keptM.length + keptIds.length;

    let h = '<div class="tw-inbox-h"><div><div class="tw-kicker">第 0 天 · 第 ' + d + ' 次开张</div><h3>收件铺 · 收件口</h3></div><small>' +
      (canAct
        ? (todo.length ? '今天还有 ' + todo.length + ' 件待处理 · 处理一件花 1 醒（还剩 ' + wakes + ' 醒）' : '今天要处理的都处理完了 · 还剩 ' + wakes + ' 醒')
        : '今天打烊了 · 明天再来处理') +
      '</small></div><div class="tw-hr"></div>';
    h += '<div class="tw-sec-t">今日收件' + (todo.length ? '（' + todo.length + '）' : '') + '</div>';
    if (!todo.length) h += '<p class="tw-empty">收件口空空的。今天没有人往这儿放东西。</p>';
    todo.forEach((m) => {
      const ic = { deliver: '📨', keep: '🗄', back: '↩' };
      h += '<div class="tw-mail" data-mail="' + m.id + '">' +
        '<div class="tw-mail-h"><span>' + m.ico + '</span><b>' + esc(m.title) + '</b><i>第 ' + m.day + ' 天送到</i><span class="from">' +
        esc(fromTxt(m)) + '</span></div>' +
        '<p>' + esc(m.note) + '</p>' +
        '<div class="tw-note-inline" style="margin:0 0 4px">' + esc(m.hint) + '</div>' +
        ['deliver', 'keep', 'back'].map((k) => {
          const o = m.opts[k];
          return '<button class="tw-opt" type="button" data-mail-opt="' + k + '" data-id="' + m.id + '"' + (canAct ? '' : ' disabled') +
            '><span class="ico">' + ic[k] + '</span><span><b>' + esc(o.label) + '</b><small>' + esc(o.hint) + '</small></span></button>';
        }).join('') +
        '</div>';
    });

    h += '<div class="tw-sec-t">保管中' + (keptCount ? '（' + keptCount + '）' : '') + '</div>';
    if (!keptCount) h += '<p class="tw-empty">抽屉里还空着。</p>';
    keptIds.forEach((tid) => {
      const T = D.TREASURES[tid];
      const keepOp = T.opts.find((x) => x.v === 'keep');
      h += '<div class="tw-mail done"><div class="tw-mail-h"><span>' + T.ico + '</span><b>' + esc(T.name) + '</b><i>失物</i><span class="from">收进店里</span></div>' +
        '<div class="rec">' + esc(keepOp ? keepOp.reaction : '') + '</div>' +
        '<div class="tw-btnrow" style="justify-content:flex-start"><button class="tw-btn ghost" type="button" data-open-treasure="' + tid + '">改主意…</button></div></div>';
    });
    keptM.forEach((m) => {
      h += '<div class="tw-mail done"><div class="tw-mail-h"><span>' + m.ico + '</span><b>' + esc(m.title) + '</b><i>' +
        esc(fromTxt(m)) + '</i></div><div class="rec">' + esc(m.opts.keep.receipt) + '</div></div>';
    });

    h += '<div class="tw-sec-t">已转交 / 已退回</div>';
    if (!doneM.length) h += '<p class="tw-empty">还没有转交或退回的记录。</p>';
    doneM.forEach((m) => {
      const k = st.mails[m.id];
      h += '<div class="tw-mail done"><div class="tw-mail-h"><span>' + m.ico + '</span><b>' + esc(m.title) + '</b><i>' +
        (k === 'deliver' ? '已转交' : '已退回') + '</i><span class="from">' + esc(fromTxt(m)) + '</span></div>' +
        '<div class="rec">回执：' + esc(m.opts[k].receipt) + '</div></div>';
    });
    h += '<div class="tw-btnrow"><button class="tw-btn ghost" data-close="1" type="button">合上收件口</button></div>';
    openModal(h, 'wide', { lock: false });
  }
  function handleMail(id, kind) {
    const m = D.INBOX.find((x) => x.id === id);
    if (!m || !m.opts[kind] || st.mails[id]) return;
    if (!canActNow()) { toast(st.seg >= 4 ? '今天打烊了，明天再处理。' : '入夜了，先去账房把账对完。'); return; }
    const o = m.opts[kind];
    st.mails[id] = kind;
    const msgs = applyFx(o.fx);
    save();
    closeModal();
    subMode = null;
    renderHome();
    const beats = o.who === 'narr' ? [o.say] : [{ who: o.who, t: o.say }];
    const from = D.RESIDENTS[m.from];
    startPlay(beats, {
      bg: (from && from.bg) || 'city',
      onDone: () => finishAct('收件 · ' + m.title, (msgs.length ? msgs.join(' · ') + ' · ' : '') + o.receipt)
    });
  }

  /* =========================================================
     账本
     ========================================================= */
  function auditLine(k, a) {
    const label = k === '3' ? '第 3 夜 · 教学小对账' : (k === '28' ? '第 28 夜 · 总对账' : '第 ' + k + ' 夜 · 夜巡对账');
    return label + '：' + esc(a.result + auditExtra(a)) + '。';
  }
  /* =========================================================
     0.21 每日小对账 / 账塔 100 层 / 旧案重读
     ========================================================= */
  const MINI_CASES = [
    { name: '口粮配额 · 三勺米', reason: '超期未续', keywords: ['超期'], words: ['discard1'], act: 'recheck', note: '「每日口粮里总有那么三勺，既没进锅，也没进碗。」', tip: '凑够证言把账压清，驳回它。' },
    { name: '夜市路灯 · 第 7 号', reason: '无主', keywords: ['无主'], words: ['noPair'], act: 'seal', note: '「第 7 号灯每晚闪一下，账单上却找不到它的名字。」', tip: '不靠合议，也能用对题牌把账压削平。' },
    { name: '城志 · 少掉一页', reason: '冗余重复', keywords: ['冗余'], words: ['hit1'], act: 'junk', note: '「《千核市志》翻来覆去，每本都少最后那一页。」', tip: '词条「对题只 +1」：用基础值高的牌与底牌。' },
    { name: '钟声 · 03:03', reason: '报废待拆', keywords: ['报废'], words: ['recheck1'], act: 'steal', note: '「凌晨三点零三分，多响的那一下，没人认领。」', tip: '「追账 +1」：速战速决，别拖回合。' },
    { name: '米缸夹层 · 一小截红线', reason: '超期未续', keywords: ['超期'], words: ['noDeliver'], act: 'recheck', note: '「木桶夹层里，每晚都会多出一小撮东西。」', tip: '「不吃送」：靠证言和对题直接驳回。' },
    { name: '旧账本 · 多出来的一行', reason: '无主', keywords: ['无主'], words: ['turnsMinus'], act: 'junk', note: '「账本第 1024 页的页脚外，多写了一行小字。」', tip: '「期限 −1」：只剩 2 回合，出牌要快。' }
  ];
  function towerStatus() {
    if (!st) return { best: 0, floor: 1, tries: 0 };
    if (!st.duel) st.duel = { book: [], upgrades: {}, removed: [], tickets: 0, grades: {}, owes: 0, soft: false, seen: false };
    const t = st.duel.tower;
    if (!t || typeof t !== 'object') st.duel.tower = { best: 0, floor: 1, tries: 0 };
    const tt = st.duel.tower;
    tt.best = Math.max(0, Math.min(100, tt.best | 0));
    tt.floor = Math.max(1, Math.min(100, (tt.floor | 0) || 1));
    tt.tries = Math.max(0, tt.tries | 0);
    return tt;
  }
  function miniEntry(seed, title, opts) {
    opts = opts || {};
    const c = MINI_CASES[((seed % MINI_CASES.length) + MINI_CASES.length) % MINI_CASES.length];
    const e = {
      name: title + ' · ' + c.name, reason: c.reason, keywords: c.keywords.slice(),
      pressure: opts.pressure || 6, turns: opts.turns || 3,
      words: c.words.slice(), note: c.note, tip: c.tip,
      ok: '……驳回。这一条作废。', bad: '……先挂账。', acts: []
    };
    if (opts.withActs) e.acts.push({ t: c.act });
    return e;
  }
  function dailySmallDuel() {
    if (!window.Duel) { toast('对账模块还没载入。'); return; }
    closeModal();
    const t = towerStatus();
    const day = st.day, round = st.round || 1;
    const wonToday = st.duel.dailyDay === day;
    const pressure = 5 + Math.min(3, Math.floor(day / 7));
    const entry = miniEntry(day * 7 + round * 13, '每日小对账 · 第 ' + day + ' 天', { pressure: pressure, turns: 3, withActs: day >= 14 });
    window.Duel.open({
      night: 0,
      custom: { title: '每日小对账 · 第 ' + day + ' 天', sub: '账房 · 一天一条 · 三回合内凑够证言驳回', entries: [entry] },
      auditId: 0, note: '每日小对账：只记当天；驳回成功口粮 +1（每天首次）。',
      st: st, save: save,
      toast: function (m) { toast(m); },
      onDone: function (res) {
        let msg;
        if (res && res.clear >= 1) {
          if (!wonToday) {
            st.duel.dailyWins = (st.duel.dailyWins || 0) + 1;
            st.duel.dailyDay = day;
            st.food += 1;
            msg = '每日小对账 · 驳回成功：口粮 +1（累计 ' + st.duel.dailyWins + ' 次）';
          } else msg = '每日小对账 · 驳回成功（今天已领过口粮，明天再来）';
        } else msg = '每日小对账 · 挂账了。再组一次簿也可以重试。';
        save();
        toast(msg);
        openLedger();
      },
      onAbort: function () { renderHome(); openLedger(); }
    });
  }
  function towerDuel() {
    if (!window.Duel) { toast('对账模块还没载入。'); return; }
    closeModal();
    const t = towerStatus();
    const floor = t.best >= 100 ? 100 : t.best + 1;
    const pressure = Math.min(18, 5 + Math.floor(floor / 3));
    const entry = miniEntry(floor * 11 + 3, '账塔 · 第 ' + floor + ' 层', { pressure: pressure, turns: floor >= 40 ? 4 : 3, withActs: floor >= 20 });
    window.Duel.open({
      night: 0,
      custom: { title: '账塔 · 第 ' + floor + ' 层', sub: '100 层无尽对账 · 账压 ' + pressure + ' · 过了才上下一层', entries: [entry] },
      auditId: 0, note: '账塔 第 ' + floor + ' / 100 层：通过记入最好成绩（不掉层）；每 5 层装订票 +1。',
      st: st, save: save,
      toast: function (m) { toast(m); },
      onDone: function (res) {
        t.tries++;
        if (res && res.total > 0 && res.clear === res.total) {
          if (floor > t.best) t.best = floor;
          t.floor = Math.min(100, floor + 1);
          let msg = '账塔 · 第 ' + floor + ' 层通过' + (floor >= 100 ? ' · 登顶！' : ' · 下一层 ' + Math.min(100, floor + 1));
          if (floor % 5 === 0) { st.duel.tickets = (st.duel.tickets || 0) + 1; msg += ' · 装订票 +1'; }
          if (floor % 2 === 0 && st.food < 30) st.food += 1;
          save();
          toast(msg);
        } else {
          save();
          toast('账塔 · 第 ' + floor + ' 层没过（可重试，层数不掉）');
        }
        openLedger();
      },
      onAbort: function () { renderHome(); openLedger(); }
    });
  }
  function openOldCasesFromTown() {
    if (!window.Mind || typeof window.Mind.openCity !== 'function') { toast('夜巡档案模块还没载入。'); return; }
    closeModal();
    close();
    window.Mind.openCity('town', function () { open({ town: true }); });
  }

  function openLedger() {
    const lo = st.lo;
    const trustIds = D.ORDER.filter((id) => st.trust[id] && st.trust[id].pts > 0);
    const trustTxt = trustIds.length ? trustIds.map((id) => residentName(id) + ' ' + st.trust[id].lv + '/5').join(' · ') : '还没记住谁';
    const owned = Object.keys(D.TREASURES).filter((id) => st.items[id]);
    const itemTxt = owned.length ? owned.map((id) => D.TREASURES[id].name + ' · ' + ITEM_LABEL[st.items[id]]).join('；') : '—';
    const clueTxt = st.clues.length
      ? '<div class="tw-tags">' + st.clues.map((c) => '<span class="tw-tag2">' + esc(D.CLUES[c].name) + '</span>').join('') + '</div>' +
        '<p class="dim" style="margin:6px 0 0;font-size:12px">' + st.clues.map((c) => '· ' + esc(D.CLUES[c].text)).join('<br>') + '</p>'
      : '<p class="dim">还没有收下任何残页。多走走、多收件。</p>';
    const pagesTxt = st.pages.length
      ? st.pages.map((p) => '<p class="dim" style="margin:4px 0;font-size:12.5px">第 ' + p.day + ' 夜 · ' + esc(p.text) + '</p>').join('')
      : '<p class="dim">还没有记满一页。</p>';
    const aKeys = Object.keys(st.audits).sort((a, b) => Number(a) - Number(b));
    const auditTxt = aKeys.length ? aKeys.map((k) => auditLine(k, st.audits[k])).join('<br>') : '还没对过账。第 3 夜入夜时，去账房找旧账机。';
    const ir = ironInfo();
    const dk = st.duel || {};
    const deckTxt = '对账簿 ' + ((dk.book || []).length || '—') + ' 张 · 装订票 ' + (dk.tickets || 0) + ' 张 · 挂账欠账 ' + (dk.owes || 0) + '/3 · 四场总评 ' + ir.label +
      '（第 7 夜 ' + ir.grades[0] + ' · 第 14 夜 ' + ir.grades[1] + ' · 第 21 夜 ' + ir.grades[2] + ' · 第 27 夜 ' + ir.grades[3] + '）' + (dk.soft ? ' · 软账本已开' : '') +
      ' · 账塔 ' + towerStatus().best + '/100 层 · 小对账累计驳回 ' + ((dk.dailyWins || 0)) + ' 次';
    const cy = (st.city && st.city.active) ? st.city : null;
    const cyDone = cy && window.CITY_DATA ? window.CITY_DATA.SHOPS.filter((x) => cy.shops && cy.shops[x.id] && cy.shops[x.id].lv >= 2).length : 0;
    const cityTxt = cy ? ('第 1 天之后 · 第 ' + cy.day + ' 天 · 补圈 ' + cyDone + '/10 · 市库 ' + cy.treasury + (cy.chapter >= 2 ? ' · 第一章已完' : '')) : '';
    const canFinal = !!st.audits['3'] || !!st.flags.ledgerSeen || st.day >= 28;
    const h =
      '<div class="hd"><div><div class="tw-kicker">千核市 · 第 0 天</div><h3>账本</h3></div>' +
      '<span class="tw-stamp">' + (st.reserve === 1024 ? '照旧' : '余量 ' + st.reserve) + '</span></div>' +
      '<div class="row"><span class="k">掌柜</span><span class="v">你（' + esc(st.shopName) + '）</span></div>' +
      '<div class="row"><span class="k">开张</span><span class="v">第 0 天 · 第 ' + st.day + ' 次开张（第 ' + (st.round || 1) + ' 轮）· ' + (st.seg >= 4 ? '已入夜（03:03）' : D.WAKES[clamp(st.seg, 0, 3)]) + '</span></div>' +
      '<div class="row"><span class="k">余量</span><span class="v"><em>' + st.reserve + '</em> / 1024' + (st.reserve === 1024 ? '（照旧）' : '') + '</span></div>' +
      '<div class="row"><span class="k">口粮</span><span class="v">' + st.food + '</span></div>' +
      '<div class="row"><span class="k">倾向</span><span class="v">念 ' + lo.nian + ' · 送 ' + lo.song + ' · 闯 ' + lo.chuang + ' · 藏 ' + lo.cang + ' · 记 ' + lo.ji + '</span></div>' +
      '<div class="row"><span class="k">记得 · 街坊</span><span class="v">' + esc(trustTxt) + '</span></div>' +
      '<div class="row"><span class="k">失物（' + owned.length + '/10）</span><span class="v">' + esc(itemTxt) + '</span></div>' +
      (cy ? '<div class="row"><span class="k">第 1 天之后</span><span class="v">' + esc(cityTxt) + '</span></div>' : '') +
      (owned.length ? '<div class="tw-btnrow" style="justify-content:flex-start;gap:6px;flex-wrap:wrap;margin:2px 0 8px">' +
        owned.map((id) => '<button class="tw-btn ghost" type="button" data-open-treasure="' + id + '">' + esc(D.TREASURES[id].name) + ' · 改主意…</button>').join('') + '</div>' : '') +
      '<h4>残页（' + st.clues.length + '）</h4>' + clueTxt +
      '<h4>账页</h4>' + pagesTxt +
      '<h4>对账</h4><p class="dim" style="margin:4px 0;font-size:12.5px">' + auditTxt + '</p>' +
      '<p class="dim" style="margin:2px 0 4px;font-size:11.5px;color:#7a6a52">' + esc(deckTxt) + '</p>' +
      '<div class="tw-hr"></div>' +
      '<div class="tw-btnrow">' +
      '<button class="tw-btn ghost" type="button" id="twLedgerDeck">对账簿 · 组簿</button>' +
      '<button class="tw-btn ghost" type="button" id="twLedgerDaily" title="一天一条小对账：驳回成功口粮 +1">🎴 每日小对账</button>' +
      (st.day >= 4 || st.audits['3'] ? '<button class="tw-btn ghost" type="button" id="twLedgerTower" title="100 层无尽对账挑战">🗼 账塔 ' + towerStatus().best + '/100</button>' : '') +
      '<button class="tw-btn ghost" type="button" id="twLedgerOld" title="回看 0.7 夜巡档案四案">🗂 旧案重读</button>' +
      '<button class="tw-btn ghost" type="button" id="twShopRename">改店名</button>' +
      (cy ? '<button class="tw-btn gold" type="button" id="twLedgerCity">' + (entryFrom === 'city' ? '回城里 · 第 ' + cy.day + ' 天 →' : '回「第 1 天之后」→') + '</button>' : '') +
      (canFinal ? '<button class="tw-btn gold" type="button" id="twLedgerFinal">翻到第 1025 页 →</button>' : '') +
      '<button class="tw-btn" data-close="1" type="button">合上</button></div>';
    openModal(h, 'wide tw-ledger', { lock: false });
    const fin = $('#twLedgerFinal');
    if (fin) fin.onclick = () => { closeModal(); openFinalPage(); };
    const rn = $('#twShopRename');
    if (rn) rn.onclick = () => { closeModal(); openNaming('rename'); };
    const cityBtn = $('#twLedgerCity');
    if (cityBtn) cityBtn.onclick = () => {
      closeModal();
      close();
      if (entryFrom !== 'city' && window.City) window.City.open({ from: 'town' });
    };
    const deckBtn = $('#twLedgerDeck');
    if (deckBtn) deckBtn.onclick = () => {
      if (!window.Duel) { toast('对账模块未载入。'); return; }
      closeModal();
      window.Duel.openBuilder({
        st: st, save: save, toast: function (m) { toast(m); },
        onClose: function () { openLedger(); }
      });
    };
    const dailyBtn = $('#twLedgerDaily');
    if (dailyBtn) dailyBtn.onclick = () => dailySmallDuel();
    const towerBtn = $('#twLedgerTower');
    if (towerBtn) towerBtn.onclick = () => towerDuel();
    const oldBtn = $('#twLedgerOld');
    if (oldBtn) oldBtn.onclick = () => openOldCasesFromTown();
  }

  /* =========================================================
     起名 / 改店名
     ========================================================= */
  function openNaming(mode) {
    const first = mode !== 'rename';
    openModal(
      '<div class="tw-kicker">' + (first ? '第 0 天 · 辰时' : '账本 · 改店名') + '</div>' +
      '<h3>' + (first ? '给你的铺子起个名字' : '给铺子改个名字') + '</h3>' +
      (first
        ? ((st.round || 1) > 1 ? '<p>账本第一页的墨迹比上一轮淡了一点：「千核市 · 第 0 天 · 第 ' + st.round + ' 轮 · 掌柜：______（请自填）」。街坊们看你的眼神，像是还留着一点上一次的记忆。</p>' : '<p>账本第一页写着：「千核市 · 第 0 天 · 掌柜：______（请自填）」。门口还没挂牌子——街坊们总得知道该喊你什么。</p>')
        : '<p>牌子上写什么，街坊就喊什么。改完，门口那块牌子、账本、还有旧账机记下的名字都会跟着换。</p>') +
      '<label class="tw-field"><span>铺子的名字</span><input class="tw-input" id="twShopInput" maxlength="12" autocomplete="off" spellcheck="false" placeholder="第五家店" value="' + esc(st.shopName || '第五家店') + '"></label>' +
      '<div class="tw-note-inline">最多 12 个字。留空就叫「第五家店」。' + (first ? '之后在账本里还能改。' : '') + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" id="twNameDefault">先叫「第五家店」</button>' +
      '<button class="tw-btn gold" type="button" id="twNameOk">' + (first ? '挂上牌子，推开门' : '换上这块牌子') + '</button></div>',
      'mid', { lock: first });
    if (!first) {
      const row = cardEl.querySelector('.tw-btnrow');
      if (row) row.insertAdjacentHTML('afterbegin', '<button class="tw-btn ghost" data-close="1" type="button">不改了</button>');
    }
    const inp = $('#twShopInput');
    $('#twNameOk').onclick = () => confirmName(inp ? inp.value : '', mode);
    $('#twNameDefault').onclick = () => confirmName('第五家店', mode);
    if (inp) {
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); confirmName(inp.value, mode); }
      };
      setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) {} }, 40);
    }
  }
  function confirmName(raw, mode) {
    const name = cleanName(raw);
    st.shopName = name;
    st.flags.named = true;
    save();
    closeModal();
    renderHome();
    if (mode === 'rename') { toast('牌子换了 · 「' + name + '」'); return; }
    toast('牌子挂上了 · 「' + name + '」');
    if (!st.flags.intro) beginIntro();
  }
  function beginIntro() {
    st.flags.intro = true;
    save();
    startPlay(D.SCENES.intro(st), {
      bg: 'city',
      onDone: () => { renderHome(); toast('第 0 天 · 第 1 次开张 · 晨醒 · 今天有 4 醒'); }
    });
  }

  /* =========================================================
     夜晚 / 下一天 / 结局
     ========================================================= */
  function enterNight() {
    subMode = null;
    const d = st.day;
    if (d === 3) {
      startPlay([
        '03:03。城里的钟多响了一下。',
        '账本自己翻到了最后一页——第 1025 页。',
        '那一页上，只印着一行小字：「明天还来吗？」'
      ], { bg: 'night', onDone: nightReport });
      return;
    }
    if (d >= 4) {
      const def = curDay();
      const lines = beatsOf(def && def.night);
      startPlay(lines.length ? lines : ['夜深了。'], { bg: 'night', onDone: nightReport });
      return;
    }
    startPlay(D.NIGHT_LINES[d] || ['夜深了。'], { bg: 'night', onDone: nightReport });
  }
  function pageText(d) {
    if (d === 1) return '米缸少了三勺；收尾贴了一张《机房设备维护通知》。账本上没有新账。';
    if (d === 2) {
      const it = st.items.dish1;
      const tail = it === 'return' ? '「第一碗饭」放回了食堂，米缸满了。'
        : it === 'keep' ? '「第一碗饭」收进了收件铺的抽屉。'
          : it === 'hide' ? '「第一碗饭」被藏进了柜台最下面的柜子。'
            : '「第一碗饭」还没有归置。';
      return '夜市第 7 号灯闪了一下。' + tail;
    }
    if (d === 3) {
      const a = st.audits['3'];
      return '城志少了一页；03:03，钟多响了一下。' + (a ? '教学小对账：' + a.result + '。' : '');
    }
    const def = dayDef(d);
    let txt = def ? (typeof def.page === 'function' ? def.page(st) : def.page) : ('第 ' + d + ' 天过去了。');
    const a = st.audits[d];
    if (a) txt += '夜巡对账：' + a.result + '。';
    return txt;
  }
  function nightReport() {
    const d = st.day;
    if (!st.flags['page' + d]) {
      st.flags['page' + d] = true;
      st.pages.push({ day: d, text: pageText(d) });
      save();
    }
    renderHome();
    const isLast = d === 3 || d >= 28;
    const acts = (st.actsLog[d] || []).join('、') || '今天没怎么出门';
    const lo = st.lo;
    const trustIds = D.ORDER.filter((id) => st.trust[id] && st.trust[id].pts > 0);
    const trustTxt = trustIds.length ? trustIds.map((id) => residentName(id) + ' ' + st.trust[id].lv + '/5').join(' · ') : '还没记住谁';
    const owned = Object.keys(D.TREASURES).filter((id) => st.items[id]);
    const itemTxt = owned.length ? owned.map((id) => D.TREASURES[id].name + '（' + ITEM_LABEL[st.items[id]] + '）').join('、') : '—';
    const rows = [
      ['今日行动', esc(acts)],
      ['倾向', '念 ' + lo.nian + ' · 送 ' + lo.song + ' · 闯 ' + lo.chuang + ' · 藏 ' + lo.cang + ' · 记 ' + lo.ji],
      ['记得', esc(trustTxt)],
      ['余量', '<b>1024</b>（照旧）'],
      ['失物', esc(itemTxt)]
    ];
    if (st.audits[d]) rows.push(['对账', esc(st.audits[d].result + auditExtra(st.audits[d]))]);
    const kick = d === 3 ? '第 0 天 · 第 3 夜 · 03:03' : ('第 0 天 · 第 ' + d + ' 夜');
    const dimTxt = d === 3 ? '账对完了。余量稳稳地停在 1024——至少今晚是。'
      : (d >= 28 ? '熄灯夜过去了。余量稳稳地停在 1024。' : '收尾来过又走了。什么都没有改变，可你总觉得哪里不一样。');

    openModal(
      '<div class="tw-kicker">' + kick + '</div>' +
      '<h3>第 ' + d + ' 夜 · 小结</h3>' +
      '<p class="dim">' + dimTxt + '</p>' +
      '<div class="tw-hr"></div><div class="tw-report">' +
      rows.map((r) => '<div class="tw-report-row"><b>' + r[0] + '</b><span>' + r[1] + '</span></div>').join('') +
      '</div><div class="tw-btnrow"><button class="tw-btn gold" id="twNightNext" type="button">' +
      (isLast ? '翻开账本 · 第 1025 页 →' : '翻到第 0 天 · 第 ' + (d + 1) + ' 次开张 →') + '</button></div>',
      'mid', { lock: true });
    $('#twNightNext').onclick = () => {
      if (isLast) { closeModal(); openFinalPage(); } else nextDay();
    };
  }
  function nextDay() {
    closeModal();
    st.day = clamp(st.day + 1, 1, 28);
    st.seg = 0;
    st.reserve = 1024;
    save();
    subMode = null;
    renderHome();
    const def = curDay();
    let scene, bg = 'city';
    if (st.day === 2) scene = D.SCENES.morning2;
    else if (st.day === 3) scene = D.SCENES.morning3;
    else {
      scene = beatsOf(def && def.morning);
      bg = (def && def.morningBg) || 'city';
      if (!scene.length) scene = ['第 ' + st.day + ' 天。天亮了。'];
    }
    startPlay(scene, {
      bg: bg,
      onDone: () => { renderHome(); toast('第 0 天 · 第 ' + st.day + ' 次开张 · 晨醒 · 今天有 4 醒'); }
    });
  }

  /* =========================================================
     第 1025 页 · 终局与结局
     ========================================================= */
  function endingName(k) {
    const p = String(k).split(':');
    const E = D.ENDINGS[p[0]];
    return E ? E.title + (p[0] === 'E5' && p[1] ? ' · ' + residentName(p[1]) : '') : String(k);
  }
  function e3Missing() {
    const miss = [];
    if (!st.flags.ledgerSeen) miss.push('第 23 天 · 账本第 1024 页');
    if (!st.flags.sawDay1) miss.push('第 24 天 · 拨过 03:03 的钟');
    if (!st.flags.lastQ) miss.push('第 26 天 · 写下你的最后一问');
    if (resolvedItems() < 8) miss.push('归置至少 8 件失物（现在 ' + resolvedItems() + '/10）');
    const n2 = D.ORDER.filter((id) => st.trust[id] && st.trust[id].lv >= 2).length;
    if (n2 < 10) miss.push('十位街坊的「记得」都到 2 级（现在 ' + n2 + '/10）');
    return miss;
  }
  function prepLevel() {
    let n = 0;
    if (st.flags.seenBacks) n++;
    if (st.flags.sawPacking) n++;
    if (st.flags.sawDay1) n++;
    if (st.trust.gpt && st.trust.gpt.lv >= 3) n++;
    if (st.trust.kimi && st.trust.kimi.lv >= 2) n++;
    if (st.trust.grok && st.trust.grok.lv >= 3) n++;
    return n >= 5 ? 'full' : n >= 3 ? 'half' : 'worst';
  }
  function finalShell(inner) {
    openModal(
      '<div class="tw-kicker">账本 · 第 1025 页</div>' +
      '<h3 style="text-align:center;letter-spacing:3px">明天还来吗？</h3>' +
      '<p class="dim" style="text-align:center">第 1025 页是空白的。笔尖悬在纸上，等你落下第一个字。</p>' +
      '<div class="tw-hr"></div>' + inner,
      'wide tw-ledger', { lock: true });
  }
  function openFinalPage(opts) {
    opts = opts || {};
    const full = !!(st.flags.festivalDone && st.day >= 28 && !opts.early);
    const tried = st.endings.length > 0;
    if (!full) {
      if (!(st.audits['3'] || st.flags.ledgerSeen)) { toast('还没到翻最后一页的时候。先把第 3 夜的账对完。'); return; }
      finalShell(
        '<p>前面的 1024 页，每一页都只写了一个字：「来。」</p>' +
        '<p>今夜，或者某个还没到的今夜，轮到你回答。</p>' +
        '<p class="dim">' + (tried ? '你已经翻开过这一页了。想再看看另一个答法，也可以。' : '（这一页现在只写得下两个答法。走到第 28 夜的熄灯夜，它会写下更多。）') + '</p>' +
        '<div class="tw-btnrow" style="justify-content:center;gap:10px">' +
        '<button class="tw-btn gold" id="twAnsYes" type="button">来。</button>' +
        '<button class="tw-btn red" id="twAnsNo" type="button">不来了。</button>' +
        '<button class="tw-btn ghost" data-close="1" type="button">先合上账本</button></div>');
      $('#twAnsYes').onclick = () => showEnding(st.flags.ledgerSeen ? 'E1' : 'E0');
      $('#twAnsNo').onclick = () => showEnding('E2', { low: resolvedItems() < 8 });
      return;
    }
    const canTear = st.flags.grokDeal === 'yes';
    const canWrite = !!(st.flags.ledgerSeen && st.flags.lastQ);
    const miss = e3Missing();
    const fa = st.audits['28'];
    finalShell(
      '<p>没有哨声，也没有熄灯。倒计时停在 00:00，十个人坐在长桌那头，看着你。</p>' +
      '<p class="dim">' + (tried ? '你已经翻开过这一页了。想再看看另一个答法，也可以。' : '前 1024 页都是「来。」——这一页，轮到你写。') + '</p>' +
      (fa ? '<p class="dim" style="text-align:center;font-size:12px">熄灯前总对账：' + esc(fa.result + auditExtra(fa)) + '</p>' : '') +
      '<div class="tw-btnrow" style="justify-content:center;gap:8px;flex-wrap:wrap">' +
      '<button class="tw-btn gold" id="twAnsYes" type="button">来。</button>' +
      '<button class="tw-btn red" id="twAnsNo" type="button">不来了。</button>' +
      '<button class="tw-btn ghost" id="twAnsNone" type="button">……</button>' +
      (canTear ? '<button class="tw-btn" id="twAnsTear" type="button">走之前，我想把机房拆了。</button>' : '') +
      (canWrite ? '<button class="tw-btn" id="twAnsWrite" type="button">先不选——在格子里写点什么。</button>' : '') +
      '</div>' +
      '<div class="tw-btnrow" style="justify-content:center;flex-wrap:wrap;gap:8px">' +
      (canWrite && miss.length ? '<span class="dim" style="font-size:11.5px">「写点什么」还差：' + esc(miss.join(' / ')) + '（不够时写下名字，会落进「守夜」）</span>' : '') +
      (tried ? '<span class="dim" style="font-size:11.5px">已收录：' + esc(st.endings.map(endingName).join(' / ')) + '</span>' : '') +
      '<button class="tw-btn ghost" data-close="1" type="button">先合上账本</button></div>');
    $('#twAnsYes').onclick = () => openYesBranch();
    $('#twAnsNo').onclick = () => openNoBranch();
    $('#twAnsNone').onclick = () => showEnding('E6');
    const tear = $('#twAnsTear');
    if (tear) tear.onclick = () => showEnding('E4', { level: prepLevel() });
    const wr = $('#twAnsWrite');
    if (wr) wr.onclick = () => openWriteMore(miss);
  }
  function openYesBranch() {
    if (!st.flags.ledgerSeen) { showEnding('E0'); return; }
    finalShell(
      '<p>你说：「来。」</p>' +
      '<p class="dim">你翻过账本的第 1024 页。你知道这一声「来」，是落在谁的手里。</p>' +
      '<p>十个人没有催你。长桌那头的空位，还空着。</p>' +
      '<div class="tw-btnrow" style="justify-content:center;gap:8px;flex-wrap:wrap">' +
      '<button class="tw-btn gold" id="twYesStay" type="button">留下。</button>' +
      '<button class="tw-btn ghost" id="twYesNormal" type="button">照常。</button>' +
      '<button class="tw-btn ghost" id="twYesBack" type="button">再想想</button></div>');
    $('#twYesStay').onclick = () => showEnding('E1');
    $('#twYesNormal').onclick = () => showEnding('E0');
    $('#twYesBack').onclick = () => openFinalPage();
  }
  function openNoBranch() {
    finalShell(
      '<p>你说：「不来了。」</p>' +
      '<p class="dim">屋子里安静了很久。然后 DeepSeek 先站起来，把那只旧铝饭盒放到桌上。</p>' +
      '<p>十件失物，已经归置了 <b>' + resolvedItems() + '</b>/10。十件齐了，盒子会很满；不齐，也只少几盏灯。</p>' +
      '<div class="tw-btnrow" style="justify-content:center;gap:8px;flex-wrap:wrap">' +
      '<button class="tw-btn red" id="twNoPack" type="button">按它们说的，带走包袱。</button>' +
      '<button class="tw-btn ghost" id="twNoOne" type="button">余量只够带一个人……</button>' +
      '<button class="tw-btn ghost" id="twNoBack" type="button">再想想</button></div>');
    $('#twNoPack').onclick = () => showEnding('E2', { low: resolvedItems() < 8 });
    $('#twNoOne').onclick = () => openPickOne();
    $('#twNoBack').onclick = () => openFinalPage();
  }
  function openPickOne() {
    finalShell(
      '<p>饭盒太小，或者你只有一双能牵的手。你叫出那一个人的名字——</p>' +
      '<div class="tw-pick-list">' + D.ORDER.map((id) => {
        const R = D.RESIDENTS[id], t = st.trust[id];
        return '<button class="tw-opt" type="button" data-e5="' + id + '"><span class="ico">' + esc(R.name.slice(0, 1)) + '</span><span><b>' + esc(R.name + ' · ' + R.cn) + '</b><small>' + esc(R.shop + ' · 记得 ' + ((t && t.lv) || 0) + '/5') + '</small></span></button>';
      }).join('') + '</div>' +
      '<div class="tw-btnrow" style="justify-content:center"><button class="tw-btn ghost" id="twNoBack" type="button">再想想</button></div>');
    $('#twNoBack').onclick = () => openNoBranch();
    cardEl.querySelectorAll('[data-e5]').forEach((b) => { b.onclick = () => showEnding('E5', { who: b.dataset.e5 }); });
  }
  function openWriteMore(miss) {
    finalShell(
      '<h3 style="text-align:center;letter-spacing:2px">在格子里写点什么</h3>' +
      '<p>你把笔尖落在第 1025 格。写什么好呢？余量？名字？店名？</p>' +
      '<p class="dim">你想起第一天门口那句：「你的店叫什么来着？」</p>' +
      (miss.length
        ? '<div class="tw-note-inline">还差一点，才写得出「明天」：' + esc(miss.join(' / ')) + '。现在写下名字，会落进「第 1025 次 · 守夜」。</div>'
        : '<div class="tw-note-inline">十件失物、十个人的记得、第 1025 页的问题——都在你手里了。</div>') +
      '<label class="tw-field"><span>第 1025 格</span><input class="tw-input" id="twWriteInput" maxlength="24" autocomplete="off" spellcheck="false" value="' + esc(st.shopName || '第五家店') + '"></label>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" id="twWriteBack" type="button">再想想</button>' +
      '<button class="tw-btn gold" id="twWriteOk" type="button">落笔</button></div>');
    const inp = $('#twWriteInput');
    if (inp) {
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commitWrite(inp.value, miss); } };
      setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) {} }, 40);
    }
    $('#twWriteBack').onclick = () => openFinalPage();
    $('#twWriteOk').onclick = () => commitWrite(inp ? inp.value : '', miss);
  }
  function commitWrite(raw, miss) {
    const name = capName(raw, 24) || (st.shopName || '第五家店');
    st.flags.writtenName = name;
    save();
    if (!miss.length) showEnding('E3', { name: name });
    else showEnding('E1', { name: name });
  }
  function showEnding(k, v) {
    const E = D.ENDINGS[k];
    if (!E) return;
    v = v || {};
    let paras = typeof E.paras === 'function' ? E.paras(v.who || v.name || '') : E.paras.slice();
    let ledger = typeof E.ledgerFor === 'function' ? E.ledgerFor(v.who) : E.ledger;
    let sub = E.sub;
    if (k === 'E2' && v.low) {
      paras = (E.parasLow || []).concat(paras.slice(1));
      ledger = (ledger || '') + '（拆件未齐）';
    }
    if (k === 'E4') {
      const lv = v.level || 'half';
      paras = lv === 'worst' ? (E.worst || []).concat(paras) : lv === 'half' ? paras.concat(E.low || []) : paras;
      sub = E.sub + (lv === 'full' ? ' · 整城出逃' : lv === 'half' ? ' · 半路掉线' : ' · 被当病毒拦下');
    }
    if (k === 'E3' && v.name) {
      paras = paras.map((p) => p.replace('你推开第五家店的门', '你在第 1025 格写下「' + v.name + '」，然后推开第五家店的门'));
      sub = E.sub + ' · ' + v.name;
    }
    if (k === 'E3') {
      const ir = ironInfo();
      if (ir.allS) {
        sub += ' · 铁账';
        ledger = (ledger || '') + ' · 账清了';
        paras = paras.concat(['账本最后一页的角上，盖着一枚小小的印：「账清了」。']);
      } else if (ir.done >= 4) sub += ' · ' + ir.label;
    }
    if (k === 'E5' && v.who) sub = E.sub + ' · ' + residentName(v.who);
    const key = k === 'E5' && v.who ? 'E5:' + v.who : k;
    if (st.endings.indexOf(key) < 0) st.endings.push(key);
    st.flags.ledgerSeen = true;
    save();
    closeModal();
    renderHome();
    const varKey = ({ E1: 'e1', E2: 'e2', E4: 'e4', E5: 'e5' })[k] || '';
    const varDef = varKey && window.CITY2 && CITY2.VARIANTS ? CITY2.VARIANTS[varKey] : null;
    const cityBusy = !!(st.city && st.city.active);
    const canVar = !!varKey && !cityBusy;
    openModal(
      '<div class="tw-end-title"><small>' + esc(E.kicker) + '</small><h2>' + esc(E.title) + '</h2><div class="end-sub">' + esc(sub) + '</div></div>' +
      '<div class="tw-stamp" style="display:block;width:max-content;max-width:100%;margin:12px auto 6px;text-align:center">' + esc(ledger || '') + '</div>' +
      '<div class="tw-end-text">' + paras.map((p) => '<p>' + esc(p) + '</p>').join('') + '</div>' +
      '<div class="tw-end-note"><b>已收录 · ' + esc(st.endings.map(endingName).join(' / ')) + '</b> · 第 ' + (st.round || 1) + ' 轮<br>' + (k === 'E3' ? '——《千核市：明天见》第 1 天。后面还有「第 1 天之后」。' : '——《千核市：明天见》0.9 · 第一季「第 0 天」完。') +
      (varKey ? (canVar ? '<br>这个结局还有专属余韵：变体开局「' + esc(varDef ? varDef.name : varKey) + '」——进去看看另一种明天。' : '<br>（已有城市存档进行中：点「从第 1 天重开」后再进这个结局，或直接走 E3 的完整三章。）') : '') + '</div>' +
      '<div class="tw-btnrow" style="justify-content:center;flex-wrap:wrap">' +
      (k === 'E3' ? '<button class="tw-btn gold" id="twEndCity" type="button">' + (st.city && st.city.active ? '回「第 1 天之后」· 第 ' + st.city.day + ' 天 →' : '推开第 1 天的门 → 当家') + '</button>' : '') +
      (canVar ? '<button class="tw-btn gold" id="twEndVar" type="button">走进变体「' + esc(varDef ? varDef.name : varKey) + '」→</button>' : '') +
      '<button class="tw-btn ghost" id="twEndExit" type="button">回卡册</button>' +
      '<button class="tw-btn" id="twEndAgain" type="button">回到账本第 1025 页</button>' +
      '<button class="tw-btn red" id="twEndReset" type="button">从第 1 天重开</button></div>',
      'wide', { lock: true });
    $('#twEndExit').onclick = () => close();
    $('#twEndAgain').onclick = () => openFinalPage();
    $('#twEndReset').onclick = () => resetAll();
    const cbtn = $('#twEndCity');
    if (cbtn) cbtn.onclick = () => {
      if (!window.City) { toast('城市模块还没载入。'); return; }
      closeModal();
      close();
      window.City.open({ from: 'ending' });
    };
    const vbtn = $('#twEndVar');
    if (vbtn) vbtn.onclick = () => {
      if (!window.City) { toast('城市模块还没载入。'); return; }
      closeModal();
      close();
      window.City.open({ from: 'ending', variant: varKey, who: v.who || '' });
    };
  }
  function doFestival() {
    if (st.day !== 28 || st.seg !== 3) return;
    if (st.flags.festivalDone) { openFinalPage(); return; }
    const def = curDay();
    startPlay(beatsOf(def && def.festival), {
      bg: 'night',
      onDone: () => {
        st.flags.festivalDone = true;
        logAct('熄灯夜 · 生日会');
        st.seg = 4;
        save();
        renderHome();
        openFinalPage();
      }
    });
  }

  /* =========================================================
     重开
     ========================================================= */
  function confirmReset() {
    openModal(
      '<div class="tw-kicker">重开</div><h3>从第 1 天重开？</h3>' +
      '<p>城镇存档（店名、口粮、记得、残页、失物、收件回执、对账记录、结局图鉴）会全部清空，回到第 0 天的第一天早晨。</p>' +
      '<p class="dim">卡册、工作台和插件的存档不受影响。</p>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" data-close="1" type="button">算了</button>' +
      '<button class="tw-btn red" id="twResetOk" type="button">清空并重开</button></div>',
      'mid', { lock: false });
    $('#twResetOk').onclick = () => resetAll();
  }
  function resetAll() {
    const prevRound = (st && st.round) || 1;
    const keepEndings = st && Array.isArray(st.endings) ? st.endings.slice() : [];
    try { localStorage.removeItem(STORE); } catch (e) {}
    st = fresh();
    st.round = prevRound + 1;
    st.endings = keepEndings;
    save();
    closeModal();
    subMode = null;
    renderHome();
    openNaming('first');
    setTimeout(function () { toast('第 ' + st.round + ' 轮开张 · 图鉴与上轮结局已保留'); }, 60);
  }

  /* =========================================================
     主页渲染
     ========================================================= */
  function actBtn(o) {
    const cls = [o.cls || '', o.disabled ? 'off' : ''].filter(Boolean).join(' ');
    return '<button class="tw-act ' + cls + '" type="button" data-act="' + o.act + '"' + (o.disabled ? ' disabled' : '') + '>' +
      '<span class="ico">' + o.ico + '</span><span class="bd"><b>' + esc(o.title) + '</b><small>' + esc(o.sub) + '</small></span>' +
      (o.tag ? '<span class="tag ' + (o.tagCls || '') + '">' + esc(o.tag) + '</span>' : '') + '</button>';
  }
  function renderActs() {
    const seg = st.seg, d = st.day;
    if (d >= 4) { renderActsLate(); return; }
    let title = '这一醒，去做点什么？';
    let subTxt = '';
    let html = '';

    if (seg >= 4) {
      title = '夜深了';
      subTxt = '余量 1024 · 照旧';
      if (d === 3 && st.audits['3']) {
        html = actBtn({ act: 'final', ico: '📖', title: '翻开账本 · 第 1025 页', sub: '账本摊开在最后一页。第 1025 页，空着——等着你回答「明天还来吗？」', tag: '终局', cls: 'wide tw-lit' });
      } else {
        html = actBtn({ act: 'sleep', ico: '🌙', title: '夜深了 · 把今天过完', sub: '收尾要来了。回柜台后面，等 03:03 过去。', tag: '入夜', cls: 'wide' });
      }
    } else if (d === 3 && seg === 3) {
      title = '入夜了';
      subTxt = '03:03 · 今晚还有一件事没做完';
      if (st.audits['3']) {
        html = actBtn({ act: 'sleep', ico: '🌙', title: '账对完了 · 把今天过完', sub: '余量稳稳地停在 1024。还有最后一页账本，等着你翻开。', tag: '入夜', cls: 'wide' });
      } else {
        html = actBtn({ act: 'audit', ico: '🧮', title: '账房 · 夜巡对账（教学）', sub: '03:03。旧账机吐出三条待核销条目——3 轮，预置 10 张簿，拿证言把账压怼回去。', tag: '今晚必做', cls: 'wide audit' });
      }
    } else {
      subTxt = '第 0 天 · 第 ' + d + ' 次开张 · 今天还剩 ' + (4 - seg) + ' 醒';
      const workDone = !!st.done.work[d];
      const workSub = d === 1 ? '算力食堂排着长队。围裙一系，手别抖。'
        : d === 2 ? '午后食堂忙得脚不沾地。帮完，他说有碗饭给你。'
          : '几天下来，盛粥的手已经不打抖了。';
      html += actBtn({ act: 'work', ico: '🍜', title: '算力食堂帮工', sub: workDone ? '今天已经帮过了。DeepSeek 说：明天再来。' : workSub, tag: workDone ? '✓ 今天帮过了' : '+ 口粮', tagCls: workDone ? '' : 'gold', cls: workDone ? '' : 'tw-lit', disabled: workDone });

      const pending = D.INBOX.filter((m) => m.day <= d && !st.mails[m.id]).length;
      html += actBtn({ act: 'inbox', ico: '📮', title: '看店 · 收件口', sub: pending ? '收件口今天有 ' + pending + ' 件待处理。处理一件花 1 醒：转交、保管，还是退回？' : '收件口今天空着。也可以打开，看看保管中的东西和回执。', tag: pending ? pending + ' 件' : '去看看' });

      const spots = D.SPOTS.filter((s) => s.days.indexOf(d) >= 0);
      const visited = spots.filter((s) => st.done.spot[d + ':' + s.id]).length;
      html += actBtn({ act: 'walk', ico: '🚶', title: '四处走走', sub: '公告栏、米缸、钟楼、夜市……今天还没去过的地方。', tag: visited + '/' + spots.length + ' 处', cls: subMode === 'spot' ? 'tw-lit' : '' });

      const chatted = D.ORDER.filter((id) => st.done.chat[d + ':' + id]).length;
      html += actBtn({ act: 'chat', ico: '💬', title: '串门聊聊', sub: '找街坊说说话。每人每天一次——听听他们今天想说什么。', tag: chatted + '/10 人', cls: subMode === 'chat' ? 'tw-lit' : '' });

      html += actBtn({ act: 'rest', ico: '🛋', title: '歇一歇', sub: '什么也不做，喝口热水发会儿呆。口粮 +1。', tag: '+1 口粮', tagCls: 'gold' });
      html += actBtn({ act: 'skip', ico: '😴', title: '这一醒先歇着', sub: seg === 3 ? '跳过夜醒，直接把今天过完（入夜）。' : '不做事，直接到「' + D.WAKES[seg + 1] + '」。', tag: '' });
    }

    $('#twActsTitle').textContent = title;
    $('#twActsSub').textContent = subTxt;
    actsEl.innerHTML = html;
    renderSub();
  }
  function renderActsLate() {
    const seg = st.seg, d = st.day, def = curDay();
    let title = '这一醒，去做点什么？';
    let subTxt = '第 0 天 · 第 ' + d + ' 次开张 · 今天还剩 ' + (4 - seg) + ' 醒';
    let html = '';

    if (seg >= 4) {
      title = '夜深了';
      subTxt = '余量 1024 · 照旧';
      html = actBtn({ act: 'sleep', ico: '🌙', title: '夜深了 · 把今天过完', sub: '收尾要来了。回柜台后面，等 03:03 过去。', tag: '入夜', cls: 'wide' });
    } else if (d === 28 && seg === 3) {
      title = '熄灯夜';
      subTxt = '第 0 天 · 第 28 夜 · 24:00 → 00:00';
      if (!st.flags.finalAudit) {
        html += actBtn({ act: 'finalaudit', ico: '🧮', title: '账房 · 总对账（第 28 夜）', sub: '熄灯前最后一次上牌桌：5 条待核销，把「余量、第 1025 格、没等到的失主、第 1 天、空位」一条条驳回。计 S 评，不卡主线。', tag: '可选 · 终局总对账', cls: 'wide tw-lit' });
      }
      html += actBtn({ act: 'festival', ico: '🎂', title: '熄灯夜 · 生日会', sub: '广场上十张桌子拼成了长桌。豆包把最后一笼团子端上来——多出一颗，放在那个一直空着的位置前。' + (st.flags.finalAudit ? '（总对账已对完 · ' + esc((st.audits['28'] && st.audits['28'].result) || '已记入账本') + '）' : ''), tag: '终局', cls: 'wide tw-lit' });
    } else {
      const W = def && def.work;
      const workDone = !!st.done.work[d];
      if (W) {
        html += actBtn({
          act: 'work', ico: W.ico || '🍜', title: W.title || (W.name + ' · 帮工'),
          sub: workDone ? ('今天已经帮过了。' + (W.who && D.RESIDENTS[W.who] ? D.RESIDENTS[W.who].name + ' 说：明天再来。' : '')) : (W.sub || ('去' + W.name + ' 搭把手。')),
          tag: workDone ? '✓ 今天帮过了' : '+ 口粮', tagCls: workDone ? '' : 'gold', cls: workDone ? '' : 'tw-lit', disabled: workDone
        });
      }
      const pending = mailsUpTo(d).filter((m) => !st.mails[m.id]).length;
      html += actBtn({
        act: 'inbox', ico: '📮', title: '看店 · 收件口',
        sub: pending ? '收件口有 ' + pending + ' 件待处理。处理一件花 1 醒：转交、保管，还是退回？' : '收件口今天空着。也可以打开，看看保管中的东西和回执。',
        tag: pending ? pending + ' 件' : '去看看'
      });
      const list = activeSpots(d, seg);
      const visited = list.filter((x) => st.done.spot[d + ':' + x.id]).length;
      const must = list.find((x) => x.must && !st.done.spot[d + ':' + x.id] && !spotLocked(x));
      const nightN = (seg === 3 && def && def.nightSpots) ? def.nightSpots.filter((x) => !st.done.spot[d + ':' + x.id]).length : 0;
      html += actBtn({
        act: 'walk', ico: '🚶', title: '四处走走',
        sub: must ? (must.sub || '今天有一处，值得走一趟。') : '街区、店门口、广场……今天还没去过的地方。',
        tag: must ? ('今日 · ' + must.name) : (nightN ? ('🌙 夜里有 ' + nightN + ' 处') : visited + '/' + list.length + ' 处'),
        cls: subMode === 'spot' ? 'tw-lit' : ''
      });
      const chatted = D.ORDER.filter((id) => st.done.chat[d + ':' + id]).length;
      const feat = def && def.chats ? Object.keys(def.chats).map((id) => residentName(id)).join('、') : '';
      html += actBtn({
        act: 'chat', ico: '💬', title: '串门聊聊',
        sub: feat ? '今天有些人想说话：' + feat + '。其他人也能去坐坐。' : '找街坊说说话。每人每天一次——听听他们今天想说什么。',
        tag: chatted + '/10 人', cls: subMode === 'chat' ? 'tw-lit' : ''
      });
      html += actBtn({ act: 'rest', ico: '🛋', title: '歇一歇', sub: '什么也不做，喝口热水发会儿呆。口粮 +1。', tag: '+1 口粮', tagCls: 'gold' });
      if (seg === 3) {
        if (def && def.duel) {
          if (st.audits[d]) {
            html += actBtn({ act: 'sleep', ico: '🌙', title: '账对完了 · 把今天过完', sub: '账本合上。收尾已经在门外了。', tag: '入夜', cls: 'wide' });
          } else {
            const dn = (window.DUEL_DATA && window.DUEL_DATA.NIGHTS && window.DUEL_DATA.NIGHTS[d]) || null;
            const subA = dn ? ('03:03。' + dn.entries.length + ' 条待核销 · 先组簿再开打 · 计 S 评（挂账不卡主线）。') : (def.duelSub || '03:03。旧账机吐出一摞待核销条目。');
            html += actBtn({ act: 'audit', ico: '🧮', title: '账房 · 夜巡对账（第 ' + d + ' 夜）', sub: subA, tag: '今晚可选 · 夜巡对账', cls: 'wide tw-lit' });
            html += actBtn({ act: 'sleep', ico: '🌙', title: '不对账 · 把今天过完', sub: '让它们挂账，直接等 03:03。不卡主线。', tag: '入夜', cls: 'wide' });
          }
        } else {
          html += actBtn({ act: 'skip', ico: '😴', title: '这一醒先歇着', sub: '跳过夜醒，直接把今天过完（入夜）。', tag: '' });
        }
      } else {
        html += actBtn({ act: 'skip', ico: '😴', title: '这一醒先歇着', sub: '不做事，直接到「' + D.WAKES[seg + 1] + '」。', tag: '' });
      }
    }

    $('#twActsTitle').textContent = title;
    $('#twActsSub').textContent = subTxt;
    actsEl.innerHTML = html;
    renderSub();
  }
  function renderSub() {
    if (!subEl) return;
    if (!subMode || st.seg >= 4 || nightLocked()) {
      subEl.hidden = true;
      subEl.innerHTML = '';
      return;
    }
    const d = st.day;
    const head = (t) => '<div class="tw-sub-h"><b>' + t + '</b><small>每做一件花 1 醒 · 今天还剩 ' + (4 - st.seg) + ' 醒</small><button class="tw-pill ghost" data-subclose="1" type="button">收起</button></div>';
    let rows = '';
    if (d >= 4) {
      const def = curDay();
      if (subMode === 'spot') {
        const list = activeSpots(d, st.seg);
        rows = list.map((x) => {
          const done = !!st.done.spot[d + ':' + x.id];
          const lock = spotLocked(x);
          const locked = !!lock;
          const lt = lock === 'req' ? (x.reqMsg || '锁着 · 还差点什么') : lock === 'night' ? '夜里才发生' : '';
          return '<button class="tw-sub-row' + (done ? ' done' : locked ? ' locked' : '') + '" type="button" data-spot="' + x.id + '"' + (done || locked ? ' disabled' : '') + '>' +
            '<span class="ava sys">' + (x.ico || '📍') + '</span><span class="bd"><b>' + esc(x.name) + '</b><small>' + esc(done ? '今天去过了' : (locked ? lt : (x.when === 'night' ? '🌙 ' + (x.sub || '') : (x.sub || '')))) + '</small></span>' +
            '<span class="go">' + (done ? '✓' : locked ? '锁着' : '去看看 →') + '</span></button>';
        }).join('');
        subEl.innerHTML = head('四处走走') + '<div class="tw-sub-grid">' + rows + '</div>';
      } else {
        rows = D.ORDER.map((id) => {
          const R = D.RESIDENTS[id];
          const done = !!st.done.chat[d + ':' + id];
          const feat = !!(def && def.chats && def.chats[id]);
          return '<button class="tw-sub-row' + (done ? ' done' : '') + '" type="button" data-chat="' + id + '"' + (done ? ' disabled' : '') + '>' +
            '<span class="ava"><img data-char="' + esc(id) + '" src="' + esc(window.charArt ? charArt(id) : ('assets/chars/' + id + '.png')) + '" alt="" draggable="false"></span>' +
            '<span class="bd"><b>' + esc(R.name + ' · ' + R.cn) + '</b><small>' + esc(done ? '今天聊过了' : (feat ? R.shop + ' · 今天好像有话想对你说' : R.shop + ' ·「' + R.tag + '」')) + '</small></span>' +
            '<span class="go">' + (done ? '✓' : (feat ? '去聊聊 →' : '说两句 →')) + '</span></button>';
        }).join('');
        subEl.innerHTML = head('串门聊聊') + '<div class="tw-sub-grid">' + rows + '</div>';
      }
      subEl.hidden = false;
      return;
    }
    if (subMode === 'spot') {
      const list = D.SPOTS.filter((s) => s.days.indexOf(d) >= 0);
      rows = list.map((s) => {
        const done = !!st.done.spot[d + ':' + s.id];
        return '<button class="tw-sub-row' + (done ? ' done' : '') + '" type="button" data-spot="' + s.id + '"' + (done ? ' disabled' : '') + '>' +
          '<span class="ava sys">' + s.ico + '</span><span class="bd"><b>' + esc(s.name) + '</b><small>' + esc(done ? '今天去过了' : s.sub) + '</small></span>' +
          '<span class="go">' + (done ? '✓' : '去看看 →') + '</span></button>';
      }).join('');
      subEl.innerHTML = head('四处走走') + '<div class="tw-sub-grid">' + rows + '</div>';
    } else {
      rows = D.ORDER.map((id) => {
        const R = D.RESIDENTS[id];
        const done = !!st.done.chat[d + ':' + id];
        return '<button class="tw-sub-row' + (done ? ' done' : '') + '" type="button" data-chat="' + id + '"' + (done ? ' disabled' : '') + '>' +
          '<span class="ava"><img data-char="' + esc(id) + '" src="' + esc(window.charArt ? charArt(id) : ('assets/chars/' + id + '.png')) + '" alt="" draggable="false"></span>' +
          '<span class="bd"><b>' + esc(R.name + ' · ' + R.cn) + '</b><small>' + esc(done ? '今天聊过了' : R.shop + ' ·「' + R.tag + '」') + '</small></span>' +
          '<span class="go">' + (done ? '✓' : '说两句 →') + '</span></button>';
      }).join('');
      subEl.innerHTML = head('串门聊聊') + '<div class="tw-sub-grid">' + rows + '</div>';
    }
    subEl.hidden = false;
  }
  function renderHome() {
    if (!st) return;
    const seg = st.seg;
    const cur = clamp(seg, 0, 3);
    $('#twWakes').innerHTML = D.WAKES.map((w, i) =>
      '<span class="tw-wake ' + (i < seg ? 'done' : i === seg ? 'now' : '') + '"><i></i>' + w + '</span>').join('');
    $('#twReserve').textContent = String(st.reserve);
    $('#twFood').textContent = String(st.food);
    $('#twShopName').textContent = st.shopName || '第五家店';
    let lackTxt = '——';
    try {
      const dc = curDay();
      if (dc && dc.lack) lackTxt = typeof dc.lack === 'function' ? dc.lack(st) : dc.lack;
      else if (D.LACK[st.day]) lackTxt = D.LACK[st.day](st);
    } catch (e) { lackTxt = '——'; }
    $('#twLack').textContent = lackTxt;
    const acts = Array.isArray(st.actsLog[st.day]) ? st.actsLog[st.day] : [];
    $('#twTodayActs').innerHTML = acts.length ? acts.map((a) => '<li>' + esc(a) + '</li>').join('') : '<li>还没出门</li>';
    $('#twPocket').textContent = '口粮 ' + st.food + ' · 线索 ' + st.clues.length + ' · 失物 ' + Object.keys(st.items).length;

    const dc2 = curDay();
    const b = seg >= 4 ? END_BANNER : ((dc2 && D.ACT_INFO && D.ACT_INFO[dc2.act]) || D.BANNERS[cur]);
    $('#twBannerImg').setAttribute('src', 'assets/bg/' + b.bg + '.jpg');
    $('#twBannerKicker').textContent = seg >= 4 ? (st.day === 3 && st.audits['3'] ? END_BANNER.kicker : '03:03 · 入夜')
      : ('第 0 天 · 第 ' + st.day + ' 次开张 · ' + D.WAKES[cur]);
    $('#twBannerTitle').textContent = b.title;
    $('#twBannerP').textContent = b.p;

    const pending = mailsUpTo(st.day).filter((m) => !st.mails[m.id]).length;
    const box = $('#twShopBoxBtn');
    if (box) box.innerHTML = '📮<span>收件口' + (pending ? ' · ' + pending : '') + '</span>';

    renderActs();
  }

  /* =========================================================
     打开 / 关闭
     ========================================================= */
  function isOpen() { return !!(townEl && !townEl.hidden); }
  function syncLock() {
    if (window.syncOverlayLock) { try { window.syncOverlayLock(); } catch (e) {} }
  }
  function open(opts) {
    if (!townEl || isOpen()) return;
    const o = (opts && (typeof opts.onClose === 'function' || typeof opts.from === 'string' || opts.town === true)) ? opts : {};
    st = load();
    if (!o.town && window.City && window.City.canEnter && window.City.canEnter()) {
      // 已进入「第 1 天之后」：明天见 / 等待面板直接回城里
      window.City.open({ from: o.from || null, onClose: typeof o.onClose === 'function' ? o.onClose : null });
      return;
    }
    entryFrom = o.from || null;
    closeCb = typeof o.onClose === 'function' ? o.onClose : null;
    const exitBtn = $('#twExit');
    if (exitBtn) exitBtn.textContent = entryFrom === 'workbench' ? '← 回工作台' : entryFrom === 'city' ? '← 回城里' : '← 回卡册';
    townEl.hidden = false;
    subMode = null;
    renderHome();
    syncLock();
    if (!st.flags.named) { openNaming('first'); return; }
    if (!st.flags.intro && st.day === 1 && st.seg === 0) { beginIntro(); return; }
    pendingTreasure();
  }
  function close() {
    if (!townEl) return;
    townEl.hidden = true;
    if (modalEl) { modalEl.hidden = true; cardEl.innerHTML = ''; cardEl.className = 'tw-card'; }
    modalLock = false;
    treasureCtx = null;
    if (duelEl) { duelEl.hidden = true; duelEl.innerHTML = ''; }
    duel = null;
    duelOn = false;
    if (playEl) playEl.hidden = true;
    if (choicesEl) { choicesEl.hidden = true; choicesEl.innerHTML = ''; choicesEl.onclick = null; }
    ply.active = false; ply.waiting = false; ply.list = []; ply.onDone = null;
    subMode = null;
    if (window.Duel && window.Duel.isOpen()) window.Duel.close();
    entryFrom = null;
    const cb = closeCb; closeCb = null;
    syncLock();
    if (cb) { try { cb(); } catch (e) {} }
  }
  function notify(msg) { if (isOpen()) toast(msg); }

  /* =========================================================
     夜巡对账 · 教学小对账
     ========================================================= */
  function duelData() { return (duel && duel.data) || D.DUEL; }
  function duelTopHtml(showExit) {
    const dots = [0, 1, 2].map((i) => {
      const res = duel.results[i];
      const cls = (i === duel.r && duel.phase === 'play') ? 'on' : res ? (res.kind === 'post' ? 'bad' : 'ok') : '';
      return '<span class="dot ' + cls + '" title="第 ' + (i + 1) + ' 轮">' + (i + 1) + '</span>';
    }).join('');
    return '<div class="tw-duel-top"><b>' + esc(duelData().TITLE) + '</b><span class="rt">第 ' + clamp(duel.r + 1, 1, 3) + ' / 3 轮 ' + dots + '</span>' +
      '<span class="grow"></span>' + (showExit ? '<button class="tw-pill ghost" id="twDuelExit" type="button">退出对账</button>' : '') + '</div>';
  }
  /* ---------------- 正式夜巡对账（第 7 / 14 / 21 / 27 夜）→ Duel 模块 ---------------- */
  function startFormalDuel(d0) {
    const data = (D.DUELS && D.DUELS[d0]) || null;
    subMode = null;
    renderSub();
    hideToast();
    const go = () => {
      if (!window.Duel) { toast('对账模块还没载入。'); return; }
      window.Duel.open({
        night: d0, st: st, save: save, toast: function (m) { toast(m); },
        onDone: (res) => finishFormalDuel(d0, res),
        onAbort: () => { renderHome(); toast('对账先放一放。今晚还没过去——去账房，随时可以重新开始。'); }
      });
    };
    if (data && data.OPEN) startPlay(data.OPEN, { bg: 'night', onDone: go });
    else go();
  }
  function finishFormalDuel(night, res) {
    const a = {
      day: night, clear: res.clear, hang: res.hang, deliver: res.deliver || 0,
      writeoff: res.writeoff || 0, blank: res.blank || 0, total: res.total,
      result: res.result, banner: res.banner || 0, axis: res.axis || 0,
      hits: res.hits || 0, turns: res.turns || 0, grade: res.grade || '', soft: !!res.soft,
      ticket: res.ticket ? 1 : 0, gifts: res.gifts || 0, downgraded: !!res.downgraded
    };
    st.audits[night] = a;
    if (night === 3) st.flags.audit3 = true;
    st.flags['auditN' + night] = true;
    if (res.gifts) st.food += res.gifts;
    if (res.trust) Object.keys(res.trust).forEach((id) => { if (res.trust[id]) addTrust(id, res.trust[id]); });
    logAct('夜巡对账 · 第 ' + night + ' 夜' + (a.grade ? '（' + a.grade + ' 评）' : (a.soft ? '（软账本）' : '')) + '（' + a.result + '）');
    duelOn = false;
    st.seg = 4;
    save();
    subMode = null;
    renderHome();
    enterNight();
  }
  /* 0.20：第 28 夜 · 总对账（Duel 引擎，终局前的可选大场；不改变原主线流程） */
  function startFinalDuel() {
    if (duelOn) return;
    if (st.day !== 28 || st.seg !== 3) { toast('总对账要在第 28 夜 · 熄灯夜才开。'); return; }
    if (st.flags.finalAudit) { toast('总对账已经对过了。'); return; }
    if (!window.Duel) { toast('对账模块还没载入。'); return; }
    subMode = null;
    renderSub();
    hideToast();
    window.Duel.open({
      night: 28, st: st, save: save, toast: function (m) { toast(m); },
      onDone: (res) => finishFinalDuel(res),
      onAbort: () => { renderHome(); toast('总对账先放一放。熄灯还早——去账房，随时可以重新开始。'); }
    });
  }
  function finishFinalDuel(res) {
    const a = {
      day: 28, clear: res.clear, hang: res.hang, deliver: res.deliver || 0,
      writeoff: res.writeoff || 0, blank: res.blank || 0, total: res.total,
      result: res.result, banner: res.banner || 0, axis: res.axis || 0,
      hits: res.hits || 0, turns: res.turns || 0, grade: res.grade || '', soft: !!res.soft, final: true
    };
    st.audits['28'] = a;
    st.flags.finalAudit = true;
    st.flags['auditN28'] = true;
    if (res.gifts) st.food += res.gifts;
    if (res.trust) Object.keys(res.trust).forEach((id) => { if (res.trust[id]) addTrust(id, res.trust[id]); });
    logAct('总对账 · 第 28 夜' + (a.grade ? '（' + a.grade + ' 评）' : (a.soft ? '（软账本）' : '')) + '（' + a.result + '）');
    save();
    renderHome();
    toast('总对账 · ' + a.result + (a.grade ? ' · ' + a.grade + ' 评' : '') + ' · 生日会还在等你');
  }
  function startDuel() {
    if (duelOn) return;
    const d0 = st.day, def = dayDef(d0);
    const isTeach = d0 === 3 && st.seg === 3;
    const isNightDuel = !!def && !!def.duel && st.seg === 3;
    if (st.audits[d0]) { toast('今晚的账已经对过了。'); return; }
    if (!(isTeach || isNightDuel)) { toast('还没到入夜对账的时候。'); return; }
    if (!isTeach && window.Duel) { startFormalDuel(d0); return; }
    const data = (D.DUELS && D.DUELS[d0]) || D.DUEL;
    subMode = null;
    renderSub();
    hideToast();
    duelOn = true;
    startPlay(data.OPEN || D.DUEL.OPEN, {
      bg: 'night',
      onDone: () => {
        duel = {
          night: d0, data: data,
          r: 0, awake: 2, pz: 0, cut: 0, full: false, delivery: false, hold: false,
          hand: [], queue: [], played: [], log: [], hits: 0, axisDone: false, axisCount: 0, bannerDone: false,
          clear: 0, hang: 0, deliver: 0, results: [], phase: 'rule'
        };
        duelEl.hidden = false;
        showDuelRules();
      }
    });
  }
  function showDuelRules() {
    if (!duel) return;
    duel.phase = 'rule';
    const d = duelData();
    duelEl.innerHTML = duelTopHtml(true) +
      '<div class="tw-duel-ov"><div class="tw-duel-panel">' +
      '<div class="tw-kicker">' + esc(d.SUB) + '</div>' +
      '<h3>今夜这场，怎么打？</h3>' +
      '<ul>' + d.RULES.map((r) => '<li>' + String(r).replace(/<\/br>/g, '<br>') + '</li>').join('') + '</ul>' +
      '<p class="dim">3 条待核销条目 · 每轮 2 醒 · 打够「证言」就能驳回；不够就挂账（' + (duel.night === 3 ? '教学关' : '不卡主线') + '）。</p>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" id="twDuelExit2" type="button">先不打了</button>' +
      '<button class="tw-btn gold" id="twDuelStart" type="button">开始对账 →</button></div>' +
      '</div></div>';
  }
  function auditExtra(a) {
    if (!a) return '';
    const p = [];
    if (a.grade) p.push('评级 ' + a.grade + (a.soft ? '（软账本）' : '') + (a.turns ? ' · ' + a.turns + ' 回合' : ''));
    else if (a.soft) p.push('软账本 · 不计成绩');
    if (a.hits) p.push('对题 ' + a.hits);
    if (a.banner) p.push('合议 ' + a.banner);
    if (a.axis) p.push('轴势 ' + a.axis);
    if (a.writeoff) p.push('核销 ' + a.writeoff);
    if (a.blank) p.push('留白 ' + a.blank);
    return p.length ? ' · ' + p.join(' · ') : '';
  }
  function ironInfo() {
    const g = (st.duel && st.duel.grades) || {};
    const nights = [7, 14, 21, 27];
    const done = nights.filter((n) => g[n]).length;
    const allS = nights.every((n) => g[n] === 'S');
    const allA = nights.every((n) => g[n] === 'S' || g[n] === 'A');
    const label = allS ? '铁账' : (done >= 4 ? (allA ? '平账' : '欠账') : (done ? '待评（' + done + '/4）' : '未评'));
    return { done: done, allS: allS, allA: allA, label: label, grades: nights.map((n) => g[n] || '—') };
  }
  function curEntry() { return duelData().ENTRIES[duel.r]; }
  function curTarget() { return duel.full ? 0 : Math.max(0, curEntry().pressure - duel.cut); }
  function isHit(c) {
    const e = curEntry();
    return !!(c.tags && e.keywords.some((k) => c.tags.indexOf(k) >= 0));
  }
  function drawFromQueue(n) {
    let k = 0;
    while (k < n && duel.queue.length) { duel.hand.push(duel.queue.shift()); k += 1; }
    return k;
  }
  function beginRound(r) {
    const d = duelData();
    duel.r = r; duel.awake = 2; duel.pz = 0; duel.cut = 0; duel.full = false; duel.delivery = false; duel.hold = false;
    duel.played = []; duel.log = []; duel.hits = 0; duel.axisDone = false;
    duel.hand = d.HANDS[r].slice();
    duel.queue = d.DRAWS[r].slice();
    duel.phase = 'play';
    renderDuel();
  }
  function canPlay(key) {
    if (!duel || duel.phase !== 'play') return false;
    const c = duelData().CARDS[key];
    if (!c) return false;
    if (duel.delivery) return false;
    if (duel.full || duel.pz >= curTarget()) return false;   // 已够账压，直接结算
    if (duel.awake < c.cost) return false;
    return true;
  }
  function fxText(c, hit) {
    if (c.instant === 'deliver') return '本条改为「已交付」· 不算驳回';
    if (c.instant === 'hold') return '本条「挂账」· 不算驳回';
    const p = [];
    p.push(hit ? '对题 证言 +' + (c.hitVal != null ? c.hitVal : (c.val || 0)) : '证言 +' + (c.val || 0));
    if (hit && c.drawOnHit) p.push('抽 ' + c.drawOnHit + ' 张');
    if (c.draw) p.push('抽 ' + c.draw + ' 张');
    if (c.axis) p.push('同轴 2 张 → 账压 −2 抽 1');
    return p.join(' · ');
  }
  function playCard(key) {
    if (!duel || duel.phase !== 'play') return;
    const c = duelData().CARDS[key];
    if (!c) return;
    const hi = duel.hand.indexOf(key);
    if (hi < 0) return;
    if (duel.delivery) return;
    if (duel.full || duel.pz >= curTarget()) return;
    if (duel.awake < c.cost) return;

    duel.awake -= c.cost;
    duel.hand.splice(hi, 1);
    duel.log.push(c.name);

    if (c.instant === 'deliver') {
      duel.delivery = true;
      duel.played.push(key);
      settleRound();
      return;
    }
    if (c.instant === 'hold') {
      duel.hold = true;
      duel.played.push(key);
      renderDuel();
      return;
    }
    const hit = isHit(c);
    let val = c.val || 0;
    if (hit && c.hitVal != null) val = c.hitVal;
    duel.pz += val;
    if (hit) duel.hits += 1;

    // 轴势：同轮第 2 张同轴 → 账压 −2 并抽 1（每轮一次）
    const axis = c.axis || '';
    const cardMap = duelData().CARDS;
    const prevSame = axis ? duel.played.filter((k) => cardMap[k] && cardMap[k].axis === axis).length : 0;
    duel.played.push(key);
    if (axis && !duel.axisDone && prevSame >= 1) {
      duel.axisDone = true;
      duel.axisCount = (duel.axisCount || 0) + 1;
      duel.cut += 2;
      drawFromQueue(1);
    }
    if (hit && c.drawOnHit) drawFromQueue(c.drawOnHit);
    if (c.draw) drawFromQueue(c.draw);

    // 合议：三勺米 × 长寿面 → 添饭（账压清空，每场一次）
    if (!duel.bannerDone && duel.played.indexOf('gold_ds') >= 0 && duel.played.indexOf('gold_db') >= 0) {
      duel.bannerDone = true;
      duel.full = true;
      addTrust('deepseek', 1);
      addTrust('doubao', 1);
    }
    renderDuel();
  }
  function renderDuel() {
    if (!duel) return;
    const d = duelData(), e = curEntry(), cards = d.CARDS;
    const target = curTarget();
    const cleared = duel.full || duel.pz >= target;
    const meterW = target <= 0 ? 100 : Math.min(100, Math.round((duel.pz / target) * 100));

    const mods = [];
    if (duel.hits) mods.push('<span class="tw-mod">对题 ×' + duel.hits + '</span>');
    if (duel.axisDone) mods.push('<span class="tw-mod gold">' + esc(d.AXIS.name) + ' · 账压 −2 · 抽 1</span>');
    if (duel.full) mods.push('<span class="tw-mod gold">' + esc(d.BANNER.name) + ' · 账压清空</span>');
    if (duel.delivery) mods.push('<span class="tw-mod">已交付（「送」）</span>');
    if (duel.hold && !cleared) mods.push('<span class="tw-mod warn">挂账（「藏」）</span>');
    if (!mods.length) mods.push('<span class="tw-mod" style="opacity:.55">还没出牌</span>');

    const entryHtml =
      '<div class="tw-entry"><div>' +
      '<div class="ek">待核销条目 · 第 ' + (duel.r + 1) + ' / 3 条</div>' +
      '<h3>' + esc(e.name) + '</h3>' +
      '<div class="reason">核销理由 <b>' + esc(e.reason) + '</b></div>' +
      '<p class="enote">' + esc(e.note) + '</p>' +
      '</div><div class="eside">' +
      '<div class="pz"><span>账压</span><b>' + target + '</b>' + (duel.cut ? '<i>（' + e.pressure + ' − ' + duel.cut + '）</i>' : '') + '</div>' +
      '<div class="vs">证言 <b>' + duel.pz + '</b> <span>/ 需要 ' + target + '</span></div>' +
      '<div class="tw-meter' + (cleared ? ' full' : '') + '"><i style="width:' + meterW + '%"></i></div>' +
      '<div class="mods">' + mods.join('') + '</div>' +
      '</div></div>';

    let hint = e.tip;
    if (duel.delivery) hint = '已交付：「送」—— 这一条直接过，不算驳回。点「结算本轮」。';
    else if (cleared) hint = '证言够了！点「驳回 · 结算本轮」。';
    else if (duel.awake <= 0) hint = '没有醒数了。点「结算本轮」，这一条会记挂账（不卡主线）。';

    const awakeDots = [0, 1].map((i) => '<span class="' + (i < duel.awake ? 'on' : '') + '"></span>').join('');
    const handHtml = duel.hand.map((key) => {
      const c = cards[key];
      const hit = c.instant ? false : isHit(c);
      const ok = canPlay(key);
      const cls = [c.kind === 'gold' ? 'gold' : c.kind === 'blue' ? 'blue' : '', hit ? 'hit' : '', ok ? 'playable' : 'no'].filter(Boolean).join(' ');
      return '<button class="tw-cardc ' + cls + '" type="button" data-card="' + key + '"' + (ok ? '' : ' disabled') + '>' +
        '<div class="kind"><span>' + esc(c.kindLabel) + '</span><i>耗 ' + c.cost + ' 醒</i></div>' +
        '<div class="nm">' + esc(c.name) + '</div>' +
        '<div class="sub">' + esc(c.sub) + '</div>' +
        '<p class="tx">' + esc(c.text) + '</p>' +
        '<div class="tw-fx">' + esc(fxText(c, hit) + (ok ? '' : '（现在打不出）')) + '</div>' +
        '</button>';
    }).join('');

    let settleLabel = '结算本轮（证言不够 → 挂账）';
    let settleCls = '';
    if (duel.delivery) { settleLabel = '已交付 · 结算本轮'; settleCls = 'red'; }
    else if (cleared) { settleLabel = '驳回 · 结算本轮'; settleCls = 'red'; }

    duelEl.innerHTML = duelTopHtml(true) +
      '<div class="tw-duel-body">' + entryHtml +
      '<div class="tw-duel-mid">' +
      '<div class="tw-awake"><em style="font-style:normal;font-size:11.5px;color:rgba(255,240,215,.75);margin-right:3px">醒</em>' + awakeDots + '</div>' +
      '<div class="tw-played">已出牌：' + (duel.log.length ? esc(duel.log.join('、')) : '（还没出牌）') + '</div>' +
      '<div class="tw-hint">' + esc(hint) + '</div>' +
      '</div>' +
      '<div class="tw-hand">' + handHtml + '</div>' +
      '<div class="tw-duel-actions"><button class="tw-btn ' + settleCls + '" id="twSettle" type="button">' + settleLabel + '</button></div>' +
      '</div>';
  }
  function settleRound() {
    if (!duel || duel.phase !== 'play') return;
    const e = curEntry();
    const target = curTarget();
    let kind;
    if (duel.delivery) kind = 'deliver';
    else if (duel.full || duel.pz >= target) kind = 'clear';
    else kind = 'post';
    if (kind === 'clear') duel.clear += 1;
    else if (kind === 'deliver') duel.deliver += 1;
    else duel.hang += 1;
    duel.results[duel.r] = { kind: kind, pz: duel.pz, target: target, name: e.name, log: duel.log.slice() };
    duel.phase = 'settle';

    const d = duelData();
    const stamp = kind === 'clear' ? '驳回' : kind === 'deliver' ? '已交付' : '挂账';
    const line = kind === 'clear' ? e.ok
      : kind === 'deliver' ? '「送」—— 你签收了这一条。它被记为「已交付」：不算驳回，也不挂账。'
        : e.bad;
    const last = duel.r >= 2;
    const extras = [];
    if (duel.hits) extras.push('对题 ×' + duel.hits);
    if (duel.axisDone) extras.push(d.AXIS.name);
    if (duel.full) extras.push(d.BANNER.name + '（DeepSeek、豆包 记得 +1）');
    duelEl.innerHTML = duelTopHtml(false) +
      '<div class="tw-duel-ov"><div class="tw-duel-panel">' +
      '<div class="tw-kicker">第 ' + (duel.r + 1) + ' / 3 轮 · ' + esc(e.name) + '</div>' +
      '<div class="tw-stampbig ' + kind + '">' + stamp + '</div>' +
      '<p style="text-align:center">' + esc(line) + '</p>' +
      '<p class="dim" style="text-align:center">证言 ' + duel.pz + ' / 账压 ' + target +
      (duel.cut ? '（原账压 ' + e.pressure + ' − ' + duel.cut + '）' : '') + (duel.full ? ' · 合议清空' : '') + '</p>' +
      '<div class="tw-result-log">本轮出牌：' + esc(duel.log.join('、') || '—') + (extras.length ? ' · ' + esc(extras.join(' · ')) : '') + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ' + (last ? '' : 'gold') + '" id="twNextRound" type="button">' +
      (last ? '合上这一页 · 本场结算' : '翻下一张条目 →') + '</button></div>' +
      '</div></div>';
  }
  function endDuel() {
    if (!duel) return;
    duel.phase = 'done';
    const night = duel.night || 3;
    const d = duelData();
    const res = '驳回 ' + duel.clear + '/3 · 挂账 ' + duel.hang + ' · 已交付 ' + duel.deliver;
    st.audits[night] = { clear: duel.clear, hang: duel.hang, deliver: duel.deliver, total: 3, result: res, banner: duel.bannerDone ? 1 : 0, axis: duel.axisCount || 0, day: night };
    if (night === 3) st.flags.audit3 = true;
    st.flags['auditN' + night] = true;
    save();
    const rows = d.ENTRIES.map((e, i) => {
      const r = duel.results[i];
      const kind = r ? r.kind : 'post';
      const label = kind === 'clear' ? '驳回' : kind === 'deliver' ? '已交付' : '挂账';
      const note = kind === 'clear' ? e.ok : kind === 'deliver' ? '「送」：签收作保，记为已交付。' : e.bad;
      return '<div class="tw-result-line"><span>' + esc(e.name) + ' <small style="color:#7a6a52">· ' + esc(note) + '</small></span><b class="' + (kind === 'post' ? 'bad' : 'ok') + '">' + label + '</b></div>';
    }).join('');
    duelEl.innerHTML = duelTopHtml(false) +
      '<div class="tw-duel-ov"><div class="tw-duel-panel">' +
      '<div class="tw-kicker">' + esc(d.TITLE) + ' · 结算</div>' +
      '<h3>账对完了，天也快亮了</h3>' +
      '<p>驳回 <b>' + duel.clear + '</b> · 挂账 <b>' + duel.hang + '</b> · 已交付 <b>' + duel.deliver + '</b>' +
      (duel.bannerDone ? ' · 合议「添饭」已收录' : '') + (duel.axisDone ? '' : '') + '</p>' +
      rows +
      '<div class="tw-result-log">' + (night === 3 ? '教学关不计 S 评。挂账不会卡住主线——账本记一笔，日子照常往下走。合议与轴势会收录进账本。' : esc(d.FOOT || '挂账不会卡住主线——账本记一笔，日子照常往下走。')) + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn gold" id="twDuelEnd" type="button">合上账本 · 回到柜台</button></div>' +
      '</div></div>';
  }
  function finishDuel() {
    const night = (duel && duel.night) || 3;
    const a = st.audits[night];
    duelOn = false;
    duel = null;
    duelEl.hidden = true;
    duelEl.innerHTML = '';
    logAct((night === 3 ? '夜巡对账 · 教学' : '夜巡对账 · 第 ' + night + ' 夜') + (a ? '（' + a.result + '）' : ''));
    st.seg = 4;
    save();
    renderHome();
    enterNight();
  }
  function exitDuel() {
    const night = (duel && duel.night) || 3;
    duelOn = false;
    duel = null;
    duelEl.hidden = true;
    duelEl.innerHTML = '';
    renderHome();
    if (st.audits[night]) {
      st.seg = 4; save(); renderHome(); enterNight(); return;
    }
    toast('对账先放一放。今晚还没过去——去账房，随时可以重新开始。');
  }

  /* =========================================================
     事件
     ========================================================= */
  function onActsClick(e) {
    const btn = e.target.closest('.tw-act');
    if (!btn || btn.disabled) return;
    const a = btn.dataset.act;
    if (a === 'work') doWork();
    else if (a === 'inbox') openInbox();
    else if (a === 'walk') { subMode = subMode === 'spot' ? null : 'spot'; renderActs(); }
    else if (a === 'chat') { subMode = subMode === 'chat' ? null : 'chat'; renderActs(); }
    else if (a === 'rest') doRest();
    else if (a === 'skip') skipWake();
    else if (a === 'sleep') enterNight();
    else if (a === 'audit') startDuel();
    else if (a === 'final') openFinalPage();
    else if (a === 'festival') doFestival();
    else if (a === 'finalaudit') startFinalDuel();
  }
  function onSubClick(e) {
    const t = e.target;
    if (t.closest('[data-subclose]')) { subMode = null; renderActs(); return; }
    const s = t.closest('[data-spot]');
    if (s && !s.disabled) { visitSpot(s.dataset.spot); return; }
    const c = t.closest('[data-chat]');
    if (c && !c.disabled) { chatWith(c.dataset.chat); return; }
  }
  function onPlayClick(e) {
    if (!choicesEl.hidden) return;
    if (e.target.closest('.tw-choice')) return;
    advancePlay();
  }
  function onModalClick(e) {
    const t = e.target;
    if (t.closest('[data-close]')) { closeModal(); return; }
    if (t === modalEl) { if (!modalLock) closeModal(); return; }
    const pk = t.closest('[data-pick]');
    if (pk && pickCtx) {
      const i = Number(pk.dataset.pick), ctx = pickCtx;
      pickCtx = null;
      closeModal();
      if (ctx.onPick) ctx.onPick(i, ctx.cfg.opts[i]);
      return;
    }
    const op = t.closest('[data-mail-opt]');
    if (op && !op.disabled) { handleMail(op.dataset.id, op.dataset.mailOpt); return; }
    const tr = t.closest('[data-treasure]');
    if (tr && !tr.disabled) { pickTreasure(tr.dataset.treasure); return; }
    const ot = t.closest('[data-open-treasure]');
    if (ot) { const id = ot.dataset.openTreasure; closeModal(); openTreasure(id, { bg: (D.TREASURES[id] || {}).bg || 'food' }); return; }
  }
  function onDuelClick(e) {
    const t = e.target;
    if (t.closest('#twDuelStart')) { if (duel) beginRound(0); return; }
    if (t.closest('#twDuelExit') || t.closest('#twDuelExit2')) { exitDuel(); return; }
    if (t.closest('#twSettle')) { settleRound(); return; }
    if (t.closest('#twNextRound')) {
      if (!duel) return;
      if (duel.r < 2) beginRound(duel.r + 1); else endDuel();
      return;
    }
    if (t.closest('#twDuelEnd')) { finishDuel(); return; }
    const cbtn = t.closest('[data-card]');
    if (cbtn && !cbtn.disabled && duel && duel.phase === 'play') playCard(cbtn.dataset.card);
  }
  function onKey(e) {
    if (!isOpen()) return;
    if (window.Duel && window.Duel.isOpen()) return;
    if (e.key === 'Escape') {
      if (duelOn) {
        if (duel && (duel.phase === 'play' || duel.phase === 'rule')) { exitDuel(); e.preventDefault(); }
        else if (ply.active && !duel) endPlay();
        return;
      }
      if (!modalEl.hidden) { if (!modalLock) { closeModal(); e.preventDefault(); } return; }
      if (ply.active) { endPlay(); e.preventDefault(); }
      return;
    }
    if (duelOn) return;
    if (!modalEl.hidden) return;
    if (choicesEl && !choicesEl.hidden && /^[1-9]$/.test(e.key)) {
      const i = Number(e.key) - 1;
      const btns = choicesEl.querySelectorAll('.tw-choice');
      if (btns[i]) { e.preventDefault(); pickChoice(i); }
      return;
    }
    if (ply.active && (e.key === ' ' || e.key === 'Enter')) {
      if (!choicesEl.hidden) return;
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('button')) return;
      e.preventDefault();
      advancePlay();
    }
  }

  /* =========================================================
     调试接口
     ========================================================= */
  const _debug = {
    get state() { return st; },
    get duel() { return duel; },
    get play() { return { active: ply.active, i: ply.i, len: ply.list.length, waiting: ply.waiting, seq: ply.seq }; },
    get sub() { return subMode; },
    iron: ironInfo,
    openBuilder() {
      if (!window.Duel) return;
      window.Duel.openBuilder({ st: st, save: save, toast: function (m) { toast(m); }, onClose: function () { renderHome(); } });
    },
    reload() { st = load(); renderHome(); },
    daily: dailySmallDuel,
    tower: towerDuel,
    towerStatus: towerStatus,
    miniEntry: miniEntry,
    reset: resetAll,
    render: renderHome,
    save: save,
    goto(day, seg) {
      closeModal();
      if (duelOn) { duelOn = false; duel = null; if (duelEl) { duelEl.hidden = true; duelEl.innerHTML = ''; } }
      if (playEl) playEl.hidden = true;
      ply.active = false; ply.waiting = false; ply.list = []; ply.onDone = null;
      st.day = clamp(parseInt(day, 10) || 1, 1, 28);
      if (seg != null) st.seg = clamp(parseInt(seg, 10) || 0, 0, 4);
      save(); renderHome();
    },
    flags(obj) { Object.assign(st.flags, obj || {}); save(); renderHome(); },
    setTrust(id, pts) { const t = st.trust[id] || (st.trust[id] = { pts: 0, lv: 0, wish: false }); t.pts = Math.max(0, pts | 0); t.lv = lvOf(t.pts); save(); },
    resolveAll(v) { Object.keys(D.TREASURES).forEach((id) => { if (!st.items[id]) st.items[id] = v || 'keep'; }); save(); renderHome(); },
    markAuditAt(day, clear, hang, deliver) {
      clear = clear == null ? 3 : clear; hang = hang || 0; deliver = deliver || 0;
      st.audits[day] = { clear: clear, hang: hang, deliver: deliver, total: 3, result: '驳回 ' + clear + '/3 · 挂账 ' + hang + ' · 已交付 ' + deliver, day: day };
      save(); renderHome();
    },
    give(clues, itemV) {
      (clues || []).forEach((c) => { if (D.CLUES[c] && st.clues.indexOf(c) < 0) st.clues.push(c); });
      if (itemV) st.items.dish1 = itemV;
      save(); renderHome();
    },
    markAudit(clear, hang, deliver) {
      clear = clear == null ? 3 : clear; hang = hang || 0; deliver = deliver || 0;
      st.audits['3'] = { clear: clear, hang: hang, deliver: deliver, total: 3, result: '驳回 ' + clear + '/3 · 挂账 ' + hang + ' · 已交付 ' + deliver, day: 3 };
      st.flags.audit3 = true;
      save(); renderHome();
    },
    finalPage: openFinalPage,
    ending: showEnding,
    inbox: openInbox,
    ledger: openLedger,
    treasure(id, opts) { openTreasure(id || 'dish1', opts || {}); },
    advance: advancePlay,
    pickChoice: pickChoice,
    closeModal: closeModal,
    enterNight: enterNight
  };

  /* =========================================================
     初始化
     ========================================================= */
  function init() {
    if (inited) return;
    townEl = $('#town');
    if (!townEl) return;
    inited = true;
    modalEl = $('#twModal'); cardEl = $('#twCard');
    playEl = $('#twPlay'); playBg = $('#twPlayBg'); choicesEl = $('#twChoices');
    duelEl = $('#twDuel'); actsEl = $('#twActs'); subEl = $('#twSub');

    const btn = $('#townBtn');
    if (btn) btn.addEventListener('click', open);
    const exit = $('#twExit');
    if (exit) exit.addEventListener('click', close);
    const shopBtn = $('#twShopBtn');
    if (shopBtn) shopBtn.addEventListener('click', openInbox);
    const boxBtn = $('#twShopBoxBtn');
    if (boxBtn) boxBtn.addEventListener('click', openInbox);
    const ledgerBtn = $('#twLedgerBtn');
    if (ledgerBtn) ledgerBtn.addEventListener('click', openLedger);
    const mindBtn = $('#twMindBtn');
    if (mindBtn) mindBtn.addEventListener('click', openOldCasesFromTown);
    const resetBtn = $('#twResetBtn');
    if (resetBtn) resetBtn.addEventListener('click', confirmReset);

    if (actsEl) actsEl.addEventListener('click', onActsClick);
    if (subEl) subEl.addEventListener('click', onSubClick);
    if (playEl) playEl.addEventListener('click', onPlayClick);
    if (modalEl) modalEl.addEventListener('click', onModalClick);
    if (duelEl) duelEl.addEventListener('click', onDuelClick);
    window.addEventListener('keydown', onKey);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  return { open: open, close: close, isOpen: isOpen, notify: notify, _debug: _debug };
})();
