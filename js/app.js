/* =========================================================
   AI 卡册 · 主逻辑
   - 3D 卡牌轮播（拖拽 / 滚轮 / 键盘 / 头像轨道）
   - 点击立绘：开心 / 害羞 / 嗔怒 / 赌气 + 气泡台词 + 粒子
   - 好感度与当前卡牌写入 localStorage
   ========================================================= */
(function () {
  'use strict';

  const CHARS = window.CHARACTERS || [];
  const N = CHARS.length;
  if (!N) return;

  const KEY = 'ai-card-deck-v1';
  const params = new URLSearchParams(location.search);
  const $ = (sel, root) => (root || document).querySelector(sel);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  /* ---------------- 存档 ---------------- */
  let store = { index: 0, hearts: {}, pokes: {}, daily: {}, sound: true, auto: true, autoSec: 5, seenHelp: false };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) Object.assign(store, JSON.parse(raw));
  } catch (e) { /* 忽略损坏的存档 */ }
  if (!store.hearts || typeof store.hearts !== 'object') store.hearts = {};
  if (!store.pokes || typeof store.pokes !== 'object') store.pokes = {};
  if (!store.daily || typeof store.daily !== 'object') store.daily = {};
  if (typeof store.auto !== 'boolean') store.auto = true;
  if (typeof store.autoSec !== 'number' || !isFinite(store.autoSec)) store.autoSec = 5;
  store.autoSec = Math.max(2, Math.min(20, Math.round(store.autoSec)));

  /* ---------------- 自定义封面（只覆盖卡面，原立绘文件不动） ---------------- */
  const COVER_KEY = 'ai-card-covers-v1';
  let covers = {};
  try {
    const raw = localStorage.getItem(COVER_KEY);
    if (raw) {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object') covers = o;
    }
  } catch (e) { /* 忽略损坏的封面存档 */ }
  const coverSubs = [];
  const coverArt = (id) => covers[id] || ('assets/chars/' + id + '.png');
  function persistCovers() {
    try { localStorage.setItem(COVER_KEY, JSON.stringify(covers)); return true; } catch (e) { return false; }
  }
  function emitCover(id) {
    coverSubs.forEach((fn) => { try { fn(id); } catch (e) {} });
    /* 0.20：剧情立绘 / 头像 / 2.5D 等带 data-char 的图，换封面后原地换图 */
    try {
      const src = coverArt(id);
      document.querySelectorAll('img[data-char="' + String(id).replace(/["\\]/g, '') + '"]').forEach((img) => {
        if (img.getAttribute('src') !== src) img.setAttribute('src', src);
      });
    } catch (e) {}
  }
  window.CardCover = {
    url: coverArt,
    get: function (id) { return covers[id] || null; },
    set: function (id, dataUrl) {
      if (!CHARS.some((c) => c.id === id)) return false;
      if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/') !== 0) return false;
      const prev = covers[id];
      covers[id] = dataUrl;
      if (!persistCovers()) {
        if (prev) covers[id] = prev; else delete covers[id];
        return false;
      }
      emitCover(id);
      return true;
    },
    reset: function (id) {
      if (!covers[id]) return false;
      const prev = covers[id];
      delete covers[id];
      if (!persistCovers()) { covers[id] = prev; return false; }
      emitCover(id);
      return true;
    },
    onChange: function (fn) { if (typeof fn === 'function') coverSubs.push(fn); }
  };
  let saveLock = false;
  function save() {
    if (saveLock) return;
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {}
  }

  /* 今日好感：点击每天 +1；去工作台和 TA 聊过天后，当天上限变 4 */
  const CLICK_CAP = 1, CHAT_CAP = 4;
  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function dailyOf(c) {
    const d = todayKey();
    let rec = store.daily[c.id];
    if (!rec || rec.d !== d) rec = { d: d, n: 0, chat: false };
    store.daily[c.id] = rec;
    return rec;
  }
  const capOf = (rec) => (rec.chat ? CHAT_CAP : CLICK_CAP);
  function todayLabel(rec) {
    return '今日好感 ' + rec.n + '/' + capOf(rec) + (rec.chat ? ' · 已聊过天' : ' · 聊过天 +3');
  }

  /* ---------------- DOM ---------------- */
  const stage = $('#stage');
  const deck = $('#deck');
  const rail = $('#rail');
  const prevBtn = $('#prevBtn');
  const nextBtn = $('#nextBtn');
  const curNo = $('#curNo');
  const totalNo = $('#totalNo');
  const soundBtn = $('#soundBtn');
  const autoSw = $('#autoSw');
  const autoSpeed = $('#autoSpeed');
  const autoSpeedVal = $('#autoSpeedVal');
  const autoChips = $('#autoChips');
  const moreBtn = $('#moreBtn');
  const morePop = $('#morePop');
  const autoSecBox = $('#autoSec');
  const helpBtn = $('#helpBtn');
  const helpModal = $('#helpModal');
  const helpOk = $('#helpOk');
  const helpClose = $('#helpClose');
  const resetBtn = $('#resetBtn');
  const toastEl = $('#toast');

  const root = document.documentElement;
  let cards = [];
  let railBtns = [];
  let pos = 0;
  let active = -1;
  let spacing = 270;
  let animTimer = null;
  let suppressClickUntil = 0;

  const wrap = (x) => {
    let d = ((x % N) + N) % N;
    if (d > N / 2) d -= N;
    return d;
  };
  const mod = (n) => ((Math.round(n) % N) + N) % N;

  /* ---------------- 构建卡牌 ---------------- */
  function buildCards() {
    const frag = document.createDocumentFragment();
    CHARS.forEach((c, i) => {
      const card = document.createElement('article');
      card.className = 'card';
      card.dataset.idx = String(i);
      card.dataset.id = c.id;
      card.style.setProperty('--accent', c.accent);
      card.style.setProperty('--accent2', c.accent2);
      card.style.setProperty('--cl', (c.cx - 9.5) + '%');
      card.style.setProperty('--cr', (c.cx + 9.5) + '%');
      card.style.setProperty('--cy', (c.cy + 4.6) + '%');
      card.innerHTML =
        '<div class="card-inner">' +
          '<div class="art">' +
            '<img src="' + coverArt(c.id) + '" alt="' + c.name + ' 立绘" draggable="false">' +
            '<span class="cheek l"></span><span class="cheek r"></span>' +
            '<div class="tint"></div>' +
            '<div class="glare"></div>' +
            '<div class="fx"></div>' +
          '</div>' +
          '<div class="aura" aria-hidden="true"></div>' +
          '<div class="shade"></div>' +
          '<div class="badge"><i></i><b>' + c.rarity + '</b></div>' +
          '<div class="info">' +
            '<p class="role">' + c.role + '</p>' +
            '<div class="name-row"><h2>' + c.name + '</h2><span class="cn">' + c.cn + '</span></div>' +
            '<p class="quote">“' + c.tagline + '”</p>' +
            '<div class="card-actions">' +
              '<button class="mind-enter" type="button" data-id="' + c.id + '">✦ 进入 TA 的脑子</button>' +
              '<span class="cover-tools">' +
                '<button class="cover-btn" type="button" data-cover="' + c.id + '" title="从本机选一张图当卡面（原立绘会保留，可随时还原）">换封面</button>' +
                '<button class="cover-btn" type="button" data-cover-reset="' + c.id + '" title="用回原始立绘" hidden>还原默认</button>' +
              '</span>' +
            '</div>' +
            '<div class="aff">' +
              '<div class="bar"><i></i></div>' +
              '<span class="hearts">♥ <b>0</b></span>' +
            '</div>' +
            '<span class="today"></span>' +
          '</div>' +
          '<div class="sheen" aria-hidden="true"></div>' +
        '</div>' +
        '<div class="bubble" role="status" aria-live="polite"><span></span></div>';
      frag.appendChild(card);
      cards.push(card);
    });
    deck.appendChild(frag);
  }

  function buildRail() {
    const frag = document.createDocumentFragment();
    CHARS.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rail-btn';
      b.dataset.idx = String(i);
      b.title = c.name + ' · ' + c.cn;
      b.setAttribute('aria-label', c.name);
      b.innerHTML = '<img src="' + coverArt(c.id) + '" alt="" draggable="false">';
      b.addEventListener('click', () => goToIndex(i));
      frag.appendChild(b);
      railBtns.push(b);
    });
    rail.appendChild(frag);
  }

  /* ---------------- 换封面 / 还原默认 ---------------- */
  function refreshCover(id) {
    const idx = CHARS.findIndex((c) => c.id === id);
    if (idx < 0) return;
    const url = coverArt(id);
    const img = $('.art img', cards[idx]);
    if (img) img.src = url;
    const rimg = $('img', railBtns[idx]);
    if (rimg) rimg.src = url;
    const resetBtn = $('[data-cover-reset]', cards[idx]);
    if (resetBtn) resetBtn.hidden = !covers[id];
  }
  window.CardCover.onChange(refreshCover);

  let coverInput = null;
  let coverTargetId = '';
  function pickCover(id) {
    if (!coverInput) {
      coverInput = document.createElement('input');
      coverInput.type = 'file';
      coverInput.accept = 'image/*';
      coverInput.style.display = 'none';
      document.body.appendChild(coverInput);
      coverInput.addEventListener('change', () => {
        const f = coverInput.files && coverInput.files[0];
        coverInput.value = '';
        if (f) handleCoverFile(coverTargetId, f);
      });
    }
    coverTargetId = id;
    coverInput.click();
  }
  function handleCoverFile(id, file) {
    if (!/^image\//.test(file.type || '')) { toast('请选择图片文件'); return; }
    if (file.size > 20 * 1024 * 1024) { toast('图片太大了（20MB 以内）'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const TW = 600, TH = 800;
          const cv = document.createElement('canvas');
          cv.width = TW; cv.height = TH;
          const ctx = cv.getContext('2d');
          const s = Math.max(TW / img.naturalWidth, TH / img.naturalHeight);
          const sw = TW / s, sh = TH / s;
          const sx = (img.naturalWidth - sw) / 2;
          const sy = (img.naturalHeight - sh) * 0.35;
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, TW, TH);
          let data = cv.toDataURL('image/webp', 0.82);
          if (data.indexOf('data:image/webp') !== 0) data = cv.toDataURL('image/jpeg', 0.82);
          if (!window.CardCover.set(id, data)) { toast('封面没能保存：本机存储可能已满'); return; }
          const c = CHARS.find((x) => x.id === id);
          toast((c ? c.name + ' ' : '') + '已换上新封面 · 原立绘还在，可随时「还原默认」');
        } catch (e) { toast('这张图处理失败，换一张试试'); }
      };
      img.onerror = () => toast('图片读不出来，换一张试试');
      img.src = String(reader.result || '');
    };
    reader.onerror = () => toast('读取文件失败');
    reader.readAsDataURL(file);
  }

  /* ---------------- 布局与渲染 ---------------- */
  function render(p) {
    const cw = cards[0] ? cards[0].offsetWidth : 330;
    spacing = cw * 0.98;
    for (let i = 0; i < N; i++) {
      const el = cards[i];
      const d = wrap(i - p);
      const ad = Math.abs(d);
      const x = d * spacing;
      const y = ad * 10;
      const z = -Math.min(ad, 2.4) * 170;
      const ry = -d * 26;
      const sc = Math.max(0.74, 1 - ad * 0.085);
      el.style.transform =
        'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,' + z.toFixed(2) + 'px) ' +
        'rotateY(' + ry.toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ')';
      const op = ad > 2.35 ? 0 : (ad > 1.2 ? Math.max(0.22, 0.72 - (ad - 1.2) * 0.5) : 1);
      el.style.opacity = op.toFixed(3);
      el.style.visibility = ad > 2.45 ? 'hidden' : 'visible';
      el.style.pointerEvents = ad < 1.55 ? 'auto' : 'none';
      el.style.zIndex = String(100 - Math.round(ad * 10));
    }
  }

  function setActive(idx) {
    const next = mod(idx);
    if (next !== active) {
      clearTimeout(moodTimer);
      moodTimer = null;
      burst = [];
      hideAllBubbles();
      cards.forEach((c) => c.classList.remove('mood-happy', 'mood-shy', 'mood-angry', 'mood-pout'));
    }
    active = next;
    const c = CHARS[active];
    cards.forEach((el, i) => {
      el.classList.toggle('is-active', i === active);
      if (i !== active) resetCardDyn(el);
    });
    railBtns.forEach((b, i) => {
      b.classList.toggle('is-active', i === active);
      b.setAttribute('aria-current', i === active ? 'true' : 'false');
    });
    /* 0.15：角色主题色只作用于卡册舞台（舞台光晕 / 角色名 / 进度条），
       全局强调色留给设置中心（设置 → 外观 → 强调色），不再被子角色覆盖 */
    const stageEl = document.getElementById('stage');
    (stageEl || root).style.setProperty('--accent', c.accent);
    (stageEl || root).style.setProperty('--accent2', c.accent2);
    curNo.textContent = String(active + 1).padStart(2, '0');
    totalNo.textContent = String(N);
    document.title = c.name + ' · AI 卡册';
    store.index = active;
    save();
    // 移动端：让当前头像滚进可视区
    const rb = railBtns[active];
    if (rb && rail.scrollWidth > rail.clientWidth) {
      try { rb.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) {}
    }
  }

  function animateTo(target) {
    hideAllBubbles();
    deck.classList.add('animating');
    pos = target;
    render(pos);
    setActive(Math.round(pos));
    clearTimeout(animTimer);
    animTimer = setTimeout(() => deck.classList.remove('animating'), 700);
    if (window.Sfx) Sfx.play('switch');
  }

  function goToIndex(idx) {
    const base = Math.round(pos);
    const d = wrap(idx - base);
    if (d === 0) return;
    animateTo(base + d);
  }

  /* ---------------- 好感度 ---------------- */
  function updateAffection(card, hearts) {
    const val = Math.max(0, Math.min(100, hearts));
    const bar = $('.bar i', card);
    const num = $('.hearts b', card);
    if (bar) bar.style.width = val + '%';
    if (num) num.textContent = String(val);
    const idx = Number(card.dataset.idx);
    const c = CHARS[idx];
    if (c) {
      const rec = dailyOf(c);
      const todayEl = $('.today', card);
      if (todayEl) {
        todayEl.textContent = todayLabel(rec);
        todayEl.classList.toggle('on', rec.chat);
        todayEl.classList.toggle('full', rec.n >= capOf(rec));
      }
    }
  }

  function applyHeartsAll() {
    CHARS.forEach((c, i) => updateAffection(cards[i], store.hearts[c.id] || 0));
  }

  /* ---------------- 气泡台词 ---------------- */
  let bubbleTimer = null;
  let typeTimer = null;
  const lineMemory = {};

  function pickLine(c, mood) {
    const arr = (c.lines[mood] && c.lines[mood].length) ? c.lines[mood] : c.lines.happy;
    const key = c.id + ':' + mood;
    let i = Math.floor(Math.random() * arr.length);
    if (arr.length > 1 && i === lineMemory[key]) i = (i + 1) % arr.length;
    lineMemory[key] = i;
    return arr[i];
  }

  function hideAllBubbles() {
    clearTimeout(bubbleTimer);
    clearInterval(typeTimer);
    document.querySelectorAll('.bubble.show').forEach((b) => {
      b.classList.remove('show');
    });
  }

  function showBubble(card, text) {
    hideAllBubbles();
    const b = $('.bubble', card);
    const span = $('span', b);
    if (!b || !span) return;
    span.textContent = '';
    b.classList.add('show');
    let i = 0;
    typeTimer = setInterval(() => {
      i += 1;
      span.textContent = text.slice(0, i);
      if (i >= text.length) clearInterval(typeTimer);
    }, 30);
    bubbleTimer = setTimeout(() => {
      b.classList.remove('show');
      clearInterval(typeTimer);
    }, 3600);
  }

  /* ---------------- 心情反应 ---------------- */
  let burst = [];
  let lastPoke = 0;
  let moodTimer = null;

  function spawnFx(card, ch, mood) {
    const fx = $('.fx', card);
    if (!fx) return;
    const rnd = (a, b) => a + Math.random() * (b - a);

    function emote(text, ox, oy, color, cls) {
      const s = document.createElement('span');
      s.className = 'emote' + (cls ? ' ' + cls : '');
      s.textContent = text;
      s.style.left = (ch.cx + ox) + '%';
      s.style.top = (ch.cy + oy) + '%';
      if (color) s.style.color = color;
      fx.appendChild(s);
      setTimeout(() => s.remove(), 1500);
    }

    function part(text, ox, oy, dx, dy, rot, dur, delay, cls, color) {
      const s = document.createElement('span');
      s.className = 'p' + (cls ? ' ' + cls : '');
      s.textContent = text;
      s.style.left = (ch.cx + ox) + '%';
      s.style.top = (ch.cy + oy) + '%';
      s.style.setProperty('--dx', dx.toFixed(1) + 'px');
      s.style.setProperty('--dy', dy.toFixed(1) + 'px');
      s.style.setProperty('--r', rot.toFixed(1) + 'deg');
      s.style.animationDuration = dur + 'ms';
      s.style.animationDelay = (delay || 0) + 'ms';
      if (color) s.style.color = color;
      fx.appendChild(s);
      setTimeout(() => s.remove(), dur + (delay || 0) + 350);
    }

    if (mood === 'shy') {
      emote('♡', 15, -17, '#ff6f9f');
      for (let i = 0; i < 5; i++) {
        part(i % 2 ? '♥' : '♡', rnd(-12, 16), rnd(-6, 10), rnd(-34, 34), rnd(-68, -26), rnd(-24, 24), 950 + i * 70, i * 55, 'heart', i % 2 ? '#ff7fa8' : '#ffa9c4');
      }
    } else if (mood === 'angry') {
      emote('💢', 17, -17, '#ff4d4d', 'big');
      part('!', -17, -19, -4, -20, -10, 720, 0, 'bang', '#ff5a5a');
      for (let i = 0; i < 4; i++) {
        part('', rnd(-18, 18), rnd(-26, -14), rnd(-18, 18), rnd(-42, -20), 0, 900 + i * 80, i * 40, 'puff');
      }
    } else if (mood === 'happy') {
      emote('♪', 16, -16, '#ffd76a');
      const marks = ['✦', '✧', '✦', '♪', '♥'];
      for (let i = 0; i < 5; i++) {
        part(marks[i % marks.length], rnd(-15, 16), rnd(-10, 8), rnd(-42, 42), rnd(-70, -28), rnd(-30, 30), 900 + i * 80, i * 50, 'spark', i === 3 ? '#ffe3a1' : (i === 4 ? '#ff9fbe' : '#ffe08a'));
      }
    } else {
      emote('💧', 15, -14, '#a9c9ff');
      part('…', 15, 4, 8, -14, 0, 900, 0, 'dots', '#cfe0ff');
      part('', -8, -24, -12, -20, 0, 1000, 80, 'puff');
    }
  }

  function react(card, c, mood) {
    card.classList.remove('mood-happy', 'mood-shy', 'mood-angry', 'mood-pout');
    void card.offsetWidth; // 重启动画
    card.classList.add('mood-' + mood);

    const rec = dailyOf(c);
    const cap = capOf(rec);
    const h0 = store.hearts[c.id] || 0;
    let gained = false;
    if (rec.n < cap && h0 < 100) {
      rec.n += 1;
      gained = true;
      store.hearts[c.id] = Math.min(100, h0 + 1);
    }
    store.pokes[c.id] = (store.pokes[c.id] || 0) + 1;
    save();
    updateAffection(card, store.hearts[c.id] || 0);

    if (gained) {
      const heartEl = $('.hearts', card);
      if (heartEl) {
        heartEl.classList.remove('pop');
        void heartEl.offsetWidth;
        heartEl.classList.add('pop');
      }
      showBubble(card, pickLine(c, mood));
    } else if (rec.chat) {
      showBubble(card, pick([
        '今天的好感已经装满 4 格啦，明天再来找我吧。',
        '……今天的心动额度用完了。明天，好吗？',
        '再戳下去，今天的份就要溢出来了。明天见。'
      ]));
    } else {
      showBubble(card, pick([
        '今天只能靠近这一步啦……去工作台和我说说话吧。',
        '……今天的好感攒满啦。去工作台陪我聊两句，还能再靠近一点。',
        '一天只能多喜欢一点点哦。想更快的话——来工作台找我。'
      ]));
    }
    spawnFx(card, c, gained ? mood : 'pout');
    if (window.Sfx) Sfx.play(gained ? mood : 'tap');

    clearTimeout(moodTimer);
    moodTimer = setTimeout(() => {
      card.classList.remove('mood-' + mood);
    }, 3400);
  }

  function poke() {
    if (active < 0) return;
    const now = performance.now();
    if (now - lastPoke > 2500) burst = [];
    lastPoke = now;
    burst.push(now);
    const n = burst.length;
    const c = CHARS[active];
    let mood;
    if (n === 1) mood = c.first || 'happy';
    else if (n === 2) mood = 'shy';
    else if (n === 3) mood = 'angry';
    else if (n === 4) mood = 'pout';
    else mood = 'angry';
    if (window.PluginHost) { try { PluginHost.emit('card/click', { charId: c.id, name: c.name, mood: mood }); } catch (e) {} }
    react(cards[active], c, mood);
  }

  /* ---------------- 拖拽滑卡 ---------------- */
  let drag = null;
  let moodT = 0;

  stage.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button !== 0) return;
    if (e.target.closest('.nav, button')) return;
    const cardEl = e.target.closest('.card');
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      pos: Math.round(pos),
      moved: false,
      dx: 0,
      dy: 0,
      vertical: false,
      cardId: cardEl ? cardEl.dataset.id : (active >= 0 ? CHARS[active].id : ''),
      cardEl: cardEl,
      lastX: e.clientX,
      lastT: performance.now(),
      vx: 0
    };
    deck.classList.remove('animating');
    resetCardDyn(deck.querySelector('.card.is-active'));
  });

  window.addEventListener('pointermove', (e) => {
    if (!drag) {
      updateGlare(e);
      return;
    }
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) > 7) {
        drag.moved = true;
        stage.classList.add('grabbing');
      } else {
        return;
      }
    }
    /* 组包模式：向上滑卡牌 = 把 TA 从卡册里抽出来（横向仍然是翻卡） */
    const picking = !!(window.PackUI && PackUI.isPicking());
    if (!drag.vertical && picking && Math.abs(dy) > Math.abs(dx) + 4) drag.vertical = true;
    if (drag.vertical) {
      drag.dy = dy;
      if (picking && window.PackUI) PackUI.pull(drag.cardId, Math.min(0, dy));
      return;
    }
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    drag.vx = (e.clientX - drag.lastX) / dt;
    drag.lastX = e.clientX;
    drag.lastT = now;
    drag.dx = e.clientX - drag.x;
    render(drag.pos - drag.dx / spacing);
  }, { passive: true });

  document.addEventListener('pointerleave', () => { resetCardDyn(deck.querySelector('.card.is-active')); });
  window.addEventListener('blur', () => { resetCardDyn(deck.querySelector('.card.is-active')); });
  function endDrag(e) {
    if (!drag) return;
    if (e && e.pointerId != null && e.pointerId !== drag.id && e.type !== 'pointercancel') return;
    const d = drag;
    drag = null;
    stage.classList.remove('grabbing');
    if (d.vertical) {
      suppressClickUntil = performance.now() + 220;
      const pu = window.PackUI;
      if (pu) pu.releasePull();
      if (pu && pu.isPicking() && d.cardId && d.dy <= -64) pu.add(d.cardId, d.cardEl);
      return;
    }
    if (!d.moved) return; // 交给 click 事件处理

    let raw = d.pos - d.dx / spacing;
    const projected = raw - (d.vx || 0) * 0.16;
    let target = Math.round(projected);
    const base = d.pos;
    if (target === base && Math.abs(d.dx) > 24) target = base + (d.dx < 0 ? 1 : -1);
    target = Math.max(base - 1, Math.min(base + 1, target));
    suppressClickUntil = performance.now() + 160;
    animateTo(target);
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  stage.addEventListener('dragstart', (e) => e.preventDefault());

  /* ---------------- 点击卡牌：互动 / 切换 ---------------- */
  deck.addEventListener('click', (e) => {
    const cvBtn = e.target.closest('[data-cover]');
    if (cvBtn) { pickCover(cvBtn.dataset.cover); return; }
    const rsBtn = e.target.closest('[data-cover-reset]');
    if (rsBtn) {
      if (window.CardCover.reset(rsBtn.dataset.coverReset)) toast('已还原默认立绘');
      return;
    }
    if (performance.now() < suppressClickUntil) return;
    if (e.target.closest('.mind-enter')) return; // 交给 mind.js
    const card = e.target.closest('.card');
    if (!card) return;
    const idx = Number(card.dataset.idx);
    if (idx === active) poke();
    else goToIndex(idx);
  });

  /* ---------------- 悬停高光 ---------------- */
  /* 0.21：每张卡牌 2.5D 动态 —— 鼠标移近时当前卡牌跟着倾斜（透视 + 分层视差 + 跟随高光 + 光扫）；
     空闲时自动呼吸浮动/光扫（CSS）。离开 / 拖拽时回正。 */
  function resetCardDyn(card) {
    if (!card) return;
    card.classList.remove('dyn-tilt');
    card.style.setProperty('--tx', '0');
    card.style.setProperty('--ty', '0');
    card.style.setProperty('--rx', '0deg');
    card.style.setProperty('--ry', '0deg');
    card.style.setProperty('--gx', '50%');
    card.style.setProperty('--gy', '22%');
  }
  function updateGlare(e) {
    if (!e || e.clientX == null) return;
    const card = deck.querySelector('.card.is-active');
    if (!card) return;
    const r = card.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const inside = e.clientX >= r.left - 110 && e.clientX <= r.right + 110 && e.clientY >= r.top - 90 && e.clientY <= r.bottom + 90;
    if (!inside) { resetCardDyn(card); return; }
    const nx = Math.max(-0.5, Math.min(0.5, (e.clientX - r.left) / r.width - 0.5));
    const ny = Math.max(-0.5, Math.min(0.5, (e.clientY - r.top) / r.height - 0.5));
    card.style.setProperty('--gx', ((nx + 0.5) * 100).toFixed(1) + '%');
    card.style.setProperty('--gy', ((ny + 0.5) * 100).toFixed(1) + '%');
    card.style.setProperty('--tx', nx.toFixed(4));
    card.style.setProperty('--ty', ny.toFixed(4));
    card.style.setProperty('--rx', (-ny * 9).toFixed(2) + 'deg');
    card.style.setProperty('--ry', (nx * 11).toFixed(2) + 'deg');
    card.classList.add('dyn-tilt');
  }

  /* ---------------- 滚轮 / 键盘 / 按钮 ---------------- */
  let wheelAcc = 0;
  let wheelLastStep = 0;
  let wheelResetT = null;
  let quickTimer = null;
  stage.addEventListener('wheel', (e) => {
    if (!helpModal.hidden) return;
    if (document.body.classList.contains('overlay-open')) return;
    if (drag) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 32 : (e.deltaMode === 2 ? window.innerHeight : 1);
    const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
    if (!delta) return;
    const now = performance.now();
    if (wheelAcc && wheelAcc * delta < 0) wheelAcc = 0; // 反向滚：丢掉旧方向余量
    wheelAcc += delta;
    clearTimeout(wheelResetT);
    wheelResetT = setTimeout(() => { wheelAcc = 0; }, 220);
    const STEP = 46;
    if (Math.abs(wheelAcc) >= STEP && now - wheelLastStep >= 125) {
      const dir = wheelAcc > 0 ? 1 : -1;
      wheelAcc = 0;
      wheelLastStep = now;
      deck.classList.add('quick');
      clearTimeout(quickTimer);
      quickTimer = setTimeout(() => deck.classList.remove('quick'), 360);
      animateTo(Math.round(pos) + dir);
    }
  }, { passive: false });

  prevBtn.addEventListener('click', () => animateTo(Math.round(pos) - 1));
  nextBtn.addEventListener('click', () => animateTo(Math.round(pos) + 1));

  window.addEventListener('keydown', (e) => {
    if (!helpModal.hidden) {
      if (e.key === 'Escape') closeHelp();
      return;
    }
    if (document.body.classList.contains('overlay-open')) return; // 工作台 / 脑中世界 / 弹窗打开时
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      animateTo(Math.round(pos) - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      animateTo(Math.round(pos) + 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (document.activeElement && document.activeElement.closest && document.activeElement.closest('button')) return;
      e.preventDefault();
      poke();
    }
  });

  window.addEventListener('resize', () => render(pos));

  /* ---------------- 更多菜单（音效 / 自动轮播 / 异档 / 玩法） ---------------- */
  function syncSoundBtn() {
    const on = !!store.sound;
    if (window.Sfx) Sfx.setEnabled(on);
    if (soundBtn) {
      soundBtn.textContent = on ? '开' : '关';
      soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    const sec = $('#soundSec');
    if (sec) sec.classList.toggle('off', !on);
  }
  if (soundBtn) soundBtn.addEventListener('click', () => {
    store.sound = !store.sound;
    save();
    syncSoundBtn();
    if (store.sound && window.Sfx) Sfx.play('switch');
  });

  /* 自动轮播：开关 + 速度（2–20 秒，存 localStorage） */
  const autoSecOf = () => Math.max(2, Math.min(20, Math.round(Number(store.autoSec) || 5)));
  function syncAutoBtn() {
    const on = !!store.auto;
    const sec = autoSecOf();
    if (autoSw) {
      autoSw.textContent = on ? '开' : '关';
      autoSw.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    if (autoSpeed && document.activeElement !== autoSpeed) autoSpeed.value = String(sec);
    if (autoSpeedVal) autoSpeedVal.textContent = sec + ' 秒';
    if (autoChips) {
      autoChips.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('on', !!(on && Number(b.dataset.sec) === sec));
      });
    }
    if (autoSecBox) autoSecBox.classList.toggle('off', !on);
  }

  function setAutoSec(sec) {
    store.autoSec = Math.max(2, Math.min(20, Math.round(Number(sec) || 5)));
    save();
    syncAutoBtn();
    touchIdle();
  }
  function setAutoOn(on) {
    store.auto = !!on;
    save();
    syncAutoBtn();
    touchIdle();
  }
  function setMore(open) {
    if (!morePop || !moreBtn) return;
    morePop.hidden = !open;
    moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    moreBtn.classList.toggle('on', !!open);
    if (open) touchIdle();
  }
  if (moreBtn) moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMore(morePop.hidden);
  });
  if (autoSw) autoSw.addEventListener('click', (e) => {
    e.stopPropagation();
    setAutoOn(!store.auto);
    toast(store.auto ? ('没人操作时每 ' + autoSecOf() + ' 秒自动翻一张') : '自动轮播已关');
  });
  if (autoSpeed) autoSpeed.addEventListener('input', () => {
    setAutoSec(autoSpeed.value);
    if (autoSpeedVal) autoSpeedVal.textContent = autoSecOf() + ' 秒';
  });
  if (autoChips) autoChips.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sec]');
    if (!b) return;
    setAutoSec(b.dataset.sec);
    if (autoSpeedVal) autoSpeedVal.textContent = autoSecOf() + ' 秒';
    if (!store.auto) setAutoOn(true);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!morePop || morePop.hidden) return;
    if (e.target.closest && e.target.closest('.more-wrap')) return;
    setMore(false);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && morePop && !morePop.hidden) setMore(false);
  });

  /* ---------------- 无人操作时自动轮播 ---------------- */
  let lastActive = performance.now();
  let autoBusyUntil = 0;
  function touchIdle() { lastActive = performance.now(); }
  ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'].forEach((ev) => {
    window.addEventListener(ev, touchIdle, { passive: true });
  });
  function autoTick() {
    if (!store.auto) return;
    if (document.hidden) return;
    if (drag) return;
    if (window.PackUI && PackUI.isPicking()) return;
    if (!helpModal.hidden) return;
    if (morePop && !morePop.hidden) return;
    if (document.body.classList.contains('overlay-open')) return;
    const now = performance.now();
    if (now < autoBusyUntil) return;
    if (now - lastActive < autoSecOf() * 1000) return;
    autoBusyUntil = now + 900;
    lastActive = now;
    animateTo(Math.round(pos) + 1);
  }
  setInterval(autoTick, 400);

  /* ---------------- 弹窗 / 提示 ---------------- */
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2000);
  }

  function openHelp() {
    helpModal.hidden = false;
    void helpModal.offsetWidth; // 先完成一帧布局，弹窗淡入过渡才生效
    helpModal.classList.add('open');
    syncOverlayLock();
    setTimeout(() => { try { helpOk.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function closeHelp() {
    helpModal.classList.remove('open');
    store.seenHelp = true;
    save();
    touchIdle();
    setTimeout(() => { helpModal.hidden = true; syncOverlayLock(); }, 200);
  }
  helpBtn.addEventListener('click', () => { setMore(false); openHelp(); });
  /* 0.31：按钮改用委托——多语言覆盖帮助弹窗 innerHTML 后事件仍生效 */
  helpModal.addEventListener('click', (e) => {
    const t = e.target;
    if (t === helpModal || (t && t.closest && (t.closest('#helpOk') || t.closest('#helpClose')))) closeHelp();
  });

  if (resetBtn) resetBtn.addEventListener('click', () => {
    store.hearts = {};
    store.pokes = {};
    store.daily = {};
    save();
    applyHeartsAll();
    toast('已重置全部好感记录');
  });

  /* ---------------- 全屏层统一锁（防止底层卡册抢键盘） ---------------- */
  function syncOverlayLock() {
    const sel = ['#workbench', '#mind', '#archiveModal', '#apiModal', '#wsModal', '#setModal', '#truth', '#helpModal', '#packModal', '#packFx', '#plugModal', '#plugDock', '#town', '#city', '#dnDuel', '#s25Mask', '#gsPlay', '#gsModal', '#wbPartyDock', '#partyGame'];
    const any = sel.some((s) => { const el = $(s); return el && !el.hidden; });
    document.body.classList.toggle('overlay-open', any);
  }
  window.syncOverlayLock = syncOverlayLock;

  /* ---------------- 工作台 / 异档入口 ---------------- */
  const workBtn = $('#workBtn');
  const archiveBtn = $('#archiveBtn');
  if (workBtn) workBtn.addEventListener('click', () => {
    if (window.PackUI && PackUI.isPicking()) { try { PackUI._debug.cancelPick(); } catch (e) {} }
    if (window.Workbench) Workbench.open(active >= 0 ? CHARS[active].id : undefined);
  });
  if (archiveBtn) archiveBtn.addEventListener('click', () => {
    setMore(false);
    if (window.Mind) Mind.openArchive();
  });
  /* 0.25：玩法工坊（把自定义网页小游戏换到默认游戏的位置上） */
  const gameShopBtn = $('#gameShopBtn');
  if (gameShopBtn) gameShopBtn.addEventListener('click', () => {
    setMore(false);
    if (window.GameShop) GameShop.open();
  });
  /* 0.30：伙伴区已搬进工作台（顶栏「👥 伙伴区」），旧的 ⋯ 菜单入口不再需要 */

  // 供工作台反向同步卡册当前角色
  window.DeckUI = {
    focus: function (id) {
      const i = CHARS.findIndex((c) => c.id === id);
      if (i < 0 || i === active) return;
      touchIdle();
      hideAllBubbles();
      clearTimeout(moodTimer);
      burst = [];
      cards.forEach((c) => c.classList.remove('mood-happy', 'mood-shy', 'mood-angry', 'mood-pout'));
      pos = i;
      setActive(i);
      render(pos);
    },
    current: function () { return active >= 0 ? CHARS[active].id : null; },
    /* 工作台发过一句话：这张卡今天的点击上限从 1 提到 4 */
    markChat: function (id) {
      const c = CHARS.find((x) => x.id === id);
      if (!c) return null;
      const rec = dailyOf(c);
      if (rec.chat) return null;
      rec.chat = true;
      save();
      const card = cards[CHARS.indexOf(c)];
      if (card) updateAffection(card, store.hearts[c.id] || 0);
      if (card && CHARS[active] && CHARS[active].id === id) {
        const todayEl = $('.today', card);
        if (todayEl) {
          todayEl.classList.remove('pop');
          void todayEl.offsetWidth;
          todayEl.classList.add('pop');
        }
      }
      toast(c.name + ' 回应了你 · 今日好感上限 +3（共 4）');
      if (window.Sfx) Sfx.play('clue');
      return { cap: CHAT_CAP };
    }
  };

  /* ---------------- 启动 ---------------- */
  function init() {
    buildCards();
    buildRail();

    let start = Number(store.index);
    if (!Number.isFinite(start) || start < 0 || start >= N) start = 0;
    if (params.has('card')) {
      const idx = CHARS.findIndex((c) => c.id === params.get('card'));
      if (idx >= 0) start = idx;
    }
    pos = start;
    applyHeartsAll();
    render(pos);
    setActive(start);
    syncSoundBtn();
    syncAutoBtn();

    if (!store.seenHelp && !params.has('nohelp')) {
      setTimeout(openHelp, 650);
    }
  }

  init();
})();
