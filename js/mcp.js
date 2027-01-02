/* =========================================================
   AI 工作台 · MCP 连接器（0.18）
   MCP = Model Context Protocol：外部工具服务器（stdio 子进程）。
     - 配置保存在 localStorage：ai-wb-mcp-v1
     - 服务器进程由本地桥接（桌面端内置 Node 桥接 / Python 桥接）启动：
         POST /mcp/start  /mcp/status  /mcp/call  /mcp/stop
     - 工具以 mcp__<服务器>__<工具> 的名字接进 Agent（工具表 + 调用分发）
     - 设置中心「MCP」分类：添加 / 连接 / 断开 / 查看工具 / 测试调用 / 删除
   ========================================================= */
window.MCPBridge = (function () {
  'use strict';

  const KEY = 'ai-wb-mcp-v1';
  const MAX = 8;
  const POLL_MS = 15000;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

  function toast(msg) {
    try { if (window.Workbench && Workbench.bridge && Workbench.bridge.toast) return Workbench.bridge.toast(msg); } catch (e) {}
    try { if (window.PluginStudio && PluginStudio.toast) return PluginStudio.toast(msg); } catch (e) {}
    try { if (window.Workspace && Workspace.toast) return Workspace.toast(msg); } catch (e) {}
  }

  function cleanServer(s, i) {
    s = s && typeof s === 'object' ? s : {};
    const id = String(s.id == null ? '' : s.id).trim();
    const args = Array.isArray(s.args) ? s.args.map((x) => String(x)).slice(0, 40) : [];
    const env = {};
    if (s.env && typeof s.env === 'object' && !Array.isArray(s.env)) {
      Object.keys(s.env).slice(0, 30).forEach((k) => { if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) env[k] = String(s.env[k]).slice(0, 500); });
    }
    return {
      id: ID_RE.test(id) ? id : ('srv' + (i + 1)),
      name: String(s.name || id || 'MCP 服务器').slice(0, 40),
      command: String(s.command || '').trim().slice(0, 300),
      args: args,
      cwd: String(s.cwd || '').trim().slice(0, 300),
      env: env,
      auto: !!s.auto
    };
  }
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      const list = raw && Array.isArray(raw.servers) ? raw.servers : [];
      const out = { v: 1, servers: [] };
      const seen = {};
      list.slice(0, MAX).forEach((s, i) => {
        const c = cleanServer(s, i);
        if (!c.command) return;
        if (seen[c.id]) c.id = c.id + '-' + (i + 1);
        seen[c.id] = 1;
        out.servers.push(c);
      });
      return out;
    } catch (e) { return { v: 1, servers: [] }; }
  }
  let cfg = load();
  const status = {};   /* id -> { id, alive, tools:[], serverInfo, protocolVersion, command, args, startedAt, lastError } */
  const errors = {};   /* id -> 最后一次连接失败 / 调用失败的消息 */
  const warns = {};    /* id -> 非致命警告（例如 tools/list 失败） */
  const busy = {};     /* id -> true 正在连接 / 断开 */
  let lastRefresh = 0;
  let pollTimer = null;
  /* 0.32：自动连接重试（失败后 15 秒再试，不再永久卡在 errors 里）+ 桥接就绪后自动补连 */
  const nextRetry = {};
  let inFlight = false;
  const RETRY_MS = 15000;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ v: 1, servers: cfg.servers })); return true; } catch (e) { return false; }
  }
  function list() { return JSON.parse(JSON.stringify(cfg.servers)); }
  function find(id) { return cfg.servers.find((s) => s.id === id) || null; }

  function bridgeReady() {
    try { return !!(window.Workspace && Workspace.bridgeInfo && Workspace.bridgeInfo()); } catch (e) { return false; }
  }
  function callBridge(path, body, timeoutMs) {
    if (!window.Workspace || !Workspace.callBridge) return Promise.resolve({ ok: false, error: '工作区模块未加载' });
    try { return Workspace.callBridge(path, body, timeoutMs); } catch (e) { return Promise.resolve({ ok: false, error: String((e && e.message) || e) }); }
  }

  /* ---------------- 工具表 ---------------- */
  function normTool(s) { return String(s || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48) || 'tool'; }
  function toolKey(serverId, toolName) {
    let k = 'mcp__' + normTool(serverId) + '__' + normTool(toolName);
    if (k.length > 64) k = k.slice(0, 64);
    return k;
  }
  function schemaOf(sch) {
    if (!sch || typeof sch !== 'object' || sch.type !== 'object') return { type: 'object', properties: {} };
    const out = { type: 'object', properties: (sch.properties && typeof sch.properties === 'object') ? sch.properties : {} };
    if (Array.isArray(sch.required)) out.required = sch.required.filter((x) => typeof x === 'string');
    return out;
  }
  /* wireName -> { serverId, tool } */
  function toolMap() {
    const map = {};
    Object.keys(status).forEach((id) => {
      const st = status[id];
      if (!st || !st.alive || !Array.isArray(st.tools)) return;
      st.tools.forEach((t) => {
        if (!t || !t.name) return;
        const wire = toolKey(id, t.name);
        if (!map[wire]) map[wire] = { serverId: id, tool: t.name, desc: t.description || '', schema: schemaOf(t.inputSchema) };
      });
    });
    return map;
  }
  function toolDefs() {
    const map = toolMap();
    return Object.keys(map).map((wire) => {
      const x = map[wire];
      return {
        type: 'function',
        function: {
          name: wire,
          description: ((x.desc || ('MCP 工具 ' + x.tool)).slice(0, 400)) + '（MCP · ' + x.serverId + '）',
          parameters: x.schema
        }
      };
    });
  }
  function isTool(name) { return !!toolMap()[name]; }
  async function callTool(wire, args) {
    const x = toolMap()[wire];
    if (!x) return { ok: false, summary: 'MCP 工具不存在', text: '错误：MCP 工具不存在或服务器未连接：' + wire };
    if (!bridgeReady()) {
      try { await Workspace.refreshBridge(); } catch (e) {}
      if (!bridgeReady()) return { ok: false, summary: '桥接未连接', text: '错误：调用 MCP 工具需要本地桥接（' + x.serverId + '）' };
    }
    const r = await callBridge('/mcp/call', { id: x.serverId, tool: x.tool, arguments: args || {}, timeout: 120000 }, 150000);
    if (!r || !r.ok) {
      const msg = (r && r.error) || 'MCP 调用失败';
      errors[x.serverId] = msg;
      return { ok: false, summary: 'MCP 调用失败', text: '错误：' + msg };
    }
    const text = String(r.text || '（没有输出）');
    const ok = !r.isError;
    return { ok: ok, summary: (ok ? 'MCP · ' + x.serverId + ' · ' + x.tool : 'MCP 工具报错：' + x.tool), text: text.slice(0, 20000) };
  }

  /* ---------------- 连接管理 ---------------- */
  async function refresh() {
    if (!bridgeReady()) { return { ok: false, error: '本地桥接未连接', servers: [] }; }
    const r = await callBridge('/mcp/status', {}, 8000);
    lastRefresh = Date.now();
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || '读取状态失败', servers: [] };
    const seen = {};
    (r.servers || []).forEach((s) => {
      if (!s || !s.id) return;
      seen[s.id] = 1;
      status[s.id] = s;
      if (s.alive) errors[s.id] = '';
      else if (s.lastError) errors[s.id] = s.lastError;
    });
    Object.keys(status).forEach((id) => { if (!seen[id]) delete status[id]; });
    /* 自动连接的服务器（0.32：失败后按冷却时间重试；连接成功会清掉错误） */
    await autoConnect();
    return { ok: true, servers: r.servers || [] };
  }
  async function autoConnect() {
    const now = Date.now();
    const jobs = [];
    cfg.servers.forEach((s) => {
      if (!s.auto) return;
      if (status[s.id] && status[s.id].alive) return;
      if (busy[s.id]) return;
      if (nextRetry[s.id] && nextRetry[s.id] > now) return;
      jobs.push(Promise.resolve(connect(s.id, true)).catch(() => null));
    });
    if (jobs.length) await Promise.all(jobs);
    return jobs.length;
  }
  async function connect(id, silent) {
    const s = find(id);
    if (!s) return { ok: false, error: '找不到 MCP 服务器：' + id };
    if (busy[id]) return { ok: false, error: '正在连接中' };
    if (!bridgeReady()) {
      try { if (window.Workspace && Workspace.refreshBridge) await Workspace.refreshBridge(); } catch (e) {}
      if (!bridgeReady()) {
        errors[id] = '本地桥接未连接：MCP 服务器要由本地桥接以子进程方式启动（桌面端自动；网页版先运行 bridge/agent_bridge.py 并在「🗂 工作区」连接）';
        return { ok: false, error: errors[id] };
      }
    }
    busy[id] = true;
    errors[id] = '';
    warns[id] = '';
    try {
      const r = await callBridge('/mcp/start', {
        id: s.id, command: s.command, args: s.args,
        cwd: s.cwd || undefined,
        env: Object.keys(s.env).length ? s.env : undefined
      }, 70000);
      if (r && r.ok) {
        status[id] = {
          id: id, alive: true, tools: r.tools || [], serverInfo: r.serverInfo || {},
          protocolVersion: r.protocolVersion || '', command: s.command, args: s.args, cwd: r.cwd || '', startedAt: Date.now()
        };
        if (r.toolsError) warns[id] = '获取工具列表失败：' + r.toolsError;
        if (!silent) toast('MCP「' + s.name + '」已连接：' + (r.tools || []).length + ' 个工具');
        busy[id] = false;
        delete nextRetry[id];
        return { ok: true, tools: r.tools || [] };
      }
      delete status[id];
      errors[id] = (r && r.error) || '连接失败';
      nextRetry[id] = Date.now() + RETRY_MS;
      busy[id] = false;
      return { ok: false, error: errors[id] };
    } catch (e) {
      busy[id] = false;
      errors[id] = String((e && e.message) || e);
      nextRetry[id] = Date.now() + RETRY_MS;
      return { ok: false, error: errors[id] };
    }
  }
  async function disconnect(id) {
    const s = find(id);
    busy[id] = true;
    try { await callBridge('/mcp/stop', { id: id }, 10000); } catch (e) {}
    delete status[id];
    errors[id] = '';
    busy[id] = false;
    return { ok: true, id: id, name: s ? s.name : id };
  }
  function addServer(s) {
    if (cfg.servers.length >= MAX) return { ok: false, error: '最多配置 ' + MAX + ' 个 MCP 服务器' };
    const c = cleanServer(s, cfg.servers.length);
    if (!ID_RE.test(String(s && s.id || ''))) return { ok: false, error: 'id 只能含字母 / 数字 / 下划线 / 连字符（1–40 位）' };
    if (!c.command) return { ok: false, error: '请填写启动命令（例如 npx / python / node）' };
    if (find(c.id)) return { ok: false, error: '已经有 id 为「' + c.id + '」的服务器' };
    cfg.servers.push(c);
    save();
    return { ok: true, server: c };
  }
  function removeServer(id) {
    const i = cfg.servers.findIndex((x) => x.id === id);
    if (i < 0) return { ok: false, error: '找不到服务器：' + id };
    if (status[id] || busy[id]) { try { disconnect(id); } catch (e) {} }
    cfg.servers.splice(i, 1);
    delete status[id]; delete errors[id]; delete warns[id]; delete nextRetry[id];
    save();
    return { ok: true };
  }
  /* 0.32：粘贴 JSON 导入（支持 Claude Desktop 风格 {"mcpServers":{id:{command,args,env}}}、{"servers":[...]}、数组或单个服务器对象） */
  function importJson(text) {
    let obj;
    try { obj = JSON.parse(String(text == null ? '' : text)); } catch (e) { return { ok: false, error: 'JSON 解析失败：' + String((e && e.message) || e) }; }
    let entries = [];
    if (obj && typeof obj === 'object') {
      if (obj.mcpServers && typeof obj.mcpServers === 'object' && !Array.isArray(obj.mcpServers)) {
        entries = Object.keys(obj.mcpServers).map(function (k) { const v = obj.mcpServers[k] || {}; return Object.assign({}, v, { id: v.id || k, name: v.name || k }); });
      } else if (Array.isArray(obj.servers)) entries = obj.servers.slice();
      else if (Array.isArray(obj)) entries = obj.slice();
      else if (obj.command) entries = [obj];
    }
    if (!entries.length) return { ok: false, error: '没找到 MCP 服务器配置（支持 {"mcpServers":{...}}、{"servers":[...]} 或单条 {id,name,command,args,env}）' };
    const added = [], updated = [], errs = [];
    entries.slice(0, MAX).forEach(function (e, i) {
      if (!e || typeof e !== 'object' || !e.command) { errs.push('第 ' + (i + 1) + ' 条缺少 command'); return; }
      let id = String(e.id || e.name || '').trim().replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || ('srv' + (i + 1));
      const cmdArr = Array.isArray(e.command) ? e.command.map(String) : null;
      const command = cmdArr ? (cmdArr[0] || '') : String(e.command || '').trim();
      const args = Array.isArray(e.args) ? e.args.map(String) : (cmdArr ? cmdArr.slice(1) : []);
      if (!command) { errs.push(id + ': command 为空'); return; }
      const sv = { id: id, name: String(e.name || id).slice(0, 40), command: command.slice(0, 300), args: args.slice(0, 40), cwd: e.cwd ? String(e.cwd) : '', env: (e.env && typeof e.env === 'object' && !Array.isArray(e.env)) ? e.env : {}, auto: e.auto !== false };
      const exist = find(id);
      if (exist) {
        const r = updateServer(id, sv);
        if (r.ok) updated.push(id); else errs.push(id + ': ' + r.error);
      } else {
        if (cfg.servers.length >= MAX) { errs.push(id + ': 最多 ' + MAX + ' 个服务器'); return; }
        const r = addServer(sv);
        if (r.ok) added.push(id); else errs.push(id + ': ' + r.error);
      }
    });
    return { ok: added.length + updated.length > 0, added: added, updated: updated, errors: errs };
  }
  function updateServer(id, patch) {
    const s = find(id);
    if (!s) return { ok: false, error: '找不到服务器：' + id };
    const c = cleanServer(Object.assign({}, s, patch, { id: s.id }), 0);
    Object.keys(c).forEach((k) => { s[k] = c[k]; });
    save();
    return { ok: true, server: s };
  }

  /* ---------------- 设置中心面板 ---------------- */
  function paneHtml() {
    const ready = bridgeReady();
    const bi = ready ? Workspace.bridgeInfo() : null;
    let h = '<h3 class="set-pane-h">MCP 连接器</h3>' +
      '<p class="set-pane-sub">MCP（Model Context Protocol）是 AI 工具服务器的开放协议：把外部工具服务器（文件系统、浏览器、数据库、搜索……）以子进程 stdio 的方式接进来，Agent 就能像用内置工具一样调用它们（工具名 <code>mcp__服务器__工具</code>）。</p>' +
      '<div class="set-sec"><div class="set-sec-h"><b>本地桥接</b><span>' + (ready ? '已连接 · ' + esc((bi && bi.info && bi.info.version) || '') : '未连接') + '</span></div>' +
      '<p class="set-note">' + (ready
        ? 'MCP 服务器由本地桥接以子进程方式启动（<code>stdio</code>）：只在本机运行，危险命令会被拦截，每次启动 / 调用都会写入审计日志。默认工作目录：<code>' + esc((bi && bi.info && bi.info.root) || '') + '</code>。'
        : 'MCP 服务器需要本地桥接来启动：桌面端启动时已自动开好；网页版请先运行 <code>python bridge/agent_bridge.py</code> 并在右上角「🗂 工作区」连接。') + '</p>' +
      '<div class="set-row"><div class="set-row-txt"><b>刷新连接状态</b><p>读取正在运行的 MCP 服务器与它们的工具列表（每 15 秒也会自动刷新一次）。</p></div><div class="set-row-ctl"><button type="button" class="set-btn ghost" data-mcp-act="refresh">↻ 刷新</button><button type="button" class="set-btn" data-mcp-act="demo" data-arm="">＋ 一键添加示例服务器</button></div></div>' +
      '</div>';

    h += '<div class="set-sec"><div class="set-sec-h"><b>已配置的 MCP 服务器</b><span>' + cfg.servers.length + ' / ' + MAX + ' 个</span></div>';
    if (!cfg.servers.length) {
      h += '<p class="set-note">还没有配置 MCP 服务器。点上面的「＋ 一键添加示例服务器」可以用内置示例（回显 / 求和 / 倒序 / 本机时间）先试一遍；也可以在下面填一个真实的 MCP 服务器命令，例如 <code>npx -y @modelcontextprotocol/server-filesystem D:\\资料</code>。</p>';
    }
    cfg.servers.forEach((s) => {
      const st = status[s.id];
      const alive = !!(st && st.alive);
      const isBusy = !!busy[s.id];
      const stateCls = isBusy ? 'busy' : (alive ? 'on' : (errors[s.id] ? 'err' : 'off'));
      const stateTxt = isBusy ? '连接中…' : (alive ? '运行中 · ' + ((st.tools && st.tools.length) || 0) + ' 个工具' : (errors[s.id] ? '出错' : '未连接'));
      let toolsHtml = '';
      if (alive && Array.isArray(st.tools) && st.tools.length) {
        toolsHtml = '<div class="mcp-tools">' + st.tools.map((t) => '<span class="mcp-tool" title="' + esc(t.description || '') + '"><b>' + esc(toolKey(s.id, t.name)) + '</b><em>' + esc(String(t.description || '').slice(0, 70)) + '</em></span>').join('') + '</div>';
      } else if (alive) {
        toolsHtml = '<p class="set-note">这个服务器没有提供工具。</p>';
      }
      const meta = alive ? ('<span class="mcp-meta">' + esc((st.serverInfo && (st.serverInfo.name || st.serverInfo.title)) || '') + (st.serverInfo && st.serverInfo.version ? ' v' + esc(st.serverInfo.version) : '') + (st.protocolVersion ? ' · 协议 ' + esc(st.protocolVersion) : '') + '</span>') : '';
      h += '<div class="mcp-card ' + stateCls + '">' +
        '<div class="mcp-head"><b>' + esc(s.name) + '</b><code>' + esc(s.id) + '</code>' + meta + '<span class="mcp-state ' + stateCls + '">' + esc(stateTxt) + '</span></div>' +
        '<p class="mcp-cmd"><code>' + esc(s.command) + (s.args && s.args.length ? ' ' + esc(s.args.join(' ')) : '') + '</code>' + (s.auto ? '<i>自动连接</i>' : '') + '</p>' +
        (errors[s.id] ? '<p class="mcp-err">' + esc(errors[s.id]) + '</p>' : '') +
        (warns[s.id] ? '<p class="mcp-warn">' + esc(warns[s.id]) + '</p>' : '') +
        toolsHtml +
        '<div class="mcp-acts">' +
        (alive
          ? '<button type="button" class="set-btn ghost" data-mcp-act="disconnect" data-id="' + esc(s.id) + '">断开</button><button type="button" class="set-btn" data-mcp-act="test" data-id="' + esc(s.id) + '">测试调用</button>'
          : '<button type="button" class="set-btn" data-mcp-act="connect" data-id="' + esc(s.id) + '">' + (isBusy ? '连接中…' : '连接') + '</button>') +
        '<button type="button" class="set-btn ghost" data-mcp-act="auto" data-id="' + esc(s.id) + '">' + (s.auto ? '取消自动连接' : '启动时自动连接') + '</button>' +
        '<button type="button" class="set-btn danger" data-mcp-act="del" data-id="' + esc(s.id) + '">删除</button>' +
        '</div></div>';
    });
    h += '</div>';

    h += '<div class="set-sec"><div class="set-sec-h"><b>粘贴 JSON 导入（0.32）</b><span>支持 { "mcpServers": { id: { command, args, env } } }，默认自动连接</span></div>' +
      '<textarea class="set-textarea" id="mcpJson" rows="4" spellcheck="false" placeholder=\'{"mcpServers":{"filesystem":{"command":"npx","args":["-y","@modelcontextprotocol/server-filesystem","D:\\\\资料"]}}}\'></textarea>' +
      '<div class="mcp-form-acts"><button type="button" class="set-btn primary" data-mcp-act="import-json">导入并连接</button></div>' +
      '<p class="set-note">也可以粘贴单个服务器 <code>{id,name,command,args,env,auto}</code>；已有同名 id 会更新。AI 写好的 <code>mcp-config.json</code> 可以直接贴进来，不用逐项填表。</p>' +
      '</div>';
    h += '<div class="set-sec"><div class="set-sec-h"><b>添加 MCP 服务器</b><span>stdio 子进程 · 命令只在本机运行</span></div>' +
      '<div class="mcp-form">' +
      '<label class="field"><span>id（工具名前缀用，字母 / 数字 / _ / -）</span><input id="mcpId" type="text" spellcheck="false" placeholder="例如 filesystem"></label>' +
      '<label class="field"><span>显示名称</span><input id="mcpName" type="text" spellcheck="false" placeholder="例如 本地文件系统"></label>' +
      '<label class="field"><span>启动命令</span><input id="mcpCmd" type="text" spellcheck="false" placeholder="npx / python / node / 可执行文件路径；填 __demo__ 用内置示例"></label>' +
      '<label class="field"><span>参数（一行，按空格分隔；含空格的参数用双引号括起来）</span><input id="mcpArgs" type="text" spellcheck="false" placeholder="-y @modelcontextprotocol/server-filesystem &quot;D:\\资料&quot;"></label>' +
      '<div class="mcp-form-row">' +
      '<label class="field"><span>工作目录（可选）</span><input id="mcpCwd" type="text" spellcheck="false" placeholder="留空 = 当前工作区根目录"></label>' +
      '<label class="field"><span>环境变量（可选，每行 KEY=VALUE）</span><textarea id="mcpEnv" rows="2" spellcheck="false" placeholder="API_KEY=..."></textarea></label>' +
      '</div>' +
      '<label class="api-check mcp-auto"><input type="checkbox" id="mcpAuto"><span>工作台打开并连接桥接后自动启动这个服务器</span></label>' +
      '<div class="mcp-form-acts"><button type="button" class="set-btn primary" data-mcp-act="add">添加并连接</button></div>' +
      '</div>' +
      '<p class="set-note">⚠ MCP 服务器是能在你电脑上运行的程序：只添加你信任的服务器；<code>npx</code> 首次运行会联网下载包。工具调用会写进「数据与安全」里的审计日志（<code>/mcp/call</code>）。</p>' +
      '</div>';
    return h;
  }

  function parseArgs(s) {
    const out = [];
    const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
    let m;
    while ((m = re.exec(String(s || '')))) out.push(m[1] != null ? m[1] : (m[2] != null ? m[2] : m[3]));
    return out.slice(0, 40);
  }
  function parseEnv(s) {
    const out = {};
    String(s || '').split(/\r?\n/).forEach((line) => {
      const i = line.indexOf('=');
      if (i <= 0) return;
      const k = line.slice(0, i).trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) out[k] = line.slice(i + 1).trim();
    });
    return out;
  }
  function fmtCallRes(r) {
    const t = String((r && r.text) || '').replace(/\s+/g, ' ').slice(0, 160);
    return t || '（没有文本输出）';
  }

  function onPaneClick(e, ctx) {
    const act = e.target.closest && e.target.closest('[data-mcp-act]');
    if (!act) return false;
    const a = act.dataset.mcpAct;
    const id = act.dataset.id || '';
    const rerender = () => { try { if (ctx && ctx.rerender) ctx.rerender(); } catch (err) {} };
    if (a === 'refresh') {
      refresh().then((r) => { toast(r.ok ? ('已刷新：' + (r.servers || []).length + ' 个服务器在运行') : '刷新失败：' + (r.error || '')); rerender(); });
      return true;
    }
    if (a === 'demo') {
      if (find('demo')) { toast('示例服务器已经在列表里了'); rerender(); return true; }
      const r = addServer({ id: 'demo', name: '示例 · 回显与计算', command: '__demo__', auto: true });
      if (!r.ok) { toast('添加失败：' + r.error); return true; }
      toast('已添加示例服务器，正在连接…');
      connect('demo').then(() => rerender());
      rerender();
      return true;
    }
    if (a === 'import-json') {
      const pane = document.getElementById('setPane');
      const ta = pane && pane.querySelector('#mcpJson');
      const r = importJson(ta ? ta.value : '');
      const ids = (r.added || []).concat(r.updated || []);
      if (!ids.length) { toast('导入失败：' + ((r.error || (r.errors && r.errors[0])) || '没有可导入的服务器')); return true; }
      toast('已导入 ' + ids.length + ' 个服务器' + (r.errors && r.errors.length ? '；跳过：' + r.errors[0] : '') + '，正在连接…');
      Promise.all(ids.map((id) => Promise.resolve(connect(id, true)).catch(() => null))).then(() => rerender());
      rerender();
      return true;
    }
    if (a === 'add') {
      const pane = document.getElementById('setPane');
      const val = (sel) => { const el = pane && pane.querySelector(sel); return el ? el.value : ''; };
      const r = addServer({
        id: val('#mcpId').trim(), name: val('#mcpName').trim() || val('#mcpId').trim(),
        command: val('#mcpCmd').trim(), args: parseArgs(val('#mcpArgs')), cwd: val('#mcpCwd').trim(),
        env: parseEnv(val('#mcpEnv')), auto: !!(pane && pane.querySelector('#mcpAuto') && pane.querySelector('#mcpAuto').checked)
      });
      if (!r.ok) { toast('添加失败：' + r.error); return true; }
      toast('已添加「' + r.server.name + '」，正在连接…');
      connect(r.server.id).then((cr) => { if (!cr.ok) toast('连接失败：' + (cr.error || '').slice(0, 160)); rerender(); });
      rerender();
      return true;
    }
    if (a === 'connect') {
      act.textContent = '连接中…';
      connect(id).then((r) => { if (!r.ok) toast('连接失败：' + String(r.error || '').slice(0, 200)); rerender(); });
      return true;
    }
    if (a === 'disconnect') {
      disconnect(id).then(() => { toast('已断开 MCP 服务器'); rerender(); });
      return true;
    }
    if (a === 'auto') {
      const s = find(id);
      if (s) { updateServer(id, { auto: !s.auto }); toast(s.auto ? '已开启启动时自动连接' : '已关闭自动连接'); rerender(); }
      return true;
    }
    if (a === 'del') {
      if (act.dataset.arm !== '1') {
        act.dataset.arm = '1'; act.textContent = '确认删除?';
        setTimeout(() => { try { if (act.isConnected) { delete act.dataset.arm; act.textContent = '删除'; } } catch (err) {} }, 2600);
        return true;
      }
      removeServer(id);
      toast('已删除 MCP 服务器');
      rerender();
      return true;
    }
    if (a === 'test') {
      const st = status[id];
      const tools = (st && st.tools) || [];
      const pick = tools.find((t) => t.name === 'echo') || tools[0];
      if (!pick) { toast('这个服务器没有可测试的工具'); return true; }
      const args = pick.name === 'echo' ? { text: '你好，我是 Tonari' } : {};
      act.textContent = '调用中…';
      callTool(toolKey(id, pick.name), args).then((r) => {
        toast((r.ok ? '测试成功 · ' + pick.name + '：' : '测试失败：') + fmtCallRes(r));
        rerender();
      });
      return true;
    }
    return false;
  }
  function onPaneChange() { return false; }

  /* ---------------- 启动 ---------------- */
  async function ensureAuto() {
    if (inFlight) return;
    const hasAuto = cfg.servers.some((s) => s.auto);
    const hasAlive = Object.keys(status).some((id) => status[id] && status[id].alive);
    if (!hasAuto && !hasAlive) return;
    inFlight = true;
    try {
      if (!bridgeReady()) {
        try { if (window.Workspace && Workspace.refreshBridge) await Workspace.refreshBridge(); } catch (e) {}
      }
      if (!bridgeReady()) return;
      const now = Date.now();
      const need = cfg.servers.some((s) => s.auto && (!status[s.id] || !status[s.id].alive) && !busy[s.id] && (!nextRetry[s.id] || nextRetry[s.id] <= now));
      if (need || hasAlive) await refresh();
    } catch (e) {} finally { inFlight = false; }
  }
  function init() {
    if (pollTimer) return;
    /* 0.32：启动时桥接可能还没就绪 —— 每 3 秒检查一次，桥接一就绪立即自动连接（不再只试 1.5s 那一次） */
    setTimeout(() => { ensureAuto(); }, 600);
    setTimeout(() => { ensureAuto(); }, 2200);
    const wake = setInterval(() => { if (!document.hidden) ensureAuto(); }, 3000);
    pollTimer = setInterval(() => {
      if (document.hidden) return;
      if (!bridgeReady()) return;
      if (Object.keys(status).length) refresh();
    }, POLL_MS);
    try { window.addEventListener('focus', () => ensureAuto()); } catch (e) {}
    try { window.addEventListener('wb:bridge-ready', () => ensureAuto()); } catch (e) {}
    setTimeout(() => { try { if (window.Workbench && Workbench.isOpen && Workbench.isOpen()) ensureAuto(); } catch (e) {} }, 1200);
  }

  init();

  return {
    servers: list,
    getServer: function (id) { const s = find(id); return s ? JSON.parse(JSON.stringify(s)) : null; },
    addServer: addServer,
    updateServer: updateServer,
    removeServer: removeServer,
    statusOf: function (id) { return status[id] ? JSON.parse(JSON.stringify(status[id])) : null; },
    errors: function () { return Object.assign({}, errors); },
    refresh: refresh,
    autoConnect: autoConnect,
    importJson: importJson,
    connect: connect,
    disconnect: disconnect,
    toolDefs: toolDefs,
    toolKey: toolKey,
    isTool: isTool,
    callTool: callTool,
    bridgeReady: bridgeReady,
    paneHtml: paneHtml,
    onPaneClick: onPaneClick,
    onPaneChange: onPaneChange,
    _debug: {
      cfg: function () { return JSON.parse(JSON.stringify(cfg)); },
      status: function () { return JSON.parse(JSON.stringify(status)); },
      toolMap: toolMap,
      parseArgs: parseArgs,
      parseEnv: parseEnv,
      reset: function () { cfg = { v: 1, servers: [] }; save(); }
    }
  };
})();
