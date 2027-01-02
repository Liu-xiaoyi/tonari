/* =========================================================
   AI 工作台 · 工作区与工具执行（0.13）
   - 两种后端：
       ① 本地桥接（bridge/agent_bridge.py，127.0.0.1:8766）：真实文件夹 + shell + 网页抓取/搜索
       ② 浏览器虚拟工作区（OPFS）：不装环境也能读写文件、预览/下载
   - 统一工具入口 Workspace.runTool(name, args) → {ok, summary, text, path?, meta?}
   - 工作区弹窗：#wsModal（连接状态 / 启动命令 / 文件浏览 / 预览 / 下载 / 上传 / 新建 / 删除 / 工具开关）
   - 配置存 localStorage：ai-wb-workspace-v1 {endpoint, tools}
   ========================================================= */
window.Workspace = (function () {
  'use strict';

  const CFG_KEY = 'ai-wb-workspace-v1';
  const DEFAULT_ENDPOINT = 'http://127.0.0.1:8766';
  const MAX_LIST = 300;
  const MAX_READ = 300000;
  const SKIP_DIRS = ['node_modules', '.git', '.hg', '.svn', '__pycache__', '.venv', 'venv', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.cache', 'target', 'vendor', '.idea', '.vscode', '.pytest_cache', '.mypy_cache'];
  const BIN_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|pdf|zip|rar|7z|gz|tar|exe|dll|so|dylib|class|jar|pyc|mp3|mp4|mov|avi|wav|ogg|woff2?|ttf|eot|docx?|xlsx?|pptx?|psd|ai|sqlite|db)$/i;

  let conf = { endpoint: DEFAULT_ENDPOINT, tools: true };
  try {
    const raw = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      if (typeof raw.endpoint === 'string' && raw.endpoint.trim()) conf.endpoint = raw.endpoint.trim();
      if (typeof raw.tools === 'boolean') conf.tools = raw.tools;
    }
  } catch (e) {}

  /* 0.15 桌面端：内置桥接启动即连，地址以桌面端为准（不沿用网页版配的地址） */
  if (window.WBDESKTOP && window.WBDESKTOP.bridgeUrl) {
    conf.endpoint = window.WBDESKTOP.bridgeUrl;
    try { localStorage.setItem(CFG_KEY, JSON.stringify({ endpoint: conf.endpoint, tools: conf.tools })); } catch (e) {}
  }

  function saveConf() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(conf)); } catch (e) {}
  }
  const cfg = () => ({ endpoint: conf.endpoint, tools: conf.tools !== false });
  const toolsEnabled = () => conf.tools !== false;
  function setTools(v) {
    conf.tools = !!v;
    saveConf();
    const cb = document.getElementById('wsTools');
    if (cb) cb.checked = conf.tools;
    return conf.tools;
  }

  /* ---------------- 桥接状态 ---------------- */
  const bridge = { on: false, info: null, err: '', checkedAt: 0 };
  let bridgePending = null;

  function bridgeBase() { return String(conf.endpoint || DEFAULT_ENDPOINT).trim().replace(/\/+$/, ''); }

  function refreshBridge() {
    if (bridgePending) return bridgePending;
    const base = bridgeBase();
    if (!/^https?:\/\//i.test(base)) {
      bridge.on = false; bridge.info = null; bridge.err = '地址需要以 http:// 开头'; syncBadge();
      return Promise.resolve(null);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 1800);
    bridgePending = fetch(base + '/health', { method: 'GET', signal: ctrl.signal, cache: 'no-store' })
      .then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
      .then((j) => {
        if (j && j.ok && j.name && String(j.name).indexOf('wb-agent-bridge') === 0) {
          bridge.on = true; bridge.info = j; bridge.err = '';
          try { rtCache = null; } catch (e) {}
        } else {
          bridge.on = false; bridge.info = null; bridge.err = '端口上有服务，但不是工作台桥接';
        }
        bridge.checkedAt = Date.now();
        syncBadge();
        return bridge.info;
      })
      .catch((e) => {
        bridge.on = false; bridge.info = null; bridge.err = (e && e.name === 'AbortError') ? '连接超时（桥接没在运行？）' : '未连接（桥接没在运行？）';
        bridge.checkedAt = Date.now();
        syncBadge();
        return null;
      })
      .then((v) => { clearTimeout(timer); bridgePending = null; return v; });
    return bridgePending;
  }

  function syncBadge() {
    const btn = document.getElementById('wbWorkspace');
    if (btn) {
      btn.classList.toggle('live', !!bridge.on);
      btn.title = bridge.on
        ? '工作区：已连接本地桥接 · ' + (bridge.info && bridge.info.root || '')
        : '工作区与工具：当前为' + (vfsMode === 'mem' ? '浏览器本地虚拟盘' : '浏览器虚拟工作区') + '（点开可连接本地文件夹 / shell 桥接）';
      const old = btn.querySelector('i');
      if (!old) {
        const dot = document.createElement('i');
        dot.className = 'ws-dot';
        btn.appendChild(dot);
      }
    }
    const hint = document.getElementById('wsMode');
    if (hint && !document.getElementById('wsModal').hidden) renderStatus();
  }

  /* ---------------- 路径 / 小工具 ---------------- */
  function cleanRel(p, allowEmpty) {
    let s = String(p == null ? '' : p).replace(/\\/g, '/').trim();
    if (s === '.' || s === './') s = '';
    s = s.replace(/^\.\//, '');
    if (/^[A-Za-z]:/.test(s) || s.charAt(0) === '/') throw new Error('请用相对于工作区根目录的路径（例如 notes/todo.md），不要传绝对路径');
    const parts = s.split('/').filter((x) => x !== '' && x !== '.');
    if (parts.some((x) => x === '..')) throw new Error('路径里不能有 ..（只能操作工作区根目录内的文件）');
    if (!parts.length && !allowEmpty) throw new Error('缺少文件路径');
    return parts.join('/');
  }
  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------------- 桥接调用 ---------------- */
  async function postBridge(path, body, timeoutMs) {
    if (!bridge.on) await refreshBridge();
    if (!bridge.on) return { ok: false, error: bridge.err || '本地桥接未连接' };
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 30000);
    try {
      const res = await fetch(bridgeBase() + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}), signal: ctrl.signal, cache: 'no-store'
      });
      if (!res.ok) return { ok: false, error: '桥接返回 HTTP ' + res.status };
      const j = await res.json();
      return j && typeof j === 'object' ? j : { ok: false, error: '桥接返回为空' };
    } catch (e) {
      if (e && e.name === 'AbortError') return { ok: false, error: '桥接请求超时（命令可能还在跑，或超时设置过短）' };
      return { ok: false, error: '连不上本地桥接：' + ((e && e.message) || '网络错误') + '（桥接程序还在运行吗？）' };
    } finally {
      clearTimeout(timer);
    }
  }

  /* 0.35：只有确认「桥接不可用」才回退虚拟工作区；超时 / HTTP 错误 / 业务错误不再静默换盘 */
  function bridgeDown(err) {
    if (window.BridgePolicy && typeof window.BridgePolicy.isBridgeDown === 'function') return window.BridgePolicy.isBridgeDown(err);
    return /连不上本地桥接|本地桥接未连接/.test(String(err || ''));
  }

  /* ---------------- OPFS 虚拟工作区 ---------------- */
  function opfsRoot() {
    if (!(navigator.storage && navigator.storage.getDirectory)) throw new Error('当前浏览器不支持虚拟工作区（需要 Chrome / Edge 的 OPFS 或 127.0.0.1）');
    return navigator.storage.getDirectory();
  }
  async function opfsDir(rel, create) {
    let h = await opfsRoot();
    const parts = rel ? rel.split('/') : [];
    for (const part of parts) h = await h.getDirectoryHandle(part, { create: !!create });
    return h;
  }
  async function opfsFile(rel, create) {
    const parts = rel.split('/');
    const name = parts.pop();
    const dir = await opfsDir(parts.join('/'), create);
    return dir.getFileHandle(name, { create: !!create });
  }
  async function opfsReadText(rel, mustExist) {
    try {
      const fh = await opfsFile(rel, false);
      const f = await fh.getFile();
      if (f.size > MAX_READ * 4) throw new Error('文件过大（' + fmtSize(f.size) + '），已拒绝读取');
      return await f.text();
    } catch (e) {
      if (!mustExist) return '';
      const nm = (e && e.name) || '';
      if (nm === 'NotFoundError') throw new Error('文件不存在：' + rel);
      throw e;
    }
  }
  async function opfsList(rel, depth) {
    const base = await opfsDir(rel, false).catch(() => { throw new Error('目录不存在：' + (rel || '.')); });
    const entries = [];
    let truncated = false;
    async function walk(dir, prefix, lv) {
      const list = [];
      for await (const [name, h] of dir.entries()) list.push([name, h]);
      list.sort((a, b) => (a[1].kind === b[1].kind ? a[0].localeCompare(b[0]) : (a[1].kind === 'directory' ? -1 : 1)));
      for (const [name, h] of list) {
        if (entries.length >= MAX_LIST) { truncated = true; return; }
        const p = prefix + name;
        if (h.kind === 'directory') {
          if (SKIP_DIRS.indexOf(name) >= 0) continue;
          entries.push({ path: p + '/', dir: true, size: 0 });
          if (lv < depth) await walk(h, p + '/', lv + 1);
        } else {
          let sz = 0;
          try { sz = (await h.getFile()).size; } catch (e) {}
          entries.push({ path: p, dir: false, size: sz });
        }
      }
    }
    await walk(base, rel ? rel + '/' : '', 1);
    return { ok: true, path: rel || '.', entries: entries, truncated: truncated };
  }
  async function opfsRemove(rel) {
    const parts = rel.split('/');
    const name = parts.pop();
    const dir = await opfsDir(parts.join('/'), false);
    await dir.removeEntry(name, { recursive: true });
    return { ok: true, path: rel };
  }
  async function opfsCopyDir(srcDir, dstDir) {
    for await (const [name, h] of srcDir.entries()) {
      if (h.kind === 'directory') {
        const nd = await dstDir.getDirectoryHandle(name, { create: true });
        await opfsCopyDir(h, nd);
      } else {
        const f = await h.getFile();
        const nf = await dstDir.getFileHandle(name, { create: true });
        const w = await nf.createWritable();
        await w.write(await f.arrayBuffer());
        await w.close();
      }
    }
  }
  async function opfsEntryExists(dir, name) {
    try { await dir.getFileHandle(name); return true; } catch (e1) {}
    try { await dir.getDirectoryHandle(name); return true; } catch (e2) {}
    return false;
  }
  async function opfsMove(src, dst) {
    const sp = src.split('/'); const sn = sp.pop();
    const dp = dst.split('/'); const dn = dp.pop();
    if (dst === src) return { ok: true, from: src, to: dst };
    if (dst.indexOf(src + '/') === 0) return { ok: false, error: '不能把目录移动到它自己的子目录里：' + dst };
    const sdir = await opfsDir(sp.join('/'), false);
    const ddir = await opfsDir(dp.join('/'), true);
    /* 0.35：对齐另外三个后端——目标已存在就拒绝，不再静默覆盖 / 合并目录；失败时清理写了一半的目标 */
    if (await opfsEntryExists(ddir, dn)) return { ok: false, error: '目标已存在：' + dst };
    let sh = null;
    try { sh = await sdir.getFileHandle(sn); }
    catch (e1) { sh = await sdir.getDirectoryHandle(sn); }
    try {
      if (sh.kind === 'directory') {
        const nd = await ddir.getDirectoryHandle(dn, { create: true });
        await opfsCopyDir(sh, nd);
      } else {
        const f = await sh.getFile();
        const nf = await ddir.getFileHandle(dn, { create: true });
        const w = await nf.createWritable();
        await w.write(await f.arrayBuffer());
        await w.close();
      }
    } catch (e) {
      try { await ddir.removeEntry(dn, { recursive: true }); } catch (e2) {}
      return { ok: false, error: '移动失败（已清理写了一半的目标）：' + String((e && e.message) || e) };
    }
    await sdir.removeEntry(sn, { recursive: true });
    return { ok: true, from: src, to: dst };
  }

  /* ---------- 虚拟工作区：OPFS 优先；file:// 双击打开时浏览器禁止 OPFS，退回 localStorage 文本盘 ---------- */
  let vfsMode = 'opfs';
  const vfsReady = (async () => {
    try {
      if (navigator.storage && navigator.storage.getDirectory) {
        await navigator.storage.getDirectory();
        vfsMode = 'opfs';
      } else {
        vfsMode = 'mem';
      }
    } catch (e) {
      vfsMode = 'mem'; // file:// 下 Chrome/Edge 会对 OPFS 抛 SecurityError
    }
    setTimeout(function () { try { syncBadge(); } catch (e) {} }, 0);
    return vfsMode;
  })();
  const MEM_KEY = 'ai-wb-vfs-v1';
  /* 0.20：大容量存储（IndexedDB）模式下放开虚拟工作区与本地快照上限；回退 localStorage 时保持旧上限 */
  const BIG_STORE = !!(window.WBStore && WBStore.mode === 'idb');
  const MEM_FILE_MAX = BIG_STORE ? 8 * 1024 * 1024 : 500000;
  const MEM_TOTAL_MAX = BIG_STORE ? 96 * 1024 * 1024 : 1400000;

  function memLoad() {
    try {
      const o = JSON.parse(localStorage.getItem(MEM_KEY) || 'null');
      if (o && o.files && typeof o.files === 'object') return o;
    } catch (e) {}
    return { files: {} };
  }
  function memSave(db) {
    try { localStorage.setItem(MEM_KEY, JSON.stringify(db)); return true; } catch (e) { return false; }
  }
  const memBytes = (s) => new Blob([String(s)]).size;

  function memList(rel, depth) {
    const db = memLoad();
    const prefix = rel ? rel + '/' : '';
    const keys = Object.keys(db.files).sort();
    if (rel && !keys.some((k) => k.indexOf(prefix) === 0)) return { ok: false, error: '目录不存在：' + rel };
    const entries = [];
    const dirs = {};
    let truncated = false;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (prefix && k.indexOf(prefix) !== 0) continue;
      const parts = k.slice(prefix.length).split('/');
      for (let d = 1; d < parts.length && d <= depth; d++) dirs[prefix + parts.slice(0, d).join('/') + '/'] = true;
      if (parts.length > depth) continue;
      entries.push({ path: k, dir: false, size: memBytes(db.files[k]) });
      if (entries.length > MAX_LIST) { truncated = true; break; }
    }
    Object.keys(dirs).forEach((dp) => entries.push({ path: dp, dir: true, size: 0 }));
    entries.sort((a, b) => (a.dir === b.dir ? a.path.localeCompare(b.path) : (a.dir ? -1 : 1)));
    if (entries.length > MAX_LIST) { entries.length = MAX_LIST; truncated = true; }
    return { ok: true, path: rel || '.', entries: entries, truncated: truncated };
  }

  function memReadRaw(rel) {
    const db = memLoad();
    if (!Object.prototype.hasOwnProperty.call(db.files, rel)) throw new Error('文件不存在：' + rel);
    return String(db.files[rel]);
  }

  async function vfsReadText(rel) {
    await vfsReady;
    if (vfsMode === 'mem') return memReadRaw(rel);
    return opfsReadText(rel, true);
  }

  async function vfsList(rel, depth) {
    await vfsReady;
    if (vfsMode === 'mem') return memList(rel, Math.max(1, Math.min(4, Number(depth) || 2)));
    return opfsListSafe(rel, depth);
  }

  async function vfsWrite(rel, content) {
    await vfsReady;
    content = String(content == null ? '' : content);
    if (vfsMode === 'mem') {
      const db = memLoad();
      const existed = Object.prototype.hasOwnProperty.call(db.files, rel);
      if (memBytes(content) > MEM_FILE_MAX) throw new Error('文件太大（超过浏览器虚拟工作区单文件上限 ' + (BIG_STORE ? '8MB' : '500KB') + '），请启动本地桥接后写真实磁盘');
      let total = 0;
      Object.keys(db.files).forEach((k) => { if (k !== rel) total += k.length + String(db.files[k]).length; });
      if (total + rel.length + content.length > MEM_TOTAL_MAX) throw new Error('浏览器虚拟工作区空间已满（上限 ' + (BIG_STORE ? '约 96MB' : 'localStorage 约 1.4MB') + '），请删除旧文件或启动本地桥接');
      db.files[rel] = content;
      if (!memSave(db)) { throw new Error('浏览器本地存储写满，保存失败'); }
      return { bytes: memBytes(content), created: !existed };
    }
    const fh = await opfsFile(rel, true);
    const existed = await (async () => { try { await (await opfsFile(rel, false)).getFile(); return true; } catch (e) { return false; } })();
    const w = await fh.createWritable();
    await w.write(content);
    await w.close();
    return { bytes: memBytes(content), created: !existed };
  }

  async function vfsDelete(rel) {
    await vfsReady;
    if (vfsMode === 'mem') {
      const db = memLoad();
      let hit = false;
      if (Object.prototype.hasOwnProperty.call(db.files, rel)) { delete db.files[rel]; hit = true; }
      Object.keys(db.files).forEach((k) => { if (k.indexOf(rel + '/') === 0) { delete db.files[k]; hit = true; } });
      if (!hit) throw new Error('文件或目录不存在：' + rel);
      memSave(db);
      return;
    }
    await opfsRemove(rel);
  }

  async function vfsMove(a, b) {
    await vfsReady;
    if (vfsMode === 'mem') {
      const db = memLoad();
      const has = (k) => Object.prototype.hasOwnProperty.call(db.files, k);
      if (has(b) || Object.keys(db.files).some((k) => k.indexOf(b + '/') === 0)) throw new Error('目标已存在：' + b);
      if (has(a)) {
        db.files[b] = db.files[a]; delete db.files[a]; memSave(db); return;
      }
      const keys = Object.keys(db.files).filter((k) => k.indexOf(a + '/') === 0);
      if (!keys.length) throw new Error('文件或目录不存在：' + a);
      keys.forEach((k) => { db.files[b + k.slice(a.length)] = db.files[k]; delete db.files[k]; });
      memSave(db);
      return;
    }
    await opfsMove(a, b);
  }

  function memSearch(pattern, opts) {
    let rx;
    try { rx = new RegExp(pattern, opts.ignore_case ? 'i' : ''); }
    catch (e) { return { ok: false, error: '正则表达式有误：' + ((e && e.message) || e) }; }
    const db = memLoad();
    const base = cleanRel(opts.path || '', true);
    const prefix = base ? base + '/' : '';
    const glob = String(opts.glob || '').toLowerCase();
    const limit = Math.max(1, Math.min(200, Number(opts.max) || 60));
    const matches = [];
    let truncated = false;
    const globMatch = (p) => {
      if (!glob) return true;
      const nm = p.split('/').pop().toLowerCase();
      const re = new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
      return re.test(nm) || re.test(p.toLowerCase());
    };
    Object.keys(db.files).sort().forEach((k) => {
      if (truncated || (prefix && k.indexOf(prefix) !== 0) || !globMatch(k) || BIN_EXT.test(k)) return;
      const lines = String(db.files[k]).split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (rx.test(lines[i])) {
          matches.push({ path: k, line: i + 1, text: lines[i].trim().slice(0, 240) });
          if (matches.length >= limit) { truncated = true; break; }
        }
      }
    });
    return { ok: true, pattern: pattern, matches: matches, truncated: truncated };
  }

  /* 0.35：文本替换，兼容 CRLF 文件（规则同 desktop/text-edit.js） */
  function applyTextEdit(text, oldS, newS, all) {
    text = String(text == null ? '' : text); oldS = String(oldS == null ? '' : oldS); newS = String(newS == null ? '' : newS);
    if (!oldS) return { ok: false, error: 'old_string 不能为空' };
    const eol = /\r\n/.test(text) ? '\r\n' : '\n';
    const toEol = (v) => String(v).replace(/\r\n/g, '\n').replace(/\n/g, eol);
    const n2 = toEol(newS), o2 = toEol(oldS);
    const tries = o2 === oldS ? [[oldS, n2]] : [[oldS, n2], [o2, n2]];
    for (const [o, n] of tries) {
      const cnt = text.split(o).length - 1;
      if (!cnt) continue;
      if (cnt > 1 && !all) return { ok: false, error: 'old_string 匹配到 ' + cnt + ' 处；请补充更多上下文使其唯一，或传 replace_all=true' };
      return { ok: true, count: all ? cnt : 1, text: all ? text.split(o).join(n) : text.replace(o, () => n) };
    }
    return { ok: false, error: '没找到要替换的原文（old_string 与文件内容不匹配，注意缩进和换行）' };
  }

  /* ---------------- 统一文件操作（桥接优先，否则 OPFS） ---------------- */
  async function fsList(path, depth) {
    const rel = cleanRel(path || '', true);
    if (bridge.on) {
      const r = await postBridge('/fs/list', { path: rel, depth: depth || 2 });
      if (r.ok) return r;
      if (bridgeDown(r.error)) return vfsList(rel, depth);
      return r;
    }
    return vfsList(rel, depth);
  }
  async function opfsListSafe(rel, depth) {
    try { return await opfsList(rel, Math.max(1, Math.min(4, Number(depth) || 2))); }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  async function fsRead(path, offset, limit) {
    const rel = cleanRel(path, false);
    offset = Math.max(1, Number(offset) || 1);
    limit = Math.max(1, Math.min(600, Number(limit) || 160));
    if (bridge.on) {
      const r = await postBridge('/fs/read', { path: rel, offset: offset, limit: limit });
      if (r.ok) return r;
      if (!bridgeDown(r.error)) return r; /* 超时 / 业务错误直接回给调用方，不退 OPFS */
    }
    try {
      const text = await vfsReadText(rel);
      const lines = text.split('\n');
      const total = lines.length;
      const chunk = lines.slice(offset - 1, offset - 1 + limit);
      return {
        ok: true, path: rel, size: new Blob([text]).size, totalLines: total,
        startLine: offset, endLine: offset + chunk.length - 1,
        numbered: chunk.map((ln, i) => String(offset + i).padStart(4, ' ') + '| ' + ln).join('\n'),
        truncated: offset - 1 + limit < total
      };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  async function fsWrite(path, content, opts) {
    const rel = cleanRel(path, false);
    const enc = String((opts && opts.encoding) || '').toLowerCase();
    if (enc === 'base64') {
      /* 0.28：二进制写入（base64） */
      content = String(content == null ? '' : content).replace(/^data:[^,]*,/, '');
      if (!/^[A-Za-z0-9+/=\s]+$/.test(content)) return { ok: false, error: 'content 不是合法的 base64 文本' };
      if (bridge.on) {
        const rb = await postBridge('/fs/write', { path: rel, content: content, encoding: 'base64' }, 60000);
        if (rb.ok) return rb;
        if (!bridgeDown(rb.error)) return rb;
      }
      try {
        await vfsReady;
        if (vfsMode === 'mem') return { ok: false, error: '浏览器本地虚拟盘（localStorage）不支持写二进制；请连接本地桥接 / 桌面端' };
        const bin = atob(content.replace(/\s+/g, ''));
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await vfsSnapAuto('写文件 ' + rel, [rel]);
        const existed = await (async () => { try { await (await opfsFile(rel, false)).getFile(); return true; } catch (e) { return false; } })();
        const fh = await opfsFile(rel, true);
        const w = await fh.createWritable();
        await w.write(arr);
        await w.close();
        return { ok: true, path: rel, bytes: arr.length, created: !existed, binary: true };
      } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    }
    content = content == null ? '' : String(content);
    if (bridge.on) {
      const r = await postBridge('/fs/write', { path: rel, content: content }, 30000);
      if (r.ok) return r;
      if (!bridgeDown(r.error)) return r; /* 写超时不再静默写进虚拟盘 */
    }
    try {
      /* 0.18：写之前自动存快照（虚拟工作区里记录到 localStorage） */
      await vfsSnapAuto('写文件 ' + rel, [rel]);
      const r = await vfsWrite(rel, content);
      return { ok: true, path: rel, bytes: r.bytes, created: r.created };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  async function fsEdit(path, oldStr, newStr, all) {
    const rel = cleanRel(path, false);
    oldStr = oldStr == null ? '' : String(oldStr);
    newStr = newStr == null ? '' : String(newStr);
    if (!oldStr) return { ok: false, error: 'old_string 不能为空' };
    if (bridge.on) {
      const r = await postBridge('/fs/edit', { path: rel, old_string: oldStr, new_string: newStr, replace_all: !!all }, 30000);
      if (r.ok) return r;
      if (!bridgeDown(r.error)) return r;
    }
    try {
      const text = await vfsReadText(rel);
      /* 0.35：虚拟盘同样兼容 CRLF 文件（与桥接端 text-edit 规则一致） */
      const ed = applyTextEdit(text, oldStr, newStr, !!all);
      if (!ed.ok) return { ok: false, error: ed.error };
      await vfsSnapAuto('改文件 ' + rel, [rel]);
      await vfsWrite(rel, ed.text);
      return { ok: true, path: rel, replaced: ed.count };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  async function fsDelete(path) {
    const rel = cleanRel(path, false);
    if (bridge.on) {
      const r = await postBridge('/fs/delete', { path: rel }, 30000);
      if (r.ok) return r;
      if (!bridgeDown(r.error)) return r;
    }
    try { await vfsSnapAuto('删除 ' + rel, [rel]); await vfsDelete(rel); return { ok: true, path: rel }; }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  async function fsMove(from, to) {
    const a = cleanRel(from, false), b = cleanRel(to, false);
    if (bridge.on) {
      const r = await postBridge('/fs/move', { from: a, to: b }, 30000);
      if (r.ok) return r;
      if (!bridgeDown(r.error)) return r;
    }
    try { await vfsSnapAuto('移动 ' + a + ' → ' + b, [a, b]); await vfsMove(a, b); return { ok: true, from: a, to: b }; }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  async function fsSearch(pattern, opts) {
    opts = opts || {};
    pattern = String(pattern || '');
    if (!pattern) return { ok: false, error: '缺少 pattern' };
    if (bridge.on) {
      const r = await postBridge('/fs/search', { pattern: pattern, path: opts.path || '', glob: opts.glob || '', max: opts.max || 60 }, 30000);
      if (r.ok) return r;
      if (!bridgeDown(r.error)) return r;
    }
    await vfsReady;
    if (vfsMode === 'mem') return memSearch(pattern, opts);
    try {
      const base = cleanRel(opts.path || '', true);
      let rx;
      try { rx = new RegExp(pattern, opts.ignore_case ? 'i' : ''); }
      catch (e) { return { ok: false, error: '正则表达式有误：' + ((e && e.message) || e) }; }
      const glob = String(opts.glob || '').toLowerCase();
      const limit = Math.max(1, Math.min(200, Number(opts.max) || 60));
      const matches = [];
      let truncated = false;
      const globMatch = (p) => {
        if (!glob) return true;
        const nm = p.split('/').pop().toLowerCase();
        const re = new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
        return re.test(nm) || re.test(p.toLowerCase());
      };
      async function scanFiles(dir, prefix) {
        let items = [];
        for await (const [name, h] of dir.entries()) items.push([name, h]);
        items.sort((a, b) => a[0].localeCompare(b[0]));
        for (const [name, h] of items) {
          if (truncated) return;
          const p = prefix + name;
          if (h.kind === 'directory') { if (SKIP_DIRS.indexOf(name) < 0) await scanFiles(h, p + '/'); continue; }
          if (!globMatch(p)) continue;
          if (BIN_EXT.test(name)) continue;
          let text = '';
          try { const f = await h.getFile(); if (f.size > 400000) continue; text = await f.text(); } catch (e) { continue; }
          const lines = text.split('\n');
          for (let i = 0; i < lines.length; i++) {
            if (rx.test(lines[i])) {
              matches.push({ path: p, line: i + 1, text: lines[i].trim().slice(0, 240) });
              if (matches.length >= limit) { truncated = true; return; }
            }
          }
        }
      }
      const dir = await opfsDir(base, true);
      await scanFiles(dir, base ? base + '/' : '');
      return { ok: true, pattern: pattern, matches: matches, truncated: truncated };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }

  /* ---------------- 命令 / 网页 / 搜索 ---------------- */
  const NO_BRIDGE_CMD = function (what) {
    return (what || '这个工具') + '需要本地桥接（在电脑上运行一次，保持窗口开着即可）：\n' +
      '  在工作台文件夹里执行：python bridge/agent_bridge.py --root "D:\\你的项目文件夹"\n' +
      '  然后点工作台右上角「🗂 工作区」→「连接检测」。\n' +
      '（不连接桥接时仍可用浏览器虚拟工作区读写文件、用 run_js 做计算。）';
  };

  async function execCmd(command, timeout, opts) {
    if (!bridge.on) await refreshBridge();
    if (!bridge.on) return { ok: false, error: NO_BRIDGE_CMD('执行命令（run_command）') };
    const t = Math.max(1, Math.min(300, Number(timeout) || 60));
    const body = { command: String(command || ''), timeout: t };
    if (opts && opts.cwd) body.cwd = String(opts.cwd);
    if (opts && opts.session) body.session = String(opts.session);
    return await postBridge('/exec', body, (t + 12) * 1000);
  }

  /* ---------------- 0.28：本机运行时探测（node / python / git / 浏览器 / 剪贴板 / 截屏） ---------------- */
  let rtCache = null;
  async function runtimeInfo(force) {
    if (!force && rtCache && Date.now() - rtCache.t < 60000) return rtCache.data;
    if (!bridge.on) await refreshBridge();
    if (!bridge.on) { rtCache = { t: Date.now(), data: { ok: false, bridge: false } }; return rtCache.data; }
    const r = await postBridge('/runtime', { refresh: !!force }, 20000);
    const data = (r && r.ok !== false) ? r : { ok: false, error: (r && r.error) || '运行时探测失败' };
    rtCache = { t: Date.now(), data: data };
    return data;
  }

  function htmlToText(raw) {
    try {
      const doc = new DOMParser().parseFromString(raw, 'text/html');
      doc.querySelectorAll('script,style,noscript,svg,iframe,nav,footer,form').forEach((el) => el.remove());
      const title = (doc.title || '').trim();
      const text = ((doc.body && doc.body.textContent) || '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      return { title: title, text: text };
    } catch (e) { return { title: '', text: String(raw || '') }; }
  }

  async function fetchUrl(url) {
    if (!/^https?:\/\//i.test(String(url || '').trim())) return { ok: false, error: '只支持 http:// 或 https:// 地址' };
    if (!bridge.on) await refreshBridge();
    if (bridge.on) {
      return await postBridge('/fetch', { url: String(url).trim() }, 35000);
    }
    /* 无桥接：尝试浏览器直连（目标站点允许 CORS 才成功） */
    const ctrl = new AbortController();
    const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 15000);
    try {
      const res = await fetch(String(url).trim(), { signal: ctrl.signal });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      let raw = (await res.text()).slice(0, 200000);
      let title = '', text = raw;
      if (ct.indexOf('html') >= 0 || raw.replace(/^\s+/, '').charAt(0) === '<') { const o = htmlToText(raw); title = o.title; text = o.text; }
      if (text.length > 18000) text = text.slice(0, 18000) + '\n…（正文过长，已截断）';
      return { ok: true, status: res.status, url: res.url || String(url), contentType: ct, title: title, text: text, truncated: text.length > 18000 };
    } catch (e) {
      return { ok: false, error: '浏览器直连抓取失败（很可能是目标网站不允许跨域 CORS）。\n' + NO_BRIDGE_CMD('网页抓取（web_fetch）') + '\n原始错误：' + ((e && e.message) || e) };
    } finally { clearTimeout(timer); }
  }

  async function webSearch(query, count) {
    if (!bridge.on) await refreshBridge();
    if (!bridge.on) return { ok: false, error: NO_BRIDGE_CMD('网页搜索（web_search）') };
    return await postBridge('/search', { query: String(query || ''), count: Number(count) || 6 }, 30000);
  }

  /* ---------------- run_js：浏览器内沙箱 ---------------- */
  function runJs(code) {
    const timeoutMs = 12000;
    code = String(code == null ? '' : code);
    return new Promise((resolve) => {
      const workerSrc = [
        'function wfmt(v){ try{ if(typeof v==="string") return v; if(v instanceof Error) return v.stack||v.message; try{ return JSON.stringify(v); }catch(_){ return String(v); } }catch(_){ return String(v); } }',
        'onmessage = async function(e){',
        '  var logs=[]; var console={ log:function(){ logs.push(Array.prototype.map.call(arguments,wfmt).join(" ")); }, info:function(){ logs.push(Array.prototype.map.call(arguments,wfmt).join(" ")); }, warn:function(){ logs.push(Array.prototype.map.call(arguments,wfmt).join(" ")); }, error:function(){ logs.push(Array.prototype.map.call(arguments,wfmt).join(" ")); } };',
        '  try { var AF=Object.getPrototypeOf(async function(){}).constructor; var fn=new AF("console", e.data); var r=await fn(console); postMessage({ok:true, logs:logs, result:r===undefined?null:wfmt(r)}); }',
        '  catch(err){ postMessage({ok:false, logs:logs, error:String((err&&err.stack)||err)}); }',
        '};'
      ].join('\n');
      let w = null, url = '';
      try {
        url = URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' }));
        w = new Worker(url);
      } catch (e) { w = null; }
      if (w) {
        let settled = false;
        const done = (r) => { if (settled) return; settled = true; clearTimeout(t); try { w.terminate(); } catch (e) {} try { URL.revokeObjectURL(url); } catch (e) {} resolve(r); };
        const t = setTimeout(() => done({ ok: false, logs: [], error: '执行超时（' + (timeoutMs / 1000) + ' 秒）——检查是否有死循环' }), timeoutMs);
        w.onmessage = (ev) => done(ev.data || { ok: false, logs: [], error: 'Worker 没有返回' });
        w.onerror = (ev) => { try { w.terminate(); } catch (e) {} try { URL.revokeObjectURL(url); } catch (e) {} if (settled) return; settled = true; clearTimeout(t); runJsLocal(code, resolve); };
        w.postMessage(code);
        return;
      }
      runJsLocal(code, resolve);
    });
  }
  function runJsLocal(code, resolve) {
    const logs = [];
    const wfmt = (v) => { try { if (typeof v === 'string') return v; if (v instanceof Error) return v.stack || v.message; try { return JSON.stringify(v); } catch (e) { return String(v); } } catch (e) { return String(v); } };
    const c = { log: function () { logs.push(Array.prototype.map.call(arguments, wfmt).join(' ')); } };
    c.info = c.warn = c.error = c.log;
    try {
      const AF = Object.getPrototypeOf(async function () {}).constructor;
      const fn = new AF('console', code);
      Promise.resolve(fn(c)).then((r) => resolve({ ok: true, logs: logs, result: r === undefined ? null : wfmt(r) }))
        .catch((err) => resolve({ ok: false, logs: logs, error: String((err && err.stack) || err) }));
    } catch (err) { resolve({ ok: false, logs: logs, error: String((err && err.stack) || err) }); }
  }

  /* ---------------- 0.18 文件快照 / 回滚（浏览器虚拟工作区；连接桥接时由桥接端存磁盘快照） ----------------
     - 每次写 / 改 / 删 / 移动文件前自动存一份操作前状态（kind=op，只含受影响路径）
     - 手动快照 / 运行命令是全量（kind=full）
     - 回滚：恢复文件内容，并删除快照之后新增的文件
     - 虚拟工作区快照存 localStorage（ai-wb-snap-v1，最多 8 份 / 约 500KB）；桥接模式存 ~/.pixel-classroom/snapshots */
  const SNAP_KEY = 'ai-wb-snap-v1';
  const LOCAL_SNAP_MAX = BIG_STORE ? 12 : 8;
  const LOCAL_SNAP_BYTES_MAX = BIG_STORE ? 6 * 1024 * 1024 : 700 * 1024;
  let snapCache = null;
  function lsnapLoad() {
    if (snapCache) return snapCache;
    snapCache = [];
    try {
      const raw = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null');
      if (raw && Array.isArray(raw.items)) snapCache = raw.items;
    } catch (e) { snapCache = []; }
    return snapCache;
  }
  function lsnapSave(list) {
    const cut = list.slice(-LOCAL_SNAP_MAX);
    try {
      localStorage.setItem(SNAP_KEY, JSON.stringify({ v: 1, items: cut }));
      snapCache = cut;
      return true;
    } catch (e) { return false; }
  }
  function lsnapId() { return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function lsnapSummary(m) {
    const files = m.files || [];
    return {
      id: m.id, t: m.t, label: m.label || '', kind: m.kind || 'op', full: !!m.full, count: files.length,
      existed: files.filter((f) => f.existed).length, bytes: m.bytes || 0, truncated: !!m.truncated,
      paths: files.slice(0, 12).map((f) => f.path), local: true
    };
  }
  async function vfsAllFiles() {
    await vfsReady;
    const out = {};
    if (vfsMode === 'mem') {
      const db = memLoad();
      Object.keys(db.files).forEach((k) => { out[k] = String(db.files[k]); });
      return out;
    }
    try {
      const dir = await opfsDir('', true);
      let count = 0;
      async function walk(d, prefix) {
        for await (const [name, h] of d.entries()) {
          if (count >= 300) return;
          if (h.kind === 'directory') { if (SKIP_DIRS.indexOf(name) < 0) await walk(h, prefix + name + '/'); continue; }
          try {
            const f = await h.getFile();
            if (f.size <= (BIG_STORE ? 4 * 1024 * 1024 : 400000)) { out[prefix + name] = await f.text(); count++; }
          } catch (e) {}
        }
      }
      await walk(dir, '');
    } catch (e) {}
    return out;
  }
  async function vfsSnapAuto(label, paths, full) {
    try {
      const all = await vfsAllFiles();
      const files = [];
      let bytes = 0;
      let truncated = false;
      const add = (path, content) => {
        const s = String(content == null ? '' : content);
        const b = s.length * 2;
        if (bytes + b > LOCAL_SNAP_BYTES_MAX) { truncated = true; return; }
        bytes += b;
        files.push({ path: path, existed: true, content: s });
      };
      if (full) {
        Object.keys(all).sort().forEach((k) => add(k, all[k]));
      } else {
        const seen = {};
        (paths || []).forEach((rp) => {
          const rel = String(rp || '').replace(/\\/g, '/').replace(/^\/+/, '');
          if (!rel) return;
          let hit = false;
          Object.keys(all).forEach((k) => {
            if (k === rel || k.indexOf(rel + '/') === 0) { seen[k] = true; add(k, all[k]); hit = true; }
          });
          if (!hit) files.push({ path: rel, existed: false, content: '' });
        });
      }
      const m = {
        id: lsnapId(), t: Date.now(), label: String(label || (full ? '工作区快照' : '自动快照')).slice(0, 80),
        kind: full ? 'full' : 'op', full: !!full, files: files, bytes: bytes, truncated: truncated
      };
      let list = lsnapLoad().concat([m]);
      if (list.length > LOCAL_SNAP_MAX) list = list.slice(-LOCAL_SNAP_MAX);
      while (list.length && !lsnapSave(list)) list.shift();
      return list.length ? m : null;
    } catch (e) { return null; }
  }
  async function vfsSnapRestore(id) {
    const list = lsnapLoad();
    const m = id ? list.filter((x) => x.id === id)[0] : list[list.length - 1];
    if (!m) return { ok: false, error: id ? ('找不到快照：' + id) : '还没有任何快照（写文件 / 改文件 / 跑命令前会自动存）' };
    let restored = 0, removed = 0;
    try {
      const all = await vfsAllFiles();
      const known = {};
      if (m.full) {
        (m.files || []).forEach((f) => { known[f.path] = true; });
        for (const k of Object.keys(all)) {
          if (!known[k]) { try { await vfsDelete(k); removed++; } catch (e) {} }
        }
      }
      for (const f of (m.files || [])) {
        if (f.existed) { await vfsWrite(f.path, f.content == null ? '' : f.content); restored++; }
        else if (Object.prototype.hasOwnProperty.call(all, f.path)) {
          try { await vfsDelete(f.path); removed++; } catch (e) {}
        }
      }
      return { ok: true, snapshot: { id: m.id, label: m.label || '', t: m.t, kind: m.kind || 'op' }, restored: restored, removed: removed, skipped: 0, truncated: !!m.truncated, errors: [] };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  async function snapList() {
    if (bridge.on) {
      const r = await postBridge('/snap/list', {});
      if (r && r.ok) return r;
      return { ok: false, error: (r && r.error) || '读取快照列表失败' };
    }
    const items = lsnapLoad().slice().reverse().map(lsnapSummary);
    return { ok: true, items: items, local: true, max: LOCAL_SNAP_MAX };
  }
  async function snapCreate(label) {
    if (bridge.on) return await postBridge('/snap/create', { label: label || '手动快照' }, 60000);
    const m = await vfsSnapAuto(label || '手动快照', null, true);
    if (!m) return { ok: false, error: '浏览器本地存储空间不够，没存下快照（连接本地桥接后快照存磁盘，不受此限制）' };
    return { ok: true, snapshot: lsnapSummary(m), local: true };
  }
  async function snapRestore(id) {
    if (bridge.on) return await postBridge('/snap/restore', { id: id || '' }, 120000);
    return await vfsSnapRestore(id);
  }
  async function snapDelete(id) {
    if (bridge.on) return await postBridge('/snap/delete', { id: id }, 30000);
    const before = lsnapLoad();
    const after = before.filter((x) => x.id !== id);
    if (after.length === before.length) return { ok: false, error: '找不到快照：' + id };
    lsnapSave(after);
    return { ok: true, id: id };
  }

  /* ---------------- 工具执行入口 ---------------- */
  function fail(error) { return { ok: false, summary: String(error || '失败').slice(0, 86), text: '错误：' + String(error || '未知错误') }; }
  function asArgs(args) {
    if (args && typeof args === 'object' && !Array.isArray(args)) return args;
    return null;
  }

  /* 0.17：工具审计日志（最近 300 条，保存在本机；设置 → 数据与安全 可导出 / 清空） */
  const AUDIT_KEY = 'ai-wb-audit-v1';
  let auditCache = null;
  function auditLoad() {
    if (auditCache) return auditCache;
    auditCache = [];
    try {
      const raw = localStorage.getItem(AUDIT_KEY);
      const a = raw ? JSON.parse(raw) : null;
      if (Array.isArray(a)) auditCache = a.slice(-300);
    } catch (e) { auditCache = []; }
    return auditCache;
  }
  function auditSave() {
    try { localStorage.setItem(AUDIT_KEY, JSON.stringify(auditLoad().slice(-300))); } catch (e) {}
  }
  function auditTarget(name, args) {
    const a = args || {};
    let t = '';
    if (name === 'run_command') t = String(a.command || a.cmd || '');
    else if (name === 'web_fetch') t = String(a.url || '');
    else if (name === 'web_search') t = String(a.query || '');
    else if (name === 'search_files') t = String(a.pattern || '');
    else if (name === 'move_file') t = String(a.from || '') + ' → ' + String(a.to || '');
    else if (name === 'run_js') t = String(a.code || '').slice(0, 80);
    else if (name === 'check_page') t = String(a.path || '') + (a.wait_ms ? ' · ' + a.wait_ms + 'ms' : '');
    else if (name === 'run_node' || name === 'run_python') t = String(a.path || '').slice(0, 80) + (a.code ? ' (内联)' : '') + (Array.isArray(a.options) && a.options.length ? ' ' + a.options.join(' ') : '');
    else if (name === 'job') t = String(a.action || '') + ' ' + String(a.id || a.command || '').slice(0, 80);
    else if (name === 'browser') t = String(a.path || a.url || '');
    else if (name === 'memory') t = String(a.action || '') + ' ' + String(a.text || a.query || a.id || '').slice(0, 60);
    else if (name === 'clipboard') t = String(a.action || '');
    else t = String(a.path || a.from || a.url || '');
    return t.replace(/\s+/g, ' ').slice(0, 160);
  }
  function auditPush(name, args, res, ms) {
    try {
      const list = auditLoad();
      list.push({
        t: Date.now(), name: String(name || ''), ok: res ? res.ok !== false : false,
        target: auditTarget(name, args), summary: String((res && res.summary) || '').slice(0, 160), ms: Math.max(0, Number(ms) || 0)
      });
      if (list.length > 300) list.splice(0, list.length - 300);
      auditSave();
    } catch (e) {}
  }
  function getAudit(n) { return auditLoad().slice(-(Number(n) || 30)).reverse(); }
  function clearAudit() { auditCache = []; try { localStorage.removeItem(AUDIT_KEY); } catch (e) {} return true; }
  async function fetchBridgeAudit(limit) {
    if (!bridge.on) await refreshBridge();
    if (!bridge.on) return { ok: false, error: bridge.err || '本地桥接未连接' };
    try {
      const res = await fetch(bridgeBase() + '/audit?limit=' + encodeURIComponent(String(limit || 100)), { cache: 'no-store' });
      return await res.json();
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }

  async function runTool(name, rawArgs) {
    const t0 = Date.now();
    const snapshotArgs = asArgs(rawArgs) || {};
    let res;
    try { res = await runToolInner(name, rawArgs); }
    catch (e) { res = fail(String((e && e.message) || e)); }
    auditPush(name, snapshotArgs, res, Date.now() - t0);
    return res;
  }
  async function runToolInner(name, rawArgs) {
    const args = asArgs(rawArgs);
    if (!args) return { ok: false, summary: name + ' · 参数无法解析', text: '错误：工具参数不是合法 JSON 对象，请重新调用并检查引号和逗号。' };
    try {
      if (name === 'list_dir') {
        const p = String(args.path || '');
        const r = await fsList(p, Number(args.depth) || 2);
        if (!r.ok) return fail(r.error || '列出失败');
        const ent = r.entries || [];
        const lines = ent.map((e) => (e.dir ? '📁 ' + e.path : '📄 ' + e.path + '  (' + fmtSize(e.size) + ')'));
        const text = (p ? p + '/\n' : '工作区根目录\n') + (lines.length ? lines.join('\n') : '（空目录）') + (r.truncated ? '\n…（条目过多，已截断）' : '');
        return { ok: true, summary: 'list_dir ' + (p || '.') + ' · ' + ent.length + ' 项', text: text };
      }
      if (name === 'read_file') {
        const p = String(args.path || '');
        const offset = Math.max(1, Number(args.offset) || 1);
        const limit = Math.max(1, Math.min(600, Number(args.limit) || 160));
        const r = await fsRead(p, offset, limit);
        if (!r.ok) return fail(r.error || '读取失败');
        const lines = String(r.numbered || '');
        const title = '── ' + r.path + '（共 ' + r.totalLines + ' 行' + (r.size != null ? ' · ' + fmtSize(r.size) : '') + '，显示 ' + r.startLine + '–' + r.endLine + ' 行）──\n';
        const tail = (r.truncated ? '\n…（还有更多行，可用 offset 继续读）' : '');
        return { ok: true, summary: 'read_file ' + r.path + ' · ' + r.startLine + '–' + r.endLine + '/' + r.totalLines + ' 行', text: title + (lines || '（空文件）') + tail, path: r.path };
      }
      if (name === 'write_file') {
        const p = String(args.path || '');
        const content = args.content == null ? '' : String(args.content);
        const enc = String(args.encoding || '').toLowerCase();
        /* 0.28：encoding:'base64' → 写入二进制文件（图片 / PDF / zip 等） */
        if (enc === 'base64') {
          const rb = await fsWrite(p, content, { encoding: 'base64' });
          if (!rb.ok) return fail(rb.error || '写入失败');
          return { ok: true, summary: 'write_file ' + rb.path + ' · 二进制 ' + fmtSize(rb.bytes) + (rb.created ? ' · 新建' : ' · 覆盖') + (rb.unchanged ? ' · 未变化' : ''), text: '已' + (rb.created ? '新建' : '覆盖写入') + ' ' + rb.path + '（二进制 ' + rb.bytes + ' 字节，base64 解码后写入）。' + (rb.snapshot ? '（改前已自动快照 ' + rb.snapshot + '）' : ''), path: rb.path };
        }
        if (enc && enc !== 'utf8' && enc !== 'text' && enc !== 'utf-8') return fail('write_file 的 encoding 只支持 utf8（默认）或 base64');
        const r = await fsWrite(p, content);
        if (!r.ok) return fail(r.error || '写入失败');
        return { ok: true, summary: 'write_file ' + r.path + ' · ' + fmtSize(r.bytes) + (r.created ? ' · 新建' : ' · 覆盖'), text: '已' + (r.created ? '新建' : '覆盖写入') + ' ' + r.path + '（' + r.bytes + ' 字节）。' + (r.snapshot ? '（改前已自动快照 ' + r.snapshot + '）' : ''), path: r.path };
      }
      if (name === 'edit_file') {
        const r = await fsEdit(String(args.path || ''), args.old_string, args.new_string, !!args.replace_all);
        if (!r.ok) return fail(r.error || '修改失败');
        return { ok: true, summary: 'edit_file ' + r.path + ' · 替换 ' + r.replaced + ' 处', text: '已修改 ' + r.path + '（替换 ' + r.replaced + ' 处）。' + (r.snapshot ? '（改前已自动快照 ' + r.snapshot + '）' : ''), path: r.path };
      }
      if (name === 'delete_file') {
        const r = await fsDelete(String(args.path || ''));
        if (!r.ok) return fail(r.error || '删除失败');
        return { ok: true, summary: 'delete_file ' + r.path, text: '已删除 ' + r.path + '。' + (r.snapshot ? '（删前已自动快照 ' + r.snapshot + '）' : '') };
      }
      if (name === 'move_file') {
        const r = await fsMove(String(args.from || ''), String(args.to || ''));
        if (!r.ok) return fail(r.error || '移动失败');
        return { ok: true, summary: 'move_file ' + r.from + ' → ' + r.to, text: '已移动：' + r.from + ' → ' + r.to + (r.snapshot ? '（移动前已自动快照 ' + r.snapshot + '）' : ''), path: r.to };
      }
      if (name === 'search_files') {
        const r = await fsSearch(String(args.pattern || ''), args);
        if (!r.ok) return fail(r.error || '搜索失败');
        const ms = r.matches || [];
        const lines = ms.map((m) => m.path + ':' + m.line + ': ' + m.text);
        const text = (lines.length ? lines.join('\n') : '没有匹配「' + args.pattern + '」的内容') + (r.truncated ? '\n…（匹配过多，已截断）' : '');
        return { ok: true, summary: 'search_files「' + String(args.pattern || '').slice(0, 28) + '」· ' + ms.length + ' 处' + (r.truncated ? '+' : ''), text: text };
      }
      if (name === 'run_command') {
        const cmd = String(args.command || args.cmd || '');
        if (!cmd.trim()) return fail('缺少 command');
        /* 0.28：cwd（子目录）+ session（持久 shell 会话：同一会话名下的命令共享 cwd / 变量） */
        const r = await execCmd(cmd, args.timeout, { cwd: args.cwd, session: args.session });
        if (r.ok === false && r.error && !r.stdout && !r.stderr && r.code === undefined) return fail(r.error);
        const code = r.code != null ? r.code : (r.timedOut ? -1 : 0);
        let text = '$ ' + (args.session ? '[' + String(args.session).slice(0, 30) + '] ' : '') + (args.cwd ? '(cwd ' + String(args.cwd) + ') ' : '') + cmd + '\n';
        if (r.stdout) text += r.stdout.replace(/\s+$/, '') + '\n';
        if (r.stderr) text += '[stderr]\n' + r.stderr.replace(/\s+$/, '') + '\n';
        text += '[exit code] ' + code + (r.timedOut ? '（超时）' : '') + (r.shell ? ' · ' + r.shell : '') + (r.session ? ' · session ' + r.session : '');
        if (r.snapshot) text += '\n（执行前已自动快照：' + r.snapshot + '；要撤销这次命令的改动可用 rollback_snapshot 传这个 id）';
        const ok = code === 0;
        return { ok: ok, summary: 'run_command ' + cmd.replace(/\s+/g, ' ').slice(0, 46) + ' · ' + (ok ? '成功' : '退出码 ' + code), text: text };
      }
      if (name === 'snapshot_workspace') {
        const r = await snapCreate(String(args.label || 'AI 手动快照'));
        if (!r || !r.ok) return fail((r && r.error) || '快照失败');
        const s2 = r.snapshot || {};
        return {
          ok: true, summary: 'snapshot_workspace · ' + (s2.count || 0) + ' 个文件 · ' + String(s2.id || ''),
          text: '已创建工作区全量快照：\n  快照 ID：' + (s2.id || '') + '\n  名称：' + (s2.label || '') + '\n  记录文件：' + (s2.count || 0) + ' 个' +
            (s2.truncated ? '（超过上限已截断，部分文件未纳入）' : '') +
            '\n出问题可用 rollback_snapshot（传这个 id 或不传 = 最新一份）回滚到这份快照。'
        };
      }
      if (name === 'list_snapshots') {
        const r = await snapList();
        if (!r || !r.ok) return fail((r && r.error) || '读取快照失败');
        const lim = Math.max(1, Math.min(30, Number(args.limit) || 12));
        const items = (r.items || []).slice(0, lim);
        const lines = items.map((x, i) => {
          const d = new Date(x.t || 0);
          const p = (n) => String(n).padStart(2, '0');
          return (i + 1) + '. [' + (x.kind === 'full' ? '全量' : '自动') + '] ' + (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ' · ' + (x.label || '') + ' · ' + (x.count || 0) + ' 个文件' + (x.truncated ? '（截断）' : '') + '\n   id: ' + x.id + (x.paths && x.paths.length ? '\n   涉及: ' + x.paths.slice(0, 6).join('、') + ((x.count || 0) > 6 ? ' …' : '') : '');
        });
        return {
          ok: true, summary: 'list_snapshots · ' + items.length + ' 份',
          text: items.length ? lines.join('\n') : '还没有任何快照。写 / 改 / 删 / 移动文件或跑命令前系统会自动存一份；也可以调用 snapshot_workspace 手动创建。'
        };
      }
      if (name === 'rollback_snapshot') {
        const r = await snapRestore(String(args.id || ''));
        if (!r || !r.ok) return fail((r && r.error) || '回滚失败');
        const s2 = r.snapshot || {};
        return {
          ok: true, summary: 'rollback_snapshot · 恢复 ' + (r.restored || 0) + ' 个 / 删除 ' + (r.removed || 0) + ' 个',
          text: '已回滚到快照 ' + (s2.id || '') + '（' + (s2.label || '') + '）：恢复 ' + (r.restored || 0) + ' 个文件，删除快照之后新增的 ' + (r.removed || 0) + ' 个文件' +
            (r.skipped ? '，跳过 ' + r.skipped + ' 个（过大或无法读取）' : '') +
            (r.errors && r.errors.length ? '\n部分失败：' + r.errors.slice(0, 5).join('；') : '') +
            (r.truncated ? '\n注意：这份快照过大被截断过，只回滚了纳入快照的文件。' : '')
        };
      }
      if (name === 'web_fetch') {
        const r = await fetchUrl(args.url);
        if (r.ok === false) {
          const extra = r.status ? '（HTTP ' + r.status + '）' : '';
          return fail((r.error || '抓取失败') + extra);
        }
        let text = 'URL: ' + (r.url || args.url) + '\nHTTP: ' + r.status + (r.title ? '\n标题: ' + r.title : '') + '\n\n' + (r.text || '（无正文）');
        if (text.length > 16000) text = text.slice(0, 16000) + '\n…（过长已截断）';
        return { ok: true, summary: 'web_fetch ' + String(r.title || args.url || '').slice(0, 42), text: text };
      }
      if (name === 'web_search') {
        const r = await webSearch(args.query, args.count);
        if (r.ok === false) return fail(r.error || '搜索失败');
        const out = (r.results || []).map((x, i) => (i + 1) + '. ' + x.title + '\n   ' + x.url + '\n   ' + (x.snippet || '')).join('\n');
        return { ok: true, summary: 'web_search「' + String(args.query || '').slice(0, 28) + '」· ' + (r.results || []).length + ' 条', text: out || '没有搜索到结果' };
      }
      if (name === 'run_js') {
        const r = await runJs(args.code || '');
        const parts = [];
        if (r.logs && r.logs.length) parts.push(r.logs.join('\n'));
        if (r.ok) {
          if (r.result != null && r.result !== 'null') parts.push('=> ' + r.result);
          return { ok: true, summary: 'run_js · 成功', text: parts.join('\n') || '（执行完成，无输出）' };
        }
        parts.push('错误：' + (r.error || '执行失败'));
        return { ok: false, summary: 'run_js · 出错', text: parts.join('\n') };
      }
      if (name === 'check_page') {
        /* 0.27：隐藏 iframe 真实渲染网页（在预览模块里实现，这里只做转发） */
        if (!window.Preview || typeof Preview.checkPage !== 'function') return fail('预览模块还没加载，无法检查网页');
        return await Preview.checkPage(args);
      }
      /* ================= 0.28：补上 env-report 缺口 ================= */
      if (name === 'run_node' || name === 'run_python') {
        if (!bridge.on) await refreshBridge();
        if (!bridge.on) return fail(NO_BRIDGE_CMD(name === 'run_node' ? '运行 Node（run_node）' : '运行 Python（run_python）'));
        const body = {
          path: args.path ? String(args.path) : '',
          code: args.code != null ? String(args.code) : '',
          args: Array.isArray(args.args) ? args.args.map(String) : [],
          options: Array.isArray(args.options) ? args.options.map(String) : [],
          timeout: Math.max(1, Math.min(300, Number(args.timeout) || 60)),
          cwd: args.cwd ? String(args.cwd) : ''
        };
        const t = body.timeout;
        const r = await postBridge(name === 'run_node' ? '/run/node' : '/run/python', body, (t + 15) * 1000);
        if (r.ok === false && r.error) return fail(r.error);
        const code = r.code != null ? r.code : -1;
        let text = '$ ' + (name === 'run_node' ? 'node ' : 'python ') + (body.options.join(' ') + (body.options.length ? ' ' : '')) + (body.path || (body.code ? '-e "<内联代码>"' : '')) + (body.args.length ? ' ' + body.args.join(' ') : '') + '\n';
        if (r.stdout) text += String(r.stdout).replace(/\s+$/, '') + '\n';
        if (r.stderr) text += '[stderr]\n' + String(r.stderr).replace(/\s+$/, '') + '\n';
        text += '[exit code] ' + code + (r.timedOut ? '（超时）' : '') + (r.runtime ? ' · ' + r.runtime : '');
        const ok = code === 0 && !r.timedOut;
        return { ok: ok, summary: name + ' ' + (body.path || '内联脚本') + ' · ' + (ok ? '成功' : '退出码 ' + code), text: text };
      }
      if (name === 'install_runtime') {
        if (!bridge.on) await refreshBridge();
        if (!bridge.on) return fail(NO_BRIDGE_CMD('下载便携运行时（install_runtime）'));
        const kind = String(args.kind || '').toLowerCase();
        if (kind !== 'node' && kind !== 'python') return fail('kind 只能是 "node" 或 "python"');
        const r = await postBridge('/runtime/install', { kind: kind, version: args.version ? String(args.version) : '' }, 320000);
        if (r.ok === false) return fail(r.error || '下载失败');
        const sz = r.bytes ? (' · ' + fmtSize(r.bytes)) : '';
        const text = (r.already ? '便携版 ' + (kind === 'node' ? 'Node' : 'Python') + ' 已经安装好了：' : '已下载并安装便携版 ' + (kind === 'node' ? 'Node' : 'Python') + '：') +
          '\n  版本：' + (r.version || '未知') + (sz ? '\n  下载大小：' + fmtSize(r.bytes) : '') +
          '\n  位置：' + (r.path || r.dir || '') +
          (r.note ? '\n  ' + r.note : '');
        return { ok: true, summary: 'install_runtime ' + kind + ' · ' + (r.already ? '已安装' : '已下载') + ' ' + (r.version || ''), text: text };
      }
      if (name === 'job') {
        if (!bridge.on) await refreshBridge();
        if (!bridge.on) return fail(NO_BRIDGE_CMD('后台任务（job）'));
        const act = String(args.action || '').toLowerCase();
        let bp = '/job/' + act, body = {}, timeout = 30000;
        const tail = args.tail ? Math.max(200, Math.min(30000, Number(args.tail) || 5000)) : 5000;
        if (act === 'start') {
          if (!String(args.command || '').trim()) return fail('action=start 需要 command');
          body = { command: String(args.command), name: args.name ? String(args.name) : '', cwd: args.cwd ? String(args.cwd) : '' };
        } else if (act === 'list') {
          body = {};
        } else if (act === 'poll' || act === 'stop') {
          if (!args.id) return fail('action=' + act + ' 需要 id');
          body = { id: String(args.id), tail: tail };
        } else if (act === 'wait') {
          if (!args.id) return fail('action=wait 需要 id');
          const wt = Math.max(1, Math.min(120, Number(args.timeout) || 30));
          body = { id: String(args.id), timeout: wt, tail: tail };
          timeout = (wt + 15) * 1000;
        } else return fail('job 的 action 只能是 start / list / poll / wait / stop');
        const r = await postBridge(bp, body, timeout);
        if (r.ok === false) return fail(r.error || '后台任务操作失败');
        if (act === 'list') {
          const items = r.items || [];
          const lines = items.map((x) => (x.running ? '⏳ 运行中' : (x.code === 0 ? '✓ 已完成' : '✗ 退出码 ' + x.code)) + ' · ' + x.id + ' · ' + (x.name || '') + ' · 已跑 ' + Math.round((x.ms || 0) / 100) / 10 + 's · 输出 ' + fmtSize(x.outBytes || 0) + '\n    $ ' + String(x.command || '').slice(0, 120));
          return { ok: true, summary: 'job · ' + items.length + ' 个后台任务', text: items.length ? lines.join('\n') : '还没有后台任务。用 job action=start 启动一个。' };
        }
        if (act === 'start') {
          return { ok: true, summary: 'job 启动 · ' + r.id + ' · ' + (r.name || ''), text: '后台任务已启动：\n  任务 ID：' + r.id + '\n  名称：' + (r.name || '') + '\n  命令：' + r.command + '\n用 job（action=poll 或 wait，id="' + r.id + '"）查看输出与退出码；action=stop 可以随时终止。' };
        }
        const st = r.running ? '⏳ 运行中（已跑 ' + Math.round((r.ms || 0) / 100) / 10 + 's）' : (r.code === 0 ? '✓ 已完成（退出码 0）' : '✗ 结束（退出码 ' + r.code + '）');
        let text = '任务 ' + r.id + (r.name ? '「' + r.name + '」' : '') + ' · ' + st + ' · 用时 ' + Math.round((r.ms || 0) / 100) / 10 + 's\n$ ' + r.command + '\n';
        if (r.stdout) text += '── stdout（共 ' + fmtSize(r.outBytes || 0) + '）──\n' + r.stdout + '\n';
        if (r.stderr) text += '── stderr（共 ' + fmtSize(r.errBytes || 0) + '）──\n' + r.stderr + '\n';
        if (!r.stdout && !r.stderr) text += '（还没有输出）';
        if (r.running && act !== 'stop') text += '\n（任务仍在后台运行，过几秒再 poll / wait）';
        const okj = act === 'stop' ? true : !(r.code && r.code !== 0);
        return { ok: okj, summary: 'job ' + act + ' · ' + r.id + ' · ' + (r.running ? '运行中' : ('退出码 ' + r.code)), text: text };
      }
      if (name === 'browser') {
        if (!bridge.on) await refreshBridge();
        if (!bridge.on) return fail(NO_BRIDGE_CMD('真实浏览器（browser）') + '\n网页版可以用 check_page 做内置渲染检查。');
        const wms = Math.max(200, Math.min(15000, Number(args.wait_ms) || 2500));
        const body = { path: args.path ? String(args.path) : '', url: args.url ? String(args.url) : '', wait_ms: wms, eval: args.eval != null ? String(args.eval) : '', screenshot: args.screenshot === undefined ? null : args.screenshot };
        const r = await postBridge('/browser/check', body, wms + 45000);
        if (r.noElectron) return fail(r.error || '真实浏览器需要桌面端（Electron 内置桥接）');
        if (r.error && !r.title) return fail('browser · ' + r.error);
        const lines = [];
        lines.push('[真实浏览器] ' + (r.path || r.url || '') + ' · 标题「' + (r.title || '无') + '」· ' + (r.loadMs ? Math.round(r.loadMs / 100) / 10 + 's' : '') + (r.how === 'timeout' ? ' · ⚠ 加载超时' : ''));
        if (r.mainFail) lines.push('⚠ ' + r.mainFail);
        const c = r.counts || {};
        lines.push('页面：元素 ' + (c.el || 0) + ' · 按钮 ' + (c.buttons || 0) + ' · canvas ' + (c.canvas || 0) + (r.canvas ? '（' + r.canvas.w + '×' + r.canvas.h + '，显示 ' + r.canvas.clientW + '×' + r.canvas.clientH + '）' : '') + ' · img ' + (c.img || 0) + (c.brokenImg ? '（失效 ' + c.brokenImg + '）' : '') + ' · script ' + (c.script || 0) + ' · iframe ' + (c.iframe || 0) + ' · WebGL ' + (r.webgl ? '可用' : '不可用'));
        if (r.loading && r.loading.length) lines.push('加载层仍可见：' + r.loading.join('、'));
        const logs = r.logs || [];
        const errs = r.errors || [];
        if (errs.length) {
          lines.push('✗ 控制台报错 / 未捕获异常（' + errs.length + '）：');
          errs.slice(0, 14).forEach((e) => lines.push('  - ' + e));
        }
        const others = logs.filter((l) => l.level !== 'error');
        if (others.length) {
          lines.push('console（' + others.length + ' 条，非 error）：');
          others.slice(0, 18).forEach((l) => lines.push('  [' + l.level + '] ' + String(l.text).replace(/\s+/g, ' ').slice(0, 240) + (l.src || l.line ? '  (' + (l.src || '?') + ':' + (l.line || 0) + ')' : '')));
          if (others.length > 18) lines.push('  …（还有 ' + (others.length - 18) + ' 条）');
        }
        if (!logs.length) lines.push('console：没有任何输出');
        const fr = r.failedRequests || [];
        if (fr.length) {
          lines.push('资源加载失败（' + fr.length + '）：');
          fr.slice(0, 10).forEach((x) => lines.push('  - ' + x.url + ' · ' + x.error));
        }
        if (r.evalResult) {
          if (r.evalResult.ok) {
            const v = r.evalResult.value;
            lines.push('eval 结果：' + (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 1200));
          } else lines.push('eval 出错：' + String(r.evalResult.error || '').slice(0, 600));
        }
        if (r.text) lines.push('页面可见文字（前 300 字）：' + String(r.text).slice(0, 300));
        if (r.shot) lines.push('截图已保存：' + r.shot + '（可在右侧预览查看）');
        const hasProblem = !!(r.failed || r.mainFail || errs.length || fr.length);
        return { ok: !hasProblem, summary: 'browser ' + (r.path || r.url || '') + ' · ' + (hasProblem ? (errs.length ? errs.length + ' 个报错' : '有问题') : '通过') + (r.shot ? ' · 已截图' : ''), text: lines.join('\n'), path: r.shot || '' };
      }
      if (name === 'snapshot_diff') {
        if (!bridge.on) await refreshBridge();
        if (!bridge.on) return fail(NO_BRIDGE_CMD('快照差异（snapshot_diff）'));
        const r = await postBridge('/snap/diff', { id: args.id ? String(args.id) : '', id_b: args.id_b ? String(args.id_b) : '' }, 60000);
        if (r.ok === false) return fail(r.error || '比较失败');
        const d0 = new Date(r.base.t || 0); const p2 = (x) => String(x).padStart(2, '0');
        const lines = [];
        lines.push('对比基准：' + r.base.id + '（' + (r.base.label || r.base.kind || '快照') + ' · ' + (d0.getMonth() + 1) + '-' + p2(d0.getDate()) + ' ' + p2(d0.getHours()) + ':' + p2(d0.getMinutes()) + '） → ' + (r.target ? ('快照 ' + r.target.id + '（' + (r.target.label || '') + '）') : '当前工作区'));
        if (!r.total) { lines.push('两边内容完全一样，没有差异。'); }
        else {
          lines.push('共 ' + r.total + ' 个文件有变化（+' + (r.add || 0) + ' −' + (r.del || 0) + ' 行）：');
          (r.files || []).forEach((f) => {
            lines.push((f.status === 'added' ? 'A ' : (f.status === 'removed' ? 'D ' : 'M ')) + f.path + '  (+' + (f.add || 0) + ' −' + (f.del || 0) + ')' + (f.note ? '  ' + f.note : ''));
          });
          if (r.total > (r.files || []).length) lines.push('…（还有 ' + (r.total - (r.files || []).length) + ' 个文件未列出）');
          if (r.diff) lines.push('\n' + r.diff);
          if (r.truncated) lines.push('…（diff 过长已截断）');
        }
        return { ok: true, summary: 'snapshot_diff · ' + r.total + ' 个文件变化', text: lines.join('\n') };
      }
      if (name === 'read_pdf') {
        if (!bridge.on) await refreshBridge();
        if (!bridge.on) return fail(NO_BRIDGE_CMD('读取 PDF（read_pdf）'));
        const r = await postBridge('/pdf/text', { path: String(args.path || '') }, 60000);
        if (r.ok === false) return fail(r.error || 'PDF 解析失败');
        const lines = ['PDF：' + r.path + '（' + fmtSize(r.bytes || 0) + ' · ' + (r.pages || 0) + ' 页 · 抽取 ' + (r.chars || 0) + ' 字）'];
        (r.notes || []).forEach((n) => lines.push('提示：' + n));
        if (r.text) lines.push('── 正文 ──\n' + r.text);
        return { ok: true, summary: 'read_pdf ' + r.path + ' · ' + (r.chars || 0) + ' 字', text: lines.join('\n'), path: r.path };
      }
      if (name === 'clipboard') {
        if (!bridge.on) await refreshBridge();
        if (!bridge.on) return fail(NO_BRIDGE_CMD('剪贴板（clipboard）'));
        const act = String(args.action || 'get').toLowerCase();
        const r = await postBridge('/clip', { action: act, text: args.text != null ? String(args.text) : '' }, 15000);
        if (r.ok === false) return fail(r.error || '剪贴板操作失败');
        if (act === 'set' || act === 'write' || act === 'copy') return { ok: true, summary: 'clipboard 写入 · ' + fmtSize(r.bytes || 0), text: '已写入系统剪贴板（' + (r.bytes || 0) + ' 字节）。' };
        const t = String(r.text || '');
        return { ok: true, summary: 'clipboard 读取 · ' + (r.length || 0) + ' 字', text: t ? ('剪贴板内容（' + (r.length || 0) + ' 字）：\n' + t) : '（剪贴板里没有文本）' };
      }
      if (name === 'screen_shot') {
        if (!bridge.on) await refreshBridge();
        if (!bridge.on) return fail(NO_BRIDGE_CMD('整屏截图（screen_shot）'));
        const r = await postBridge('/screen/shot', { source: args.source ? String(args.source) : '', name: args.name ? String(args.name) : '' }, 30000);
        if (r.ok === false) return fail(r.error || '截图失败');
        return { ok: true, summary: 'screen_shot · ' + r.path + (r.source ? ' · ' + r.source : ''), text: '已截屏并保存到工作区：' + r.path + '（' + (r.width || 0) + '×' + (r.height || 0) + (r.source ? ' · ' + r.source : '') + '）。可在右侧预览或工作区里打开。', path: r.path };
      }
      if (name === 'memory') {
        if (!window.WBMemory) return fail('长期记忆模块还没加载');
        const act = String(args.action || '').toLowerCase();
        const fmtItem = (x) => { const d = new Date(x.t || 0); const p = (n) => String(n).padStart(2, '0'); return '- [' + (d.getMonth() + 1) + '-' + p(d.getDate()) + (x.tag ? ' · ' + x.tag : '') + '] ' + x.text + '  (id ' + x.id + ')'; };
        if (act === 'add') {
          const r = WBMemory.add(args.text, args.tag);
          if (!r.ok) return fail(r.error || '保存记忆失败');
          return { ok: true, summary: 'memory add · 共 ' + r.count + ' 条', text: (r.dup ? '这条记忆已经存在（已刷新时间）：' : '已记住（共 ' + r.count + ' 条，跨会话保存）：') + '\n  [' + r.id + '] ' + r.text };
        }
        if (act === 'list') {
          const items = WBMemory.list(args.limit || 20);
          return { ok: true, summary: 'memory · 共 ' + WBMemory.count() + ' 条 · 显示 ' + items.length, text: items.length ? ('长期记忆（最新在前，共 ' + WBMemory.count() + ' 条）：\n' + items.map(fmtItem).join('\n')) : '还没有长期记忆。用 memory action=add 记下值得跨对话保留的信息。' };
        }
        if (act === 'search') {
          const items = WBMemory.search(args.query, args.limit || 20);
          return { ok: true, summary: 'memory search「' + String(args.query || '').slice(0, 20) + '」· ' + items.length + ' 条', text: items.length ? items.map(fmtItem).join('\n') : '没有找到包含「' + String(args.query || '') + '」的记忆' };
        }
        if (act === 'forget') {
          const r = WBMemory.forget(args.id);
          if (!r.ok) return fail(r.error || '删除失败');
          return { ok: true, summary: 'memory forget · 剩 ' + r.count + ' 条', text: '已删除记忆 ' + args.id + '（还剩 ' + r.count + ' 条）' };
        }
        if (act === 'clear') {
          const r = WBMemory.clear();
          return { ok: true, summary: 'memory clear · 清空 ' + r.removed + ' 条', text: '已清空长期记忆（' + r.removed + ' 条）' };
        }
        return fail('memory 的 action 只能是 add / list / search / forget / clear');
      }
      return fail('未知工具：' + name);
    } catch (e) {
      return fail(String((e && e.message) || e));
    }
  }

  /* ---------------- 原样读取（0.14 侧栏预览 / 备份用） ---------------- */
  const MIME_BY_EXT = {
    html: 'text/html;charset=utf-8', htm: 'text/html;charset=utf-8', css: 'text/css;charset=utf-8',
    js: 'text/javascript;charset=utf-8', mjs: 'text/javascript;charset=utf-8', json: 'application/json;charset=utf-8',
    md: 'text/markdown;charset=utf-8', markdown: 'text/markdown;charset=utf-8', txt: 'text/plain;charset=utf-8',
    svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon',
    xml: 'application/xml;charset=utf-8', csv: 'text/csv;charset=utf-8', yml: 'text/yaml;charset=utf-8', yaml: 'text/yaml;charset=utf-8'
  };
  function mimeOf(path) {
    const ext = String(path || '').split('.').pop().toLowerCase();
    return MIME_BY_EXT[ext] || 'application/octet-stream';
  }
  async function fileBlob(path) {
    const rel = cleanRel(path, false);
    if (bridge.on) {
      const res = await fetch(bridgeBase() + '/fs/download?path=' + encodeURIComponent(rel), { cache: 'no-store' });
      /* 0.27 修：文件不存在时桥接返回 200 + application/json（{ok:false,error}），以前会被当成文件内容读进来 */
      const ct = String(res.headers.get('content-type') || '');
      if (/application\/json/i.test(ct)) {
        let j = null;
        try { j = await res.json(); } catch (e) {}
        throw new Error((j && j.error) || ('文件不存在或无法读取：' + rel));
      }
      if (!res.ok) throw new Error('桥接读取失败（HTTP ' + res.status + '）');
      return await res.blob();
    }
    await vfsReady;
    if (vfsMode === 'mem') return new Blob([memReadRaw(rel)], { type: mimeOf(rel) });
    const fh = await opfsFile(rel, false);
    const f = await fh.getFile();
    return new Blob([await f.arrayBuffer()], { type: mimeOf(rel) });
  }
  async function readAll(path, maxBytes) {
    const rel = cleanRel(path, false);
    const cap = maxBytes || 2.5 * 1024 * 1024;
    try {
      if (bridge.on) {
        try {
          const b = await fileBlob(rel);
          if (b.size > cap) return { ok: false, error: '文件较大（' + fmtSize(b.size) + '），超过 2.5MB 不能预览，可点下载查看' };
          return { ok: true, path: rel, text: await b.text(), bytes: b.size };
        } catch (e) {
          if (!/桥接|连不上|超时|Failed to fetch/.test(String((e && e.message) || e))) return { ok: false, error: String((e && e.message) || e) };
          /* 桥接突然断开时退回虚拟工作区 */
        }
      }
      await vfsReady;
      if (vfsMode === 'mem') {
        const raw = memReadRaw(rel);
        if (memBytes(raw) > cap) return { ok: false, error: '文件较大，不能预览' };
        return { ok: true, path: rel, text: raw, bytes: memBytes(raw) };
      }
      const fh = await opfsFile(rel, false);
      const f = await fh.getFile();
      if (f.size > cap) return { ok: false, error: '文件较大（' + fmtSize(f.size) + '），超过 2.5MB 不能预览，可点下载查看' };
      const text = await f.text();
      return { ok: true, path: rel, text: text, bytes: f.size };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }
  async function clearVfs() {
    await vfsReady;
    if (vfsMode === 'mem') {
      try { localStorage.removeItem(MEM_KEY); } catch (e) {}
      return { ok: true, kind: 'mem' };
    }
    try {
      const root = await opfsRoot();
      const names = [];
      for await (const [name] of root.entries()) names.push(name);
      for (const n of names) { try { await root.removeEntry(n, { recursive: true }); } catch (e) {} }
      return { ok: true, kind: 'opfs', removed: names.length };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }

  /* ---------------- 下载 / 预览（弹窗用） ---------------- */
  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  function download(path) {
    let rel;
    try { rel = cleanRel(path, false); } catch (e) { toast(String((e && e.message) || e)); return; }
    if (bridge.on) {
      fetch(bridgeBase() + '/fs/download?path=' + encodeURIComponent(rel), { cache: 'no-store' })
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
        .then((b) => { saveBlob(b, rel.split('/').pop()); })
        .catch((e) => toast('下载失败：' + ((e && e.message) || e)));
      return;
    }
    (async () => {
      try {
        await vfsReady;
        if (vfsMode === 'mem') {
          saveBlob(new Blob([memReadRaw(rel)], { type: 'text/plain;charset=utf-8' }), rel.split('/').pop());
          return;
        }
        const fh = await opfsFile(rel, false);
        const f = await fh.getFile();
        saveBlob(f, rel.split('/').pop());
      } catch (e) { toast('下载失败：' + ((e && e.message) || e)); }
    })();
  }

  /* ---------------- 工作区弹窗 ---------------- */
  let wsCur = '';
  let wsOpen = false;
  let newRowOpen = false;

  function toast(msg) {
    if (window.Workbench && window.Workbench.bridge && Workbench.bridge.toast) { try { Workbench.bridge.toast(msg); return; } catch (e) {} }
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2400);
  }
  function sfx(n) { if (window.Sfx) { try { Sfx.play(n); } catch (e) {} } }

  function renderStatus() {
    const box = document.getElementById('wsMode');
    if (!box) return;
    const virtLabel = vfsMode === 'mem' ? 'localStorage 本地虚拟盘（file:// 下 OPFS 被浏览器禁用时的自动降级）' : '浏览器 OPFS 虚拟空间';
    const opfsOk = vfsMode === 'mem' || !!(navigator.storage && navigator.storage.getDirectory);
    if (bridge.on) {
      const i = bridge.info || {};
      box.innerHTML = '<span class="ws-st on"><i></i>已连接本地桥接</span>' +
        '<p>AI 直接操作真实文件夹：<code>' + MD.esc(i.root || '') + '</code>' +
        (i.shellEnabled ? ' · 命令：<code>' + MD.esc(i.shell || 'shell') + '</code>' : ' · 命令执行已禁用（--no-shell）') +
        ' · 平台 ' + MD.esc((i.platform || '') + ' ' + (i.release || '')) + '</p>';
    } else {
      box.innerHTML = '<span class="ws-st off"><i></i>未连接本地桥接 · 当前用浏览器虚拟工作区</span>' +
        '<p>' + (opfsOk
          ? '文件存在' + virtLabel + '，AI 仍能读写、预览、下载（单文件上限约 500KB、总量约 1MB）；但<b>不能执行 shell 命令</b>，也不能联网搜索。'
          : '<b>当前环境也不支持浏览器虚拟工作区</b>：请用 Chrome / Edge 打开，或连接下方本地桥接。') +
        '</p>' +
        '<p>想让它直接改你电脑上的项目、跑命令、抓网页：在电脑的「命令提示符 / PowerShell / Git Bash」里进入工作台文件夹，运行：</p>' +
        '<div class="ws-cmd"><code id="wsCmd">python bridge/agent_bridge.py --root "D:\\你的项目文件夹"</code>' +
        '<button type="button" class="ws-mini" data-ws-copy="1">复制</button></div>' +
        '<p class="ws-sub">' + (bridge.err ? '上次检测：' + MD.esc(bridge.err) + ' · ' : '') + '保持那个窗口开着，再回来点下面「连接检测」。</p>';
    }
    const inp = document.getElementById('wsEndpoint');
    if (inp && document.activeElement !== inp) inp.value = bridge.endpoint ? bridge.endpoint : conf.endpoint;
    const cb = document.getElementById('wsTools');
    if (cb) cb.checked = toolsEnabled();
    /* 桌面端：内置桥接条 */
    const dbar = document.getElementById('wsDeskBar');
    if (dbar && window.WBDESKTOP) {
      dbar.hidden = false;
      const dr = document.getElementById('wsDeskRoot');
      const rootNow = (bridge.info && bridge.info.root) || (WBDESKTOP.workspace.info() || {}).root || '';
      if (dr) dr.textContent = rootNow ? ('AI 只能读写这个文件夹：' + rootNow) : '';
      if (inp) { inp.readOnly = true; inp.title = '桌面端内置桥接：启动时自动开好，不用手动连接'; }
      const cbtn = document.getElementById('wsConnect');
      if (cbtn) cbtn.textContent = '重新检测';
    }
  }

  function renderFiles() {
    const list = document.getElementById('wsFiles');
    const meta = document.getElementById('wsFilesMeta');
    if (!list) return;
    list.innerHTML = '<p class="ws-empty">读取中…</p>';
    fsList(wsCur, 1).then((r) => {
      if (!r.ok) { list.innerHTML = '<p class="ws-empty">读不到文件列表：' + MD.esc(r.error || '未知错误') + '</p>'; if (meta) meta.textContent = ''; return; }
      const ent = (r.entries || []).slice().sort((a, b) => (a.dir === b.dir ? a.path.localeCompare(b.path) : (a.dir ? -1 : 1)));
      let html = '';
      if (wsCur) html += '<div class="ws-item up" data-ws-up="1"><span class="ws-i">↩</span><span class="ws-name">.. 返回上一级</span><span></span></div>';
      ent.forEach((e) => {
        const name = e.path.replace(/\/$/, '').split('/').pop();
        if (e.dir) {
          html += '<div class="ws-item dir" data-ws-dir="' + MD.esc(e.path.replace(/\/$/, '')) + '">' +
            '<span class="ws-i">📁</span><span class="ws-name">' + MD.esc(name) + '/</span><span class="ws-sz">目录</span>' +
            '<span class="ws-acts"><button type="button" class="ws-ic" data-ws-del="' + MD.esc(e.path.replace(/\/$/, '')) + '" title="删除目录">🗑</button></span></div>';
        } else {
          const canPrev = !!(window.Preview && Preview.canPreview(e.path));
          const isHtml = /\.html?$/i.test(e.path);
          html += '<div class="ws-item file" data-ws-file="' + MD.esc(e.path) + '">' +
            '<span class="ws-i">📄</span><span class="ws-name">' + MD.esc(name) + '</span><span class="ws-sz">' + fmtSize(e.size) + '</span>' +
            '<span class="ws-acts">' +
            (canPrev ? '<button type="button" class="ws-ic ws-open" data-ws-open="' + MD.esc(e.path) + '" title="' + (isHtml ? '在右侧栏运行预览' : '在右侧栏打开') + '">' + (isHtml ? '▶' : '▭') + '</button>' : '') +
            '<button type="button" class="ws-ic" data-ws-dl="' + MD.esc(e.path) + '" title="下载">⬇</button>' +
            '<button type="button" class="ws-ic" data-ws-del="' + MD.esc(e.path) + '" title="删除">🗑</button></span></div>';
        }
      });
      if (newRowOpen) {
        html = '<div class="ws-newrow"><input id="wsNewName" type="text" spellcheck="false" placeholder="新文件名，如 notes/todo.md"><button type="button" class="ws-mini primary" id="wsNewOk">创建</button><button type="button" class="ws-mini" id="wsNewCancel">取消</button></div>' + html;
      }
      if (!ent.length && !newRowOpen) html += '<p class="ws-empty">' + (wsCur ? '这个目录是空的' : '工作区还是空的。让 AI 写点东西，或点右上角「＋ 新建 / ⬆ 上传」；也可以直接拖文件到输入框发给它。') + '</p>';
      list.innerHTML = html;
      if (meta) meta.textContent = (bridge.on ? '本地文件夹 · ' : ('虚拟工作区（' + (vfsMode === 'mem' ? '本地存储' : 'OPFS') + '）· ')) + (wsCur ? wsCur + '/' : '根目录') + ' · ' + ent.length + ' 项' + (r.truncated ? '+' : '');
      if (newRowOpen) {
        const inp = document.getElementById('wsNewName');
        if (inp) {
          inp.focus();
          inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') createFile(inp.value); else if (ev.key === 'Escape') { newRowOpen = false; renderFiles(); } });
        }
      }
    });
  }

  async function createFile(name) {
    const rel = String(name || '').trim();
    if (!rel) return;
    let full;
    try { full = cleanRel(wsCur ? wsCur + '/' + rel : rel, false); } catch (e) { toast(String(e.message || e)); return; }
    const r = await fsWrite(full, '');
    if (!r.ok) { toast('新建失败：' + (r.error || '未知错误')); return; }
    newRowOpen = false;
    toast('已新建 ' + full);
    renderFiles();
    previewFile(full);
  }

  function previewFile(path) {
    const box = document.getElementById('wsPreview');
    if (!box) return;
    box.hidden = false;
    box.textContent = '读取 ' + path + ' …';
    const p = (bridge.on ? fsRead(path, 1, 160) : fsRead(path, 1, 160));
    p.then((r) => {
      if (!r.ok) { box.textContent = '── ' + path + ' ──\n无法预览：' + (r.error || '未知错误') + (BIN_EXT.test(path) ? '\n（二进制文件，可以点 ⬇ 下载）' : ''); return; }
      box.textContent = '── ' + path + '（共 ' + r.totalLines + ' 行，显示前 ' + r.endLine + ' 行' + (r.truncated ? '，点 ⬇ 下载完整文件' : '') + '）──\n' + (r.numbered || '');
      box.scrollTop = 0;
    });
  }

  let armedSnap = '';
  let armedSnapT = null;
  function fmtSnapTime(t) {
    const d = new Date(t || 0);
    const p = (x) => String(x).padStart(2, '0');
    return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function fmtSnapBytes(b) {
    b = Number(b) || 0;
    return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : (b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B');
  }
  function renderSnaps() {
    const box = document.getElementById('wsSnaps');
    if (!box) return;
    box.innerHTML = '<p class="ws-empty">读取快照…</p>';
    snapList().then((r) => {
      if (!r || !r.ok) { box.innerHTML = '<p class="ws-empty">读不到快照列表：' + MD.esc((r && r.error) || '未知错误') + '</p>'; return; }
      const items = r.items || [];
      const meta = document.getElementById('wsSnapMeta');
      if (meta) meta.textContent = (r.local ? '浏览器本地 · 最多 ' + (r.max || LOCAL_SNAP_MAX) + ' 份' : '磁盘快照目录 · 最多 ' + (r.max || 40) + ' 份') + ' · ' + items.length + ' 份';
      if (!items.length) {
        box.innerHTML = '<p class="ws-empty">还没有快照。AI 写 / 改 / 删 / 移动文件或跑命令前会自动存一份；也可以点「📸 立即快照」手动建一个回滚基点。</p>';
        return;
      }
      box.innerHTML = items.map((x, i) => {
        const paths = (x.paths || []).slice(0, 4).map((p) => MD.esc(p)).join('、');
        return '<div class="ws-snap' + (i === 0 ? ' latest' : '') + '">' +
          '<div class="ws-snap-txt"><b>' + MD.esc(x.label || '快照') + '</b>' +
          '<span>' + fmtSnapTime(x.t) + ' · ' + (x.kind === 'full' ? '全量' : '自动') + ' · ' + (x.count || 0) + ' 个文件 · ' + fmtSnapBytes(x.bytes) + (x.truncated ? ' · 已截断' : '') + (i === 0 ? ' · 最新' : '') + '</span>' +
          (paths ? '<em>' + paths + ((x.count || 0) > 4 ? ' …' : '') + '</em>' : '') + '</div>' +
          '<div class="ws-snap-acts"><button type="button" class="ws-mini' + (armedSnap === x.id ? ' danger' : '') + '" data-snap-restore="' + MD.esc(x.id) + '">' + (armedSnap === x.id ? '确认回滚?' : '回滚') + '</button>' +
          '<button type="button" class="ws-mini" data-snap-del="' + MD.esc(x.id) + '" title="删除这份快照">🗑</button></div></div>';
      }).join('');
    });
  }

  function openModal() {
    const m = document.getElementById('wsModal');
    if (!m) return;
    wsOpen = true;
    m.hidden = false;
    void m.offsetWidth;
    m.classList.add('open');
    const inp = document.getElementById('wsEndpoint');
    if (inp) inp.value = conf.endpoint;
    renderStatus();
    refreshBridge().then(() => { renderStatus(); renderFiles(); renderSnaps(); });
    renderFiles();
    renderSnaps();
  }
  function closeModal() {
    const m = document.getElementById('wsModal');
    if (!m || m.hidden) return;
    wsOpen = false;
    m.classList.remove('open');
    setTimeout(() => { if (!m.classList.contains('open')) m.hidden = true; }, 200);
  }

  /* ---------------- 拖放：递归收集拖进来的文件 / 文件夹（0.17） ---------------- */
  const DROP_SKIP_DIR = /^(node_modules|\.git|\.hg|\.svn|dist|build|out|coverage|__pycache__|\.next|\.nuxt|\.idea|\.vscode|vendor|target|\.cache)$/i;
  function collectDrop(dt, cb) {
    const out = { files: [], skipped: 0, truncated: false };
    const done = function () { if (cb) cb(out); };
    const roots = [];
    try {
      const items = dt && dt.items ? Array.prototype.slice.call(dt.items) : [];
      items.forEach(function (it) {
        if (!it || it.kind !== 'file') return;
        if (typeof it.webkitGetAsEntry === 'function') {
          const en = it.webkitGetAsEntry();
          if (en) roots.push(en);
        }
      });
    } catch (e) {}
    if (!roots.length) {
      const fl = dt && dt.files ? Array.prototype.slice.call(dt.files) : [];
      fl.forEach(function (f) { if (f) out.files.push({ file: f, path: String(f.webkitRelativePath || f.name || ''), top: '' }); });
      return done();
    }
    const MAX_FILES = 1500;
    const MAX_DEPTH = 14;
    async function walk(entry, path, depth, top) {
      if (!entry) return;
      if (out.files.length >= MAX_FILES) { out.truncated = true; return; }
      if (entry.isFile) {
        try {
          const file = await new Promise(function (res, rej) { try { entry.file(res, rej); } catch (e) { rej(e); } });
          out.files.push({ file: file, path: path, top: top });
        } catch (e) { out.skipped++; }
        return;
      }
      if (entry.isDirectory) {
        if (depth > MAX_DEPTH) { out.skipped++; return; }
        if (DROP_SKIP_DIR.test(entry.name)) { out.skipped++; return; }
        let reader;
        try { reader = entry.createReader(); } catch (e) { return; }
        const readNext = function () {
          return new Promise(function (res) {
            try { reader.readEntries(function (b) { res(b || []); }, function () { res([]); }); } catch (e) { res([]); }
          });
        };
        while (true) {
          const batch = await readNext();
          if (!batch.length) break;
          for (const child of batch) {
            await walk(child, path ? (path + '/' + child.name) : child.name, depth + 1, top);
            if (out.files.length >= MAX_FILES) { out.truncated = true; break; }
          }
          if (out.truncated) break;
        }
      }
    }
    (async function () {
      for (const en of roots) {
        if (en.isDirectory) await walk(en, en.name, 0, en.name);
        else await walk(en, en.name, 0, '');
      }
      done();
    })();
  }
  const WS_TEXT_RE = /\.(txt|md|markdown|json|jsonl|js|mjs|cjs|ts|tsx|jsx|html?|css|scss|less|csv|tsv|py|c|h|cpp|hpp|java|cs|go|rs|rb|php|sh|bat|ps1|xml|ya?ml|toml|ini|conf|cfg|log|sql|vue|svelte)$/i;

  function bindUi() {
    const m = document.getElementById('wsModal');
    if (m) {
      m.addEventListener('click', (e) => { if (e.target === m) closeModal(); });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
      /* 0.17：把文件 / 文件夹直接拖进工作区弹窗 → 导入到当前目录（文本 / 代码文件） */
      const card = m.querySelector('.ws-card');
      if (card) {
        let dragDepth = 0;
        const hasFiles = (e) => { try { return !!e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; } catch (err) { return false; } };
        card.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; m.classList.add('dropping'); });
        card.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {} });
        card.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) m.classList.remove('dropping'); });
        card.addEventListener('drop', (e) => {
          if (!hasFiles(e)) return;
          e.preventDefault(); e.stopPropagation();
          dragDepth = 0; m.classList.remove('dropping');
          collectDrop(e.dataTransfer, async (res) => {
            const list = (res && res.files) || [];
            if (!list.length) { toast('没有读到可导入的文件' + (res && res.skipped ? '（跳过了 ' + res.skipped + ' 个目录 / 文件）' : '')); return; }
            let done = 0, skipped = 0, failed = 0;
            for (const it of list) {
              const f = it.file;
              const relIn = String(it.path || f.name || '').replace(/\\/g, '/');
              const base = relIn.split('/').pop() || '';
              if (!base || !WS_TEXT_RE.test(base) || f.size > 800 * 1024) { skipped++; continue; }
              if (done >= 120) { skipped++; continue; }
              try {
                const rel = cleanRel((wsCur ? wsCur + '/' : '') + relIn, false);
                const text = await f.text();
                const r = await fsWrite(rel, text);
                if (r && r.ok) done++; else failed++;
              } catch (err) { failed++; }
            }
            toast('导入工作区：成功 ' + done + (skipped ? ' · 跳过 ' + skipped + '（非文本 / 过大 / 超量）' : '') + (failed ? ' · 失败 ' + failed : ''));
            renderFiles();
          });
        });
      }
    }
    const bind = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    bind('wsClose', 'click', closeModal);
    bind('wsClose2', 'click', closeModal);
    bind('wsConnect', 'click', () => {
      const inp = document.getElementById('wsEndpoint');
      if (inp) {
        const v = inp.value.trim();
        if (v && !/^https?:\/\//i.test(v)) { toast('桥接地址需要以 http:// 开头'); return; }
        conf.endpoint = v || DEFAULT_ENDPOINT;
        saveConf();
        bridge.on = false; bridge.info = null; bridge.err = '';
      }
      const btn = document.getElementById('wsConnect');
      if (btn) { btn.disabled = true; btn.textContent = '检测中…'; }
      refreshBridge().then((info) => {
        if (btn) { btn.disabled = false; btn.textContent = '连接检测'; }
        renderStatus();
        if (info) { toast('已连接本地桥接 · ' + (info.root || '')); sfx('clue'); } else toast('没连上桥接：' + (bridge.err || '请确认桥接程序已启动'));
        renderFiles();
      });
    });
    bind('wsTools', 'change', (e) => {
      conf.tools = !!e.target.checked;
      saveConf();
      toast(conf.tools ? '已开启 AI 工具调用（Agent 模式）' : '已关闭工具调用：AI 只聊天，不动文件');
    });
    bind('wsRefresh', 'click', () => { refreshBridge().then(() => { renderStatus(); renderFiles(); renderSnaps(); }); });
    bind('wsSnapNow', 'click', async () => {
      const btn = document.getElementById('wsSnapNow');
      if (btn) { btn.disabled = true; btn.textContent = '快照中…'; }
      const r = await snapCreate('手动快照');
      if (btn) { btn.disabled = false; btn.textContent = '📸 立即快照'; }
      if (r && r.ok) {
        const s = r.snapshot || {};
        toast('已创建工作区快照：' + (s.count || 0) + ' 个文件 · ' + fmtSnapBytes(s.bytes || 0));
        sfx('clue');
      } else toast('快照失败：' + ((r && r.error) || '未知错误'));
      renderSnaps();
    });
    bind('wsSnapRefresh', 'click', renderSnaps);
    const snapBox = document.getElementById('wsSnaps');
    if (snapBox) snapBox.addEventListener('click', async (e) => {
      const rb = e.target.closest('[data-snap-restore]');
      if (rb) {
        const id = rb.dataset.snapRestore;
        if (armedSnap !== id) {
          armedSnap = id;
          clearTimeout(armedSnapT);
          armedSnapT = setTimeout(() => { armedSnap = ''; renderSnaps(); }, 3200);
          renderSnaps();
          return;
        }
        armedSnap = '';
        clearTimeout(armedSnapT);
        rb.disabled = true;
        rb.textContent = '回滚中…';
        const r = await snapRestore(id);
        if (r && r.ok) {
          const s = r.snapshot || {};
          toast('已回滚到「' + (s.label || id) + '」：恢复 ' + (r.restored || 0) + ' 个文件，删除 ' + (r.removed || 0) + ' 个' + (r.skipped ? ' · 跳过 ' + r.skipped + ' 个' : ''));
          sfx('clue');
        } else toast('回滚失败：' + ((r && r.error) || '未知错误'));
        const box = document.getElementById('wsPreview');
        if (box) { box.hidden = true; box.textContent = ''; }
        renderFiles();
        renderSnaps();
        return;
      }
      const del = e.target.closest('[data-snap-del]');
      if (del) {
        const r = await snapDelete(del.dataset.snapDel);
        if (r && r.ok) toast('已删除快照'); else toast('删除失败：' + ((r && r.error) || '未知错误'));
        renderSnaps();
        return;
      }
    });
    bind('wsPickRoot', 'click', () => {
      if (!window.WBDESKTOP) return;
      WBDESKTOP.workspace.pickFolder().then((r) => {
        if (r && r.ok) {
          bridge.on = false; bridge.info = null; bridge.err = '';
          refreshBridge().then(() => { renderStatus(); renderFiles(); if (wsOpen) renderStatus(); toast('工作区已切换：' + r.root); });
        } else if (r && r.error) toast('切换失败：' + r.error);
      });
    });
    bind('wsOpenRoot', 'click', () => { if (window.WBDESKTOP) WBDESKTOP.workspace.openFolder(); });
    bind('wsNew', 'click', () => { newRowOpen = true; renderFiles(); });
    bind('wsUpload', 'click', () => { const f = document.getElementById('wsFileInput'); if (f) f.click(); });
    const fi = document.getElementById('wsFileInput');
    if (fi) fi.addEventListener('change', async () => {
      const files = Array.prototype.slice.call(fi.files || []);
      fi.value = '';
      if (!files.length) return;
      let done = 0, failed = 0;
      for (const f of files) {
        try {
          const rel = cleanRel(wsCur ? wsCur + '/' + f.name : f.name, false);
          const text = await f.text();
          const r = await fsWrite(rel, text);
          if (r.ok) done++; else failed++;
        } catch (e) { failed++; }
      }
      toast('上传完成：成功 ' + done + (failed ? ' · 失败 ' + failed : ''));
      renderFiles();
    });
    const list = document.getElementById('wsFiles');
    if (list) list.addEventListener('click', async (e) => {
      const t = e.target;
      const up = t.closest('[data-ws-up]');
      if (up) { wsCur = wsCur.split('/').slice(0, -1).join('/'); renderFiles(); return; }
      const dir = t.closest('[data-ws-dir]');
      if (dir) { wsCur = dir.dataset.wsDir; renderFiles(); return; }
      const dl = t.closest('[data-ws-dl]');
      if (dl) { e.stopPropagation(); download(dl.dataset.wsDl); return; }
      const sop = t.closest('[data-ws-open]');
      if (sop) {
        e.stopPropagation();
        const path = sop.dataset.wsOpen || '';
        closeModal();
        if (window.Preview) Preview.open(path);
        return;
      }
      const del = t.closest('[data-ws-del]');
      if (del) {
        e.stopPropagation();
        if (del.dataset.arm !== '1') {
          del.dataset.arm = '1';
          del.textContent = '确认?';
          del.classList.add('arm');
          setTimeout(() => { try { delete del.dataset.arm; del.textContent = '🗑'; del.classList.remove('arm'); } catch (err) {} }, 2600);
          return;
        }
        const path = del.dataset.wsDel || '';
        const r = await fsDelete(path);
        if (!r.ok) toast('删除失败：' + (r.error || '')); else toast('已删除 ' + path);
        if (wsCur && (wsCur === path || wsCur.indexOf(path + '/') === 0)) wsCur = '';
        const box = document.getElementById('wsPreview');
        if (box && box.textContent.indexOf(path) >= 0) { box.hidden = true; box.textContent = ''; }
        renderFiles();
        return;
      }
      const file = t.closest('[data-ws-file]');
      if (file) { previewFile(file.dataset.wsFile); return; }
      const okBtn = t.closest('#wsNewOk');
      if (okBtn) { const inp = document.getElementById('wsNewName'); createFile(inp ? inp.value : ''); return; }
      const cancel = t.closest('#wsNewCancel');
      if (cancel) { newRowOpen = false; renderFiles(); return; }
      const copy = t.closest('[data-ws-copy]');
      if (copy) {
        const cmd = document.getElementById('wsCmd');
        const txt = cmd ? cmd.textContent : '';
        try { await navigator.clipboard.writeText(txt); toast('启动命令已复制'); } catch (err) {
          try { const r = document.createRange(); r.selectNodeContents(cmd); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); toast('已选中命令，按 Ctrl+C 复制'); } catch (e2) {}
        }
      }
    });
  }

  bindUi();
  setTimeout(() => { refreshBridge(); }, 600);

  return {
    cfg: cfg,
    toolsEnabled: toolsEnabled,
    saveConf: saveConf,
    refreshBridge: refreshBridge,
    bridgeInfo: function () { return bridge.on ? { info: bridge.info, endpoint: bridgeBase() } : null; },
    runtimeInfo: runtimeInfo,
    backendKind: function () { return bridge.on ? 'bridge' : (vfsMode === 'mem' ? 'mem' : 'opfs'); },
    openModal: openModal,
    closeModal: closeModal,
    isModalOpen: function () { return wsOpen; },
    runTool: runTool,
    setTools: setTools,
    readAll: readAll,
    fileBlob: fileBlob,
    mimeOf: mimeOf,
    clearVfs: clearVfs,
    list: fsList,
    read: fsRead,
    write: fsWrite,
    edit: fsEdit,
    del: fsDelete,
    search: fsSearch,
    download: download,
    runJs: runJs,
    collectDrop: collectDrop,
    snapshots: snapList,
    snapshot: snapCreate,
    restoreSnapshot: snapRestore,
    deleteSnapshot: snapDelete,
    auditLog: getAudit,
    callBridge: postBridge,
    clearAudit: clearAudit,
    auditRaw: function () { return auditLoad().slice(); },
    fetchBridgeAudit: fetchBridgeAudit,
    syncBadge: syncBadge,
    _debug: {
      bridge: function () { return { on: bridge.on, endpoint: bridgeBase(), err: bridge.err, info: bridge.info }; },
      setConf: function (patch) { Object.assign(conf, patch || {}); saveConf(); syncBadge(); },
      resetCur: function () { wsCur = ''; },
      state: function () { return { wsCur: wsCur, wsOpen: wsOpen, newRowOpen: newRowOpen, conf: cfg(), vfsMode: vfsMode }; }
    }
  };
})();
