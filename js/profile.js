/* =========================================================
   档案（Profile）· 0.19
   - 在其它脚本之前加载：把 window.localStorage 包成「按档案加前缀」的代理
       · 默认档案（id=default）不加前缀 → 老的存档 / 对话 / 设置 / API Key 全部原样可见
       · 新档案的键统一存成  p:<id>:<原键名>  → 对话、设置、密钥、虚拟工作区、插件、MCP 配置完全隔离
   - 档案元数据存原始 localStorage 的 __wb_profiles_v1（不被代理，不参与导出）
   - 切换档案 = 写入 active 后刷新页面；导出 / 导入为 JSON（含 API Key 明文，UI 有警告）
   - 设置中心「👤 档案」页由本模块提供（paneHtml / onPaneClick）
   ========================================================= */
(function () {
  'use strict';

  var META_KEY = '__wb_profiles_v1';
  var raw = null;
  try { raw = window.localStorage; } catch (e) { raw = null; }

  function readMeta() {
    var m = null;
    try { m = JSON.parse(raw.getItem(META_KEY) || 'null'); } catch (e) { m = null; }
    if (!m || typeof m !== 'object' || !Array.isArray(m.list)) m = { v: 1, active: 'default', list: [] };
    m.list = m.list.filter(function (x) { return x && typeof x.id === 'string' && /^[a-z0-9_-]+$/.test(x.id); });
    if (!m.list.some(function (x) { return x.id === 'default'; })) m.list.unshift({ id: 'default', name: '默认档案' });
    m.list.forEach(function (x) { x.name = String(x.name || x.id).slice(0, 24); });
    if (!m.list.some(function (x) { return x.id === m.active; })) m.active = 'default';
    return m;
  }
  function writeMeta(m) { try { raw.setItem(META_KEY, JSON.stringify({ v: 1, active: m.active, list: m.list })); } catch (e) {} }

  var meta = raw ? readMeta() : { v: 1, active: 'default', list: [{ id: 'default', name: '默认档案' }] };
  var activeId = meta.active || 'default';
  var prefix = activeId === 'default' ? '' : ('p:' + activeId + ':');

  function rawKeys() {
    var a = [];
    try { for (var i = 0; i < raw.length; i++) { var k = raw.key(i); if (k) a.push(k); } } catch (e) {}
    return a;
  }
  function isPrefixed(k) { return /^p:[a-z0-9_-]+:/.test(k); }
  function prefOf(id) { return id === 'default' ? '' : ('p:' + id + ':'); }
  function keysFor(id) {
    var pf = prefOf(id), out = [];
    rawKeys().forEach(function (k) {
      if (k === META_KEY) return;
      if (!pf) { if (!isPrefixed(k)) out.push(k); }
      else if (k.indexOf(pf) === 0) out.push(k.slice(pf.length));
    });
    return out;
  }
  function statsFor(id) {
    var n = 0, bytes = 0;
    keysFor(id).forEach(function (k) {
      var v = raw.getItem(prefOf(id) + k) || '';
      n++; bytes += k.length + v.length;
    });
    return { n: n, bytes: bytes };
  }

  /* ---------- Storage 代理：所有 原键名 自动加上当前档案前缀 ---------- */
  var proxy = {
    getItem: function (k) { return raw ? raw.getItem(prefix + String(k)) : null; },
    setItem: function (k, v) { if (raw) raw.setItem(prefix + String(k), String(v)); },
    removeItem: function (k) { if (raw) raw.removeItem(prefix + String(k)); },
    clear: function () { if (!raw) return; keysFor(activeId).forEach(function (k) { raw.removeItem(prefix + k); }); },
    key: function (i) { var ks = keysFor(activeId); return i >= 0 && i < ks.length ? ks[i] : null; }
  };
  Object.defineProperty(proxy, 'length', { get: function () { return keysFor(activeId).length; }, enumerable: false });

  var wrapped = false;
  try {
    Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, get: function () { return proxy; } });
    wrapped = (window.localStorage === proxy);
  } catch (e) { wrapped = false; }
  if (!wrapped) {
    /* 极少数环境不允许覆盖 localStorage：功能降级为只读提示，避免误以为切换成功 */
    try { console.warn('[WBProfile] 当前环境不允许重写 localStorage，档案隔离不可用'); } catch (e) {}
  }

  /* ---------- 工具 ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]); }); }
  function fmtBytes(n) { if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB'; if (n >= 1024) return Math.round(n / 1024) + ' KB'; return n + ' B'; }
  function newId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4); }
  function toast(msg) {
    try { if (window.Workbench && Workbench.bridge && Workbench.bridge.toast) { Workbench.bridge.toast(msg); return; } } catch (e) {}
    try { if (window.Settings && Settings.toast) { Settings.toast(msg); return; } } catch (e) {}
    try { if (window.toast) { window.toast(msg); return; } } catch (e) {}
  }
  function activeProfile() {
    var f = meta.list.filter(function (x) { return x.id === activeId; })[0];
    return { id: activeId, name: f ? f.name : activeId };
  }
  function safeName(s) { return String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24); }

  function copyKeys(fromId, toId) {
    var srcPf = prefOf(fromId), dstPf = prefOf(toId), n = 0;
    keysFor(fromId).forEach(function (k) {
      var v = raw.getItem(srcPf + k);
      if (v == null) return;
      try { raw.setItem(dstPf + k, v); n++; } catch (e) {}
    });
    return n;
  }

  /* ---------- 对外 API ---------- */
  var WBProfile = {
    wrapped: wrapped,
    active: activeProfile,
    list: function () {
      return meta.list.map(function (x) {
        var st = statsFor(x.id);
        return { id: x.id, name: x.name, active: x.id === activeId, keys: st.n, bytes: st.bytes };
      });
    },
    create: function (name, copyFromCurrent) {
      if (!wrapped) return { ok: false, error: '当前环境不支持档案隔离' };
      name = safeName(name);
      if (!name) return { ok: false, error: '请填写档案名称' };
      if (meta.list.some(function (x) { return x.name === name; })) return { ok: false, error: '已有同名档案' };
      if (meta.list.length >= 12) return { ok: false, error: '最多 12 个档案' };
      var id = newId();
      meta.list.push({ id: id, name: name });
      writeMeta(meta);
      var copied = 0;
      if (copyFromCurrent) copied = copyKeys(activeId, id);
      return { ok: true, id: id, name: name, copied: copied };
    },
    rename: function (id, name) {
      name = safeName(name);
      if (!name) return { ok: false, error: '名称不能为空' };
      var f = meta.list.filter(function (x) { return x.id === id; })[0];
      if (!f) return { ok: false, error: '档案不存在' };
      if (meta.list.some(function (x) { return x.id !== id && x.name === name; })) return { ok: false, error: '已有同名档案' };
      f.name = name; writeMeta(meta);
      return { ok: true };
    },
    remove: function (id) {
      if (!wrapped) return { ok: false, error: '当前环境不支持档案隔离' };
      if (id === activeId) return { ok: false, error: '不能删除当前正在使用的档案，请先切到别的档案' };
      var f = meta.list.filter(function (x) { return x.id === id; })[0];
      if (!f) return { ok: false, error: '档案不存在' };
      if (id === 'default') return { ok: false, error: '默认档案不能删除（可以重命名）' };
      var pf = prefOf(id);
      rawKeys().forEach(function (k) { if (k.indexOf(pf) === 0) { try { raw.removeItem(k); } catch (e) {} } });
      meta.list = meta.list.filter(function (x) { return x.id !== id; });
      writeMeta(meta);
      return { ok: true };
    },
    switchTo: function (id) {
      if (!wrapped) return { ok: false, error: '当前环境不支持档案隔离' };
      if (!meta.list.some(function (x) { return x.id === id; })) return { ok: false, error: '档案不存在' };
      meta.active = id; writeMeta(meta);
      /* 0.20：大容量存储是异步落盘，切档案前先等落盘完成再刷新 */
      var reload = function () { location.reload(); };
      try {
        if (window.WBStore && typeof WBStore.flush === 'function') { WBStore.flush().then(reload, reload); return { ok: true }; }
      } catch (e) {}
      reload();
      return { ok: true };
    },
    exportCurrent: function () {
      var data = {};
      keysFor(activeId).forEach(function (k) { data[k] = raw.getItem(prefix + k); });
      return { type: 'wb-profile', v: 1, name: activeProfile().name, id: activeId, exportedAt: new Date().toISOString(), keys: data };
    },
    importData: function (obj, fileName) {
      if (!wrapped) return { ok: false, error: '当前环境不支持档案隔离' };
      if (!obj || obj.type !== 'wb-profile' || !obj.keys || typeof obj.keys !== 'object') return { ok: false, error: '不是有效的档案文件' };
      var base = safeName(obj.name || String(fileName || '导入的档案').replace(/\.json$/i, '')) || '导入的档案';
      var name = base, k = 2;
      while (meta.list.some(function (x) { return x.name === name; })) { name = base + ' ' + k; k++; }
      if (meta.list.length >= 12) return { ok: false, error: '最多 12 个档案' };
      var id = newId(), pf = prefOf(id), n = 0;
      Object.keys(obj.keys).forEach(function (key) {
        if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(key) || key === META_KEY || isPrefixed(key)) return;
        var v = obj.keys[key];
        if (typeof v !== 'string') return;
        try { raw.setItem(pf + key, v); n++; } catch (e) {}
      });
      meta.list.push({ id: id, name: name });
      writeMeta(meta);
      return { ok: true, id: id, name: name, keys: n };
    }
  };
  window.WBProfile = WBProfile;

  /* ---------- 设置中心「档案」页 ---------- */
  var renameId = '';
  var armedDel = 0, armedDelT = 0;
  function paneHtml() {
    if (!wrapped) {
      return '<h3 class="set-pane-h">档案</h3><p class="set-note">当前环境不允许替换 localStorage（可能被浏览器扩展或安全策略限制），档案隔离不可用。</p>';
    }
    var list = WBProfile.list();
    var cur = activeProfile();
    var rows = list.map(function (p) {
      var acts = '';
      if (!p.active) acts += '<button type="button" class="set-btn ghost pf-btn" data-pf-act="switch" data-id="' + esc(p.id) + '">切换</button>';
      acts += '<button type="button" class="set-btn ghost pf-btn" data-pf-act="rename" data-id="' + esc(p.id) + '">改名</button>';
      if (p.id !== 'default' && !p.active) acts += '<button type="button" class="set-btn ghost pf-btn' + (armedDel === p.id ? ' danger' : '') + '" data-pf-act="del" data-id="' + esc(p.id) + '">' + (armedDel === p.id ? '确认删除？' : '删除') + '</button>';
      return '<div class="pf-row' + (p.active ? ' on' : '') + '">' +
        '<div class="pf-row-txt"><b>' + esc(p.name) + (p.active ? ' <i class="pf-badge">当前</i>' : '') + '</b>' +
        '<span>' + p.keys + ' 项数据 · ' + fmtBytes(p.bytes) + (p.id === 'default' ? ' · 兼容旧存档（无前缀）' : ' · 前缀 p:' + esc(p.id) + ':') + '</span></div>' +
        '<div class="pf-row-acts">' + acts + '</div></div>';
    }).join('');
    return '<h3 class="set-pane-h">档案（Profile）</h3><p class="set-pane-sub">把「对话、角色接口与 Key、设置、虚拟工作区、插件、MCP 配置」整套分开存；适合学习 / 工作 / 测试等不同场景互不打扰。</p>' +
      '<div class="set-sec"><div class="set-sec-h"><b>档案列表</b><span>当前：' + esc(cur.name) + ' · 切换会刷新页面并中断正在运行的任务</span></div>' +
      '<div class="pf-list">' + rows + '</div></div>' +
      '<div class="set-sec"><div class="set-sec-h"><b>新建档案</b><span>新档案从空白开始（没有 Key，需要重新配接口）</span></div>' +
      '<div class="pf-form">' +
      '<input type="text" id="pfNewName" class="pf-input" maxlength="20" placeholder="档案名称，如「学习」「项目 A」" autocomplete="off">' +
      '<label class="pf-chk"><input type="checkbox" id="pfCopyCur"> 复制当前档案的内容（含 API Key 与全部对话）</label>' +
      '<button type="button" class="set-btn" data-pf-act="create">＋ 新建档案</button>' +
      '</div></div>' +
      '<div class="set-sec"><div class="set-sec-h"><b>导出 / 导入</b><span>备份或迁移一个档案（JSON）</span></div>' +
      '<p class="set-note">导出的 JSON 包含当前档案的全部本地数据（含 API Key 明文与对话记录）—— 只用来自己备份，不要发给别人。连接本地桥接后，工作区里电脑上的真实文件不在档案里（快照仍在 ~/.pixel-classroom/snapshots/）。</p>' +
      '<div class="pf-acts"><button type="button" class="set-btn" data-pf-act="export">⤓ 导出当前档案</button>' +
      '<button type="button" class="set-btn ghost" data-pf-act="import">⤒ 导入档案文件…</button>' +
      '<input type="file" id="pfFile" accept=".json,application/json" hidden></div></div>';
  }

  function renderPane() {
    var pane = document.querySelector('#setPane');
    if (!pane) return;
    pane.innerHTML = paneHtml();
  }

  function onPaneClick(e, ctx) {
    var btn = e.target.closest('[data-pf-act]');
    if (!btn) return false;
    var act = btn.getAttribute('data-pf-act');
    var id = btn.getAttribute('data-id') || '';
    if (act === 'create') {
      var inp = document.querySelector('#pfNewName');
      var cp = document.querySelector('#pfCopyCur');
      var r = WBProfile.create(inp ? inp.value : '', !!(cp && cp.checked));
      if (!r.ok) { toast(r.error || '新建失败'); return true; }
      toast('已新建档案「' + r.name + '」' + (r.copied ? '（复制了 ' + r.copied + ' 项数据）' : '') + '，在列表里点「切换」即可使用');
      if (ctx && ctx.rerender) ctx.rerender(); else renderPane();
      return true;
    }
    if (act === 'switch') {
      WBProfile.switchTo(id);
      return true;
    }
    if (act === 'rename') {
      renameId = (renameId === id) ? '' : id;
      var pane = document.querySelector('#setPane');
      if (pane) {
        var row = btn.closest('.pf-row');
        if (row) {
          var txt = row.querySelector('.pf-row-txt');
          var cur = meta.list.filter(function (x) { return x.id === id; })[0] || { name: '' };
          if (renameId === id && txt) {
            txt.innerHTML = '<div class="pf-rename"><input type="text" class="pf-input pf-input-sm" maxlength="20" value="' + esc(cur.name) + '"><button type="button" class="set-btn pf-btn" data-pf-act="rename-save" data-id="' + esc(id) + '">保存</button><button type="button" class="set-btn ghost pf-btn" data-pf-act="rename">取消</button></div>';
            var fi = txt.querySelector('input'); if (fi) { fi.focus(); fi.select(); }
          }
        }
      }
      return true;
    }
    if (act === 'rename-save') {
      var inp2 = btn.closest('.pf-rename') ? btn.closest('.pf-rename').querySelector('input') : null;
      var r2 = WBProfile.rename(id, inp2 ? inp2.value : '');
      if (!r2.ok) { toast(r2.error || '改名失败'); return true; }
      renameId = '';
      if (ctx && ctx.rerender) ctx.rerender(); else renderPane();
      syncTopName();
      toast('已改名');
      return true;
    }
    if (act === 'del') {
      if (armedDel !== id) {
        armedDel = id; clearTimeout(armedDelT);
        armedDelT = setTimeout(function () { armedDel = 0; try { renderPane(); } catch (e2) {} }, 3500);
        if (ctx && ctx.rerender) ctx.rerender(); else renderPane();
        return true;
      }
      armedDel = 0; clearTimeout(armedDelT);
      var r3 = WBProfile.remove(id);
      if (!r3.ok) toast(r3.error || '删除失败'); else toast('已删除档案及其数据');
      if (ctx && ctx.rerender) ctx.rerender(); else renderPane();
      return true;
    }
    if (act === 'export') {
      try {
        var data = WBProfile.exportCurrent();
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
        var a = document.createElement('a');
        var d = new Date(), p = function (x) { return String(x).padStart(2, '0'); };
        a.href = URL.createObjectURL(blob);
        a.download = 'wb-profile-' + (data.name || 'archive').replace(/[\\/:*?"<>|\s]+/g, '_') + '-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '.json';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e3) {} }, 4000);
        toast('已导出当前档案（含 API Key 明文，注意保管）');
      } catch (e4) { toast('导出失败：' + String((e4 && e4.message) || e4)); }
      return true;
    }
    if (act === 'import') {
      var f = document.querySelector('#pfFile');
      if (f) f.click();
      return true;
    }
    return false;
  }

  function onPaneChange(e) {
    var f = e.target.closest && e.target.closest('#pfFile');
    if (!f) return false;
    var file = f.files && f.files[0];
    if (!file) return true;
    var rd = new FileReader();
    rd.onload = function () {
      var r = null;
      try { r = WBProfile.importData(JSON.parse(String(rd.result || '')), file.name); } catch (e) { r = { ok: false, error: 'JSON 解析失败：' + String((e && e.message) || e) }; }
      if (!r.ok) { toast(r.error || '导入失败'); return; }
      toast('已导入为档案「' + r.name + '」（' + r.keys + ' 项数据），在列表里点「切换」使用');
      renderPane();
    };
    rd.onerror = function () { toast('读取文件失败'); };
    rd.readAsText(file);
    f.value = '';
    return true;
  }

  /* ---------- 顶栏入口 ---------- */
  function syncTopName() {
    var el = document.getElementById('profileName');
    if (el) el.textContent = activeProfile().name;
    var btn = document.getElementById('profileBtn');
    if (btn) btn.title = '档案：' + activeProfile().name + '（点开管理 / 切换档案，数据相互隔离）';
  }
  function bindTop() {
    syncTopName();
    var btn = document.getElementById('profileBtn');
    if (btn && !btn._pfBound) {
      btn._pfBound = true;
      btn.addEventListener('click', function () {
        try { if (window.Settings && Settings.open) Settings.open('profile'); } catch (e) {}
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindTop);
  else bindTop();

  /* 供 Settings 页调用（settings.js 里做委托） */
  WBProfile.paneHtml = paneHtml;
  WBProfile.onPaneClick = onPaneClick;
  WBProfile.onPaneChange = onPaneChange;
  WBProfile._debug = {
    rawKeys: rawKeys, keysFor: keysFor, statsFor: statsFor, readMeta: readMeta, wrapped: function () { return wrapped; },
    prefix: function () { return prefix; }, resetArmed: function () { armedDel = 0; renameId = ''; }
  };
})();
