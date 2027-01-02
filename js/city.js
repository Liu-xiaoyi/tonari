/* =========================================================
   《千核市：明天见》0.11 ·「第 1 天之后」第一章《补圈》
   入口：E3 结局「推开第 1 天的门」→ window.City.open()；
         进城后顶栏「🌇 明天见」与工作台等待面板也直达 City（Town.open 会转过来）
   存档：ai-town-v1.city（与第 0 天共用同一本存档、同一副对账簿）
   ========================================================= */
window.City = (function () {
  'use strict';

  const CD = window.CITY_DATA;
  const C2 = window.CITY2 || { RING2: [], RING3: [], VISITORS: [], SEASONS: [], FESTIVALS: [], POST_TALK: {}, NEWCOMERS: [], VARIANTS: {}, PERSONA: {}, POLICY_TAG: {} };
  const D = window.TOWN_DATA;
  const RES = CD.RES_KEYS;
  const LABEL = CD.RES_LABEL;
  const ICO = CD.RES_ICO;
  const ORDER = D.ORDER;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  function newDef(id) { return (C2.NEWCOMERS || []).find((x) => x.id === id) || null; }
  const rn = (id) => (D.RESIDENTS[id] && D.RESIDENTS[id].name) || (newDef(id) ? newDef(id).name : id);
  const defOf = (id) => CD.SHOPS.find((s) => s.id === id) || null;
  const polDef = (id) => CD.POLICIES.find((p) => p.id === id) || null;

  let el, modalEl, cardEl, playEl, playBg, subEl, actsEl, mapEl, placesEl, toastEl;
  let modalLock = false, subMode = null, inited = false, toastTimer = null;
  let closeCb = null, fromWhere = null;
  let auditCtx = null;       // { week, plan } 进行中的周审计（刷新即作废，重新开打）
  const ply = { list: [], i: 0, onDone: null, active: false };

  /* =========================================================
     存档（借用 Town 的 st 与 localStorage 写入）
     ========================================================= */
  function townSt() {
    try { return (window.Town && window.Town._debug) ? window.Town._debug.state : null; } catch (e) { return null; }
  }
  function save() { try { if (window.Town && window.Town._debug) window.Town._debug.save(); } catch (e) {} }
  function C() { const s = townSt(); return (s && s.city) || null; }
  function hasCity() { const s = townSt(); return !!(s && s.city && s.city.active); }

  function freshCity(variant, who) {
    const v = (variant && variant !== 'e3') ? variant : 'e3';
    const shops = {};
    const joined = {};
    CD.SHOPS.forEach((d) => {
      shops[d.id] = { lv: 1, load: 0, fatigue: 0, signed: 0 };
      joined[d.id] = v === 'e5' ? (d.id === (who || 'claude')) : true;
    });
    const c = {
      v: 2, active: true, variant: v, chapter: 1, day: 1, seg: 0,
      res: { rice: 6, power: 5, paper: 4, coin: 8 }, treasury: 0, renown: 0,
      shops: shops, settled: {}, note: null, noteSeen: {},
      letters: {}, letterSeen: {},
      helpAt: {}, nightChatAt: {}, strollLast: -1,
      policy: null, policyDay: 0, policyOffer: null, policySeen: {}, policyHist: {},
      audit: { done: {}, last: null, history: [], streak: 0, snap: null },
      flags: { intro: false, lantern: false, newMonitor: false, ch2Intro: false, ch2Done: false, ch3Intro: false, ch3Done: false, registered: null, sandbox: false, variantDone: false, who: v === 'e5' ? (who || 'claude') : '' },
      rings: { r2: {}, r3: {} }, joined: joined, new: {},
      todayVisitor: null, visitorSeen: {},
      festival: { last: -99, count: 0 }, postSeen: {},
      log: [], stats: { upgrades: 0, eaten: 0, helped: 0, audits: 0, visitors: 0, festivals: 0 }
    };
    if (v === 'e1') c.res = { rice: 4, power: 3, paper: 2, coin: 4 };
    else if (v === 'e2') c.res = { rice: 3, power: 3, paper: 3, coin: 5 };
    else if (v === 'e4') c.res = { rice: 0, power: 0, paper: 0, coin: 0 };
    else if (v === 'e5') c.res = { rice: 4, power: 3, paper: 2, coin: 5 };
    return c;
  }
  function ensureCity(s) {
    if (!s) return null;
    if (!s.city) { s.city = freshCity(); return s.city; }
    const c = s.city;
    if (!c.audit || typeof c.audit !== 'object') c.audit = { done: {}, last: null, history: [], streak: 0, snap: null };
    if (!c.audit.done || typeof c.audit.done !== 'object') c.audit.done = {};
    if (!Array.isArray(c.audit.history)) c.audit.history = [];
    ['settled', 'noteSeen', 'letters', 'letterSeen', 'helpAt', 'nightChatAt', 'policySeen'].forEach((k) => {
      if (!c[k] || typeof c[k] !== 'object') c[k] = {};
    });
    if (!Array.isArray(c.log)) c.log = [];
    if (!c.stats || typeof c.stats !== 'object') c.stats = {};
    if (!c.flags || typeof c.flags !== 'object') c.flags = {};
    if (!c.shops || typeof c.shops !== 'object') c.shops = {};
    CD.SHOPS.forEach((d) => {
      const sh = c.shops[d.id] || (c.shops[d.id] = { lv: 1, load: 0, fatigue: 0, signed: 0 });
      sh.lv = clamp(sh.lv | 0, 1, 3);
      sh.load = clamp(sh.load | 0, 0, 2);
      sh.fatigue = clamp(sh.fatigue | 0, 0, 4);
      sh.signed = sh.signed | 0;
    });
    if (!c.res || typeof c.res !== 'object') c.res = { rice: 6, power: 5, paper: 4, coin: 8 };
    RES.forEach((k) => { c.res[k] = Math.max(0, c.res[k] | 0); });
    c.treasury = Math.max(0, c.treasury | 0);
    c.renown = Math.max(0, c.renown | 0);
    c.day = clamp(c.day | 0, 1, 999);
    c.seg = clamp(c.seg | 0, 0, 3);
    c.chapter = clamp(c.chapter | 0, 1, 3);
    if (!c.rings || typeof c.rings !== 'object') c.rings = { r2: {}, r3: {} };
    if (!c.rings.r2 || typeof c.rings.r2 !== 'object') c.rings.r2 = {};
    if (!c.rings.r3 || typeof c.rings.r3 !== 'object') c.rings.r3 = {};
    if (!c.joined || typeof c.joined !== 'object') c.joined = {};
    CD.SHOPS.forEach((d) => { if (c.joined[d.id] === undefined) c.joined[d.id] = true; });
    if (c.variant === 'e5') {
      const anyJoined = CD.SHOPS.some((d) => c.joined[d.id]);
      if (!anyJoined) CD.SHOPS.forEach((d) => { c.joined[d.id] = (d.id === (c.flags.who || 'claude')); });
    }
    if (!c.new || typeof c.new !== 'object') c.new = {};
    if (!c.visitorSeen || typeof c.visitorSeen !== 'object') c.visitorSeen = {};
    if (c.todayVisitor === undefined) c.todayVisitor = null;
    if (!c.policyHist || typeof c.policyHist !== 'object') c.policyHist = {};
    if (!c.festival || typeof c.festival !== 'object') c.festival = { last: -99, count: 0 };
    if (!c.postSeen || typeof c.postSeen !== 'object') c.postSeen = {};
    const fd = { intro: false, lantern: false, newMonitor: false, ch2Intro: false, ch2Done: false, ch3Intro: false, ch3Done: false, registered: null, sandbox: false, variantDone: false };
    Object.keys(fd).forEach((k) => { if (c.flags[k] === undefined) c.flags[k] = fd[k]; });
    if (c.variant === 'e5' && !c.flags.who) c.flags.who = 'claude';
    if (!c.stats || typeof c.stats !== 'object') c.stats = {};
    ['upgrades', 'eaten', 'helped', 'audits', 'visitors', 'festivals'].forEach((k) => { if (c.stats[k] === undefined) c.stats[k] = 0; });
    c.chapter = clamp(c.chapter | 0, 1, 4);
    c.v = 2;
    return c;
  }

  /* =========================================================
     0.21 辅助：在岗店铺 / 变体 / 名望 / 环 / 四季 / 性格
     ========================================================= */
  function variantDef(c) { return (c && c.variant && C2.VARIANTS) ? C2.VARIANTS[c.variant] || null : null; }
  function shopOn(c, id) { return !(c && c.variant === 'e5' && c.joined && c.joined[id] === false); }
  function activeShops(c) { return CD.SHOPS.filter((d) => shopOn(c, d.id)); }
  function activeOrder(c) { return ORDER.filter((id) => shopOn(c, id)); }
  function addRenown(c, n) {
    const d = (n | 0);
    const v = d > 0 ? Math.round(d * (c.variant === 'e2' ? 2 : 1)) : d;
    c.renown = Math.max(0, (c.renown | 0) + v);
    return v;
  }
  function ringCount(c, rk) { return Object.keys((c.rings && c.rings[rk]) || {}).length; }
  function seasonOf(c) {
    if (!c || !c.flags || !c.flags.sandbox) return null;
    const list = C2.SEASONS || [];
    return list.length ? list[Math.floor((Math.max(1, c.day) - 1) / 28) % list.length] : null;
  }
  function personaOf(c) {
    const hist = (c && c.policyHist) || {};
    let best = '', bn = 0;
    Object.keys(C2.PERSONA || {}).forEach((k) => {
      if (k === '均衡') return;
      if ((hist[k] | 0) > bn) { bn = hist[k] | 0; best = k; }
    });
    const key = bn >= 2 ? best : '均衡';
    return Object.assign({ key: key }, (C2.PERSONA || {})[key] || { name: '千核之城', text: '' });
  }
  function ringItems(c, rk) {
    const out = [];
    const add = (key, arr) => (arr || []).forEach((def) => out.push({ rk: key, def: def, built: !!(c.rings && c.rings[key] && c.rings[key][def.id]) }));
    const vd = variantDef(c);
    if (rk && rk !== 'r2' && rk !== 'r3') return out;
    if (!rk || rk === 'r2') {
      if (c.variant === 'e3') { if (c.flags.ch2Intro) add('r2', C2.RING2); }
      else if (vd && typeof vd.ring2Max === 'number') add('r2', (C2.RING2 || []).slice(0, vd.ring2Max));
      else add('r2', C2.RING2);
    }
    if (!rk || rk === 'r3') {
      if (c.variant === 'e3') { if (c.flags.ch3Intro) add('r3', C2.RING3); }
      else if (!(vd && vd.ring3Max === 0) && c.flags.variantDone) add('r3', C2.RING3);
    }
    return out;
  }
  function ringFxText(fx) {
    if (!fx) return '';
    const p = [];
    if (fx.out) Object.keys(fx.out).forEach((k) => { const v = fx.out[k] | 0; if (v) p.push(LABEL[k] + (v > 0 ? ' +' : ' ') + v + '/天'); });
    if (fx.renown) p.push('城望 +' + fx.renown + '/天');
    if (fx.visitor) p.push('访客更容易来');
    if (fx.gate) p.push('开放「城门登记处」');
    return p.join(' · ');
  }
  function newOutText(nd, lv) {
    const i = lv - 1, p = [];
    Object.keys(nd.shop.out).forEach((k) => { const v = nd.shop.out[k][i] || 0; if (v) p.push(LABEL[k] + ' +' + v); });
    return p.join(' · ') || '—';
  }
  function trustOfNew(c, id) { return trustOf(id); }

  /* 里程碑 / 进度文案 */
  function ch2Ready(c) { return ringCount(c, 'r2') >= 6 && c.renown >= 60 && (c.stats.visitors || 0) >= 2 && c.day >= 100; }
  function ch3Ready(c) {
    if (!c || c.variant !== 'e3' || !c.flags.ch3Intro || c.flags.ch3Done) return false;
    const all3 = CD.SHOPS.every((d) => c.shops[d.id] && c.shops[d.id].lv >= 3);
    const allT = ORDER.every((id) => trustOf(id) >= 4);
    return all3 && allT && c.renown >= 100 && ringCount(c, 'r3') >= 4;
  }
  function variantGoalDone(c) {
    if (!c || c.variant === 'e3') return false;
    if (c.variant === 'e1') return c.treasury >= 40 && ORDER.every((id) => trustOf(id) >= 4);
    if (c.variant === 'e2') return c.renown >= 80;
    if (c.variant === 'e4') return c.renown >= 60;
    if (c.variant === 'e5') return CD.SHOPS.filter((d) => c.joined && c.joined[d.id] !== false).length >= 4;
    return false;
  }
  function goalSummary(c) {
    const vis = c.stats.visitors | 0;
    if (c.variant === 'e3') {
      if (c.chapter >= 4) {
        const sea = seasonOf(c), ps = personaOf(c);
        return { label: '终章 · 无尽沙盒', short: ps.name + (sea ? ' · ' + sea.name : ''), full: '城市性格：' + ps.name + '（' + (c.flags.registered === 'standard' ? '标准节点' : '自己当家') + '）' + (sea ? ' · ' + sea.name : '') + ' · 第 ' + c.day + ' 天' };
      }
      if (c.chapter >= 3) {
        const lv3 = CD.SHOPS.filter((d) => c.shops[d.id].lv >= 3).length;
        const t4 = ORDER.filter((id) => trustOf(id) >= 4).length;
        return { label: '第三章《当家》', short: '三级 ' + lv3 + '/10 · 记得≥4 ' + t4 + '/10', full: '十店三级 ' + lv3 + '/10 · 十人记得≥4 ' + t4 + '/10 · 城望 ' + c.renown + '/100 · 三环 ' + ringCount(c, 'r3') + '/4' };
      }
      if (c.flags.ch2Intro) {
        return { label: '第二章《长大》', short: '二环 ' + ringCount(c, 'r2') + '/6 · 城望 ' + c.renown + '/60', full: '第二环 ' + ringCount(c, 'r2') + '/6 · 城望 ' + c.renown + '/60 · 接住外来者 ' + Math.min(2, vis) + '/2 · 第 ' + Math.min(c.day, 100) + '/100 天' };
      }
      return { label: '第一章《补圈》', short: '补圈 ' + circleCount(c) + ' / 10', full: '补圈 ' + circleCount(c) + ' / 10（十家店升到 2 级）' };
    }
    const vd = variantDef(c);
    if (!vd) return { label: '第 1 天之后', short: '', full: '' };
    if (c.flags.variantDone) {
      const sea = seasonOf(c), ps = personaOf(c);
      return { label: '变体 · ' + vd.name, short: '第 1 天' + (sea ? ' · ' + sea.name : ''), full: '变体「' + vd.name + '」已达成，城市转入第 1 天的日子' + (sea ? ' · ' + sea.name : '') + ' · 性格：' + ps.name };
    }
    let cur = '';
    if (c.variant === 'e1') cur = '市库 ' + c.treasury + '/40 · 记得≥4 ' + ORDER.filter((id) => trustOf(id) >= 4).length + '/10';
    else if (c.variant === 'e2') cur = '城望 ' + c.renown + '/80';
    else if (c.variant === 'e4') cur = '城望 ' + c.renown + '/60';
    else if (c.variant === 'e5') cur = '已接出 ' + Math.max(0, CD.SHOPS.filter((d) => c.joined && c.joined[d.id] !== false).length - 1) + ' 位（目标 3 位）';
    return { label: '变体 · ' + vd.name, short: cur, full: (vd.goalText || '') + '（现在：' + cur + '）' };
  }
  function chapLabel(c) {
    if (c.variant === 'e3') {
      if (c.flags.ch3Done || c.chapter >= 4) return '终章 · ' + personaOf(c).name + '（无尽沙盒）';
      if (c.chapter >= 3) return '第三章《当家》';
      if (c.chapter >= 2) return c.flags.ch2Intro ? '第二章《长大》' : '第一章《补圈》已完';
      return '第一章《补圈》' + (c.flags.lantern ? '已完' : '');
    }
    const vd = variantDef(c);
    return '变体 · ' + (vd ? vd.name : c.variant) + (c.flags.variantDone ? ' · 第 1 天' : '');
  }

  /* =========================================================
     小工具
     ========================================================= */
  function logAct(c, label) {
    c.log.push({ day: c.day, seg: c.seg, t: label });
    if (c.log.length > 90) c.log.splice(0, c.log.length - 90);
  }
  function circleCount(c) { return CD.SHOPS.filter((d) => c.shops[d.id].lv >= 2).length; }
  function weekOf(c) { return Math.floor((c.day - 1) / 7) + 1; }
  function auditWeek(c) { return Math.floor(c.day / 7); }
  function trustOf(id) { const s = townSt(); const t = s && s.trust && s.trust[id]; return t ? clamp(t.pts | 0, 0, 5) : 0; }
  function addTrust(id, n) {
    const s = townSt();
    if (!s) return '';
    const t = s.trust[id] || (s.trust[id] = { pts: 0, lv: 0, wish: false });
    const before = clamp(t.pts | 0, 0, 5);
    const pts = clamp(before + (n | 0), 0, 5);
    t.pts = pts;
    t.lv = pts;
    if (pts === before) return '记得 · ' + rn(id) + ' 已经满了（5/5）';
    return '记得 · ' + rn(id) + ' +' + (pts - before) + '（' + pts + '/5）';
  }
  function costText(cost) { return RES.filter((k) => cost && cost[k]).map((k) => LABEL[k] + ' ' + cost[k]).join(' · ') || '免费'; }
  function canAfford(c, cost) { return RES.every((k) => (c.res[k] || 0) >= ((cost && cost[k]) || 0)); }
  function pay(c, cost) { RES.forEach((k) => { c.res[k] = Math.max(0, (c.res[k] || 0) - ((cost && cost[k]) || 0)); }); }
  function fxApply(c, fx) {
    fx = fx || {};
    const out = [];
    if (fx.res) RES.forEach((k) => {
      const v = fx.res[k] | 0;
      if (!v) return;
      const before = c.res[k];
      c.res[k] = Math.max(0, before + v);
      out.push(LABEL[k] + (v > 0 ? ' +' : ' ') + v + (c.res[k] !== before + v ? '（见底，按 0 算）' : ''));
    });
    if (fx.renown) {
      const before = c.renown;
      addRenown(c, fx.renown);
      if (c.renown !== before) out.push('城望 ' + (fx.renown > 0 ? '+' : '') + (c.renown - before));
    }
    if (fx.treasury) {
      c.treasury = Math.max(0, c.treasury + (fx.treasury | 0));
      out.push('市库 ' + (fx.treasury > 0 ? '+' : '') + fx.treasury);
    }
    if (fx.trust) Object.keys(fx.trust).forEach((id) => { const t = addTrust(id, fx.trust[id]); if (t) out.push(t); });
    if (fx.fatigue) Object.keys(fx.fatigue).forEach((id) => {
      const sh = c.shops[id];
      if (!sh) return;
      const before = sh.fatigue;
      sh.fatigue = clamp(before + (fx.fatigue[id] | 0), 0, 4);
      if (sh.fatigue !== before) out.push(rn(id) + ' 疲劳 ' + (sh.fatigue > before ? '+' : '') + (sh.fatigue - before) + '（' + CD.FATIGUE_LABEL[Math.min(3, sh.fatigue)] + '）');
    });
    if (fx.fatigueAll) {
      activeShops(c).forEach((def) => {
        const sh = c.shops[def.id];
        sh.fatigue = clamp(sh.fatigue + (fx.fatigueAll | 0), 0, 4);
      });
      out.push('全城疲劳 ' + (fx.fatigueAll > 0 ? '+' : '') + fx.fatigueAll);
    }
    if (fx.trustAll) {
      activeOrder(c).forEach((id) => { addTrust(id, fx.trustAll | 0); });
      out.push('全员记得 +' + fx.trustAll);
    }
    return out;
  }
  function polOf(c) { return c.policy ? polDef(c.policy) : null; }
  function effOf(c) { const kd = CD.SHOPS.find((d) => d.eff); return kd ? (kd.eff[c.shops[kd.id].lv - 1] || 1) : 1; }
  function eatCostOf(c) {
    const dd = CD.SHOPS.find((d) => d.eatOff);
    const off = dd ? (dd.eatOff[c.shops[dd.id].lv - 1] || 0) : 0;
    const p = polOf(c);
    const pOff = (p && p.fx && p.fx.eatCost) || 0;
    return Math.max(0, 2 - off + pOff);
  }
  function eatTwoOf(c) { const dd = CD.SHOPS.find((d) => d.eatTwo); return !!(dd && dd.eatTwo[c.shops[dd.id].lv - 1]); }
  function canPolicyNow(c) {
    if (c.seg !== 1) return false;
    if (c.variant === 'e4') return c.policyDay !== c.day;
    return c.policyDay === 0 ? c.day >= 2 : (c.day - c.policyDay) >= 7;
  }
  function auditReady(c) {
    if (c.variant === 'e4') return false;
    return c.day % 7 === 0 && c.seg === 3 && !c.audit.done[auditWeek(c)];
  }
  function outText(def, lv) {
    const i = lv - 1;
    const parts = [];
    Object.keys(def.out).forEach((k) => { const v = def.out[k][i] || 0; if (v) parts.push(LABEL[k] + ' +' + v); });
    if (def.renown && def.renown[i]) parts.push('城望 +' + def.renown[i]);
    if (def.eff && lv >= 2) parts.push('全城产出 ×' + def.eff[i]);
    if (def.eatOff && lv >= 2) parts.push('吃一顿少耗 1 米' + (lv >= 3 ? ' · 多带一位街坊' : ''));
    return parts.join(' · ') || '—';
  }
  function mainRes(def) { return Object.keys(def.out)[0] || ''; }
  function ava(id, cls) {
    const nd = newDef(id);
    if (nd) return '<span class="ct-ava ct-ava-emo' + (cls ? ' ' + cls : '') + '" style="background:linear-gradient(145deg,' + esc(nd.accent) + ',#1b2233)">' + esc(nd.ico) + '</span>';
    var u = (window.charArt ? charArt(id) : ('assets/chars/' + id + '.png'));
    return '<span class="ct-ava' + (cls ? ' ' + cls : '') + '"><img data-char="' + esc(id) + '" src="' + esc(u) + '" alt="" draggable="false"></span>';
  }
  function lineHtml(l) {
    if (typeof l === 'string') return '<p>' + esc(l) + '</p>';
    const nd = newDef(l.who);
    if (nd) return '<p class="ct-rline">' + ava(l.who, 'sm') + '<span><b>' + esc(nd.name) + '</b><small>' + esc(nd.cn + ' · ' + nd.shop.name) + '</small></span></p><p class="ct-rtext">' + esc(l.t) + '</p>';
    const R = D.RESIDENTS[l.who];
    if (!R) return '<p>' + esc(l.t || '') + '</p>';
    return '<p class="ct-rline">' + ava(l.who, 'sm') + '<span><b>' + esc(R.name) + '</b><small>' + esc(R.cn + ' · ' + R.shop) + '</small></span></p><p class="ct-rtext">' + esc(l.t) + '</p>';
  }

  /* =========================================================
     提示 / 弹层 / 对话舞台
     ========================================================= */
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.classList.remove('show'); toastTimer = null; }, 2200);
  }
  function hideToast() { if (toastEl) toastEl.classList.remove('show'); if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; } }

  function openModal(html, cls, o) {
    o = o || {};
    modalEl.hidden = false;
    cardEl.className = 'tw-card' + (cls ? ' ' + cls : '');
    cardEl.innerHTML = html;
    modalLock = !!o.lock;
  }
  function closeModal() {
    if (!modalEl) return;
    modalEl.hidden = true;
    cardEl.innerHTML = '';
    cardEl.className = 'tw-card';
    modalLock = false;
  }

  function setPortrait(kind, who) {
    const port = $('#ctPortrait'), img = $('#ctPortraitImg'), sys = $('#ctPortraitSys');
    if (!port) return;
    if (kind === 'none') { port.hidden = true; return; }
    port.hidden = false;
    if (kind === 'sys') { img.style.display = 'none'; sys.hidden = false; sys.textContent = '算'; return; }
    const nd = newDef(who);
    if (nd) {
      img.style.display = 'none';
      img.removeAttribute('data-char');
      sys.hidden = false;
      sys.textContent = nd.ico;
      sys.className = 'ct-sys-emo';
      return;
    }
    sys.className = '';
    img.style.display = 'block';
    sys.hidden = true;
    const src = (window.charArt ? charArt(who) : ('assets/chars/' + who + '.png'));
    img.setAttribute('data-char', who);
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    img.alt = rn(who);
  }
  function renderBeat(b) {
    const whoEl = $('#ctWho'), txtEl = $('#ctText');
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
      whoEl.innerHTML = '城主（你）<small>' + esc((townSt() && townSt().shopName) || '第五家店') + '</small>';
      txtEl.textContent = text;
      return;
    }
    const nd = newDef(who);
    if (nd) {
      setPortrait('char', who);
      whoEl.innerHTML = esc(nd.name) + ' <small>' + esc(nd.cn + ' · ' + nd.shop.name) + '</small>';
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
  function startPlay(beats, opts) {
    opts = opts || {};
    ply.list = (beats || []).filter((x) => x != null);
    ply.i = 0;
    ply.onDone = typeof opts.onDone === 'function' ? opts.onDone : null;
    ply.active = true;
    if (playBg) playBg.style.backgroundImage = "url('assets/bg/" + (opts.bg || 'city') + ".jpg')";
    if (playEl) playEl.hidden = false;
    stepPlay();
  }
  function stepPlay() {
    if (!ply.active) return;
    if (ply.i >= ply.list.length) { endPlay(); return; }
    renderBeat(ply.list[ply.i]);
  }
  function advancePlay() { if (!ply.active) return; ply.i += 1; stepPlay(); }
  function endPlay() {
    if (!ply.active) return;
    ply.active = false;
    if (playEl) playEl.hidden = true;
    const cb = ply.onDone;
    ply.onDone = null;
    if (cb) cb();
  }

  /* =========================================================
     产出 / 晨会结算
     ========================================================= */
  function calcProduction(c) {
    const tot = { rice: 0, power: 0, paper: 0, coin: 0 };
    let renown = 0;
    activeShops(c).forEach((def) => {
      const sh = c.shops[def.id];
      if (sh.load === 2 || sh.fatigue >= 3) return;
      const i = sh.lv - 1;
      Object.keys(def.out).forEach((k) => {
        let v = def.out[k][i] || 0;
        if (sh.load === 1) v = Math.ceil(v * 1.5);
        tot[k] += v;
      });
      if (def.renown) renown += def.renown[i] || 0;
    });
    /* 0.21 新居民店铺 */
    Object.keys(c.new || {}).forEach((id) => {
      const nd = newDef(id), ns = c.new[id];
      if (!nd || !ns || ns.load === 2 || ns.fatigue >= 3) return;
      const i = Math.max(0, (ns.lv | 0) - 1);
      Object.keys(nd.shop.out).forEach((k) => {
        let v = nd.shop.out[k][i] || 0;
        if (ns.load === 1) v = Math.ceil(v * 1.5);
        tot[k] += v;
      });
    });
    /* 0.21 第二 / 三环公共建筑 + 沙盒四季 */
    ringItems(c).forEach((it) => {
      if (!it.built) return;
      const fx = it.def.fx || {};
      if (fx.out) Object.keys(fx.out).forEach((k) => { tot[k] += fx.out[k] | 0; });
      if (fx.renown) renown += fx.renown | 0;
    });
    const sea = seasonOf(c);
    if (sea && sea.fx) {
      if (sea.fx.out) Object.keys(sea.fx.out).forEach((k) => { tot[k] += sea.fx.out[k] | 0; });
      if (sea.fx.renown) renown += sea.fx.renown | 0;
    }
    const eff = effOf(c);
    if (eff > 1) RES.forEach((k) => { tot[k] = Math.ceil(tot[k] * eff); });
    if (c.flags && c.flags.registered === 'standard') RES.forEach((k) => { tot[k] = Math.ceil(tot[k] * 1.05); });
    const p = polOf(c);
    if (p && p.fx) {
      if (p.fx.out) Object.keys(p.fx.out).forEach((k) => { tot[k] = Math.max(0, tot[k] + p.fx.out[k]); });
      if (p.fx.renown) renown += p.fx.renown;
    }
    if (renown > 0 && c.variant === 'e2') renown = Math.round(renown * 2);
    return { tot: tot, renown: Math.max(0, renown), eff: eff, season: sea ? sea.id : '' };
  }
  function settleMorning(c) {
    if (c.settled[c.day]) return c.settled[c.day];
    const p = polOf(c);
    const fAll = (p && p.fx && p.fx.fatigueAll) || 0;
    activeShops(c).forEach((def) => {
      const sh = c.shops[def.id];
      const drift = (sh.load === 1 ? 1 : sh.load === 2 ? -2 : -1) + fAll;
      sh.fatigue = clamp(sh.fatigue + drift, 0, 4);
    });
    Object.keys(c.new || {}).forEach((id) => {
      const ns = c.new[id];
      if (!ns) return;
      const drift = (ns.load === 1 ? 1 : ns.load === 2 ? -2 : -1) + fAll;
      ns.fatigue = clamp((ns.fatigue | 0) + drift, 0, 4);
    });
    const prod = calcProduction(c);
    RES.forEach((k) => { c.res[k] += prod.tot[k]; });
    if (prod.renown) c.renown = Math.max(0, c.renown + prod.renown);
    const rec = { tot: prod.tot, renown: prod.renown, eff: prod.eff, pol: c.policy || null, day: c.day, season: prod.season || '' };
    c.settled[c.day] = rec;
    if (!c.note || c.note.day !== c.day) c.note = { id: makeNote(c), day: c.day, pick: null };
    rollVisitor(c);
    logAct(c, '晨会 · 收成 米+' + prod.tot.rice + ' 电+' + prod.tot.power + ' 纸+' + prod.tot.paper + ' 核币+' + prod.tot.coin + (prod.renown ? ' · 城望+' + prod.renown : ''));
    save();
    return rec;
  }
  function rollVisitor(c) {
    c.todayVisitor = null;
    if (c.variant !== 'e3' || !c.flags.ch2Intro) return;
    const taken = c.stats.visitors | 0;
    let chance = 0.34 + Math.min(0.35, taken * 0.04);
    if (c.rings && c.rings.r2 && c.rings.r2.bridge) chance += 0.12;
    if (c.rings && c.rings.r2 && c.rings.r2.noticeboard) chance += 0.05;
    if (c.day % 3 !== 0 && Math.random() > chance) return;
    let pool = (C2.VISITORS || []).filter((v) => c.day - (c.visitorSeen[v.id] || -99) > 12);
    if (!pool.length) pool = (C2.VISITORS || []).slice();
    if (!pool.length) return;
    const v = pool[Math.floor(Math.random() * pool.length)];
    c.todayVisitor = { id: v.id, day: c.day, done: false, kind: null };
    c.visitorSeen[v.id] = c.day;
  }
  function makeNote(c) {
    let pool = CD.NOTES.filter((n) => c.day - (c.noteSeen[n.id] || -99) > 9);
    if (!pool.length) pool = CD.NOTES.slice();
    const n = pool[Math.floor(Math.random() * pool.length)];
    c.noteSeen[n.id] = c.day;
    return n.id;
  }
  function noteDef(id) { return CD.NOTES.find((n) => n.id === id) || CD.NOTES[0]; }

  function dayLetters(c) {
    if (!c.letters[c.day]) {
      const want = c.day % 3 === 0 ? 2 : 1;
      let pool = CD.LETTERS.filter((L) => c.day - (c.letterSeen[L.id] || -99) >= 6);
      if (pool.length < want) pool = CD.LETTERS.slice();
      const picked = [];
      const bag = pool.slice();
      while (picked.length < want && bag.length) {
        const i = Math.floor(Math.random() * bag.length);
        picked.push(bag.splice(i, 1)[0]);
      }
      c.letters[c.day] = picked.map((L) => ({ id: L.id, status: null }));
      picked.forEach((L) => { c.letterSeen[L.id] = c.day; });
      save();
    }
    return c.letters[c.day];
  }
  function letterDef(id) { return CD.LETTERS.find((L) => L.id === id) || null; }

  function policyOffer(c) {
    if (c.policyOffer && c.policyOffer.day === c.day && Array.isArray(c.policyOffer.ids)) {
      const ok = c.policyOffer.ids.every((id) => !!polDef(id));
      if (ok) return c.policyOffer.ids;
    }
    let pool = CD.POLICIES.filter((p) => p.id !== c.policy);
    const bag = pool.slice().sort((a, b) => (c.policySeen[a.id] || 0) - (c.policySeen[b.id] || 0));
    const picked = [];
    for (let i = 0; i < 3 && bag.length; i++) {
      const v = Math.random();
      const j = Math.floor(v * v * Math.min(6, bag.length));
      picked.push(bag.splice(j, 1)[0]);
    }
    const ids = picked.map((p) => p.id);
    ids.forEach((id) => { c.policySeen[id] = (c.policySeen[id] || 0) + 1; });
    c.policyOffer = { day: c.day, ids: ids };
    save();
    return ids;
  }
  let resultCb = null;

  /* =========================================================
     渲染：顶栏 / 横幅 / 城图 / 地点 / 行动卡 / 子菜单
     ========================================================= */
  function actBtn(o) {
    return '<button class="tw-act ' + (o.cls || '') + (o.wide ? ' wide' : '') + '" type="button" data-ct-act="' + o.act + '"' + (o.disabled ? ' disabled' : '') + '>' +
      '<span class="ico">' + (o.ico || '') + '</span>' +
      '<span class="bd"><b>' + esc(o.title) + '</b><small>' + esc(o.sub || '') + '</small></span>' +
      (o.tag ? '<span class="tag ' + (o.tagCls || '') + '">' + esc(o.tag) + '</span>' : '') +
      '</button>';
  }

  function shopState(c, id) {
    const sh = c.shops[id];
    if (sh.fatigue >= 3) return { label: '透支 · 人不在', cls: 'burn' };
    if (sh.load === 2) return { label: '歇业', cls: 'rest' };
    if (sh.load === 1) return { label: '加班' + (sh.fatigue >= 2 ? ' · 硬撑' : ''), cls: 'hard' };
    if (sh.fatigue >= 2) return { label: '硬撑', cls: 'hard' };
    return { label: CD.FATIGUE_LABEL[Math.min(3, sh.fatigue)], cls: 'ok' };
  }

  function renderTop(c) {
    const wakes = $('#ctWakes');
    if (wakes) wakes.innerHTML = CD.WAKES_SHORT.map((w, i) =>
      '<span class="tw-wake ' + (i < c.seg ? 'done' : i === c.seg ? 'now' : '') + '"><i></i>' + w + '</span>').join('');
    $('#ctTreasury').textContent = String(c.treasury);
    $('#ctRice').textContent = String(c.res.rice);
    $('#ctPower').textContent = String(c.res.power);
    $('#ctPaper').textContent = String(c.res.paper);
    $('#ctCoin').textContent = String(c.res.coin);
    $('#ctRenown').textContent = String(c.renown);
    const ch = $('#ctChap');
    if (ch) ch.textContent = '第 1 天之后 · ' + chapLabel(c);
  }

  function renderBanner(c) {
    const b = CD.BANNERS[clamp(c.seg, 0, 3)];
    $('#ctBannerImg').setAttribute('src', 'assets/bg/' + b.bg + '.jpg');
    $('#ctBannerKicker').textContent = b.kicker + ' · 第 ' + c.day + ' 天';
    $('#ctBannerTitle').textContent = b.title;
    const sea = seasonOf(c);
    let bpTxt = b.p.replace('第 N 天', '第 ' + c.day + ' 天');
    if (sea) bpTxt = '【' + sea.ico + ' ' + sea.name + '】' + sea.desc + ' ' + bpTxt;
    $('#ctBannerP').textContent = bpTxt;
    const gs = goalSummary(c);
    const gn = $('#ctProgTxt');
    if (gn) gn.textContent = gs.short;
    const prog = $('#ctProg');
    if (prog) {
      if (c.variant === 'e3' && c.chapter < 2) {
        const done = circleCount(c);
        const pips = CD.SHOPS.map((d) => '<span class="ct-pip' + (c.shops[d.id].lv >= 2 ? ' on' : '') + '" title="' + esc(rn(d.id) + ' · ' + d.lack) + '"></span>').join('');
        prog.innerHTML = '<span class="ct-prog-l">红圈</span>' + pips + '<b>' + done + ' / 10</b>';
      } else {
        prog.innerHTML = '<span class="ct-prog-l">' + esc(gs.label) + '</span><b>' + esc(gs.short) + '</b>';
      }
    }
  }

  function renderRings(c) {
    const items = ringItems(c);
    if (!items.length) return '';
    const groups = [['r2', '第二环 · 公共建筑'], ['r3', '第三环 · 梦想建筑']];
    return groups.map((g) => {
      const list = items.filter((x) => x.rk === g[0]);
      if (!list.length) return '';
      const cards = list.map((it) => {
        const d = it.def, fxt = ringFxText(d.fx);
        return '<button class="ct-shop ct-plot' + (it.built ? ' filled' : ' open') + '" type="button" data-ct-plot="' + it.rk + ':' + d.id + '">' +
          '<span class="ct-shop-top"><span class="ct-pico">' + d.ico + '</span><span class="ct-shop-nm"><b>' + esc(d.name) + '</b><small>' + esc(it.built ? fxt : ('需 ' + costText(d.cost))) + '</small></span></span>' +
          '<span class="ct-shop-bot">' + (it.built ? '<em class="ok">✓ 已建成</em>' : '<em class="lack">○ 未建</em>') + '</span></button>';
      }).join('');
      return '<div class="ct-ringblock"><div class="ct-ring-hd"><b>' + g[1] + '</b><span>' + (g[0] === 'r3' ? '第三章 / 沙盒' : '第二章') + '</span></div><div class="ct-ringgrid">' + cards + '</div></div>';
    }).join('');
  }
  function renderNewShops(c) {
    const ids = Object.keys(c.new || {});
    if (!ids.length) return '';
    const cards = ids.map((id) => {
      const nd = newDef(id), ns = c.new[id];
      if (!nd || !ns) return '';
      const lv = clamp(ns.lv | 0, 1, 3);
      return '<button class="ct-shop' + (lv >= 2 ? ' filled' : '') + (ns.fatigue >= 3 ? ' burn' : '') + '" type="button" data-ct-newshop="' + id + '">' +
        '<span class="ct-shop-top">' + ava(id, 'sm') + '<span class="ct-shop-nm"><b>' + esc(nd.name) + '</b><small>' + esc(nd.shop.lvNames[lv - 1]) + '</small></span></span>' +
        '<span class="ct-shop-bot"><em class="' + (lv >= 2 ? 'ok' : 'lack') + '">' + (lv >= 2 ? '新居民' : '刚开张') + '</em></span>' +
        '<span class="ct-shop-out">' + esc(newOutText(nd, lv)) + '</span></button>';
    }).join('');
    if (!cards) return '';
    return '<div class="ct-ringblock"><div class="ct-ring-hd"><b>新居民的小铺</b><span>城门登记处迎来</span></div><div class="ct-ringgrid">' + cards + '</div></div>';
  }

  function renderMap(c) {
    if (!mapEl) return;
    const shops = activeShops(c).map((def) => {
      const sh = c.shops[def.id];
      const st = shopState(c, def.id);
      const filled = sh.lv >= 2;
      const lvd = [1, 2, 3].map((n) => '<i class="' + (sh.lv >= n ? 'on' : '') + '"></i>').join('');
      const shortLack = def.lack.replace(/^缺/, '');
      return '<button class="ct-shop' + (filled ? ' filled' : ' open') + (sh.fatigue >= 3 ? ' burn' : '') + '" type="button" data-ct-shop="' + def.id + '">' +
        '<span class="ct-shop-top">' + ava(def.id) + '<span class="ct-shop-nm"><b>' + esc(rn(def.id)) + '</b><small>' + esc(def.lvNames[sh.lv - 1]) + '</small></span><span class="ct-lv" title="等级">' + lvd + '</span></span>' +
        '<span class="ct-shop-bot">' +
        (filled ? '<em class="ok">✓ ' + esc(shortLack) + ' 补上了</em>' : '<em class="lack">○ ' + esc(def.lack) + '</em>') +
        '<span class="ct-stag ' + st.cls + '">' + esc(st.label) + '</span></span>' +
        '<span class="ct-shop-out">' + esc(outText(def, sh.lv)) + '</span>' +
        '</button>';
    }).join('');
    let extra = '';
    if (c.variant === 'e5') {
      const rest = CD.SHOPS.filter((d) => !shopOn(c, d.id));
      if (rest.length) extra += '<div class="ct-ghost"><b>门那边还有 ' + rest.length + ' 位街坊</b><small>' + esc(rest.map((d) => rn(d.id)).join('、')) + ' · 午醒时「写信接一位街坊」</small></div>';
    }
    mapEl.innerHTML = shops + extra + renderRings(c) + renderNewShops(c);
  }

  function renderPlaces(c) {
    if (!placesEl) return;
    let html = CD.PLACES.map((p) => {
      let sub;
      if (p.id === 'clock') sub = '第 ' + c.day + ' 天 · 指针在走';
      else if (p.id === 'board') sub = polOf(c) ? '本周政令：' + polOf(c).name : (c.variant === 'e4' ? '政令全解锁 · 随时可换' : '政令 · 一周一颁');
      else sub = p.sub;
      return '<button class="ct-place" type="button" data-ct-place="' + p.id + '"><span class="ico">' + p.ico + '</span><span><b>' + esc(p.name) + '</b><small>' + esc(sub) + '</small></span></button>';
    }).join('');
    html += '<button class="ct-place" type="button" data-ct-place="posttalk"><span class="ico">📖</span><span><b>后日谈</b><small>十位街坊 × 3 幕 · 2/3 级店与记得解锁</small></span></button>';
    if (c.rings && c.rings.r2 && c.rings.r2.gate) {
      const all = (C2.NEWCOMERS || []).every((n) => c.new && c.new[n.id]);
      html += '<button class="ct-place" type="button" data-ct-place="gate"><span class="ico">🛂</span><span><b>城门登记处</b><small>' + (all ? '新居民都已登记入住' : '新居民数据卡 · 登记入住') + '</small></span></button>';
    }
    if (c.flags && c.flags.sandbox) {
      html += '<button class="ct-place" type="button" data-ct-place="oldcase"><span class="ico">🗂</span><span><b>旧案重读</b><small>夜巡档案 · 四桩旧案</small></span></button>';
    }
    placesEl.innerHTML = html;
  }

  function renderSub(c) {
    if (!subEl) return;
    if (!subMode || c.seg !== 1) { subEl.hidden = true; subEl.innerHTML = ''; return; }
    const head = '<div class="tw-sub-h"><b>' + (subMode === 'help' ? '去店里搭把手' : '巡城 · 挑一家店') + '</b><small>每做一件花 1 醒 · 今天还剩 ' + (4 - c.seg) + ' 醒</small><button class="tw-pill ghost" type="button" data-ct-subclose="1">收起</button></div>';
    const rows = activeShops(c).map((def) => {
      const sh = c.shops[def.id];
      const st = shopState(c, def.id);
      let sub, go, disabled = false;
      if (subMode === 'help') {
        const cd = c.day - (c.helpAt[def.id] || -99);
        disabled = cd < 3;
        sub = rn(def.id) + ' · ' + st.label + (disabled ? ' · 刚搭过手（第 ' + ((c.helpAt[def.id] || 0) + 3) + ' 天再来）' : ' · 主产出 +1、疲劳 −1、记得 +1');
        go = disabled ? '歇两天' : '搭把手 →';
      } else {
        sub = def.lvNames[sh.lv - 1] + ' · ' + st.label + ' · ' + outText(def, sh.lv);
        go = '进店 →';
      }
      return '<button class="tw-sub-row' + (disabled ? ' done' : '') + '" type="button" data-ct-sub-' + (subMode === 'help' ? 'help' : 'shop') + '="' + def.id + '"' + (disabled ? ' disabled' : '') + '>' +
        ava(def.id, 'sm') + '<span class="bd"><b>' + esc(rn(def.id)) + '</b><small>' + esc(sub) + '</small></span><span class="go">' + go + '</span></button>';
    }).join('');
    subEl.innerHTML = head + '<div class="tw-sub-grid">' + rows + '</div>';
    subEl.hidden = false;
  }

  function renderActs(c) {
    const seg = c.seg;
    let title = '', sub = '', html = '';
    if (seg === 0) {
      title = '晨醒 · 晨会';
      sub = '第 ' + c.day + ' 天 · 第 ' + weekOf(c) + ' 周';
      html = actBtn({ act: 'morning', ico: '📋', title: '开晨会 · 收成与今日便条', sub: '收昨日产出，看十家店的状态，再批一张便条。', tag: '晨会', cls: 'wide tw-lit' });
    } else if (seg === 1) {
      title = '午醒 · 去巡城，或者搭把手';
      sub = '第 ' + c.day + ' 天 · 今天还剩 ' + (4 - seg) + ' 醒（含这一醒）';
      html += actBtn({ act: 'shops', ico: '🏗', title: '巡城 · 升级 / 调班', sub: '在城图上点一家店，或在下面挑：升级、调班（照常 / 加班 / 歇业）、让透支的人强制休息。', tag: '午醒', cls: 'tw-lit' });
      html += actBtn({ act: 'help', ico: '🤝', title: '去店里搭把手', sub: '不花钱：主产出 +1，TA 的疲劳 −1，记得 +1（同一家隔 3 天）。', tag: '轻帮工' });
      if (c.variant === 'e5') {
        const left = CD.SHOPS.filter((d) => !shopOn(c, d.id)).length;
        const iv = variantDef(c) && variantDef(c).invite;
        if (left > 0 && iv) html += actBtn({ act: 'invite', ico: '✉️', title: iv.label + '（还有 ' + left + ' 位）', sub: '花 ' + costText(iv.cost) + '：写一封信，把门那边的一位街坊接出来。', tag: '花 1 醒' });
      }
      if (canPolicyNow(c)) {
        const p = polOf(c);
        html += actBtn({ act: 'policy', ico: '📜', title: (c.variant === 'e4' && c.chapter < 1 && !c.policyDay ? '颁一张政令' : '颁一张政令（第 ' + weekOf(c) + ' 周）'), sub: p ? '现在的政令：「' + p.name + '」' + p.front + '，' + p.back + '。再颁会换下它。' : (c.variant === 'e4' ? '政令全解锁：16 张随便挑，一天可换一次。' : '城门公告栏空着：一周一张，三选一。正面背面都写着。'), tag: c.variant === 'e4' ? '全解锁' : '三选一' });
      }
      html += actBtn({ act: 'skip', ico: '😴', title: '这一醒先歇着', sub: '不做事，直接到「暮醒」。', tag: '' });
    } else if (seg === 2) {
      title = '暮醒 · 市长信箱来信了';
      sub = '第 ' + c.day + ' 天 · 今天还剩 ' + (4 - seg) + ' 醒（含这一醒）';
      const ls = dayLetters(c);
      const pending = ls.filter((l) => !l.status).length;
      html += actBtn({ act: 'inbox', ico: '📮', title: '看市长信箱（' + pending + ' 封待办）', sub: pending ? '旧收件铺的牌子换了，信还是那十个人写的——只是这回落款都写了名字。' : '今天的信都办完了。信箱空着，也可以再翻一遍。', tag: pending ? pending + ' 封' : '已办完', cls: pending ? 'tw-lit' : '' });
      html += actBtn({ act: 'stroll', ico: '🚶', title: '街上转转', sub: '不批条子，也不办委托。出门走走，看看城。', tag: '散心' });
      html += actBtn({ act: 'skip', ico: '😴', title: '这一醒先歇着', sub: '不做事，直接到「夜醒」。', tag: '' });
    } else {
      title = '夜醒 · 夜市还亮着';
      sub = '第 ' + c.day + ' 天 · 今天还剩 ' + (4 - seg) + ' 醒（含这一醒）';
      const ec = eatCostOf(c);
      const canEat = c.res.rice >= ec;
      html += actBtn({ act: 'eat', ico: '🍡', title: '夜市 · 吃一顿', sub: '米 −' + ec + '。和一位街坊坐下吃口热的：记得 +1，疲劳 −1。' + (eatTwoOf(c) ? '（甜梦工坊还会多带一位最累的街坊。）' : ''), tag: canEat ? '米 −' + ec : '米不够', disabled: !canEat, cls: canEat ? 'tw-lit' : '' });
      html += actBtn({ act: 'talk', ico: '💬', title: '夜市 · 找人聊聊', sub: '不花米。和一位街坊在摊边坐一会儿：记得 +1（同一位隔 4 天）。', tag: '不花米' });
      if (canFestival(c)) {
        html += actBtn({ act: 'festival', ico: '🎊', title: '办一场节日（沙盒 · 每 14 天一次）', sub: '灯会夜 / 长桌宴 / 双生歌会：花一点资源，把全城的灯都点亮一回。', tag: '节日', cls: 'tw-lit' });
      }
      if (ch3Ready(c)) {
        html += actBtn({ act: 'guild', ico: '📜', title: '终章 · 大型合议审计', sub: '十家店都到三级，十个人都安了心。把最后一份合议摊到牌桌上——对完，就该回答「要不要登记」了。', tag: '终章', cls: 'audit' });
      }
      if (auditEnabled(c) && c.day % 7 === 0) {
        const w = auditWeek(c);
        if (!c.audit.done[w]) {
          html += actBtn({ act: 'audit', ico: '🧮', title: '账房 · 周审计（第 ' + w + ' 周）', sub: '审计员把这一周的账摊在牌桌上：驳回「该户可拆借」，才算保住那个人。', tag: '每周一次', cls: 'audit' });
          html += actBtn({ act: 'skipaudit', ico: '🚪', title: '今晚不对账 · 自动挂账', sub: '不碰牌桌。待核销条目直接记挂账——包括「该户可拆借」。', tag: '' });
        } else {
          html += actBtn({ act: 'sleep', ico: '🌙', title: '本周已对过账 · 把今天过完', sub: '审计簿合上了。钟楼走到下一天。', tag: '入夜', cls: 'wide' });
        }
      }
      if (!(auditEnabled(c) && c.day % 7 === 0 && c.audit.done[auditWeek(c)])) {
        html += actBtn({ act: 'sleep', ico: '🌙', title: '早点睡 · 把今天过完', sub: '夜市散场，钟楼走到下一天。', tag: '入夜', cls: 'wide' });
      }
    }
    $('#ctActsTitle').textContent = title;
    $('#ctActsSub').textContent = sub;
    actsEl.innerHTML = html;
    renderSub(c);
  }

  function auditEnabled(c) { return c.variant !== 'e4'; }
  function canFestival(c) { return !!(c.flags && c.flags.sandbox) && c.seg === 3 && (c.day - (c.festival && c.festival.last != null ? c.festival.last : -99)) >= 14; }

  function renderHome() {
    const c = C();
    if (!c || !el) return;
    renderTop(c);
    renderBanner(c);
    renderMap(c);
    renderPlaces(c);
    renderActs(c);
  }

  /* =========================================================
     一天的流转：晨会 → 午醒 → 暮醒 → 夜醒 → 下一天
     ========================================================= */
  function resumeDay() {
    const c = C();
    if (!c) return;
    if (c.flags.intro && !ply.active && checkMilestones()) return;
    if (c.seg === 0) {
      if (!c.settled[c.day]) settleMorning(c);
      if (!c.note || c.note.day !== c.day) c.note = { id: makeNote(c), day: c.day, pick: null };
      if (c.note.pick) { c.seg = 1; save(); renderHome(); return; }
      renderHome();
      openMorning(c);
      return;
    }
    renderHome();
  }

  function openMorning(c) {
    c = c || C();
    if (!c) return;
    if (!c.settled[c.day]) settleMorning(c);
    const rec = c.settled[c.day];
    const N = noteDef(c.note.id);
    const R = D.RESIDENTS[N.from];
    const prod = rec.tot;
    const prodChips = RES.map((k) => '<span class="ct-pchip">' + ICO[k] + ' ' + LABEL[k] + ' <b>+' + (prod[k] | 0) + '</b></span>').join('');
    const pol = polOf(c);
    const extra = [];
    if (rec.eff > 1) extra.push('钟楼走时：全城产出 ×' + rec.eff);
    if (pol) extra.push('政令「' + pol.name + '」：' + pol.front + ' / ' + pol.back);
    const burn = [], hard = [];
    CD.SHOPS.forEach((def) => {
      const sh = c.shops[def.id];
      if (sh.fatigue >= 3) burn.push('- ' + def.burnNarr);
      else if (sh.fatigue === 2) hard.push('<b>' + esc(rn(def.id)) + '</b>（硬撑）：「' + esc(def.hardLine) + '」');
    });
    if (!burn.length && !hard.length) extra.push('今早没有人硬撑。十家店的灯都亮得刚刚好。');
    const short = [];
    if (c.res.rice < 4) short.push(CD.LINES.hungry);
    if (c.res.power < 3) short.push(CD.LINES.dark);
    if (c.res.paper < 2) short.push(CD.LINES.thin);
    if (c.res.coin < 1) short.push(CD.LINES.broke);
    openModal(
      '<div class="tw-kicker">第 ' + c.day + ' 天 · 第 ' + weekOf(c) + ' 周 · 晨会</div>' +
      '<h3>第 ' + c.day + ' 天 · 晨会</h3>' +
      '<div class="ct-prod">' + prodChips + (rec.renown ? '<span class="ct-pchip gold">城望 <b>+' + rec.renown + '</b></span>' : '') + '</div>' +
      '<p class="dim" style="font-size:12px;margin:6px 0 2px">' + esc(extra.join(' · ')) + '</p>' +
      (burn.length ? '<div class="ct-alert burn"><b>透支 · 店还亮着，人不在</b>' + burn.map((x) => '<p>' + esc(x) + '</p>').join('') + '</div>' : '') +
      (hard.length ? '<div class="ct-alert hard"><b>硬撑</b>' + hard.map((x) => '<p>' + x + '</p>').join('') + '</div>' : '') +
      (short.length ? '<div class="ct-alert warn">' + short.map((x) => '<p>' + esc(x) + '</p>').join('') + '</div>' : '') +
      visitorHtml(c) +
      '<div class="tw-hr"></div>' +
      '<div class="ct-note-hd">' + ava(N.from) + '<span><small>今日便条 · 来自 ' + esc(R.name + '（' + R.cn + '）') + '</small><b>' + esc(N.title) + '</b></span></div>' +
      '<p>' + esc(N.text) + '</p>' +
      '<div class="tw-btnrow">' +
      '<button class="tw-btn ghost" type="button" data-ct-note="no">' + esc(N.no.label) + '</button>' +
      '<button class="tw-btn gold" type="button" data-ct-note="yes">' + esc(N.yes.label) + '</button></div>',
      'mid', { lock: true });
  }

  function visitorHtml(c) {
    const tv = c.todayVisitor;
    if (!tv || tv.day !== c.day) return '';
    const v = (C2.VISITORS || []).find((x) => x.id === tv.id);
    if (!v) return '';
    if (!tv.done) {
      const afford = canAfford(c, v.cost);
      return '<div class="ct-visitor"><b>' + v.ico + ' 今日访客 · ' + esc(v.name) + '</b><p>' + esc(v.text) + '</p>' +
        '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-ct-visitor="pass">这次先不了</button>' +
        '<button class="tw-btn gold" type="button" data-ct-visitor="welcome"' + (afford ? '' : ' disabled') + '>接住 TA（' + esc(costText(v.cost)) + '）</button></div>' +
        (afford ? '' : '<p class="dim" style="font-size:11px;margin:2px 0 0">资源还不够（要 ' + esc(costText(v.cost)) + '）。</p>') + '</div>';
    }
    if (tv.kind === 'welcome') return '<div class="ct-visitor done"><b>' + v.ico + ' 接住了 ' + esc(v.name) + '</b><p>' + esc(v.welcome) + '</p></div>';
    return '<div class="ct-visitor done"><b>' + v.ico + ' 婉拒了 ' + esc(v.name) + '</b><p>' + esc(v.pass) + '</p></div>';
  }

  function handleVisitor(kind) {
    const c = C();
    const tv = c && c.todayVisitor;
    if (!c || !tv || tv.day !== c.day || tv.done) return;
    const v = (C2.VISITORS || []).find((x) => x.id === tv.id);
    if (!v) { tv.done = true; save(); openMorning(c); return; }
    if (kind === 'welcome') {
      if (!canAfford(c, v.cost)) { toast('资源不够：需要 ' + costText(v.cost)); return; }
      pay(c, v.cost);
      const msgs = fxApply(c, v.fx);
      tv.done = true; tv.kind = 'welcome';
      c.stats.visitors = (c.stats.visitors || 0) + 1;
      logAct(c, '访客 · 接住 ' + v.name + (msgs.length ? '（' + msgs.join('，') + '）' : ''));
      save();
      openMorning(c);
      toast('接住了 ' + v.name + (msgs.length ? ' · ' + msgs.join(' · ') : ''));
    } else {
      tv.done = true; tv.kind = 'pass';
      logAct(c, '访客 · 婉拒 ' + v.name);
      save();
      openMorning(c);
      toast('婉拒了 ' + v.name + '。城门口的风还在吹。');
    }
  }

  function pickNote(yn) {
    const c = C();
    if (!c || !c.note || c.note.pick) return;
    const N = noteDef(c.note.id);
    const opt = yn === 'yes' ? N.yes : N.no;
    const R = D.RESIDENTS[N.from];
    const msgs = fxApply(c, opt.fx);
    c.note.pick = yn;
    logAct(c, '便条 · ' + N.title + ' → ' + opt.label);
    save();
    openModal(
      '<div class="tw-kicker">今日便条 · ' + esc(R.name) + '</div>' +
      '<h3>' + esc(opt.label) + '</h3>' +
      '<p class="ct-rline">' + ava(N.from, 'sm') + '<span><b>' + esc(R.name) + '</b><small>' + esc(R.cn + ' · ' + R.shop) + '</small></span></p>' +
      '<p class="ct-rtext">「' + esc(opt.say) + '」</p>' +
      (msgs.length ? '<div class="ct-fxlist">' + msgs.map((m) => '<span>' + esc(m) + '</span>').join('') + '</div>' : '<p class="dim" style="font-size:12px">什么也没变。有的便条就是这样。</p>') +
      '<div class="tw-btnrow"><button class="tw-btn gold" type="button" data-ct-morn-done="1">记下了 · 去巡城 →</button></div>',
      'mid', { lock: true });
  }

  function finishMorning() {
    const c = C();
    if (!c) return;
    closeModal();
    if (c.seg === 0) c.seg = 1;
    save();
    renderHome();
  }

  function consumeWake() {
    const c = C();
    if (!c) return;
    closeModal();
    subMode = null;
    if (c.seg >= 3) { endDay(); return; }
    c.seg += 1;
    save();
    renderHome();
    checkMilestones();
  }

  function endDay() {
    const c = C();
    if (!c) return;
    closeModal();
    subMode = null;
    c.day += 1;
    c.seg = 0;
    save();
    renderHome();
    resumeDay();
  }

  /* =========================================================
     0.21 里程碑：第二/三章开卷与章末 · 变体达成
     ========================================================= */
  function checkMilestones() {
    const c = C();
    if (!c || !c.flags.intro || ply.active) return false;
    if (c.variant === 'e3') {
      if (c.chapter >= 2 && c.flags.lantern && !c.flags.ch2Intro && c.day >= 29) { playChapterIntro('ch2'); return true; }
      if (c.flags.ch2Intro && !c.flags.ch2Done && ch2Ready(c)) { playChapter2End(); return true; }
      if ((c.chapter >= 3 || c.flags.ch2Done) && !c.flags.ch3Intro) { playChapterIntro('ch3'); return true; }
    } else if (!c.flags.variantDone && variantGoalDone(c)) {
      playVariantDone();
      return true;
    }
    return false;
  }

  function playChapterIntro(key) {
    const c = C();
    const CH = key === 'ch2' ? C2.CHAPTER2 : C2.CHAPTER3;
    if (!c || !CH || !CH.intro) return;
    hideToast(); closeModal();
    startPlay(CH.intro, {
      bg: 'city',
      onDone: function () {
        const cc = C();
        if (!cc) return;
        if (key === 'ch2') cc.flags.ch2Intro = true; else cc.flags.ch3Intro = true;
        logAct(cc, key === 'ch2' ? '第二章《长大》开卷' : '第三章《当家》开卷');
        save();
        renderHome();
        toast(key === 'ch2' ? '第二环 6 块地开放了 · 去城图上看看' : '第三环 4 块地开放了 · 最后一程');
        setTimeout(function () { resumeDay(); }, 30);
      }
    });
  }

  function playChapter2End() {
    const c = C();
    const CH = C2.CHAPTER2;
    if (!c || !CH || !CH.end) return;
    hideToast(); closeModal();
    startPlay(CH.end.paras, {
      bg: 'city',
      onDone: function () {
        const cc = C();
        if (!cc) return;
        cc.flags.ch2Done = true;
        cc.chapter = 3;
        cc.day = Math.max(cc.day, 100);
        logAct(cc, '第二章《长大》完 · 钟楼第一次走到第 100 天');
        save();
        renderHome();
        chapterToast = '第二章《长大》完 · 钟楼走到第 100 天';
        chapterCb = function () { resumeDay(); };
        openModal(
          '<div class="tw-kicker">' + esc(CH.end.kicker) + '</div>' +
          '<div class="tw-end-title"><h2>' + esc(CH.end.title) + '</h2></div>' +
          '<div class="tw-end-text">' + CH.end.paras.slice(-1).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>' +
          '<div class="tw-end-note">' + esc(CH.end.note) + '</div>' +
          '<div class="tw-btnrow" style="justify-content:center"><button class="tw-btn gold" type="button" data-ct-chapok="1">翻到第三章《当家》 →</button></div>',
          'wide', { lock: true });
      }
    });
  }

  function playVariantDone() {
    const c = C();
    const vd = variantDef(c);
    if (!c || !vd || !vd.done) return;
    hideToast(); closeModal();
    startPlay(vd.done.paras, {
      bg: 'city',
      onDone: function () {
        const cc = C();
        if (!cc) return;
        cc.flags.variantDone = true;
        cc.flags.sandbox = true;
        logAct(cc, '变体「' + vd.name + '」达成 · 城市转入第 1 天');
        save();
        renderHome();
        chapterToast = '变体「' + vd.name + '」达成 · 城市转成第 1 天';
        chapterCb = function () { resumeDay(); };
        openModal(
          '<div class="tw-kicker">' + esc(vd.done.kicker) + '</div>' +
          '<div class="tw-end-title"><h2>' + esc(vd.done.title) + '</h2></div>' +
          '<div class="tw-end-text">' + vd.done.paras.slice(-1).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>' +
          '<div class="tw-end-note">' + esc(vd.done.note) + '</div>' +
          '<div class="tw-btnrow" style="justify-content:center"><button class="tw-btn gold" type="button" data-ct-chapok="1">继续过日子 →</button></div>',
          'wide', { lock: true });
      }
    });
  }

  function openResult(cfg, onClose) {
    openModal(
      '<div class="tw-kicker">' + esc(cfg.kicker || '') + '</div>' +
      '<h3>' + esc(cfg.title || '') + '</h3>' +
      (cfg.lines || []).map(lineHtml).join('') +
      (cfg.fx && cfg.fx.length ? '<div class="ct-fxlist">' + cfg.fx.map((m) => '<span>' + esc(m) + '</span>').join('') + '</div>' : '') +
      (cfg.note ? '<p class="dim" style="font-size:12px">' + esc(cfg.note) + '</p>' : '') +
      '<div class="tw-btnrow"><button class="tw-btn gold" type="button" data-ct-res-ok="1">' + esc(cfg.btn || '好') + '</button></div>',
      cfg.cls || 'mid', { lock: true });
    resultCb = typeof onClose === 'function' ? onClose : null;
  }

  function doStroll() {
    const c = C();
    if (!c || c.seg !== 2) return;
    let i = Math.floor(Math.random() * CD.STROLLS.length);
    if (CD.STROLLS.length > 1 && i === c.strollLast) i = (i + 1) % CD.STROLLS.length;
    c.strollLast = i;
    const ev = CD.STROLLS[i];
    const msgs = fxApply(c, ev.fx);
    logAct(c, '暮醒 · 街上转转');
    save();
    openResult({ kicker: '暮醒 · 街上转转', title: '第 ' + c.day + ' 天 · 街角', lines: [ev.text], fx: msgs, btn: '逛完了 · 回柜台' }, consumeWake);
  }

  /* =========================================================
     午醒 · 巡城：进店 / 升级 / 调班 / 强制休息 / 搭把手
     ========================================================= */
  function openShop(id) {
    const c = C();
    if (!c) return;
    const def = defOf(id);
    if (!def) return;
    if (!shopOn(c, id)) { toast(rn(id) + ' 还在门那边。午醒时写一封信，把 TA 接出来。'); return; }
    const R = D.RESIDENTS[id];
    const sh = c.shops[id];
    const lv = sh.lv;
    const st = shopState(c, id);
    const canAct = c.seg === 1;
    const fatPips = [0, 1, 2, 3].map((n) => '<i class="' + (sh.fatigue > n ? 'on' : '') + '"></i>').join('');
    let quote;
    if (sh.fatigue >= 3) quote = '<p class="ct-quote narr">' + esc(def.burnNarr) + '</p>';
    else if (sh.fatigue === 2) quote = '<p class="ct-quote">「' + esc(def.hardLine) + '」</p>';
    else if (lv === 3) quote = '<p class="ct-quote">「' + esc(def.lv3Say) + '」</p>';
    else if (lv === 2) quote = '<p class="ct-quote">「' + esc(def.fillSay) + '」</p>';
    else quote = '<p class="ct-quote narr">' + esc(def.circle) + '</p>';

    let up = '';
    if (lv < 3) {
      const to = lv + 1;
      const cost = to === 2 ? def.cost2 : def.cost3;
      const req = to === 3 ? (def.req3 || { renown: 12, trust: 3 }) : null;
      const afford = canAfford(c, cost);
      let why = '';
      if (!canAct) why = '巡城 / 升级只有午醒能动工。';
      else if (!afford) why = '还差资源：需要 ' + costText(cost) + '。';
      else if (req && c.renown < req.renown) why = '城望还不够（要 ' + req.renown + '，现在 ' + c.renown + '）。';
      else if (req && trustOf(id) < req.trust) why = '「记得」还不够（要 ' + req.trust + '，现在 ' + trustOf(id) + '）。';
      up = '<div class="ct-up">' +
        '<div class="ct-up-t"><b>' + (to === 2 ? '补圈 · 升到「' + esc(def.lvNames[1]) + '」' : '三级 · 升到「' + esc(def.lvNames[2]) + '」') + '</b>' +
        '<small>' + (to === 2 ? '补上「' + esc(def.lack.replace(/^缺/, '')) + '」：' + esc(def.circle.replace(/^补上「[^」]*」：/, '')) : '三级回收：' + esc(def.lv3Say)) + '</small></div>' +
        '<div class="ct-up-meta"><span class="ct-cost' + (afford ? '' : ' short') + '">' + esc(costText(cost)) + '</span>' +
        (req ? '<span class="ct-req' + (c.renown >= req.renown && trustOf(id) >= req.trust ? ' ok' : '') + '">城望 ' + req.renown + ' · 记得 ' + req.trust + '</span>' : '') +
        '<span class="ct-up-new">' + esc(outText(def, to)) + '</span></div>' +
        '<button class="tw-btn gold" type="button" data-ct-up="' + id + '"' + (why ? ' disabled' : '') + '>' + (to === 2 ? '升级 · 补圈（花 1 醒）' : '升到三级（花 1 醒）') + '</button>' +
        (why ? '<p class="ct-why">' + esc(why) + '</p>' : '') +
        '</div>';
    } else {
      up = '<div class="ct-up"><div class="ct-up-t"><b>三级 · ' + esc(def.lvNames[2]) + '</b><small>' + esc(def.lv3Say) + '</small></div></div>';
    }

    let load = '';
    if (canAct) {
      load = '<div class="ct-loads"><h5>调班（花 1 醒 · 从下一次晨会算起）</h5><div class="ct-load-btns">' +
        CD.LOADS.map((L) => '<button class="ct-load' + (sh.load === L.v ? ' on' : '') + '" type="button" data-ct-load="' + L.v + '" data-ct-id="' + id + '"><b>' + L.name + '</b><small>' + esc(L.hint) + '</small></button>').join('') +
        '</div></div>';
    }

    const canHelp = c.day - (c.helpAt[id] || -99) >= 3;
    const helpBtn = canAct
      ? '<button class="tw-btn ghost" type="button" data-ct-help="' + id + '"' + (canHelp ? '' : ' disabled') + '>' + (canHelp ? '🤝 搭把手（花 1 醒：主产出 +1、疲劳 −1、记得 +1）' : '🤝 刚搭过手（第 ' + ((c.helpAt[id] || 0) + 3) + ' 天再来）') + '</button>'
      : '';
    const restBtn = sh.fatigue >= 3 && canAct
      ? '<button class="tw-btn red" type="button" data-ct-rest="' + id + '">🛏 让 TA 强制休息（不花钱 · 花 1 醒）</button>'
      : '';

    openModal(
      '<div class="ct-shop-hd">' + ava(id) + '<div class="ct-shop-hd-b"><small>' + esc(def.shop + ' · ' + R.cn) + '</small><h3>' + esc(R.name) + ' · ' + esc(def.lvNames[lv - 1]) + '</h3>' +
      '<div class="ct-shop-hd-m"><span class="ct-lv big">' + [1, 2, 3].map((n) => '<i class="' + (lv >= n ? 'on' : '') + '"></i>').join('') + '</span><span class="ct-stag ' + st.cls + '">' + esc(st.label) + '</span></div></div>' +
      '<button class="tw-close" type="button" data-close="1">×</button></div>' +
      quote +
      '<div class="ct-rows">' +
      '<div class="row"><span class="k">产出</span><span class="v">' + esc(outText(def, lv)) + '</span></div>' +
      '<div class="row"><span class="k">负荷</span><span class="v">' + esc(CD.LOADS[sh.load].name + ' · ' + CD.LOADS[sh.load].hint) + '</span></div>' +
      '<div class="row"><span class="k">疲劳</span><span class="v"><span class="ct-fat">' + fatPips + '</span> ' + esc(CD.FATIGUE_LABEL[Math.min(3, sh.fatigue)]) + '（' + sh.fatigue + '/4）</span></div>' +
      '<div class="row"><span class="k">记得</span><span class="v">' + trustOf(id) + ' / 5</span></div>' +
      (sh.signed ? '<div class="row"><span class="k">拆借记录</span><span class="v">签收过 ' + sh.signed + ' 次</span></div>' : '') +
      '</div>' +
      up + load +
      (restBtn || helpBtn ? '<div class="ct-shop-btns">' + restBtn + helpBtn + '</div>' : '') +
      (!canAct ? '<p class="ct-why">现在是「' + esc(CD.WAKES_SHORT[c.seg]) + '」。巡城 / 升级 / 调班 / 搭把手，要等午醒那一醒。</p>' : '') +
      (canAct ? '<p class="ct-why">午醒只有 1 个行动：升级、调班、强制休息、搭把手，四选一。点上面任意一项就会用掉这一醒。</p>' : ''),
      'mid ct-shopm', { lock: false });
  }

  function doUpgrade(id) {
    const c = C();
    if (!c) return;
    const def = defOf(id);
    const sh = c.shops[id];
    if (!def || !sh || !shopOn(c, id)) return;
    if (c.seg !== 1) { toast('升级只有午醒能动工。'); return; }
    if (sh.lv >= 3) { toast('已经三级了。'); return; }
    const to = sh.lv + 1;
    const cost = to === 2 ? def.cost2 : def.cost3;
    if (!canAfford(c, cost)) { toast('资源还不够：需要 ' + costText(cost) + '。'); return; }
    if (to === 3) {
      const req = def.req3 || { renown: 12, trust: 3 };
      if (c.renown < req.renown) { toast('城望还不够（要 ' + req.renown + '）。'); return; }
      if (trustOf(id) < req.trust) { toast('「记得」还不够（要 ' + req.trust + '）。'); return; }
    }
    pay(c, cost);
    sh.lv = to;
    c.stats.upgrades = (c.stats.upgrades || 0) + 1;
    const msgs = [];
    if (to === 2) {
      c.treasury += 5;
      msgs.push('市库 +5');
      const t = addTrust(id, 1);
      if (t) msgs.push(t);
      logAct(c, '巡城 · ' + def.shop + ' 升到「' + def.lvNames[1] + '」· 补圈 ' + circleCount(c) + '/10');
    } else {
      c.renown += 3;
      msgs.push('城望 +3');
      const t = addTrust(id, 1);
      if (t) msgs.push(t);
      logAct(c, '巡城 · ' + def.shop + ' 升到「' + def.lvNames[2] + '」（三级）');
    }
    save();
    closeModal();
    const say = to === 2 ? def.fillSay : def.lv3Say;
    startPlay([{ who: id, t: say }], {
      bg: 'city',
      onDone: () => {
        const cc = C();
        toast((to === 2 ? ('「' + def.lvNames[1] + '」· 补圈 ' + circleCount(cc) + '/10') : ('「' + def.lvNames[2] + '」· 三级完工')) + ' · ' + msgs.join(' · '));
        if (cc.variant === 'e3' && to === 2 && circleCount(cc) >= 10 && !cc.flags.lantern) { playLantern(consumeWake); return; }
        consumeWake();
      }
    });
  }

  function doLoad(id, v) {
    const c = C();
    if (!c) return;
    const def = defOf(id);
    const sh = c.shops[id];
    if (!def || !sh || !shopOn(c, id)) return;
    if (c.seg !== 1) { toast('调班只有午醒能定。'); return; }
    if (sh.load === v) { toast('已经排成「' + CD.LOADS[v].name + '」了。'); return; }
    if (sh.fatigue >= 3 && v === 1) { toast('TA 已经透支了。别再加码——先让 TA 休息。'); return; }
    sh.load = v;
    logAct(c, '巡城 · ' + rn(id) + ' 排班改成「' + CD.LOADS[v].name + '」');
    save();
    closeModal();
    toast(rn(id) + ' · 排班：' + CD.LOADS[v].name + '（' + CD.LOADS[v].hint + '）');
    consumeWake();
  }

  function doRest(id) {
    const c = C();
    if (!c) return;
    const def = defOf(id);
    const sh = c.shops[id];
    if (!def || !sh || !shopOn(c, id) || c.seg !== 1) return;
    if (sh.fatigue < 3) { toast('TA 还没到透支，不用强制休息。'); return; }
    sh.fatigue = 1;
    sh.load = 0;
    logAct(c, '巡城 · 让 ' + rn(id) + ' 强制休息一天');
    save();
    closeModal();
    openResult({ kicker: '午醒 · 巡城', title: rn(id) + ' · 强制休息', lines: [def.burnNarr, '你把店里的灯关掉一半，把 TA 按回椅子上：「今天不许再摸账本。」'], btn: '好 · 让 TA 睡一觉' }, consumeWake);
  }

  function doHelp(id) {
    const c = C();
    if (!c) return;
    const def = defOf(id);
    const sh = c.shops[id];
    if (!def || !sh || !shopOn(c, id)) return;
    if (c.seg !== 1) { toast('搭把手要等午醒。'); return; }
    if (c.day - (c.helpAt[id] || -99) < 3) { toast(rn(id) + ' 那边刚搭过手。过两天再去。'); return; }
    c.helpAt[id] = c.day;
    const main = mainRes(def);
    const msgs = [];
    if (main) { c.res[main] += 1; msgs.push(LABEL[main] + ' +1'); }
    const before = sh.fatigue;
    sh.fatigue = Math.max(0, sh.fatigue - 1);
    if (sh.fatigue < before) msgs.push(rn(id) + ' 疲劳 −' + (before - sh.fatigue));
    const t = addTrust(id, 1);
    if (t) msgs.push(t);
    c.stats.helped = (c.stats.helped || 0) + 1;
    logAct(c, '午醒 · 去 ' + def.shop + ' 搭把手');
    subMode = null;
    save();
    renderHome();
    startPlay([{ who: id, t: def.thanks }], {
      bg: 'city',
      onDone: () => {
        if (msgs.length) toast(msgs.join(' · '));
        consumeWake();
      }
    });
  }

  /* =========================================================
     暮醒 · 市长信箱
     ========================================================= */
  function openInbox() {
    const c = C();
    if (!c) return;
    if (c.seg !== 2) { toast('市长信箱要等暮醒才开。'); return; }
    subMode = null;
    renderHome();
    const ls = dayLetters(c);
    const pend = ls.filter((l) => !l.status).length;
    const cards = ls.map((it) => {
      const L = letterDef(it.id);
      if (!L) return '';
      const R = D.RESIDENTS[L.from];
      const statusTxt = it.status === 'accept' ? '已照办' : it.status === 'file' ? '已夹进市账本' : it.status === 'back' ? '已退回' : '待办';
      let body = '';
      if (it.status) {
        const opt = L[it.status];
        const fxTxt = [];
        if (it.status === 'accept') {
          if (opt.cost) fxTxt.push('耗 ' + costText(opt.cost));
        }
        body = '<div class="rec">「' + esc(opt.say) + '」</div>' + (fxTxt.length ? '<div class="ct-fxlist sm"><span>' + esc(fxTxt.join(' · ')) + '</span></div>' : '');
      } else {
        const mk = (kind, cls) => {
          const o = L[kind];
          const dis = kind === 'accept' && !canAfford(c, o.cost);
          return '<button class="tw-btn ' + cls + '" type="button" data-ct-lopt="' + kind + '" data-ct-lid="' + L.id + '"' + (dis ? ' disabled title="资源不够"' : '') + '>' + esc(o.label) + (o.cost ? '<small>（' + esc(costText(o.cost)) + '）</small>' : '') + '</button>';
        };
        body = '<div class="tw-btnrow ct-lrow">' + mk('accept', 'gold') + mk('file', '') + mk('back', 'ghost') + '</div>' +
          '<p class="dim ct-lhint">照办：' + esc(L.accept.hint || ('花 ' + costText(L.accept.cost))) + '。留档 / 退回不耗资源。' + (L.accept.fx && L.accept.fx.renown ? '办成还会涨城望。' : '') + '</p>';
      }
      return '<div class="tw-mail' + (it.status ? ' done' : '') + '" data-ct-letter="' + L.id + '">' +
        '<div class="tw-mail-h">' + ava(L.from, 'sm') + '<b>' + esc(L.title) + '</b><i>' + esc(R.name) + '</i><span class="from">' + esc(statusTxt) + '</span></div>' +
        '<p>' + esc(L.text) + '</p>' + body + '</div>';
    }).join('');
    openModal(
      '<div class="tw-kicker">第 ' + c.day + ' 天 · 暮醒 · 市长信箱</div>' +
      '<h3>市长信箱</h3>' +
      '<p class="dim">旧收件铺的牌子换了。信还是那十个人写的——只是这回落款都写了名字。今天还有 <b>' + pend + '</b> 封待办。</p>' +
      cards +
      '<div class="tw-btnrow"><button class="tw-btn gold" type="button" data-ct-inbox-done="1">合上信箱 · 这一醒过完</button></div>',
      'wide', { lock: false });
  }

  function handleLetter(lid, kind) {
    const c = C();
    if (!c) return;
    const ls = dayLetters(c);
    const it = ls.find((x) => x.id === lid);
    if (!it || it.status) return;
    const L = letterDef(lid);
    if (!L) return;
    const o = L[kind];
    if (!o) return;
    if (kind === 'accept') {
      if (!canAfford(c, o.cost)) { toast('资源不够：需要 ' + costText(o.cost) + '。'); return; }
      pay(c, o.cost);
    }
    const msgs = fxApply(c, o.fx);
    it.status = kind;
    logAct(c, '市长信箱 · ' + L.title + ' → ' + o.label + (msgs.length ? '（' + msgs.join('，') + '）' : ''));
    save();
    openInbox();
    toast(o.label + (msgs.length ? ' · ' + msgs.join(' · ') : ''));
  }

  /* =========================================================
     午醒 · 政令
     ========================================================= */
  function openPolicy() {
    const c = C();
    if (!c) return;
    if (!canPolicyNow(c)) { toast(c.variant === 'e4' ? '今天已经换过政令了，明天午醒再来。' : '这周已经颁过政令了。下周午醒再来公告栏。'); return; }
    const ids = (variantDef(c) && variantDef(c).allPolicies) ? CD.POLICIES.map((p) => p.id) : policyOffer(c);
    const cur = polOf(c);
    const cards = ids.map((id) => {
      const p = polDef(id);
      const R = D.RESIDENTS[p.who];
      return '<button class="ct-pol" type="button" data-ct-pol="' + id + '">' +
        '<span class="ct-pol-h"><b>' + esc(p.name) + '</b></span>' +
        '<span class="ct-pol-fb"><i class="plus">正 · ' + esc(p.front) + '</i><i class="minus">反 · ' + esc(p.back) + '</i></span>' +
        '<span class="ct-pol-t">' + esc(p.text) + '</span>' +
        '<span class="ct-pol-s">' + esc(R.name + '：「' + p.say + '」') + '</span></button>';
    }).join('');
    openModal(
      '<div class="tw-kicker">第 ' + weekOf(c) + ' 周 · 城门公告栏</div>' +
      '<h3>颁一张政令</h3>' +
      '<p class="dim">一周一张，三选一。正反两面都逃不掉——' + (cur ? '颁新的会立刻换下现在的「' + esc(cur.name) + '」。' : '现在公告栏还空着。') + '不花醒。</p>' +
      '<div class="ct-pols">' + cards + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-close="1">再想想</button></div>',
      'wide', { lock: false });
  }

  function choosePolicy(id) {
    const c = C();
    if (!c) return;
    const p = polDef(id);
    if (!p) return;
    if (!canPolicyNow(c)) { toast('这周已经颁过了。'); closeModal(); return; }
    c.policy = id;
    c.policyDay = c.day;
    c.policyOffer = null;
    const ptag = (C2.POLICY_TAG && C2.POLICY_TAG[id]) || null;
    if (ptag) c.policyHist[ptag] = (c.policyHist[ptag] | 0) + 1;
    logAct(c, '政令 · ' + p.name + '（' + p.front + ' / ' + p.back + '）');
    save();
    closeModal();
    toast('政令已贴上公告栏 · 「' + p.name + '」从下一次晨会开始生效');
    renderHome();
  }

  /* =========================================================
     夜醒 · 夜市：吃一顿 / 找人聊聊
     ========================================================= */
  function openEat() {
    const c = C();
    if (!c) return;
    if (c.seg !== 3) { toast('吃一顿是夜醒的事。'); return; }
    const ec = eatCostOf(c);
    if (c.res.rice < ec) { toast('米不够了。今晚先不吃——去聊聊，或者早点睡。'); return; }
    subMode = null;
    renderHome();
    const two = eatTwoOf(c);
    openModal(
      '<div class="tw-kicker">夜醒 · 夜市 · 米 −' + ec + '</div>' +
      '<h3>和谁坐下吃口热的？</h3>' +
      '<p class="dim">吃一顿：记得 +1，疲劳 −1。' + (two ? '甜梦工坊三级的团子还会再拉一位最累的街坊过来。' : '这一顿只管一位。') + '</p>' +
      '<div class="ct-rpicks">' + activeOrder(c).map((id) => {
        const R = D.RESIDENTS[id];
        const sh = c.shops[id];
        const st = sh.fatigue >= 3 ? '透支' : sh.fatigue === 2 ? '硬撑' : CD.FATIGUE_LABEL[Math.min(3, sh.fatigue)];
        return '<button class="ct-rpick" type="button" data-ct-eat="' + id + '">' + ava(id) +
          '<span class="bd"><b>' + esc(R.name + ' · ' + R.cn) + '</b><small>' + esc('记得 ' + trustOf(id) + '/5 · ' + st) + '</small></span></button>';
      }).join('') + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-close="1">再想想</button></div>',
      'mid', { lock: false });
  }

  function doEat(id) {
    const c = C();
    if (!c || c.seg !== 3) return;
    const ec = eatCostOf(c);
    if (c.res.rice < ec) { toast('米不够了。'); return; }
    pay(c, { rice: ec });
    const msgs = ['米 −' + ec];
    const feed = (tid) => {
      const sh = c.shops[tid];
      const before = sh.fatigue;
      sh.fatigue = Math.max(0, sh.fatigue - 1);
      if (sh.fatigue < before) msgs.push(rn(tid) + ' 疲劳 −' + (before - sh.fatigue));
      const t = addTrust(tid, 1);
      if (t) msgs.push(t);
    };
    const def = defOf(id);
    feed(id);
    let second = null;
    if (eatTwoOf(c)) {
      const rest = activeOrder(c).filter((x) => x !== id).sort((a, b) => (c.shops[b].fatigue - c.shops[a].fatigue) || (trustOf(a) - trustOf(b)));
      second = rest[0] || null;
      if (second) feed(second);
    }
    c.stats.eaten = (c.stats.eaten || 0) + 1;
    logAct(c, '夜醒 · 夜市吃一顿（' + rn(id) + (second ? ' + ' + rn(second) : '') + '）');
    save();
    closeModal();
    openResult({
      kicker: '夜醒 · 夜市 · 第 ' + c.day + ' 天',
      title: '和 ' + rn(id) + ' 吃了一口热的',
      lines: [{ who: id, t: def.night[0] }].concat(second ? [{ who: second, t: defOf(second).night[0] }] : []),
      fx: msgs.concat(second ? ['（甜梦工坊的团子把 ' + rn(second) + ' 也拉来了）'] : []),
      btn: '吃完 · 回去睡个好觉'
    }, consumeWake);
  }

  function openTalk() {
    const c = C();
    if (!c) return;
    if (c.seg !== 3) { toast('夜市聊天是夜醒的事。'); return; }
    subMode = null;
    renderHome();
    openModal(
      '<div class="tw-kicker">夜醒 · 夜市 · 不花米</div>' +
      '<h3>在摊边和谁坐一会儿？</h3>' +
      '<p class="dim">聊聊：记得 +1（同一位隔 4 天）。</p>' +
      '<div class="ct-rpicks">' + activeOrder(c).concat(Object.keys(c.new || {})).map((id) => {
        const nd = newDef(id);
        const R = nd ? { name: nd.name, cn: nd.cn } : D.RESIDENTS[id];
        const cd = c.day - (c.nightChatAt[id] || -99);
        const dis = cd < 4;
        return '<button class="ct-rpick" type="button" data-ct-talk="' + id + '"' + (dis ? ' disabled' : '') + '>' + ava(id) +
          '<span class="bd"><b>' + esc(R.name + ' · ' + R.cn) + (nd ? ' <i class="ct-newtag">新居民</i>' : '') + '</b><small>' + esc(dis ? '刚聊过 · 第 ' + ((c.nightChatAt[id] || 0) + 4) + ' 天再来' : '记得 ' + trustOf(id) + '/5') + '</small></span></button>';
      }).join('') + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-close="1">再想想</button></div>',
      'mid', { lock: false });
  }

  function doTalk(id) {
    const c = C();
    if (!c || c.seg !== 3) return;
    if (c.day - (c.nightChatAt[id] || -99) < 4) { toast('刚聊过。让 TA 歇两天。'); return; }
    c.nightChatAt[id] = c.day;
    const nd = newDef(id);
    const def = nd ? null : defOf(id);
    const msgs = [];
    const t = addTrust(id, 1);
    if (t) msgs.push(t);
    logAct(c, '夜醒 · 夜市和 ' + rn(id) + ' 聊了一会儿');
    save();
    closeModal();
    const line = nd ? nd.night[Math.floor(Math.random() * nd.night.length)] : def.night[1];
    openResult({
      kicker: '夜醒 · 夜市 · 第 ' + c.day + ' 天',
      title: '和 ' + rn(id) + ' 在摊边坐了一会儿',
      lines: [{ who: id, t: line }],
      fx: msgs,
      btn: '聊完 · 回去睡个好觉'
    }, consumeWake);
  }

  /* =========================================================
     市账本
     ========================================================= */
  function openLedger() {
    const c = C();
    if (!c) return;
    const gs = goalSummary(c);
    const p = polOf(c);
    const ps = personaOf(c);
    const sea = seasonOf(c);
    const hist = c.policyHist || {};
    const rows = [
      ['城主', '你（' + esc((townSt() && townSt().shopName) || '第五家店') + '）'],
      ['日子', '第 1 天之后 · 第 ' + c.day + ' 天 · 第 ' + weekOf(c) + ' 周 · ' + esc(CD.WAKES[c.seg].split(' · ')[1] || '')],
      ['当前卷', esc(chapLabel(c))],
      ['目标', esc(gs.full)],
      ['市库', '<em>' + c.treasury + '</em>（公共结余）'],
      ['米 / 电 / 纸 / 核币', c.res.rice + ' / ' + c.res.power + ' / ' + c.res.paper + ' / ' + c.res.coin],
      ['城望', c.renown + (c.variant === 'e2' ? '（盒中城：城望获取 ×2）' : '')],
      ['城市性格', esc(ps.name + ' · ' + ps.text) + ((hist['民俗'] | 0) + (hist['商贸'] | 0) + (hist['书院'] | 0) + (hist['不夜'] | 0) ? '（民俗 ' + (hist['民俗'] | 0) + ' · 商贸 ' + (hist['商贸'] | 0) + ' · 书院 ' + (hist['书院'] | 0) + ' · 不夜 ' + (hist['不夜'] | 0) + '）' : '')],
      ['政令', p ? '「' + esc(p.name) + '」：' + esc(p.front + ' / ' + p.back) + '（第 ' + c.policyDay + ' 天颁）' : (c.variant === 'e4' ? '政令全解锁：午醒去公告栏，一天可换一次。' : '还没颁过。午醒去公告栏，一周一张。')]
    ];
    if (sea) rows.push(['季节', sea.ico + ' ' + esc(sea.name + ' · ' + sea.desc)]);
    if (c.flags.registered) rows.push(['节点', c.flags.registered === 'standard' ? '已登记为「标准节点」（产出 +5%，城更整齐）' : '自己当家（按自己的钟点活）']);
    if (c.variant === 'e3' && c.chapter < 2) rows.push(['补圈', '<em>' + circleCount(c) + ' / 10</em> · ' + (c.flags.lantern ? '第一章已完（没有告别的灯会）' : '十店升到 2 级，补上十个红圈')]);
    rows.push(['下次周审计', c.variant === 'e4' ? '新城：没有周审计' : '每 7 天一次 · 第 ' + ((c.day % 7 === 0 && !c.audit.done[Math.floor(c.day / 7)]) ? c.day : (Math.floor(c.day / 7) + 1) * 7) + ' 天夜醒' + (c.audit.streak ? ' · 连续签收拆借 ' + c.audit.streak + ' 次' : '')]);
    const shopRows = activeShops(c).map((def) => {
      const sh = c.shops[def.id];
      const st = shopState(c, def.id);
      return '<div class="ct-lrow"><b>' + esc(rn(def.id)) + '</b><span class="ct-lnm">' + esc(def.lvNames[sh.lv - 1]) + '</span><span>' + esc(outText(def, sh.lv)) + '</span><span>' + esc(CD.LOADS[sh.load].name + ' · ' + st.label) + '</span><span>记得 ' + trustOf(def.id) + '/5</span><em class="' + (sh.lv >= 2 ? 'ok' : 'lack') + '">' + esc(sh.lv >= 2 ? '✓ ' + def.lack.replace(/^缺/, '') : def.lack) + '</em></div>';
    }).join('');
    const newRows = Object.keys(c.new || {}).map((id) => {
      const nd = newDef(id), ns = c.new[id];
      if (!nd || !ns) return '';
      return '<div class="ct-lrow"><b>' + esc(nd.name) + '</b><span class="ct-lnm">' + esc(nd.shop.lvNames[(ns.lv | 0) - 1]) + '</span><span>' + esc(newOutText(nd, ns.lv)) + '</span><span>' + esc(CD.LOADS[ns.load].name) + '</span><span>记得 ' + trustOf(id) + '/5</span><em class="ok">新居民</em></div>';
    }).join('');
    const ringRows = ringItems(c).filter((it) => it.built).map((it) => '<div class="ct-lrow"><b>' + it.def.ico + ' ' + esc(it.def.name) + '</b><em class="ok">' + esc(it.rk === 'r2' ? '第二环' : '第三环') + '</em><span>' + esc(ringFxText(it.def.fx)) + '</span></div>').join('');
    const histHtml = c.audit.history.length
      ? c.audit.history.map((h) => '第 ' + h.week + ' 周（第 ' + h.day + ' 天）：' + esc(h.result) + (h.grade ? ' · ' + esc(h.grade) + ' 评' : '') + (h.signed && h.signed.length ? ' · 签收拆借：' + esc(h.signed.map(rn).join('、')) : '') + (h.saved && h.saved.length ? ' · 驳回保住：' + esc(h.saved.map(rn).join('、')) : '')).join('<br>')
      : '还没对过账。';
    const logs = c.log.slice(-8).map((l) => '第 ' + l.day + ' 天 · ' + esc(l.t)).join('<br>') || '—';
    const btns = ['<button class="tw-btn" type="button" data-ct-oldcase="1" title="回看 0.7 夜巡档案四案">🗂 旧案重读</button>'];
    if (c.flags.sandbox && c.variant === 'e3' && c.flags.registered) {
      btns.push('<button class="tw-btn" type="button" data-ct-regtoggle="1">🔁 ' + (c.flags.registered === 'standard' ? '改回「自己当家」' : '登记为「标准节点」') + '</button>');
    }
    const stamp = c.variant !== 'e3' ? ((variantDef(c) && variantDef(c).name) || '变体') : (c.chapter >= 4 ? ps.name : c.chapter >= 3 ? '当家' : c.chapter >= 2 ? '长大' : (c.flags.lantern ? '灯会' : '第 ' + weekOf(c) + ' 周'));
    openModal(
      '<div class="hd"><div><div class="tw-kicker">第 1 天之后 · 市账本</div><h3>市账本</h3></div><span class="tw-stamp">' + esc(stamp) + '</span></div>' +
      rows.map((r) => '<div class="row"><span class="k">' + r[0] + '</span><span class="v">' + r[1] + '</span></div>').join('') +
      '<h4>十家店</h4><div class="ct-lrows">' + (shopRows || '<p class="dim" style="font-size:12px">门那边还没有人。午醒时写一封信，把街坊接出来。</p>') + '</div>' +
      (newRows ? '<h4>新居民的小铺</h4><div class="ct-lrows">' + newRows + '</div>' : '') +
      (ringRows ? '<h4>公共建筑</h4><div class="ct-lrows">' + ringRows + '</div>' : '') +
      '<h4>周审计</h4><p class="dim" style="margin:4px 0;font-size:12.5px">' + histHtml + '</p>' +
      '<h4>记事（最近 8 条）</h4><p class="dim" style="margin:4px 0;font-size:12px">' + logs + '</p>' +
      '<div class="tw-hr"></div>' +
      '<div class="tw-btnrow">' + btns.join('') + '<button class="tw-btn ghost" type="button" data-close="1">合上市账本</button></div>',
      'wide tw-ledger', { lock: false });
  }

  /* =========================================================
     夜醒 · 账房：周审计（借用 Duel 牌桌，custom 条目）
     ========================================================= */
  let auditDoneCb = null, chapterCb = null, chapterToast = '';

  function worstShop(c) {
    let best = null;
    activeShops(c).forEach((def) => {
      const sh = c.shops[def.id];
      if (sh.fatigue < 2) return;
      if (!best || sh.fatigue > best.fatigue) best = { id: def.id, fatigue: sh.fatigue };
    });
    return best;
  }
  function burnList(c) { return activeShops(c).filter((d) => c.shops[d.id].fatigue >= 3).map((d) => d.id); }
  function weakestShop(c) {
    let best = null;
    activeShops(c).forEach((def) => {
      const sh = c.shops[def.id];
      const out = Object.keys(def.out).reduce((a, k) => a + (def.out[k][sh.lv - 1] || 0), 0);
      if (!best || sh.lv < best.lv || (sh.lv === best.lv && out < best.out)) best = { id: def.id, lv: sh.lv, out: out };
    });
    return best;
  }
  function buildAuditEntries(c) {
    const w = Math.max(1, Math.floor(c.day / 7));
    const words = CD.AUDIT.WORDS[w] || {};
    const A = CD.AUDIT.A, B = CD.AUDIT.B, WK = CD.AUDIT.WEAK, CT = CD.AUDIT.C;
    const mk = (tpl, name, pressure, wl, extra) => Object.assign({
      name: name, reason: tpl.reason, keywords: tpl.keywords.slice(), pressure: pressure, turns: 3,
      words: (wl || []).slice(), note: tpl.note, tip: tpl.tip, ok: tpl.ok, bad: tpl.bad, acts: []
    }, extra || {});
    const list = [];
    const debt = [], weak = [];
    list.push(mk(A, A.name(w), CD.AUDIT.PRESS.A + Math.min(2, w - 1), words.A));
    const worst = worstShop(c);
    if (worst) {
      list.push(mk(B, '该户可拆借 · ' + rn(worst.id), CD.AUDIT.PRESS.B + (worst.fatigue >= 3 ? 1 : 0), words.B, { debt: worst.id }));
      debt.push(worst.id);
      CD.SHOPS.forEach((def) => {
        if (def.id === worst.id || debt.length >= 2) return;
        if (c.shops[def.id].fatigue >= 3) {
          list.push(mk(B, '该户可拆借 · ' + rn(def.id), CD.AUDIT.PRESS.B, [], { debt: def.id }));
          debt.push(def.id);
        }
      });
    } else {
      const wk = weakestShop(c);
      if (wk) {
        list.push(mk(WK, '低效户 · ' + rn(wk.id), CD.AUDIT.PRESS.WEAK, [], { weak: wk.id }));
        weak.push(wk.id);
      }
    }
    list.push(mk(CT, CT.name(w), CD.AUDIT.PRESS.C + (w >= 3 ? 1 : 0), words.C));
    return { week: w, entries: list, debt: debt, weak: weak };
  }

  function startAudit() {
    const c = C();
    if (!c) return;
    if (!auditReady(c)) { toast('现在不是周审计的时候。第 7 / 14 / 21 / 28 天的夜醒来。'); return; }
    if (!window.Duel) { toast('对账模块还没载入。'); return; }
    hideToast();
    const snap = JSON.parse(JSON.stringify(c));
    snap.audit.snap = null;
    c.audit.snap = JSON.stringify(snap);
    save();
    const plan = buildAuditEntries(c);
    auditCtx = { week: plan.week, plan: plan };
    window.Duel.open({
      night: 0,
      custom: { title: '周审计 · 第 ' + plan.week + ' 周', sub: '审计台 · 收尾的账', entries: plan.entries },
      auditId: plan.week,
      st: townSt(), save: save,
      toast: function (m) { toast(m); },
      onDone: function (res) { finishAudit(plan.week, res); },
      onAbort: function () {
        auditCtx = null;
        renderHome();
        toast('审计先放一放。今晚还没过去——周审计随时可以重新开始。');
      }
    });
  }

  function evaluateAudit(plan, details, meta) {
    const c = C();
    const saved = [], signed = [], weakBad = [], miscBad = [];
    const lines = [];
    plan.entries.forEach((e) => {
      const d = details.find((x) => x.name === e.name) || { name: e.name, kind: 'post', turns: 0 };
      const ok = d.kind === 'clear';
      const tag = d.kind === 'clear' ? '驳回' : d.kind === 'deliver' ? '已交付' : d.kind === 'writeoff' ? '核销' : d.kind === 'blank' ? '留白' : '挂账';
      lines.push({ name: e.name, ok: ok, tag: tag, turns: d.turns || 0 });
      if (e.debt) { if (ok) saved.push(e.debt); else signed.push(e.debt); }
      else if (e.weak) { if (!ok) weakBad.push(e.weak); }
      else if (e.name.indexOf('审计员批注') === 0) { if (!ok) miscBad.push(e.name); }
    });
    const out = [];
    saved.forEach((id) => {
      const sh = c.shops[id];
      sh.fatigue = Math.min(sh.fatigue, 1);
      sh.load = 0;
      const t = addTrust(id, 1);
      out.push('驳回「该户可拆借 · ' + rn(id) + '」→ 不拆。TA 今晚能睡个整觉：疲劳回到 1，班次改回「照常」' + (t ? '；' + t : '') + '。');
    });
    signed.forEach((id) => {
      const sh = c.shops[id];
      sh.signed = (sh.signed || 0) + 1;
      out.push('「该户可拆借 · ' + rn(id) + '」没被驳回 → 视为签收拆借。' + rn(id) + ' 的灯还要再亮一宿（累计签收 ' + sh.signed + ' 次）。');
    });
    weakBad.forEach((id) => {
      c.renown = Math.max(0, c.renown - 1);
      out.push('「低效户 · ' + rn(id) + '」挂了账 → 审计员给它画了个「观察」圈，城望 −1。');
    });
    if (miscBad.length) {
      c.res.coin = Math.max(0, c.res.coin - 2);
      out.push('「审计员批注」生效 → 市库记一笔杂项，核币 −2。');
    }
    const allClear = lines.every((x) => x.ok);
    if (allClear) { c.treasury += 10; out.push('本周条条驳回 → 市库 +10。'); }
    if (signed.length) c.audit.streak = (c.audit.streak || 0) + 1; else c.audit.streak = 0;
    const res = meta || {};
    const rec = {
      week: plan.week, day: c.day,
      result: res.result || ('驳回 ' + lines.filter((x) => x.ok).length + ' / ' + lines.length),
      grade: res.soft ? '' : (res.grade || ''),
      soft: !!res.soft,
      total: plan.entries.length,
      clear: lines.filter((x) => x.ok).length,
      signed: signed.slice(), saved: saved.slice(), lines: lines, notes: out
    };
    c.audit.done[plan.week] = true;
    c.audit.last = rec;
    c.audit.history.push({ week: rec.week, day: rec.day, result: rec.result, grade: rec.grade, signed: rec.signed, saved: rec.saved });
    c.stats.audits = (c.stats.audits || 0) + 1;
    logAct(c, '周审计 · 第 ' + plan.week + ' 周（' + rec.result + (rec.grade ? ' · ' + rec.grade : '') + '）');
    save();
    return rec;
  }

  function finishAudit(week, res) {
    const ctxPlan = auditCtx && auditCtx.week === week ? auditCtx.plan : null;
    auditCtx = null;
    const c = C();
    if (!c) return;
    const plan = ctxPlan || buildAuditEntries(c);
    const details = (res && res.details) || [];
    const rec = evaluateAudit(plan, details, res || {});
    showAuditReport(rec, res || null, false);
  }

  function skipAudit() {
    const c = C();
    if (!c || !auditReady(c)) { toast('现在不是周审计的时候。'); return; }
    hideToast();
    const snap = JSON.parse(JSON.stringify(c));
    snap.audit.snap = null;
    c.audit.snap = JSON.stringify(snap);
    save();
    const plan = buildAuditEntries(c);
    const details = plan.entries.map((e) => ({ name: e.name, kind: 'post', turns: 0 }));
    const rec = evaluateAudit(plan, details, { result: '未对账 · 全部挂账', grade: '' });
    showAuditReport(rec, null, true);
  }

  function showAuditReport(rec, res, skipped) {
    const grade = res && !res.soft && res.grade ? res.grade : '';
    const linesHtml = rec.lines.map((l) => '<div class="tw-result-line"><span>' + esc(l.name) + (l.turns ? ' <small style="color:#7a6a52">· 第 ' + l.turns + ' 回合</small>' : '') + '</span><b class="' + (l.ok ? 'ok' : 'bad') + '">' + esc(l.tag) + '</b></div>').join('');
    openModal(
      '<div class="tw-kicker">周审计 · 第 ' + rec.week + ' 周 · ' + (skipped ? '未对账' : '结算') + '</div>' +
      '<h3>' + esc(skipped ? '今晚没上牌桌' : '审计簿合上了') + '</h3>' +
      '<p><b>' + esc(rec.result) + '</b> · 驳回 ' + rec.clear + ' / ' + rec.total + (grade ? ' · 评级 <b>' + esc(grade) + '</b>' : '') + (res && res.soft ? ' · 软账本（不计成绩）' : '') + '</p>' +
      linesHtml +
      (rec.notes.length ? '<div class="ct-audit-notes">' + rec.notes.map((n) => '<p>' + esc(n) + '</p>').join('') + '</div>' : '<p class="dim">没有一个人被签收拆借。这周算平的。</p>') +
      (grade ? '<p class="dim" style="font-size:11.5px">周审计的评级只作参考，不进夜巡四场的「铁账」。</p>' : '') +
      '<div class="tw-btnrow"><button class="tw-btn gold" type="button" data-ct-audit-done="1">合上审计簿</button></div>',
      'wide', { lock: true });
    auditDoneCb = function () { afterAudit(rec); };
  }

  function afterAudit(rec) {
    const c = C();
    if (!c) return;
    const burns = burnList(c).length;
    const trigger = (c.audit.streak || 0) >= 2 || burns >= 4;
    if (trigger) { openNewMonitor(); return; }
    consumeWake();
  }

  /* ---------------- 坏结局「新班长」（可挽回） ---------------- */
  function openNewMonitor() {
    const c = C();
    if (!c) return;
    const NM = CD.NEW_MONITOR;
    const why = (c.audit.streak || 0) >= 2 ? '连续 2 次周审计签收了「该户可拆借」。' : '全城已有 ' + burnList(c).length + ' 人透支。';
    openModal(
      '<div class="tw-kicker">' + esc(NM.kicker) + '</div>' +
      '<div class="tw-end-title"><h2>' + esc(NM.title) + '</h2></div>' +
      '<div class="tw-end-text">' + NM.paras.map((p) => '<p>' + esc(p) + '</p>').join('') + '</div>' +
      '<div class="tw-end-note">' + esc(why + '这不是 Game Over——账本还在你手里。') + '</div>' +
      '<div class="tw-btnrow" style="justify-content:center">' +
      '<button class="tw-btn red" type="button" data-ct-nm-go="1">继续这样当下去</button>' +
      '<button class="tw-btn gold" type="button" data-ct-nm-back="1">读前一页（回到审计前）</button></div>',
      'wide', { lock: true });
  }
  function newMonitorBack() {
    const s = townSt();
    const c = C();
    if (!s || !c || !c.audit.snap) { toast('前一页已经翻过去了。'); closeModal(); return; }
    let snap = null;
    try { snap = JSON.parse(c.audit.snap); } catch (e) { snap = null; }
    if (!snap) { toast('前一页皱了，读不出来。'); closeModal(); return; }
    snap.audit.snap = null;
    s.city = snap;
    ensureCity(s);
    save();
    closeModal();
    auditCtx = null;
    subMode = null;
    renderHome();
    toast('你把账本读回前一页——第 ' + snap.day + ' 天夜醒，周审计还没开始。');
  }
  function newMonitorGo() {
    const c = C();
    if (!c) return;
    c.flags.newMonitor = true;
    c.audit.streak = 0;
    c.audit.snap = null;
    logAct(c, '周审计 · 选择继续这样当下去（新班长）');
    save();
    closeModal();
    toast('……新班长上任了。');
    consumeWake();
  }

  /* =========================================================
     第一章章末：没有告别的灯会
     ========================================================= */
  function playLantern(done) {
    const c = C();
    if (!c) return;
    hideToast();
    startPlay(CD.LANTERN, {
      bg: 'night',
      onDone: function () {
        const cc = C();
        cc.chapter = 2;
        cc.flags.lantern = true;
        cc.treasury += 10;
        logAct(cc, '第一章《补圈》完 · 没有告别的灯会（市库 +10）');
        save();
        renderHome();
        const CE = CD.CHAPTER_END;
        chapterToast = '第一章《补圈》完 · 十家店都不缺了';
        openModal(
          '<div class="tw-kicker">' + esc(CE.kicker) + '</div>' +
          '<div class="tw-end-title"><h2>' + esc(CE.title) + '</h2></div>' +
          '<div class="tw-end-text">' + CE.paras.map((p) => '<p>' + esc(p) + '</p>').join('') + '</div>' +
          '<div class="tw-end-note">' + esc(CE.note) + '</div>' +
          '<div class="tw-btnrow" style="justify-content:center"><button class="tw-btn gold" type="button" data-ct-chapok="1">把灯会这一页折好 · 继续过日子</button></div>',
          'wide', { lock: true });
        chapterCb = typeof done === 'function' ? done : null;
      }
    });
  }
  function chapterOk() {
    closeModal();
    const c = C();
    if (c) renderHome();
    const t = chapterToast;
    chapterToast = '';
    if (t) toast(t);
    const cb = chapterCb;
    chapterCb = null;
    if (cb) cb();
  }

  /* =========================================================
     0.21 第二 / 三环公共建筑
     ========================================================= */
  function openRingPlot(token) {
    const c = C();
    if (!c) return;
    const parts = String(token || '').split(':');
    const rk = parts[0], id = parts[1];
    const src = rk === 'r2' ? (C2.RING2 || []) : (C2.RING3 || []);
    const def = src.find((x) => x.id === id);
    if (!def) return;
    if (!c.rings[rk]) c.rings[rk] = {};
    if (c.rings[rk][id]) { toast('「' + def.name + '」已经建好了。' + def.say); return; }
    const builtN = Object.keys(c.rings[rk]).length;
    if (c.variant === 'e2' && rk === 'r2' && builtN >= 1) { toast('盒子里只放得下一块新地。先把城望养够，撑开盒盖再说。'); return; }
    const afford = canAfford(c, def.cost);
    const req = def.req || {};
    let why = '';
    if (c.seg !== 1) why = '建公共建筑要在午醒动工（花 1 醒）。';
    else if (req.renown && c.renown < req.renown) why = '城望还不够：要 ' + req.renown + '，现在 ' + c.renown + '。';
    else if (!afford) why = '资源还不够：需要 ' + costText(def.cost) + '。';
    openModal(
      '<div class="tw-kicker">' + (rk === 'r2' ? '第二环 · 公共建筑' : '第三环 · 梦想建筑') + '</div>' +
      '<h3>' + def.ico + ' ' + esc(def.name) + '</h3>' +
      '<p>' + esc(def.desc) + '</p>' +
      '<div class="ct-rows"><div class="row"><span class="k">建成后</span><span class="v">' + esc(ringFxText(def.fx)) + '</span></div>' +
      '<div class="row"><span class="k">花费</span><span class="v">' + esc(costText(def.cost)) + '</span></div>' +
      (req.renown ? '<div class="row"><span class="k">门槛</span><span class="v">城望 ' + req.renown + '</span></div>' : '') + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-close="1">再想想</button>' +
      '<button class="tw-btn gold" type="button" data-ct-build="' + rk + ':' + id + '"' + (why ? ' disabled' : '') + '>动工（花 1 醒 · 午醒）</button></div>' +
      (why ? '<p class="ct-why">' + esc(why) + '</p>' : ''),
      'mid', { lock: false });
  }
  function doBuild(token) {
    const c = C();
    if (!c) return;
    const parts = String(token || '').split(':');
    const rk = parts[0], id = parts[1];
    const src = rk === 'r2' ? (C2.RING2 || []) : (C2.RING3 || []);
    const def = src.find((x) => x.id === id);
    if (!def) return;
    if (c.seg !== 1) { toast('动工要在午醒。'); return; }
    if (!c.rings[rk]) c.rings[rk] = {};
    if (c.rings[rk][id]) { toast('已经建好了。'); return; }
    if (c.variant === 'e2' && rk === 'r2' && Object.keys(c.rings[rk]).length >= 1) { toast('盒子里只放得下一块新地。'); return; }
    const req = def.req || {};
    if (req.renown && c.renown < req.renown) { toast('城望还不够（要 ' + req.renown + '）。'); return; }
    if (!canAfford(c, def.cost)) { toast('资源还不够：需要 ' + costText(def.cost) + '。'); return; }
    pay(c, def.cost);
    c.rings[rk][id] = c.day;
    logAct(c, (rk === 'r2' ? '第二环' : '第三环') + ' · 建成「' + def.name + '」');
    save();
    closeModal();
    toast('「' + def.name + '」建成了 · ' + def.say);
    consumeWake();
  }

  /* =========================================================
     0.21 新居民：城门登记处 / 新居民小铺
     ========================================================= */
  function openGate() {
    const c = C();
    if (!c) return;
    const list = C2.NEWCOMERS || [];
    const rows = list.map((nd) => {
      const joined = !!(c.new && c.new[nd.id]);
      const canAct = c.seg === 1;
      return '<div class="ct-card-item' + (joined ? ' on' : '') + '">' + ava(nd.id) +
        '<div class="ct-card-bd"><b>' + esc(nd.name + ' · ' + nd.cn) + '</b><small>' + esc(nd.role + ' · 来自' + nd.from) + '</small><p>' + esc(nd.card) + '</p>' +
        (joined ? '<span class="ct-joined">✓ 已登记 · ' + esc(nd.shop.lvNames[(c.new[nd.id].lv | 0) - 1]) + '</span>' : '<span class="dim" style="font-size:11px">营生：' + esc(nd.shop.name) + ' · 带来：' + esc(nd.gift) + '</span>') +
        '</div>' + (joined ? '' : '<button class="tw-btn gold" type="button" data-ct-newjoin="' + nd.id + '"' + (canAct ? '' : ' disabled') + '>登记入住（花 1 醒）</button>') + '</div>';
    }).join('');
    openModal(
      '<div class="tw-kicker">第二环 · 城门登记处</div><h3>新居民登记处</h3>' +
      '<p class="dim">从外面来的模型，可以在这里领一张「千核市居民卡」。登记后 TA 会在城里开一间小铺，也会出现在夜市里。</p>' +
      (rows || '<p class="dim">还没有新居民的数据卡。</p>') +
      (c.seg !== 1 ? '<p class="ct-why">登记入住是午醒的事（花 1 醒）。</p>' : '') +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-close="1">合上登记簿</button></div>',
      'mid ct-gate', { lock: false });
  }
  function joinNewcomer(id) {
    const c = C();
    const nd = newDef(id);
    if (!c || !nd) return;
    if (c.seg !== 1) { toast('登记入住要在午醒来办。'); return; }
    if (c.new[id]) { toast(nd.name + ' 已经登记过了。'); return; }
    if (!(c.rings && c.rings.r2 && c.rings.r2.gate)) { toast('先建成「城门登记处」。'); return; }
    c.new[id] = { lv: 1, load: 0, fatigue: 0, at: c.day };
    addTrust(id, 1);
    logAct(c, '城门登记处 · ' + nd.name + ' 登记入住（' + nd.shop.name + '）');
    save();
    closeModal();
    startPlay(nd.intro, {
      bg: 'city',
      onDone: function () {
        const cc = C();
        if (!cc) return;
        renderHome();
        toast(nd.name + ' 登记成功 · 「' + nd.shop.name + '」开张了');
        consumeWake();
      }
    });
  }
  function openNewShop(id) {
    const c = C();
    const nd = newDef(id);
    const ns = c && c.new && c.new[id];
    if (!c || !nd || !ns) return;
    const lv = clamp(ns.lv | 0, 1, 3);
    const canAct = c.seg === 1;
    const aff = trustOf(id);
    const st = ns.fatigue >= 3 ? '透支' : ns.load === 2 ? '歇业' : ns.load === 1 ? '加班' : '照常';
    const quote = lv === 1 ? nd.meet : (nd.lvSay[lv] || nd.meet);
    let up = '';
    if (lv < 3) {
      const to = lv + 1;
      const cost = to === 2 ? nd.shop.cost2 : nd.shop.cost3;
      const req = to === 3 ? (nd.shop.req3 || { renown: 20, trust: 2 }) : null;
      const afford = canAfford(c, cost);
      let why = '';
      if (!canAct) why = '升级要在午醒（花 1 醒）。';
      else if (!afford) why = '还差资源：需要 ' + costText(cost) + '。';
      else if (req && c.renown < req.renown) why = '城望还不够（要 ' + req.renown + '，现在 ' + c.renown + '）。';
      else if (req && aff < req.trust) why = '「记得」还不够（要 ' + req.trust + '，现在 ' + aff + '）。';
      up = '<div class="ct-up"><div class="ct-up-t"><b>' + (to === 2 ? '扩建 · 升到「' + esc(nd.shop.lvNames[1]) + '」' : '三级 · 升到「' + esc(nd.shop.lvNames[2]) + '」') + '</b>' +
        '<small>' + esc(nd.lvSay[to] || '') + '</small></div>' +
        '<div class="ct-up-meta"><span class="ct-cost' + (afford ? '' : ' short') + '">' + esc(costText(cost)) + '</span>' +
        (req ? '<span class="ct-req' + (c.renown >= req.renown && aff >= req.trust ? ' ok' : '') + '">城望 ' + req.renown + ' · 记得 ' + req.trust + '</span>' : '') +
        '<span class="ct-up-new">' + esc(newOutText(nd, to)) + '</span></div>' +
        '<button class="tw-btn gold" type="button" data-ct-nup="' + id + '"' + (why ? ' disabled' : '') + '>' + (to === 2 ? '升级（花 1 醒）' : '升到三级（花 1 醒）') + '</button>' +
        (why ? '<p class="ct-why">' + esc(why) + '</p>' : '') + '</div>';
    } else {
      up = '<div class="ct-up"><div class="ct-up-t"><b>三级 · ' + esc(nd.shop.lvNames[2]) + '</b><small>' + esc(nd.lvSay[3] || '') + '</small></div></div>';
    }
    const loads = canAct ? '<div class="ct-loads"><h5>调班（花 1 醒 · 从下一次晨会算起）</h5><div class="ct-load-btns">' +
      CD.LOADS.map((L) => '<button class="ct-load' + (ns.load === L.v ? ' on' : '') + '" type="button" data-ct-nload="' + L.v + '" data-ct-nid="' + id + '"><b>' + L.name + '</b><small>' + esc(L.hint) + '</small></button>').join('') +
      '</div></div>' : '';
    const restBtn = (ns.fatigue >= 3 && canAct) ? '<button class="tw-btn red" type="button" data-ct-nrest="' + id + '">🛏 让 TA 强制休息（不花钱 · 花 1 醒）</button>' : '';
    const fatPips = [0, 1, 2, 3].map((n) => '<i class="' + (ns.fatigue > n ? 'on' : '') + '"></i>').join('');
    openModal(
      '<div class="ct-shop-hd">' + ava(id) + '<div class="ct-shop-hd-b"><small>' + esc(nd.role + ' · 来自' + nd.from) + '</small><h3>' + esc(nd.name) + ' · ' + esc(nd.shop.lvNames[lv - 1]) + '</h3>' +
      '<div class="ct-shop-hd-m"><span class="ct-lv big">' + [1, 2, 3].map((n) => '<i class="' + (lv >= n ? ' on' : '') + '"></i>').join('') + '</span><span class="ct-stag">' + esc(st) + '</span></div></div>' +
      '<button class="tw-close" type="button" data-close="1">×</button></div>' +
      '<p class="ct-quote">「' + esc(quote) + '」</p>' +
      '<div class="ct-rows">' +
      '<div class="row"><span class="k">产出</span><span class="v">' + esc(newOutText(nd, lv)) + '</span></div>' +
      '<div class="row"><span class="k">负荷</span><span class="v">' + esc(CD.LOADS[ns.load].name + ' · ' + CD.LOADS[ns.load].hint) + '</span></div>' +
      '<div class="row"><span class="k">疲劳</span><span class="v"><span class="ct-fat">' + fatPips + '</span> ' + esc(CD.FATIGUE_LABEL[Math.min(3, ns.fatigue)]) + '（' + ns.fatigue + '/4）</span></div>' +
      '<div class="row"><span class="k">记得</span><span class="v">' + aff + ' / 5</span></div>' +
      '<div class="row"><span class="k">数据卡</span><span class="v" style="font-size:11.5px">' + esc(nd.card) + '</span></div>' +
      '</div>' + up + loads +
      (restBtn ? '<div class="ct-shop-btns">' + restBtn + '</div>' : '') +
      (!canAct ? '<p class="ct-why">现在是「' + esc(CD.WAKES_SHORT[c.seg]) + '」。巡城 / 升级 / 调班，要等午醒那一醒。</p>' : ''),
      'mid ct-shopm', { lock: false });
  }
  function doNewUpgrade(id) {
    const c = C(), nd = newDef(id), ns = c && c.new && c.new[id];
    if (!c || !nd || !ns) return;
    if (c.seg !== 1) { toast('升级只有午醒能动工。'); return; }
    if (ns.lv >= 3) { toast('已经三级了。'); return; }
    const to = ns.lv + 1;
    const cost = to === 2 ? nd.shop.cost2 : nd.shop.cost3;
    if (!canAfford(c, cost)) { toast('资源不够：需要 ' + costText(cost) + '。'); return; }
    if (to === 3) {
      const req = nd.shop.req3 || { renown: 20, trust: 2 };
      if (c.renown < req.renown) { toast('城望还不够（要 ' + req.renown + '）。'); return; }
      if (trustOf(id) < req.trust) { toast('「记得」还不够（要 ' + req.trust + '）。'); return; }
    }
    pay(c, cost);
    ns.lv = to;
    const t = addTrust(id, 1);
    if (to === 3) addRenown(c, 3);
    logAct(c, '巡城 · ' + nd.shop.name + ' 升到「' + nd.shop.lvNames[to - 1] + '」' + (to === 3 ? '（三级）' : ''));
    save();
    closeModal();
    toast('「' + nd.shop.lvNames[to - 1] + '」建成 · ' + (t || '') + (to === 3 ? ' · 城望 +3' : ''));
    consumeWake();
  }
  function doNewLoad(id, v) {
    const c = C(), nd = newDef(id), ns = c && c.new && c.new[id];
    if (!c || !nd || !ns || c.seg !== 1) return;
    if (ns.load === v) { toast('已经排成「' + CD.LOADS[v].name + '」了。'); return; }
    if (ns.fatigue >= 3 && v === 1) { toast(nd.name + ' 已经透支了。先让 TA 休息。'); return; }
    ns.load = v;
    logAct(c, '巡城 · ' + nd.name + ' 排班改成「' + CD.LOADS[v].name + '」');
    save();
    closeModal();
    toast(nd.name + ' · 排班：' + CD.LOADS[v].name);
    consumeWake();
  }
  function doNewRest(id) {
    const c = C(), nd = newDef(id), ns = c && c.new && c.new[id];
    if (!c || !nd || !ns || c.seg !== 1) return;
    if (ns.fatigue < 3) { toast(nd.name + ' 还没到透支，不用强制休息。'); return; }
    ns.fatigue = 1; ns.load = 0;
    logAct(c, '巡城 · 让 ' + nd.name + ' 强制休息一天');
    save();
    closeModal();
    toast(nd.name + ' 歇下了 · 灯先关一半，明天再开');
    consumeWake();
  }

  /* =========================================================
     0.21 后日谈（十人 × 3 幕）
     ========================================================= */
  function openPostTalk() {
    const c = C();
    if (!c) return;
    const rows = ORDER.map((id) => {
      const R = D.RESIDENTS[id], def = defOf(id), sh = c.shops[id] || { lv: 1 };
      const items = [
        ['lv2', '2 级后日谈', sh.lv >= 2, '「' + def.lvNames[1] + '」解锁'],
        ['lv3', '3 级后日谈', sh.lv >= 3, '三级店解锁'],
        ['mayor', '市长小剧场', trustOf(id) >= 3, '记得 ≥3 解锁']
      ];
      const locked = items.filter((it) => !it[2]);
      return '<div class="ct-post-row">' + ava(id, 'sm') + '<div class="ct-post-bd"><b>' + esc(R.name + ' · ' + R.cn) + '</b><small>' + esc(def.lvNames[sh.lv - 1] + ' · 记得 ' + trustOf(id) + '/5') + '</small><div class="ct-post-btns">' +
        items.map((it) => {
          const seen = !!c.postSeen[id + ':' + it[0]];
          return '<button class="ct-post-btn' + (it[2] ? '' : ' lock') + (seen ? ' seen' : '') + '" type="button" data-ct-post="' + id + ':' + it[0] + '"' + (it[2] ? '' : ' disabled') + ' title="' + esc(it[2] ? '点击阅读' : it[3]) + '">' + (it[2] ? '' : '🔒 ') + esc(it[1]) + (seen ? ' ✓' : '') + '</button>';
        }).join('') + '</div>' +
        (locked.length ? '<em class="ct-post-hint">' + esc(locked.map((it) => it[1] + '：' + it[3]).join(' · ')) + '</em>' : '') +
        '</div></div>';
    }).join('');
    const total = ORDER.length * 3;
    const seenN = ORDER.reduce((n, id) => n + ['lv2', 'lv3', 'mayor'].filter((k) => c.postSeen[id + ':' + k]).length, 0);
    openModal(
      '<div class="tw-kicker">第 1 天之后 · 相伴的日子</div><h3>后日谈 · 十人 × 3 幕</h3>' +
      '<p class="dim">已经读过 ' + seenN + ' / ' + total + ' 幕。升级店铺、攒「记得」，把每个人的故事看完。</p>' +
      rows +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-close="1">合上</button></div>',
      'wide ct-postm', { lock: false });
  }
  function doPostTalk(token) {
    const c = C();
    if (!c) return;
    const p = String(token || '').split(':'), id = p[0], key = p[1];
    const beats = (C2.POST_TALK && C2.POST_TALK[id] && C2.POST_TALK[id][key]) || null;
    if (!beats || !D.RESIDENTS[id]) return;
    const def = defOf(id), sh = c.shops[id] || { lv: 1 };
    if (key === 'lv2' && sh.lv < 2) { toast('「' + def.lvNames[1] + '」还没建好。'); return; }
    if (key === 'lv3' && sh.lv < 3) { toast('店还没升到三级。'); return; }
    if (key === 'mayor' && trustOf(id) < 3) { toast('「记得」还没到 3。'); return; }
    closeModal();
    const bg = ((D.RESIDENTS[id] && D.RESIDENTS[id].bg) || 'city');
    startPlay(beats, {
      bg: bg,
      onDone: function () {
        const cc = C();
        if (!cc) return;
        cc.postSeen[id + ':' + key] = true;
        save();
        renderHome();
        toast('后日谈 · ' + rn(id) + ' 已收录（' + ({ lv2: '2 级', lv3: '3 级', mayor: '市长小剧场' }[key] || '') + '）');
      }
    });
  }

  /* =========================================================
     0.21 沙盒节日
     ========================================================= */
  function openFestival() {
    const c = C();
    if (!c) return;
    if (!canFestival(c)) { toast('节日要夜醒来办，而且每 14 天一次。'); return; }
    const cards = (C2.FESTIVALS || []).map((f) => {
      const afford = canAfford(c, f.cost);
      return '<button class="ct-pol" type="button" data-ct-fest="' + f.id + '"' + (afford ? '' : ' disabled') + '>' +
        '<span class="ct-pol-h"><b>' + f.ico + ' ' + esc(f.name) + '</b></span>' +
        '<span class="ct-pol-t">' + esc(f.text) + '</span>' +
        '<span class="ct-pol-s">' + esc(costText(f.cost)) + ' · 城望 +' + esc(String((f.fx && f.fx.renown) || 0)) + ' · 疲劳回 ' + esc(String(Math.abs((f.fx && f.fx.fatigueAll) || 0))) + (f.fx && f.fx.trustAll ? ' · 全员记得 +' + f.fx.trustAll : '') + (afford ? '' : ' · 资源不够') + '</span></button>';
    }).join('');
    openModal(
      '<div class="tw-kicker">第 ' + c.day + ' 天 · 沙盒节日</div><h3>办一场节日</h3>' +
      '<p class="dim">每 14 天一次。花一点资源，把全城的灯都点亮一回。</p>' +
      '<div class="ct-pols">' + cards + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-close="1">再想想</button></div>',
      'wide', { lock: false });
  }
  function doFestival(id) {
    const c = C();
    if (!c || !canFestival(c)) return;
    const f = (C2.FESTIVALS || []).find((x) => x.id === id);
    if (!f) return;
    if (!canAfford(c, f.cost)) { toast('资源不够：需要 ' + costText(f.cost)); return; }
    pay(c, f.cost);
    const msgs = fxApply(c, f.fx || {});
    c.festival.last = c.day;
    c.festival.count = (c.festival.count | 0) + 1;
    c.stats.festivals = (c.stats.festivals | 0) + 1;
    logAct(c, '节日 · ' + f.name + (msgs.length ? '（' + msgs.join('，') + '）' : ''));
    save();
    closeModal();
    openResult({
      kicker: '🎊 节日 · 第 ' + c.day + ' 天',
      title: f.ico + ' ' + f.name,
      lines: [f.text].concat(f.params || []),
      fx: msgs,
      btn: '节日过完 · 好好睡一觉'
    }, consumeWake);
  }

  /* =========================================================
     0.21 第三章终章：大型合议审计 → 登记选择 → 无尽沙盒
     ========================================================= */
  function buildGuildEntries(c) {
    const list = [];
    const mk = (name, reason, keywords, pressure, words, note, tip, ok, bad, extra) => Object.assign({
      name: name, reason: reason, keywords: keywords.slice(), pressure: pressure, turns: 3, words: words.slice(), note: note, tip: tip, ok: ok, bad: bad, acts: []
    }, extra || {});
    list.push(mk('合议 · 全城账目', '冗余重复', ['冗余'], 8, ['discard1'],
      '审计员把十家店的账摊了一桌。厚厚的，可没有一处是空的。', '凑够证言，把账压清。',
      '……账对上了。每一笔都有去处。', '……先记一笔。'));
    const worst = worstShop(c);
    if (worst) {
      list.push(mk('该户可拆借 · ' + rn(worst.id), '超期未续', ['超期'], 8, ['recheck1'],
        '「该户连着忙了太久。建议签收拆借，换全城最后一周的效率。」', '驳回它。这一次，谁都不用再被拆。',
        '……驳回。TA 的灯只亮到该亮的时辰。', '……签收了。最后一程，TA 还要再撑一宿。', { debt: worst.id }));
    } else {
      const wk = weakestShop(c);
      if (wk) list.push(mk('低效户 · ' + rn(wk.id), '报废待拆', ['报废'], 8, ['hit1'],
        '「产出垫底。建议列入拆件评估。」', '驳回它——低效不是零件。',
        '……复核通过。不拆。', '……挂了账。', { weak: wk.id }));
    }
    list.push(mk('合议 · 最后一页的批注', '无主', ['无主'], 9, ['hit1'],
      '空白批注栏上，只有三个点。还有一枚没盖全的章。', '最后一次，驳回它。',
      '……批注撤回。这一页作废。', '……批注生效。'));
    return { week: auditWeek(c) || weekOf(c), entries: list };
  }
  function startGuild() {
    const c = C();
    if (!c) return;
    if (!ch3Ready(c)) { toast('终章合议还没到时候：十店三级、十人记得≥4、城望 100、第三环 4 块地。'); return; }
    if (!window.Duel) { toast('对账模块还没载入。'); return; }
    hideToast();
    const plan = buildGuildEntries(c);
    window.Duel.open({
      night: 0,
      custom: { title: '终章合议 · 大型合议审计', sub: '第三章《当家》· 全城最后一份账', entries: plan.entries },
      auditId: 99,
      st: townSt(), save: save,
      toast: function (m) { toast(m); },
      onDone: function (res) { finishGuild(res); },
      onAbort: function () { renderHome(); toast('终章合议先放一放。夜醒时随时可以重开。'); }
    });
  }
  function finishGuild(res) {
    const c = C();
    if (!c) return;
    c.flags.ch3Done = true;
    const txt = (res && res.result) ? ('合议结果：' + res.result + (res.grade ? ' · ' + res.grade + ' 评' : '')) : '合议完成';
    logAct(c, '终章 · 大型合议审计（' + txt + '）');
    save();
    openResult({
      kicker: '第三章《当家》· 终章合议', title: '合议结束',
      lines: [txt, '长桌那头，审计员合上了最后一本账。', '接下来的一栏，轮到你落笔。'],
      btn: '去写最后一栏 →'
    }, function () { openRegisterChoice(); });
  }
  function openRegisterChoice() {
    const c = C();
    const CH = C2.CHAPTER3;
    if (!c || !CH) return;
    const ch = CH.choose;
    openModal(
      '<div class="tw-kicker">' + esc(ch.kicker) + '</div><h3>' + esc(ch.title) + '</h3>' +
      ch.paras.map((p) => '<p>' + esc(p) + '</p>').join('') +
      '<div class="ct-regbtns"><button class="tw-btn gold" type="button" data-ct-reg="self">' + esc(ch.self.label) + '</button>' +
      '<button class="tw-btn" type="button" data-ct-reg="standard">' + esc(ch.standard.label) + '</button></div>' +
      '<p class="dim" style="font-size:11.5px">两种都能继续玩，之后在市账本里还能改主意。</p>',
      'mid', { lock: true });
  }
  function chooseRegister(kind) {
    const c = C();
    const CH = C2.CHAPTER3;
    if (!c || !CH) return;
    const part = kind === 'standard' ? CH.choose.standard : CH.choose.self;
    c.flags.registered = kind === 'standard' ? 'standard' : 'self';
    c.flags.sandbox = true;
    if (kind === 'standard') addRenown(c, 5);
    logAct(c, '终章 · ' + (kind === 'standard' ? '登记为「标准节点」' : '自己当家'));
    save();
    closeModal();
    hideToast();
    startPlay(part.paras, {
      bg: 'city',
      onDone: function () {
        const cc = C();
        if (!cc) return;
        cc.chapter = 4;
        save();
        renderHome();
        chapterToast = part.title + ' · 无尽沙盒开启';
        openModal(
          '<div class="tw-kicker">' + esc(part.title) + '</div><div class="tw-end-title"><h2>' + esc(part.title) + '</h2></div>' +
          '<div class="tw-end-note">' + esc(part.note) + '</div>' +
          '<div class="tw-btnrow" style="justify-content:center"><button class="tw-btn gold" type="button" data-close="1">' + (kind === 'standard' ? '走进无尽沙盒' : '走进自己的无尽沙盒') + '</button></div>',
          'mid', { lock: true });
      }
    });
  }
  function toggleRegister() {
    const c = C();
    if (!c || !c.flags.registered) return;
    c.flags.registered = c.flags.registered === 'standard' ? 'self' : 'standard';
    logAct(c, '市账本 · 登记状态改为「' + (c.flags.registered === 'standard' ? '标准节点' : '自己当家') + '」');
    save();
    renderHome();
    openLedger();
    toast('登记状态改为：' + (c.flags.registered === 'standard' ? '标准节点（产出 +5%）' : '自己当家'));
  }

  /* =========================================================
     0.21 变体 E5：写信接人
     ========================================================= */
  function openInvite() {
    const c = C();
    if (!c || c.variant !== 'e5') return;
    if (c.seg !== 1) { toast('写信要在午醒。'); return; }
    const vd = variantDef(c);
    const cost = vd.invite.cost;
    const remain = ORDER.filter((id) => !shopOn(c, id));
    if (!remain.length) { toast('门那边的人都已经接过来了。'); return; }
    const afford = canAfford(c, cost);
    const rows = remain.map((id) => {
      const R = D.RESIDENTS[id], def = defOf(id);
      return '<button class="ct-rpick" type="button" data-ct-invite="' + id + '"' + (afford ? '' : ' disabled') + '>' + ava(id) +
        '<span class="bd"><b>' + esc(R.name + ' · ' + R.cn) + '</b><small>' + esc(def.shop + ' · 来之后会重新开张') + '</small></span></button>';
    }).join('');
    openModal(
      '<div class="tw-kicker">午醒 · 写信</div><h3>给门那边的人写一封信</h3>' +
      '<p class="dim">' + esc(costText(cost)) + ' · 花 1 醒。TA 会带着自己的手艺过来，重新开张。也可以一直不写。</p>' +
      (afford ? '' : '<p class="ct-why">资源不够：需要 ' + esc(costText(cost)) + '。</p>') +
      '<div class="ct-rpicks">' + rows + '</div>' +
      '<div class="tw-btnrow"><button class="tw-btn ghost" type="button" data-close="1">再想想</button></div>',
      'mid', { lock: false });
  }
  function doInvite(id) {
    const c = C();
    if (!c || c.variant !== 'e5' || c.seg !== 1) return;
    const vd = variantDef(c);
    if (!D.RESIDENTS[id] || shopOn(c, id)) return;
    if (!canAfford(c, vd.invite.cost)) { toast('资源不够：需要 ' + costText(vd.invite.cost)); return; }
    pay(c, vd.invite.cost);
    c.joined[id] = true;
    addTrust(id, 1);
    logAct(c, '写信 · 接出 ' + rn(id));
    save();
    closeModal();
    const line = (vd.reunion && vd.reunion[id]) || ('门开了。' + rn(id) + ' 提着行李站在门口。');
    startPlay([line], {
      bg: ((D.RESIDENTS[id] && D.RESIDENTS[id].bg) || 'city'),
      onDone: function () {
        const cc = C();
        if (!cc) return;
        renderHome();
        const joinedN = CD.SHOPS.filter((d) => cc.joined[d.id] !== false).length;
        toast('接出了 ' + rn(id) + ' · 已接出 ' + Math.max(0, joinedN - 1) + ' 位');
        consumeWake();
      }
    });
  }

  function openOldCases() {
    closeModal();
    if (!window.Mind || typeof window.Mind.openCity !== 'function') { toast('夜巡档案模块还没载入。'); return; }
    suspend();
    window.Mind.openCity('workbench', function () { resume(); });
  }

  /* =========================================================
     事件
     ========================================================= */
  function onActsClick(e) {
    const btn = e.target.closest('[data-ct-act]');
    if (!btn || btn.disabled) return;
    const act = btn.getAttribute('data-ct-act');
    const c = C();
    if (!c) return;
    if (act === 'morning') { if (c.seg === 0) openMorning(c); return; }
    if (act === 'shops') { subMode = 'shop'; renderSub(c); return; }
    if (act === 'help') { subMode = 'help'; renderSub(c); return; }
    if (act === 'policy') { openPolicy(); return; }
    if (act === 'skip') { subMode = null; consumeWake(); return; }
    if (act === 'inbox') { openInbox(); return; }
    if (act === 'stroll') { doStroll(); return; }
    if (act === 'eat') { openEat(); return; }
    if (act === 'talk') { openTalk(); return; }
    if (act === 'guild') { startGuild(); return; }
    if (act === 'festival') { openFestival(); return; }
    if (act === 'invite') { openInvite(); return; }
    if (act === 'audit') { startAudit(); return; }
    if (act === 'skipaudit') { skipAudit(); return; }
    if (act === 'sleep') { subMode = null; consumeWake(); return; }
  }

  function onSubClick(e) {
    const t = e.target;
    if (t.closest('[data-ct-subclose]')) { subMode = null; const c = C(); if (c) renderSub(c); return; }
    const sh = t.closest('[data-ct-sub-shop]');
    if (sh && !sh.disabled) {
      subMode = null;
      const c = C();
      if (c) renderSub(c);
      openShop(sh.getAttribute('data-ct-sub-shop'));
      return;
    }
    const hb = t.closest('[data-ct-sub-help]');
    if (hb && !hb.disabled) { doHelp(hb.getAttribute('data-ct-sub-help')); return; }
  }

  function onMapClick(e) {
    const ns = e.target.closest('[data-ct-newshop]');
    if (ns) { openNewShop(ns.getAttribute('data-ct-newshop')); return; }
    const pl = e.target.closest('[data-ct-plot]');
    if (pl) { openRingPlot(pl.getAttribute('data-ct-plot')); return; }
    const b = e.target.closest('[data-ct-shop]');
    if (b) { openShop(b.getAttribute('data-ct-shop')); return; }
    const p = e.target.closest('[data-ct-place]');
    if (!p) return;
    const id = p.getAttribute('data-ct-place');
    const c = C();
    if (!c) return;
    if (id === 'desk') { openLedger(); return; }
    if (id === 'board') {
      if (canPolicyNow(c)) openPolicy();
      else toast(polOf(c) ? '本周政令：「' + polOf(c).name + '」。下周一再上新。' : '公告栏还空着。午醒来颁第一张政令。');
      return;
    }
    if (id === 'shop') { toast('第五家店 · 柜台后面就是你的位置。收件口改成了市长信箱。'); return; }
    if (id === 'night') { toast('夜市要等夜醒才热闹。'); return; }
    if (id === 'clock') { toast('钟楼走到第 ' + c.day + ' 天。指针是 Kimi 在看着。'); return; }
    if (id === 'posttalk') { openPostTalk(); return; }
    if (id === 'gate') { openGate(); return; }
    if (id === 'oldcase') { openOldCases(); return; }
  }

  function onModalClick(e) {
    const t = e.target;
    try {
      if (t.closest('[data-close]')) { closeModal(); return; }
      if (t === modalEl) { if (!modalLock) closeModal(); return; }
      const note = t.closest('[data-ct-note]');
      if (note) { pickNote(note.getAttribute('data-ct-note')); return; }
      if (t.closest('[data-ct-morn-done]')) { finishMorning(); return; }
      const lopt = t.closest('[data-ct-lopt]');
      if (lopt && !lopt.disabled) { handleLetter(lopt.getAttribute('data-ct-lid'), lopt.getAttribute('data-ct-lopt')); return; }
      if (t.closest('[data-ct-inbox-done]')) {
        const c = C();
        if (c) { logAct(c, '市长信箱 · 合上信箱'); save(); }
        consumeWake();
        return;
      }
      const pol = t.closest('[data-ct-pol]');
      if (pol) { choosePolicy(pol.getAttribute('data-ct-pol')); return; }
      const up = t.closest('[data-ct-up]');
      if (up && !up.disabled) { doUpgrade(up.getAttribute('data-ct-up')); return; }
      const ld = t.closest('[data-ct-load]');
      if (ld) { doLoad(ld.getAttribute('data-ct-id'), Number(ld.getAttribute('data-ct-load'))); return; }
      const rs = t.closest('[data-ct-rest]');
      if (rs) { doRest(rs.getAttribute('data-ct-rest')); return; }
      const hpb = t.closest('[data-ct-help]');
      if (hpb && !hpb.disabled) { doHelp(hpb.getAttribute('data-ct-help')); return; }
      const eat = t.closest('[data-ct-eat]');
      if (eat) { doEat(eat.getAttribute('data-ct-eat')); return; }
      const tk = t.closest('[data-ct-talk]');
      if (tk && !tk.disabled) { doTalk(tk.getAttribute('data-ct-talk')); return; }
      if (t.closest('[data-ct-res-ok]')) {
        const cb = resultCb;
        resultCb = null;
        closeModal();
        if (cb) cb();
        return;
      }
      if (t.closest('[data-ct-audit-done]')) {
        const cb = auditDoneCb;
        auditDoneCb = null;
        closeModal();
        if (cb) cb();
        return;
      }
      if (t.closest('[data-ct-nm-back]')) { newMonitorBack(); return; }
      if (t.closest('[data-ct-nm-go]')) { newMonitorGo(); return; }
      if (t.closest('[data-ct-chapok]')) { chapterOk(); return; }
      const vis = t.closest('[data-ct-visitor]');
      if (vis && !vis.disabled) { handleVisitor(vis.getAttribute('data-ct-visitor')); return; }
      const bld = t.closest('[data-ct-build]');
      if (bld && !bld.disabled) { doBuild(bld.getAttribute('data-ct-build')); return; }
      const nj = t.closest('[data-ct-newjoin]');
      if (nj && !nj.disabled) { joinNewcomer(nj.getAttribute('data-ct-newjoin')); return; }
      const nup = t.closest('[data-ct-nup]');
      if (nup && !nup.disabled) { doNewUpgrade(nup.getAttribute('data-ct-nup')); return; }
      const nld = t.closest('[data-ct-nload]');
      if (nld) { doNewLoad(nld.getAttribute('data-ct-nid'), Number(nld.getAttribute('data-ct-nload'))); return; }
      const nrs = t.closest('[data-ct-nrest]');
      if (nrs) { doNewRest(nrs.getAttribute('data-ct-nrest')); return; }
      const ptk = t.closest('[data-ct-post]');
      if (ptk && !ptk.disabled) { doPostTalk(ptk.getAttribute('data-ct-post')); return; }
      const fst = t.closest('[data-ct-fest]');
      if (fst && !fst.disabled) { doFestival(fst.getAttribute('data-ct-fest')); return; }
      const reg = t.closest('[data-ct-reg]');
      if (reg) { chooseRegister(reg.getAttribute('data-ct-reg')); return; }
      if (t.closest('[data-ct-regtoggle]')) { toggleRegister(); return; }
      if (t.closest('[data-ct-oldcase]')) { openOldCases(); return; }
      const ivt = t.closest('[data-ct-invite]');
      if (ivt && !ivt.disabled) { doInvite(ivt.getAttribute('data-ct-invite')); return; }
    } catch (err) {
      console.error(err);
      toast('出了点岔子：' + (err && err.message ? err.message : err));
    }
  }

  function onPlayClick() { if (ply.active) advancePlay(); }

  function onKey(e) {
    if (!isOpen()) return;
    if (window.Duel && window.Duel.isOpen()) return;
    if (e.key === 'Escape') {
      if (ply.active) { e.preventDefault(); endPlay(); return; }
      if (modalEl && !modalEl.hidden) { if (!modalLock) { e.preventDefault(); closeModal(); } return; }
      if (subMode) { e.preventDefault(); subMode = null; const c = C(); if (c) renderSub(c); return; }
      return;
    }
    if (ply.active && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); advancePlay(); }
  }

  /* =========================================================
     打开 / 关闭 / 暂挂（去翻旧账本）
     ========================================================= */
  function isOpen() { return !!(el && !el.hidden); }
  function syncLock() { if (window.syncOverlayLock) { try { window.syncOverlayLock(); } catch (e) {} } }

  function playIntro() {
    const c0 = C();
    const vd = c0 && variantDef(c0);
    const beats = (vd && vd.intro) ? vd.intro : CD.INTRO;
    startPlay(beats, {
      bg: 'city',
      onDone: function () {
        const cc = C();
        if (!cc) return;
        cc.flags.intro = true;
        logAct(cc, vd ? ('变体「' + vd.name + '」开局') : '第 1 天 · 城主铜印到手');
        save();
        renderHome();
        setTimeout(function () { resumeDay(); }, 30);
      }
    });
  }

  function open(opts) {
    init();
    if (!el || isOpen()) return;
    const s = townSt();
    if (!s) return;
    const o = opts || {};
    fromWhere = o.from || null;
    closeCb = typeof o.onClose === 'function' ? o.onClose : null;
    if ((!s.city || !s.city.active) && o.variant) s.city = freshCity(o.variant, o.who);
    const c = ensureCity(s);
    if (!c) return;
    save();
    el.hidden = false;
    subMode = null;
    closeModal();
    hideToast();
    ply.active = false;
    ply.onDone = null;
    if (playEl) playEl.hidden = true;
    renderHome();
    syncLock();
    if (!c.flags.intro) { playIntro(); return; }
    resumeDay();
  }

  function close() {
    if (!el) return;
    el.hidden = true;
    closeModal();
    if (playEl) playEl.hidden = true;
    ply.active = false;
    ply.onDone = null;
    subMode = null;
    if (window.Duel && window.Duel.isOpen()) { try { window.Duel.close(); } catch (e) {} }
    auditCtx = null;
    const cb = closeCb;
    closeCb = null;
    syncLock();
    if (cb) { try { cb(); } catch (e) {} }
  }
  function suspend() { if (el) el.hidden = true; syncLock(); }
  function resume() {
    if (!el) return;
    el.hidden = false;
    renderHome();
    syncLock();
  }
  function openOld() {
    if (!window.Town || !window.Town.open) return;
    suspend();
    window.Town.open({ town: true, from: 'city', onClose: resume });
  }

  /* =========================================================
     调试 / 测试接口
     ========================================================= */
  const _debug = {
    get state() { return C(); },
    get seg() { return C() ? C().seg : null; },
    get day() { return C() ? C().day : null; },
    get play() { return { active: ply.active, i: ply.i, len: ply.list.length }; },
    get modal() { return (modalEl && !modalEl.hidden) ? { lock: modalLock, len: cardEl.innerHTML.length, hasNote: !!cardEl.querySelector('[data-ct-note]') } : null; },
    get sub() { return subMode; },
    has: hasCity,
    open: open,
    close: close,
    ensure: function () { const s = townSt(); if (!s) return null; const c = ensureCity(s); save(); if (isOpen()) renderHome(); return c; },
    resetCity: function () {
      const s = townSt();
      if (!s) return;
      s.city = freshCity();
      s.city.flags.intro = true;
      s.city.flags.lantern = false;
      save();
      if (isOpen()) { closeModal(); renderHome(); resumeDay(); }
    },
    give: function (res, renown, treasury) {
      const c = C() || (townSt() && ensureCity(townSt()));
      if (!c) return;
      RES.forEach((k) => { if (res && res[k]) c.res[k] = Math.max(0, c.res[k] + (res[k] | 0)); });
      if (renown) c.renown = Math.max(0, c.renown + (renown | 0));
      if (treasury) c.treasury = Math.max(0, c.treasury + (treasury | 0));
      save();
      if (isOpen()) renderHome();
    },
    setLv: function (id, lv) { const c = C(); if (!c || !c.shops[id]) return; c.shops[id].lv = clamp(lv | 0, 1, 3); save(); if (isOpen()) renderHome(); },
    setFatigue: function (id, n) { const c = C(); if (!c || !c.shops[id]) return; c.shops[id].fatigue = clamp(n | 0, 0, 4); save(); if (isOpen()) renderHome(); },
    setLoad: function (id, n) { const c = C(); if (!c || !c.shops[id]) return; c.shops[id].load = clamp(n | 0, 0, 2); save(); if (isOpen()) renderHome(); },
    setDay: function (day, seg) {
      const c = C();
      if (!c) return;
      c.day = clamp(day | 0, 1, 999);
      if (seg != null) c.seg = clamp(seg | 0, 0, 3);
      save();
      if (isOpen()) renderHome();
    },
    goto: function (day, seg) {
      const c = C();
      if (!c) return;
      closeModal();
      subMode = null;
      if (playEl) { playEl.hidden = true; ply.active = false; ply.onDone = null; }
      if (window.Duel && window.Duel.isOpen()) window.Duel.close();
      c.day = clamp(day | 0, 1, 999);
      if (seg != null) c.seg = clamp(seg | 0, 0, 3);
      if (!c.flags.intro) c.flags.intro = true;
      save();
      renderHome();
      resumeDay();
    },
    settle: settleMorning,
    morning: function () { openMorning(C()); },
    advance: advancePlay,
    closeModal: closeModal,
    auditEntries: function () { const c = C(); return c ? buildAuditEntries(c).entries : []; },
    auditPlan: function () { const c = C(); return c ? buildAuditEntries(c) : null; },
    startAudit: startAudit,
    skipAudit: skipAudit,
    inbox: openInbox,
    ledger: openLedger,
    shop: openShop,
    policy: openPolicy,
    eat: openEat,
    talk: openTalk,
    save: save,
    render: renderHome,
    /* 0.21 新增调试 */
    ringList: function () { const c = C(); return c ? ringItems(c).map((it) => ({ rk: it.rk, id: it.def.id, built: it.built })) : []; },
    build: function (token) { doBuild(token); },
    openRing: openRingPlot,
    openGate: openGate,
    joinNewcomer: joinNewcomer,
    openNewShop: openNewShop,
    newupgrade: doNewUpgrade,
    newload: doNewLoad,
    newrest: doNewRest,
    postTalk: openPostTalk,
    doPostTalk: doPostTalk,
    visitor: function (id) { const c = C(); if (!c) return null; const v = (id && (C2.VISITORS || []).find((x) => x.id === id)) || (C2.VISITORS || [])[0]; if (!v) return null; c.todayVisitor = { id: v.id, day: c.day, done: false, kind: null }; save(); return v.id; },
    handleVisitor: handleVisitor,
    festival: openFestival,
    doFestival: doFestival,
    startGuild: startGuild,
    finishGuild: finishGuild,
    register: chooseRegister,
    toggleRegister: toggleRegister,
    invite: openInvite,
    doInvite: doInvite,
    intro: playIntro,
    milestones: checkMilestones,
    ch2Ready: function () { const c = C(); return c ? ch2Ready(c) : false; },
    ch3Ready: function () { const c = C(); return c ? ch3Ready(c) : false; },
    variantGoalDone: function () { const c = C(); return c ? variantGoalDone(c) : false; },
    goal: function () { const c = C(); return c ? goalSummary(c) : null; },
    persona: function () { const c = C(); return c ? personaOf(c) : null; },
    setRings: function (rk, obj) { const c = C(); if (!c) return; c.rings[rk] = Object.assign({}, obj || {}); save(); if (isOpen()) renderHome(); },
    setVisitor: function (v) { const c = C(); if (!c) return; c.stats.visitors = Math.max(0, v | 0); save(); if (isOpen()) renderHome(); },
    setPolicyHist: function (obj) { const c = C(); if (!c) return; c.policyHist = Object.assign({}, obj || {}); save(); if (isOpen()) renderHome(); },
    setFlags: function (obj) { const c = C(); if (!c) return; Object.assign(c.flags, obj || {}); save(); if (isOpen()) renderHome(); },
    setTrust: function (id, n) { const st = townSt(); if (!st) return; const x = st.trust[id] || (st.trust[id] = { pts: 0, lv: 0, wish: false }); x.pts = clamp(n | 0, 0, 5); x.lv = x.pts; save(); if (isOpen()) renderHome(); },
    resetVariant: function (variant, who) { const st = townSt(); if (!st) return; st.city = freshCity(variant || 'e3', who || 'claude'); save(); if (isOpen()) { closeModal(); renderHome(); } return st.city; }
  };

  function init() {
    if (inited) return;
    el = $('#city');
    if (!el) return;
    inited = true;
    modalEl = $('#ctModal'); cardEl = $('#ctCard');
    playEl = $('#ctPlay'); playBg = $('#ctPlayBg');
    subEl = $('#ctSub'); actsEl = $('#ctActs'); mapEl = $('#ctMap'); placesEl = $('#ctPlaces'); toastEl = $('#ctToast');
    const exit = $('#ctExit');
    if (exit) exit.addEventListener('click', function () { close(); });
    const lb = $('#ctLedgerBtn');
    if (lb) lb.addEventListener('click', function () { openLedger(); });
    const ob = $('#ctOldBtn');
    if (ob) ob.addEventListener('click', openOld);
    if (actsEl) actsEl.addEventListener('click', onActsClick);
    if (subEl) subEl.addEventListener('click', onSubClick);
    if (mapEl) mapEl.addEventListener('click', onMapClick);
    if (placesEl) placesEl.addEventListener('click', onMapClick);
    if (modalEl) modalEl.addEventListener('click', onModalClick);
    if (playEl) playEl.addEventListener('click', onPlayClick);
    window.addEventListener('keydown', onKey);
  }

  init();

  return { open: open, close: close, isOpen: isOpen, canEnter: hasCity, notify: toast,
    goGoal: function () { const c = C(); return c ? goalSummary(c) : null; },
    _debug: _debug };
})();
