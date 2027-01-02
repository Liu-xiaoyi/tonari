/* =========================================================
   定时任务 · 0.19
   - 配置存 ai-wb-sched-v1：{ v:1, tasks:[{ id, name, prompt, kind, time, days, minutes, enabled, lastRun, ... }] }
       kind = 'daily'（每天 time）| 'weekly'（每周 days 的 time，1=周一…7=周日）| 'interval'（每 minutes 分钟）
   - 每 20 秒检查一次；到点时如果工作台正忙 → 延后到空闲再跑（不会打断当前任务）；跑之前会打开工作台，
     把提示词当作用户消息发给当前角色，等这一轮回复结束后记下摘要并发系统通知
   - 网页版只有页面开着时才会触发；桌面端「关闭窗口时最小化到托盘」时页面仍在后台运行，可配合开机自启当晚间小助手
   - 不做后台守护进程 / 关机后补跑：应用退出期间错过的不补
   ========================================================= */
window.WBCron = (function () {
  'use strict';
  var KEY = 'ai-wb-sched-v1';
  var MAX = 12;
  var db = { v: 1, tasks: [] };
  var tickTimer = 0, ticking = false;
  var DAYS = ['', '一', '二', '三', '四', '五', '六', '日'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]); }); }
  function p2(x) { return String(x).padStart(2, '0'); }
  function toast(msg) {
    try { if (window.Workbench && Workbench.bridge && Workbench.bridge.toast) { Workbench.bridge.toast(msg); return; } } catch (e) {}
    try { if (window.toast) { window.toast(msg); return; } } catch (e2) {}
  }
  function uid() { return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  function normTime(s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim() + '');
    if (!m) return '09:00';
    var h = Math.max(0, Math.min(23, parseInt(m[1], 10)));
    var mi = Math.max(0, Math.min(59, parseInt(m[2], 10)));
    return p2(h) + ':' + p2(mi);
  }
  function cleanTask(t, i) {
    if (!t || typeof t !== 'object') return null;
    var kind = (t.kind === 'daily' || t.kind === 'weekly' || t.kind === 'interval') ? t.kind : 'daily';
    var days = [];
    (Array.isArray(t.days) ? t.days : []).forEach(function (d) { d = parseInt(d, 10); if (d >= 1 && d <= 7 && days.indexOf(d) < 0) days.push(d); });
    if (!days.length) days = [1, 3, 5];
    var o = {
      id: (typeof t.id === 'string' && /^[a-z0-9_]+$/i.test(t.id)) ? t.id : ('t' + Date.now().toString(36) + i),
      name: String(t.name || '定时任务').replace(/\s+/g, ' ').trim().slice(0, 24) || '定时任务',
      prompt: String(t.prompt || '').slice(0, 4000),
      kind: kind,
      time: normTime(t.time),
      days: days,
      minutes: Math.max(5, Math.min(1440, parseInt(t.minutes, 10) || 60)),
      enabled: t.enabled !== false,
      lastRun: Number(t.lastRun) || 0,
      lastAt: Number(t.lastAt) || 0,
      lastOk: (t.lastOk === true || t.lastOk === false) ? t.lastOk : null,
      lastMsg: String(t.lastMsg || '').slice(0, 400),
      runCount: Number(t.runCount) || 0,
      createdAt: Number(t.createdAt) || Date.now()
    };
    return o;
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && Array.isArray(o.tasks)) {
          db.tasks = [];
          o.tasks.slice(0, MAX).forEach(function (t, i) { var c = cleanTask(t, i); if (c) db.tasks.push(c); });
        }
      }
    } catch (e) {}
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ v: 1, tasks: db.tasks })); return true; } catch (e) { return false; }
  }

  /* ---------- 时间计算 ---------- */
  function atTime(dayOffset, time) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(time) || [];
    var d = new Date();
    d.setHours(parseInt(m[1] || '9', 10), parseInt(m[2] || '0', 10), 0, 0);
    d.setDate(d.getDate() + dayOffset);
    return d.getTime();
  }
  function dowOf(ts) { var d = new Date(ts).getDay(); return d === 0 ? 7 : d; }
  function nextRun(t, from) {
    var now = from || Date.now();
    if (t.kind === 'interval') {
      var base = t.lastRun || t.createdAt || now;
      var nxt = base + t.minutes * 60000;
      return nxt <= now ? now : nxt;
    }
    if (t.kind === 'weekly') {
      var days = (t.days && t.days.length) ? t.days : [1];
      for (var off = 0; off <= 7; off++) {
        var ts = atTime(off, t.time);
        if (days.indexOf(dowOf(ts)) >= 0 && ts > now) return ts;
      }
      return atTime(7, t.time);
    }
    var d0 = atTime(0, t.time);
    return d0 > now ? d0 : atTime(1, t.time);
  }
  function fmtTs(ts) {
    if (!ts) return '—';
    var d = new Date(ts), n = new Date();
    var same = d.toDateString() === n.toDateString();
    var tm = p2(d.getHours()) + ':' + p2(d.getMinutes());
    if (same) return '今天 ' + tm;
    var tmr = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
    if (d.toDateString() === tmr.toDateString()) return '明天 ' + tm;
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + tm;
  }
  function describe(t) {
    if (t.kind === 'interval') return '每 ' + t.minutes + ' 分钟';
    if (t.kind === 'weekly') return '每周' + (t.days || []).slice().sort().map(function (d) { return DAYS[d] || d; }).join('、') + ' ' + t.time;
    return '每天 ' + t.time;
  }

  function agentBusy() {
    try { if (window.Agent && Agent.isRunning && Agent.isRunning()) return true; } catch (e) {}
    try { if (window.Workbench && Workbench._debug && Workbench._debug.state && Workbench._debug.state().busy) return true; } catch (e) {}
    return false;
  }

  /* ---------- 执行一个任务 ---------- */
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function lastAssistantText() {
    try {
      var st = Workbench._debug.state();
      var cv = (st.db.convs || []).filter(function (c) { return c.id === st.conv; })[0];
      if (!cv || !cv.thread) return '';
      for (var i = cv.thread.length - 1; i >= 0; i--) {
        var m = cv.thread[i];
        if (m && m.r === 'a' && m.t) return String(m.t);
      }
    } catch (e) {}
    return '';
  }

  async function runTask(task) {
    if (!task || task._running) return { ok: false, error: '任务正在运行' };
    if (agentBusy()) {
      var now0 = Date.now();
      if (!task._deferAt || now0 - task._deferAt > 90000) {
        task._deferAt = now0;
        toast('⏰ 定时任务「' + task.name + '」到点了，但工作台正忙 —— 等这一轮结束再跑');
      }
      return { ok: false, deferred: true };
    }
    if (!window.Workbench || !Workbench._debug || typeof Workbench._debug.send !== 'function') return { ok: false, error: '工作台未加载' };
    task._running = true;
    task.lastRun = Date.now();
    task.runCount = (task.runCount || 0) + 1;
    save();
    toast('⏰ 定时任务「' + task.name + '」开始运行…');
    var started = false, ok = false, msg = '';
    try {
      try { Workbench.open(); } catch (e) {}
      await sleep(60);
      var prompt = task.prompt || ('（定时任务「' + task.name + '」触发了，但没有填写提示词）');
      Workbench._debug.send(prompt, { autoApprove: true });
      /* 等这一轮结束：先等 busy 变 true（最多 8 秒），再等它变 false（最多 15 分钟） */
      var t0 = Date.now();
      while (Date.now() - t0 < 8000) {
        if (agentBusy()) { started = true; break; }
        await sleep(250);
      }
      if (!started) {
        var st0 = Workbench._debug.state();
        if (!st0.busy) {
          /* 可能极快完成（例如离线回复）或发送被插件拦截 */
          var tail0 = lastAssistantText();
          if (tail0) { started = true; ok = true; msg = tail0; }
        }
      }
      if (started && !msg) {
        var t1 = Date.now();
        while (Date.now() - t1 < 15 * 60000) {
          await sleep(700);
          if (!agentBusy()) break;
        }
        var tail = lastAssistantText();
        ok = !agentBusy();
        msg = tail || (ok ? '（没有拿到回复文本）' : '（等待超时，可能仍在运行）');
      }
      if (!started) msg = '任务没有开始（可能被插件拦截、没有可用接口或提示词为空）';
    } catch (e) {
      msg = '运行出错：' + String((e && e.message) || e);
    }
    task._running = false;
    task._deferAt = 0;
    task.lastAt = Date.now();
    task.lastOk = !!ok;
    task.lastMsg = String(msg || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    save();
    var brief = task.lastMsg.slice(0, 80);
    try {
      if (window.WBDESKTOP && WBDESKTOP.notify) WBDESKTOP.notify('⏰ 定时任务：' + task.name, brief || '已完成');
      else if (window.Notification && Notification.permission === 'granted') { try { new Notification('⏰ 定时任务：' + task.name, { body: brief || '已完成' }); } catch (e3) {} }
    } catch (e4) {}
    toast((ok ? '✅' : '⚠') + ' 定时任务「' + task.name + '」' + (ok ? '完成' : '结束') + (brief ? '：' + brief : ''));
    if (window.PluginHost) { try { PluginHost.emit('cron/done', { id: task.id, name: task.name, ok: !!ok, text: task.lastMsg }); } catch (e5) {} }
    return { ok: !!ok, text: task.lastMsg };
  }

  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      var t = Date.now();
      var due = db.tasks.filter(function (x) { return x.enabled && !x._running && nextRun(x, t) <= t; });
      for (var i = 0; i < due.length; i++) {
        await runTask(due[i]);
      }
    } catch (e) {
      try { console.warn('[WBCron] tick error', e); } catch (e2) {}
    } finally { ticking = false; }
  }
  function start() {
    if (tickTimer) return;
    tickTimer = setInterval(function () { tick(); }, 20000);
    setTimeout(function () { tick(); }, 3500);
  }

  /* ---------- CRUD ---------- */
  function add(data) {
    data = data || {};
    var name = String(data.name || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    var prompt = String(data.prompt || '').trim().slice(0, 4000);
    if (!name) return { ok: false, error: '请填写任务名称' };
    if (!prompt) return { ok: false, error: '请填写要发给 AI 的提示词' };
    if (db.tasks.length >= MAX) return { ok: false, error: '最多 ' + MAX + ' 个定时任务' };
    var t = cleanTask({
      id: uid(), name: name, prompt: prompt, kind: data.kind, time: data.time, days: data.days, minutes: data.minutes,
      enabled: data.enabled !== false, createdAt: Date.now(), lastRun: data.kind === 'interval' ? Date.now() : 0
    }, 0);
    db.tasks.push(t);
    if (!save()) { db.tasks.pop(); return { ok: false, error: '本机存储已满，保存失败' }; }
    return { ok: true, task: t };
  }
  function update(id, patch) {
    var t = db.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t) return { ok: false, error: '任务不存在' };
    patch = patch || {};
    if (patch.enabled !== undefined) t.enabled = !!patch.enabled;
    if (patch.name !== undefined) t.name = String(patch.name).trim().slice(0, 24) || t.name;
    if (patch.prompt !== undefined) t.prompt = String(patch.prompt).slice(0, 4000);
    if (patch.kind) t.kind = (patch.kind === 'daily' || patch.kind === 'weekly' || patch.kind === 'interval') ? patch.kind : t.kind;
    if (patch.time !== undefined) t.time = normTime(patch.time);
    if (Array.isArray(patch.days) && patch.days.length) t.days = patch.days.map(Number).filter(function (d) { return d >= 1 && d <= 7; });
    if (patch.minutes !== undefined) t.minutes = Math.max(5, Math.min(1440, parseInt(patch.minutes, 10) || t.minutes));
    if (patch.kind === 'interval' && !t.lastRun) t.lastRun = Date.now();
    save();
    return { ok: true, task: t };
  }
  function remove(id) {
    var n = db.tasks.length;
    db.tasks = db.tasks.filter(function (x) { return x.id !== id; });
    if (db.tasks.length === n) return { ok: false, error: '任务不存在' };
    save();
    return { ok: true };
  }

  /* ---------- 设置页 ---------- */
  function paneHtml() {
    var tasks = db.tasks;
    var rows = tasks.length ? tasks.map(function (t) {
      var st = t.lastOk === true ? 'ok' : (t.lastOk === false ? 'err' : '');
      return '<div class="cr-row' + (t.enabled ? ' on' : '') + '">' +
        '<div class="cr-row-h"><b>' + esc(t.name) + '</b><span class="cr-tag">' + esc(describe(t)) + '</span>' +
        '<span class="cr-state ' + (t.enabled ? 'on' : 'off') + '">' + (t.enabled ? '启用' : '已停用') + '</span></div>' +
        '<p class="cr-prompt">' + esc(t.prompt.slice(0, 140)) + (t.prompt.length > 140 ? '…' : '') + '</p>' +
        '<div class="cr-meta"><span>' + (t.enabled ? '下次：' + fmtTs(nextRun(t)) : '下次：—') + '</span>' +
        (t.lastAt ? '<span>上次：' + fmtTs(t.lastAt) + ' · ' + (t.lastOk ? '成功' : '失败') + '</span>' : '<span>还没运行过</span>') + '</div>' +
        (t.lastMsg ? '<div class="cr-last ' + st + '">' + esc(t.lastMsg) + '</div>' : '') +
        '<div class="cr-acts">' +
        '<button type="button" class="set-btn ghost cr-btn" data-cr-act="toggle" data-id="' + esc(t.id) + '">' + (t.enabled ? '停用' : '启用') + '</button>' +
        '<button type="button" class="set-btn ghost cr-btn" data-cr-act="run" data-id="' + esc(t.id) + '">▶ 立即运行</button>' +
        '<button type="button" class="set-btn ghost cr-btn' + (armedDel === t.id ? ' danger' : '') + '" data-cr-act="del" data-id="' + esc(t.id) + '">' + (armedDel === t.id ? '确认删除？' : '删除') + '</button>' +
        '</div></div>';
    }).join('') : '<p class="set-note">还没有定时任务。可以加一个「每天早上 8:30 总结今天要做的事」或「每 2 小时看看项目文件夹里有没有 TODO」。</p>';

    function daysBox() {
      return [1, 2, 3, 4, 5, 6, 7].map(function (d) {
        return '<label class="cr-day"><input type="checkbox" data-cr-day value="' + d + '"' + (curForm.days.indexOf(d) >= 0 ? ' checked' : '') + '>周' + DAYS[d] + '</label>';
      }).join('');
    }
    return '<h3 class="set-pane-h">定时任务</h3><p class="set-pane-sub">到点自动给 AI 发一条消息，把结果写成摘要并通过系统通知告诉你。</p>' +
      '<div class="set-sec"><div class="set-sec-h"><b>任务列表</b><span>' + tasks.length + ' / ' + MAX + ' 个 · 每 20 秒检查一次</span></div>' +
      '<div class="cr-list">' + rows + '</div></div>' +
      '<div class="set-sec"><div class="set-sec-h"><b>新建定时任务</b><span>用当前选中的角色与接口运行</span></div>' +
      '<div class="cr-form">' +
      '<div class="cr-form-row"><label>名称<input type="text" id="crName" class="cr-input" maxlength="24" placeholder="早间简报" autocomplete="off"></label>' +
      '<label>频率<select id="crKind" class="cr-input">' +
      '<option value="daily"' + (curForm.kind === 'daily' ? ' selected' : '') + '>每天</option>' +
      '<option value="weekly"' + (curForm.kind === 'weekly' ? ' selected' : '') + '>每周</option>' +
      '<option value="interval"' + (curForm.kind === 'interval' ? ' selected' : '') + '>间隔</option></select></label></div>' +
      '<div class="cr-form-row"><label data-cr-for="daily weekly">时间<input type="time" id="crTime" class="cr-input" value="' + curForm.time + '"></label>' +
      '<label data-cr-for="interval">间隔（分钟）<input type="number" id="crMinutes" class="cr-input" min="5" max="1440" step="5" value="' + curForm.minutes + '"></label></div>' +
      '<div class="cr-days" data-cr-for="weekly">' + daysBox() + '</div>' +
      '<label class="cr-prompt-in">提示词<textarea id="crPrompt" class="cr-input cr-textarea" rows="3" maxlength="4000" placeholder="例如：看看工作区里有没有待办文件，把重点整理成 5 条以内的清单。"></textarea></label>' +
      '<div class="cr-form-acts"><button type="button" class="set-btn" data-cr-act="add">＋ 添加任务</button></div>' +
      '</div>' +
      '<p class="set-note">⚠ 只在工作台开着时才会触发：网页版需要页面保持打开；桌面端把「关闭窗口时最小化到托盘」保持开启、并可在设置里打开「开机自启」，这样最小化到托盘后仍能按时运行。应用退出期间错过的时间点不会补跑；到点时如果正在回复别的消息，会自动延后到空闲。定时任务消耗的是你自己配置的接口额度。</p>' +
      '</div>';
  }

  var curForm = { kind: 'daily', time: '09:00', minutes: 60, days: [1, 3, 5], name: '', prompt: '' };
  var armedDel = 0, armedDelT = 0;
  function syncForm() {
    var pane = document.querySelector('#setPane');
    if (!pane) return;
    var nm = pane.querySelector('#crName'), tm = pane.querySelector('#crTime'), mn = pane.querySelector('#crMinutes'), pr = pane.querySelector('#crPrompt'), kd = pane.querySelector('#crKind');
    if (nm) curForm.name = nm.value;
    if (tm) curForm.time = tm.value || curForm.time;
    if (mn) curForm.minutes = parseInt(mn.value, 10) || curForm.minutes;
    if (pr) curForm.prompt = pr.value;
    if (kd) curForm.kind = kd.value;
    var days = [];
    pane.querySelectorAll('[data-cr-day]').forEach(function (c) { if (c.checked) days.push(parseInt(c.value, 10)); });
    if (days.length) curForm.days = days;
  }
  function applyKindVisibility() {
    var pane = document.querySelector('#setPane');
    if (!pane) return;
    var kd = pane.querySelector('#crKind');
    var k = kd ? kd.value : curForm.kind;
    pane.querySelectorAll('[data-cr-for]').forEach(function (el) {
      el.style.display = (el.getAttribute('data-cr-for').split(' ').indexOf(k) >= 0) ? '' : 'none';
    });
  }
  function renderPane() {
    var pane = document.querySelector('#setPane');
    if (!pane) return;
    pane.innerHTML = paneHtml();
    applyKindVisibility();
  }
  function onPaneClick(e, ctx) {
    var btn = e.target.closest && e.target.closest('[data-cr-act]');
    if (!btn) return false;
    var act = btn.getAttribute('data-cr-act'), id = btn.getAttribute('data-id') || '';
    var rer = function () { if (ctx && ctx.rerender) ctx.rerender(); else renderPane(); };
    if (act === 'add') {
      syncForm();
      var r = add({ name: curForm.name, prompt: curForm.prompt, kind: curForm.kind, time: curForm.time, days: curForm.days, minutes: curForm.minutes });
      if (!r.ok) { toast(r.error || '添加失败'); return true; }
      curForm.name = ''; curForm.prompt = '';
      toast('已添加定时任务「' + r.task.name + '」 · ' + describe(r.task) + '，下次：' + fmtTs(nextRun(r.task)));
      rer();
      return true;
    }
    if (act === 'toggle') {
      var t = db.tasks.filter(function (x) { return x.id === id; })[0];
      if (!t) return true;
      update(id, { enabled: !t.enabled });
      toast('定时任务「' + t.name + '」' + (t.enabled ? '已启用，下次：' + fmtTs(nextRun(t)) : '已停用'));
      rer();
      return true;
    }
    if (act === 'run') {
      var t2 = db.tasks.filter(function (x) { return x.id === id; })[0];
      if (!t2) return true;
      if (agentBusy()) { toast('工作台正忙，等这一轮结束再运行'); return true; }
      toast('▶ 立即运行「' + t2.name + '」');
      runTask(t2).then(function (r2) { if (r2 && r2.error) toast('运行失败：' + r2.error); try { if (window.Settings && Settings.isOpen && Settings.isOpen()) renderPane(); } catch (e6) {} });
      return true;
    }
    if (act === 'del') {
      if (armedDel !== id) {
        armedDel = id; clearTimeout(armedDelT);
        armedDelT = setTimeout(function () { armedDel = 0; try { if (window.Settings && Settings.isOpen && Settings.isOpen()) renderPane(); } catch (e7) {} }, 3500);
        rer();
        return true;
      }
      armedDel = 0; clearTimeout(armedDelT);
      var r3 = remove(id);
      if (!r3.ok) toast(r3.error || '删除失败'); else toast('已删除定时任务');
      rer();
      return true;
    }
    return false;
  }
  function onPaneChange(e) {
    var t = e.target;
    if (!t || !t.closest) return false;
    if (t.id === 'crKind') { syncForm(); applyKindVisibility(); return true; }
    if (t.getAttribute && t.getAttribute('data-cr-day') != null) { syncForm(); return true; }
    return false;
  }

  load();
  start();

  var api = {
    list: function () { return db.tasks.map(function (t) { return Object.assign({}, t, { desc: describe(t), next: nextRun(t) }); }); },
    add: add, update: update, remove: remove, runNow: function (id) {
      var t = db.tasks.filter(function (x) { return x.id === id; })[0];
      return t ? runTask(t) : Promise.resolve({ ok: false, error: '任务不存在' });
    },
    tick: tick, nextRun: nextRun, describe: describe, fmtTs: fmtTs, busy: agentBusy,
    paneHtml: paneHtml, onPaneClick: onPaneClick, onPaneChange: onPaneChange, renderPane: renderPane,
    _debug: { db: function () { return db; }, save: save, load: load, reset: function () { db.tasks = []; save(); curForm = { kind: 'daily', time: '09:00', minutes: 60, days: [1, 3, 5], name: '', prompt: '' }; armedDel = 0; } }
  };
  return api;
})();
