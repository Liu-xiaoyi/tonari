/* =========================================================
   Tonari · 桌面端内置本地桥接（Node 版）
   与 bridge/agent_bridge.py 接口完全一致，不需要装 Python：
      GET  /health  /fs/download?path=
      POST /fs/list /fs/read /fs/write /fs/edit /fs/delete /fs/move /fs/search
           /exec /fetch /search
           /snap/list /snap/create /snap/restore /snap/delete   （0.18 文件快照 / 回滚）
           /mcp/start /mcp/rpc /mcp/stop /mcp/status            （0.18 MCP stdio 连接器代理）
   - 只监听 127.0.0.1
   - 只接受无 Origin（本机脚本）、Origin: null（file://）或
     http(s)://127.0.0.1 / localhost / [::1]（桌面端自身页面）的请求
   - 文件操作全部锁在 root 目录内，路径越界会被拒绝
   ========================================================= */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
/* 0.35：路径校验（符号链接安全）与文本编辑（CRLF 兼容）抽成可单测的小模块 */
const pathGuard = require('./path-guard');
const textEdit = require('./text-edit');
const cp = require('child_process');
const zlib = require('zlib');
const { URL, URLSearchParams } = require('url');
/* 0.28：在 Electron 主进程里运行时，可用 BrowserWindow / clipboard / desktopCapturer 提供真实浏览器验证与桌面能力；纯 node 环境下为 null */
let electron = null;
try { const el = require('electron'); if (el && typeof el === 'object' && el.BrowserWindow) electron = el; } catch (e) { electron = null; }

const VERSION = '0.35.0';
const MAX_LIST = 300;
const MAX_READ_BYTES = 400000;
const MAX_OUT = 30000;
const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', '__pycache__', '.venv', 'venv', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.cache', 'target', 'vendor', '.idea', '.vscode', '.pytest_cache', '.mypy_cache', '.tox', 'agent-workspace']);
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.pdf', '.zip', '.rar', '.7z', '.gz', '.tar', '.exe', '.dll', '.so', '.dylib', '.class', '.jar', '.pyc', '.mp3', '.mp4', '.mov', '.avi', '.wav', '.ogg', '.woff', '.woff2', '.ttf', '.eot', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.psd', '.ai', '.sqlite', '.db']);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 WB-AgentBridge/' + VERSION;

class BridgeError extends Error {}

function decodeBuf(b) {
  if (!b || !b.length) return '';
  if (b.length >= 2) {
    if (b[0] === 0xFF && b[1] === 0xFE) { try { return b.slice(2).toString('utf16le'); } catch (e) {} }
    if (b[0] === 0xFE && b[1] === 0xFF) {
      try {
        const sw = Buffer.from(b.slice(2)); sw.swap16(); return sw.toString('utf16le');
      } catch (e) {}
    }
  }
  let s = b.toString('utf8');
  if (s.indexOf('\uFFFD') >= 0) {
    try { s = new TextDecoder('gbk').decode(b); } catch (e) {}
  }
  return s;
}

function truncOut(s) {
  s = s || '';
  if (s.length > MAX_OUT) return s.slice(0, MAX_OUT) + '\n…（输出过长，已截断，共 ' + s.length + ' 字符）';
  return s;
}

function isBinaryFile(full) {
  const ext = path.extname(full).toLowerCase();
  if (BINARY_EXT.has(ext)) return true;
  try {
    const fd = fs.openSync(full, 'r');
    const buf = Buffer.alloc(4096);
    const n = fs.readSync(fd, buf, 0, 4096, 0);
    fs.closeSync(fd);
    return buf.slice(0, n).includes(0);
  } catch (e) { return true; }
}

function globToRegExp(g) {
  let s = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') s += '[^/]*';
    else if (c === '?') s += '[^/]';
    else s += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + s + '$', 'i');
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(Number(n)); } catch (e) { return m; } })
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch (e) { return m; } });
}

function htmlToText(raw) {
  raw = String(raw || '');
  let title = '';
  const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
  if (tm) title = decodeEntities(tm[1].replace(/\s+/g, ' ').trim());
  let s = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|head|nav|footer|iframe|form)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|pre|blockquote)>/gi, '\n')
    .replace(/<(p|div|li|tr|h[1-6]|section|article|pre|blockquote)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s).replace(/[ \t\r\f\v]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
  return { title, text: s };
}

/* ---------------- 桥接实例 ---------------- */
function createBridge(opts) {
  opts = opts || {};
  let root = '';
  let port = 0;
  let shellCmd = null;
  let shellLabel = '';
  let server = null;
  /* 0.32：额外允许路径（桌面端把 userData 目录加进来，AI 的 run_command / run_node 才能读写应用配置）；
     便携运行时目录（AI 需要时可调用 install_runtime 自动下载 Node / Python 到这里） */
  const extraRoots = (Array.isArray(opts.extraRoots) ? opts.extraRoots : []).map(function (x) { try { return path.resolve(String(x)); } catch (e) { return ''; } }).filter(Boolean);
  const runtimeRoot = path.resolve(opts.runtimeDir ? String(opts.runtimeDir) : path.join(os.homedir(), '.pixel-classroom', 'runtimes'));
  const shimDir = path.join(runtimeRoot, 'shim');
  let shimReady = false;
  function isInsideDir(base, full) {
    const rel = path.relative(base, full);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  }
  function expandPathTok(t) {
    let x = String(t || '');
    x = x.replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, function (m, k) {
      const v = process.env[k] != null ? process.env[k] : (process.env[k.toUpperCase()] != null ? process.env[k.toUpperCase()] : null);
      return v != null ? v : m;
    });
    /* 0.32.1：只展开显式 $env:NAME；普通 $x / $_ 是 shell 变量，不当作环境变量（否则 $_ 会展开成 process.env._ 被误判为越界路径） */
    x = x.replace(/\$env:([A-Za-z_][A-Za-z0-9_]*)/gi, function (m, k) {
      if (k.toLowerCase() === 'home') return process.env.USERPROFILE || os.homedir();
      const v = process.env[k] != null ? process.env[k] : (process.env[k.toUpperCase()] != null ? process.env[k.toUpperCase()] : null);
      return v != null ? v : m;
    });
    if (/^~(?=$|[\\/])/.test(x)) x = (process.env.USERPROFILE || os.homedir()) + x.slice(1);
    return x;
  }
  /* 0.17：审计日志（内存环形 + 追加到 auditFile JSONL，记录谁在何时调了什么、改了哪些文件） */
  const AUDIT_MAX = 600;
  const auditRing = [];
  const auditFile = opts.auditFile ? String(opts.auditFile) : '';
  function auditPush(rec) {
    const item = Object.assign({ t: Date.now(), time: new Date().toISOString() }, rec || {});
    auditRing.push(item);
    if (auditRing.length > AUDIT_MAX) auditRing.splice(0, auditRing.length - AUDIT_MAX);
    if (auditFile) {
      try {
        fs.mkdirSync(path.dirname(auditFile), { recursive: true });
        try {
          if (fs.existsSync(auditFile) && fs.statSync(auditFile).size > 2 * 1024 * 1024) {
            try { fs.renameSync(auditFile, auditFile + '.1'); } catch (e2) { try { fs.unlinkSync(auditFile); } catch (e3) {} }
          }
        } catch (e) {}
        fs.appendFileSync(auditFile, JSON.stringify(item) + '\n', 'utf8');
      } catch (e) {}
    }
  }
  function auditArgs(op, args) {
    const a = args && typeof args === 'object' ? args : {};
    if (op === '/exec') return { command: String(a.command || a.cmd || '').slice(0, 400), timeout: a.timeout };
    if (op === '/fs/write' || op === '/fs/edit') return { path: String(a.path || ''), bytes: a.content != null ? String(a.content).length : undefined };
    if (op === '/fs/delete' || op === '/fs/read' || op === '/fs/list' || op === '/fs/move') return { path: a.path || a.from, to: a.to };
    if (op === '/fs/search') return { pattern: String(a.pattern || '').slice(0, 120), path: a.path };
    if (op === '/fetch') return { url: String(a.url || '').slice(0, 300) };
    if (op === '/search') return { query: String(a.query || '').slice(0, 200) };
    if (op === '/snap/create') return { label: String(a.label || '手动快照').slice(0, 80) };
    if (op === '/snap/restore' || op === '/snap/delete') return { id: String(a.id || '') };
    if (op === '/mcp/start') return { server: String(a.id || '').slice(0, 40), command: (String(a.command || '') + ' ' + (Array.isArray(a.args) ? a.args.join(' ') : '')).slice(0, 200) };
    if (op === '/mcp/call') return { server: String(a.id || '').slice(0, 40), tool: String(a.tool || '').slice(0, 80) };
    if (op === '/run/node' || op === '/run/python') return { path: String(a.path || '').slice(0, 120), args: Array.isArray(a.args) ? a.args.slice(0, 8).join(' ').slice(0, 160) : '', code: a.code != null ? String(a.code).slice(0, 120) : '' };
    if (op === '/job/start') return { command: String(a.command || '').slice(0, 300), name: String(a.name || '').slice(0, 60) };
    if (op.indexOf('/job/') === 0) return { id: String(a.id || '') };
    if (op === '/browser/check') return { path: String(a.path || ''), url: String(a.url || '').slice(0, 200), eval: a.eval != null ? String(a.eval).slice(0, 120) : '' };
    if (op === '/snap/diff') return { id: String(a.id || ''), id_b: String(a.id_b || '') };
    if (op === '/clip') return { action: String(a.action || 'get'), len: a.text != null ? String(a.text).length : 0 };
    if (op === '/pdf/text') return { path: String(a.path || '') };
    if (op === '/runtime/install') return { kind: String((a && (a.kind || a.runtime)) || '') };
    if (op === '/exec') { /* handled above */ }
    if (op.indexOf('/mcp/') === 0) return { server: String(a.id || a.server || '').slice(0, 40), method: String(a.method || '').slice(0, 60) };
    return {};
  }

  /* 0.17：命令安全策略——危险命令 / 工作区外路径直接拦截（启发式，不是 OS 沙箱）
     0.28 修误杀：
     - 黑名单只在「命令位置」匹配：Get-Date -Format o / Format-Table / Get-PSDrive | Format-Table 不再被当成磁盘格式化
     - 工作区外路径检查按管道 / 分号逐段进行：Test-Path "C:\Program Files\..."、Get-Command、where、node -v 这类只读探测命令放行 */
  const DENY_CMDS = [
    [/(?:^|[;&|]\s*)(?:format(?:\.com)?\s+[a-z]:|format-volume\b|mkfs(?:\.\w+)?\b|diskpart\b|fdisk\b|parted\b)/i, '磁盘格式化 / 分区命令'],
    [/(?:^|[;&|]\s*)(?:shutdown(?:\.exe)?\b|restart-computer\b|stop-computer\b|reboot\b|poweroff\b|halt\b)/i, '关机 / 重启命令'],
    [/\b(reg\s+(?:add|delete|import)|bcdedit|vssadmin|takeown|icacls|cipher\s+\/w|net\s+user|net\s+localgroup)\b/i, '系统账户 / 注册表 / 权限修改'],
    [/\b(taskkill|tskill|killall)\b/i, '结束系统进程'],
    [/(?:curl|wget)\b[^|]*\|\s*(?:sh|bash|zsh|python\d?|node)\b/i, '下载脚本直接执行'],
    [/\b(?:irm|iwr|invoke-webrequest|invoke-restmethod)\b[^|]*\|\s*(?:iex|invoke-expression)\b/i, '下载脚本直接执行'],
    [/\b(?:powershell|pwsh)\b[^\n]*\s-(?:e|ec|enc|encodedcommand)\b/i, 'Base64 编码的命令解释器参数'],
    [/:;?\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, 'fork 炸弹'],
    [/\bchmod\s+(?:-R\s+)?777\s+\/(?:\s|$)/i, '修改系统根目录权限']
  ];
  /* 只读 / 探测类命令：允许查看工作区外的路径（版本、目录、文件是否存在等）；写入 / 删除类命令不放行 */
  /* 0.35：只保留真正只读的查看 / 探测命令。以前把 node / python / git / curl / tar / ssh / npm / pip 等
     解释器与能写文件的工具也算「只读」，它们出现在命令开头就整段跳过工作区外路径检查
     （python /tmp/x.py、curl -o 外面、tar -C 外面 都能穿出去）。写操作交给权限确认，不再假装只读。 */
  const READONLY_CMDS = new Set([
    'test-path', 'get-command', 'gcm', 'where', 'which', 'get-item', 'gi', 'get-childitem', 'gci', 'dir', 'ls',
    'get-content', 'gc', 'type', 'cat', 'head', 'tail', 'stat', 'get-itemproperty', 'gp', 'get-psdrive',
    'get-date', 'get-host', 'resolve-path', 'rg', 'uname', 'whoami', 'hostname'
  ]);
  function pathOutsideRoot(tok) {
    let t = String(tok || '').replace(/^[\s'"`(\[]+|[\s'"`),;\]]+$/g, '');
    if (!t) return false;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return false; /* URL */
    if (/^\/(dev\/null|dev\/stdin|dev\/stdout|dev\/stderr)$/i.test(t)) return false;
    /* 0.32：展开 %APPDATA% / $env:APPDATA / ~ 等环境变量后再判断；展开后落在工作区或白名单目录里的放行 */
    const expanded = expandPathTok(t);
    if (expanded === t && (/^(?:~|\$HOME|\$USERPROFILE|%USERPROFILE%)(?:$|[\\/])/i.test(t) || /^\$(?:APPDATA|LOCALAPPDATA|TEMP|TMP|HOMEDRIVE|HOMEPATH|PATH)(?:$|[\\/])/i.test(t) || /^%[A-Za-z_]+%/i.test(t))) return true;
    if (/%(?:[A-Za-z_][A-Za-z0-9_]*)%|\$env:/i.test(expanded)) return true; /* 还有没展开的 %VAR% / $env:VAR → 保守拦截（普通 $x 是 shell 变量，不当路径） */
    const cand = expanded;
    let full = null;
    if (/^[A-Za-z]:[\\/]/.test(cand) || /^\\\\/.test(cand)) full = cand;
    else if (/^\/[A-Za-z]\//.test(cand)) full = (cand[1].toUpperCase() + ':' + cand.slice(2)).replace(/\//g, '\\');
    else if (/^\/(?:etc|home|root|usr|var|tmp|opt|proc|sys|dev|boot|bin|sbin|mnt|media|srv|run|Users|Windows|Program)(?:\/|$)/i.test(cand)) full = cand;
    else if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(t) || t === '..') full = path.resolve(root, t);
    if (!full) return false;
    let abs;
    try { abs = path.resolve(full); } catch (e) { return true; }
    if (isInsideDir(root, abs)) return false;
    for (const er of extraRoots) { if (isInsideDir(er, abs)) return false; }
    return true;
  }
  /* 按管道 / 分号 / 换行拆段（简化：不处理引号里的分隔符也行，误拆只会更保守） */
  function cmdSegments(raw) {
    const out = [];
    let cur = '', q = '';
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (q) { cur += ch; if (ch === q) q = ''; continue; }
      if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
      if (ch === ';' || ch === '|' || ch === '\n' || (ch === '&' && raw[i + 1] !== '>')) {
        if (ch === '|' && raw[i + 1] === '|') i++;
        if (ch === '&' && raw[i + 1] === '&') i++;
        out.push(cur); cur = ''; continue;
      }
      cur += ch;
    }
    out.push(cur);
    return out.map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function segCommandWord(seg) {
    let t = String(seg || '').replace(/^[\s({]+/, '');
    t = t.replace(/^[@&]\s*/, '');                    /* PS 调用运算符 & */
    t = t.replace(/^(?:\$[\w:]+\s*=\s*)+/, '');       /* 赋值前缀 $x = ... */
    const m = /^("[^"]+"|'[^']+'|[^\s'"()]+)/.exec(t);
    if (!m) return '';
    return m[1].replace(/^['"]|['"]$/g, '').split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '');
  }
  function checkCommand(cmd) {
    const raw = String(cmd || '');
    for (const [re, why] of DENY_CMDS) {
      if (re.test(raw)) return '危险命令被拦截：' + why;
    }
    /* 递归强删：仅允许相对工作区内的普通路径，禁止根 / 家目录 / 通配 / 上级 / 绝对路径 */
    const rmMatch = /(?:^|[;&|]\s*|\s)rm\s+(?:-[a-z]*r[a-z]*f[a-z]*|-[a-z]*f[a-z]*r[a-z]*|-[a-z]*r\s+-[a-z]*f|-[a-z]*f\s+-[a-z]*r)\b([^\n;&|]*)/i.exec(raw);
    if (rmMatch) {
      const seg = rmMatch[0];
      const targets = seg.split(/\s+/).slice(1).filter((x) => x && x.charAt(0) !== '-');
      for (const tg of targets) {
        const t = tg.replace(/^['"`]+|['"`]+$/g, '');
        if (!t) continue;
        const dangerous = /^(?:[A-Za-z]:[\\/]|\/|~|\$HOME|%USERPROFILE%|\*|\.\/?$|\.\.(?:[\\/]|$)|\\\\|\.\*)/i.test(t) || pathOutsideRoot(t);
        if (dangerous) return '危险命令被拦截：递归删除（rm -rf）只允许相对工作区内的普通路径，禁止根目录 / 家目录 / 通配 / 绝对路径';
      }
    }
    const winDel = /(?:^|[;&|]\s*|\s)(?:rd|rmdir|del|erase)\s+[^\n;&|]*\/[a-z]*s[a-z]*[^\n;&|]*/i.exec(raw);
    if (winDel) {
      const targets = winDel[0].replace(/\/[a-z]+/gi, ' ').split(/\s+/).slice(1).filter(Boolean);
      for (const tg of targets) {
        const t = tg.replace(/^['"`]+|['"`]+$/g, '');
        const dangerous = /^(?:[A-Za-z]:[\\/]|\*|\*\.\*|\.\.(?:[\\/]|$)|\\\\|\/$)/i.test(t) || pathOutsideRoot(t);
        if (dangerous) return '危险命令被拦截：递归删除（rd / del /s）只允许相对工作区内的普通路径，禁止根目录 / 通配 / 绝对路径';
      }
    }
    /* 工作区外路径：按段检查；只读 / 探测命令放行 */
    for (const seg of cmdSegments(raw)) {
      const word = segCommandWord(seg);
      if (word && READONLY_CMDS.has(word)) continue;
      const toks = seg.split(/[\s'"`;&|<>()]+/);
      for (const tok of toks) {
        if (!tok || tok.charAt(0) === '-') continue;
        if (pathOutsideRoot(tok)) return '命令访问了工作区外的路径：' + String(tok).slice(0, 80);
      }
    }
    return '';
  }

  function detectShell() {
    if (process.platform === 'win32') {
      const cands = [];
      const extra = [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
        path.join(process.env.ProgramFiles || '', 'Git', 'bin', 'bash.exe')
      ];
      // PATH 里的 bash（例如 bash.exe）
      const pathDirs = String(process.env.PATH || '').split(path.delimiter);
      for (const d of pathDirs) {
        if (!d) continue;
        for (const nm of ['bash.exe', 'bash']) {
          const p = path.join(d, nm);
          try { if (fs.existsSync(p) && fs.statSync(p).isFile()) { cands.push(p); break; } } catch (e) {}
        }
        if (cands.length) break;
      }
      for (const p of extra) { if (fs.existsSync(p)) { cands.push(p); break; } }
      if (cands.length) return { file: cands[0], args: ['-c'], label: 'bash (Git Bash)' };
      const ps = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell';
      const psExe = fs.existsSync(ps) ? ps : 'powershell';
      return {
        file: psExe, args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command'], label: 'powershell'
      };
    }
    const sh = fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
    return { file: sh, args: ['-c'], label: path.basename(sh) };
  }

  /* 0.32.1：嵌套的 powershell -Command "… $_ …" 在交给内层 PowerShell 前，会先被外层 shell 解析双引号里的变量
     （PowerShell 当字符串插值、Git Bash 会展开 $_），内层收到残缺脚本就报 ParserError。
     这里把内层脚本取出、改写成 -EncodedCommand（base64 不含 $ 与引号），外层是 PowerShell 还是 bash 都不会动它。 */
  function readShellToken(s, pos) {
    while (pos < s.length && (s[pos] === ' ' || s[pos] === '\t')) pos++;
    if (pos >= s.length) return null;
    const ch = s[pos];
    if (ch === '\r' || ch === '\n' || ch === ';' || ch === '|' || ch === '&') return null;
    if (ch === '"' || ch === "'") {
      const q = ch; let i = pos + 1, val = '';
      while (i < s.length) {
        const c = s[i];
        if (q === '"' && c === '\\' && i + 1 < s.length) {
          const n = s[i + 1];
          if (n === '"' || n === '\\' || n === '$' || n === '`') { val += n; i += 2; continue; }
        }
        if (q === "'" && c === "'" && s[i + 1] === "'") { val += "'"; i += 2; continue; }
        if (c === q) return { value: val, raw: s.slice(pos, i + 1), quoted: q, end: i + 1 };
        val += c; i++;
      }
      return null;
    }
    let i = pos;
    while (i < s.length && !/[\s;|&]/.test(s[i])) i++;
    return { value: s.slice(pos, i), raw: s.slice(pos, i), quoted: '', end: i };
  }
  function psEncodedLine(psName, code) {
    const prefix = '$OutputEncoding=[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference="SilentlyContinue"; ';
    const script = (/^\s*(?:param|using\s+(?:namespace|module))\b/i.test(code) ? '' : prefix) + code;
    return psName + ' -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ' + Buffer.from(script, 'utf16le').toString('base64');
  }
  function rewriteNestedPs(raw) {
    const s = String(raw || '');
    if (!/(?:powershell|pwsh)(?:\.exe)?\b/i.test(s)) return s;
    let out = '', i = 0, changed = false;
    while (i < s.length) {
      const rest = s.slice(i);
      const m = /(^|[\n;|&(]\s*)((?:powershell|pwsh)(?:\.exe)?)(?=\s|$)/i.exec(rest);
      if (!m) break;
      const psStart = i + m.index + m[1].length;
      const headEnd = psStart + m[2].length;
      let pos = headEnd;
      let cmdTok = null;
      for (;;) {
        const t = readShellToken(s, pos);
        if (!t) break;
        if (t.quoted === '') {
          if (/^-(?:c|co|com|cmd|comm|comma|comman|command)$/i.test(t.value)) { cmdTok = t; break; }
          pos = t.end; continue;
        }
        if (/^-(?:c|co|com|cmd|comm|comma|comman|command)$/i.test(t.value)) { cmdTok = t; break; }
        pos = t.end;
      }
      if (cmdTok) {
        const st = readShellToken(s, cmdTok.end);
        if (st && st.quoted) {
          out += s.slice(i, psStart) + psEncodedLine(m[2], st.value);
          i = st.end; changed = true; continue;
        }
      }
      out += s.slice(i, headEnd);
      i = headEnd;
    }
    out += s.slice(i);
    return changed ? out : s;
  }

  /* 0.32：PowerShell 改用 -ExecutionPolicy Bypass + -EncodedCommand（UTF-16LE base64）——避开引号被命令行层层转义、以及执行策略拦截脚本的问题 */
  function buildShellArgv(cmd) {
    const c = rewriteNestedPs(String(cmd || ''));
    if (/powershell/i.test(shellLabel || '')) {
      const script = '$OutputEncoding=[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference="SilentlyContinue"; ' + c;
      return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
    }
    if (!shellCmd) return [];
    return shellCmd.args.concat([c]);
  }
  function portableNodeDir() {
    const d = path.join(runtimeRoot, 'node');
    try { if (fs.existsSync(path.join(d, 'node.exe')) || fs.existsSync(path.join(d, 'bin', 'node'))) return d; } catch (e) {}
    return '';
  }
  function portablePythonDir() {
    const d = path.join(runtimeRoot, 'python');
    try { if (fs.existsSync(path.join(d, 'python.exe')) || fs.existsSync(path.join(d, 'bin', 'python3'))) return d; } catch (e) {}
    return '';
  }
  function ensureRuntimeShims() {
    if (shimReady) return;
    shimReady = true;
    try {
      fs.mkdirSync(shimDir, { recursive: true });
      const target = electronNode() ? process.execPath : (whichExe('node') || '');
      if (!target) return;
      if (process.platform === 'win32') {
        const cmd = '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"' + target + '" %*\r\n';
        fs.writeFileSync(path.join(shimDir, 'node.cmd'), cmd, 'utf8');
      }
      const sh = '#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec "' + target.replace(/\\/g, '/') + '" "$@"\n';
      try { fs.writeFileSync(path.join(shimDir, 'node'), sh, 'utf8'); fs.chmodSync(path.join(shimDir, 'node'), 0o755); } catch (e) {}
    } catch (e) {}
  }
  function runtimePathDirs() {
    const dirs = [];
    const nd = portableNodeDir();
    if (nd) { dirs.push(nd); const nb = path.join(nd, 'bin'); try { if (fs.existsSync(nb)) dirs.push(nb); } catch (e) {} }
    const pd = portablePythonDir();
    if (pd) { dirs.push(pd); const ps = path.join(pd, 'Scripts'); try { if (fs.existsSync(ps)) dirs.push(ps); } catch (e) {} }
    dirs.push(shimDir);
    return dirs;
  }
  function pathWithRuntime() {
    ensureRuntimeShims();
    const rest = String(process.env.PATH || process.env.Path || '');
    return runtimePathDirs().concat(rest ? [rest] : []).join(path.delimiter);
  }
  function bridgeEnv(extra) {
    const e = Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' });
    if (!e.LANG) e.LANG = 'C.UTF-8';
    const pth = pathWithRuntime();
    e.PATH = pth; e.Path = pth;
    return Object.assign(e, extra || {});
  }
  function setRoot(dir) {
    const abs = path.resolve(String(dir || ''));
    fs.mkdirSync(abs, { recursive: true });
    root = fs.realpathSync(abs);
  }

  function safePath(rel, mustExist) {
    const raw = String(rel == null ? '' : rel).replace(/\\/g, '/').trim();
    /* 0.35：符号链接 / junction 安全——最近已存在祖先也做 realpath，新建文件时父目录是链接同样拦住 */
    let full;
    try { full = pathGuard.safeResolve(root, raw); }
    catch (e) { throw new BridgeError(String((e && e.message) || e)); }
    if (mustExist && !fs.existsSync(full)) throw new BridgeError('文件或目录不存在：' + raw);
    return full;
  }
  function relOf(full) {
    const r = path.relative(root, full);
    return r === '' ? '' : r.split(path.sep).join('/');
  }
  function readText(full, maxBytes) {
    const lim = maxBytes || MAX_READ_BYTES;
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new BridgeError('不是文件或不存在：' + relOf(full));
    if (isBinaryFile(full)) throw new BridgeError('这是二进制文件，不能用文本方式读取：' + relOf(full));
    const fd = fs.openSync(full, 'r');
    const size = fs.fstatSync(fd).size;
    const take = Math.min(size, lim + 1);
    const buf = Buffer.alloc(take);
    fs.readSync(fd, buf, 0, take, 0);
    fs.closeSync(fd);
    const trunc = take > lim;
    return { text: buf.slice(0, trunc ? lim : take).toString('utf8'), trunc };
  }

  /* ---------------- 0.18 文件快照 / 回滚 ----------------
     快照存在工作区之外的 snapDir（默认 ~/.pixel-classroom/snapshots）：
       <id>/manifest.json + <id>/blobs/0,1,2…
     - kind='full'：整个工作区（跳过依赖 / 构建目录；上限 600 个文件 / 24MB）
     - kind='op'：只记录本次会受影响的路径（写 / 改 / 删 / 移动前自动调用）
     自动快照在写 / 改 / 删 / 移动 / 跑命令前触发；保留最近 40 份、总量约 80MB。 */
  const SNAP_MAX = 40;
  const SNAP_TOTAL = 80 * 1024 * 1024;
  const SNAP_MAX_FILES = 600;
  const SNAP_MAX_BYTES = 24 * 1024 * 1024;
  const SNAP_FILE_MAX = 2 * 1024 * 1024;
  const snapDir = path.resolve(opts.snapDir ? String(opts.snapDir) : path.join(os.homedir(), '.pixel-classroom', 'snapshots'));
  function snapId() {
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    return 's' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '-' + Math.random().toString(36).slice(2, 6);
  }
  function snapManifestPath(id) { return path.join(snapDir, id, 'manifest.json'); }
  function snapListRaw() {
    const out = [];
    let names = [];
    try { names = fs.readdirSync(snapDir); } catch (e) { return out; }
    for (const nm of names) {
      if (!/^s[\w-]+$/.test(nm)) continue;
      try {
        const m = JSON.parse(fs.readFileSync(snapManifestPath(nm), 'utf8'));
        if (m && m.id === nm && Array.isArray(m.files)) out.push(m);
      } catch (e) {}
    }
    out.sort((a, b) => (b.t || 0) - (a.t || 0));
    return out;
  }
  function snapSummary(m) {
    return {
      id: m.id, t: m.t, label: m.label || '', kind: m.kind || 'op', full: !!m.full, count: m.files.length,
      existed: m.files.filter((f) => f.existed).length, bytes: m.bytes || 0, truncated: !!m.truncated,
      paths: m.files.slice(0, 12).map((f) => f.path)
    };
  }
  function snapPrune() {
    try {
      const list = snapListRaw();
      let total = 0;
      list.forEach((m) => { total += Number(m.bytes) || 0; });
      for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i];
        if (list.length - i <= SNAP_MAX && total <= SNAP_TOTAL) break;
        try { fs.rmSync(path.join(snapDir, m.id), { recursive: true, force: true }); } catch (e) {}
        total -= Number(m.bytes) || 0;
      }
    } catch (e) {}
  }
  function snapWalk(baseFull, relBase, acc, state) {
    let dents;
    try { dents = fs.readdirSync(baseFull, { withFileTypes: true }); } catch (e) { return; }
    dents.sort((a, b) => a.name.localeCompare(b.name));
    for (const de of dents) {
      if (acc.length >= SNAP_MAX_FILES || state.bytes >= SNAP_MAX_BYTES) { state.truncated = true; return; }
      const full = path.join(baseFull, de.name);
      const rel = relBase ? (relBase + '/' + de.name) : de.name;
      if (de.isDirectory()) {
        if (SKIP_DIRS.has(de.name)) continue;
        snapWalk(full, rel, acc, state);
      } else if (de.isFile()) {
        let st;
        try { st = fs.statSync(full); } catch (e) { continue; }
        if (st.size > SNAP_FILE_MAX) { acc.push({ path: rel, existed: true, size: st.size, mt: Math.floor(st.mtimeMs), skipped: true, blob: null }); continue; }
        if (state.bytes + st.size > SNAP_MAX_BYTES) { state.truncated = true; return; }
        acc.push({ path: rel, existed: true, size: st.size, mt: Math.floor(st.mtimeMs), src: full });
      }
    }
  }
  function snapCreateNow(args) {
    const full = !!args.full;
    const label = String(args.label || (full ? '工作区快照' : '自动快照')).slice(0, 80);
    const kind = full ? 'full' : 'op';
    const id = snapId();
    const dir = path.join(snapDir, id);
    const blobsDir = path.join(dir, 'blobs');
    fs.mkdirSync(blobsDir, { recursive: true });
    const files = [];
    const state = { bytes: 0, truncated: false };
    if (full) {
      snapWalk(root, '', files, state);
    } else {
      const paths = Array.isArray(args.paths) ? args.paths.slice(0, 200) : [];
      for (const rp of paths) {
        const rel = String(rp || '').replace(/\\/g, '/').replace(/^\/+/, '');
        if (!rel) continue;
        let p;
        try { p = safePath(rel); } catch (e) { continue; }
        const relNorm = relOf(p) || rel;
        if (!fs.existsSync(p)) { files.push({ path: relNorm, existed: false, blob: null }); continue; }
        let st;
        try { st = fs.statSync(p); } catch (e) { continue; }
        if (st.isDirectory()) {
          const before = files.length;
          snapWalk(p, relNorm, files, state);
          if (files.length === before) files.push({ path: relNorm, existed: true, dir: true, blob: null });
        } else {
          if (files.length >= SNAP_MAX_FILES) { state.truncated = true; break; }
          if (st.size > SNAP_FILE_MAX) { files.push({ path: relNorm, existed: true, size: st.size, mt: Math.floor(st.mtimeMs), skipped: true, blob: null }); continue; }
          files.push({ path: relNorm, existed: true, size: st.size, mt: Math.floor(st.mtimeMs), src: p });
        }
      }
    }
    let blobIdx = 0;
    let totalBytes = 0;
    const outFiles = [];
    for (const f of files) {
      const o = { path: f.path, existed: !!f.existed };
      if (f.dir) o.dir = true;
      if (f.skipped) { o.skipped = true; o.size = f.size || 0; o.mt = f.mt || 0; }
      else if (f.src) {
        try {
          const st = fs.statSync(f.src);
          fs.copyFileSync(f.src, path.join(blobsDir, String(blobIdx)));
          o.blob = blobIdx; o.size = st.size; o.mt = Math.floor(st.mtimeMs); totalBytes += st.size; blobIdx++;
        } catch (e) { o.skipped = true; }
      }
      outFiles.push(o);
    }
    const sig = kind + ':' + outFiles.map((f) => f.path + ':' + (f.existed ? ((f.size || 0) + ':' + (f.mt || 0)) : '-1')).join('|');
    if (full) {
      /* 与最近一份全量快照内容一致 → 不重复存，直接复用（避免反复跑命令堆满快照） */
      const prev = snapListRaw().filter((m) => m.kind === 'full' && m.root === root)[0];
      if (prev && prev.sig === sig) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
        return prev;
      }
    }
    const m = { id, t: Date.now(), label, kind, full, root, files: outFiles, bytes: totalBytes, truncated: !!state.truncated, sig };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m), 'utf8');
    snapPrune();
    return m;
  }
  function snapAuto(label, paths) {
    try { return snapCreateNow({ label: String(label || '自动快照').slice(0, 80), full: false, paths: paths || [] }); } catch (e) { return null; }
  }
  function snapRestoreNow(args) {
    const wanted = String(args.id || '').trim();
    const list = snapListRaw();
    const m = wanted ? list.filter((x) => x.id === wanted)[0] : list[0];
    if (!m) throw new BridgeError(wanted ? ('找不到快照：' + wanted) : '还没有任何快照（写文件 / 改文件 / 跑命令前会自动存）');
    if (m.root && path.resolve(m.root) !== root) throw new BridgeError('这份快照属于另一个工作区文件夹（' + m.root + '），当前工作区是 ' + root + '，不能混用');
    const blobsDir = path.join(snapDir, m.id, 'blobs');
    let restored = 0, removed = 0, skipped = 0;
    const errors = [];
    if (m.full) {
      const known = new Set(m.files.map((f) => f.path));
      const extra = [];
      snapWalk(root, '', extra, { bytes: 0, truncated: false });
      for (const f of extra) {
        if (known.has(f.path)) continue;
        try { fs.rmSync(f.src, { force: true }); removed++; } catch (e) { errors.push(f.path + '：' + e.message); }
      }
    }
    for (const f of m.files) {
      let target;
      try { target = safePath(f.path); } catch (e) { skipped++; continue; }
      if (f.existed) {
        if (f.skipped || f.blob == null) {
          if (f.dir) { try { fs.mkdirSync(target, { recursive: true }); } catch (e) {} }
          else skipped++;
          continue;
        }
        try {
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.copyFileSync(path.join(blobsDir, String(f.blob)), target);
          restored++;
        } catch (e) { errors.push(f.path + '：' + e.message); }
      } else {
        try { if (fs.existsSync(target)) { fs.rmSync(target, { recursive: true, force: true }); removed++; } } catch (e) { errors.push(f.path + '：' + e.message); }
      }
    }
    return { ok: true, snapshot: { id: m.id, label: m.label, t: m.t, kind: m.kind }, restored, removed, skipped, truncated: !!m.truncated, errors };
  }
  function opSnapList() {
    return { ok: true, items: snapListRaw().map(snapSummary), dir: snapDir, max: SNAP_MAX };
  }
  function opSnapCreate(args) {
    const m = snapCreateNow({ label: args.label || '手动快照', full: true });
    return { ok: true, snapshot: snapSummary(m), deduped: false };
  }
  function opSnapRestore(args) { return snapRestoreNow(args); }
  function opSnapDelete(args) {
    const id = String(args.id || '').trim();
    if (!/^s[\w-]+$/.test(id)) throw new BridgeError('快照 id 不合法');
    const dir = path.join(snapDir, id);
    if (!fs.existsSync(dir)) throw new BridgeError('找不到快照：' + id);
    fs.rmSync(dir, { recursive: true, force: true });
    return { ok: true, id };
  }

  /* ---------------- 工具实现 ---------------- */
  function opList(args) {
    const base = safePath(args.path || '');
    if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) throw new BridgeError('不是目录：' + (args.path || '.'));
    let depth = parseInt(args.depth || 2, 10);
    if (!isFinite(depth)) depth = 2;
    depth = Math.max(1, Math.min(4, depth));
    const entries = [];
    let truncated = false;
    function walk(dir, rel, lv) {
      let names;
      try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      names.sort((a, b) => {
        const da = a.isDirectory() ? 0 : 1, db = b.isDirectory() ? 0 : 1;
        if (da !== db) return da - db;
        return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
      });
      for (const de of names) {
        if (entries.length >= MAX_LIST) { truncated = true; return; }
        const full = path.join(dir, de.name);
        const r = rel ? (rel + '/' + de.name) : de.name;
        if (de.isDirectory()) {
          if (SKIP_DIRS.has(de.name)) continue;
          entries.push({ path: r + '/', dir: true, size: 0 });
          if (lv < depth) walk(full, r, lv + 1);
        } else {
          let sz = 0;
          try { sz = fs.statSync(full).size; } catch (e) {}
          entries.push({ path: r, dir: false, size: sz });
        }
      }
    }
    walk(base, relOf(base), 1);
    return { ok: true, path: relOf(base) || '.', entries, truncated };
  }

  function opRead(args) {
    const full = safePath(args.path || '', true);
    const r = readText(full);
    const lines = r.text.split('\n');
    const total = lines.length;
    const offset = Math.max(1, parseInt(args.offset || 1, 10) || 1);
    let limit = parseInt(args.limit || 200, 10) || 200;
    limit = Math.max(1, Math.min(600, limit));
    const chunk = lines.slice(offset - 1, offset - 1 + limit);
    const numbered = chunk.map((ln, i) => String(offset + i).padStart(4, ' ') + '| ' + ln).join('\n');
    return {
      ok: true, path: relOf(full), size: fs.statSync(full).size,
      totalLines: total, startLine: offset, endLine: offset + chunk.length - 1,
      numbered, truncated: r.trunc || (offset - 1 + limit < total)
    };
  }

  function opWrite(args) {
    const full = safePath(args.path || '');
    if (args.content == null) throw new BridgeError('缺少 content');
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) throw new BridgeError('目标是目录，不能写入：' + relOf(full));
    const existed = fs.existsSync(full);
    /* 0.28：二进制写入（encoding:'base64'）—— 以前 write_file 只能写 UTF-8 文本 */
    if (String(args.encoding || '').toLowerCase() === 'base64') {
      let buf;
      try { buf = Buffer.from(String(args.content).replace(/^data:[^,]*,/, ''), 'base64'); } catch (e) { throw new BridgeError('base64 内容无法解码'); }
      if (buf.length > 40 * 1024 * 1024) throw new BridgeError('二进制内容过大（超过 40MB）');
      if (existed) { try { if (fs.readFileSync(full).equals(buf)) return { ok: true, path: relOf(full), bytes: buf.length, created: false, unchanged: true, binary: true }; } catch (e) {} }
      const snapB = snapAuto((existed ? '写文件（覆盖） ' : '写文件（新建） ') + relOf(full), [relOf(full)]);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, buf);
      return { ok: true, path: relOf(full), bytes: buf.length, created: !existed, binary: true, snapshot: snapB ? snapB.id : '' };
    }
    const content = String(args.content);
    if (existed) {
      try { if (fs.readFileSync(full, 'utf8') === content) return { ok: true, path: relOf(full), bytes: Buffer.byteLength(content, 'utf8'), created: false, unchanged: true }; } catch (e) {}
    }
    const snap = snapAuto((existed ? '写文件（覆盖） ' : '写文件（新建） ') + relOf(full), [relOf(full)]);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    return { ok: true, path: relOf(full), bytes: Buffer.byteLength(content, 'utf8'), created: !existed, snapshot: snap ? snap.id : '' };
  }

  function opEdit(args) {
    const full = safePath(args.path || '', true);
    if (args.old_string == null || args.new_string == null) throw new BridgeError('缺少 old_string / new_string');
    const oldS = String(args.old_string), newS = String(args.new_string);
    if (!oldS) throw new BridgeError('old_string 不能为空');
    const r = readText(full, 2 * 1024 * 1024);
    /* 0.35：CRLF 兼容（模型给 LF，Windows 文件是 CRLF 也要能改；写回保持原文件换行风格） */
    const res = textEdit.applyEdit(r.text, oldS, newS, !!args.replace_all);
    if (!res.ok) throw new BridgeError(res.error);
    const snap = snapAuto('改文件 ' + relOf(full), [relOf(full)]);
    fs.writeFileSync(full, res.text, 'utf8');
    return { ok: true, path: relOf(full), replaced: res.count, snapshot: snap ? snap.id : '' };
  }

  function opDelete(args) {
    const full = safePath(args.path || '', true);
    if (full === root) throw new BridgeError('不能删除工作区根目录');
    const snap = snapAuto('删除 ' + relOf(full), [relOf(full)]);
    fs.rmSync(full, { recursive: true, force: true });
    return { ok: true, path: relOf(full), snapshot: snap ? snap.id : '' };
  }

  function opMove(args) {
    const src = safePath(args.from || '', true);
    const dst = safePath(args.to || '');
    if (src === root) throw new BridgeError('不能移动工作区根目录');
    if (fs.existsSync(dst)) throw new BridgeError('目标已存在：' + relOf(dst));
    const snap = snapAuto('移动 ' + relOf(src) + ' → ' + relOf(dst), [relOf(src), relOf(dst)]);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
    return { ok: true, from: relOf(src), to: relOf(dst), snapshot: snap ? snap.id : '' };
  }

  function opFsSearch(args) {
    const pattern = String(args.pattern || '');
    if (!pattern) throw new BridgeError('缺少 pattern');
    const base = safePath(args.path || '', true);
    const globPat = String(args.glob || '').trim();
    const globRe = globPat ? globToRegExp(globPat) : null;
    let rx;
    try { rx = new RegExp(pattern, args.ignore_case ? 'i' : ''); }
    catch (e) { throw new BridgeError('正则表达式有误：' + (e.message || e) + '（可去掉特殊字符按普通文本搜索）'); }
    let limit = parseInt(args.max || 60, 10) || 60;
    limit = Math.max(1, Math.min(200, limit));
    const matches = [];
    let truncated = false;
    const skipExt = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.exe', '.dll', '.so', '.mp3', '.mp4', '.woff', '.woff2']);
    function scanFile(full) {
      if (truncated) return;
      if (skipExt.has(path.extname(full).toLowerCase())) return;
      if (isBinaryFile(full)) return;
      let text;
      try {
        const fd = fs.openSync(full, 'r');
        const buf = Buffer.alloc(Math.min(fs.fstatSync(fd).size, 512 * 1024));
        fs.readSync(fd, buf, 0, buf.length, 0);
        fs.closeSync(fd);
        text = buf.toString('utf8');
      } catch (e) { return; }
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (rx.test(lines[i])) {
          matches.push({ path: relOf(full), line: i + 1, text: lines[i].trim().slice(0, 240) });
          if (matches.length >= limit) { truncated = true; return; }
        }
      }
    }
    if (fs.statSync(base).isFile()) scanFile(base);
    else {
      const stack = [base];
      while (stack.length && !truncated) {
        const dir = stack.pop();
        let des;
        try { des = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
        des.sort((a, b) => a.name.localeCompare(b.name));
        for (const de of des) {
          if (truncated) break;
          const full = path.join(dir, de.name);
          if (de.isDirectory()) { if (!SKIP_DIRS.has(de.name)) stack.push(full); continue; }
          if (globRe) {
            const r = relOf(full);
            if (!globRe.test(de.name) && !globRe.test(r)) continue;
          }
          scanFile(full);
        }
      }
    }
    return { ok: true, pattern, matches, truncated };
  }

  function opExec(args) {
    return new Promise((resolve) => {
      if (!shellCmd) return resolve({ ok: false, code: -1, stdout: '', stderr: '命令执行已禁用', timedOut: false, shell: '' });
      const cmd = String(args.command || args.cmd || '').trim();
      if (!cmd) return resolve({ ok: false, code: -1, stdout: '', stderr: '缺少 command', timedOut: false, shell: shellLabel });
      const blocked = checkCommand(cmd);
      if (blocked) return resolve({ ok: false, error: blocked, code: -1, stdout: '', stderr: blocked, timedOut: false, blocked: true, shell: shellLabel });
      /* 0.28：支持相对工作区的 cwd（以前所有命令只能在根目录跑）；也支持持久 shell 会话（session） */
      if (args.session) return void shellSessionExec(String(args.session), cmd, args.timeout, args.cwd).then(resolve);
      let runCwd = root;
      if (args.cwd != null && String(args.cwd).trim() !== '') {
        try { runCwd = safePath(String(args.cwd)); } catch (e) { const msg = String((e && e.message) || e); return resolve({ ok: false, error: msg, code: -1, stdout: '', stderr: msg, timedOut: false, shell: shellLabel }); }
        let stC = null;
        try { stC = fs.statSync(runCwd); } catch (e) { stC = null; }
        if (!stC || !stC.isDirectory()) { const msg = '工作目录不存在（或不是文件夹）：' + String(args.cwd); return resolve({ ok: false, error: msg, code: -1, stdout: '', stderr: msg, timedOut: false, shell: shellLabel }); }
      }
      let timeout = Number(args.timeout || 60);
      if (!isFinite(timeout)) timeout = 60;
      timeout = Math.max(1, Math.min(300, timeout));
      /* 0.18：跑命令前对整个工作区做一份全量快照（内容没变会自动复用旧快照） */
      let execSnap = '';
      try { const sm = snapCreateNow({ label: '跑命令：' + cmd.replace(/\s+/g, ' ').slice(0, 60), full: true }); execSnap = sm ? sm.id : ''; } catch (e) {}
      const env = bridgeEnv();
      let child;
      try {
        const argv = buildShellArgv(cmd);
        child = cp.spawn(shellCmd.file, argv, { cwd: runCwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        return resolve({ ok: false, code: -1, stdout: '', stderr: '启动命令失败：' + (e.message || e), timedOut: false, shell: shellLabel });
      }
      const outChunks = [], errChunks = [];
      let outLen = 0, errLen = 0, timedOut = false, settled = false;
      const LIMIT = MAX_OUT * 2;
      child.stdout.on('data', (d) => { if (outLen < LIMIT) { outChunks.push(d); outLen += d.length; } });
      child.stderr.on('data', (d) => { if (errLen < LIMIT) { errChunks.push(d); errLen += d.length; } });
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          if (process.platform === 'win32' && child.pid) cp.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          else child.kill('SIGKILL');
        } catch (e) {}
        try { child.kill(); } catch (e) {}
        /* 0.23：万一子进程树没关干净导致 close 迟迟不来，超时 1.8s 后强制收尾，不把整个 Agent 卡死 */
        setTimeout(() => { if (!settled) finish(-1); }, 1800);
      }, timeout * 1000);
      function finish(code) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        let stdout = truncOut(decodeBuf(Buffer.concat(outChunks)));
        let stderr = truncOut(decodeBuf(Buffer.concat(errChunks)));
        if (timedOut) stderr = truncOut(stderr + ('\n命令超时（' + Math.round(timeout) + 's），已被终止'));
        resolve({ ok: code === 0 && !timedOut, code: typeof code === 'number' ? code : -1, stdout, stderr, timedOut, shell: shellLabel, snapshot: execSnap });
      }
      child.on('error', (e) => { errChunks.push(Buffer.from(String((e && e.message) || e), 'utf8')); finish(-1); });
      child.on('close', (code) => finish(code));
    });
  }

  async function opFetch(args) {
    const url = String(args.url || '').trim();
    if (!url) throw new BridgeError('缺少 url');
    if (!/^https?:\/\//i.test(url)) throw new BridgeError('只支持 http:// 或 https:// 地址');
    let method = String(args.method || 'GET').toUpperCase();
    if (method !== 'POST') method = 'GET';
    const headers = { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.7' };
    if (args.headers && typeof args.headers === 'object') {
      for (const k of Object.keys(args.headers)) {
        if (['user-agent', 'host', 'content-length'].includes(k.toLowerCase())) continue;
        headers[k] = String(args.headers[k]);
      }
    }
    let res;
    try {
      res = await fetch(url, { method, headers, body: method === 'POST' && args.body != null ? String(args.body) : undefined, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    } catch (e) {
      return { ok: false, error: '抓取失败：' + ((e && e.message) || e) };
    }
    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    const trunc = buf.length > 400000;
    const data = buf.slice(0, 400000);
    if (!res.ok) {
      return { ok: false, status: res.status, error: 'HTTP ' + res.status + ' ' + res.statusText, text: decodeBuf(data.slice(0, 2000)) };
    }
    const raw = decodeBuf(data);
    let title = '', text = raw;
    if (ctype.includes('html') || raw.trimStart().startsWith('<')) { const r = htmlToText(raw); title = r.title; text = r.text; }
    let truncated = trunc;
    if (text.length > 20000) { text = text.slice(0, 20000) + '\n…（正文过长，已截断）'; truncated = true; }
    return { ok: true, status: res.status, url: res.url || url, contentType: ctype, title, text, truncated };
  }

  async function opSearch(args) {
    const q = String(args.query || '').trim();
    if (!q) throw new BridgeError('缺少 query');
    let count = parseInt(args.count || 6, 10) || 6;
    count = Math.max(1, Math.min(10, count));
    const urls = [
      'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q),
      'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(q)
    ];
    let lastErr = '';
    for (const u of urls) {
      try {
        const res = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.7' }, signal: AbortSignal.timeout(15000) });
        const html = await res.text();
        const results = [];
        const reA = /<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        let m;
        while ((m = reA.exec(html))) {
          let href = decodeEntities(m[1]);
          const ud = /[?&]uddg=([^&]+)/.exec(href);
          if (ud) { try { href = decodeURIComponent(ud[1]); } catch (e) {} }
          if (!/^https?:\/\//i.test(href)) continue;
          results.push({ title: decodeEntities(m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()), url: href, snippet: '' });
        }
        const reS = /(?:class="[^"]*result__snippet[^"]*"[^>]*>)([\s\S]*?)(?:<\/(?:a|div|span|td)>)/gi;
        let i = 0;
        while ((m = reS.exec(html)) && i < results.length) {
          results[i].snippet = decodeEntities(m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
          i++;
        }
        const hits = results.filter((r) => r.title && r.url).slice(0, count);
        if (hits.length) return { ok: true, query: q, results: hits };
        lastErr = '没有解析到结果';
      } catch (e) { lastErr = String((e && e.message) || e); }
    }
    return { ok: false, query: q, error: '搜索失败：' + lastErr, results: [] };
  }

  /* ---------------- 0.18 MCP stdio 连接器代理 ----------------
     外部 MCP 服务器（Model Context Protocol）以子进程 stdio 方式运行：
       启动：spawn(command, args, {cwd, env}) → 写 JSON-RPC（每行一条 JSON）
       握手：initialize → notifications/initialized → tools/list
     只由本机页面显式发起；危险命令（格式化 / 关机 / 注册表等）直接拒绝；
     同一 id 同时只跑一个进程；单次请求超时 120s；stdout 只解析 JSON-RPC，stderr 留存最后 8KB。 */
  const MCP_MAX = 6;
  const MCP_TIMEOUT = 120000;
  const mcpServers = new Map();
  function mcpId(id) {
    const s = String(id || '').trim();
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(s)) throw new BridgeError('MCP 服务器 id 只能含字母 / 数字 / 下划线 / 连字符，1–40 位');
    return s;
  }
  function mcpCheckCommand(cmdStr) {
    for (const [re, why] of DENY_CMDS) {
      if (re.test(cmdStr)) throw new BridgeError('MCP 启动命令被拦截：' + why);
    }
  }
  function mcpSend(srv, obj) {
    try { srv.child.stdin.write(JSON.stringify(obj) + '\n'); return true; } catch (e) { return false; }
  }
  function mcpHandleMsg(srv, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.id != null && (Object.prototype.hasOwnProperty.call(msg, 'result') || Object.prototype.hasOwnProperty.call(msg, 'error'))) {
      const key = String(msg.id);
      const p = srv.pending.get(key);
      if (!p) return;
      srv.pending.delete(key);
      try { clearTimeout(p.timer); } catch (e) {}
      if (msg.error) p.reject(new BridgeError(String(msg.error.message || msg.error.code || 'MCP 返回错误')));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method) {
      /* 服务器主动通知 / 请求（日志、列表变化等）：记下最近 40 条，供状态查询 */
      srv.events.push({ t: Date.now(), method: String(msg.method).slice(0, 80) });
      if (srv.events.length > 40) srv.events.shift();
      if (msg.id != null) {
        /* 服务器发来的请求：ping 回空结果，其余回 method not found，避免服务器一直等 */
        if (msg.method === 'ping') mcpSend(srv, { jsonrpc: '2.0', id: msg.id, result: {} });
        else mcpSend(srv, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Not supported by wb-agent-bridge' } });
      }
    }
  }
  function mcpPump(srv) {
    for (;;) {
      const buf = srv.buf;
      if (srv.needBytes > 0) {
        if (Buffer.byteLength(buf, 'utf8') < srv.needBytes) return;
        let cut = srv.needBytes;
        const bb = Buffer.from(buf, 'utf8');
        while (cut > 0 && (bb[cut] & 0xC0) === 0x80) cut--;
        const body = bb.slice(0, cut).toString('utf8');
        srv.buf = bb.slice(cut).toString('utf8');
        srv.needBytes = 0;
        mcpHandleMsg(srv, body);
        continue;
      }
      const i = buf.indexOf('\n');
      if (i < 0) return;
      const line = buf.slice(0, i).replace(/\r$/, '');
      srv.buf = buf.slice(i + 1);
      if (srv.inHeaders) {
        if (line === '') { srv.inHeaders = false; if (srv.headLen > 0) srv.needBytes = srv.headLen; }
        else { const m = /^Content-Length:\s*(\d+)/i.exec(line); if (m) srv.headLen = parseInt(m[1], 10) || 0; }
        continue;
      }
      if (!line.trim()) continue;
      if (/^Content-Length:/i.test(line)) {
        srv.inHeaders = true;
        const m = /^Content-Length:\s*(\d+)/i.exec(line);
        srv.headLen = m ? (parseInt(m[1], 10) || 0) : 0;
        continue;
      }
      if (line.charAt(0) === '{' || line.charAt(0) === '[') mcpHandleMsg(srv, line);
    }
  }
  function mcpRequest(srv, method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (!srv || srv.dead) return reject(new BridgeError('MCP 服务器未运行'));
      const id = srv.nextId++;
      const key = String(id);
      const timer = setTimeout(() => {
        if (srv.pending.has(key)) { srv.pending.delete(key); reject(new BridgeError('MCP 请求超时（' + Math.round((timeoutMs || MCP_TIMEOUT) / 1000) + 's）：' + method)); }
      }, Math.max(1000, timeoutMs || MCP_TIMEOUT));
      srv.pending.set(key, { resolve, reject, timer });
      if (!mcpSend(srv, { jsonrpc: '2.0', id, method, params: params === undefined ? {} : params })) {
        srv.pending.delete(key); clearTimeout(timer); reject(new BridgeError('写入 MCP 服务器 stdin 失败'));
      }
    });
  }
  function mcpKillAll() {
    for (const srv of mcpServers.values()) { try { srv.child.kill(); } catch (e) {} }
    mcpServers.clear();
  }
  function mcpSrv(id) {
    const s = mcpId(id);
    const srv = mcpServers.get(s);
    if (!srv) throw new BridgeError('MCP 服务器未运行：' + s + '（先 /mcp/start）');
    if (srv.dead) throw new BridgeError('MCP 服务器已退出：' + s + (srv.lastErr ? '（' + srv.lastErr + '）' : ''));
    return srv;
  }
  async function opMcpStart(args) {
    const a = args || {};
    const id = mcpId(a.id);
    if (mcpServers.has(id)) throw new BridgeError('MCP 服务器已在运行：' + id + '（先 /mcp/stop）');
    if (mcpServers.size >= MCP_MAX) throw new BridgeError('同时运行的 MCP 服务器最多 ' + MCP_MAX + ' 个');
    const command = String(a.command || '').trim();
    if (!command) throw new BridgeError('缺少 command');
    const cargs = Array.isArray(a.args) ? a.args.map((x) => String(x)) : [];
    mcpCheckCommand([command].concat(cargs).join(' '));
    let cwd = root;
    if (a.cwd) {
      const c = path.resolve(String(a.cwd));
      if (!fs.existsSync(c) || !fs.statSync(c).isDirectory()) throw new BridgeError('cwd 不是已存在的目录：' + a.cwd);
      cwd = c;
    }
    const env = Object.assign({}, process.env);
    if (a.env && typeof a.env === 'object') {
      for (const k of Object.keys(a.env)) { if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) env[k] = String(a.env[k]); }
    }
    /* 允许的特殊命令：__demo__ = 内置示例 MCP 服务器；node = 用当前运行时（Electron 自带 Node）跑 .js MCP 服务器 */
    let spawnCmd = command;
    let spawnArgs = cargs.slice();
    if (command === '__demo__') {
      spawnCmd = process.execPath;
      spawnArgs = [path.join(__dirname, 'mcp-demo-server.js')];
      env.ELECTRON_RUN_AS_NODE = '1';
    } else if (/^node(\.exe)?$/i.test(command)) {
      spawnCmd = process.execPath;
      env.ELECTRON_RUN_AS_NODE = '1';
    }
    let child;
    try {
      child = cp.spawn(spawnCmd, spawnArgs, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(spawnCmd) });
    } catch (e) {
      throw new BridgeError('启动 MCP 服务器失败：' + String((e && e.message) || e));
    }
    const srv = {
      id, child, command, args: cargs, cwd, buf: '', inHeaders: false, headLen: 0, needBytes: 0,
      pending: new Map(), nextId: 1, events: [], stderrTail: '', dead: false, lastErr: '',
      tools: [], serverInfo: {}, protocolVersion: '', startedAt: Date.now()
    };
    mcpServers.set(id, srv);
    const fail = (why) => {
      if (srv.dead) return;
      srv.dead = true; srv.lastErr = String(why || '进程退出').slice(0, 200);
      for (const p of srv.pending.values()) { try { clearTimeout(p.timer); p.reject(new BridgeError('MCP 服务器已退出：' + srv.lastErr)); } catch (e) {} }
      srv.pending.clear();
    };
    child.on('error', (e) => fail('启动失败：' + String((e && e.message) || e)));
    child.on('exit', (code, sig) => fail('进程退出 code=' + code + (sig ? ' signal=' + sig : '')));
    child.stdout.on('data', (chunk) => { srv.buf += chunk.toString('utf8'); try { mcpPump(srv); } catch (e) {} });
    child.stderr.on('data', (chunk) => {
      srv.stderrTail = (srv.stderrTail + chunk.toString('utf8')).slice(-8192);
      if (srv.stderrTail.length > 16384) srv.stderrTail = srv.stderrTail.slice(-8192);
    });
    try { child.stdin.on('error', () => {}); } catch (e) {}
    try {
      const init = await mcpRequest(srv, 'initialize', {
        protocolVersion: String(a.protocolVersion || '2025-06-18'),
        capabilities: {},
        clientInfo: { name: 'wb-agent-bridge', version: VERSION }
      }, 30000);
      srv.serverInfo = (init && init.serverInfo) || {};
      srv.protocolVersion = String((init && init.protocolVersion) || '');
      mcpSend(srv, { jsonrpc: '2.0', method: 'notifications/initialized' });
      let tools = [];
      try {
        const tl = await mcpRequest(srv, 'tools/list', {}, 30000);
        tools = (tl && Array.isArray(tl.tools) ? tl.tools : []).map((t) => ({
          name: String(t.name || ''), description: String(t.description || '').slice(0, 2000),
          inputSchema: (t.inputSchema && typeof t.inputSchema === 'object') ? t.inputSchema : { type: 'object', properties: {} }
        })).filter((t) => t.name);
      } catch (e) { srv.toolsErr = String((e && e.message) || e); }
      srv.tools = tools;
      return { ok: true, id, serverInfo: srv.serverInfo, protocolVersion: srv.protocolVersion, tools, toolsError: srv.toolsErr || '', cwd };
    } catch (e) {
      try { child.kill(); } catch (e2) {}
      mcpServers.delete(id);
      throw new BridgeError('MCP 握手失败：' + String((e && e.message) || e) + (srv.stderrTail ? '｜stderr：' + srv.stderrTail.slice(-400) : ''));
    }
  }
  async function opMcpRpc(args) {
    const a = args || {};
    const srv = mcpSrv(a.id);
    const method = String(a.method || '').trim();
    if (!method) throw new BridgeError('缺少 method');
    const timeout = Math.max(1000, Math.min(300000, Number(a.timeout) || (method === 'tools/call' ? MCP_TIMEOUT : 30000)));
    const result = await mcpRequest(srv, method, a.params && typeof a.params === 'object' ? a.params : {}, timeout);
    if (method === 'tools/list' && result && Array.isArray(result.tools)) {
      srv.tools = result.tools.map((t) => ({ name: String(t.name || ''), description: String(t.description || '').slice(0, 2000), inputSchema: (t.inputSchema && typeof t.inputSchema === 'object') ? t.inputSchema : { type: 'object', properties: {} } })).filter((t) => t.name);
    }
    return { ok: true, id: srv.id, result };
  }
  async function opMcpCall(args) {
    const a = args || {};
    const srv = mcpSrv(a.id);
    const tool = String(a.tool || '').trim();
    if (!tool) throw new BridgeError('缺少 tool');
    const timeout = Math.max(1000, Math.min(300000, Number(a.timeout) || MCP_TIMEOUT));
    const result = await mcpRequest(srv, 'tools/call', { name: tool, arguments: (a.arguments && typeof a.arguments === 'object') ? a.arguments : {} }, timeout);
    const parts = [];
    if (result && Array.isArray(result.content)) {
      for (const c of result.content) {
        if (!c) continue;
        if (c.type === 'text') parts.push(String(c.text == null ? '' : c.text));
        else if (c.type === 'image') parts.push('[图片 ' + String(c.mimeType || 'image') + (c.data ? '，约 ' + Math.round(String(c.data).length * 0.75 / 1024) + 'KB' : '') + ']');
        else if (c.type === 'resource') parts.push('[资源 ' + String((c.resource && c.resource.uri) || '') + ']' + (c.resource && c.resource.text ? '\n' + String(c.resource.text) : ''));
        else parts.push('[' + String(c.type || '内容') + ']');
      }
    }
    return { ok: true, id: srv.id, tool, isError: !!(result && result.isError), text: truncOut(parts.join('\n\n') || '（工具没有返回文本内容）').slice(0, MAX_OUT), result };
  }
  function opMcpStop(args) {
    const id = mcpId((args || {}).id);
    const srv = mcpServers.get(id);
    if (!srv) return { ok: true, id, already: true };
    mcpServers.delete(id);
    try { srv.dead = true; srv.child.kill(); } catch (e) {}
    for (const p of srv.pending.values()) { try { clearTimeout(p.timer); } catch (e) {} }
    return { ok: true, id };
  }
  function mcpStatusList() {
    const out = [];
    for (const srv of mcpServers.values()) {
      out.push({
        id: srv.id, command: srv.command, args: srv.args, cwd: srv.cwd, alive: !srv.dead,
        serverInfo: srv.serverInfo, protocolVersion: srv.protocolVersion, tools: srv.tools,
        startedAt: srv.startedAt, lastError: srv.lastErr || '', stderr: srv.stderrTail.slice(-1500),
        events: srv.events.slice(-10)
      });
    }
    return out;
  }
  function opMcpStatus() { return { ok: true, servers: mcpStatusList() }; }

  /* =========================================================
     0.28：补上 env-report 里列的缺口
     - 运行时探测（node / python / git） + run_node / run_python
     - 持久 shell 会话（run_command 的 session 参数）
     - 后台任务（job start / list / poll / wait / stop）
     - 真实浏览器验证（Electron 隐藏 BrowserWindow：console 日志 + 报错 + 失败请求 + 截图 + eval）
     - 快照差异（snapshot_diff：unified diff，弥补没有 git 的 diff）
     - 剪贴板 / 整屏截图（Electron）
     - PDF 文本抽取（纯 JS：FlateDecode + ToUnicode CMap + Tj/TJ）
     ========================================================= */
  const STATE_DIR = path.join(os.homedir(), '.pixel-classroom');
  const SHOT_DIR_REL = '_wb_shots';
  const SITE_MIME = {
    '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.bmp': 'image/bmp',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm',
    '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.map': 'application/json'
  };
  function waitMsOf(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function killTree(child) {
    if (!child || !child.pid) return;
    try {
      if (process.platform === 'win32') cp.spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      else child.kill('SIGKILL');
    } catch (e) {}
  }
  function cwdOf(rel) {
    if (rel == null || String(rel).trim() === '') return root;
    const p = safePath(String(rel));
    let st = null;
    try { st = fs.statSync(p); } catch (e) {}
    if (!st || !st.isDirectory()) throw new BridgeError('工作目录不存在（或不是文件夹）：' + rel);
    return p;
  }
  function whichExe(name) {
    name = String(name || '').trim();
    if (!name) return '';
    if (name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || /^[A-Za-z]:/.test(name)) return '';
    const dirs = String(process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean);
    const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', '.com', ''] : [''];
    for (const d of dirs) {
      for (const ext of exts) {
        const p = path.join(d, name + ext);
        try { if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; } catch (e) {}
      }
    }
    return '';
  }
  function quickExec(file, args, timeoutMs, extraEnv) {
    return new Promise(function (resolve) {
      let child;
      const env = extraEnv ? Object.assign({}, process.env, extraEnv) : process.env;
      try { child = cp.spawn(file, args, { windowsHide: true, env: env, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { return resolve({ ok: false, code: -1, stdout: '', stderr: String((e && e.message) || e) }); }
      let out = '', err = '', done = false;
      const fin = function (code, timedOut) { if (done) return; done = true; clearTimeout(timer); resolve({ ok: code === 0 && !timedOut, code: code == null ? -1 : code, stdout: out, stderr: err, timedOut: !!timedOut }); };
      child.stdout.on('data', function (d) { if (out.length < 8000) out += d.toString('utf8'); });
      child.stderr.on('data', function (d) { if (err.length < 8000) err += d.toString('utf8'); });
      const timer = setTimeout(function () { try { killTree(child); } catch (e) {} fin(-1, true); }, timeoutMs || 5000);
      child.on('error', function (e) { err += String((e && e.message) || e); fin(-1, false); });
      child.on('close', function (code) { fin(code, false); });
    });
  }
  function runProc(exe, argv, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      const timeout = Math.max(1, Math.min(300, Number(opts.timeout) || 60));
      const env = Object.assign({}, process.env, opts.env || {});
      if (opts.dropElectronNode) { delete env.ELECTRON_RUN_AS_NODE; }
      let child;
      try { child = cp.spawn(exe, argv, { cwd: opts.cwd || root, env: env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { return resolve({ ok: false, code: -1, stdout: '', stderr: '启动失败：' + String((e && e.message) || e), timedOut: false }); }
      const outChunks = [], errChunks = [];
      let outLen = 0, errLen = 0, timedOut = false, settled = false;
      const LIMIT = MAX_OUT * 2;
      child.stdout.on('data', function (d) { if (outLen < LIMIT) { outChunks.push(d); outLen += d.length; } });
      child.stderr.on('data', function (d) { if (errLen < LIMIT) { errChunks.push(d); errLen += d.length; } });
      const timer = setTimeout(function () {
        timedOut = true;
        try { killTree(child); } catch (e) {}
        try { child.kill(); } catch (e) {}
        setTimeout(function () { if (!settled) finish(-1); }, 1800);
      }, timeout * 1000);
      function finish(code) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        let stdout = truncOut(decodeBuf(Buffer.concat(outChunks)));
        let stderr = truncOut(decodeBuf(Buffer.concat(errChunks)));
        if (timedOut) stderr = truncOut(stderr + '\n命令超时（' + Math.round(timeout) + 's），已被终止');
        resolve({ ok: code === 0 && !timedOut, code: typeof code === 'number' ? code : -1, stdout: stdout, stderr: stderr, timedOut: timedOut });
      }
      child.on('error', function (e) { errChunks.push(Buffer.from(String((e && e.message) || e), 'utf8')); finish(-1); });
      child.on('close', function (code) { finish(code); });
    });
  }

  /* ---------------- 运行时探测：node / python / git / npm ---------------- */
  function electronNode() { return !!(process.versions && process.versions.electron && process.execPath); }
  function pyCandidates() {
    const list = [];
    if (process.env.WB_PYTHON) list.push(String(process.env.WB_PYTHON));
    const launcher = whichExe('py');
    if (launcher) list.push(launcher);
    for (const nm of ['python', 'python3']) { const w = whichExe(nm); if (w) list.push(w); }
    const pdir = portablePythonDir();
    if (pdir) { list.push(path.join(pdir, 'python.exe')); list.push(path.join(pdir, 'bin', 'python3')); }
    const local = process.env.LOCALAPPDATA || '';
    if (local) {
      const base = path.join(local, 'Programs', 'Python');
      try { for (const d of fs.readdirSync(base)) { const p = path.join(base, d, 'python.exe'); if (fs.existsSync(p)) list.push(p); } } catch (e) {}
    }
    for (const base of ['C:\\', 'C:\\Program Files', 'D:\\']) {
      try { for (const d of fs.readdirSync(base)) { if (/^python\d/i.test(d)) { const p = path.join(base, d, 'python.exe'); if (fs.existsSync(p)) list.push(p); } } } catch (e) {}
    }
    const seen = new Set();
    return list.filter(function (p) { const k = p.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  function gitCandidates() {
    const list = [];
    const w = whichExe('git'); if (w) list.push(w);
    const cands = [
      'C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe',
      'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'cmd', 'git.exe') : '',
      process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Git', 'cmd', 'git.exe') : ''
    ];
    for (const c of cands) { if (c && fs.existsSync(c)) list.push(c); }
    return list;
  }
  let runtimePromise = null;
  function getRuntime(force) {
    if (!force && runtimePromise) return runtimePromise;
    runtimePromise = (async function () {
      const out = {
        os: process.platform === 'win32' ? 'Windows' : (process.platform === 'darwin' ? 'macOS' : 'Linux'),
        platform: process.platform, shell: shellLabel || '', version: VERSION,
        electron: !!electron, desktop: !!electron,
        browser: !!(electron && electron.BrowserWindow), clipboard: !!(electron && electron.clipboard), screen: !!(electron && electron.desktopCapturer)
      };
      /* --- node --- */
      const n = { ok: false, version: '', path: '', via: '' };
      const pnd = portableNodeDir();
      const portableNode = pnd ? path.join(pnd, 'node.exe') : '';
      if (process.env.WB_NODE && fs.existsSync(String(process.env.WB_NODE))) { n.path = String(process.env.WB_NODE); n.via = 'WB_NODE'; }
      else if (portableNode && fs.existsSync(portableNode)) { n.path = portableNode; n.via = 'portable'; }
      else if (electronNode()) { n.path = process.execPath; n.via = 'electron'; }
      else { const w = whichExe('node'); if (w) { n.path = w; n.via = 'PATH'; } }
      if (n.path) {
        if (n.via === 'electron') { n.ok = true; n.version = process.versions.node || ''; }
        else {
          const r = await quickExec(n.path, ['-v'], 6000);
          if (r.ok) { n.ok = true; n.version = String(r.stdout || '').trim().replace(/^v/i, ''); }
        }
      }
      out.node = n;
      /* --- python --- */
      const py = { ok: false, version: '', path: '', args: [], via: '' };
      for (const cand of pyCandidates()) {
        if (/windowsapps/i.test(cand)) continue;   /* WindowsApps 下的 python 是商店存根，执行会报错 */
        const isLauncher = /[\\/]py(\.exe)?$/i.test(cand);
        const pre = isLauncher ? ['-3'] : [];
        const r = await quickExec(cand, pre.concat(['-c', 'import sys;print(sys.version.split()[0])']), 6000);
        if (r.ok && /\d+\.\d+/.test(r.stdout || '')) {
          py.ok = true; py.path = cand; py.args = pre; py.version = String(r.stdout || '').trim().split(/\s+/)[0];
          py.via = isLauncher ? 'py -3' : (process.env.WB_PYTHON && cand === process.env.WB_PYTHON ? 'WB_PYTHON' : 'PATH/常见安装目录');
          break;
        }
      }
      out.python = py;
      /* --- git --- */
      const git = { ok: false, version: '', path: '' };
      for (const cand of gitCandidates()) {
        const r = await quickExec(cand, ['--version'], 6000);
        if (r.ok && /git version/i.test(r.stdout || '')) { git.ok = true; git.path = cand; git.version = String(r.stdout || '').trim().replace(/^git version\s*/i, ''); break; }
      }
      out.git = git;
      /* --- npm --- */
      const npmPath = whichExe('npm');
      out.npm = { ok: !!npmPath, path: npmPath || '' };
      out.runtimeDir = runtimeRoot;
      out.portable = { node: !!portableNode, python: !!portablePythonDir() };
      out.extraRoots = extraRoots.slice();
      return out;
    })();
    return runtimePromise;
  }
  async function opRuntime(args) { return Object.assign({ ok: true }, await getRuntime(!!(args && args.refresh))); }
  async function opRunNode(args) {
    const rt = await getRuntime();
    if (!rt.node || !rt.node.ok) return { ok: false, error: '没有可用的 Node 运行时。桌面上请让 AI 调用 install_runtime(kind:"node") 自动下载便携版 Node；或安装 Node 后重试。' };
    const opts = Array.isArray(args.options) ? args.options.map(String) : [];
    const rest = Array.isArray(args.args) ? args.args.map(String) : [];
    let argv;
    if (args.code != null && String(args.code).trim() !== '') argv = opts.concat(['-e', String(args.code)], rest);
    else if (args.path) argv = opts.concat([safePath(String(args.path), true)], rest);
    else return { ok: false, error: '需要 path（工作区里要跑的 .js 文件）或 code（内联脚本）' };
    const env = rt.node.via === 'electron' ? { ELECTRON_RUN_AS_NODE: '1' } : {};
    let cwd; try { cwd = cwdOf(args.cwd); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    const r = await runProc(rt.node.path, argv, { env: env, timeout: args.timeout, cwd: cwd });
    return { ok: r.ok, code: r.code, stdout: r.stdout, stderr: r.stderr, timedOut: r.timedOut, runtime: 'node ' + rt.node.version + '（' + rt.node.via + '）' };
  }
  async function opRunPython(args) {
    const rt = await getRuntime();
    if (!rt.python || !rt.python.ok) return { ok: false, error: '这台机器上没有找到可用的 Python（WindowsApps 下的 python 只是商店存根）。可以让 AI 调用 install_runtime(kind:"python") 自动下载便携版 Python 到应用数据目录（无需手动安装），或改用 run_node / run_js。' };
    const pre = Array.isArray(rt.python.args) ? rt.python.args : [];
    const opts = Array.isArray(args.options) ? args.options.map(String) : [];
    const rest = Array.isArray(args.args) ? args.args.map(String) : [];
    let argv;
    if (args.code != null && String(args.code).trim() !== '') argv = pre.concat(['-u'], opts, ['-c', String(args.code)], rest);
    else if (args.path) argv = pre.concat(['-u'], opts, [safePath(String(args.path), true)], rest);
    else return { ok: false, error: '需要 path 或 code' };
    let cwd; try { cwd = cwdOf(args.cwd); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    const r = await runProc(rt.python.path, argv, { env: { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }, timeout: args.timeout, cwd: cwd });
    return { ok: r.ok, code: r.code, stdout: r.stdout, stderr: r.stderr, timedOut: r.timedOut, runtime: 'Python ' + rt.python.version + '（' + rt.python.via + '）' };
  }

  /* ---------------- 0.32 便携运行时下载（AI 需要时自己下载 Node / Python） ---------------- */
  async function downloadFile(url, dest) {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(75000), headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + res.statusText);
    const total = Number(res.headers.get('content-length') || 0);
    const reader = res.body.getReader();
    const fd = fs.openSync(dest, 'w');
    let got = 0;
    try {
      while (true) {
        const r = await reader.read();
        if (r.done) break;
        const b = Buffer.from(r.value);
        fs.writeSync(fd, b);
        got += b.length;
      }
    } finally { try { fs.closeSync(fd); } catch (e) {} }
    if (got < 1024) throw new Error('下载内容过小（' + got + ' 字节）');
    return { bytes: got, total: total };
  }
  async function extractZip(zip, dest) {
    fs.mkdirSync(dest, { recursive: true });
    const r = await runProc('tar', ['-xf', zip, '-C', dest], { timeout: 180, cwd: dest });
    if (!r.ok) throw new Error('解压失败：' + String(r.stderr || r.stdout || '').slice(0, 300));
  }
  async function opRuntimeInstall(args) {
    const kind = String((args && (args.kind || args.runtime)) || '').toLowerCase();
    if (kind !== 'node' && kind !== 'python') throw new BridgeError('kind 只能是 "node" 或 "python"');
    if (process.platform !== 'win32') throw new BridgeError('便携运行时自动下载目前只支持 Windows；其它系统请用系统包管理器安装');
    fs.mkdirSync(runtimeRoot, { recursive: true });
    const tmp = path.join(runtimeRoot, '_tmp_' + kind + '_' + Date.now().toString(36));
    fs.mkdirSync(tmp, { recursive: true });
    let bytes = 0, usedUrl = '', ver = '';
    try {
      if (kind === 'node') {
        const oldDir = path.join(runtimeRoot, 'node');
        const existing = portableNodeDir();
        if (existing) {
          const rr = await quickExec(path.join(existing, 'node.exe'), ['-v'], 6000);
          return { ok: true, kind: 'node', already: true, version: String(rr.stdout || '').trim().replace(/^v/i, ''), path: path.join(existing, 'node.exe'), dir: existing, note: '便携版 Node 已经装好了，无需重复下载' };
        }
        const NODE_VER = String(args.version || 'v22.14.0');
        const urls = [
          'https://cdn.npmmirror.com/binaries/node/' + NODE_VER + '/node-' + NODE_VER + '-win-x64.zip',
          'https://nodejs.org/dist/' + NODE_VER + '/node-' + NODE_VER + '-win-x64.zip',
          'https://npmmirror.com/mirrors/node/' + NODE_VER + '/node-' + NODE_VER + '-win-x64.zip'
        ];
        let zip = '', lastErr = '';
        for (const u of urls) {
          try {
            const zf = path.join(tmp, 'node.zip');
            const dr = await downloadFile(u, zf);
            zip = zf; bytes = dr.bytes; usedUrl = u; break;
          } catch (e) { lastErr = String((e && e.message) || e); }
        }
        if (!zip) throw new Error('下载 Node 失败：' + lastErr);
        const ex = path.join(tmp, 'x');
        await extractZip(zip, ex);
        let src = ex;
        try {
          const dirs = fs.readdirSync(ex).map(function (f) { return path.join(ex, f); }).filter(function (f) { try { return fs.statSync(f).isDirectory() && fs.existsSync(path.join(f, 'node.exe')); } catch (e) { return false; } });
          if (dirs.length) src = dirs[0];
        } catch (e) {}
        if (!fs.existsSync(path.join(src, 'node.exe'))) throw new Error('解压后没找到 node.exe');
        try { fs.rmSync(oldDir, { recursive: true, force: true }); } catch (e) {}
        fs.mkdirSync(path.dirname(oldDir), { recursive: true });
        try { fs.renameSync(src, oldDir); } catch (e) { fs.cpSync(src, oldDir, { recursive: true }); }
        runtimePromise = null;
        const rr = await quickExec(path.join(oldDir, 'node.exe'), ['-v'], 8000);
        ver = String(rr.stdout || '').trim().replace(/^v/i, '');
        return { ok: true, kind: 'node', version: ver, path: path.join(oldDir, 'node.exe'), dir: oldDir, bytes: bytes, url: usedUrl, note: '便携版 Node 已下载到 ' + oldDir + '（含 npm / npx）。之后 run_command 里的 node / npm 会直接用它，也可以让 AI 安装全局包。' };
      }
      /* python */
      const oldDir = path.join(runtimeRoot, 'python');
      const existing = portablePythonDir();
      if (existing) {
        const exe = fs.existsSync(path.join(existing, 'python.exe')) ? path.join(existing, 'python.exe') : path.join(existing, 'bin', 'python3');
        const rr = await quickExec(exe, ['-c', 'import sys;print(sys.version.split()[0])'], 8000);
        return { ok: true, kind: 'python', already: true, version: String(rr.stdout || '').trim(), path: exe, dir: existing, note: '便携版 Python 已经装好了，无需重复下载' };
      }
      const PY_VER = String(args.version || '3.12.8');
      const urls = [
        'https://mirrors.huaweicloud.com/python/' + PY_VER + '/python-' + PY_VER + '-embed-amd64.zip',
        'https://cdn.npmmirror.com/binaries/python/' + PY_VER + '/python-' + PY_VER + '-embed-amd64.zip',
        'https://registry.npmmirror.com/-/binary/python/' + PY_VER + '/python-' + PY_VER + '-embed-amd64.zip',
        'https://www.python.org/ftp/python/' + PY_VER + '/python-' + PY_VER + '-embed-amd64.zip'
      ];
      let zip = '', lastErr = '';
      for (const u of urls) {
        try {
          const zf = path.join(tmp, 'python.zip');
          const dr = await downloadFile(u, zf);
          zip = zf; bytes = dr.bytes; usedUrl = u; break;
        } catch (e) { lastErr = String((e && e.message) || e); }
      }
      if (!zip) throw new Error('下载 Python 失败：' + lastErr);
      try { fs.rmSync(oldDir, { recursive: true, force: true }); } catch (e) {}
      await extractZip(zip, oldDir);
      if (!fs.existsSync(path.join(oldDir, 'python.exe'))) throw new Error('解压后没找到 python.exe');
      /* 嵌入式 Python：把 ._pth 里的 #import site 打开（有 pip 时可装第三方包） */
      try {
        for (const f of fs.readdirSync(oldDir)) {
          if (/_pth$/i.test(f)) {
            const pf = path.join(oldDir, f);
            let txt = fs.readFileSync(pf, 'utf8');
            if (/^#import site/m.test(txt)) { fs.writeFileSync(pf, txt.replace(/^#import site/m, 'import site'), 'utf8'); }
          }
        }
      } catch (e) {}
      runtimePromise = null;
      const rr = await quickExec(path.join(oldDir, 'python.exe'), ['-c', 'import sys;print(sys.version.split()[0])'], 8000);
      ver = String(rr.stdout || '').trim();
      return { ok: true, kind: 'python', version: ver, path: path.join(oldDir, 'python.exe'), dir: oldDir, bytes: bytes, url: usedUrl, note: '便携版 Python 3 已下载到 ' + oldDir + '（嵌入式发行版，无 pip；标准库可用）。之后 run_python 与 run_command 里的 python 会直接用它。' };
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
    }
  }

  /* ---------------- 持久 shell 会话（run_command 的 session 参数）：保留 cwd / 变量 ---------------- */
  const sessions = new Map();
  function sessionSpawn() {
    if (!shellCmd) return null;
    const env = bridgeEnv();
    const isPs = /power/i.test(shellLabel || '');
    let child;
    try {
      child = isPs
        ? cp.spawn(shellCmd.file, ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { cwd: root, env: env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        : cp.spawn(shellCmd.file, ['--norc', '--noprofile'], { cwd: root, env: env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { return null; }
    const s = { id: '', child: child, isPs: isPs, acc: '', pending: null, alive: true, openedAt: Date.now(), commands: 0 };
    const onData = function (d) {
      s.acc += d.toString('utf8');
      if (s.acc.length > 300000) s.acc = s.acc.slice(-150000);
      if (s.pending) { try { s.pending(); } catch (e) {} }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('close', function () { s.alive = false; if (s.pending) { try { s.pending(); } catch (e) {} } });
    child.on('error', function () { s.alive = false; if (s.pending) { try { s.pending(); } catch (e) {} } });
    return s;
  }
  function getSession(id) {
    id = String(id || 'default').slice(0, 40) || 'default';
    let s = sessions.get(id);
    if (s && !s.alive) { sessions.delete(id); s = null; }
    if (!s) {
      s = sessionSpawn();
      if (!s) return null;
      s.id = id;
      sessions.set(id, s);
      if (s.isPs) { try { s.child.stdin.write('[Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Console]::OutputEncoding;\n'); } catch (e) {} }
    }
    return s;
  }
  function shellSessionExec(id, cmd, timeoutSec, cwdRel) {
    const s = getSession(id);
    if (!s) return Promise.resolve({ ok: false, code: -1, stdout: '', stderr: '没有可用的 shell（--no-shell 或系统没有安装 shell）', timedOut: false, error: '没有可用的 shell' });
    const timeout = Math.max(1, Math.min(300, Number(timeoutSec) || 60));
    const sid = s.id;
    return new Promise(function (resolve) {
      let settled = false;
      const tok = 'wbt' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
      const markRe = new RegExp('__WBDONE_' + tok + '__(\\d+)__(-?\\d+)__');
      const finish = function (r) { if (settled) return; settled = true; clearTimeout(timer); s.pending = null; s.acc = ''; resolve(r); };
      const timer = setTimeout(function () {
        try { killTree(s.child); } catch (e) {}
        sessions.delete(sid);
        finish({ ok: false, code: -1, stdout: truncOut(s.acc.slice(0, MAX_OUT * 2)), stderr: '命令超时（' + Math.round(timeout) + 's），持久会话已重置（下次会自动新开一个）', timedOut: true, session: sid });
      }, timeout * 1000);
      s.acc = '';
      s.pending = function () {
        const m = markRe.exec(s.acc);
        if (!m) {
          if (!s.alive) finish({ ok: false, code: -1, stdout: truncOut(s.acc.replace(/\r\n/g, '\n')), stderr: '持久会话意外退出（可能执行了 exit）', timedOut: false, session: sid });
          return;
        }
        const body = s.acc.slice(0, m.index).replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\n+$/, '');
        const flag = Number(m[1]), ec = Number(m[2]);
        const code = flag === 0 ? 0 : (ec || 1);
        finish({ ok: code === 0, code: code, stdout: truncOut(body), stderr: '', timedOut: false, session: sid });
      };
      let prefix = '';
      if (cwdRel != null && String(cwdRel).trim() !== '') {
        try {
          const full = cwdOf(String(cwdRel));
          prefix = s.isPs ? ('Set-Location -LiteralPath ' + JSON.stringify(full).replace(/^"|"$/g, "'") + '\n') : ('cd ' + JSON.stringify(full) + '\n');
        } catch (e) { finish({ ok: false, code: -1, stdout: '', stderr: String((e && e.message) || e), timedOut: false, session: sid }); return; }
      }
      /* 结束标记：PowerShell 输出 __WBDONE_<tok>__<ok>__<ec>__；bash 用 printf 输出同样的格式 */
      const marker = s.isPs
        ? ('$__wb_ok=$?; $__wb_ec=$LASTEXITCODE; Write-Output ("__WBDONE_' + tok + '__" + $(if($__wb_ok){0}else{1}) + "__" + $(if($__wb_ec){$__wb_ec}else{0}) + "__"); $global:LASTEXITCODE=0\n')
        : ('__wb_ec=$?; printf \'\\n__WBDONE_' + tok + '__%s__%s__\\n\' "$__wb_ec" "$__wb_ec"\n');
      s.commands++;
      try { s.child.stdin.write(prefix + rewriteNestedPs(cmd) + '\n' + marker); }
      catch (e) { finish({ ok: false, code: -1, stdout: '', stderr: '写入会话失败：' + String((e && e.message) || e), timedOut: false, session: sid }); }
    });
  }

  /* ---------------- 后台任务（job_start / list / poll / wait / stop） ---------------- */
  const jobs = new Map();
  const jobDir = path.join(STATE_DIR, 'jobs');
  let jobSeq = 0;
  function jobStart(args) {
    if (!shellCmd) throw new BridgeError('命令执行已禁用，无法启动后台任务');
    const cmd = String(args.command || args.cmd || '').trim();
    if (!cmd) throw new BridgeError('缺少 command');
    const blocked = checkCommand(cmd);
    if (blocked) throw new BridgeError(blocked);
    const cwd = cwdOf(args.cwd);
    fs.mkdirSync(jobDir, { recursive: true });
    const id = 'j' + Date.now().toString(36) + (++jobSeq);
    const outFile = path.join(jobDir, id + '.out.log');
    const errFile = path.join(jobDir, id + '.err.log');
    const env = bridgeEnv();
    const argv = buildShellArgv(cmd);
    let child;
    try { child = cp.spawn(shellCmd.file, argv, { cwd: cwd, env: env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { throw new BridgeError('启动后台任务失败：' + String((e && e.message) || e)); }
    const outFd = fs.openSync(outFile, 'w');
    const errFd = fs.openSync(errFile, 'w');
    const job = {
      id: id, name: String(args.name || '').slice(0, 60) || cmd.replace(/\s+/g, ' ').slice(0, 40), command: cmd,
      cwd: cwd === root ? '' : relOf(cwd), startedAt: Date.now(), endedAt: 0, code: null, signal: '',
      running: true, child: child, outFile: outFile, errFile: errFile, outBytes: 0, errBytes: 0
    };
    jobs.set(id, job);
    child.stdout.on('data', function (d) { job.outBytes += d.length; try { fs.writeSync(outFd, d); } catch (e) {} });
    child.stderr.on('data', function (d) { job.errBytes += d.length; try { fs.writeSync(errFd, d); } catch (e) {} });
    child.on('error', function (e) {
      if (job.endedAt) return;
      job.running = false; job.code = -1; job.endedAt = Date.now();
      try { fs.writeSync(errFd, Buffer.from('\n启动失败：' + String((e && e.message) || e), 'utf8')); } catch (e2) {}
      try { fs.closeSync(outFd); } catch (e2) {}
      try { fs.closeSync(errFd); } catch (e2) {}
    });
    child.on('close', function (code, signal) {
      if (!job.endedAt) { job.running = false; job.code = code == null ? -1 : code; job.signal = signal || ''; job.endedAt = Date.now(); }
      try { fs.closeSync(outFd); } catch (e2) {}
      try { fs.closeSync(errFd); } catch (e2) {}
    });
    /* 保留最近 40 个任务记录；清理更早的日志 */
    if (jobs.size > 60) {
      const arr = Array.from(jobs.values()).sort(function (a, b) { return a.startedAt - b.startedAt; });
      while (arr.length > 40) {
        const old = arr.shift();
        if (old.running) continue;
        jobs.delete(old.id);
        try { fs.unlinkSync(old.outFile); } catch (e) {}
        try { fs.unlinkSync(old.errFile); } catch (e) {}
      }
    }
    return { ok: true, id: id, name: job.name, command: cmd, cwd: job.cwd, startedAt: job.startedAt, running: true, outFile: outFile, errFile: errFile };
  }
  function readTail(file, maxChars) {
    let st = null;
    try { st = fs.statSync(file); } catch (e) { return { text: '', total: 0 }; }
    const total = st.size;
    const take = Math.min(total, Math.max(4096, (maxChars || 5000) * 4));
    const buf = Buffer.alloc(take);
    try { const fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, take, total - take); fs.closeSync(fd); } catch (e) { return { text: '', total: total }; }
    let text = decodeBuf(buf).replace(/\r\n/g, '\n');
    if (text.length > maxChars) text = '…' + text.slice(-maxChars);
    return { text: text, total: total };
  }
  function jobView(job, tailChars) {
    tailChars = Math.max(200, Math.min(30000, Number(tailChars) || 5000));
    const o = readTail(job.outFile, tailChars);
    const e = readTail(job.errFile, Math.min(tailChars, 6000));
    return {
      ok: true, id: job.id, name: job.name, command: job.command, cwd: job.cwd, running: job.running, code: job.code, signal: job.signal || '',
      startedAt: job.startedAt, endedAt: job.endedAt, ms: (job.endedAt || Date.now()) - job.startedAt,
      stdout: o.text, stderr: e.text, outBytes: o.total, errBytes: e.total
    };
  }
  function jobFind(id) {
    const job = jobs.get(String(id || '').trim());
    if (!job) throw new BridgeError('找不到后台任务：' + id + '（用 action:list 看有哪些任务）');
    return job;
  }
  function opJobStart(args) {
    const r = jobStart(args || {});
    return { ok: true, id: r.id, name: r.name, command: r.command, cwd: r.cwd, startedAt: r.startedAt, running: true, note: '后台任务已启动；用 action:poll / wait 取输出（id: ' + r.id + '）' };
  }
  function opJobList() {
    const items = Array.from(jobs.values()).sort(function (a, b) { return b.startedAt - a.startedAt; }).map(function (j) {
      return { id: j.id, name: j.name, command: j.command, running: j.running, code: j.code, startedAt: j.startedAt, endedAt: j.endedAt, ms: (j.endedAt || Date.now()) - j.startedAt, outBytes: readSize(j.outFile) };
    });
    return { ok: true, items: items, dir: jobDir };
  }
  function readSize(f) { try { return fs.statSync(f).size; } catch (e) { return 0; } }
  function opJobPoll(args) { const job = jobFind(args.id); return jobView(job, args.tail); }
  async function opJobWait(args) {
    const job = jobFind(args.id);
    const toMs = Math.max(1, Math.min(120, Number(args.timeout) || 30)) * 1000;
    const t0 = Date.now();
    while (job.running && Date.now() - t0 < toMs) await waitMsOf(150);
    return jobView(job, args.tail);
  }
  async function opJobStop(args) {
    const job = jobFind(args.id);
    if (job.running) {
      try { killTree(job.child); } catch (e) {}
      const t0 = Date.now();
      while (job.running && Date.now() - t0 < 1600) await waitMsOf(100);
      if (job.running) { try { job.running = false; job.endedAt = Date.now(); job.code = -1; } catch (e) {} }
    }
    return jobView(job, args.tail);
  }
  function killAllJobs() {
    for (const j of jobs.values()) { if (j.running) { try { killTree(j.child); } catch (e) {} } }
  }

  /* ---------------- 快照差异（unified diff） ---------------- */
  function splitLines(text) { return String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n'); }
  function isBinBuf(buf) { const n = Math.min(buf.length, 4096); for (let i = 0; i < n; i++) if (buf[i] === 0) return true; return false; }
  function lineOps(a, b) {
    const n = a.length, m = b.length;
    let s = 0; while (s < n && s < m && a[s] === b[s]) s++;
    let e = 0; while (e < n - s && e < m - s && a[n - 1 - e] === b[m - 1 - e]) e++;
    const A = a.slice(s, n - e), B = b.slice(s, m - e);
    const ops = [];
    for (let i = 0; i < s; i++) ops.push([' ', a[i]]);
    if (A.length * B.length <= 2000000) {
      const W = B.length + 1;
      const dp = new Uint32Array((A.length + 1) * W);
      for (let i = A.length - 1; i >= 0; i--) {
        for (let j = B.length - 1; j >= 0; j--) {
          dp[i * W + j] = A[i] === B[j] ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
        }
      }
      let i = 0, j = 0;
      while (i < A.length && j < B.length) {
        if (A[i] === B[j]) { ops.push([' ', A[i]]); i++; j++; }
        else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { ops.push(['-', A[i]]); i++; }
        else { ops.push(['+', B[j]]); j++; }
      }
      while (i < A.length) ops.push(['-', A[i++]]);
      while (j < B.length) ops.push(['+', B[j++]]);
    } else {
      for (const l of A) ops.push(['-', l]);
      for (const l of B) ops.push(['+', l]);
    }
    for (let i = n - e; i < n; i++) ops.push([' ', a[i]]);
    return ops;
  }
  function unifiedDiff(aText, bText, ctxLines) {
    const a = splitLines(aText), b = splitLines(bText);
    const ops = lineOps(a, b);
    const ctx = ctxLines == null ? 3 : ctxLines;
    const keep = new Array(ops.length).fill(false);
    ops.forEach(function (o, i) {
      if (o[0] !== ' ') { for (let k = Math.max(0, i - ctx); k <= Math.min(ops.length - 1, i + ctx); k++) keep[k] = true; }
    });
    const aPos = new Array(ops.length), bPos = new Array(ops.length);
    let al = 1, bl = 1;
    ops.forEach(function (o, idx) { aPos[idx] = al; bPos[idx] = bl; if (o[0] === ' ') { al++; bl++; } else if (o[0] === '-') al++; else bl++; });
    let out = '', add = 0, del = 0, idx = 0;
    while (idx < ops.length) {
      if (!keep[idx]) { idx++; continue; }
      const start = idx;
      while (idx < ops.length && keep[idx]) idx++;
      const seg = ops.slice(start, idx);
      const aCount = seg.filter(function (x) { return x[0] !== '+'; }).length;
      const bCount = seg.filter(function (x) { return x[0] !== '-'; }).length;
      out += '@@ -' + aPos[start] + ',' + aCount + ' +' + bPos[start] + ',' + bCount + ' @@\n';
      seg.forEach(function (o) { out += o[0] + o[1] + '\n'; if (o[0] === '+') add++; else if (o[0] === '-') del++; });
    }
    return { text: out, add: add, del: del };
  }
  function snapFilesMap(m) {
    const map = new Map();
    for (const f of m.files) {
      if (f.dir) continue;
      map.set(f.path, { exists: !!f.existed, skipped: !!f.skipped || (f.existed && f.blob == null), blob: f.blob, size: f.size || 0 });
    }
    return map;
  }
  function wsFilesMap() {
    const acc = [], state = { bytes: 0, truncated: false };
    snapWalk(root, '', acc, state);
    const map = new Map();
    for (const f of acc) { if (f.dir) continue; map.set(f.path, { exists: true, size: f.size, src: f.src || '', skipped: !!f.skipped || !f.src }); }
    return map;
  }
  function readSnapBlob(m, f) {
    try { return fs.readFileSync(path.join(snapDir, m.id, 'blobs', String(f.blob))); } catch (e) { return null; }
  }
  function opSnapDiff(args) {
    args = args || {};
    const list = snapListRaw();
    if (!list.length) throw new BridgeError('还没有任何快照，没法比较差异（写 / 改文件 / 跑命令前会自动存快照，也可以先调 snapshot_workspace）');
    const idA = String(args.id || '').trim() || list[0].id;
    const mA = list.filter(function (x) { return x.id === idA; })[0];
    if (!mA) throw new BridgeError('找不到快照：' + idA);
    let mB = null;
    if (args.id_b) { mB = list.filter(function (x) { return x.id === String(args.id_b).trim(); })[0]; if (!mB) throw new BridgeError('找不到快照：' + args.id_b); }
    const oldMap = snapFilesMap(mA);
    const newMap = mB ? snapFilesMap(mB) : wsFilesMap();
    const paths = Array.from(new Set(Array.from(oldMap.keys()).concat(Array.from(newMap.keys())))).sort();
    const files = []; let diffAll = ''; let truncated = false; let total = 0; let totalAdd = 0, totalDel = 0;
    for (const p of paths) {
      const was = oldMap.get(p), now = newMap.get(p);
      const wasExists = !!(was && was.exists);
      const nowExists = !!(now && now.exists);
      let oldBuf = null, newBuf = null;
      if (wasExists && was && !was.skipped) oldBuf = readSnapBlob(mA, was);
      if (nowExists && now) {
        if (mB) { if (!now.skipped) newBuf = readSnapBlob(mB, now); }
        else if (!now.skipped && now.src) { try { const stt = fs.statSync(now.src); if (stt.size <= SNAP_FILE_MAX) newBuf = fs.readFileSync(now.src); } catch (e) {} }
      }
      let status = 'same';
      if (!wasExists && nowExists) status = 'added';
      else if (wasExists && !nowExists) status = 'removed';
      else if (wasExists && nowExists) {
        if (oldBuf && newBuf) status = oldBuf.equals(newBuf) ? 'same' : 'changed';
        else if (!oldBuf && !newBuf) status = (was.size === now.size) ? 'same' : 'changed';
        else status = 'changed';
      }
      if (status === 'same') continue;
      total++;
      const info = { path: p, status: status, add: 0, del: 0, binary: false, note: '' };
      if (status === 'changed' && oldBuf && newBuf && (isBinBuf(oldBuf) || isBinBuf(newBuf))) {
        info.binary = true; info.note = '二进制文件（' + oldBuf.length + ' → ' + newBuf.length + ' 字节）';
      } else if ((oldBuf != null || newBuf != null)) {
        const oldT = oldBuf ? oldBuf.toString('utf8') : '';
        const newT = newBuf ? newBuf.toString('utf8') : '';
        if (oldT.length > 240000 || newT.length > 240000) { info.note = '文件过大，未逐行比较'; }
        else {
          const d = unifiedDiff(oldT, newT, 3);
          info.add = d.add; info.del = d.del; totalAdd += d.add; totalDel += d.del;
          if (d.text) {
            const piece = '--- a/' + p + '\n+++ b/' + p + '\n' + d.text;
            if (diffAll.length + piece.length <= 28000) diffAll += piece; else truncated = true;
          }
        }
      } else { info.note = '文件过大或未纳入快照内容，无法逐行比较'; }
      if (files.length < 150) files.push(info);
    }
    return {
      ok: true, base: { id: mA.id, label: mA.label || '', t: mA.t, kind: mA.kind || '' },
      target: mB ? { id: mB.id, label: mB.label || '', t: mB.t } : null,
      total: total, add: totalAdd, del: totalDel, files: files, diff: diffAll, truncated: truncated,
      baseMap: oldMap.size, targetMap: newMap.size
    };
  }

  /* ---------------- 真实浏览器验证（Electron 隐藏 BrowserWindow） ---------------- */
  function pageSummaryFn() {
    function isHidden(el) {
      var n = el;
      while (n && n.nodeType === 1) {
        try {
          var st = getComputedStyle(n);
          if (st && (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse' || Number(st.opacity) === 0)) return true;
        } catch (e) {}
        if (n === document.body || n === document.documentElement) break;
        n = n.parentElement;
      }
      return false;
    }
    var out = { title: document.title || '', ready: document.readyState, url: location.href, text: '', counts: {}, canvas: null, webgl: null, loading: [] };
    try { out.text = (((document.body && document.body.innerText) || '') + '').replace(/\s+/g, ' ').trim().slice(0, 700); } catch (e) {}
    try {
      var broken = 0, imgs = document.querySelectorAll('img');
      for (var i = 0; i < imgs.length; i++) { if (imgs[i].complete && imgs[i].naturalWidth === 0 && imgs[i].getAttribute('src')) broken++; }
      out.counts = {
        el: document.querySelectorAll('*').length,
        buttons: document.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"]').length,
        canvas: document.querySelectorAll('canvas').length, img: imgs.length, brokenImg: broken,
        script: document.querySelectorAll('script').length, iframe: document.querySelectorAll('iframe').length
      };
      var cv = document.querySelector('canvas');
      if (cv) { var rc = cv.getBoundingClientRect(); out.canvas = { w: cv.width, h: cv.height, clientW: Math.round(rc.width), clientH: Math.round(rc.height) }; }
      try { var tc = document.createElement('canvas'); out.webgl = !!(tc.getContext('webgl') || tc.getContext('experimental-webgl')); } catch (e2) { out.webgl = false; }
      var ls = document.querySelectorAll('[id*="loading" i], [class*="loading" i]');
      for (var k = 0; k < ls.length && out.loading.length < 4; k++) {
        if (isHidden(ls[k])) continue;
        out.loading.push('<' + ls[k].tagName.toLowerCase() + (ls[k].id ? '#' + ls[k].id : '') + '> 仍可见');
      }
    } catch (e3) {}
    return out;
  }
  let browserChain = Promise.resolve();
  function opBrowserCheck(args) {
    if (!electron || !electron.BrowserWindow) {
      return Promise.resolve({ ok: false, noElectron: true, error: 'browser 工具需要桌面端（Electron 隐藏窗口）内置桥接；网页版 / Python 桥接请用 check_page（内置 iframe 渲染）做检查。' });
    }
    const run = function () { return browserCheckRun(args || {}); };
    const p = browserChain.then(run, run);
    browserChain = p.then(function () {}, function () {});
    return p;
  }
  async function browserCheckRun(args) {
    const waitMs = Math.max(200, Math.min(15000, Number(args.wait_ms) || 2500));
    const width = Math.max(360, Math.min(1920, Number(args.width) || 1280));
    const height = Math.max(300, Math.min(1200, Number(args.height) || 800));
    const logs = [], errors = [], failedReqs = [];
    let loadedPath = '', target = '';
    if (args.url) {
      target = String(args.url).trim();
      if (!/^https?:\/\//i.test(target) && !/^file:\/\//i.test(target)) return { ok: false, error: 'url 只支持 http(s):// 或 file://；检查工作区里的页面请用 path' };
    } else if (args.path) {
      const rel = String(args.path).replace(/\\/g, '/').replace(/^\.?\//, '');
      const full = safePath(rel, true);
      let stt = null; try { stt = fs.statSync(full); } catch (e) { stt = null; }
      if (!stt || !stt.isFile()) return { ok: false, error: '不是文件：' + rel };
      loadedPath = relOf(full);
      /* 经桥接自己的 /site/ 路由加载：同源 http，页面里的相对路径 JS / CSS / 图片 / fetch / 动态脚本 / module 全部按真实浏览器工作 */
      target = 'http://127.0.0.1:' + port + '/site/' + loadedPath.split('/').map(encodeURIComponent).join('/');
    } else return { ok: false, error: '需要 path（工作区里的 .html 页面）或 url' };

    let win = null;
    const t0 = Date.now();
    try {
      const part = 'wbchk-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      win = new electron.BrowserWindow({
        show: false, width: width, height: height, backgroundColor: '#ffffff',
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, partition: part }
      });
      const wc = win.webContents;
      try { wc.setAudioMuted(true); } catch (e) {}
      const lvMap = { 0: 'debug', 1: 'info', 2: 'warn', 3: 'error' };
      const sitePrefix = 'http://127.0.0.1:' + port + '/site/';
      function shortSrc(src) {
        const s = String(src || '');
        if (!s) return '';
        if (s.indexOf(sitePrefix) === 0) { try { return decodeURIComponent(s.slice(sitePrefix.length)).split('?')[0]; } catch (e) { return s.slice(sitePrefix.length); } }
        return s.replace(/^.*[\\/]/, '').slice(0, 90);
      }
      wc.on('console-message', function (a, b, c, d, e2) {
        let level = '', msg = '', line = 0, src = '';
        if (a && typeof a === 'object' && a.message != null) { level = String(a.level || ''); msg = String(a.message || ''); line = Number(a.lineNumber) || 0; src = String(a.sourceId || ''); }
        else { level = lvMap[b] || String(b); msg = String(c || ''); line = Number(d) || 0; src = String(e2 || ''); }
        if (level === 'warning') level = 'warn';
        if (/^Electron Security Warning/i.test(msg)) return;   /* Electron 自带的 CSP 提示，不是页面问题 */
        if (level !== 'error' && level !== 'warn' && level !== 'info' && level !== 'debug') level = String(level || 'info');
        const ss = shortSrc(src);
        if (logs.length < 200) logs.push({ level: level, text: msg.slice(0, 900), src: ss, line: line });
        if (level === 'error' && errors.length < 40) errors.push(msg.slice(0, 500) + '  [' + (ss ? ss + ':' + line : 'console') + ']');
      });
      try {
        wc.session.webRequest.onErrorOccurred(function (details) {
          try {
            const u = String((details && details.url) || '');
            const err = String((details && details.error) || '');
            if (!u || /^(devtools|chrome-extension|data|blob):/i.test(u)) return;
            if (err === 'net::ERR_ABORTED') return;
            if (failedReqs.length < 30) failedReqs.push({ url: u.slice(0, 220), error: err });
          } catch (e) {}
        });
        /* 404 / 500 这类是「请求成功但状态码报错」，不会进 onErrorOccurred；补一个 onCompleted 抓 statusCode >= 400 */
        wc.session.webRequest.onCompleted(function (details) {
          try {
            const u = String((details && details.url) || '');
            const sc = Number(details && details.statusCode) || 0;
            if (!u || sc < 400 || /^(devtools|chrome-extension|data|blob):/i.test(u)) return;
            if (failedReqs.length < 30) failedReqs.push({ url: u.slice(0, 220), error: 'HTTP ' + sc });
          } catch (e) {}
        });
      } catch (e) {}
      let mainFail = '';
      wc.on('did-fail-load', function (ev, code, desc, url, isMain) {
        if (isMain === false) return;
        if (String(desc || '') === 'ERR_ABORTED') return;
        mainFail = '主页面加载失败：' + desc + '（' + code + '）' + (url ? ' @ ' + String(url).slice(0, 160) : '');
      });
      wc.on('render-process-gone', function (ev, details) { mainFail = '渲染进程崩溃：' + String((details && details.reason) || ''); });
      wc.on('unresponsive', function () { errors.push('页面无响应（unresponsive）'); });

      const loaded = new Promise(function (resolve) {
        let done = false;
        const fin = function (why) { if (done) return; done = true; resolve(why); };
        wc.once('did-finish-load', function () { fin('load'); });
        wc.once('did-fail-load', function () { setTimeout(function () { fin('fail'); }, 80); });
        setTimeout(function () { fin('timeout'); }, Math.min(26000, waitMs + 13000));
      });
      win.loadURL(target).catch(function () {});
      const how = await loaded;
      if (how === 'load' && !mainFail) await waitMsOf(waitMs); else await waitMsOf(Math.min(600, waitMs));

      let evalOut = null;
      if (args.eval != null && String(args.eval).trim() !== '') {
        const ev = String(args.eval);
        const script = '(async function(){ try { var v = window.eval(' + JSON.stringify(ev) + '); if (v && typeof v.then === "function") v = await v; var out; if (v === undefined) out = "undefined"; else { try { var j = JSON.stringify(v); out = (j === undefined) ? String(v) : JSON.parse(j); } catch (e1) { out = String(v); } } return JSON.stringify({ ok: true, value: out }); } catch (e) { return JSON.stringify({ ok: false, error: String((e && e.stack) || e) }); } })()';
        try {
          const raw = await wc.executeJavaScript(script, true);
          try { evalOut = JSON.parse(raw || 'null'); } catch (e) { evalOut = { ok: true, value: String(raw) }; }
        } catch (e) { evalOut = { ok: false, error: String((e && e.message) || e) }; }
        await waitMsOf(150);
      }

      let snap = null;
      try { snap = await wc.executeJavaScript('(' + pageSummaryFn.toString() + ')()', true); } catch (e) { snap = null; }

      let shotRel = '';
      const wantShot = args.screenshot === true || (args.screenshot == null && !!loadedPath);
      if (wantShot) {
        try {
          const img = await wc.capturePage();
          const png = img.toPNG();
          if (png && png.length) {
            const dirFull = path.join(root, SHOT_DIR_REL);
            fs.mkdirSync(dirFull, { recursive: true });
            const d0 = new Date();
            const p2 = function (x) { return String(x).padStart(2, '0'); };
            const stamp = d0.getFullYear() + p2(d0.getMonth() + 1) + p2(d0.getDate()) + '-' + p2(d0.getHours()) + p2(d0.getMinutes()) + p2(d0.getSeconds());
            let name = (typeof args.screenshot === 'string' && args.screenshot.trim()) ? String(args.screenshot).trim().replace(/[\\/:*?"<>|\s]+/g, '_') : ('browser-' + stamp + '.png');
            if (!/\.png$/i.test(name)) name += '.png';
            fs.writeFileSync(path.join(dirFull, name), png);
            shotRel = SHOT_DIR_REL + '/' + name;
          }
        } catch (e) {}
      }

      const hasProblem = !!(mainFail || errors.length || failedReqs.length);
      return {
        ok: !hasProblem, failed: hasProblem, how: how, mainFail: mainFail,
        path: loadedPath, url: target, title: (snap && snap.title) || '', ready: (snap && snap.ready) || '',
        text: (snap && snap.text) || '', counts: (snap && snap.counts) || null, canvas: (snap && snap.canvas) || null,
        webgl: snap ? snap.webgl : null, loading: (snap && snap.loading) || [],
        logs: logs, errors: errors, failedRequests: failedReqs, evalResult: evalOut, shot: shotRel,
        width: width, height: height, loadMs: Date.now() - t0
      };
    } catch (e) {
      return { ok: false, error: '浏览器检查失败：' + String((e && e.message) || e), logs: logs, errors: errors, failedRequests: failedReqs };
    } finally {
      try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) {}
    }
  }

  /* ---------------- 剪贴板 / 整屏截图（Electron） ---------------- */
  async function opClip(args) {
    if (!electron || !electron.clipboard) return { ok: false, error: '剪贴板工具需要桌面端内置桥接（Electron）' };
    const action = String((args && args.action) || 'get').toLowerCase();
    try {
      /* 0.28：Electron 45 起 clipboard.readText / writeText 返回 Promise，这里统一 await（老版本返回字符串也能用） */
      if (action === 'set' || action === 'write' || action === 'copy') {
        const text = String(args.text == null ? '' : args.text);
        if (text.length > 200000) throw new BridgeError('剪贴板文本过长（超过 20 万字符）');
        await Promise.resolve(electron.clipboard.writeText(text));
        return { ok: true, action: 'set', bytes: Buffer.byteLength(text, 'utf8') };
      }
      let t = await Promise.resolve(electron.clipboard.readText());
      t = t == null ? '' : String(t);
      return { ok: true, action: 'get', text: t.length > 20000 ? t.slice(0, 20000) + '…（已截断）' : t, length: t.length };
    } catch (e) { return { ok: false, error: '剪贴板操作失败：' + String((e && e.message) || e) }; }
  }
  async function opScreenShot(args) {
    if (!electron || !electron.desktopCapturer) return { ok: false, error: '整屏截图需要桌面端内置桥接（Electron）' };
    args = args || {};
    const sources = await electron.desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 1600, height: 900 }, fetchWindowIcons: false });
    if (!sources || !sources.length) return { ok: false, error: '没有拿到屏幕画面（系统可能拒绝了屏幕捕获）' };
    const want = String(args.source || 'screen').toLowerCase();
    let src = sources.filter(function (x) { return /^screen/i.test(x.id); })[0] || sources[0];
    if (want && want !== 'screen' && want !== 'all') {
      const hit = sources.filter(function (x) { return x.name && x.name.toLowerCase().indexOf(want) >= 0; })[0];
      if (hit) src = hit;
    }
    const png = src.thumbnail.toPNG();
    const dirFull = path.join(root, SHOT_DIR_REL);
    fs.mkdirSync(dirFull, { recursive: true });
    const d0 = new Date();
    const p2 = function (x) { return String(x).padStart(2, '0'); };
    const stamp = d0.getFullYear() + p2(d0.getMonth() + 1) + p2(d0.getDate()) + '-' + p2(d0.getHours()) + p2(d0.getMinutes()) + p2(d0.getSeconds());
    let name = (args.name && String(args.name).trim()) ? String(args.name).trim().replace(/[\\/:*?"<>|\s]+/g, '_') : ('screen-' + stamp + '.png');
    if (!/\.png$/i.test(name)) name += '.png';
    fs.writeFileSync(path.join(dirFull, name), png);
    const size = src.thumbnail.getSize();
    return {
      ok: true, path: SHOT_DIR_REL + '/' + name, source: src.name || '', width: size.width, height: size.height,
      sources: sources.slice(0, 16).map(function (x) { return { id: x.id.slice(0, 48), name: x.name || '' }; })
    };
  }

  /* ---------------- PDF 文本抽取（尽力而为；纯 JS，不联网） ---------------- */
  function extractPdfText(buf) {
    const raw = buf.toString('latin1');
    const notes = [];
    const streams = [];
    const reStream = /stream\r?\n/g;
    let m;
    while ((m = reStream.exec(raw))) {
      const dataStart = m.index + m[0].length;
      const end = raw.indexOf('endstream', dataStart);
      if (end < 0) break;
      const dict = raw.slice(Math.max(0, m.index - 700), m.index);
      let data = buf.slice(dataStart, end);
      if (data.length && data[data.length - 1] === 0x0a) data = data.slice(0, -1);
      if (data.length && data[data.length - 1] === 0x0d) data = data.slice(0, -1);
      let decoded = null;
      if (/\/FlateDecode/.test(dict)) {
        try { decoded = zlib.inflateSync(data); } catch (e) { try { decoded = zlib.inflateRawSync(data); } catch (e2) { try { decoded = zlib.unzipSync(data); } catch (e3) {} } }
      } else if (!/\/DCTDecode|\/JPXDecode|\/CCITTFaxDecode|\/JBIG2Decode|\/ASCII85Decode|\/ASCIIHexDecode|\/LZWDecode|\/RunLengthDecode/.test(dict)) {
        decoded = data;
      }
      streams.push({ dict: dict, text: decoded ? decoded.toString('latin1') : null });
      reStream.lastIndex = end + 9;
    }
    const cmap = Object.create(null);
    let twoByte = 0, oneByte = 0;
    function hexToUni(hex) {
      const h = String(hex || '').replace(/\s+/g, '');
      if (h.length <= 2) return String.fromCharCode(parseInt(h || '0', 16));
      let out = '';
      for (let i = 0; i + 4 <= h.length; i += 4) out += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
      if (h.length % 4 === 2) out += String.fromCharCode(parseInt(h.slice(-2), 16));
      return out;
    }
    for (const st of streams) {
      const t = st.text || '';
      if (!t || (t.indexOf('beginbfchar') < 0 && t.indexOf('beginbfrange') < 0)) continue;
      let mm;
      const reChar = /beginbfchar([\s\S]*?)endbfchar/g;
      while ((mm = reChar.exec(t))) {
        const rePair = /<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>/g;
        let pp;
        while ((pp = rePair.exec(mm[1]))) {
          const k = pp[1].replace(/\s+/g, '').toUpperCase();
          if (!k) continue;
          cmap[k] = hexToUni(pp[2]);
          if (k.length === 4) twoByte++; else if (k.length === 2) oneByte++;
        }
      }
      const reRange = /beginbfrange([\s\S]*?)endbfrange/g;
      while ((mm = reRange.exec(t))) {
        const reLine = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g;
        let ll;
        while ((ll = reLine.exec(mm[1]))) {
          const w = ll[1].length;
          const lo = parseInt(ll[1], 16), hi = parseInt(ll[2], 16);
          if (!isFinite(lo) || !isFinite(hi) || hi < lo || hi - lo > 65535) continue;
          if (ll[3]) {
            const base = ll[3];
            const tailLen = Math.min(4, base.length);
            const head = base.slice(0, base.length - tailLen);
            const tailHex = base.slice(base.length - tailLen);
            const tail = parseInt(tailHex, 16);
            for (let c = lo; c <= hi && c - lo < 4096; c++) {
              const key = c.toString(16).toUpperCase().padStart(w, '0');
              const dst = head + ((tail + (c - lo)) & ((1 << (tailLen * 4)) - 1)).toString(16).toUpperCase().padStart(tailLen, '0');
              cmap[key] = hexToUni(dst);
              if (w === 4) twoByte++; else if (w === 2) oneByte++;
            }
          } else if (ll[4]) {
            const items = ll[4].match(/<[0-9A-Fa-f]+>/g) || [];
            for (let i = 0; i < items.length && lo + i <= hi; i++) {
              const key = (lo + i).toString(16).toUpperCase().padStart(w, '0');
              cmap[key] = hexToUni(items[i].slice(1, -1));
              if (w === 4) twoByte++; else if (w === 2) oneByte++;
            }
          }
        }
      }
    }
    const unit = twoByte >= oneByte ? 2 : 1;
    function decodeHexStr(hex) {
      let h = String(hex || '').replace(/\s+/g, '');
      if (h.length % 2) h += '0';
      let out = '';
      if (unit === 2) {
        for (let i = 0; i + 4 <= h.length; i += 4) {
          const key = h.slice(i, i + 4).toUpperCase();
          out += (cmap[key] != null) ? cmap[key] : '\uFFFD';
        }
      } else {
        for (let i = 0; i + 2 <= h.length; i += 2) {
          const key = h.slice(i, i + 2).toUpperCase();
          out += (cmap[key] != null) ? cmap[key] : String.fromCharCode(parseInt(key, 16));
        }
      }
      return out;
    }
    function unescapeLit(s) {
      let out = '', i = 0;
      while (i < s.length) {
        const ch = s[i];
        if (ch !== '\\') { out += ch; i++; continue; }
        const nx = s[i + 1];
        if (nx === undefined) break;
        if (nx === 'n') { out += '\n'; i += 2; }
        else if (nx === 'r') { out += '\r'; i += 2; }
        else if (nx === 't') { out += '\t'; i += 2; }
        else if (nx === 'b') { out += '\b'; i += 2; }
        else if (nx === 'f') { out += '\f'; i += 2; }
        else if (nx === '(' || nx === ')' || nx === '\\') { out += nx; i += 2; }
        else if (nx >= '0' && nx <= '7') {
          let oct = nx; i += 2;
          while (oct.length < 3 && s[i] >= '0' && s[i] <= '7') { oct += s[i]; i++; }
          out += String.fromCharCode(parseInt(oct, 8));
        } else if (nx === '\r' || nx === '\n') { i += (nx === '\r' && s[i + 2] === '\n') ? 3 : 2; }
        else { out += nx; i += 2; }
      }
      return out;
    }
    function decodeLit(lit) {
      const bytes = unescapeLit(lit);
      if (unit === 2 && Object.keys(cmap).length && bytes.length) {
        let hex = '';
        for (let i = 0; i < bytes.length; i++) hex += (bytes.charCodeAt(i) & 255).toString(16).padStart(2, '0');
        const dec = decodeHexStr(hex);
        if (dec && dec.indexOf('\uFFFD') < 0) return dec;
        /* CMap 解不出来（比如单字节 ASCII 字符串混在 CID 字体页面里）→ 能打印就按原字节显示 */
        if (/^[\x20-\x7e]+$/.test(bytes)) return bytes;
        return dec || bytes;
      }
      let out = '';
      for (let i = 0; i < bytes.length; i++) {
        const code = bytes.charCodeAt(i) & 255;
        const key = code.toString(16).toUpperCase().padStart(2, '0');
        out += (cmap[key] != null) ? cmap[key] : bytes[i];
      }
      return out;
    }
    function extractFromContent(t) {
      let out = '', i = 0, len = t.length, pending = [];
      while (i < len) {
        const ch = t[i];
        if (ch === '(') {
          let depth = 1, j = i + 1, s = '';
          while (j < len && depth > 0) {
            const c = t[j];
            if (c === '\\') { s += c + (t[j + 1] || ''); j += 2; continue; }
            if (c === '(') { depth++; s += c; j++; continue; }
            if (c === ')') { depth--; if (depth === 0) { j++; break; } s += c; j++; continue; }
            s += c; j++;
          }
          pending.push(decodeLit(s));
          i = j; continue;
        }
        if (ch === '<' && t[i + 1] !== '<') {
          const j2 = t.indexOf('>', i + 1);
          if (j2 < 0) break;
          const hx = t.slice(i + 1, j2);
          if (/^[0-9A-Fa-f\s]*$/.test(hx)) pending.push(decodeHexStr(hx));
          i = j2 + 1; continue;
        }
        if (ch === '<' && t[i + 1] === '<') { const j2 = t.indexOf('>>', i + 2); i = j2 < 0 ? len : j2 + 2; continue; }
        if (ch === '[' || ch === ']') { i++; continue; }
        if (/[A-Za-z'"*]/.test(ch)) {
          let j = i, op = '';
          while (j < len && /[A-Za-z0-9*'"]/.test(t[j])) { op += t[j]; j++; }
          if (op === 'Tj' || op === 'TJ' || op === "'" || op === '"') {
            if (pending.length) out += pending.join('');
            if (op === "'" || op === '"') out += '\n';
            pending = [];
          } else if (op === 'Td' || op === 'TD' || op === 'T*' || op === 'ET') {
            if (pending.length) { out += pending.join(''); pending = []; }
            if (out && out[out.length - 1] !== '\n') out += '\n';
          }
          i = j; continue;
        }
        i++;
      }
      if (pending.length) out += pending.join('');
      return out;
    }
    let out = '';
    for (const st of streams) {
      const t = st.text;
      if (!t) continue;
      if (t.indexOf('BT') < 0) continue;
      if (t.indexOf('Tj') < 0 && t.indexOf('TJ') < 0) continue;
      try { out += extractFromContent(t); } catch (e) {}
    }
    out = out.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\u0000/g, '').trim();
    if (!out) notes.push('没能从这份 PDF 里抽取到文本（可能是扫描件 / 图片型 PDF、加密 PDF，或字体没有 ToUnicode 映射）。');
    else if (/\uFFFD/.test(out)) notes.push('部分字符的字体缺少 ToUnicode 映射，可能显示为 \uFFFD；复杂排版 / 表格可能错位。');
    let textOut = out;
    if (textOut.length > 26000) textOut = textOut.slice(0, 26000) + '\n…（过长已截断）';
    const pages = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length;
    return { ok: true, text: textOut, chars: out.length, pages: pages, cmapSize: Object.keys(cmap).length, streams: streams.length, notes: notes };
  }
  function opReadPdf(args) {
    const rel = String((args && args.path) || '').trim();
    if (!rel) throw new BridgeError('缺少 path');
    const full = safePath(rel, true);
    let st = null; try { st = fs.statSync(full); } catch (e) { st = null; }
    if (!st || !st.isFile()) throw new BridgeError('不是文件：' + rel);
    if (st.size > 40 * 1024 * 1024) throw new BridgeError('PDF 过大（' + Math.round(st.size / 1048576) + 'MB，超过 40MB 上限）');
    const buf = fs.readFileSync(full);
    if (buf.slice(0, 5).toString('latin1') !== '%PDF-') return { ok: false, error: '不是 PDF 文件（文件头不是 %PDF-）：' + rel };
    const r = extractPdfText(buf);
    return Object.assign({ path: relOf(full), bytes: st.size }, r);
  }

  const OPS = {
    '/fs/list': opList, '/fs/read': opRead, '/fs/write': opWrite, '/fs/edit': opEdit,
    '/fs/delete': opDelete, '/fs/move': opMove, '/fs/search': opFsSearch,
    '/exec': opExec, '/fetch': opFetch, '/search': opSearch,
    '/snap/list': opSnapList, '/snap/create': opSnapCreate, '/snap/restore': opSnapRestore, '/snap/delete': opSnapDelete,
    '/mcp/start': opMcpStart, '/mcp/rpc': opMcpRpc, '/mcp/call': opMcpCall, '/mcp/stop': opMcpStop, '/mcp/status': opMcpStatus,
    /* 0.28：补上 env-report 缺口 */
    '/runtime': opRuntime, '/runtime/install': opRuntimeInstall, '/run/node': opRunNode, '/run/python': opRunPython,
    '/job/start': opJobStart, '/job/list': opJobList, '/job/poll': opJobPoll, '/job/wait': opJobWait, '/job/stop': opJobStop,
    '/snap/diff': opSnapDiff, '/browser/check': opBrowserCheck, '/clip': opClip, '/screen/shot': opScreenShot, '/pdf/text': opReadPdf
  };

  /* ---------------- HTTP 服务 ---------------- */
  function originOf(req) {
    const o = req.headers.origin;
    if (o === undefined) return null;
    if (o === 'null') return 'null';
    if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(o)) return o;
    return '';
  }
  function originOk(req) { const o = originOf(req); return o === null || o !== ''; }
  function cors(req, res) {
    const o = originOf(req);
    if (o) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Goog-Api-Key, Anthropic-Version, Anthropic-Dangerous-Direct-Browser-Access');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  function sendJson(req, res, obj, status, close) {
    const raw = Buffer.from(JSON.stringify(obj), 'utf8');
    res.statusCode = status || 200;
    cors(req, res);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', String(raw.length));
    res.setHeader('Cache-Control', 'no-store');
    if (close) { res.setHeader('Connection', 'close'); }
    res.end(raw);
  }
  function rejectOrigin(req, res, drain, body) {
    if (drain) { try { const n = Math.min(body ? body.length : 0, 8 * 1024 * 1024); if (n) { /* body 已读完 */ } } catch (e) {} }
    res.setHeader('Connection', 'close');
    sendJson(req, res, { ok: false, error: 'Origin 不被允许：本地桥接只接受 file:// 或本机 127.0.0.1 / localhost 页面' }, 403, true);
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let len = 0;
      req.on('data', (c) => { len += c.length; if (len > 8 * 1024 * 1024) { req.destroy(); reject(new BridgeError('请求体过大')); return; } chunks.push(c); });
      req.on('end', () => {
        if (!len) return resolve({});
        try {
          const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          resolve(o && typeof o === 'object' && !Array.isArray(o) ? o : {});
        } catch (e) { reject(new BridgeError('请求体不是合法 JSON')); }
      });
      req.on('error', (e) => reject(e));
    });
  }

  server = http.createServer(async (req, res) => {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch (e) { res.statusCode = 400; res.end(); return; }
    const p = u.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'OPTIONS') {
      if (!originOk(req)) { res.statusCode = 403; res.setHeader('Content-Length', '0'); res.setHeader('Connection', 'close'); res.end(); return; }
      res.statusCode = 204; cors(req, res); res.setHeader('Content-Length', '0'); res.end(); return;
    }
    if (!originOk(req)) {
      // 排空请求体再拒绝，避免 keep-alive 连接错位
      try { await readBody(req); } catch (e) {}
      return rejectOrigin(req, res, true);
    }
    if (req.method === 'GET') {
      if (p === '/health' || p === '/') {
        return sendJson(req, res, {
          ok: true, name: 'wb-agent-bridge', version: VERSION, root, desktop: true,
          platform: process.platform === 'win32' ? 'Windows' : (process.platform === 'darwin' ? 'Darwin' : 'Linux'),
          release: os.release(), shell: shellLabel || 'none', shellEnabled: !!shellCmd,
          execGuard: true, audit: auditRing.length,
          snapshot: true, snapDir: snapDir, snapCount: snapListRaw().length,
          mcp: true, mcpCount: mcpServers.size,
          browser: !!(electron && electron.BrowserWindow), clipboard: !!(electron && electron.clipboard), screen: !!(electron && electron.desktopCapturer),
          jobs: jobs.size, sessions: sessions.size,
          embedded: true, time: Math.floor(Date.now() / 1000)
        });
      }
      if (p === '/audit') {
        let lim = parseInt(u.searchParams.get('limit') || '100', 10) || 100;
        lim = Math.max(1, Math.min(AUDIT_MAX, lim));
        return sendJson(req, res, { ok: true, items: auditRing.slice(-lim), file: auditFile || '', total: auditRing.length });
      }
      /* 0.28：把工作区文件以 http://127.0.0.1:<port>/site/<相对路径> 提供出来（真实浏览器工具 / 同源预览用；相对路径 JS/CSS/fetch 全部按真实站点解析） */
      if (p.indexOf('/site/') === 0) {
        try {
          const rawRel = decodeURIComponent(p.slice('/site/'.length));
          let full = safePath(rawRel, true);
          let stt = fs.statSync(full);
          if (stt.isDirectory()) { full = path.join(full, 'index.html'); stt = fs.statSync(full); }
          if (!stt.isFile()) throw new Error('not a file');
          const ext = path.extname(full).toLowerCase();
          res.statusCode = 200; cors(req, res);
          res.setHeader('Content-Type', SITE_MIME[ext] || 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Content-Length', String(stt.size));
          fs.createReadStream(full).pipe(res);
        } catch (e) { res.statusCode = 404; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end('404 not found'); }
        return;
      }
      if (p === '/fs/download') {
        try {
          const rel = u.searchParams.get('path') || '';
          const full = safePath(rel, true);
          if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new BridgeError('不是文件：' + rel);
          const stat = fs.statSync(full);
          res.statusCode = 200; cors(req, res);
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(path.basename(full)));
          res.setHeader('Content-Length', String(stat.size));
          fs.createReadStream(full).pipe(res);
        } catch (e) {
          sendJson(req, res, { ok: false, error: String((e && e.message) || e) });
        }
        return;
      }
      return sendJson(req, res, { ok: false, error: '未知接口：' + p }, 404);
    }
    if (req.method === 'POST') {
      const t0 = Date.now();
      let args = {};
      try {
        args = await readBody(req);
        const fn = OPS[p];
        if (!fn) throw new BridgeError('未知接口：' + p);
        const out = await fn(args);
        const ok = !(out && out.ok === false);
        if (OPS[p]) auditPush({ op: p.replace(/^\//, ''), args: auditArgs(p, args), ok: ok, error: ok ? '' : String((out && (out.error || out.stderr)) || '').slice(0, 200), ms: Date.now() - t0 });
        sendJson(req, res, out && typeof out === 'object' ? out : { ok: true, result: out });
      } catch (e) {
        if (OPS[p]) auditPush({ op: p.replace(/^\//, ''), args: auditArgs(p, args), ok: false, error: String((e && e.message) || e).slice(0, 200), ms: Date.now() - t0 });
        if (e instanceof BridgeError) sendJson(req, res, { ok: false, error: e.message });
        else sendJson(req, res, { ok: false, error: '桥接内部错误：' + String((e && e.message) || e) }, 500);
      }
      return;
    }
    res.statusCode = 405; res.end();
  });

  function listen(preferredPorts) {
    const ports = Array.isArray(preferredPorts) && preferredPorts.length ? preferredPorts : [8766, 8767, 8768, 8769, 8770];
    return new Promise((resolve, reject) => {
      let i = 0;
      const tryNext = () => {
        if (i >= ports.length) return reject(new Error('本地桥接端口都被占用'));
        const want = ports[i++];
        const onErr = (err) => {
          if (err && err.code === 'EADDRINUSE') { server.removeListener('listening', onOk); tryNext(); }
          else reject(err);
        };
        const onOk = () => {
          server.removeListener('error', onErr);
          port = server.address().port;
          server.on('error', () => {});
          resolve(port);
        };
        server.once('error', onErr);
        server.once('listening', onOk);
        server.listen(want, '127.0.0.1');
      };
      tryNext();
    });
  }

  function close() {
    return new Promise((resolve) => {
      mcpKillAll();
      try { killAllJobs(); } catch (e) {}
      for (const ss of sessions.values()) { try { killTree(ss.child); } catch (e) {} }
      sessions.clear();
      try { server.close(() => resolve()); } catch (e) { resolve(); }
      setTimeout(resolve, 400);
    });
  }

  /* 0.31：默认工作区改用 Tonari Workspace；老目录「像素教室工作区」存在时继续沿用它 */
  setRoot(opts.root || (function () {
    const docs = path.join(os.homedir(), 'Documents');
    const legacy = path.join(docs, '像素教室工作区');
    let dir = path.join(docs, 'Tonari Workspace');
    try { if (fs.existsSync(legacy)) dir = legacy; } catch (e) {}
    return dir;
  })());
  const sh = detectShell();
  shellCmd = opts.noShell ? null : sh;
  shellLabel = opts.noShell ? '' : sh.label;
  /* 0.28：测试 / 特殊环境用——强制指定 shell 类型（opts.forceShell: 'powershell'），不影响正常启动 */
  if (!opts.noShell && opts.forceShell === 'powershell' && process.platform === 'win32') {
    const psExe = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell';
    shellCmd = { file: fs.existsSync(psExe) ? psExe : 'powershell', args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command'], label: 'powershell' };
    shellLabel = 'powershell';
  }

  return {
    get root() { return root; },
    get port() { return port; },
    get shell() { return shellLabel; },
    setRoot,
    listen,
    close,
    info() { return { root, port, shell: shellLabel, version: VERSION, audit: auditRing.length, auditFile: auditFile, snapDir: snapDir, mcp: mcpServers.size, runtimeDir: runtimeRoot, extraRoots: extraRoots.slice() }; },
    audit: function (n) { return auditRing.slice(-(n || 100)); },
    checkCommand: checkCommand
  };
}

module.exports = { createBridge, VERSION };
