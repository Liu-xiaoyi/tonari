/* =========================================================
   AI 卡册 · 协作卡包存档（ai-wb-packs-v1）
   - 卡包 = 2–4 位角色组成的「班组」，用来做多模型协作（接力）
   - 只存角色 id 与名字；立绘/CDP 封面永远实时取 CardCover
   - 纯数据层，不碰 DOM；供 packui.js（卡册侧）与 workbench.js 使用
   ========================================================= */
window.Packs = (function () {
  'use strict';

  const KEY = 'ai-wb-packs-v1';
  const MAX = 4;
  const MIN = 2;
  const CHARS = window.CHARACTERS || [];
  const validId = (id) => CHARS.some((c) => c.id === id);
  const uid = () => 'pk' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function cleanChars(arr) {
    const out = [];
    (Array.isArray(arr) ? arr : []).forEach((id) => {
      if (typeof id === 'string' && validId(id) && out.indexOf(id) < 0 && out.length < MAX) out.push(id);
    });
    return out;
  }
  function cleanName(name) {
    return String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 28);
  }
  function autoName(chars) {
    const names = chars.map((id) => { const c = CHARS.find((x) => x.id === id); return c ? c.name : id; });
    return cleanName(names.join(' × ')) || '协作卡包';
  }

  let db = { v: 1, packs: [], last: '' };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object' && Array.isArray(o.packs)) {
        const seen = {};
        o.packs.forEach((p) => {
          if (!p || typeof p !== 'object') return;
          const id = String(p.id || uid());
          if (seen[id]) return;
          const chars = cleanChars(p.chars);
          if (chars.length < 1) return;
          seen[id] = 1;
          db.packs.push({
            id: id,
            name: cleanName(p.name) || autoName(chars),
            chars: chars,
            at: Number(p.at) || Date.now()
          });
        });
        db.last = String(o.last || '');
      }
    }
  } catch (e) { /* 忽略损坏存档 */ }

  const subs = [];
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e) { return false; }
  }
  function emit() { subs.forEach((fn) => { try { fn(); } catch (e) {} }); }

  function list() {
    return db.packs.slice().sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  }
  function get(id) {
    const p = db.packs.find((x) => x.id === id);
    if (!p) return null;
    return { id: p.id, name: p.name, chars: p.chars.slice(), at: p.at };
  }
  /* 新建：至少 2 位、最多 4 位；名字留空时自动用「A × B × …」 */
  function create(name, chars) {
    const cs = cleanChars(chars);
    if (cs.length < MIN) return null;
    const pack = { id: uid(), name: cleanName(name) || autoName(cs), chars: cs, at: Date.now() };
    db.packs.push(pack);
    if (!persist()) { db.packs.pop(); return null; }
    emit();
    return get(pack.id);
  }
  function rename(id, name) {
    const p = db.packs.find((x) => x.id === id);
    if (!p) return false;
    const n = cleanName(name);
    if (!n) return false;
    p.name = n;
    persist();
    emit();
    return true;
  }
  function remove(id) {
    const i = db.packs.findIndex((x) => x.id === id);
    if (i < 0) return false;
    db.packs.splice(i, 1);
    if (db.last === id) db.last = '';
    persist();
    emit();
    return true;
  }
  function last() {
    const p = db.packs.find((x) => x.id === db.last);
    return p ? get(p.id) : null;
  }
  function setLast(id) {
    if (!db.packs.some((x) => x.id === id)) return false;
    db.last = id;
    persist();
    return true;
  }

  return {
    MAX: MAX,
    MIN: MIN,
    KEY: KEY,
    list: list,
    get: get,
    create: create,
    rename: rename,
    remove: remove,
    last: last,
    setLast: setLast,
    autoName: autoName,
    validId: validId,
    onChange: function (fn) { if (typeof fn === 'function') subs.push(fn); },
    _debug: function () { return JSON.parse(JSON.stringify(db)); }
  };
})();
