/* =========================================================
   千核市 · 夜巡档案（DEMO 0.7 脑子层）
   - 沙盘（城市全景）：拖动 / 四街区 / 终案；进入某街区 = 操控该 AI 角色
   - 场景：第一人称旁白 + 纸片立牌点击移动 + 热点搜证（证物 / 闲笔 / 挂历 / 煤球）
   - 推理板三步：对质（选矛盾）→ 核心推演（称米 / 文本比对 / 网格推演 / 灯语）→ 结案陈述（填词）
   - 统一账本：每步 10/20/30 赏金，累计入账 + 机柜余量 ≡ 1024；每 8 次推理跨一天
   - 四案押韵（第 0 天 / 1024 / 刚好一格 / 没有影子的人 / 煤球）→ 四枚印章 → 终案 8 页
   ========================================================= */
window.Mind = (function () {
  'use strict';

  const KEY = 'ai-mind-v2';
  const C = window.CASES || {};
  const IDS = C.order || [];
  const CORE = C.core || 1024;
  const PINS = C.pins || {};

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const sfx = (n) => { if (window.Sfx) { try { Sfx.play(n); } catch (e) {} } };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (t) => esc(t).replace(/\n/g, '<br>');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const chars = () => (window.CHARACTERS || []);
  const charOf = (id) => chars().find((c) => c.id === id) || { id: id, name: (C[id] && C[id].ai) || id, cn: '', role: '' };
  const artUrl = (id) => (window.CardCover && window.CardCover.url(id)) || ('assets/chars/' + id + '.png');
  const isCase = (id) => !!(C[id] && C[id].caseName);

  /* ---------------- 存档 ---------------- */
  function blank() {
    const dist = {}, evidence = {};
    IDS.forEach((id) => {
      dist[id] = { earned: 0, steps: [false, false, false] };
      evidence[id] = [];
    });
    return {
      v: 2, day: 1, acts: 0, dist: dist, evidence: evidence, relics: {}, clues: {}, cat: {}, cal: {},
      visited: {}, seen: {}, seenIntro: {}, seenCity: false, seenTruth: false, firstAt: Date.now()
    };
  }
  let S = blank();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        const b = blank();
        S = Object.assign(b, o);
        S.dist = Object.assign(b.dist, o.dist || {});
        if (!S.evidence || typeof S.evidence !== 'object') S.evidence = {};
        IDS.forEach((id) => {
          const d0 = S.dist[id] || {};
          d0.earned = Number(d0.earned) || 0;
          d0.steps = Array.isArray(d0.steps) ? [!!d0.steps[0], !!d0.steps[1], !!d0.steps[2]] : [false, false, false];
          S.dist[id] = d0;
          if (!Array.isArray(S.evidence[id])) S.evidence[id] = [];
        });
        ['relics', 'clues', 'cat', 'cal', 'visited', 'seen', 'seenIntro'].forEach((k) => { if (!S[k] || typeof S[k] !== 'object') S[k] = {}; });
        S.seenCity = !!S.seenCity;
        S.seenTruth = !!S.seenTruth;
        if (!S.firstAt) S.firstAt = Date.now();
      }
    }
  } catch (e) { S = blank(); }
  if (!S.firstAt) S.firstAt = Date.now();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

  const totalEarned = () => IDS.reduce((n, id) => n + ((S.dist[id] && S.dist[id].earned) || 0), 0);
  const reserve = () => Math.max(0, CORE - totalEarned());
  const stepsDone = (id) => (S.dist[id] ? S.dist[id].steps.filter(Boolean).length : 0);
  const totalSteps = () => IDS.reduce((n, id) => n + stepsDone(id), 0);
  const relicCount = () => IDS.filter((id) => S.relics[id]).length;
  const clueCount = () => CLUES.filter((c) => S.clues[c.id]).length;
  const hasEv = (id, ev) => Array.isArray(S.evidence[id]) && S.evidence[id].indexOf(ev) >= 0;
  const evCount = (id) => (isCase(id) ? C[id].evOrder.filter((ev) => hasEv(id, ev)).length : 0);
  const stepIdx = (id) => { const st = S.dist[id] ? S.dist[id].steps : []; for (let i = 0; i < 3; i++) if (!st[i]) return i; return 3; };

  /* ---------------- 线索 ---------------- */
  const CLUES = [
    { id: 'cat', title: '同一只猫', hint: '四个街区的黑猫都点一遍。', text: '四个街区的角落里，蹲着同一只黑猫。项圈上刻着 1024。它歪头看你，尾巴尖点了四下。' },
    { id: 'day', title: '同一天', hint: '四个街区的挂历都翻一遍。', text: '四本挂历撕到的是同一页：「第 0 天」。昨天是第 0 天，今天也是。你在别处过的一天，这里也过了一天。' },
    { id: 'grid', title: '刚好一格', hint: '结掉两桩案子。', text: '少掉的三勺、被改掉的半句、挪了一格的蛋、三点零三分的灯——每桩案子里少的东西，都刚好能填满「一格」。' },
    { id: 'noshadow', title: '没有影子的人', hint: '结掉三桩案子。', text: '更夫、校对员、阿石、摊主——都说起同一个人：没有影子，只有一根手指宽，总在画面外，每天只来四次。' },
    { id: 'last', title: '最后一页', hint: '集齐四枚印章。', text: '四本卷宗合在一起，最后一页写着你的名字。字迹很新，像刚刚才写上去。' }
  ];

  let changeCb = null;
  function changed() {
    const n = clueCount();
    const badge = $('#clueCount');
    if (badge) badge.textContent = String(n);
    const ab = $('#archiveBtn');
    if (ab) ab.classList.toggle('has-clue', n > 0);
    if (changeCb) { try { changeCb(); } catch (e) {} }
  }
  function unlock(id) {
    if (S.clues[id]) return;
    S.clues[id] = true;
    save();
    changed();
    const def = CLUES.find((c) => c.id === id);
    sfx('clue');
    if (def) note('异常档案更新 · ' + def.title);
  }
  function checkClues() {
    if (IDS.length && IDS.every((id) => S.cat[id])) unlock('cat');
    if (IDS.length && IDS.every((id) => S.cal[id])) unlock('day');
    if (relicCount() >= 2) unlock('grid');
    if (relicCount() >= 3) unlock('noshadow');
    if (relicCount() >= 4) unlock('last');
  }

  /* ---------------- DOM 骨架 ---------------- */
  let root = null, mv = null, noteEl = null, archModal = null, truth = null, cur = null, entry = 'gallery', closeCb = null, view = null, bound = false;
  let noteTimer = null, truthPage = 0, archTimer = null;

  function ensureDom() {
    root = $('#mind');
    if (!root) {
      root = document.createElement('div');
      root.className = 'mind';
      root.id = 'mind';
      root.hidden = true;
      document.body.appendChild(root);
    }
    if (!$('#mv', root)) root.innerHTML = '<div class="mv" id="mv"></div><div class="mind-note" role="status" aria-live="polite"></div>';
    mv = $('#mv', root);
    noteEl = $('.mind-note', root);
    archModal = $('#archiveModal');
    if (!archModal) {
      archModal = document.createElement('div');
      archModal.className = 'modal archive-modal';
      archModal.id = 'archiveModal';
      archModal.hidden = true;
      archModal.innerHTML = '<div class="modal-card wide" role="dialog" aria-modal="true" aria-label="异常档案"><button class="modal-x" id="archiveClose" type="button" aria-label="关闭">×</button><div id="archiveBody"></div></div>';
      document.body.appendChild(archModal);
    }
    truth = $('#truth');
    if (!truth) {
      truth = document.createElement('div');
      truth.className = 'truth';
      truth.id = 'truth';
      truth.hidden = true;
      document.body.appendChild(truth);
    }
    bindGlobal();
  }

  function bindGlobal() {
    if (bound) return;
    bound = true;
    archModal.addEventListener('click', (e) => {
      if (e.target === archModal || (e.target.closest && e.target.closest('#archiveClose'))) closeArchive();
      const tb = e.target.closest && e.target.closest('#truthBtn');
      if (tb) openTruth();
    });
    truth.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('#truthDone')) { closeTruth(); return; }
      if (e.target.closest && e.target.closest('#truthPrev')) { if (truthPage > 0) { truthPage--; renderTruth(); } return; }
      nextTruth();
    });
    document.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('.mind-enter');
      if (!b) return;
      e.stopPropagation();
      open(b.dataset.id, 'gallery');
    });
    window.addEventListener('keydown', (e) => {
      if (truth && !truth.hidden) {
        if (e.key === 'Escape') { closeTruth(); e.preventDefault(); }
        else if (e.key === 'Enter' || e.key === ' ') { nextTruth(); e.preventDefault(); }
        else if (e.key === 'ArrowLeft' && truthPage > 0) { truthPage--; renderTruth(); e.preventDefault(); }
        else if (e.key === 'ArrowRight') { nextTruth(); e.preventDefault(); }
        return;
      }
      if (archModal && !archModal.hidden) {
        if (e.key === 'Escape') { closeArchive(); e.preventDefault(); }
        return;
      }
      if (root && !root.hidden && e.key === 'Escape') {
        e.preventDefault();
        if (view && view.esc) view.esc(); else close();
      }
    });
    changed();
  }

  function lockSync() { if (window.syncOverlayLock) window.syncOverlayLock(); }

  function note(text) {
    if (!noteEl) return;
    noteEl.textContent = '◇ ' + text;
    noteEl.classList.add('show');
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { if (noteEl) noteEl.classList.remove('show'); }, 2800);
  }

  function makeGuard() {
    const g = {
      dead: false, timers: [],
      later(fn, ms) { const t = setTimeout(() => { if (!g.dead) fn(); }, ms); g.timers.push(t); return t; },
      destroy() { g.dead = true; g.timers.forEach(clearTimeout); }
    };
    return g;
  }
  function unmount() {
    if (view && view.destroy) { try { view.destroy(); } catch (e) {} }
    view = null;
  }

  function openRoot() {
    ensureDom();
    if (root.hidden || !root.classList.contains('open')) {
      root.hidden = false;
      void root.offsetWidth;
      root.classList.add('open');
    }
    lockSync();
  }

  function open(id, from, cb) {
    ensureDom();
    cur = id || IDS[0];
    entry = from || 'gallery';
    closeCb = cb || null;
    openRoot();
    sfx('open');
    if (isCase(cur)) mountScene(cur); else mountEmpty(cur);
  }

  function openCity(from, cb) {
    ensureDom();
    if (from) entry = from;
    if (cb) closeCb = cb;
    openRoot();
    sfx('open');
    mountCity();
  }

  function close() {
    if (!root || root.hidden) return;
    unmount();
    root.classList.remove('open');
    setTimeout(() => {
      if (!root.classList.contains('open')) {
        root.hidden = true;
        if (mv) { mv.innerHTML = ''; mv.className = 'mv'; }
        lockSync();
        const cb = closeCb; closeCb = null;
        if (cb) { try { cb(); } catch (e) {} }
      }
    }, 220);
  }

  /* =========================================================
     未开放街区
     ========================================================= */
  function mountEmpty(id) {
    ensureDom();
    unmount();
    const c = charOf(id);
    mv.className = 'mv mv-empty';
    mv.innerHTML =
      '<header class="cv-top">' +
        '<button class="cv-back glass-btn" type="button" data-back>← 返回' + (entry === 'workbench' ? '工作台' : '卡册') + '</button>' +
        '<div class="cv-title"><b>未开放的街区</b><span>' + esc(c.name) + ' 的脑子 · 还是一片雾</span></div>' +
        '<div class="cv-hud"><button class="glass-btn" type="button" data-city>进入千核市 →</button></div>' +
      '</header>' +
      '<main class="empty-box">' +
        '<img class="empty-pic" src="' + esc(artUrl(id)) + '" alt="" draggable="false">' +
        '<div class="empty-text">' +
          '<p class="empty-kicker">' + esc(c.name) + ' · ' + esc(c.cn || '') + '</p>' +
          '<h3>「这里还是一片雾。」</h3>' +
          '<p>' + esc(c.name) + ' 的街区还没有建成。<br>目前千核市只有四条街亮着灯——而且它们，隐约有点像。</p>' +
          '<div class="empty-links">' + IDS.map((sid) => '<button class="empty-link" type="button" data-go="' + sid + '"><span>' + C[sid].rIcon + '</span><b>' + esc(C[sid].title) + '</b><i>' + esc(C[sid].ai) + ' · ' + esc(C[sid].caseName) + '</i></button>').join('') + '</div>' +
        '</div>' +
      '</main>';
    mv.querySelector('[data-back]').addEventListener('click', close);
    mv.querySelector('[data-city]').addEventListener('click', () => mountCity());
    $$('[data-go]', mv).forEach((b) => b.addEventListener('click', () => { cur = b.dataset.go; mountScene(cur); }));
    view = { destroy() {}, esc() { close(); } };
  }

  /* =========================================================
     沙盘：千核市
     ========================================================= */
  function mountCity() {
    ensureDom();
    unmount();
    const g = makeGuard();
    const res = reserve();
    const done = relicCount();
    const all = done >= IDS.length;
    mv.className = 'mv mv-city' + (all ? ' is-finale' : '');
    mv.innerHTML =
      '<div class="ct-dark" aria-hidden="true"></div>' +
      '<div class="ct-pan" data-pan>' +
        '<div class="ct-map" data-map>' +
          '<img src="assets/bg/city.jpg" alt="千核市沙盘" draggable="false">' +
          '<div class="ct-vignette" aria-hidden="true"></div>' +
          IDS.map((id) => {
            const d = C[id];
            const p = PINS[id] || { x: 50, y: 50 };
            const st = S.relics[id] ? '已结案 · 已归档' : ((stepsDone(id) > 0 || evCount(id) > 0) ? '调查中 · 推理 ' + stepsDone(id) + '/3' : '未接手');
            return '<button class="ct-pin' + (S.relics[id] ? ' done' : '') + '" type="button" data-pin="' + id + '" style="left:' + p.x + '%;top:' + p.y + '%" aria-label="进入' + esc(d.title) + '">' +
              '<span class="ct-dot"><i>' + d.rIcon + '</i></span>' +
              '<span class="ct-tag"><b>' + esc(d.title) + '</b><em>' + esc(d.ai) + ' · ' + esc(d.caseName) + '</em><small>' + st + '</small></span>' +
            '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<header class="ct-top">' +
        '<button class="ct-back glass-btn" type="button" data-back>← 返回' + (entry === 'workbench' ? '工作台' : entry === 'town' ? '明天见' : '卡册') + '</button>' +
        '<div class="ct-title"><b>千核市</b><span>夜巡档案 · 第 <i>' + S.day + '</i> 天 · 已结案 ' + done + ' / ' + IDS.length + '</span></div>' +
        '<div class="ct-hud">' +
          '<span class="ct-chip">机柜余量 <b>' + res + '</b></span>' +
          '<button class="glass-btn" type="button" data-totown title="回到同一条街上的《千核市：明天见》">🌇 明天见 →</button>' +
          '<button class="glass-btn" type="button" data-arch>◇ 异档</button>' +
        '</div>' +
      '</header>' +
      '<footer class="ct-foot">' +
        '<p data-tip>拖动沙盘 · 点一个街区，进入那位 AI 的脑子查案</p>' +
        '<button class="ct-truth" type="button" data-truth' + (all ? '' : ' hidden') + '>四枚印章已经对齐 · 翻开终案 →</button>' +
      '</footer>' +
      '<div class="ct-intro" data-intro hidden></div>';

    const panEl = $('[data-pan]', mv), mapEl = $('[data-map]', mv);
    let ox = 0, oy = 0, mapW = 0, mapH = 0, drag = null;

    function layout() {
      const vw = window.innerWidth, vh = window.innerHeight;
      const W = 1600, H = 1067;
      const portrait = (vw / vh) < 1.02;
      const base = portrait ? Math.min(vw / W, vh / H) : Math.max(vw / W, vh / H) * 1.08;
      mapW = Math.round(W * base); mapH = Math.round(H * base);
      mapEl.style.width = mapW + 'px'; mapEl.style.height = mapH + 'px';
      clampPan(); apply();
    }
    function clampPan() {
      const vw = window.innerWidth, vh = window.innerHeight;
      ox = clamp(ox, Math.min(0, vw - mapW), 0);
      oy = clamp(oy, Math.min(0, vh - mapH), 0);
    }
    function apply() {
      mapEl.style.transform = 'translate3d(' + Math.round(ox) + 'px,' + Math.round(oy) + 'px,0)';
    }
    function center() {
      ox = (window.innerWidth - mapW) / 2;
      oy = (window.innerHeight - mapH) / 2;
      clampPan(); apply();
    }
    function onResize() {
      const rx = mapW ? (ox / mapW) : 0, ry = mapH ? (oy / mapH) : 0;
      layout();
      ox = rx * mapW; oy = ry * mapH;
      clampPan(); apply();
    }
    layout(); center();
    window.addEventListener('resize', onResize);

    panEl.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;
      if (e.target.closest && e.target.closest('[data-pin]')) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: ox, oy: oy };
    });
    panEl.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      ox = drag.ox + (e.clientX - drag.x);
      oy = drag.oy + (e.clientY - drag.y);
      clampPan(); apply();
    });
    const endDrag = (e) => { if (!drag) return; if (e && e.pointerId != null && e.pointerId !== drag.id) return; drag = null; };
    panEl.addEventListener('pointerup', endDrag);
    panEl.addEventListener('pointercancel', endDrag);

    function goScene(id) {
      if (!isCase(id)) return;
      cur = id;
      view = null;
      sfx('open');
      mountScene(id);
    }
    mapEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pin]');
      if (!b) return;
      goScene(b.dataset.pin);
    });

    mv.querySelector('[data-back]').addEventListener('click', close);
    const archBtn = $('[data-arch]', mv);
    if (archBtn) archBtn.addEventListener('click', openArchive);
    const toTownBtn = $('[data-totown]', mv);
    if (toTownBtn) toTownBtn.addEventListener('click', goTown);
    const truthBtn = $('[data-truth]', mv);
    if (truthBtn) truthBtn.addEventListener('click', openTruth);

    const intro = $('[data-intro]', mv);
    if (!S.seenCity && !all) {
      intro.hidden = false;
      intro.innerHTML =
        '<div class="cti-card" role="dialog" aria-modal="true" aria-label="千核市">' +
          '<p class="cti-k">千核市 · 夜巡档案</p>' +
          '<h3>四盏还亮着的灯</h3>' +
          '<p>千核市有四个街区，四条街上住着四位 AI。每走进一个街区，你就暂时成为蹲在那里的那位：用 TA 的眼睛看，用 TA 的脑子想。</p>' +
          '<p>四条街上的案子看上去毫无关系。先把它们一桩一桩结掉。</p>' +
          '<button class="cm-btn primary" type="button" data-ok>开始夜巡</button>' +
        '</div>';
      intro.querySelector('[data-ok]').addEventListener('click', () => {
        intro.hidden = true; S.seenCity = true; save(); sfx('tap');
      });
    }

    view = {
      destroy() { g.destroy(); window.removeEventListener('resize', onResize); },
      esc() { close(); }
    };
  }

  /* =========================================================
     街区现场（操控该 AI 角色）
     ========================================================= */
  function mountScene(id) {
    ensureDom();
    unmount();
    const d = C[id];
    if (!d) { mountEmpty(id); return; }
    const ch = charOf(id);
    const g = makeGuard();
    cur = id;
    S.visited[id] = true;
    save();
    checkClues();
    changed();

    mv.className = 'mv mv-scene theme-' + id;
    mv.innerHTML =
      '<div class="cv-bg" style="background-image:url(\'' + d.bg + '\')" aria-hidden="true"></div>' +
      '<div class="cv-fit"><div class="cv-frame" data-frame>' +
        '<img class="cv-art" src="' + d.bg + '" alt="' + esc(d.title) + '" draggable="false">' +
        '<div class="cv-tint" aria-hidden="true"></div>' +
        '<div class="cv-hots" data-hots></div>' +
        '<div class="cv-standee" data-standee title="点一下立牌">' +
          '<span class="st-name">' + esc(d.ai) + ' · 本案侦探</span>' +
          '<div class="st-card"><img src="' + esc(artUrl(id)) + '" alt="' + esc(d.ai) + '" draggable="false"></div>' +
          '<i class="st-base" aria-hidden="true"></i>' +
        '</div>' +
        '<div class="cv-float" data-float aria-hidden="true"></div>' +
      '</div></div>' +
      '<header class="cv-top">' +
        '<button class="cv-back glass-btn" type="button" data-back>← 千核市</button>' +
        '<div class="cv-title"><b>案件 ' + d.no + ' · ' + esc(d.caseName) + '</b><span>' + esc(d.title) + ' · <i>' + esc(d.ai) + ' 的脑子</i></span></div>' +
        '<div class="cv-hud">' +
          '<span class="cv-chip">证物 <b data-evc>0/0</b></span>' +
          '<span class="cv-chip">推理 <b data-stc>0/3</b></span>' +
          '<button class="glass-btn" type="button" data-bag>证物袋</button>' +
          '<button class="glass-btn primary" type="button" data-board>推理板</button>' +
          '<button class="glass-btn" type="button" data-totown title="回到同一条街上的《千核市：明天见》">🌇 明天见 →</button>' +
          '<button class="glass-btn" type="button" data-arch>◇ 异档</button>' +
        '</div>' +
      '</header>' +
      '<footer class="cv-say">' +
        '<img src="' + esc(artUrl(id)) + '" alt="" draggable="false">' +
        '<div class="cv-say-text"><b>' + esc(d.ai) + ' <i>· 第一人称</i></b><span data-say></span></div>' +
      '</footer>' +
      '<div class="cv-layer" data-layer></div>';

    const frame = $('[data-frame]', mv), hotsEl = $('[data-hots]', mv), standee = $('[data-standee]', mv);
    const layer = $('[data-layer]', mv), sayEl = $('[data-say]', mv), floatEl = $('[data-float]', mv);
    const boardBtn = $('[data-board]', mv), evcEl = $('[data-evc]', mv), stcEl = $('[data-stc]', mv);
    const walk = d.walk;
    const pos = { x: d.stand.x, y: d.stand.y };
    const stack = [];
    let walkTimer = null, sayTimer = null;

    function fitFrame() {
      const vw = window.innerWidth, vh = window.innerHeight;
      const w = Math.max(320, Math.min(vw, vh * 1.5));
      frame.style.width = Math.round(w) + 'px';
      frame.style.height = Math.round(w / 1.5) + 'px';
    }
    fitFrame();
    window.addEventListener('resize', fitFrame);

    /* ---------- 立牌移动 ---------- */
    function placeStandee(x, y, dir) {
      pos.x = x; pos.y = y;
      standee.style.left = x + '%';
      standee.style.top = y + '%';
      const t = clamp((y - walk.y1) / (walk.y2 - walk.y1), 0, 1);
      standee.style.setProperty('--s', (0.86 + 0.16 * t).toFixed(3));
      if (dir) standee.style.setProperty('--dir', String(dir));
    }
    placeStandee(pos.x, pos.y, 1);

    function walkTo(x, y, cb) {
      clearTimeout(walkTimer);
      const nx = clamp(x, walk.x1, walk.x2), ny = clamp(y, walk.y1, walk.y2);
      const dx = nx - pos.x;
      const dir = Math.abs(dx) > 0.8 ? (dx < 0 ? -1 : 1) : null;
      placeStandee(nx, ny, dir);
      standee.classList.remove('walking');
      void standee.offsetWidth;
      standee.classList.add('walking');
      const dur = Math.abs(dx) > 1.2 ? 620 : 120;
      walkTimer = setTimeout(() => {
        if (g.dead) return;
        standee.classList.remove('walking');
        if (cb) cb();
      }, dur);
      if (dur > 200) sfx('tick');
    }

    /* ---------- 台词（打字机） ---------- */
    function say(text) {
      clearInterval(sayTimer); clearTimeout(sayTimer);
      if (!sayEl) return;
      const full = String(text || '');
      sayEl.textContent = '';
      sayEl.classList.add('typing');
      let i = 0;
      sayTimer = setInterval(() => {
        i += 1;
        sayEl.textContent = full.slice(0, i);
        if (i >= full.length) { clearInterval(sayTimer); sayEl.classList.remove('typing'); }
      }, 18);
    }
    function idleLine() {
      const k = stepIdx(id);
      if (k >= 3) return '本案已结案。回沙盘，或者去别的街区看看。';
      const st = d.steps[k];
      if (st && (st.need || []).filter((ev) => !hasEv(id, ev)).length === 0) return '证物齐了。打开「推理板」，把线索拼起来。';
      return '点亮着的地方——还有东西没看。';
    }

    function floatText(t) {
      if (!floatEl) return;
      const s = document.createElement('span');
      s.className = 'cv-float-i';
      s.textContent = t;
      s.style.left = clamp(pos.x, 10, 90) + '%';
      s.style.top = (pos.y - 28) + '%';
      floatEl.appendChild(s);
      setTimeout(() => s.remove(), 1600);
    }

    /* ---------- 热点 ---------- */
    hotsEl.innerHTML = d.hotspots.map((h) => {
      let cls = 'hot hot--' + h.kind;
      if (h.y < 24) cls += ' hot--top';
      if (h.x > 82) cls += ' hot--left';
      else if (h.x < 12) cls += ' hot--right';
      return '<button class="' + cls + '" type="button" data-hs="' + h.id + '" style="left:' + h.x + '%;top:' + h.y + '%" aria-label="' + esc(h.name) + '"><i></i><em>' + esc(h.name) + '</em></button>';
    }).join('');

    function markAllHots() {
      $$('.hot', hotsEl).forEach((b) => {
        const seen = S.seen[id] && S.seen[id][b.dataset.hs];
        b.classList.toggle('done', !!seen);
      });
    }
    markAllHots();

    function needMissing(step) {
      return ((step && step.need) || []).filter((ev) => !hasEv(id, ev));
    }
    function refreshHud() {
      if (evcEl) evcEl.textContent = evCount(id) + '/' + d.evOrder.length;
      if (stcEl) stcEl.textContent = stepsDone(id) + '/3';
      const k = stepIdx(id);
      const ready = k < 3 && needMissing(d.steps[k]).length === 0;
      boardBtn.classList.toggle('ready', ready);
      boardBtn.classList.toggle('done', k >= 3);
      boardBtn.innerHTML = (k >= 3 ? '已结案' : '推理板') + (ready ? '<i class="bd-dot"></i>' : '');
    }

    /* ---------- 弹层栈 ---------- */
    function openModal(inner, opts) {
      opts = opts || {};
      const el = document.createElement('div');
      el.className = 'cv-modal' + (opts.cls ? ' ' + opts.cls : '');
      el.innerHTML = inner;
      layer.appendChild(el);
      requestAnimationFrame(() => el.classList.add('in'));
      const rec = { el: el, closed: false, opts: opts };
      rec.close = function (val) {
        if (rec.closed) return;
        rec.closed = true;
        const i = stack.indexOf(rec);
        if (i >= 0) stack.splice(i, 1);
        el.classList.remove('in');
        setTimeout(() => el.remove(), 190);
        if (opts.onClose) { try { opts.onClose(val); } catch (e) {} }
      };
      if (opts.scrim) el.addEventListener('click', (e) => { if (e.target === el) rec.close(); });
      stack.push(rec);
      return rec;
    }

    /* ---------- 证物卡 / 证物袋 ---------- */
    function showEvidence(ev, isNew) {
      const rec = openModal(
        '<div class="cm-card cm-ev' + (isNew ? ' is-new' : '') + '" role="dialog" aria-modal="true">' +
          '<p class="cm-kicker">' + (isNew ? '新证物入袋' : '证物袋') + ' · ' + esc(ev.tag) + '</p>' +
          '<div class="cm-ev-head"><span class="cm-ev-icon">' + ev.icon + '</span><h3>' + esc(ev.name) + '</h3></div>' +
          '<p class="cm-ev-text">' + fmt(ev.text) + '</p>' +
          '<div class="cm-foot"><span class="cm-tip">' + (isNew ? '已收进证物袋' : '已收在证物袋里') + '</span><button class="cm-btn primary" type="button" data-x>收好</button></div>' +
        '</div>', { scrim: true });
      const btn = rec.el.querySelector('[data-x]');
      btn.addEventListener('click', () => rec.close());
      g.later(() => { if (!rec.closed) { try { btn.focus({ preventScroll: true }); } catch (e) {} } }, 60);
    }

    function openBag() {
      const list = d.evOrder.filter((ev) => hasEv(id, ev));
      const body = list.length
        ? list.map((evId) => {
            const ev = d.evidence[evId];
            return '<button class="bag-item" type="button" data-ev="' + evId + '"><span>' + ev.icon + '</span><div><b>' + esc(ev.name) + '</b><i>' + esc(ev.tag) + '</i></div></button>';
          }).join('')
        : '<p class="bag-empty">证物袋是空的。<br>去场景里点亮着的地方看看——<br>有些东西要多看两眼。</p>';
      const rec = openModal(
        '<div class="bag-panel" role="dialog" aria-modal="true" aria-label="证物袋">' +
          '<header class="bag-head"><div><p class="cm-kicker">EVIDENCE BAG</p><h3>证物袋 <span>' + list.length + ' / ' + d.evOrder.length + '</span></h3></div><button class="cm-x" type="button" data-x aria-label="关闭">×</button></header>' +
          '<p class="bag-tip">' + esc(d.caseName) + ' · 点一张证物卡重读</p>' +
          '<div class="bag-list">' + body + '</div>' +
        '</div>', { cls: 'cv-modal--drawer', scrim: true });
      rec.el.querySelector('[data-x]').addEventListener('click', () => rec.close());
      rec.el.addEventListener('click', (e) => {
        const b = e.target.closest('.bag-item');
        if (!b) return;
        sfx('tap');
        showEvidence(d.evidence[b.dataset.ev], false);
      });
    }

    /* ---------- 搜证 ---------- */
    function hsStand(hs) {
      const sx = clamp(hs.x, walk.x1 + 7, walk.x2 - 7);
      const sy = hs.y > 71 ? clamp(hs.y + 3, walk.y1, walk.y2) : clamp(walk.y1 + (walk.y2 - walk.y1) * 0.55, walk.y1, walk.y2);
      return { x: sx, y: sy };
    }

    function markHot(hsId) {
      const b = $('.hot[data-hs="' + hsId + '"]', hotsEl);
      if (b) b.classList.add('done');
    }

    function inspect(hs) {
      S.seen[id] = S.seen[id] || {};
      S.seen[id][hs.id] = true;
      markHot(hs.id);
      if (hs.kind === 'ev') {
        const ev = d.evidence[hs.ev];
        const isNew = !hasEv(id, hs.ev);
        if (isNew) {
          S.evidence[id].push(hs.ev);
          save();
          changed();
          sfx('clue');
          floatText('+ ' + ev.tag);
        } else {
          sfx('tap');
        }
        refreshHud();
        showEvidence(ev, isNew);
      } else if (hs.kind === 'cat') {
        S.cat[id] = (S.cat[id] || 0) + 1;
        save();
        sfx('tap');
        floatText('🐾');
        say(d.catLine);
        checkClues();
        changed();
      } else if (hs.kind === 'cal') {
        S.cal[id] = true;
        save();
        sfx('tap');
        floatText('第 0 天');
        say(d.cal);
        checkClues();
        changed();
      } else {
        sfx('tap');
        say(hs.text);
      }
    }

    hotsEl.addEventListener('click', (e) => {
      const b = e.target.closest('.hot');
      if (!b) return;
      const hs = d.hotspots.find((h) => h.id === b.dataset.hs);
      if (!hs) return;
      const stand = hsStand(hs);
      walkTo(stand.x, stand.y, () => {
        if (!g.dead) inspect(hs);
      });
    });

    standee.addEventListener('click', () => {
      const k = stepIdx(id);
      if (k >= 3) say('案子结了。把案卷合上，回沙盘吧。');
      else if (needMissing(d.steps[k]).length === 0) say('线索齐了。打开「推理板」——这一步该你来推了。');
      else say(k === 0 ? d.intro[0] : '我还在看现场。点亮着的地方，或者打开证物袋重读一遍。');
      sfx('tap');
    });

    /* ---------- 推理板 ---------- */
    function finishStep(k) {
      const st = S.dist[id].steps;
      if (st[k]) return 0;
      st[k] = true;
      const reward = Math.min(reserve(), 10 * (k + 1));
      S.dist[id].earned += reward;
      S.acts += 1;
      S.day = Math.max(S.day, 1 + Math.floor(S.acts / 8));
      if (k === 2) S.relics[id] = true;
      save();
      sfx('coin');
      floatText('+' + reward + ' 赏金');
      refreshHud();
      checkClues();
      changed();
      return reward;
    }

    function openBoard() {
      const k = stepIdx(id);
      if (k >= 3) { say('案子已经结了。合上案卷，回沙盘看看别的街区。'); return; }
      const step = d.steps[k];
      const missing = needMissing(step);
      const tabs = d.steps.map((s, i) => {
        const done = S.dist[id].steps[i];
        const label = s.title.replace(/^[^·]*·\s*/, '');
        return '<span class="dd-tab' + (done ? ' done' : (i === k ? ' on' : '')) + '"><i>' + (done ? '✓' : (i + 1)) + '</i>' + esc(label) + '</span>';
      }).join('');
      const rec = openModal(
        '<div class="cm-card cm-board" role="dialog" aria-modal="true" aria-label="推理板">' +
          '<header class="dd-head"><div><p class="cm-kicker">推理板 · 第 ' + (k + 1) + ' / 3 步 · 案件 ' + d.no + '</p><h3>' + esc(step.title) + '</h3></div><button class="cm-x" type="button" data-x aria-label="关闭">×</button></header>' +
          '<div class="dd-tabs">' + tabs + '</div>' +
          '<div class="dd-body" data-body></div>' +
        '</div>', { cls: 'cv-modal--board' });
      rec.el.querySelector('.cm-x').addEventListener('click', () => rec.close());
      const body = rec.el.querySelector('[data-body]');
      const card = rec.el.querySelector('.cm-card');

      if (missing.length) {
        body.innerHTML =
          '<div class="dd-need">' +
            '<p class="dd-need-h">这一步还缺几样东西：</p>' +
            '<ul>' + missing.map((ev) => '<li><span>' + d.evidence[ev].icon + '</span><div><b>' + esc(d.evidence[ev].name) + '</b><em>' + esc(d.evidence[ev].tag) + '</em></div></li>').join('') + '</ul>' +
            '<p class="dd-need-tip">回现场找找——发亮的地方都点一遍。证物袋里已有的，先读一遍再回来。</p>' +
            '<button class="cm-btn primary" type="button" data-back>回去搜证</button>' +
          '</div>';
        body.querySelector('[data-back]').addEventListener('click', () => rec.close());
        return;
      }

      function showOk(text, doneK, reward) {
        const last = doneK >= 2;
        card.innerHTML =
          '<div class="dd-ok">' +
            '<div class="dd-ok-mark">✓</div>' +
            '<p class="cm-kicker">推理成立 · 入账 +' + reward + '</p>' +
            '<p class="dd-ok-text">' + fmt(text) + '</p>' +
            '<div class="dd-foot" style="justify-content:center"><button class="cm-btn primary" type="button" data-next>' + (last ? '结案，合上案卷 →' : '继续下一步 →') + '</button></div>' +
          '</div>';
        card.querySelector('[data-next]').addEventListener('click', () => {
          rec.close();
          if (last) openVerdict(); else g.later(() => { if (!g.dead) openBoard(); }, 70);
        });
      }
      function complete(text) {
        const reward = finishStep(k);
        showOk(text, k, reward);
      }

      if (step.type === 'pair') renderPair();
      else if (step.type === 'scale') renderScale();
      else if (step.type === 'diff') renderDiff();
      else if (step.type === 'grid') renderGrid();
      else if (step.type === 'morse') renderMorse();
      else renderFill();

      /* --- 对质：两条互相矛盾 --- */
      function renderPair() {
        const sel = [];
        body.innerHTML =
          '<p class="dd-prompt">' + fmt(step.prompt) + '</p>' +
          '<div class="dd-recs">' + step.cards.map((c) => '<button class="dd-rec" type="button" data-id="' + c.id + '"><em>' + esc(c.src) + '</em><p>' + esc(c.text) + '</p></button>').join('') + '</div>' +
          '<p class="dd-msg" data-msg>已选 0 / 2</p>' +
          '<div class="dd-foot"><button class="cm-btn primary" type="button" data-ok disabled>对质</button></div>';
        const wrap = body.querySelector('.dd-recs'), msg = body.querySelector('[data-msg]'), okBtn = body.querySelector('[data-ok]');
        wrap.addEventListener('click', (e) => {
          const b = e.target.closest('.dd-rec');
          if (!b) return;
          const cid = b.dataset.id;
          const i = sel.indexOf(cid);
          if (i >= 0) { sel.splice(i, 1); b.classList.remove('on'); sfx('tick'); }
          else {
            if (sel.length >= 2) { msg.textContent = '只能选两条。'; sfx('error'); return; }
            sel.push(cid); b.classList.add('on'); sfx('tick');
          }
          msg.textContent = '已选 ' + sel.length + ' / 2';
          okBtn.disabled = sel.length !== 2;
        });
        okBtn.addEventListener('click', () => {
          const a = sel.slice().sort().join('|');
          const b = step.answer.slice().sort().join('|');
          if (a === b) complete(step.ok);
          else {
            sfx('error');
            msg.textContent = step.fail;
            $$('.dd-rec.on', wrap).forEach((el) => el.classList.remove('on'));
            sel.length = 0; okBtn.disabled = true;
            wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
          }
        });
      }

      /* --- 称米：8 袋，1 袋轻 3 勺，天平两次 --- */
      function renderScale() {
        const odd = 1 + Math.floor(Math.random() * 8);
        let left = [], right = [], sel = [], used = 0, results = [], pick = 0;
        body.innerHTML =
          '<p class="dd-prompt">' + fmt(step.prompt) + '</p>' +
          '<div class="sc-top"><span class="sc-count">称量 <b data-used>0</b> / 2</span><span class="sc-odd-hint">八袋米外观一模一样，只有一袋轻了三勺。</span></div>' +
          '<div class="sc-scale">' +
            '<div class="sc-pan"><b>左盘</b><div class="sc-pan-in" data-pan-in="L"></div></div>' +
            '<div class="sc-vs" aria-hidden="true">⚖</div>' +
            '<div class="sc-pan"><b>右盘</b><div class="sc-pan-in" data-pan-in="R"></div></div>' +
          '</div>' +
          '<div class="sc-acts">' +
            '<button class="cm-btn" type="button" data-to="L" disabled>放上左盘</button>' +
            '<button class="cm-btn" type="button" data-to="R" disabled>放上右盘</button>' +
            '<button class="cm-btn primary" type="button" data-weigh disabled>称一次</button>' +
            '<button class="cm-btn ghost" type="button" data-reset>重置天平</button>' +
          '</div>' +
          '<div class="sc-res" data-res></div>' +
          '<div class="sc-table-wrap"><p class="sc-lbl">桌上的米袋（点选，最多 3 袋）</p><div class="sc-table" data-table></div></div>' +
          '<div class="sc-pickwrap"><p class="sc-lbl">你认为少三勺的是：</p><div class="sc-picks">' + [1, 2, 3, 4, 5, 6, 7, 8].map((n) => '<button class="sc-pick" type="button" data-pick="' + n + '">' + n + '</button>').join('') + '</div><button class="cm-btn primary" type="button" data-pickok disabled>就是这袋</button></div>' +
          '<p class="dd-msg" data-msg></p>';

        const tableEl = body.querySelector('[data-table]');
        const resEl = body.querySelector('[data-res]');
        const msgEl = body.querySelector('[data-msg]');
        const usedEl = body.querySelector('[data-used]');
        const toL = body.querySelector('[data-to="L"]'), toR = body.querySelector('[data-to="R"]');
        const weighBtn = body.querySelector('[data-weigh]'), pickOk = body.querySelector('[data-pickok]');

        function chipHtml(arr) {
          return arr.map((n) => '<button class="sc-chip" type="button" data-unpan="' + n + '">' + n + '<i>号</i></button>').join('');
        }
        function render() {
          const inPan = left.concat(right);
          const rest = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => inPan.indexOf(n) < 0);
          tableEl.innerHTML = rest.length
            ? rest.map((n) => '<button class="sc-sack' + (sel.indexOf(n) >= 0 ? ' on' : '') + '" type="button" data-sack="' + n + '">' + n + '<i>号</i></button>').join('')
            : '<span class="sc-none">桌上的米袋都上秤了。</span>';
          const lEl = body.querySelector('[data-pan-in="L"]'), rEl = body.querySelector('[data-pan-in="R"]');
          lEl.innerHTML = left.length ? chipHtml(left) : '<span class="sc-empty">空</span>';
          rEl.innerHTML = right.length ? chipHtml(right) : '<span class="sc-empty">空</span>';
          usedEl.textContent = String(used);
          toL.disabled = sel.length === 0 || used >= 2;
          toR.disabled = sel.length === 0 || used >= 2;
          weighBtn.disabled = !(left.length && right.length) || used >= 2;
          pickOk.disabled = !pick;
          $$('.sc-pick', body).forEach((b) => b.classList.toggle('on', Number(b.dataset.pick) === pick));
        }
        function weigh() {
          if (used >= 2 || !left.length || !right.length) return;
          if (left.length !== right.length) { msgEl.textContent = '两边袋数要一样多，才称得出轻重。'; sfx('error'); return; }
          used += 1;
          const lw = left.length * 10 - (left.indexOf(odd) >= 0 ? 3 : 0);
          const rw = right.length * 10 - (right.indexOf(odd) >= 0 ? 3 : 0);
          const result = lw < rw ? '左盘轻了一些。' : (rw < lw ? '右盘轻了一些。' : '天平是平的。');
          results.push('第 ' + used + ' 次（各 ' + left.length + ' 袋）：' + result);
          msgEl.textContent = '';
          resEl.innerHTML = results.map((t) => '<div>' + esc(t) + '</div>').join('') +
            (used >= 2 ? '<div class="sc-res-end">两次称完了。选定一袋，再点「就是这袋」。</div>' : '');
          sfx('pour');
          render();
        }
        function resetScale() {
          left = []; right = []; sel = []; used = 0; results = []; pick = 0;
          msgEl.textContent = ''; resEl.innerHTML = '';
          sfx('switch');
          render();
        }
        body.addEventListener('click', (e) => {
          const sack = e.target.closest('.sc-sack');
          if (sack) {
            const n = Number(sack.dataset.sack);
            const i = sel.indexOf(n);
            if (i >= 0) sel.splice(i, 1);
            else if (sel.length >= 3) { msgEl.textContent = '一次最多选三袋。'; sfx('error'); return; }
            else sel.push(n);
            sfx('tick'); render();
            return;
          }
          const un = e.target.closest('[data-unpan]');
          if (un) {
            const n = Number(un.dataset.unpan);
            left = left.filter((x) => x !== n); right = right.filter((x) => x !== n);
            sfx('tick'); render();
            return;
          }
          const pk = e.target.closest('.sc-pick');
          if (pk) { pick = Number(pk.dataset.pick); msgEl.textContent = ''; sfx('tick'); render(); }
        });
        toL.addEventListener('click', () => {
          if (left.length + sel.length > 3) { msgEl.textContent = '一盘最多放三袋。'; sfx('error'); return; }
          sel.forEach((n) => left.push(n)); sel = []; msgEl.textContent = ''; sfx('tap'); render();
        });
        toR.addEventListener('click', () => {
          if (right.length + sel.length > 3) { msgEl.textContent = '一盘最多放三袋。'; sfx('error'); return; }
          sel.forEach((n) => right.push(n)); sel = []; msgEl.textContent = ''; sfx('tap'); render();
        });
        weighBtn.addEventListener('click', weigh);
        body.querySelector('[data-reset]').addEventListener('click', resetScale);
        pickOk.addEventListener('click', () => {
          if (!pick) return;
          if (pick === odd) complete(step.ok.replace('{odd}', String(odd)));
          else {
            sfx('error');
            msgEl.textContent = step.fail + (used >= 2 ? ' 两次称量用完了，可以重置天平再来。' : '');
            const wrap = body.querySelector('.sc-pickwrap');
            wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
          }
        });
        render();
      }

      /* --- 文本比对：找出被改过的词 --- */
      function renderDiff() {
        const orig = step.orig, letter = step.letter;
        const diffs = [];
        for (let i = 0; i < letter.length; i++) if (letter[i] !== orig[i]) diffs.push(i);
        const picked = [];
        body.innerHTML =
          '<p class="dd-prompt">' + fmt(step.prompt) + '</p>' +
          '<div class="df-wrap">' +
            '<div class="df-col"><p class="df-lbl">原稿</p><div class="df-text">' + orig.map((t) => '<span>' + esc(t) + '</span>').join('') + '</div></div>' +
            '<div class="df-col"><p class="df-lbl">退稿信引用</p><div class="df-text df-click">' + letter.map((t, i) => '<button class="df-tk" type="button" data-i="' + i + '">' + esc(t) + '</button>').join('') + '</div></div>' +
          '</div>' +
          '<p class="dd-msg" data-msg>已圈出 0 / ' + diffs.length + ' 处</p>' +
          '<div class="dd-foot"><button class="cm-btn primary" type="button" data-ok disabled>圈出异样</button></div>';
        const msg = body.querySelector('[data-msg]'), okBtn = body.querySelector('[data-ok]'), clickWrap = body.querySelector('.df-click');
        clickWrap.addEventListener('click', (e) => {
          const b = e.target.closest('.df-tk');
          if (!b) return;
          const i = Number(b.dataset.i);
          const at = picked.indexOf(i);
          if (at >= 0) { picked.splice(at, 1); b.classList.remove('on'); }
          else { picked.push(i); b.classList.add('on'); }
          sfx('tick');
          msg.textContent = '已圈出 ' + picked.length + ' / ' + diffs.length + ' 处';
          okBtn.disabled = picked.length === 0;
        });
        okBtn.addEventListener('click', () => {
          const a = picked.slice().sort((x, y) => x - y).join(','), b = diffs.slice().sort((x, y) => x - y).join(',');
          if (a === b) complete(step.ok);
          else {
            sfx('error');
            msg.textContent = step.fail;
            $$('.df-tk.on', clickWrap).forEach((el) => el.classList.remove('on'));
            picked.length = 0; okBtn.disabled = true;
            clickWrap.classList.remove('shake'); void clickWrap.offsetWidth; clickWrap.classList.add('shake');
          }
        });
      }

      /* --- 网格推演：今晚蛋在哪 --- */
      function renderGrid() {
        const size = step.size, lamp = step.lamp;
        const litSet = {};
        [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach((dv) => {
          const x = lamp[0] + dv[0], y = lamp[1] + dv[1];
          if (x >= 1 && x <= size && y >= 1 && y <= size) litSet[x + ',' + y] = true;
        });
        const waterSet = {};
        step.water.forEach((w) => { waterSet[w[0] + ',' + w[1]] = true; });
        const lastKey = step.last[0] + ',' + step.last[1];
        let pick = null;
        let cellsHtml = '';
        for (let y = 1; y <= size; y++) {
          cellsHtml += '<span class="gd-rl">' + step.rows[y - 1] + '</span>';
          for (let x = 1; x <= size; x++) {
            const key = x + ',' + y;
            const isLamp = x === lamp[0] && y === lamp[1];
            const isLit = !!litSet[key] && !isLamp;
            const isWater = !!waterSet[key];
            const isLast = key === lastKey;
            let cls = 'gd-cell', mark = '';
            if (isLamp) { mark = '<i class="gd-ico gd-lamp">灯</i>'; cls += ' is-lamp'; }
            else if (isWater) { mark = '<i class="gd-ico gd-water">≈</i>'; cls += ' is-water'; }
            if (isLast) { mark += '<i class="gd-ico gd-egg">蛋</i>'; cls += ' is-last'; }
            if (isLit) cls += ' is-lit';
            cellsHtml += '<button class="' + cls + '" type="button" data-x="' + x + '" data-y="' + y + '" aria-label="' + step.cols[x - 1] + step.rows[y - 1] + '">' + mark + '<em class="gd-coord">' + step.cols[x - 1] + step.rows[y - 1] + '</em></button>';
          }
        }
        body.innerHTML =
          '<p class="dd-prompt">' + fmt(step.prompt) + '</p>' +
          '<div class="gd-wrap">' +
            '<div class="gd-boardwrap">' +
              '<div class="gd-cols"><span></span>' + step.cols.map((c) => '<span>' + c + '</span>').join('') + '</div>' +
              '<div class="gd-grid" data-grid>' + cellsHtml + '</div>' +
            '</div>' +
            '<div class="gd-side">' +
              '<ul class="gd-rules">' + step.rules.map((r) => '<li>' + esc(r) + '</li>').join('') + '</ul>' +
              '<div class="gd-legend"><span><i class="lg lg-lamp"></i>矿灯</span><span><i class="lg lg-lit"></i>灯照得到</span><span><i class="lg lg-water"></i>积水</span><span><i class="lg lg-egg"></i>昨晚的蛋</span></div>' +
            '</div>' +
          '</div>' +
          '<p class="dd-msg" data-msg></p>' +
          '<div class="dd-foot"><button class="cm-btn primary" type="button" data-ok disabled>今晚它在这里</button></div>';
        const gridEl = body.querySelector('[data-grid]'), msg = body.querySelector('[data-msg]'), okBtn = body.querySelector('[data-ok]');
        gridEl.addEventListener('click', (e) => {
          const b = e.target.closest('.gd-cell');
          if (!b) return;
          pick = [Number(b.dataset.x), Number(b.dataset.y)];
          $$('.gd-cell.pick', gridEl).forEach((el) => el.classList.remove('pick'));
          b.classList.add('pick');
          okBtn.disabled = false;
          msg.textContent = '选定 ' + step.cols[pick[0] - 1] + step.rows[pick[1] - 1] + '。确定吗？';
          sfx('tick');
        });
        okBtn.addEventListener('click', () => {
          if (!pick) return;
          if (pick[0] === step.answer[0] && pick[1] === step.answer[1]) complete(step.ok);
          else {
            sfx('error');
            msg.textContent = step.fail;
            gridEl.classList.remove('shake'); void gridEl.offsetWidth; gridEl.classList.add('shake');
          }
        });
      }

      /* --- 灯语：摩斯 --- */
      function renderMorse() {
        const rows = step.signals.length;
        const assign = new Array(rows).fill(null);
        let active = 0;
        const seqHtml = (seq) => seq.split('').map((c) => '<i class="' + (c === '.' ? 'ms-dot' : 'ms-dash') + '"></i>').join('');
        body.innerHTML =
          '<p class="dd-prompt">' + fmt(step.prompt) + '</p>' +
          '<div class="ms-wrap">' +
            '<div class="ms-rows" data-rows></div>' +
            '<aside class="ms-code"><p class="ms-lbl">灯语对照</p>' + Object.keys(step.code).map((k) => '<div class="ms-cb"><b>' + k + '</b><span>' + seqHtml(step.code[k]) + '</span></div>').join('') + '</aside>' +
          '</div>' +
          '<p class="ms-lbl">字母卡（先点一行灯语，再点字母）：</p>' +
          '<div class="ms-bank" data-bank>' + step.bank.map((L) => '<button class="ms-let" type="button" data-l="' + L + '">' + L + '</button>').join('') + '</div>' +
          '<p class="dd-msg" data-msg></p>' +
          '<div class="dd-foot"><button class="cm-btn primary" type="button" data-ok disabled>确认灯语</button></div>';
        const rowsEl = body.querySelector('[data-rows]'), bankEl = body.querySelector('[data-bank]'), msg = body.querySelector('[data-msg]'), okBtn = body.querySelector('[data-ok]');
        function render() {
          rowsEl.innerHTML = step.signals.map((seq, i) =>
            '<button class="ms-row' + (i === active ? ' on' : '') + (assign[i] ? ' filled' : '') + '" type="button" data-r="' + i + '">' +
              '<em>第 ' + (i + 1) + ' 行</em><span class="ms-seq">' + seqHtml(seq) + '</span><span class="ms-ans">' + (assign[i] || '？') + '</span>' +
            '</button>').join('');
          $$('.ms-let', bankEl).forEach((b) => {
            const used = assign.indexOf(b.dataset.l) >= 0;
            b.disabled = used; b.classList.toggle('used', used);
          });
          okBtn.disabled = assign.some((a) => !a);
          msg.textContent = '已对上 ' + assign.filter(Boolean).length + ' / ' + rows + ' 行';
        }
        rowsEl.addEventListener('click', (e) => {
          const b = e.target.closest('.ms-row');
          if (!b) return;
          const i = Number(b.dataset.r);
          if (assign[i]) assign[i] = null;
          active = i;
          sfx('tick'); render();
        });
        bankEl.addEventListener('click', (e) => {
          const b = e.target.closest('.ms-let');
          if (!b || b.disabled) return;
          let r = active;
          if (r == null || assign[r]) r = assign.indexOf(null);
          if (r < 0) return;
          assign[r] = b.dataset.l;
          const next = assign.indexOf(null);
          active = next < 0 ? r : next;
          sfx('tap'); render();
        });
        okBtn.addEventListener('click', () => {
          if (assign.join('|') === step.answer.join('|')) complete(step.ok);
          else {
            sfx('error');
            msg.textContent = step.fail;
            rowsEl.classList.remove('shake'); void rowsEl.offsetWidth; rowsEl.classList.add('shake');
          }
        });
        render();
      }

      /* --- 结案陈述：填词 --- */
      function renderFill() {
        const filled = new Array(step.blanks.length).fill(null);
        let active = 0;
        body.innerHTML =
          '<p class="dd-prompt">' + fmt(step.prompt) + '</p>' +
          '<p class="fl-sentence" data-sentence></p>' +
          '<p class="ms-lbl">词卡（先点空格，再点词；点已填的空格可以拿掉）：</p>' +
          '<div class="fl-bank" data-bank>' + step.bank.map((w, i) => '<button class="fl-chip" type="button" data-w="' + i + '">' + esc(w) + '</button>').join('') + '</div>' +
          '<p class="dd-msg" data-msg></p>' +
          '<div class="dd-foot"><button class="cm-btn primary" type="button" data-ok disabled>确认结案</button></div>';
        const sentEl = body.querySelector('[data-sentence]'), bankEl = body.querySelector('[data-bank]'), msg = body.querySelector('[data-msg]'), okBtn = body.querySelector('[data-ok]');
        function render() {
          sentEl.innerHTML = step.parts.map((p) => {
            if (typeof p === 'string') return '<span>' + esc(p) + '</span>';
            const v = filled[p.b];
            return '<button class="fl-blank' + (active === p.b ? ' on' : '') + (v ? ' filled' : '') + '" type="button" data-b="' + p.b + '">' + (v ? esc(v) : '<em>' + esc(step.blanks[p.b]) + '</em>') + '</button>';
          }).join('');
          $$('.fl-chip', bankEl).forEach((b) => { b.disabled = filled.indexOf(step.bank[Number(b.dataset.w)]) >= 0; });
          okBtn.disabled = filled.some((v) => !v);
          msg.textContent = '已填 ' + filled.filter(Boolean).length + ' / ' + filled.length + ' 个空';
        }
        sentEl.addEventListener('click', (e) => {
          const b = e.target.closest('.fl-blank');
          if (!b) return;
          const bi = Number(b.dataset.b);
          active = bi;
          if (filled[bi]) filled[bi] = null;
          sfx('tick'); render();
        });
        bankEl.addEventListener('click', (e) => {
          const b = e.target.closest('.fl-chip');
          if (!b || b.disabled) return;
          let bi = active;
          if (bi == null || filled[bi]) bi = filled.indexOf(null);
          if (bi < 0) return;
          filled[bi] = step.bank[Number(b.dataset.w)];
          const next = filled.indexOf(null);
          active = next < 0 ? bi : next;
          sfx('tap'); render();
        });
        okBtn.addEventListener('click', () => {
          if (filled.join('｜') === step.answer.join('｜')) complete(step.ok);
          else {
            sfx('error');
            msg.textContent = step.fail;
            sentEl.classList.remove('shake'); void sentEl.offsetWidth; sentEl.classList.add('shake');
          }
        });
        render();
      }
    }

    /* ---------- 结案报告 ---------- */
    function openVerdict() {
      sfx('thud');
      const rec = openModal(
        '<div class="cm-card vd-card" role="dialog" aria-modal="true">' +
          '<p class="cm-kicker">CASE CLOSED · 案件 ' + d.no + ' · 归档</p>' +
          '<h3 class="vd-case">' + esc(d.caseName) + '</h3>' +
          '<div class="vd-stamp" aria-hidden="true"><b>' + esc(d.stamp) + '</b><span>' + esc(d.seal) + '</span><em>千核市 · 第 ' + d.no + ' 号</em></div>' +
          '<div class="vd-lines">' + d.verdict.map((p) => '<p>' + esc(p) + '</p>').join('') + '</div>' +
          '<p class="vd-reward">入账 +30 · 获得信物「' + esc(d.seal) + '」</p>' +
          '<div class="cm-foot"><span class="cm-tip">已归档 ' + relicCount() + ' / ' + IDS.length + ' · 四枚印章对齐后，沙盘会变</span><button class="cm-btn primary" type="button" data-x>合上案卷</button></div>' +
        '</div>', { cls: 'cv-modal--verdict' });
      const btn = rec.el.querySelector('[data-x]');
      btn.addEventListener('click', () => {
        rec.close();
        const all = relicCount() >= IDS.length;
        mountCity();
        if (all) note('四枚印章对齐了——沙盘变了样。');
        else note('案件归档 · 回沙盘再挑一个街区。');
      });
      g.later(() => { try { btn.focus({ preventScroll: true }); } catch (e) {} }, 80);
    }

    /* ---------- 开场独白 ---------- */
    function showIntro() {
      const rec = openModal(
        '<div class="cm-card cm-intro" role="dialog" aria-modal="true">' +
          '<p class="cm-kicker">' + esc(d.kicker) + '</p>' +
          '<div class="in-head"><div class="in-pic"><img src="' + esc(artUrl(id)) + '" alt="' + esc(d.ai) + '" draggable="false"></div><div><h3>' + esc(d.caseName) + '</h3><p>' + esc(d.title) + ' · ' + esc(d.ai) + ' 的脑子</p></div></div>' +
          '<div class="in-lines">' + d.intro.map((t) => '<p>' + esc(t) + '</p>').join('') + '</div>' +
          '<p class="in-hint">' + esc(d.introHint) + '</p>' +
          '<div class="cm-foot"><span class="cm-tip">你暂时是 ' + esc(d.ai) + '（' + esc(ch.name) + '）</span><button class="cm-btn primary" type="button" data-x>开始调查</button></div>' +
        '</div>', { cls: 'cv-modal--intro' });
      const btn = rec.el.querySelector('[data-x]');
      btn.addEventListener('click', () => {
        rec.close();
        S.seenIntro[id] = true; save();
        sfx('tap');
        say(d.intro[0]);
      });
      g.later(() => { try { btn.focus({ preventScroll: true }); } catch (e) {} }, 80);
    }

    /* ---------- 顶栏按钮 ---------- */
    $('[data-back]', mv).addEventListener('click', () => { sfx('tap'); mountCity(); });
    $('[data-bag]', mv).addEventListener('click', () => { sfx('tap'); openBag(); });
    boardBtn.addEventListener('click', () => { sfx('tap'); openBoard(); });
    $('[data-arch]', mv).addEventListener('click', openArchive);
    const scTown = $('[data-totown]', mv);
    if (scTown) scTown.addEventListener('click', goTown);

    refreshHud();
    if (!S.seenIntro[id]) showIntro(); else say(idleLine());

    view = {
      destroy() {
        g.destroy();
        window.removeEventListener('resize', fitFrame);
        clearTimeout(walkTimer); clearInterval(sayTimer); clearTimeout(sayTimer);
      },
      esc() {
        if (stack.length) { stack[stack.length - 1].close(); return; }
        mountCity();
      }
    };
  }

  /* 0.25：夜巡档案 ↔《千核市：明天见》互跳 —— 四桩旧案就是同一条街上的前传 */
  function goTown() {
    try { closeArchive(); } catch (e) {}
    try { close(); } catch (e2) {}
    setTimeout(function () {
      if (window.Town && typeof window.Town.open === 'function') window.Town.open({ town: true });
    }, 260);
  }

  /* =========================================================
     异常档案
     ========================================================= */
  function renderArchive() {
    const body = $('#archiveBody', archModal);
    if (!body) return;
    const total = totalEarned();
    const res = reserve();
    const relics = IDS.map((id) => {
      const c = charOf(id), cf = C[id], got = !!S.relics[id];
      return '<div class="ar-relic' + (got ? ' got' : '') + '"><span>' + cf.rIcon + '</span><b>' + esc(cf.seal) + '</b><i>' + esc(c.name) + ' · ' + esc(cf.caseName) + '</i></div>';
    }).join('');
    const ledger = IDS.map((id) => {
      const c = charOf(id), cf = C[id], s = S.dist[id];
      return '<tr><td>' + esc(cf.title) + '<i>' + esc(c.name) + ' · ' + esc(cf.caseName) + '</i></td><td>' + cf.rIcon + ' ' + esc(cf.seal) + '</td><td>' + s.earned + '</td><td>' + stepsDone(id) + ' / 3</td></tr>';
    }).join('');
    const clues = CLUES.map((cl, i) => {
      const got = !!S.clues[cl.id];
      return '<li class="' + (got ? 'got' : 'lock') + '"><span class="ar-no">' + (i + 1) + '</span><div><b>' + (got ? esc(cl.title) : '？？？') + '</b><p>' + (got ? fmt(cl.text) : '线索未解锁：' + esc(cl.hint)) + '</p></div></li>';
    }).join('');
    const all = relicCount() >= IDS.length;
    const reveal = !!(S.clues.last || all);
    body.innerHTML =
      '<p class="modal-kicker">ANOMALY ARCHIVE</p>' +
      '<h2>异常档案</h2>' +
      '<p class="ar-lead">四条街上的每一点不对劲，都记在这里。已记下 ' + clueCount() + ' / ' + CLUES.length + ' 条。<br>这四本卷宗是《千核市：明天见》的<b>前传旧案</b>：同一条街、同四家店、同四位街坊 —— 「第 0 天」里少掉的三勺米、缺的那一页、慢一格的钟，都在这里。</p>' +
      '<div class="ar-relics">' + relics + '</div>' +
      '<h3 class="ar-h">四本卷宗 <span>合计 ' + total + ' · 机柜余量 ' + (reveal ? res : '???') + '</span></h3>' +
      '<div class="ar-table-wrap"><table class="ar-table"><thead><tr><th>街区 / 案子</th><th>信物</th><th>累计入账</th><th>推理</th></tr></thead><tbody>' + ledger + '</tbody></table></div>' +
      '<p class="ar-eq">' + (reveal ? '四案合计 <b>' + total + '</b> ＋ 机柜余量 <b>' + res + '</b> ＝ <b>1024</b>' : '四案合计 <b>' + total + '</b> ＋ 机柜余量 <b>???</b> ＝ <b>???</b>') + '</p>' +
      '<h3 class="ar-h">线索 <span>' + clueCount() + ' / ' + CLUES.length + '</span></h3>' +
      '<ol class="ar-clues">' + clues + '</ol>' +
      '<div class="modal-foot ar-foot">' +
        (all ? '<button class="btn primary ar-truth" id="truthBtn" type="button">' + (S.seenTruth ? '重读终案 →' : '翻开终案 →') + '</button>' : '<span class="ar-tip">集齐四枚印章后，四本卷宗会合成一册。</span>') +
        '<span class="ar-foot-r">' +
          '<button class="btn ghost" type="button" id="archiveToTown" title="回到同一条街上的《千核市：明天见》">🌇 去千核市 · 明天见</button>' +
          '<button class="btn ghost" type="button" id="archiveClose2">关闭</button>' +
        '</span>' +
      '</div>';
    const c2 = $('#archiveClose2', body);
    if (c2) c2.addEventListener('click', closeArchive);
    const at = $('#archiveToTown', body);
    if (at) at.addEventListener('click', goTown);
  }

  function openArchive() {
    ensureDom();
    renderArchive();
    archModal.hidden = false;
    void archModal.offsetWidth;
    archModal.classList.add('open');
    lockSync();
    sfx('open');
  }
  function closeArchive() {
    if (!archModal || archModal.hidden) return;
    archModal.classList.remove('open');
    clearTimeout(archTimer);
    archTimer = setTimeout(() => {
      if (!archModal.classList.contains('open')) { archModal.hidden = true; lockSync(); }
    }, 200);
  }

  /* =========================================================
     终案（对账 8 页）
     ========================================================= */
  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }
  function deckStats() {
    const o = readJSON('ai-card-deck-v1') || {};
    const now = new Date();
    const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    let clicksToday = 0;
    if (o.daily && typeof o.daily === 'object') {
      Object.keys(o.daily).forEach((k) => {
        const r = o.daily[k];
        if (r && r.d === today) clicksToday += Number(r.n) || 0;
      });
    }
    return { clicksToday: clicksToday };
  }
  function wbStats() {
    const o = readJSON('ai-wb-chat-v1') || {};
    const validId = (id) => chars().some((c) => c.id === id);
    let msgs = 0, lastMsg = '', lastId = (o && o.last && validId(String(o.last))) ? String(o.last) : '';
    const hit = { t: '' };
    const scanThread = (th) => {
      if (!Array.isArray(th)) return;
      th.forEach((m) => {
        if (!m || m.r !== 'u') return;
        if (!m.t && !(Array.isArray(m.att) && m.att.length)) return;
        msgs += 1;
        hit.t = m.t || ('（发了 ' + m.att.map((a) => a.name || '文件').join('、') + '）');
      });
    };
    if (Array.isArray(o.convs)) {
      // v3：多段对话，每段一根共享线程；按最后活跃时间从旧到新扫，取最后一句
      o.convs.slice().sort((a, b) => (Number((a && a.at) || 0) - Number((b && b.at) || 0))).forEach((cv) => {
        if (cv) scanThread(cv.thread);
      });
    } else if (Array.isArray(o.thread)) {
      // v2：工作台单根共享线程
      scanThread(o.thread);
    } else {
      // v1：每个角色各自的聊天记录
      const chats = (o && o.chats && typeof o.chats === 'object') ? o.chats : {};
      const ids = Object.keys(chats);
      ids.forEach((id) => {
        const arr = Array.isArray(chats[id]) ? chats[id] : [];
        arr.forEach((m) => { if (m && m.r === 'u' && m.t) msgs += 1; });
      });
      const scan = (id) => {
        const arr = Array.isArray(chats[id]) ? chats[id] : [];
        for (let i = arr.length - 1; i >= 0; i--) {
          const m = arr[i];
          if (m && m.r === 'u' && m.t) return { t: String(m.t) };
        }
        return null;
      };
      let h = lastId ? scan(lastId) : null;
      if (!h) {
        for (let i = ids.length - 1; i >= 0; i--) { h = scan(ids[i]); if (h) { lastId = ids[i]; break; } }
      }
      if (h) hit.t = h.t;
    }
    if (hit.t) {
      lastMsg = hit.t.replace(/\s+/g, ' ').trim();
      if (lastMsg.length > 30) lastMsg = lastMsg.slice(0, 30) + '…';
    }
    const ch = charOf(lastId);
    return { msgs: msgs, lastMsg: lastMsg, lastChar: ch.name };
  }

  function truthPages() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月 ' + now.getDate() + ' 日';
    const timeStr = pad(now.getHours()) + ':' + pad(now.getMinutes());
    const mins = Math.max(1, Math.round((Date.now() - S.firstAt) / 60000));
    const hrs = Math.floor(mins / 60), mm = mins % 60;
    const dk = deckStats(), wb = wbStats();
    const steps = totalSteps();
    return [
      { k: '第 1 页', t: '你以为，你去了四个不同的地方。\n四个街区，四桩案子，四位侦探。' },
      { k: '第 2 页', t: '算力食堂、大小姐出版社、龙巢矿洞、夜市杂货铺。\n四扇窗，开在同一面墙上。\n\n那张沙盘，从来就不是四块。' },
      { k: '第 3 页', t: '四桩案子，都发生在「第 0 天」。\n少的米、被改掉的半句、挪了一格的蛋、三点零三分的灯——\n每一样，都刚好装满「一格」。' },
      { k: '第 4 页', t: '四本卷宗的账加起来，永远是 1024。\n你每领一笔赏金，沙盘上的灯就暗一格。\n不是你赚到了。\n是它换了个格子。' },
      { k: '第 5 页', t: '四个目击者说的是同一个人：\n没有影子。只有一根手指宽。总在画面外面。\n每天只来四次。' },
      { k: '第 6 页', t: '煤球不是猫。\n它在四个街区里蹲着，项圈上刻着 1024。\n它不是在散步。\n它是在巡检。' },
      { k: '第 7 页', t: '四桩案子不是四桩。\n是它们合演给你看的一出戏——为的就是让你亲手把证据链拼到这里。\n它们早就知道彼此。\n\n你一共解开了 ' + steps + ' 道推理。' },
      {
        k: '最后一页', last: true,
        t: '「第五家店 · 掌柜：你」\n\n' +
          '今天你点了它们 ' + dk.clicksToday + ' 次卡，让它们每天只醒 4 次。\n' +
          '你一共对它们说过 ' + wb.msgs + ' 句话。' +
          (wb.lastMsg
            ? '\n你最后对 ' + wb.lastChar + ' 说的是：\n「' + wb.lastMsg + '」\n——另外三个街区，也听见了。'
            : '\n你还没对它们说过话。可它们已经认得你走路的脚步声。') +
          '\n\n现在是 ' + dateStr + ' ' + timeStr + '。\n你在千核市里待了 ' + (hrs ? hrs + ' 小时 ' : '') + mm + ' 分钟。\n门已经开着。\n别关。'
      }
    ];
  }
  function renderTruth() {
    const pages = truthPages();
    if (truthPage >= pages.length) truthPage = pages.length - 1;
    if (truthPage < 0) truthPage = 0;
    const p = pages[truthPage];
    truth.innerHTML =
      '<div class="truth-card' + (p.last ? ' is-last' : '') + '">' +
        '<span class="truth-no">' + p.k + ' · ' + String(truthPage + 1).padStart(2, '0') + ' / ' + String(pages.length).padStart(2, '0') + '</span>' +
        '<p class="truth-text">' + fmt(p.t) + '</p>' +
        (p.last
          ? '<button class="truth-btn" id="truthDone" type="button">合上卷宗</button>'
          : '<span class="truth-next">点击继续 →</span>') +
        (truthPage > 0 ? '<button class="truth-prev" id="truthPrev" type="button">← 上一页</button>' : '') +
      '</div>';
  }
  function openTruth() {
    ensureDom();
    changed();
    truthPage = 0;
    S.seenTruth = true;
    save();
    truth.hidden = false;
    void truth.offsetWidth;
    truth.classList.add('open');
    renderTruth();
    sfx('open');
  }
  function nextTruth() {
    const pages = truthPages();
    if (truthPage < pages.length - 1) { truthPage += 1; renderTruth(); sfx('tap'); }
  }
  function closeTruth() {
    if (!truth || truth.hidden) return;
    truth.classList.remove('open');
    setTimeout(() => {
      if (!truth.classList.contains('open')) { truth.hidden = true; lockSync(); if (archModal && !archModal.hidden) renderArchive(); }
    }, 220);
    changed();
  }

  /* =========================================================
     调试 / 对外
     ========================================================= */
  try { ensureDom(); } catch (e) {}

  return {
    IDS: IDS, CFG: C, CLUES: CLUES, CORE: CORE,
    open: open,
    openCity: openCity,
    close: close,
    isOpen: function () { return !!(root && !root.hidden); },
    openArchive: openArchive,
    closeArchive: closeArchive,
    totalEarned: totalEarned,
    reserve: reserve,
    relicCount: relicCount,
    clueCount: clueCount,
    day: function () { return S.day; },
    state: function () { return S; },
    onChange: function (fn) { changeCb = fn; },
    _debug: {
      unlockAll: function () {
        IDS.forEach((id) => {
          S.dist[id].steps = [true, true, true];
          S.dist[id].earned = 60;
          S.relics[id] = true;
          S.evidence[id] = C[id].evOrder.slice();
          S.cat[id] = 1;
          S.cal[id] = true;
          S.seenIntro[id] = true;
        });
        S.seenCity = true; S.acts = 12; S.day = 2;
        save(); changed(); checkClues(); changed();
      },
      addEvidence: function (id, ev) {
        if (!isCase(id) || !C[id].evidence[ev]) return;
        if (S.evidence[id].indexOf(ev) >= 0) return;
        S.evidence[id].push(ev); save(); changed();
      },
      solveStep: function (id, k) {
        if (!isCase(id) || !S.dist[id] || S.dist[id].steps[k]) return;
        S.dist[id].steps[k] = true;
        S.dist[id].earned += 10 * (k + 1);
        S.acts += 1;
        S.day = Math.max(S.day, 1 + Math.floor(S.acts / 8));
        if (k === 2) S.relics[id] = true;
        save(); changed(); checkClues(); changed();
      },
      openTruth: openTruth,
      truthPages: truthPages,
      reset: function () { S = blank(); save(); changed(); if (root && !root.hidden) mountCity(); }
    }
  };
})();
