/* =========================================================
   PluginStudio —— 插件中心（已装 / 导入导出 / 配置）+ 工坊（创造模式）+ 顶栏按钮 + 右侧面板抽屉
   依赖 window.PluginHost（js/plugin-host.js）
   ========================================================= */
window.PluginStudio = (function () {
  'use strict';

  const DRAFT_KEY = 'ai-wb-plugin-draft-v1';
  const $ = function (s) { return document.getElementById(s.replace(/^#/, '')); };
  let els = null;
  let tab = 'list';          /* list | studio */
  let editingId = '';        /* '' = 新建 */
  let cfgOpen = '';
  let armedDel = '';
  let armedT = null;
  let pendingImport = null;  /* { text, meta, name, id } */
  let dockKey = '';
  let dockDispose = null;
  let rT = null;
  let draftT = null;
  let initDone = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function lock() { if (window.syncOverlayLock) window.syncOverlayLock(); }
  function toast(msg) { if (window.PluginHost) PluginHost.toast(msg); }
  function fmtTime(t) {
    const d = new Date(t || Date.now());
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  /* ---------------- 配置 schema 文本 ⇄ 对象 ---------------- */
  function parseSchema(text) {
    const out = {};
    const lines = String(text || '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const m = /^([\w-]+)\s*[:：]\s*([a-zA-Z]+)\s*(?:\(([^)]*)\))?\s*[:：]\s*([^=]*?)\s*(?:=\s*(.*))?$/.exec(line);
      if (!m) throw new Error('配置项第 ' + (i + 1) + ' 行看不懂：' + line + '（写法：键: 类型: 显示名 = 默认值）');
      const key = m[1], type = m[2].toLowerCase();
      const label = (m[4] || key).trim() || key;
      const defRaw = m[5];
      if (['string', 'text', 'number', 'boolean', 'select'].indexOf(type) < 0) throw new Error('配置项第 ' + (i + 1) + ' 行类型不支持：' + type + '（可用 string / text / number / boolean / select）');
      const f = { type: type, label: label.slice(0, 20) };
      if (type === 'select') {
        f.options = String(m[3] || '').split('|').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 12);
        if (!f.options.length) throw new Error('配置项第 ' + (i + 1) + ' 行：select 需要选项，如 mode: select(a|b|c): 模式 = a');
      }
      if (defRaw !== undefined) {
        const d = defRaw.trim();
        if (type === 'boolean') f.default = /^(1|true|yes|是|on)$/i.test(d);
        else if (type === 'number') { const n = Number(d); f.default = isFinite(n) ? n : 0; }
        else f.default = d;
      }
      out[key] = f;
    }
    if (Object.keys(out).length > 12) throw new Error('配置项最多 12 个');
    return out;
  }
  function schemaToText(sc) {
    return Object.keys(sc || {}).map(function (k) {
      const f = sc[k];
      let line = k + ': ' + f.type;
      if (f.type === 'select') line += '(' + (f.options || []).join('|') + ')';
      line += ': ' + (f.label || k);
      if (f.default !== undefined) line += ' = ' + f.default;
      return line;
    }).join('\n');
  }
  function cfgFormHtml(it) {
    const keys = Object.keys(it.configSchema || {});
    return keys.map(function (k) {
      const f = it.configSchema[k];
      const v = Object.prototype.hasOwnProperty.call(it.config || {}, k) ? it.config[k] : (f.default !== undefined ? f.default : '');
      if (f.type === 'boolean') {
        return '<label class="pl-cfg-row chk"><input type="checkbox" data-cfg-key="' + esc(k) + '"' + (v ? ' checked' : '') + '><span>' + esc(f.label || k) + '</span></label>';
      }
      if (f.type === 'select') {
        return '<label class="pl-cfg-row"><span>' + esc(f.label || k) + '</span><select data-cfg-key="' + esc(k) + '">' +
          (f.options || []).map(function (o) { return '<option value="' + esc(o) + '"' + (String(o) === String(v) ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') +
          '</select></label>';
      }
      if (f.type === 'number') {
        return '<label class="pl-cfg-row"><span>' + esc(f.label || k) + '</span><input type="number" data-cfg-key="' + esc(k) + '" value="' + esc(v) + '"></label>';
      }
      return '<label class="pl-cfg-row"><span>' + esc(f.label || k) + '</span><input type="text" data-cfg-key="' + esc(k) + '" value="' + esc(v) + '" placeholder="' + esc(f.placeholder || '') + '"></label>';
    }).join('') + '<p class="pl-cfg-tip">改完自动保存并热重载这个插件</p>';
  }

  /* ---------------- 模板 ---------------- */
  const TPL = {
    command: {
      id: 'my-command', name: '我的命令', desc: '斜杠命令示例：/hello 你的名字',
      inject: ['commands'], permissions: [], schema: '',
      code: [
        "const name = 'my-command';",
        "const inject = ['commands'];",
        '',
        'function apply(ctx) {',
        '  ctx.commands.register({',
        "    name: 'hello', desc: '打个招呼', usage: '/hello 名字',",
        '    run(args) {',
        "      const who = (args || '').trim() || '世界';",
        "      return { toast: '你好，' + who + '！' };   // 也可以返回字符串（发给当前角色）或 { insert: '…' }（替换输入框）",
        '    }',
        '  });',
        '}'
      ].join('\n')
    },
    hook: {
      id: 'my-hook', name: '发送前改写', desc: '钩子示例：长消息自动加上「请用要点回答：」前缀',
      inject: ['events'], permissions: [], schema: '',
      code: [
        "const name = 'my-hook';",
        "const inject = ['events'];",
        '',
        'function apply(ctx) {',
        "  ctx.on('wb/before-send', (e) => {",
        "    // e.text = 即将发出的文本；改它就能改写；e.stop = true 可取消发送",
        "    if (e.text.indexOf('请用要点回答') < 0 && e.text.length > 40) {",
        "      e.text = '请用要点回答：\\n' + e.text;",
        '    }',
        '  });',
        '}'
      ].join('\n')
    },
    timer: {
      id: 'my-timer', name: '定时提醒', desc: '定时器示例：每 N 秒 toast 提醒一次（配置可改）',
      inject: ['jobs', 'config'], permissions: [], schema: 'sec: number: 间隔（秒） = 60',
      code: [
        "const name = 'my-timer';",
        "const inject = ['jobs', 'config'];",
        '',
        'function apply(ctx) {',
        '  const sec = Math.max(1, Number(ctx.config.sec) || 60);',
        "  ctx.jobs.every(sec * 1000, () => ctx.toast('⏰ 过了 ' + sec + ' 秒，喝口水'));",
        '}'
      ].join('\n')
    },
    panel: {
      id: 'my-panel', name: '小面板', desc: '面板 + 存储 + 配置示例：顶栏出现一个按钮，点开右侧面板',
      inject: ['ui', 'storage', 'config'], permissions: ['ui', 'storage'],
      schema: 'title: string: 面板标题 = 我的面板',
      code: [
        "const name = 'my-panel';",
        "const inject = ['ui', 'storage', 'config'];",
        '',
        'function apply(ctx) {',
        "  ctx.ui.button({ id: 'open', label: '🧰', title: '打开小面板', onClick() { ctx.ui.openPanel(ctx.id + ':main'); } });",
        '  ctx.ui.panel({',
        "    id: 'main', title: ctx.config.title || '小面板',",
        '    render(el, c) {',
        "      el.innerHTML = '<p>随便写点什么（自动存在本机）：</p><textarea class=\"plug-note\"></textarea>';",
        "      const ta = el.querySelector('.plug-note');",
        "      ta.value = c.storage.get('text', '');",
        "      ta.addEventListener('input', () => c.storage.set('text', ta.value));",
        '    }',
        '  });',
        '}'
      ].join('\n')
    },
    tool: {
      id: 'my-tool', name: '模型工具', desc: '模型工具（M2）：给 Agent 加一个 words 工具，让 AI 精确统计字数',
      inject: ['tools'], permissions: ['tools'], schema: '',
      code: [
        "const name = 'my-tool';",
        "const inject = ['tools'];",
        '',
        'function apply(ctx) {',
        '  ctx.tools.register({',
        "    name: 'text_length',",
        "    desc: '精确统计一段文字的字符数（含/不含空白）与行数。需要算字数时调用它，不要心算。',",
        "    params: { type: 'object', properties: { text: { type: 'string', description: '要统计的文本' } }, required: ['text'] },",
        '    run(args) {',
        "      const s = String((args && args.text) || '');",
        "      const n = Array.from(s).length, nw = s.replace(/\\s/g, '').length;",
        "      return { ok: true, summary: '共 ' + n + ' 字符', text: '总字符 ' + n + '，不含空白 ' + nw + '，行数 ' + (s ? s.split(/\\r?\\n/).length : 0) };",
        '    }',
        '  });',
        '}'
      ].join('\n')
    },
    blank: {
      id: 'my-plugin', name: '我的插件', desc: '', inject: ['ui'], permissions: [], schema: '',
      code: [
        "const name = 'my-plugin';",
        '',
        'function apply(ctx) {',
        "  ctx.toast('插件已加载');",
        '}'
      ].join('\n')
    }
  };

  /* ---------------- 初始化 ---------------- */
  function init() {
    if (initDone) return;
    const modal = $('plugModal');
    if (!modal) return;
    initDone = true;
    els = {
      modal: modal, closeX: $('plugCloseX'), close: $('plugClose'),
      tabList: $('plugTabList'), tabStudio: $('plugTabStudio'), tabN: $('plugTabN'),
      importBtn: $('plugImportBtn'), seed: $('plugSeed'), file: $('plugFile'),
      paneList: $('plugPaneList'), paneStudio: $('plugPaneStudio'),
      list: $('plugList'), pending: $('plugPending'), log: $('plugLog'),
      dock: $('plugDock'), dockTabs: $('plugDockTabs'), dockBody: $('plugDockBody'), dockX: $('plugDockX'),
      spTitle: $('spTitle'), spNew: $('spNew'), spId: $('spId'), spName: $('spName'), spVer: $('spVer'), spDesc: $('spDesc'),
      spInject: $('spInject'), spPerms: $('spPerms'), spSchema: $('spSchema'),
      inject: $('spInject'), perms: $('spPerms'),
      spTpl: $('spTpl'), spApplyTpl: $('spApplyTpl'), spCode: $('spCode'), spCodeInfo: $('spCodeInfo'),
      spSave: $('spSave'), spRestore: $('spRestore'), spExport: $('spExport'), spStatus: $('spStatus')
    };
    els.inject.innerHTML = PluginHost.LIVE_SERVICES.map(function (s) {
      return '<label class="plug-chk"><input type="checkbox" data-inj="' + s + '"><span>' + s + '</span></label>';
    }).join('');
    els.perms.innerHTML = Object.keys(PluginHost.PERMS).map(function (p) {
      return '<label class="plug-chk"><input type="checkbox" data-perm="' + p + '"><span>' + PluginHost.PERMS[p] + '</span></label>';
    }).join('');

    const btn = $('plugBtn');
    if (btn) btn.addEventListener('click', function () { openModal('list'); });
    els.modal.addEventListener('click', function (e) { if (e.target === els.modal) closeModal(); else if (e.target.closest('[data-pl-close]')) closeModal(); });
    els.closeX.addEventListener('click', function () { closeModal(); });
    els.close.addEventListener('click', function () { closeModal(); });
    els.tabList.addEventListener('click', function () { setTab('list'); });
    els.tabStudio.addEventListener('click', function () { setTab('studio'); if (!editingId && !els.spId.value) resetStudio(); });
    els.importBtn.addEventListener('click', function () { els.file.click(); });
    els.file.addEventListener('change', onFilePicked);
    els.seed.addEventListener('click', function () {
      const n = PluginHost.restoreBuiltins();
      toast(n ? '已恢复 ' + n + ' 个内置示例（未启用，可在列表里开启）' : '内置示例都在，没有缺的');
      renderAll();
    });

    els.list.addEventListener('click', onListClick);
    els.list.addEventListener('change', onListChange);
    if (els.pending) els.pending.addEventListener('click', onPendingClick);

    els.spNew.addEventListener('click', function () { editingId = ''; resetStudio(); setTab('studio'); try { els.spId.focus(); } catch (e) {} });
    els.spApplyTpl.addEventListener('click', applyTemplate);
    els.spCode.addEventListener('input', function () { updateCodeInfo(); saveDraftSoon(); });
    els.spCode.addEventListener('keydown', function (e) {
      if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const ta = els.spCode, s = ta.selectionStart, t = ta.selectionEnd, v = ta.value;
        ta.value = v.slice(0, s) + '  ' + v.slice(t);
        ta.selectionStart = ta.selectionEnd = s + 2;
        updateCodeInfo();
      }
    });
    ['spId', 'spName', 'spVer', 'spDesc', 'spSchema'].forEach(function (k) { els[k].addEventListener('input', saveDraftSoon); });
    els.spInject.addEventListener('change', saveDraftSoon);
    els.spPerms.addEventListener('change', saveDraftSoon);
    els.spSave.addEventListener('click', saveStudio);
    if (els.spRestore) els.spRestore.addEventListener('click', restoreSaved);
    els.spExport.addEventListener('click', exportFromStudio);

    els.dockX.addEventListener('click', closeDock);
    els.dockTabs.addEventListener('click', function (e) {
      const b = e.target.closest('[data-pl-panel]');
      if (b) openPanel(b.dataset.plPanel);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (els.modal.classList.contains('open')) { e.preventDefault(); closeModal(); return; }
      if (!els.dock.hidden) { closeDock(); }
    });

    PluginHost.onChange(function () { scheduleRender(); });
    PluginHost.boot();
    syncPlugBtn();
    scheduleRender();
  }

  /* ---------------- 调度渲染 ---------------- */
  function scheduleRender() {
    if (rT) return;
    rT = setTimeout(function () { rT = null; renderAll(); }, 30);
  }
  function renderAll() {
    if (!els) return;
    syncPlugBtn();
    syncTopButtons();
    syncDock(true);
    renderLogs();
    syncTabDom();
    if (!els.modal.hidden && tab === 'list') renderList();
  }
  function syncTabDom() {
    if (!els) return;
    els.tabList.classList.toggle('on', tab === 'list');
    els.tabStudio.classList.toggle('on', tab === 'studio');
    els.tabList.setAttribute('aria-selected', tab === 'list' ? 'true' : 'false');
    els.tabStudio.setAttribute('aria-selected', tab === 'studio' ? 'true' : 'false');
    els.paneList.hidden = tab !== 'list';
    els.paneStudio.hidden = tab !== 'studio';
  }
  function syncPlugBtn() {
    const c = $('plugCount');
    if (!c) return;
    const n = PluginHost.list().filter(function (i) { return i.running; }).length;
    c.textContent = String(n);
    c.hidden = !n;
    const b = $('plugBtn');
    if (b) {
      b.classList.toggle('has-on', n > 0);
      b.title = '插件中心：用一段 JS 自由创建插件' + (n ? '（' + n + ' 个运行中）' : '');
    }
  }
  function setTab(name) {
    tab = name === 'studio' ? 'studio' : 'list';
    syncTabDom();
    if (tab === 'list') renderList();
  }

  /* ---------------- 已装列表 ---------------- */
  function renderList() {
    if (!els) return;
    const items = PluginHost.list();
    els.tabN.textContent = items.length + ' 个 · ' + items.filter(function (i) { return i.running; }).length + ' 运行中';
    if (!items.length) {
      els.list.innerHTML = '<p class="pl-empty">还没有插件。点上面「工坊」写一个，或者点「⤵ 导入插件…」选一个 .wbplug.js。</p>';
    } else {
      els.list.innerHTML = items.map(rowHtml).join('');
    }
    if (els.pending) {
      if (pendingImport) {
        const m = pendingImport.meta;
        els.pending.hidden = false;
        els.pending.innerHTML = '<div class="pl-pend-txt"><b>导入「' + esc(m.name || m.id) + '」</b> <i>v' + esc(m.version || '0.1.0') + ' · id ' + esc(m.id) + '</i>' +
          '<span>权限声明：' + (esc((pendingImport.meta.permissions || []).map(function (p) { return PluginHost.PERMS[p] || p; }).join(' / ')) || '无') + '</span>' +
          '<em>插件运行在隔离沙箱（sandbox iframe）里：碰不到页面 DOM、本机存储与 API Key，只能通过 ctx 接口工作；联网需勾「联网」且不能访问本机地址。' + (PluginHost.get(m.id) ? ' 会覆盖同名插件。' : '') + '</em></div>' +
          '<div class="pl-pend-acts"><button class="btn primary" id="plImportOk" type="button">安装并启用</button><button class="btn ghost" id="plImportCancel" type="button">取消</button></div>';
      } else { els.pending.hidden = true; els.pending.innerHTML = ''; }
    }
  }
  function rowHtml(it) {
    const st = it.running ? 'running' : (it.lastError ? 'err' : 'off');
    const tags = [];
    if (it.source === 'builtin') tags.push('<em class="pl-src">示例</em>');
    it.inject.forEach(function (s) { tags.push('<span class="pl-tag inj" title="inject 声明的服务">' + esc(s) + '</span>'); });
    it.permissions.forEach(function (p) { tags.push('<span class="pl-tag perm" title="权限声明（仅展示）">' + esc(PluginHost.PERMS[p] || p) + '</span>'); });
    const canCfg = Object.keys(it.configSchema || {}).length > 0;
    let html = '<div class="pl-row ' + st + '" data-pl="' + esc(it.id) + '">' +
      '<span class="pl-dot" title="' + (it.running ? '运行中' : (it.lastError ? '出错' : '已停用')) + '"></span>' +
      '<div class="pl-info">' +
        '<b>' + esc(it.name) + ' <i>v' + esc(it.version) + '</i> ' + tags.join('') + '</b>' +
        '<p>' + esc(it.desc || '（没有简介）') + '</p>' +
        '<p class="pl-meta">id <code>' + esc(it.id) + '</code> · ' + esc(it.author) + (it.running ? ' · <span class="pl-ok">运行中</span>' : '') + '</p>' +
        (it.lastError ? '<p class="pl-err">' + esc(it.lastError) + '</p>' : '') +
      '</div>' +
      '<div class="pl-acts">' +
        '<button class="pl-ab sw' + (it.running ? ' on' : '') + '" type="button" data-pl-toggle="' + esc(it.id) + '" aria-pressed="' + (it.running ? 'true' : 'false') + '">' + (it.running ? '已启用' : '已停用') + '</button>' +
        '<button class="pl-ab" type="button" data-pl-edit="' + esc(it.id) + '" title="在工坊里编辑">编辑</button>' +
        (canCfg ? '<button class="pl-ab' + (cfgOpen === it.id ? ' on' : '') + '" type="button" data-pl-cfg="' + esc(it.id) + '" title="配置">⚙</button>' : '') +
        '<button class="pl-ab" type="button" data-pl-export="' + esc(it.id) + '" title="导出为 .wbplug.js">导出</button>' +
        '<button class="pl-ab danger' + (armedDel === it.id ? ' armed' : '') + '" type="button" data-pl-del="' + esc(it.id) + '">' + (armedDel === it.id ? '再点一次删除' : '删除') + '</button>' +
      '</div>' +
    '</div>';
    if (canCfg && cfgOpen === it.id) html += '<div class="pl-cfg" data-pl-cfg-for="' + esc(it.id) + '">' + cfgFormHtml(it) + '</div>';
    return html;
  }
  function onListClick(e) {
    const t = e.target.closest('[data-pl-toggle],[data-pl-edit],[data-pl-cfg],[data-pl-export],[data-pl-del]');
    if (!t) return;
    if (t.dataset.plToggle) {
      const id = t.dataset.plToggle;
      const it = PluginHost.get(id);
      if (!it) return;
      if (it.running) {
        PluginHost.disable(id);
        toast('已停用「' + it.name + '」');
        renderAll();
      } else {
        const nm = it.name;
        toast('正在沙箱里启动「' + nm + '」…');
        Promise.resolve(PluginHost.enable(id)).then(function (r) {
          if (r && r.ok) toast('已启用「' + nm + '」');
          else if (r && r.error) toast('启用失败：' + r.error);
          renderAll();
        });
      }
      return;
    }
    if (t.dataset.plEdit) { openStudio(t.dataset.plEdit); return; }
    if (t.dataset.plCfg) {
      cfgOpen = cfgOpen === t.dataset.plCfg ? '' : t.dataset.plCfg;
      renderList();
      if (cfgOpen) {
        const f = els.list.querySelector('[data-pl-cfg-for="' + cfgOpen + '"]');
        if (f && f.scrollIntoView) { try { f.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
      }
      return;
    }
    if (t.dataset.plExport) {
      const id = t.dataset.plExport;
      const text = PluginHost.exportBundle(id);
      if (!text) return;
      download(id + '.wbplug.js', text);
      toast('已导出 ' + id + '.wbplug.js · 可以发给别人导入');
      return;
    }
    if (t.dataset.plDel) {
      const id = t.dataset.plDel;
      if (armedDel !== id) {
        armedDel = id;
        clearTimeout(armedT);
        armedT = setTimeout(function () { armedDel = ''; if (els && tab === 'list') renderList(); }, 2600);
        renderList();
        return;
      }
      armedDel = '';
      clearTimeout(armedT);
      const it = PluginHost.get(id);
      PluginHost.remove(id);
      if (cfgOpen === id) cfgOpen = '';
      if (editingId === id) { editingId = ''; }
      toast('已删除「' + (it ? it.name : id) + '」');
      renderAll();
    }
  }
  function onListChange(e) {
    const inp = e.target.closest('[data-cfg-key]');
    if (!inp) return;
    const wrap = inp.closest('[data-pl-cfg-for]');
    if (!wrap) return;
    const id = wrap.dataset.plCfgFor;
    const it = PluginHost.get(id);
    if (!it) return;
    const patch = {};
    wrap.querySelectorAll('[data-cfg-key]').forEach(function (el) {
      const k = el.dataset.cfgKey;
      if (el.type === 'checkbox') patch[k] = el.checked;
      else if (el.type === 'number') patch[k] = Number(el.value);
      else patch[k] = el.value;
    });
    Promise.resolve(PluginHost.setConfig(id, patch)).then(function (r) {
      if (r && r.ok) toast('配置已保存' + (it.running ? '并热重载' : ''));
      else toast('配置没生效：' + ((r && r.error) || '未知错误'));
      scheduleRender();
    });
  }

  /* ---------------- 导入 ---------------- */
  function onFilePicked() {
    const f = els.file.files && els.file.files[0];
    els.file.value = '';
    if (!f) return;
    const rd = new FileReader();
    rd.onload = function () {
      const text = String(rd.result || '');
      const meta = PluginHost.parseBundleText(text);
      if (!meta) { toast('这个文件没有 wb-plugin 头部（/* wb-plugin: {…} */），不是插件包'); return; }
      if (!meta.id || !PluginHost.ID_RE.test(String(meta.id))) { toast('插件包里的 id 不合法：' + (meta.id || '（空）')); return; }
      pendingImport = { text: text, meta: meta };
      if (els.modal.hidden) openModal('list'); else setTab('list');
      renderList();
    };
    rd.readAsText(f);
  }
  function onPendingClick(e) {
    const ok = e.target.closest('#plImportOk'), cancel = e.target.closest('#plImportCancel');
    if (cancel) { pendingImport = null; renderList(); return; }
    if (!ok || !pendingImport) return;
    const m = pendingImport.meta;
    const text = pendingImport.text;
    pendingImport = null;
    const nm = m.name || m.id;
    Promise.resolve(PluginHost.importBundle(text, { enable: true })).then(function (r) {
      if (r && r.ok) toast('已导入并启用「' + nm + '」');
      else toast('导入失败：' + ((r && r.error) || '未知错误'));
      renderAll();
    });
  }

  /* ---------------- 工坊 ---------------- */
  function readChecked(box) {
    const out = [];
    box.querySelectorAll('input[type=checkbox]').forEach(function (c) { if (c.checked) out.push(c.dataset.inj || c.dataset.perm); });
    return out;
  }
  function setChecked(box, vals) {
    box.querySelectorAll('input[type=checkbox]').forEach(function (c) {
      c.checked = (vals || []).indexOf(c.dataset.inj || c.dataset.perm) >= 0;
    });
  }
  function updateCodeInfo() {
    const v = els.spCode.value || '';
    els.spCodeInfo.textContent = (v ? v.split('\n').length : 0) + ' 行 · ' + v.length + ' 字符';
  }
  function setStatus(msg, cls) {
    els.spStatus.textContent = msg || '';
    els.spStatus.className = 'plug-status' + (cls ? ' ' + cls : '');
  }
  function resetStudio() {
    editingId = '';
    els.spTitle.textContent = '新建插件';
    els.spId.value = ''; els.spName.value = ''; els.spVer.value = '0.1.0'; els.spDesc.value = '';
    els.spId.readOnly = false;
    setChecked(els.spInject, []); setChecked(els.spPerms, []);
    els.spSchema.value = ''; els.spCode.value = ''; els.spTpl.value = '';
    updateCodeInfo();
    setStatus('', '');
    const d = loadDraft();
    if (d && !d.editingId && d.code) {
      els.spId.value = d.id || ''; els.spName.value = d.name || ''; els.spVer.value = d.ver || '0.1.0'; els.spDesc.value = d.desc || '';
      els.spSchema.value = d.schema || ''; els.spCode.value = d.code || '';
      setChecked(els.spInject, d.inject || []); setChecked(els.spPerms, d.perms || []);
      updateCodeInfo();
      setStatus('已恢复上次未保存的草稿', 'warn');
    }
  }
  function openStudio(id) {
    if (!els) return;
    if (id && PluginHost.get(id)) {
      const it = PluginHost.get(id);
      editingId = id;
      els.spTitle.textContent = '编辑：' + it.name;
      els.spId.value = it.id; els.spId.readOnly = true;
      els.spName.value = it.name; els.spVer.value = it.version; els.spDesc.value = it.desc || '';
      setChecked(els.spInject, it.inject); setChecked(els.spPerms, it.permissions);
      els.spSchema.value = schemaToText(it.configSchema);
      els.spCode.value = it.code; els.spTpl.value = '';
      updateCodeInfo();
      setStatus(it.running ? '正在运行 · 保存 = 热重载（失败自动回滚旧版）' : '已停用 · 保存并试跑会启用它', '');
    } else {
      resetStudio();
    }
    setTab('studio');
    try { els.paneStudio.scrollTop = 0; } catch (e) {}
  }
  function applyTemplate() {
    const key = els.spTpl.value;
    if (!key || !TPL[key]) { toast('先在下拉框里选一个模板'); return; }
    if (editingId) { toast('模板只用于新建插件；编辑已有插件请直接改代码（或点「＋ 新建」）'); return; }
    const t = TPL[key];
    els.spId.value = t.id; els.spName.value = t.name; els.spVer.value = '0.1.0'; els.spDesc.value = t.desc || '';
    setChecked(els.spInject, t.inject); setChecked(els.spPerms, t.permissions);
    els.spSchema.value = t.schema || ''; els.spCode.value = t.code || '';
    updateCodeInfo();
    setStatus('已套用模板「' + t.name + '」· 可改 id / 名称 / 代码后保存并试跑', '');
    saveDraftSoon();
  }
  function saveStudio() {
    if (!els) return;
    const id = String(els.spId.value || '').trim().toLowerCase();
    if (!PluginHost.ID_RE.test(id)) { setStatus('✗ id 需要小写字母开头，只含小写字母 / 数字 / 连字符，2–24 位', 'err'); try { els.spId.focus(); } catch (e) {} return; }
    if (editingId && id !== editingId) { setStatus('✗ 编辑已有插件时不能改 id（想换 id 请点「＋ 新建」）', 'err'); return; }
    if (!editingId && PluginHost.get(id)) { setStatus('✗ 已有同名 id 的插件「' + id + '」，换个 id，或在列表里点「编辑」', 'err'); return; }
    let schema;
    try { schema = parseSchema(els.spSchema.value); }
    catch (e) { setStatus('✗ ' + e.message, 'err'); return; }
    const code = els.spCode.value || '';
    if (!code.trim()) { setStatus('✗ 先写一点插件代码（或选个模板）', 'err'); return; }
    const existing = PluginHost.get(id);
    const meta = {
      id: id,
      name: String(els.spName.value || '').trim() || id,
      version: String(els.spVer.value || '').trim() || '0.1.0',
      author: '我',
      desc: String(els.spDesc.value || '').trim(),
      inject: readChecked(els.spInject),
      permissions: readChecked(els.spPerms),
      configSchema: schema,
      config: existing ? existing.config : undefined
    };
    setStatus('正在沙箱里试跑…', '');
    Promise.resolve(PluginHost.saveItem(meta, code, { tryRun: true, enable: true })).then(function (r) {
      if (!els) return;
      if (!r || !r.ok) {
        const msg = (r && r.error) || '未知错误';
        setStatus('✗ ' + msg, 'err');
        toast('没保存：' + msg);
        return;
      }
      editingId = id;
      els.spId.readOnly = true;
      els.spTitle.textContent = '编辑：' + ((r.item && r.item.name) || id);
      setStatus('✓ 已保存并试跑 · 在沙箱里运行中（热重载成功）', 'ok');
      clearDraft();
      toast('已保存并试跑「' + ((r.item && r.item.name) || id) + '」');
      renderAll();
    });
  }
  function restoreSaved() {
    if (!els) return;
    if (editingId && PluginHost.get(editingId)) { openStudio(editingId); setStatus('已恢复为当前保存的版本', ''); toast('已恢复为已保存的版本'); }
    else { toast('还没有已保存的版本可恢复'); }
  }
  function exportFromStudio() {
    const id = String(els.spId.value || '').trim().toLowerCase();
    const code = els.spCode.value || '';
    if (!code.trim()) { toast('代码是空的，没东西可导出'); return; }
    let schema = {};
    try { schema = parseSchema(els.spSchema.value); } catch (e) { toast('配置项有错，先改好再导出：' + e.message); return; }
    const meta = {
      id: id || 'my-plugin', name: String(els.spName.value || '').trim() || id || '未命名插件',
      version: String(els.spVer.value || '').trim() || '0.1.0', author: '我', desc: String(els.spDesc.value || '').trim(),
      inject: readChecked(els.spInject), permissions: readChecked(els.spPerms), configSchema: schema
    };
    const text = '/* wb-plugin: ' + JSON.stringify(meta) + ' */\n' + code.replace(/^\s*\/\*\s*wb-plugin:[\s\S]*?\*\/\s*/, '') + '\n';
    download((PluginHost.ID_RE.test(id) ? id : 'my-plugin') + '.wbplug.js', text);
    toast('已导出 ' + (PluginHost.ID_RE.test(id) ? id : 'my-plugin') + '.wbplug.js');
  }
  function download(name, text) {
    const blob = new Blob([text], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1500);
  }

  /* ---------------- 草稿 ---------------- */
  function saveDraftSoon() {
    clearTimeout(draftT);
    draftT = setTimeout(saveDraft, 450);
  }
  function saveDraft() {
    if (!els) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        editingId: editingId, at: Date.now(),
        id: els.spId.value, name: els.spName.value, ver: els.spVer.value, desc: els.spDesc.value,
        schema: els.spSchema.value, inject: readChecked(els.spInject), perms: readChecked(els.spPerms),
        code: els.spCode.value
      }));
    } catch (e) {}
  }
  function loadDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      if (d && typeof d === 'object' && d.code && Date.now() - (Number(d.at) || 0) < 7 * 86400000) return d;
    } catch (e) {}
    return null;
  }
  function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) {} }

  /* ---------------- 日志 ---------------- */
  function renderLogs() {
    if (!els || !els.log) return;
    const logs = PluginHost.logs().slice(-40).reverse();
    if (!logs.length) { els.log.innerHTML = '<p class="pl-log-empty">运行日志：启用 / 停用 / 插件里的 ctx.log 与报错会出现在这里</p>'; return; }
    els.log.innerHTML = logs.map(function (l) {
      const cls = l.level === 'error' ? ' err' : (l.level === 'ok' ? ' ok' : (l.level === 'warn' ? ' warn' : ''));
      return '<p class="pl-log' + cls + '"><i>' + fmtTime(l.t) + '</i><b>' + esc(l.id) + '</b>' + esc(l.msg) + '</p>';
    }).join('');
  }

  /* ---------------- 顶栏按钮 / 右侧面板 ---------------- */
  function syncTopButtons() {
    const actions = document.querySelector('.top-actions');
    const anchor = document.querySelector('.top-actions .top-icons') || $('plugBtn');
    if (!actions || !anchor) return;
    actions.querySelectorAll('.plug-btn').forEach(function (b) { b.remove(); });
    PluginHost.buttons().forEach(function (bt) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pill plug-btn';
      b.dataset.pluginBtn = bt.pluginId + ':' + bt.id;
      b.textContent = bt.label;
      b.title = bt.title || ('插件「' + bt.pluginId + '」的按钮');
      b.addEventListener('click', function () {
        try { if (typeof bt.onClick === 'function') bt.onClick(); }
        catch (e) { PluginHost.toast('按钮出错：' + ((e && e.message) || e)); }
      });
      actions.insertBefore(b, anchor);
    });
  }
  function syncDock(fromRender) {
    if (!els) return;
    const panels = PluginHost.panels();
    if (!panels.length) {
      if (!els.dock.hidden) closeDock();
      els.dockTabs.innerHTML = '';
      return;
    }
    if (dockKey && !panels.some(function (p) { return p.key === dockKey; })) {
      closeDock();
    }
    els.dockTabs.innerHTML = panels.map(function (p) {
      return '<button class="plug-dtab' + (p.key === dockKey ? ' on' : '') + '" type="button" data-pl-panel="' + esc(p.key) + '">' + esc(p.title) + '</button>';
    }).join('');
    if (!els.dock.hidden && dockKey) {
      const p = panels.filter(function (x) { return x.key === dockKey; })[0];
      if (p) mountPanel(p);
    }
  }
  function mountPanel(p) {
    if (!els) return;
    if (dockDispose) { try { dockDispose(); } catch (e) {} dockDispose = null; }
    els.dockBody.innerHTML = '';
    if (!p) return;
    const mount = document.createElement('div');
    mount.className = 'plug-panel';
    els.dockBody.appendChild(mount);
    /* 0.18：面板真正渲染在插件的沙箱 iframe 里；宿主只把沙箱窗口「传送」到这个占位块上方 */
    if (window.PluginHost && PluginHost.mountPanel) PluginHost.mountPanel(p.key, mount);
    else mount.innerHTML = '<p class="pl-err">插件宿主不支持沙箱面板</p>';
  }
  function openPanel(key) {
    if (!els) return;
    const panels = PluginHost.panels();
    const p = panels.filter(function (x) { return x.key === key; })[0];
    if (!p) { toast('找不到这个插件面板（插件可能已停用）'); return; }
    dockKey = key;
    els.dock.hidden = false;
    void els.dock.offsetWidth;
    els.dock.classList.add('open');
    syncDock();
    lock();
  }
  function closeDock() {
    if (!els) return;
    if (dockDispose) { try { dockDispose(); } catch (e) {} dockDispose = null; }
    if (window.PluginHost && PluginHost.unmountPanel) { try { PluginHost.unmountPanel(); } catch (e) {} }
    els.dock.classList.remove('open');
    els.dock.hidden = true;
    dockKey = '';
    els.dockBody.innerHTML = '';
    els.dockTabs.innerHTML = '';
    lock();
  }

  /* ---------------- 弹窗开关 ---------------- */
  function openModal(tabName) {
    init();
    if (!els) return;
    tab = tabName === 'studio' ? 'studio' : 'list';
    if (tab === 'studio' && !editingId && !els.spId.value) resetStudio();
    els.modal.hidden = false;
    void els.modal.offsetWidth;
    els.modal.classList.add('open');
    syncTabDom();
    renderAll();
    lock();
  }
  function closeModal() {
    if (!els) return;
    els.modal.classList.remove('open');
    pendingImport = null;
    setTimeout(function () {
      if (els && els.modal.classList.contains('open')) return;
      if (els) els.modal.hidden = true;
      lock();
    }, 200);
  }

  /* ---------------- 导出 ---------------- */
  return {
    init: init,
    openModal: openModal,
    closeModal: closeModal,
    openStudio: openStudio,
    openPanel: openPanel,
    closeDock: closeDock,
    isOpen: function () { return !!(els && els.modal.classList.contains('open')); },
    _debug: {
      state: function () {
        if (!els) return null;
        return {
          open: els.modal.classList.contains('open'), tab: tab, editingId: editingId,
          status: els.spStatus.textContent, statusCls: els.spStatus.className,
          code: els.spCode.value, schema: els.spSchema.value,
          dockOpen: !els.dock.hidden, dockKey: dockKey,
          pending: pendingImport ? pendingImport.meta.id : null
        };
      },
      setTab: setTab, renderAll: renderAll
    }
  };
})();
(function () {
  function go() { if (window.PluginStudio && window.PluginHost) PluginStudio.init(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
})();
