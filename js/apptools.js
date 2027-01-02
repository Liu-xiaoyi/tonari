/* =========================================================
   Tonari · 全应用操控工具（0.32）
   让 Agent 能碰到整个 APP：界面 / 设置 / 接口 & MCP 配置 / 游戏区 / 档案 / 本地存储 / 数据目录 / 重启
   挂在 window.AppTools；Agent 通过 toolDefs() / isTool() / runTool() 接入
   ========================================================= */
window.AppTools = (function () {
  'use strict';
  const VERSION = '0.32.1';

  const $ = (s, r) => { try { return (r || document).querySelector(s); } catch (e) { return null; } };
  const $$ = (s, r) => { try { return Array.prototype.slice.call((r || document).querySelectorAll(s)); } catch (e) { return []; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function clip(s, n) { s = String(s == null ? '' : s); n = n || 400; return s.length > n ? s.slice(0, n) + '…（共 ' + s.length + ' 字）' : s; }
  function fmtSize(n) { n = Number(n) || 0; if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB'; if (n >= 1024) return Math.round(n / 1024) + ' KB'; return n + ' B'; }
  function toast(msg) { try { if (window.Workbench && Workbench.bridge && Workbench.bridge.toast) { Workbench.bridge.toast(msg); return; } } catch (e) {} try { if (window.toast) window.toast(msg); } catch (e2) {} }
  function okRes(summary, text, extra) { return Object.assign({ ok: true, summary: summary, text: text }, extra || {}); }
  function failRes(msg, summary) { return { ok: false, summary: summary || msg, text: '错误：' + String(msg || '操作失败') }; }

  /* ---------------- 工具定义 ---------------- */
  const S = (name, description, properties, required) => ({
    type: 'function',
    function: { name: name, description: description, parameters: { type: 'object', properties: properties || {}, required: required || [] } }
  });
  const TOOLS = [
    S('ui', '操作整个 APP 的界面（真实点击 / 填表 / 打开面板 / 滚轮 / 执行页面 JS）。action=snapshot 先看当前界面：返回所有可见按钮、输入框、下拉框的 ref 与文字，以及打开的面板状态；然后 click 传 ref / selector / text，fill 传 ref 或 selector + value（自动派发 input/change），open 打开设置 / 接口设置 / 玩法工坊 / 伙伴区 / 千核市 / 第 1 天之后 / 夜巡 / 侧栏预览 / 工作区 / 插件 / 卡包 / 档案 / 异档等，close 关闭面板，scroll 滚动窗口或元素，eval 在页面上下文执行一段 JS（可返回可序列化值，能访问 Workbench / Settings / GameShop / Party 等所有全局），wait 等待毫秒。', {
      action: { type: 'string', enum: ['snapshot', 'click', 'fill', 'open', 'close', 'scroll', 'eval', 'wait'], description: '操作类型' },
      ref: { type: 'string', description: 'snapshot 返回的元素 ref（如 w12）' },
      selector: { type: 'string', description: 'CSS 选择器（与 ref 二选一）' },
      text: { type: 'string', description: 'click 时按可见文字匹配；或 snapshot 的过滤关键词' },
      value: { type: 'string', description: 'fill 时要填入的值（select 也可传选项文字）' },
      target: { type: 'string', description: 'open / close / scroll 的目标：settings / api / gameshop / party / town / city / mind / duel / preview / workspace / plugins / packs / archive / profile / workbench / modal / all' },
      tab: { type: 'string', description: 'open settings 时可指定分页：general / profile / look / agent / schedule / mcp / chat / models / desktop / keys / data / about' },
      path: { type: 'string', description: 'open preview 时的文件路径' },
      scope: { type: 'string', description: 'snapshot 限定区域（CSS 选择器，可选）' },
      max: { type: 'integer', description: 'snapshot 最多返回多少个元素（默认 160，最大 300）' },
      code: { type: 'string', description: 'eval 时在页面里执行的 JS 代码（可 return 值，支持 await）' },
      ms: { type: 'integer', description: 'wait 毫秒（100–5000）' },
      amount: { type: 'integer', description: 'scroll 滚动像素（默认 600）' }
    }, ['action']),
    S('app_settings', '读写 APP 的设置中心（设置 → 通用/外观/智能体/对话等，即 ai-wb-ui-v1）。action=get 返回完整设置（自定义背景图片数据会省略）；action=set 传 patch（如 {"look":{"theme":"light","accent":"violet"},"chat":{"showCost":false},"agent":{"maxSteps":80}}）深合并后立即生效并保存；action=reset 恢复默认设置。', {
      action: { type: 'string', enum: ['get', 'set', 'reset'], description: '操作' },
      patch: { type: 'object', description: 'action=set 时要合并的设置片段（结构与 Settings.get() 相同）' }
    }, ['action']),
    S('app_config', '读写 APP 的各类配置与数据。target 取值：desktop（desktop-config.json：窗口/桌宠/工作区/desktop 选项）；llm（各角色接口配置：preset/baseUrl/model/key/think/effort/vision，默认把 key 打码）；mcp（已配置的 MCP 服务器与运行状态；action=import 可传 json 文本，支持 {"mcpServers":{...}}；connect/disconnect 传 id）；storage（当前档案的 localStorage 键值：list/get/set/remove，支持通配 prefix，get 对密钥默认打码）；gameshop（玩法工坊槽位状态）；party（伙伴区状态）；profile（档案列表 / switch / create）；logs（最近审计日志）。action=get 读；set 写（desktop 传 patch，llm 传 id+patch，storage 传 key+value，mcp 传 server 对象新增/更新）；remove 删（storage key / mcp id / profile id）。', {
      action: { type: 'string', enum: ['get', 'set', 'remove', 'import', 'connect', 'disconnect'], description: '操作' },
      target: { type: 'string', enum: ['desktop', 'llm', 'mcp', 'storage', 'gameshop', 'party', 'profile', 'logs'], description: '目标类别' },
      id: { type: 'string', description: 'llm 角色 id / mcp 服务器 id / profile id' },
      key: { type: 'string', description: 'storage 的键名（list 时可传 prefix 过滤）' },
      value: { type: 'string', description: 'storage 写入的值（字符串；对象会自动 JSON 化）' },
      patch: { type: 'object', description: 'desktop / llm / mcp 的修改片段' },
      server: { type: 'object', description: 'mcp action=set 时的服务器定义（id/name/command/args/env/cwd/auto）' },
      json: { type: 'string', description: 'mcp action=import 时的 JSON 文本（支持 {"mcpServers":{...}} 或单个服务器对象）' },
      reveal: { type: 'boolean', description: '为 true 时 get 不打码 API Key / 密钥' },
      max: { type: 'integer', description: 'storage get 返回的最大字符数（默认 8000）' },
      prefix: { type: 'string', description: 'storage list 的键名前缀过滤（可选）' }
    }, ['action', 'target']),
    S('app_game', '读写游戏区（玩法工坊 5 个槽位 + 游戏存档）。action=list 查看槽位是否被自定义替换 / 正在玩什么 / 存档键；action=open 打开游戏（slot=shop 开工坊弹窗；slot=town/city/mind/ledger/party 打开对应游戏）；action=set 把自定义游戏放进槽位（传 slot + html 或 path（工作区 html 文件）或 share（WBGAME1 分享码 / .wbgame JSON 文本），可选 name）；action=restore 恢复默认（slot）；action=close 退出当前游戏/关闭工坊。游戏存档可用 app_config target=storage 读写（键名以 ai- 开头，如 ai-town-v1）。', {
      action: { type: 'string', enum: ['list', 'open', 'set', 'restore', 'close'], description: '操作' },
      slot: { type: 'string', description: '槽位：town / city / mind / ledger / party；open 时传 shop 打开玩法工坊弹窗' },
      html: { type: 'string', description: 'action=set 时的完整 HTML（与 path / share 三选一）' },
      path: { type: 'string', description: 'action=set 时从工作区读取 .html 文件路径' },
      share: { type: 'string', description: 'action=set 时的分享码或 .wbgame JSON 文本' },
      name: { type: 'string', description: '自定义游戏名称（可选）' }
    }, ['action']),
    S('app_control', '控制 APP 本身。action=info 查看版本 / 面板状态 / 工作区 / 数据目录 / 运行时；reload 刷新界面；relaunch 完全重启应用；quit 退出应用（下次手动启动）；open_data 打开数据目录；set_workspace 更换工作区目录（dir 必填，copy=true 时把旧工作区文件复制过去）；set_data_dir 更换应用数据目录（dir 必填，move=true 搬迁现有数据，完成后自动重启；dir 传空恢复默认位置）；export_backup 把当前档案全部数据导出到工作区「备份/」；import_backup 从工作区 JSON 备份恢复（path 必填，会刷新页面）；runtime 查看 Node / Python 等运行时与便携运行时目录。', {
      action: { type: 'string', enum: ['info', 'reload', 'relaunch', 'quit', 'open_data', 'set_workspace', 'set_data_dir', 'export_backup', 'import_backup', 'runtime'], description: '操作' },
      dir: { type: 'string', description: 'set_workspace / set_data_dir 的目标目录（绝对路径；数据目录传空 = 恢复默认）' },
      copy: { type: 'boolean', description: 'set_workspace 时是否把旧工作区文件复制到新目录（默认 false）' },
      move: { type: 'boolean', description: 'set_data_dir 时是否搬迁现有数据（默认 true）' },
      path: { type: 'string', description: 'import_backup 时的工作区 JSON 路径' }
    }, ['action'])
  ];

  /* ---------------- 通用界面状态 ---------------- */
  function isVisible(el) {
    if (!el || el.nodeType !== 1 || el.hidden) return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    } catch (e) { return false; }
    const r = el.getBoundingClientRect();
    /* 0.32：不按视口裁剪——弹窗 / 设置分页可滚动，AI 需要看到折叠区下方的控件；真正的隐藏元素 rect 为 0 */
    return r.width >= 2 && r.height >= 2;
  }
  function labelOf(el) {
    const tag = el.tagName.toLowerCase();
    let t = el.getAttribute('aria-label') || el.getAttribute('title') || '';
    if (!t) {
      if (tag === 'input' || tag === 'textarea' || tag === 'select') t = el.getAttribute('placeholder') || el.name || el.id || '';
      else t = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return String(t || '').replace(/\s+/g, ' ').trim().slice(0, 44);
  }
  const INTER_SEL = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="menuitem"], [role="tab"], [role="switch"], [role="checkbox"], [aria-haspopup], [data-act], [data-dact], [data-mcp-act], [data-gs], [data-pf-act], [data-wb-ref], .wb-pcard';
  let refMap = new Map();
  let refSeq = 0;
  function panelState() {
    const s = {};
    try { s.workbench = !!(window.Workbench && Workbench.isOpen()); } catch (e) {}
    try { s.char = window.Workbench ? Workbench.getChar() : ''; } catch (e) {}
    try { s.busy = !!(window.Workbench && Workbench._debug && Workbench._debug.state && Workbench._debug.state().busy); } catch (e) {}
    try { s.settings = !!(window.Settings && Settings.isOpen()) ? ('open:' + Settings.currentTab()) : false; } catch (e) {}
    try { s.preview = !!(window.Preview && Preview.isOpen()) ? ('open:' + Preview.current()) : false; } catch (e) {}
    try { s.party = window.Party && Party._debug ? Party._debug.state().view : false; } catch (e) {}
    try { s.gameshop = window.GameShop ? { open: GameShop.isOpen(), playing: GameShop.isPlaying() } : false; } catch (e) {}
    try { s.town = !!(window.Town && Town.isOpen()); s.city = !!(window.City && City.isOpen()); s.mind = !!(window.Mind && Mind.isOpen()); } catch (e) {}
    try { s.workspace = !!(window.Workspace && Workspace.isModalOpen && Workspace.isModalOpen()); } catch (e) {}
    try { s.plugins = !!(window.PluginStudio && PluginStudio.isOpen()); } catch (e) {}
    try { s.packs = !!(window.PackUI && PackUI._debug && PackUI._debug.modalOpen && PackUI._debug.modalOpen()); } catch (e) {}
    return s;
  }
  function snapshot(args) {
    args = args || {};
    let root = document, focusNote = '';
    if (args.scope && args.scope !== 'all') { const sc = $(args.scope); if (sc) root = sc; }
    else if (!args.scope) {
      /* 有打开的弹窗时默认只看最上层弹窗，避免背景元素刷屏；传 scope:///all/// 看整页 */
      const opens = $$('.modal.open');
      if (opens.length) { root = opens[opens.length - 1]; focusNote = '（当前焦点：弹窗 ' + (root.id || root.className) + '；传 scope:all 可看整页）\n'; }
    }
    const max = Math.max(10, Math.min(300, Number(args.max) || 160));
    const q = String(args.text || '').trim().toLowerCase();
    refMap = new Map(); refSeq = 0;
    const all = [];
    let list;
    try { list = $$(INTER_SEL, root); } catch (e) { list = []; }
    const seen = new Set();
    const pushEl = (el) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      if (!isVisible(el)) return;
      // 跳过被祖先按钮包住的内部元素（只保留最外层可交互）
      if (el.tagName === 'A' && el.closest && el.closest('button')) return;
      const lbl = labelOf(el);
      if (q && !(lbl + ' ' + (el.id || '') + ' ' + (el.getAttribute('data-act') || '')).toLowerCase().includes(q)) return;
      all.push(el);
    };
    list.forEach(pushEl);
    // 页面上带 data-wb-ref 的旧引用也补上
    const out = [];
    for (let i = 0; i < all.length && out.length < max; i++) {
      const el = all[i];
      const ref = 'w' + (++refSeq);
      try { el.setAttribute('data-wb-ref', ref); } catch (e) {}
      refMap.set(ref, el);
      const tag = el.tagName.toLowerCase();
      const bits = ['[' + ref + ']', tag + (el.id ? '#' + el.id : '')];
      const type = el.getAttribute('type');
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        bits.push(type || (tag === 'textarea' ? 'textarea' : tag));
        let v = '';
        try { v = el.value == null ? '' : String(el.value); } catch (e) {}
        if (type === 'password') v = v ? '••••••' : '';
        if (tag === 'select') {
          const opt = el.options && el.options[el.selectedIndex];
          bits.push('值="' + clip((opt ? opt.text : v), 40) + '"');
        } else if (v) bits.push('值="' + clip(v, 60) + '"');
        const ph = el.getAttribute('placeholder');
        if (ph) bits.push('占位="' + clip(ph, 44) + '"');
      } else {
        const lbl = labelOf(el);
        if (lbl) bits.push('"' + lbl + '"');
      }
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') bits.push('(禁用)');
      if (type === 'checkbox' || type === 'radio') bits.push(el.checked ? '(已选)' : '(未选)');
      if (el.getAttribute('aria-pressed') === 'true') bits.push('(按下)');
      const da = el.getAttribute('data-act') || el.getAttribute('data-dact') || el.getAttribute('data-mcp-act') || el.getAttribute('data-gs');
      if (da && !el.id) bits.push('{' + da + '}');
      out.push(bits.join(' '));
    }
    let textSnippet = '';
    if (args.include_text !== false) {
      try {
        const host = root === document ? (document.querySelector('.modal.open .modal-card, .gs-card, .wb-main') || document.body) : root;
        textSnippet = String(host.innerText || '').replace(/\n{2,}/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, 900);
      } catch (e) {}
    }
    const head = focusNote + '界面状态：' + JSON.stringify(panelState()) + '\n可见交互元素 ' + out.length + (all.length > max ? (' / 共 ' + all.length + '（已截断）') : '') + ' 个：';
    return okRes('ui · snapshot · ' + out.length + ' 个元素', head + '\n' + out.join('\n') + (textSnippet ? '\n\n--- 可见文字（前 900 字）---\n' + textSnippet : ''));
  }
  function candidates(root) { try { return $$(INTER_SEL, root || document).filter(isVisible); } catch (e) { return []; } }
  function resolveEl(args) {
    args = args || {};
    if (args.ref) {
      const key = String(args.ref).replace(/^\[|\]$/g, '');
      let el = refMap.get(key);
      if (!el) el = document.querySelector('[data-wb-ref="' + key.replace(/"/g, '') + '"]');
      if (el) return el;
    }
    if (args.selector) {
      try { const el = document.querySelector(String(args.selector)); if (el) return el; } catch (e) {}
    }
    const txt = String(args.text || '').trim();
    if (txt) {
      const list = candidates();
      const low = txt.toLowerCase();
      let hit = list.find((el) => labelOf(el).toLowerCase() === low);
      if (!hit) hit = list.find((el) => (labelOf(el) + ' ' + String(el.innerText || '')).toLowerCase().includes(low));
      if (hit) return hit;
    }
    if (args.selector) {
      // 不要求可见（可能要先滚到视野 / 隐藏元素）
      try { return document.querySelector(String(args.selector)); } catch (e2) {}
    }
    return null;
  }
  async function uiAction(args) {
    const act = String((args && args.action) || '').toLowerCase();
    if (act === 'snapshot') return snapshot(args);
    if (act === 'wait') { const ms = Math.max(100, Math.min(5000, Number(args.ms) || 500)); await sleep(ms); return okRes('ui · wait ' + ms + 'ms', '已等待 ' + ms + ' 毫秒。当前状态：' + JSON.stringify(panelState())); }
    if (act === 'eval') {
      const code = String(args.code || '');
      if (!code.trim()) return failRes('eval 需要 code');
      try {
        const fn = new Function('return (async () => {\n' + code + '\n})()');
        const v = await fn();
        let out;
        try { out = typeof v === 'string' ? v : JSON.stringify(v, null, 2); } catch (e) { out = String(v); }
        if (out == null) out = '（undefined）';
        return okRes('ui · eval 完成', clip(out, 12000));
      } catch (e) { return failRes('页面 JS 执行出错：' + String((e && e.stack) || (e && e.message) || e)); }
    }
    if (act === 'open') return openTarget(args);
    if (act === 'close') return closeTarget(args);
    if (act === 'click') {
      const el = resolveEl(args);
      if (!el) return failRes('没找到要点的元素（先 ui snapshot 看 ref，或传 text / selector）');
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') return failRes('元素处于禁用状态：' + labelOf(el));
      const lbl = labelOf(el) || el.id || el.tagName;
      try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) {}
      await sleep(40);
      try { el.click(); } catch (e2) { try { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); } catch (e3) { return failRes('点击失败：' + ((e2 && e2.message) || e2)); } }
      await sleep(320);
      let extra = '';
      try {
        if (window.Settings && Settings.isOpen()) extra = ' · 设置当前分页：' + Settings.currentTab();
        else if (window.Workbench && !Workbench.isOpen()) extra = '';
      } catch (e) {}
      return okRes('ui · click 「' + clip(lbl, 30) + '」', '已点击「' + clip(lbl, 60) + '」。界面状态：' + JSON.stringify(panelState()) + extra);
    }
    if (act === 'fill') {
      const el = resolveEl(args);
      if (!el) return failRes('没找到要填写的输入框 / 下拉框（先 ui snapshot 看 ref，或传 selector）');
      if (el.disabled || el.readOnly) return failRes('这个输入框不可编辑：' + labelOf(el));
      const val = args.value == null ? '' : String(args.value);
      const tag = el.tagName.toLowerCase();
      const type = String(el.getAttribute('type') || '').toLowerCase();
      try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
      try { el.focus({ preventScroll: true }); } catch (e) {}
      if (tag === 'select') {
        const opts = Array.prototype.slice.call(el.options || []);
        let hit = opts.find((o) => o.value === val) || opts.find((o) => String(o.text || '').trim() === val) || opts.find((o) => String(o.text || '').toLowerCase().includes(val.toLowerCase()));
        if (!hit) return failRes('下拉框里没有选项「' + val + '」。可选：' + opts.map((o) => o.value + '=' + o.text).join(' / '));
        el.value = hit.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return okRes('ui · fill 下拉框', '已选择「' + hit.text + '」（value=' + hit.value + '）');
      }
      if (tag === 'input' && (type === 'checkbox' || type === 'radio')) {
        const want = !/^(false|0|no|off|否|不)$/i.test(val);
        if (!!el.checked !== want) el.click();
        return okRes('ui · fill 勾选框', '已' + (want ? '勾选' : '取消勾选') + '「' + labelOf(el) + '」');
      }
      if (tag === 'input' || tag === 'textarea') {
        const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const desc = Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && desc.set) desc.set.call(el, val); else el.value = val;
      } else if (el.isContentEditable) {
        el.textContent = val;
      } else {
        return failRes('这个元素不能填写（' + tag + '）');
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (args.blur !== false) { try { el.blur(); } catch (e) {} }
      await sleep(120);
      return okRes('ui · fill 「' + clip(labelOf(el), 28) + '」', '已把「' + clip(labelOf(el), 50) + '」填为：' + clip(val, 200));
    }
    if (act === 'scroll') {
      let el = null;
      const sel = args.selector || '';
      if (sel && sel !== 'window' && sel !== 'page') el = $(sel);
      const amount = Number(args.amount) || 600;
      if (el) {
        el.scrollTop += amount;
        await sleep(80);
        return okRes('ui · scroll', '已滚动元素 ' + sel + ' → scrollTop=' + Math.round(el.scrollTop) + ' / ' + Math.round(el.scrollHeight));
      }
      window.scrollBy(0, amount);
      await sleep(80);
      return okRes('ui · scroll', '已滚动页面 ' + amount + 'px');
    }
    return failRes('ui 的 action 只能是 snapshot / click / fill / open / close / scroll / eval / wait');
  }

  async function openTarget(args) {
    const t = String(args.target || '').toLowerCase();
    const tab = args.tab ? String(args.tab) : '';
    try {
      if (t === 'workbench') { if (window.Workbench) Workbench.open(); }
      else if (t === 'settings') { if (!window.Settings) return failRes('设置模块未加载'); Settings.open(tab || undefined); }
      else if (t === 'api' || t === 'api-settings' || t === 'interface') {
        if (!window.Workbench) return failRes('工作台模块未加载');
        Workbench.open(); await sleep(260); Workbench.openApiFor(Workbench.getChar());
      }
      else if (t === 'gameshop' || t === 'games' || t === 'workshop') { if (!window.GameShop) return failRes('玩法工坊模块未加载'); GameShop.open(); }
      else if (t === 'party') { if (!window.Party) return failRes('伙伴区模块未加载'); Party.open(); }
      else if (t === 'preview') {
        if (!window.Preview) return failRes('预览模块未加载');
        if (args.path) Preview.open(String(args.path)); else Preview.toggle();
      }
      else if (t === 'workspace') { if (window.Workbench) Workbench.open(); await sleep(200); if (window.Workspace && Workspace.openModal) Workspace.openModal(); else return failRes('工作区模块未加载'); }
      else if (t === 'plugins') { if (window.PluginStudio) PluginStudio.openModal('list'); else return failRes('插件模块未加载'); }
      else if (t === 'packs' || t === 'cardpack') { if (window.Workbench) Workbench.open(); await sleep(200); if (window.PackUI) PackUI.openModal(); else return failRes('卡包模块未加载'); }
      else if (t === 'archive') {
        if (window.Workbench) Workbench.open(); await sleep(260);
        const b = $('#wbArchive'); if (b) b.click(); else if (window.Mind) Mind.openArchive();
      }
      else if (t === 'profile') { const b = $('#profileBtn'); if (b) b.click(); else { Settings.open('profile'); } }
      else if (t === 'town') { if (window.Town) Town.open({ town: true }); else return failRes('千核市模块未加载'); }
      else if (t === 'city') { if (window.City) City.open({ from: 'ui' }); else return failRes('第 1 天之后模块未加载'); }
      else if (t === 'mind') { if (window.Mind) Mind.openArchive(); else return failRes('夜巡模块未加载'); }
      else if (t === 'duel' || t === 'ledger') { if (window.Mind && Mind.openArchive) Mind.openArchive(); else return failRes('夜巡模块未加载'); }
      else return failRes('open 不支持的目标：' + t + '（可用：settings/api/gameshop/party/town/city/mind/preview/workspace/plugins/packs/archive/profile/workbench）');
      await sleep(300);
      return okRes('ui · open ' + t, '已打开「' + t + '」。界面状态：' + JSON.stringify(panelState()));
    } catch (e) { return failRes('打开失败：' + ((e && e.message) || e)); }
  }
  async function closeTarget(args) {
    const t = String(args.target || 'modal').toLowerCase();
    try {
      if (t === 'settings' || t === 'all') { if (window.Settings && Settings.isOpen()) Settings.close(); }
      if (t === 'preview' || t === 'all') { if (window.Preview && Preview.isOpen()) Preview.close(); }
      if (t === 'party' || t === 'all') { if (window.Party && Party.hideDock) Party.hideDock(); }
      if (t === 'gameshop' || t === 'game' || t === 'all') { if (window.GameShop) { if (GameShop.isPlaying()) GameShop.closePlay(); if (GameShop.isOpen()) GameShop.close(); } }
      if (t === 'workspace' || t === 'all') { if (window.Workspace && Workspace.closeModal) Workspace.closeModal(); }
      if (t === 'plugins' || t === 'all') { if (window.PluginStudio && PluginStudio.isOpen && PluginStudio.isOpen()) PluginStudio.closeModal(); }
      if (t === 'packs' || t === 'all') { if (window.PackUI && PackUI._debug && PackUI._debug.modalOpen && PackUI._debug.modalOpen()) PackUI._debug.closeModal(); }
      if (t === 'workbench' || t === 'all') { if (window.Workbench && Workbench.isOpen()) Workbench.close(); }
      if (t === 'modal' || t === 'all') {
        $$('.modal.open').forEach((m) => { const x = m.querySelector('.modal-x, #gsClose, [data-close]'); if (x) x.click(); });
        if (window.Settings && Settings.isOpen()) Settings.close();
        if (window.GameShop && GameShop.isOpen()) GameShop.close();
      }
      if (t === 'api') { const x = $('#apiClose'); if (x) x.click(); }
      await sleep(260);
      return okRes('ui · close ' + t, '已尝试关闭「' + t + '」。界面状态：' + JSON.stringify(panelState()));
    } catch (e) { return failRes('关闭失败：' + ((e && e.message) || e)); }
  }

  /* ---------------- app_settings ---------------- */
  function sanitizeSettingsView(o) {
    try {
      const c = JSON.parse(JSON.stringify(o));
      if (c.look && typeof c.look.img === 'string' && c.look.img.indexOf('data:') === 0) c.look.img = '（自定义背景图，已省略 · ' + fmtSize(c.look.img.length * 0.75) + '）';
      return c;
    } catch (e) { return o; }
  }
  function appSettings(args) {
    if (!window.Settings) return failRes('设置模块未加载');
    const act = String(args.action || 'get').toLowerCase();
    if (act === 'get') return okRes('app_settings · get', JSON.stringify(sanitizeSettingsView(Settings.get()), null, 2));
    if (act === 'set') {
      if (!args.patch || typeof args.patch !== 'object') return failRes('action=set 需要 patch 对象');
      const good = Settings.set(args.patch);
      if (!good) return failRes('保存失败（可能本地存储已满）');
      return okRes('app_settings · set', '设置已更新并立即生效：\n' + JSON.stringify(sanitizeSettingsView(Settings.get()), null, 2));
    }
    if (act === 'reset') { Settings.reset(); return okRes('app_settings · reset', '所有设置已恢复默认。'); }
    return failRes('app_settings 的 action 只能是 get / set / reset');
  }

  /* ---------------- app_config ---------------- */
  function maskSecretKey(k) {
    const s = String(k || '');
    if (!s) return '';
    if (s.length <= 8) return '••••';
    return s.slice(0, 3) + '…' + s.slice(-4) + '（已打码，共 ' + s.length + ' 位；reveal=true 可看全文）';
  }
  function maskLlmCfg(c) {
    const o = Object.assign({}, c);
    if (o.key && !o._reveal) o.key = maskSecretKey(o.key);
    delete o._reveal;
    return o;
  }
  function maskStorageValue(key, val) {
    if (!val) return val;
    try {
      const o = JSON.parse(val);
      if (o && typeof o === 'object') {
        let masked = false;
        const walk = (x) => {
          if (!x || typeof x !== 'object') return;
          Object.keys(x).forEach((k) => {
            if (typeof x[k] === 'string' && /^(key|api[_-]?key|token|secret|password)$/i.test(k) && x[k]) { x[k] = maskSecretKey(x[k]); masked = true; }
            else if (x[k] && typeof x[k] === 'object') walk(x[k]);
          });
        };
        walk(o);
        if (masked) return JSON.stringify(o, null, 2);
      }
    } catch (e) {}
    return val;
  }
  function collectBackup() {
    const keys = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (/^__wb_profiles_v1$/.test(k)) continue;
        keys[k] = localStorage.getItem(k);
      }
    } catch (e) {}
    return { app: 'tonari', version: '0.32.1', at: new Date().toISOString(), keys: keys };
  }
  async function appConfig(args) {
    const act = String(args.action || 'get').toLowerCase();
    const target = String(args.target || '').toLowerCase();
    try {
      if (target === 'desktop') {
        if (!window.WBDESKTOP) return failRes('桌面配置只在桌面端可用（当前是网页版）');
        if (act === 'get') {
          const cfg = await WBDESKTOP.app.getConfig();
          return okRes('app_config · desktop get', JSON.stringify(cfg, null, 2));
        }
        if (act === 'set') {
          if (!args.patch || typeof args.patch !== 'object') return failRes('desktop set 需要 patch');
          const r = await WBDESKTOP.app.setConfig(args.patch);
          if (r && r.ok === false) return failRes(r.error || '保存失败');
          return okRes('app_config · desktop set', '桌面配置已更新并保存：\n' + JSON.stringify(await WBDESKTOP.app.getConfig(), null, 2));
        }
        return failRes('desktop 只支持 get / set');
      }
      if (target === 'llm') {
        if (!window.LLM) return failRes('LLM 模块未加载');
        if (act === 'get') {
          const out = {};
          LLM.IDS.forEach((id) => { const c = LLM.api(id); if (!args.reveal && c.key) c.key = maskSecretKey(c.key); out[id] = c; });
          return okRes('app_config · llm get', 'configured=' + JSON.stringify(LLM.configuredIds()) + '\n' + JSON.stringify(out, null, 2));
        }
        if (act === 'set') {
          const id = String(args.id || '');
          if (LLM.IDS.indexOf(id) < 0) return failRes('未知角色 id：' + id + '（可用：' + LLM.IDS.join(' / ') + '）');
          const patch = args.patch && typeof args.patch === 'object' ? args.patch : null;
          if (!patch) return failRes('llm set 需要 id + patch（可改 preset/baseUrl/model/key/think/effort/vision/protocol/vendor）');
          LLM.set(id, patch);
          const c = LLM.api(id); if (c.key) c.key = maskSecretKey(c.key);
          return okRes('app_config · llm set ' + id, '已更新角色接口配置，下一条消息起生效：\n' + JSON.stringify(c, null, 2));
        }
        return failRes('llm 只支持 get / set');
      }
      if (target === 'mcp') {
        if (!window.MCPBridge) return failRes('MCP 模块未加载');
        if (act === 'get') {
          const servers = MCPBridge.servers ? MCPBridge.servers() : [];
          const status = {};
          servers.forEach((s) => { const st = MCPBridge.statusOf(s.id); if (st) status[s.id] = { alive: st.alive, tools: (st.tools || []).map((t) => t.name) }; });
          return okRes('app_config · mcp get', '服务器 ' + servers.length + ' 个：\n' + JSON.stringify(servers, null, 2) + '\n运行状态：\n' + JSON.stringify(status, null, 2));
        }
        if (act === 'import') {
          const r = MCPBridge.importJson ? MCPBridge.importJson(String(args.json || '')) : { ok: false, error: '当前版本不支持 JSON 导入' };
          if (!r.ok) return failRes(r.error || '导入失败');
          const conns = [];
          (r.added || []).concat(r.updated || []).forEach((id) => { try { conns.push(MCPBridge.connect(id, true)); } catch (e) {} });
          if (conns.length) await Promise.all(conns.map((p) => Promise.resolve(p).catch(() => null)));
          await sleep(200);
          const st = {}; MCPBridge.servers().forEach((s) => { const q = MCPBridge.statusOf(s.id); if (q) st[s.id] = { alive: q.alive, tools: (q.tools || []).length }; });
          return okRes('app_config · mcp import', '已导入：新增 ' + (r.added || []).join('、') + (r.updated && r.updated.length ? '；更新 ' + r.updated.join('、') : '') + ((r.errors && r.errors.length) ? ('；跳过：' + r.errors.join('；')) : '') + '\n当前状态：' + JSON.stringify(st));
        }
        if (act === 'set') {
          const sv = args.server || Object.assign({}, args.patch || {}, args.id ? { id: args.id } : {});
          if (!sv || !sv.command) return failRes('mcp set 需要 server（id/name/command/args/env/cwd/auto）');
          const exist = sv.id && MCPBridge.getServer(sv.id);
          if (exist) { const r = MCPBridge.updateServer(sv.id, sv); if (!r.ok) return failRes(r.error); try { await MCPBridge.connect(sv.id, true); } catch (e) {} return okRes('app_config · mcp update ' + sv.id, '已更新 MCP 服务器「' + sv.id + '」并尝试连接。'); }
          const r = MCPBridge.addServer(sv);
          if (!r.ok) return failRes(r.error);
          let cr = null; if (sv.auto !== false) { try { cr = await MCPBridge.connect(r.server.id, true); } catch (e) {} }
          return okRes('app_config · mcp add ' + r.server.id, '已添加 MCP 服务器「' + r.server.id + '」' + (sv.auto === false ? '（未自动连接）' : (cr && cr.ok ? '并已连接：' + (cr.tools || []).length + ' 个工具' : '，连接结果：' + ((cr && cr.error) || '未知'))));
        }
        if (act === 'remove') {
          if (!args.id) return failRes('remove 需要 id');
          const r = MCPBridge.removeServer(args.id); if (!r.ok) return failRes(r.error);
          return okRes('app_config · mcp remove', '已删除 MCP 服务器「' + args.id + '」。');
        }
        if (act === 'connect') { if (!args.id) return failRes('connect 需要 id'); const r = await MCPBridge.connect(args.id); return r.ok ? okRes('app_config · mcp connect ' + args.id, '已连接，' + (r.tools || []).length + ' 个工具。') : failRes(r.error || '连接失败'); }
        if (act === 'disconnect') { if (!args.id) return failRes('disconnect 需要 id'); await MCPBridge.disconnect(args.id); return okRes('app_config · mcp disconnect', '已断开「' + args.id + '」。'); }
        return failRes('mcp 支持 get / set / remove / import / connect / disconnect');
      }
      if (target === 'storage') {
        if (act === 'get' && !args.key) {
          const prefix = String(args.prefix || '');
          const keys = [];
          let total = 0;
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k || /^__wb_profiles_v1$/.test(k)) continue;
            if (prefix && k.indexOf(prefix) !== 0) continue;
            const v = localStorage.getItem(k) || '';
            total += v.length;
            keys.push({ key: k, len: v.length, preview: v.length <= 160 ? clip(v, 120) : ('（' + fmtSize(v.length * 2) + '）' + clip(v, 80)) });
          }
          return okRes('app_config · storage keys · ' + keys.length + ' 项', '当前档案 localStorage 键（共 ' + fmtSize(total * 2) + '）：\n' + keys.map((x) => '- ' + x.key + ' · ' + fmtSize(x.len * 2) + ' · ' + x.preview).join('\n'));
        }
        if (act === 'get') {
          const k = String(args.key);
          let v = localStorage.getItem(k);
          if (v == null) return failRes('键不存在：' + k);
          const note = (k === 'ai-wb-ui-v1') ? '\n（提示：这是设置中心的原始键；用 app_settings 修改可立即生效）' : '';
          if (!args.reveal) v = maskStorageValue(k, v);
          const max = Math.max(200, Math.min(60000, Number(args.max) || 8000));
          return okRes('app_config · storage get ' + k, clip(v, max) + note);
        }
        if (act === 'set') {
          const k = String(args.key || '');
          if (!k || /^p:|^__wb_profiles_v1$/.test(k)) return failRes('键名不合法（不要手写档案前缀 p:）');
          let v = args.value;
          if (v != null && typeof v !== 'string') v = JSON.stringify(v);
          if (v == null) { localStorage.removeItem(k); return okRes('app_config · storage remove ' + k, '已删除键 ' + k); }
          try { localStorage.setItem(k, String(v)); } catch (e) { return failRes('写入失败：' + ((e && e.message) || e)); }
          const note = (k === 'ai-wb-ui-v1') ? '（设置键写入后建议刷新或改用 app_settings 才能反映到界面）' : '';
          return okRes('app_config · storage set ' + k, '已写入 ' + k + '（' + fmtSize(String(v).length * 2) + '）' + note);
        }
        if (act === 'remove') { if (!args.key) return failRes('remove 需要 key'); localStorage.removeItem(String(args.key)); return okRes('app_config · storage remove', '已删除键 ' + args.key); }
        return failRes('storage 支持 get / set / remove');
      }
      if (target === 'gameshop') {
        if (!window.GameShop) return failRes('玩法工坊模块未加载');
        const st = GameShop._debug && GameShop._debug.state ? GameShop._debug.state() : {};
        const slots = (GameShop.SLOTS || []).map((s) => ({ id: s.id, name: s.name, where: s.where, custom: st.slots ? st.slots[s.id] : null }));
        return okRes('app_config · gameshop', JSON.stringify({ slots: slots, playing: st.playing, current: st.current, modalOpen: st.modalOpen }, null, 2));
      }
      if (target === 'party') {
        if (!window.Party) return failRes('伙伴区模块未加载');
        return okRes('app_config · party', JSON.stringify(Party._debug ? Party._debug.state() : { view: '?' }, null, 2));
      }
      if (target === 'profile') {
        if (!window.WBProfile) return failRes('档案模块未加载');
        if (act === 'get') return okRes('app_config · profile', JSON.stringify({ active: WBProfile.active(), list: WBProfile.list() }, null, 2));
        if (act === 'set') {
          if (args.patch && args.patch.name && !args.id) { const r = WBProfile.create(args.patch.name, !!args.patch.copy); return r.ok ? okRes('app_config · profile create', '已创建档案「' + r.name + '」' + (r.copied ? '（复制 ' + r.copied + ' 项）' : '')) : failRes(r.error); }
          if (args.id) { const r = WBProfile.switchTo(args.id); return r.ok ? okRes('app_config · profile switch', '已切换到档案 ' + args.id + '，页面正在刷新…') : failRes(r.error); }
          return failRes('profile set 需要 id（切换）或 patch={name,copy}（新建）');
        }
        if (act === 'remove') { const r = WBProfile.remove(args.id); return r.ok ? okRes('app_config · profile remove', '已删除档案 ' + args.id) : failRes(r.error); }
        return failRes('profile 支持 get / set / remove');
      }
      if (target === 'logs') {
        const audits = (window.Workspace && Workspace.auditLog) ? Workspace.auditLog(30) : [];
        return okRes('app_config · logs', JSON.stringify(audits.slice(-20), null, 2));
      }
      return failRes('target 只能是 desktop / llm / mcp / storage / gameshop / party / profile / logs');
    } catch (e) { return failRes('app_config 出错：' + ((e && e.message) || e)); }
  }

  /* ---------------- app_game ---------------- */
  async function appGame(args) {
    if (!window.GameShop) return failRes('玩法工坊模块未加载');
    const act = String(args.action || 'list').toLowerCase();
    try {
      if (act === 'list') {
        const st = GameShop._debug && GameShop._debug.state ? GameShop._debug.state() : {};
        const slots = (GameShop.SLOTS || []).map((s) => {
          const c = st.slots ? st.slots[s.id] : null;
          return '- ' + s.id + ' ' + s.ico + ' ' + s.name + '：' + (c ? ('已替换为「' + c.name + '」（' + fmtSize(c.bytes) + '）') : '默认') + ' · 入口：' + s.where;
        });
        let saves = [];
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && /^ai-(town|city|mind|duel|game|wb-gameshop)/i.test(k)) saves.push('  ' + k + ' · ' + fmtSize((localStorage.getItem(k) || '').length * 2));
          }
        } catch (e) {}
        return okRes('app_game · list', '玩法工坊槽位：\n' + slots.join('\n') + '\n\n当前状态：' + JSON.stringify({ playing: st.playing, current: st.current, modalOpen: st.modalOpen }) + '\n\n游戏相关存档键：\n' + (saves.length ? saves.join('\n') : '  （暂无）'));
      }
      if (act === 'open') {
        const slot = String(args.slot || 'shop').toLowerCase();
        if (!slot || slot === 'shop' || slot === 'gameshop') { GameShop.open(); return okRes('app_game · open shop', '已打开玩法工坊弹窗。'); }
        if (GameShop.isReplaced(slot)) { const ok = GameShop.play(slot, {}); return ok ? okRes('app_game · open ' + slot, '已打开自定义游戏（替换槽位 ' + slot + '）。') : failRes('打开失败'); }
        GameShop.openDefault(slot);
        if (slot === 'party') return okRes('app_game · open party', '已打开伙伴区（联机游戏大厅在停靠栏里）。');
        return okRes('app_game · open ' + slot, '已打开默认游戏「' + slot + '」。');
      }
      if (act === 'set') {
        const slot = String(args.slot || '');
        if (!GameShop.SLOTS.some((s) => s.id === slot)) return failRes('slot 只能是 ' + GameShop.SLOTS.map((s) => s.id).join(' / '));
        let html = args.html != null ? String(args.html) : '';
        let from = 'ai';
        if (!html && args.share) {
          const sh = GameShop.parseShare(String(args.share));
          if (sh && sh.error) return failRes(sh.error);
          if (sh && sh.html) { html = sh.html; from = 'share'; }
          else if (!sh) html = String(args.share);
        }
        let nm = args.name || '';
        if (!html && args.path) {
          if (!window.Workspace) return failRes('工作区未加载');
          const r = await Workspace.readAll(String(args.path), 2 * 1024 * 1024 + 1024);
          if (!r || !r.ok) return failRes('读不到工作区文件：' + ((r && r.error) || args.path));
          html = String(r.text || '');
          nm = nm || String(args.path).split('/').pop().replace(/\.html?$/i, '');
          from = 'workspace:' + args.path;
        }
        if (!html) return failRes('action=set 需要 html / path / share 三选一');
        const r = GameShop.setCustom(slot, { name: nm, html: html, from: from });
        if (!r.ok) return failRes(r.error || '保存失败');
        return okRes('app_game · set ' + slot, '已把「' + (r.slot ? r.slot.name : nm) + '」放进槽位 ' + slot + '（' + fmtSize(html.length) + '）。用 app_game open slot=' + slot + ' 可以打开。');
      }
      if (act === 'restore') {
        const slot = String(args.slot || '');
        if (!slot) return failRes('restore 需要 slot');
        const r = GameShop.restore(slot);
        return r.ok ? okRes('app_game · restore ' + slot, '已恢复槽位 ' + slot + ' 的默认游戏' + (r.had ? '（原自定义已移除）' : '（本来就是默认）') + '。') : failRes(r.error);
      }
      if (act === 'close') {
        if (GameShop.isPlaying()) GameShop.closePlay();
        if (GameShop.isOpen()) GameShop.close();
        return okRes('app_game · close', '已关闭当前游戏 / 玩法工坊。');
      }
      return failRes('app_game 的 action 只能是 list / open / set / restore / close');
    } catch (e) { return failRes('app_game 出错：' + ((e && e.message) || e)); }
  }

  /* ---------------- app_control ---------------- */
  async function appControl(args) {
    const act = String(args.action || 'info').toLowerCase();
    try {
      if (act === 'info') {
        const wb = window.WBDESKTOP;
        const info = {
          version: (window.Settings && Settings.VERSION) || VERSION,
          platform: wb ? wb.platform : 'web',
          desktop: !!wb,
          panels: panelState(),
          workspace: window.Workspace && Workspace.bridgeInfo ? (Workspace.bridgeInfo() ? Workspace.bridgeInfo().info : null) : null,
          backend: window.Workspace && Workspace.backendKind ? Workspace.backendKind() : '',
          store: window.WBStore && WBStore.info ? WBStore.info() : null
        };
        if (wb) {
          try { const app = wb.app.info(); info.userData = app.userData; info.appRoot = app.appRoot; info.bridgeRoot = app.bridgeRoot; info.desktopConfig = { pet: app.pet, desktop: app.desktop }; } catch (e) {}
        }
        const rt = await appControl({ action: 'runtime' }).catch(() => null);
        return okRes('app_control · info', JSON.stringify(info, null, 2) + (rt && rt.ok ? '\n\n运行时：\n' + rt.text : ''));
      }
      if (act === 'runtime') {
        if (!window.Workspace) return failRes('工作区模块未加载');
        const rt = await Workspace.runtimeInfo(true);
        if (!rt || rt.ok === false) return failRes('读取运行时失败');
        const lines = [
          'Node：' + (rt.node && rt.node.ok ? (rt.node.version + '（' + rt.node.via + '）' + (rt.node.path ? ' · ' + rt.node.path : '')) : '不可用'),
          'Python：' + (rt.python && rt.python.ok ? (rt.python.version + '（' + rt.python.via + '）' + (rt.python.path ? ' · ' + rt.python.path : '')) : '未安装（可让 AI 安装便携版）'),
          'git：' + (rt.git && rt.git.ok ? rt.git.version : '无'),
          'npm：' + (rt.npm && rt.npm.ok ? rt.npm.path : '无'),
          '浏览器验证：' + (rt.browser ? '可用' : '不可用') + ' · 剪贴板：' + (rt.clipboard ? '可用' : '不可用') + ' · 整屏截图：' + (rt.screen ? '可用' : '不可用'),
          '便携运行时目录：' + (rt.runtimeDir || '（未连接桌面桥接）'),
          '已装便携：Node=' + (rt.portable && rt.portable.node ? '是' : '否') + ' · Python=' + (rt.portable && rt.portable.python ? '是' : '否'),
          '额外允许路径：' + ((rt.extraRoots || []).join(' ; ') || '（无）')
        ];
        return okRes('app_control · runtime', lines.join('\n'));
      }
      if (act === 'reload') { setTimeout(() => { try { location.reload(); } catch (e) {} }, 400); return okRes('app_control · reload', '界面将在 0.4 秒后刷新（当前这轮工具调用会结束）。'); }
      if (act === 'relaunch') {
        if (!window.WBDESKTOP) { setTimeout(() => { location.reload(); }, 400); return okRes('app_control · relaunch', '网页版没有桌面进程，将刷新页面。'); }
        const r = await WBDESKTOP.app.relaunch();
        return okRes('app_control · relaunch', r && r.ok ? '应用即将完全重启（当前页面会断开）。' : ('重启失败：' + ((r && r.error) || '未知')));
      }
      if (act === 'quit') { if (!window.WBDESKTOP) return failRes('网页版无法退出进程'); setTimeout(() => { try { WBDESKTOP.app.quit(); } catch (e) {} }, 300); return okRes('app_control · quit', '应用即将退出。'); }
      if (act === 'open_data') { if (!window.WBDESKTOP) return failRes('仅桌面端可用'); await WBDESKTOP.app.openData(); return okRes('app_control · open_data', '已在资源管理器打开数据目录。'); }
      if (act === 'set_workspace') {
        if (!window.WBDESKTOP) return failRes('更换工作区只在桌面端可用');
        if (!args.dir) return failRes('set_workspace 需要 dir（绝对路径）');
        const r = await WBDESKTOP.workspace.setRoot(String(args.dir), { copy: !!args.copy });
        if (!r || !r.ok) return failRes((r && r.error) || '切换失败');
        if (window.Workspace && Workspace.refreshBridge) { try { await Workspace.refreshBridge(); } catch (e) {} }
        return okRes('app_control · set_workspace', '工作区已切换到：' + r.root + (r.copied != null ? '（已复制旧文件 ' + r.copied + ' 个；旧文件夹保留作备份）' : ''));
      }
      if (act === 'set_data_dir') {
        if (!window.WBDESKTOP) return failRes('更改数据目录只在桌面端可用');
        const dir = args.dir == null ? '' : String(args.dir);
        const r = await WBDESKTOP.app.setDataDir(dir, { move: args.move !== false });
        if (!r || !r.ok) return failRes((r && r.error) || '设置失败');
        return okRes('app_control · set_data_dir', r.restarting ? ('数据目录已设为：' + (r.dir || '默认位置') + '，应用即将自动重启生效。') : ('已设置：' + JSON.stringify(r)));
      }
      if (act === 'export_backup') {
        if (!window.Workspace || !Workspace.write) return failRes('工作区未加载');
        const data = collectBackup();
        const d = new Date(); const p = (x) => String(x).padStart(2, '0');
        const rel = '备份/tonari-backup-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.json';
        const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
        const wr = await Workspace.write(rel, b64, { encoding: 'base64' });
        if (!wr || !wr.ok) return failRes('写入备份失败：' + ((wr && wr.error) || '未知'));
        return okRes('app_control · export_backup', '已导出当前档案全部数据（' + Object.keys(data.keys).length + ' 项）到工作区：' + rel + '\n⚠ 文件包含 API Key 明文，请勿分享。');
      }
      if (act === 'import_backup') {
        if (!args.path) return failRes('import_backup 需要 path（工作区里的备份 JSON）');
        if (!window.Workspace) return failRes('工作区未加载');
        const r = await Workspace.readAll(String(args.path), 20 * 1024 * 1024);
        if (!r || !r.ok) return failRes('读取备份失败：' + ((r && r.error) || ''));
        let obj = null; try { obj = JSON.parse(String(r.text || '')); } catch (e) { return failRes('备份不是合法 JSON'); }
        if (!obj || !obj.keys || typeof obj.keys !== 'object') return failRes('不是 Tonari 导出的备份文件');
        let n = 0;
        Object.keys(obj.keys).forEach((k) => { if (/^p:|^__wb_profiles_v1$/.test(k) || typeof obj.keys[k] !== 'string') return; try { localStorage.setItem(k, obj.keys[k]); n++; } catch (e) {} });
        setTimeout(() => { try { location.reload(); } catch (e) {} }, 900);
        return okRes('app_control · import_backup', '已导入 ' + n + ' 项数据，页面即将刷新。');
      }
      return failRes('app_control 的 action 只能是 info / runtime / reload / relaunch / quit / open_data / set_workspace / set_data_dir / export_backup / import_backup');
    } catch (e) { return failRes('app_control 出错：' + ((e && e.message) || e)); }
  }

  const DISPATCH = { ui: uiAction, app_settings: appSettings, app_config: appConfig, app_game: appGame, app_control: appControl };
  function toolDefs() { return TOOLS.slice(); }
  function isTool(name) { return !!DISPATCH[name]; }
  function runTool(name, args) {
    const fn = DISPATCH[name];
    if (!fn) return Promise.resolve(failRes('未知应用工具：' + name));
    return Promise.resolve().then(() => fn(args || {})).catch((e) => failRes(String((e && e.message) || e)));
  }
  return { VERSION: VERSION, toolDefs: toolDefs, isTool: isTool, runTool: runTool, _debug: { snapshot: snapshot, panelState: panelState, collectBackup: collectBackup, openTarget: openTarget } };
})();
