/* =========================================================
   AI 卡册 · 协作卡包 UI（抽卡 / 星光成包 / 卡包列表）
   - 抽卡：组包模式下在卡册里把卡牌向上滑（app.js 负责手势，调 PackUI.pull / releasePull / add）
          或者点托盘里的「＋ 从名单选」
   - 成包：点「组成卡包」→ 全屏星光特效（可点任意处跳过）→ 结果面板（起名 / 再调一下 / 保存并打开）
   - 保存：Packs.create(...) → Workbench.openPack(id) 直接进工作台，用卡包协作
   - 卡包列表：顶栏「🎴 卡包」→ 打开 / 删除 / 新建
   ========================================================= */
window.PackUI = (function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const CHARS = window.CHARACTERS || [];
  const Packs = window.Packs || null;
  const MAX = Packs ? Packs.MAX : 4;
  const MIN = Packs ? Packs.MIN : 2;
  const art = (id) => (window.CardCover && window.CardCover.url(id)) || ('assets/chars/' + id + '.png');
  const charOf = (id) => CHARS.find((c) => c.id === id) || null;
  const nameOf = (id) => { const c = charOf(id); return c ? c.name : String(id || ''); };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sfx = (n) => { if (window.Sfx) { try { Sfx.play(n); } catch (e) {} } };
  const lock = () => { if (window.syncOverlayLock) { try { window.syncOverlayLock(); } catch (e) {} } };
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  let els = null;
  let picking = false;
  let picked = [];
  let pulledEl = null;
  let celebrating = false;
  let cineTimer = null;
  let fxHideTimer = null;
  let toastTimer = null;
  let modalArmed = '';
  let modalArmedTimer = null;
  let packEditing = '';
  let packEditState = null;
  const cleanPackName = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 28);

  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function init() {
    if (els) return;
    els = {
      btn: $('#packBtn'),
      modal: $('#packModal'), modalClose: $('#packClose'), modalX: $('#packCloseX'),
      list: $('#packList'), newBtn: $('#packNew'),
      tray: $('#packTray'), slots: $('#ptSlots'), go: $('#ptGo'), cancel: $('#ptCancel'),
      rosterBtn: $('#ptRosterBtn'), roster: $('#ptRoster'), hint: $('#ptHint'),
      fx: $('#packFx'), stars: $('#pfStars'), cards: $('#pfCards'), cine: $('#pfCine'),
      result: $('#pfResult'), title: $('#pfTitle'), members: $('#pfMembers'),
      name: $('#pfName'), redo: $('#pfRedo'), save: $('#pfSave'), skip: $('#pfSkip')
    };
    if (!els.btn || !els.tray || !els.fx || !els.modal) return;

    els.btn.addEventListener('click', openModal);
    els.modalX.addEventListener('click', closeModal);
    els.modalClose.addEventListener('click', closeModal);
    if (els.newBtn) els.newBtn.addEventListener('click', () => { closeModal(); startPick(); });
    els.modal.addEventListener('click', (e) => {
      if (e.target === els.modal) { closeModal(); return; }
      const ren = e.target.closest('[data-pack-ren]');
      if (ren) {
        const id = ren.dataset.packRen;
        if (packEditing && packEditing !== id) commitPackRename(true);
        startPackRename(id);
        return;
      }
      const open = e.target.closest('[data-pack-open]');
      if (open) {
        if (packEditing || (packEditState && !packEditState.done)) commitPackRename(true);
        const id = open.dataset.packOpen;
        closeModal(true);
        if (window.Workbench) Workbench.openPack(id);
        return;
      }
      const del = e.target.closest('[data-pack-del]');
      if (del) {
        if (packEditing) commitPackRename(true);
        const id = del.dataset.packDel;
        if (modalArmed === id) {
          modalArmed = '';
          clearTimeout(modalArmedTimer);
          const p = Packs.get(id);
          Packs.remove(id);
          renderModal();
          toast((p ? '已删除卡包「' + p.name + '」' : '已删除卡包'));
        } else {
          modalArmed = id;
          renderModal();
          clearTimeout(modalArmedTimer);
          modalArmedTimer = setTimeout(() => { if (modalArmed === id) { modalArmed = ''; renderModal(); } }, 2600);
        }
        return;
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (els.modal.classList.contains('open')) { closeModal(); return; }
      if (!els.fx.hidden) {
        if (!els.fx.classList.contains('result')) showResult();
        else redo();
        return;
      }
      if (picking && els.roster && !els.roster.hidden) { hideRoster(); return; }
    });

    els.cancel.addEventListener('click', cancelPick);
    els.go.addEventListener('click', goForm);
    els.rosterBtn.addEventListener('click', toggleRoster);
    els.roster.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pt-char]');
      if (!b) return;
      const id = b.dataset.ptChar;
      if (picked.indexOf(id) >= 0) removePicked(id);
      else add(id, null);
    });
    els.slots.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pt-del]');
      if (!b) return;
      removePicked(b.dataset.ptDel);
    });

    /* 星光成包 */
    els.fx.addEventListener('click', () => {
      if (!els.fx.classList.contains('result')) showResult();
    });
    els.redo.addEventListener('click', (e) => { e.stopPropagation(); redo(); });
    els.save.addEventListener('click', (e) => { e.stopPropagation(); savePack(); });
    els.name.addEventListener('click', (e) => e.stopPropagation());
    els.name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); savePack(); }
    });
    if (Packs) Packs.onChange(syncPackBtn);
    syncPackBtn();
  }

  /* ---------------- 顶栏按钮 / 卡包列表弹窗 ---------------- */
  function syncPackBtn() {
    if (!els || !els.btn) return;
    const n = Packs ? Packs.list().length : 0;
    els.btn.innerHTML = '<span aria-hidden="true">🎴</span>' + (n ? '<b class="cnt">' + n + '</b>' : '');
    els.btn.title = '协作卡包：把 2–4 位 AI 组成班组，让它们接力干活' + (n ? '（已有 ' + n + ' 个）' : '');
    els.btn.setAttribute('aria-label', '协作卡包' + (n ? '（' + n + '）' : ''));
  }
  function relTime(t) {
    const d = Date.now() - (Number(t) || 0);
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
    const dt = new Date(Number(t) || 0);
    return (dt.getMonth() + 1) + '-' + dt.getDate();
  }
  function renderModal() {
    if (!els || !els.list) return;
    const packs = Packs ? Packs.list() : [];
    if (!packs.length) {
      els.list.innerHTML =
        '<div class="pack-empty">' +
          '<span class="pack-empty-mark">🎴</span>' +
          '<b>还没有卡包</b>' +
          '<p>点下面「抽卡组新包」，回到卡册把喜欢的 AI 卡牌<strong>向上滑</strong>抽出来，' +
          '集齐 2–4 位，星光一闪就成包了。之后在工作台里把卡包里的卡<strong>拖进对话框</strong>，就能让它们接力干活。</p>' +
        '</div>';
      return;
    }
    els.list.innerHTML = packs.map((p) => {
      const avas = p.chars.map((id) =>
        '<span class="pack-ava" title="' + esc(nameOf(id)) + '"><img src="' + art(id) + '" alt="" draggable="false"></span>'
      ).join('');
      const armed = modalArmed === p.id;
      const renaming = packEditing === p.id;
      const info = renaming
        ? '<div class="pack-info editing"><input class="pack-rename-input" type="text" maxlength="28" spellcheck="false" value="' + esc(p.name) + '" placeholder="给卡包起个名字（留空保留原名）" aria-label="卡包名称"></div>'
        : '<div class="pack-info">' +
            '<b>' + esc(p.name) + '</b>' +
            '<span>' + p.chars.length + ' 位 · ' + esc(p.chars.map(nameOf).join(' → ')) + '</span>' +
            '<i>' + esc(relTime(p.at)) + '</i>' +
          '</div>';
      return '<div class="pack-row' + (armed ? ' armed' : '') + (renaming ? ' renaming' : '') + '" data-pack="' + esc(p.id) + '">' +
        '<div class="pack-avas">' + avas + '</div>' +
        info +
        '<div class="pack-row-acts">' +
          '<button class="pack-ren" type="button" data-pack-ren="' + esc(p.id) + '" title="重命名这个卡包" aria-label="重命名这个卡包">✎</button>' +
          '<button class="pack-open" type="button" data-pack-open="' + esc(p.id) + '">打开 →</button>' +
          '<button class="pack-del" type="button" data-pack-del="' + esc(p.id) + '" title="删除这个卡包">' + (armed ? '再点一次删除' : '删除') + '</button>' +
        '</div>' +
      '</div>';
    }).join('');
    if (packEditing) wirePackRename();
  }
  /* 列表里给已保存的卡包改名：✎ 展开输入框，Enter / 失焦保存，Esc 取消 */
  function startPackRename(id) {
    if (!Packs) return false;
    const p = Packs.get(id);
    if (!p) return false;
    if (packEditState && !packEditState.done) {
      if (packEditing === id) {
        try { packEditState.inp.focus({ preventScroll: true }); packEditState.inp.select(); } catch (e) {}
        return true;
      }
      packEditing = id;
      renderModal();
      return true;
    }
    packEditing = id;
    renderModal();
    return true;
  }
  function commitPackRename(save) {
    const st = packEditState;
    const id = st ? st.id : packEditing;
    if (st && !st.done) st.done = true;
    packEditState = null;
    packEditing = '';
    const p = id && Packs ? Packs.get(id) : null;
    let msg = '';
    let nm = '';
    if (save && p && st && st.inp) {
      const raw = st.inp.value;
      nm = cleanPackName(raw);
      if (!nm) msg = '卡包名字不能为空 · 保留原名';
      else if (nm !== p.name) {
        if (Packs.rename(id, nm)) {
          if (window.Workbench && Workbench.syncPackName) { try { Workbench.syncPackName(id, nm); } catch (e) {} }
          msg = '卡包已改名为「' + nm + '」';
        } else msg = '卡包没能改名';
      }
    }
    renderModal();
    if (msg && els && els.modal && els.modal.classList.contains('open')) toast(msg);
  }
  function wirePackRename() {
    packEditState = null;
    if (!packEditing || !els || !els.list) return;
    const inp = els.list.querySelector('.pack-rename-input');
    if (!inp) return;
    const st = { id: packEditing, inp: inp, done: false };
    packEditState = st;
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitPackRename(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commitPackRename(false); }
    });
    inp.addEventListener('blur', () => {
      if (st.done) return;
      setTimeout(() => { if (!st.done && packEditState === st) commitPackRename(true); }, 110);
    });
    setTimeout(() => { try { inp.focus({ preventScroll: true }); inp.select(); } catch (e) {} }, 0);
  }
  function openModal() {
    init();
    if (!els) return;
    modalArmed = '';
    packEditing = '';
    packEditState = null;
    renderModal();
    els.modal.hidden = false;
    lock();
    void els.modal.offsetWidth;
    els.modal.classList.add('open');
    renderModal();
    sfx('open');
  }
  function closeModal(instant) {
    if (!els) return;
    if (packEditing || (packEditState && !packEditState.done)) commitPackRename(true);
    packEditing = '';
    packEditState = null;
    els.modal.classList.remove('open');
    modalArmed = '';
    if (instant) {
      els.modal.hidden = true;
      lock();
      return;
    }
    setTimeout(() => {
      if (els.modal.classList.contains('open')) return;
      els.modal.hidden = true;
      lock();
    }, 200);
  }

  /* ---------------- 抽卡（组包模式） ---------------- */
  function renderTray() {
    if (!els) return;
    const n = picked.length;
    const slots = [];
    for (let i = 0; i < MAX; i++) {
      const id = picked[i];
      if (id) {
        const c = charOf(id);
        slots.push('<button class="pt-slot filled" type="button" data-pt-del="' + esc(id) + '" title="' + esc(nameOf(id) + ' · 点一下挪出卡包') + '" style="--accent:' + (c ? c.accent : '#7ea2ff') + '">' +
          '<img src="' + art(id) + '" alt="" draggable="false">' +
          '<b>' + esc(nameOf(id)) + '</b>' +
          '<i>×</i>' +
        '</button>');
      } else {
        slots.push('<span class="pt-slot empty" aria-hidden="true">' + (i + 1) + '</span>');
      }
    }
    els.slots.innerHTML = slots.join('');
    if (els.hint) {
      els.hint.textContent = n === 0
        ? '在卡册里把卡牌向上滑，把 TA 抽出来（或点「从名单选」）· 集齐 2–4 位'
        : (n === 1
          ? '抽了 1 位 · 再抽一位就能组队协作'
          : (n < MAX ? '已抽 ' + n + ' 位 · 可以成包了，还能再抽 ' + (MAX - n) + ' 位' : '卡包已满 4 位 · 点 × 可以挪出某一位'));
    }
    if (els.go) {
      els.go.disabled = n < MIN;
      els.go.textContent = n < MIN ? '✦ 组成卡包（还差 ' + (MIN - n) + ' 位）' : '✦ 组成卡包 (' + n + '/' + MAX + ')';
    }
    if (els.roster) {
      els.roster.innerHTML = CHARS.map((c) => {
        const on = picked.indexOf(c.id) >= 0;
        return '<button class="pt-rc' + (on ? ' on' : '') + '" type="button" data-pt-char="' + c.id + '" title="' + esc(c.name + ' · ' + c.cn) + '">' +
          '<img src="' + art(c.id) + '" alt="" draggable="false"><span>' + esc(c.name) + '</span><i>' + (on ? '已选' : '＋') + '</i></button>';
      }).join('');
    }
  }
  function hideRoster() { if (els && els.roster) els.roster.hidden = true; if (els && els.rosterBtn) els.rosterBtn.classList.remove('on'); }
  function toggleRoster() {
    if (!els || !els.roster) return;
    const show = els.roster.hidden;
    els.roster.hidden = !show;
    els.rosterBtn.classList.toggle('on', show);
    renderTray();
  }
  function startPick() {
    init();
    if (!els) return;
    /* 抽卡要在卡册里上滑：若工作台正开着，先退回卡册 */
    if (window.Workbench && Workbench.isOpen()) { try { Workbench.close(); } catch (e) {} }
    picked = [];
    picking = true;
    pulledEl = null;
    document.body.classList.add('pack-picking');
    els.tray.hidden = false;
    void els.tray.offsetWidth;
    els.tray.classList.add('open');
    hideRoster();
    renderTray();
    sfx('open');
    toast('抽卡模式 · 在卡册里把卡牌向上滑（↑）抽进卡包');
  }
  function stopPick(silent) {
    picking = false;
    releasePull();
    if (els) {
      if (els.tray) {
        els.tray.classList.remove('open');
        /* 等淡出动画走完再藏，避免透明托盘挡住底部按钮 */
        setTimeout(() => { if (!picking && els && els.tray) els.tray.hidden = true; }, 280);
      }
      hideRoster();
    }
    document.body.classList.remove('pack-picking');
    if (!silent) toast('已取消组包');
  }
  function cancelPick() {
    if (!picking) return;
    if (celebrating) { hideFx(); }
    stopPick();
  }
  /* 上滑过程中的「把卡提起来」视觉（由 app.js 在 pointermove 中调用） */
  function pull(id, dy) {
    if (!picking || !id) return;
    const deck = $('#deck');
    const card = deck && deck.querySelector('.card[data-id="' + id + '"]');
    if (!card) return;
    if (pulledEl && pulledEl !== card) releasePull();
    const inner = card.querySelector('.card-inner');
    if (!inner) return;
    pulledEl = card;
    card.classList.add('pulling');
    const lift = Math.max(-170, Math.min(0, dy * 0.9));
    inner.style.transform = 'translateY(' + lift.toFixed(1) + 'px) scale(1.025)';
  }
  function releasePull() {
    if (!pulledEl) return;
    pulledEl.classList.remove('pulling');
    const inner = pulledEl.querySelector('.card-inner');
    if (inner) inner.style.transform = '';
    pulledEl = null;
  }
  function flyToSlot(id, fromEl, slotIndex) {
    if (!els || !els.slots) return;
    const slot = els.slots.querySelectorAll('.pt-slot')[slotIndex];
    if (!slot || !fromEl) return;
    const fr = fromEl.getBoundingClientRect();
    const tr = slot.getBoundingClientRect();
    if (!tr.width || !fr.width) return;
    const fly = document.createElement('div');
    fly.className = 'pack-fly';
    fly.innerHTML = '<img src="' + art(id) + '" alt="">';
    const w = Math.min(fr.width, 220);
    const h = w * 4 / 3;
    fly.style.width = w + 'px';
    fly.style.height = h + 'px';
    fly.style.left = (fr.left + fr.width / 2 - w / 2) + 'px';
    fly.style.top = (fr.top + fr.height / 2 - h / 2) + 'px';
    document.body.appendChild(fly);
    const dx = (tr.left + tr.width / 2) - (fr.left + fr.width / 2);
    const dy = (tr.top + tr.height / 2) - (fr.top + fr.height / 2);
    const s = Math.max(0.12, tr.width / w);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        fly.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) scale(' + s.toFixed(3) + ') rotate(18deg)';
        fly.style.opacity = '0.25';
      });
    });
    setTimeout(() => { if (fly.parentNode) fly.parentNode.removeChild(fly); }, 560);
  }
  /* 把某位角色抽进卡包（fromEl 可为空：名单选择时没有飞行的起点） */
  function add(id, fromEl) {
    init();
    if (!picking || !charOf(id)) return false;
    if (picked.indexOf(id) >= 0) { toast(nameOf(id) + ' 已经在卡包里了'); return false; }
    if (picked.length >= MAX) { toast('卡包最多 ' + MAX + ' 位 · 点槽位上的 × 可以先挪出一位'); return false; }
    picked.push(id);
    renderTray();
    const slotIndex = picked.length - 1;
    if (fromEl) {
      const card = fromEl.closest ? fromEl.closest('.card') : null;
      flyToSlot(id, card || fromEl, slotIndex);
      releasePull();
    }
    sfx('tap');
    toast('已抽入 ' + nameOf(id) + ' · 卡包 ' + picked.length + '/' + MAX);
    return true;
  }
  function removePicked(id) {
    const i = picked.indexOf(id);
    if (i < 0) return false;
    picked.splice(i, 1);
    renderTray();
    toast('已把 ' + nameOf(id) + ' 挪出卡包');
    return true;
  }

  /* ---------------- 星光成包 ---------------- */
  function spawnStars(chars) {
    if (!els.stars) return;
    let html = '';
    const cols = ['#ffe9a8', '#fff6d8', '#ffd166', '#a9c4ff', '#ffffff', '#ffb3d9'];
    for (let i = 0; i < 30; i++) {
      const a = (Math.PI * 2 * i) / 30 + (Math.random() - 0.5) * 0.5;
      const dist = 150 + Math.random() * 300;
      const tx = Math.cos(a) * dist;
      const ty = Math.sin(a) * dist * 0.72;
      const size = 9 + Math.round(Math.random() * 19);
      const delay = 120 + Math.round(Math.random() * 420);
      const col = cols[i % cols.length];
      html += '<i class="pf-p" style="--tx:' + tx.toFixed(0) + 'px; --ty:' + ty.toFixed(0) + 'px; --sz:' + size + 'px; --dl:' + delay + 'ms; --c:' + col + '; --a:' + Math.round(Math.random() * 60 - 30) + 'deg">' +
        (i % 4 === 0 ? '✧' : '✦') + '</i>';
    }
    els.stars.innerHTML = html;
  }
  function renderCine(chars) {
    if (!els.cards) return;
    els.cards.innerHTML = chars.map((id, i) => {
      const c = charOf(id);
      return '<div class="pf-card" style="--d:' + (260 + i * 130) + 'ms; --accent:' + (c ? c.accent : '#7ea2ff') + '">' +
        '<img src="' + art(id) + '" alt=""><b>' + esc(nameOf(id)) + '</b></div>';
    }).join('');
  }
  function defaultName(chars) {
    return chars.map(nameOf).join(' × ').slice(0, 28);
  }
  function renderResult() {
    const chars = picked.slice();
    if (els.members) {
      els.members.innerHTML = chars.map((id, i) => {
        const c = charOf(id);
        return '<div class="pf-mem" style="--accent:' + (c ? c.accent : '#7ea2ff') + '">' +
          '<img src="' + art(id) + '" alt=""><b>' + esc(nameOf(id)) + '</b>' +
          (i < chars.length - 1 ? '<i>→</i>' : '') +
        '</div>';
      }).join('');
    }
    if (els.name) els.name.value = defaultName(chars);
    if (els.title) els.title.textContent = chars.length >= 4 ? '四人成队 · 卡包成形' : (chars.length === 3 ? '三人成行 · 卡包成形' : '两人成组 · 卡包成形');
  }
  function startCelebrate(chars) {
    init();
    if (!els) return;
    clearTimeout(fxHideTimer);
    clearTimeout(cineTimer);
    celebrating = true;
    els.fx.hidden = false;
    els.fx.classList.remove('result');
    els.fx.classList.add('open');
    els.fx.classList.toggle('reduce', reduced());
    if (els.result) els.result.hidden = true;
    renderCine(chars);
    spawnStars(chars);
    lock();
    sfx('boom');
    setTimeout(() => { if (celebrating) sfx('clue'); }, 520);
    cineTimer = setTimeout(showResult, reduced() ? 260 : 2150);
  }
  function showResult() {
    if (!celebrating || !els) return;
    clearTimeout(cineTimer);
    renderResult();
    els.fx.classList.add('result');
    if (els.result) els.result.hidden = false;
    sfx('clue');
    setTimeout(() => {
      if (!celebrating || !els.name) return;
      try { els.name.focus({ preventScroll: true }); els.name.select(); } catch (e) {}
    }, 200);
  }
  function hideFx() {
    if (!els) return;
    celebrating = false;
    clearTimeout(cineTimer);
    els.fx.classList.remove('open', 'result');
    if (els.result) els.result.hidden = true;
    clearTimeout(fxHideTimer);
    fxHideTimer = setTimeout(() => {
      if (els.fx.classList.contains('open')) return;
      els.fx.hidden = true;
      lock();
    }, 240);
  }
  function goForm() {
    if (!picking) return;
    if (picked.length < MIN) { toast('至少抽 2 位，才能组队协作'); return; }
    sfx('tap');
    startCelebrate(picked.slice());
  }
  function redo() {
    if (!picking) { hideFx(); return; }
    hideFx();
    toast('还能再抽 / 点槽位 × 挪人 · 好了再点「组成卡包」');
  }
  function savePack() {
    if (!Packs) return;
    const chars = picked.slice();
    if (chars.length < MIN) { toast('至少要 2 位不同的角色'); return; }
    const name = (els.name && els.name.value || '').trim() || defaultName(chars);
    const pack = Packs.create(name, chars);
    if (!pack) { toast('卡包没能保存：至少 2 位，且本机存储可能已满'); return; }
    Packs.setLast(pack.id);
    hideFx();
    stopPick(true);
    sfx('open');
    if (window.Workbench) {
      Workbench.openPack(pack.id);
    } else {
      toast('卡包「' + pack.name + '」已保存');
    }
  }

  init();

  return {
    init: init,
    openModal: openModal,
    isPicking: function () { return picking; },
    pull: pull,
    releasePull: releasePull,
    add: add,
    remove: removePicked,
    _debug: {
      isPicking: function () { return picking; },
      picked: function () { return picked.slice(); },
      openModal: openModal,
      closeModal: function () { closeModal(true); },
      startPick: startPick,
      cancelPick: cancelPick,
      add: function (id) { return add(id, null); },
      remove: removePicked,
      roster: function () { return !!(els && els.roster && !els.roster.hidden); },
      modalOpen: function () { return !!(els && els.modal && !els.modal.hidden); },
      fxOpen: function () { return !!(els && els.fx && !els.fx.hidden); },
      resultShown: function () { return !!(els && els.fx && !els.fx.hidden && els.fx.classList.contains('result')); },
      go: goForm,
      redo: redo,
      skip: showResult,
      save: savePack,
      setPicked: function (arr) { picked = (arr || []).filter(charOf).slice(0, MAX); renderTray(); }
    }
  };
})();
