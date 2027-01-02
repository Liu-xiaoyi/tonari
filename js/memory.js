/* =========================================================
   AI 工作台 · 0.28 跨会话长期记忆（window.WBMemory）
   - 存在 localStorage（按档案隔离：profile.js 会给 key 加 p:<id>: 前缀）
   - Agent 用 memory 工具 add / list / search / forget / clear
   - 每次构建系统提示时，把最近的若干条自动带进【长期记忆】小节
   - 设置 → 智能体 里可以查看条数 / 清空
   ========================================================= */
window.WBMemory = (function () {
  'use strict';
  const KEY = 'ai-wb-memory-v1';
  const MAX_ITEMS = 200;
  const MAX_TEXT = 400;

  function load() {
    let arr = [];
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (raw && Array.isArray(raw.items)) arr = raw.items;
      else if (Array.isArray(raw)) arr = raw;
    } catch (e) { arr = []; }
    return arr.filter(function (x) { return x && typeof x.text === 'string' && x.text.trim(); });
  }
  function save(arr) {
    const cut = arr.slice(-MAX_ITEMS);
    try { localStorage.setItem(KEY, JSON.stringify({ v: 1, items: cut })); return true; } catch (e) { return false; }
  }
  function newId() {
    return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function add(text, tag) {
    text = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    if (!text) return { ok: false, error: '记忆内容不能为空' };
    const arr = load();
    /* 去重：内容完全相同的不重复记，只更新时间 */
    const same = arr.filter(function (x) { return x.text === text; })[0];
    if (same) {
      same.t = Date.now();
      if (tag) same.tag = String(tag).slice(0, 16);
      save(arr);
      return { ok: true, id: same.id, dup: true, count: arr.length, text: same.text };
    }
    const it = { id: newId(), t: Date.now(), text: text, tag: String(tag || '').slice(0, 16) };
    arr.push(it);
    if (!save(arr)) return { ok: false, error: '本地存储写满，保存记忆失败（可以先清掉一些旧记忆或旧对话）' };
    return { ok: true, id: it.id, count: Math.min(arr.length, MAX_ITEMS), text: it.text };
  }
  function list(n) {
    const arr = load();
    const lim = Math.max(1, Math.min(MAX_ITEMS, Number(n) || 20));
    return arr.slice(-lim).reverse();
  }
  function search(q, n) {
    const s = String(q || '').toLowerCase().trim();
    if (!s) return [];
    const lim = Math.max(1, Math.min(MAX_ITEMS, Number(n) || 20));
    return load().filter(function (x) { return (x.text + ' ' + (x.tag || '')).toLowerCase().indexOf(s) >= 0; }).slice(-lim).reverse();
  }
  function forget(id) {
    const arr = load();
    const out = arr.filter(function (x) { return x.id !== String(id || ''); });
    if (out.length === arr.length) return { ok: false, error: '找不到这条记忆：' + id };
    save(out);
    return { ok: true, count: out.length };
  }
  function clear() {
    const n = load().length;
    try { localStorage.removeItem(KEY); } catch (e) {}
    return { ok: true, removed: n };
  }
  function count() { return load().length; }
  /* 系统提示用：最新的在前，限制总字数（默认 1400） */
  function promptText(maxChars) {
    const lim = Math.max(200, Math.min(6000, Number(maxChars) || 1400));
    const arr = load().slice().reverse();
    if (!arr.length) return '';
    let out = '';
    for (let i = 0; i < arr.length; i++) {
      const it = arr[i];
      const d = new Date(it.t || 0);
      const p = function (x) { return String(x).padStart(2, '0'); };
      const line = '- [' + (d.getMonth() + 1) + '-' + p(d.getDate()) + (it.tag ? ' · ' + it.tag : '') + '] ' + it.text + '  (id ' + it.id + ')';
      if (out.length + line.length + 1 > lim) break;
      out += (out ? '\n' : '') + line;
    }
    return out;
  }
  return { add: add, list: list, search: search, forget: forget, clear: clear, count: count, promptText: promptText, _debug: { load: load } };
})();
