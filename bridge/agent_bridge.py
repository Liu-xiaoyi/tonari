#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AI 卡册工作台 · 本地工具桥接（Agent Bridge）
================================================
只依赖 Python 3 标准库（3.8+），把工作台里的 AI 变成真正能动手的 Agent：
  - 读写你电脑上的真实文件夹（默认桥接根目录内，路径不会越界）
  - 执行 shell 命令（Windows 下优先用 Git Bash；没有则用 PowerShell）
  - 抓取网页正文（web_fetch）/ 必应、DuckDuckGo 搜索摘要（web_search）

启动（在工作台文件夹里）：
    python bridge/agent_bridge.py --root "D:\\你的项目文件夹"
    python bridge/agent_bridge.py --root . --port 8766
然后打开工作台 → 右上角「🗂 工作区」→ 确认地址 http://127.0.0.1:8766 → 连接检测。

安全说明：
  - 只监听 127.0.0.1（本机），不对外网开放。
  - 只接受来自 file://（Origin: null）或本机 http://127.0.0.1 / localhost 页面的请求；
    其他网站（Origin: https://xxx）一律 403，避免随便打开的网页偷偷调用本地 shell。
  - 文件操作全部限制在 --root 指定的根目录内，路径越界会被拒绝。
  - 不加 --no-shell 时允许执行命令；不想让 AI 跑命令可以加 --no-shell。
"""
import argparse
import base64
import fnmatch
import html
import html.parser
import json
import os
import platform
import re
import shutil
import threading
import queue
import random
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = '0.35.0'
ROOT = ''
SHELL_CMD = None      # ['bash', '-c'] 之类
SHELL_LABEL = ''
NO_SHELL = False

AUDIT_RING = []
AUDIT_MAX = 600
AUDIT_FILE = ''

# 0.18 文件快照 / 回滚（存在工作区之外；保留最近 SNAP_MAX 份、总量约 SNAP_TOTAL）
SNAP_DIR = os.path.join(os.path.expanduser('~'), '.pixel-classroom', 'snapshots')
SNAP_MAX = 40
SNAP_TOTAL = 80 * 1024 * 1024
SNAP_MAX_FILES = 600
SNAP_MAX_BYTES = 24 * 1024 * 1024
SNAP_FILE_MAX = 2 * 1024 * 1024
DENY_RULES = [
    (re.compile(r'(?:^|[;&|]\s*)(?:format(?:\.com)?\s+[a-z]:|format-volume\b|mkfs(?:\.\w+)?\b|diskpart\b|fdisk\b|parted\b)', re.I), '磁盘格式化 / 分区命令'),
    (re.compile(r'(?:^|[;&|]\s*)(?:shutdown(?:\.exe)?\b|restart-computer\b|stop-computer\b|reboot\b|poweroff\b|halt\b)', re.I), '关机 / 重启命令'),
    (re.compile(r'\b(reg\s+(?:add|delete|import)|bcdedit|vssadmin|takeown|icacls|cipher\s+/w|net\s+user|net\s+localgroup)\b', re.I), '系统账户 / 注册表 / 权限修改'),
    (re.compile(r'\b(taskkill|tskill|killall)\b', re.I), '结束系统进程'),
    (re.compile(r'(?:curl|wget)\b[^|]*\|\s*(?:sh|bash|zsh|python\d?|node)\b', re.I), '下载脚本直接执行'),
    (re.compile(r'\b(?:irm|iwr|invoke-webrequest|invoke-restmethod)\b[^|]*\|\s*(?:iex|invoke-expression)\b', re.I), '下载脚本直接执行'),
    (re.compile(r'\b(?:power' + 'shell' + r'|pwsh)\b[^\n]*\s-(?:e|ec|enc|encodedcommand)\b', re.I), 'Base64 编码的命令解释器参数'),
    (re.compile(r':;\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:'), 'fork 炸弹'),
    (re.compile(r'\bchmod\s+(?:-R\s+)?777\s+/(?:\s|$)', re.I), '修改系统根目录权限'),
]
# 0.35：只读 / 探测类命令允许查看工作区外路径；解释器与能写文件的工具不再算只读
# （0.34 曾把 node/python/git/curl/tar/ssh/npm/pip 放进来，命中即整段跳过工作区外路径检查）
READONLY_CMDS = set([
    'test-path', 'get-command', 'gcm', 'where', 'which', 'get-item', 'gi', 'get-childitem', 'gci', 'dir', 'ls',
    'get-content', 'gc', 'type', 'cat', 'head', 'tail', 'stat', 'get-itemproperty', 'gp', 'get-psdrive',
    'get-date', 'get-host', 'resolve-path', 'rg', 'uname', 'whoami', 'hostname',
])


def _read_shell_token(s, pos):
    n = len(s)
    while pos < n and s[pos] in ' \t':
        pos += 1
    if pos >= n:
        return None
    ch = s[pos]
    if ch in '\r\n;|&':
        return None
    if ch in '"\'':
        q = ch
        i = pos + 1
        val = []
        while i < n:
            c = s[i]
            if q == '"' and c == '\\' and i + 1 < n:
                nx = s[i + 1]
                if nx in '"\\$`':
                    val.append(nx)
                    i += 2
                    continue
            if q == "'" and c == "'" and i + 1 < n and s[i + 1] == "'":
                val.append("'")
                i += 2
                continue
            if c == q:
                return {'value': ''.join(val), 'quoted': q, 'end': i + 1}
            val.append(c)
            i += 1
        return None
    i = pos
    while i < n and s[i] not in ' \t\r\n;|&':
        i += 1
    return {'value': s[pos:i], 'quoted': '', 'end': i}


_PS_CMD_ARG = re.compile(r'^-(?:c|co|com|cmd|comm|comma|comman|command)$', re.I)
_PS_HEAD_RE = re.compile(r'(^|[\n;|&(]\s*)((?:powershell|pwsh)(?:\.exe)?)(?=\s|$)', re.I)


def _ps_encoded_line(ps_name, code):
    prefix = '$OutputEncoding=[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference="SilentlyContinue"; '
    script = ('' if re.match(r'^\s*(?:param|using\s+(?:namespace|module))\b', code, re.I) else prefix) + code
    enc = base64.b64encode(script.encode('utf-16-le')).decode('ascii')
    return ps_name + ' -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ' + enc


def rewrite_nested_ps(raw):
    """0.32.1：嵌套 powershell -Command "... $_ ..." 的脚本改成 -EncodedCommand（base64 不含 $ 与引号），避免被外层 shell 提前展开"""
    s = str(raw or '')
    if not re.search(r'(?:powershell|pwsh)(?:\.exe)?\b', s, re.I):
        return s
    out = []
    i = 0
    changed = False
    while i < len(s):
        m = _PS_HEAD_RE.search(s, i)
        if not m:
            break
        ps_start = m.start(2)
        head_end = m.end(2)
        pos = head_end
        cmd_tok = None
        while True:
            t = _read_shell_token(s, pos)
            if not t:
                break
            if _PS_CMD_ARG.match(t['value']):
                cmd_tok = t
                break
            pos = t['end']
        if cmd_tok:
            st = _read_shell_token(s, cmd_tok['end'])
            if st and st['quoted']:
                out.append(s[i:ps_start])
                out.append(_ps_encoded_line(m.group(2), st['value']))
                i = st['end']
                changed = True
                continue
        out.append(s[i:head_end])
        i = head_end
    out.append(s[i:])
    return ''.join(out) if changed else s


def cmd_segments(raw):
    out, cur, q = [], '', ''
    i = 0
    while i < len(raw):
        ch = raw[i]
        if q:
            cur += ch
            if ch == q:
                q = ''
            i += 1
            continue
        if ch in ('"', "'"):
            q = ch
            cur += ch
            i += 1
            continue
        if ch in (';', '|', '\n') or (ch == '&' and (i + 1 >= len(raw) or raw[i + 1] != '>')):
            if ch in ('|', '&') and i + 1 < len(raw) and raw[i + 1] == ch:
                i += 1
            out.append(cur)
            cur = ''
            i += 1
            continue
        cur += ch
        i += 1
    out.append(cur)
    return [x.strip() for x in out if x.strip()]


def seg_cmd_word(seg):
    t = re.sub(r'^[\s({]+', '', str(seg or ''))
    t = re.sub(r'^[@&]\s*', '', t)
    t = re.sub(r'^(?:\$[\w:]+\s*=\s*)+', '', t)
    m = re.match(r'^("[^"]+"|\'[^\']+\'|[^\s\'"()]+)', t)
    if not m:
        return ''
    w = m.group(1).strip('\'"').replace('\\', '/').split('/')[-1].lower()
    return re.sub(r'\.(exe|cmd|bat|ps1)$', '', w)


def audit_push(op, args, ok, err='', ms=0):
    """0.17：审计日志（内存环形 + JSONL 追加到 AUDIT_FILE）"""
    import datetime
    item = {
        't': int(time.time() * 1000),
        'time': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'op': str(op or '').lstrip('/'),
        'args': audit_args(op, args),
        'ok': bool(ok),
        'error': str(err or '')[:200],
        'ms': int(ms or 0),
    }
    AUDIT_RING.append(item)
    if len(AUDIT_RING) > AUDIT_MAX:
        del AUDIT_RING[:len(AUDIT_RING) - AUDIT_MAX]
    if AUDIT_FILE:
        try:
            d = os.path.dirname(AUDIT_FILE)
            if d:
                os.makedirs(d, exist_ok=True)
            if os.path.exists(AUDIT_FILE) and os.path.getsize(AUDIT_FILE) > 2 * 1024 * 1024:
                try:
                    os.replace(AUDIT_FILE, AUDIT_FILE + '.1')
                except Exception:
                    try:
                        os.remove(AUDIT_FILE)
                    except Exception:
                        pass
            with open(AUDIT_FILE, 'a', encoding='utf-8') as f:
                f.write(json.dumps(item, ensure_ascii=False) + '\n')
        except Exception:
            pass


def audit_args(op, args):
    a = args if isinstance(args, dict) else {}
    if op == '/exec':
        return {'command': str(a.get('command') or a.get('cmd') or '')[:400], 'timeout': a.get('timeout')}
    if op in ('/fs/write', '/fs/edit'):
        return {'path': str(a.get('path') or ''), 'bytes': len(str(a.get('content') or '')) if a.get('content') is not None else None}
    if op in ('/fs/delete', '/fs/read', '/fs/list', '/fs/move'):
        return {'path': a.get('path') or a.get('from'), 'to': a.get('to')}
    if op == '/fs/search':
        return {'pattern': str(a.get('pattern') or '')[:120], 'path': a.get('path')}
    if op == '/fetch':
        return {'url': str(a.get('url') or '')[:300]}
    if op == '/search':
        return {'query': str(a.get('query') or '')[:200]}
    if op == '/snap/create':
        return {'label': str(a.get('label') or '手动快照')[:80]}
    if op in ('/snap/restore', '/snap/delete'):
        return {'id': str(a.get('id') or '')}
    if op == '/mcp/start':
        return {'server': str(a.get('id') or '')[:40], 'command': (str(a.get('command') or '') + ' ' + ' '.join(str(x) for x in (a.get('args') or [])))[:200]}
    if op == '/mcp/call':
        return {'server': str(a.get('id') or '')[:40], 'tool': str(a.get('tool') or '')[:80]}
    if op.startswith('/mcp/'):
        return {'server': str(a.get('id') or a.get('server') or '')[:40], 'method': str(a.get('method') or '')[:60]}
    if op.startswith('/mcp/'):
        return {'server': str(a.get('id') or a.get('server') or '')[:40], 'method': str(a.get('method') or '')[:60]}
    if op in ('/run/node', '/run/python'):
        return {'path': str(a.get('path') or '')[:120], 'code': str(a.get('code') or '')[:120]}
    if op == '/job/start':
        return {'command': str(a.get('command') or '')[:300], 'name': str(a.get('name') or '')[:60]}
    if op.startswith('/job/'):
        return {'id': str(a.get('id') or '')}
    if op == '/snap/diff':
        return {'id': str(a.get('id') or ''), 'id_b': str(a.get('id_b') or '')}
    if op == '/clip':
        return {'action': str(a.get('action') or 'get'), 'len': len(str(a.get('text') or ''))}
    if op == '/pdf/text':
        return {'path': str(a.get('path') or '')}
    return {}


def path_outside_root(tok):
    t = str(tok or '').strip().strip('\'"`()[]')
    if not t:
        return False
    if re.match(r'^[a-z][a-z0-9+.-]*://', t, re.I):
        return False
    if re.match(r'^/(dev/null|dev/stdin|dev/stdout|dev/stderr)$', t, re.I):
        return False
    if re.match(r'^(~|\$HOME|\$USERPROFILE|%USERPROFILE%)(?:$|[\\/])', t, re.I):
        return True
    if re.match(r'^\$(APPDATA|LOCALAPPDATA|TEMP|TMP|HOMEDRIVE|HOMEPATH|PATH)(?:$|[\\/])', t, re.I) or re.match(r'^%[A-Za-z_]+%', t):
        return True
    full = None
    if re.match(r'^[A-Za-z]:[\\/]', t) or t.startswith('\\\\'):
        full = t
    elif re.match(r'^/[A-Za-z]/', t):
        full = t[1].upper() + ':' + t[2:]
    elif re.match(r'^/(etc|home|root|usr|var|tmp|opt|proc|sys|dev|boot|bin|sbin|mnt|media|srv|run|Users|Windows|Program)(/|$)', t, re.I):
        full = t
    elif re.search(r'(?:^|[\\/])\.\.(?:[\\/]|$)', t) or t == '..':
        full = os.path.abspath(os.path.join(ROOT, t))
    if not full:
        return False
    try:
        abs_full = os.path.abspath(full)
    except Exception:
        return True
    root = os.path.realpath(ROOT)
    try:
        real = os.path.realpath(abs_full) if os.path.exists(abs_full) else abs_full
    except Exception:
        real = abs_full
    if real == root:
        return False
    try:
        return os.path.commonpath([root, real]) != root
    except Exception:
        return True


def check_command(cmd):
    """危险命令 / 工作区外路径（启发式，不是 OS 沙箱）"""
    raw = str(cmd or '')
    for rx, why in DENY_RULES:
        if rx.search(raw):
            return '危险命令被拦截：' + why
    m = re.search(r'(?:^|[;&|]\s*|\s)rm\s+(?:-[a-z]*r[a-z]*f[a-z]*|-[a-z]*f[a-z]*r[a-z]*|-[a-z]*r\s+-[a-z]*f|-[a-z]*f\s+-[a-z]*r)\b([^\n;&|]*)', raw, re.I)
    if m:
        targets = [x for x in m.group(0).split() [1:] if x and not x.startswith('-')]
        for tg in targets:
            t = tg.strip('\'"`')
            if not t:
                continue
            if re.match(r'^([A-Za-z]:[\\/]|/|~|\$HOME|%USERPROFILE%|\*|\./?$|\.\.([\\/]|$)|\\\\|\.\*)', t, re.I) or path_outside_root(t):
                return '危险命令被拦截：递归删除（rm -rf）只允许相对工作区内的普通路径，禁止根目录 / 家目录 / 通配 / 绝对路径'
    m2 = re.search(r'(?:^|[;&|]\s*|\s)(?:rd|rmdir|del|erase)\s+[^\n;&|]*/[a-z]*s[a-z]*[^\n;&|]*', raw, re.I)
    if m2:
        cleaned = re.sub(r'/[a-z]+', ' ', m2.group(0), flags=re.I)
        for tg in cleaned.split()[1:]:
            t = tg.strip('\'"`')
            if re.match(r'^([A-Za-z]:[\\/]|\*|\*\.\*|\.\.([\\/]|$)|\\\\|/$)', t, re.I) or path_outside_root(t):
                return '危险命令被拦截：递归删除（rd / del /s）只允许相对工作区内的普通路径，禁止根目录 / 通配 / 绝对路径'
    for seg in cmd_segments(raw):
        word = seg_cmd_word(seg)
        if word and word in READONLY_CMDS:
            continue
        for tok in re.split(r'[\s\'"`;&|<>()]+', seg):
            if not tok or tok.startswith('-'):
                continue
            if path_outside_root(tok):
                return '命令访问了工作区外的路径：' + tok[:80]
    return ''


SKIP_DIRS = {
    'node_modules', '.git', '.hg', '.svn', '__pycache__', '.venv', 'venv',
    'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.cache', 'target',
    'vendor', '.idea', '.vscode', '.pytest_cache', '.mypy_cache', '.tox',
    'agent-workspace',
}
MAX_LIST = 300
MAX_READ_BYTES = 400000
MAX_OUT = 30000


class BridgeError(Exception):
    pass


def safe_path(rel, must_exist=False):
    raw = str(rel if rel is not None else '').replace('\\', '/').strip()
    if re.match(r'^[A-Za-z]:', raw) or raw.startswith('/'):
        raise BridgeError('请使用相对于工作区根目录的路径（例如 src/main.py），不要传绝对路径')
    full = os.path.realpath(os.path.join(ROOT, raw))
    if full != ROOT and not full.startswith(ROOT + os.sep):
        raise BridgeError('路径超出工作区根目录：' + raw)
    if must_exist and not os.path.exists(full):
        raise BridgeError('文件或目录不存在：' + raw)
    return full


def rel_of(full):
    r = os.path.relpath(full, ROOT)
    return '' if r == '.' else r.replace(os.sep, '/')


def is_text_file(path):
    base = os.path.basename(path).lower()
    ext = os.path.splitext(base)[1]
    binary_ext = {
        '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.pdf', '.zip', '.rar', '.7z',
        '.gz', '.tar', '.exe', '.dll', '.so', '.dylib', '.class', '.jar', '.pyc', '.mp3', '.mp4',
        '.mov', '.avi', '.wav', '.ogg', '.woff', '.woff2', '.ttf', '.eot', '.doc', '.docx', '.xls',
        '.xlsx', '.ppt', '.pptx', '.psd', '.ai', '.sqlite', '.db',
    }
    if ext in binary_ext:
        return False
    try:
        with open(path, 'rb') as f:
            head = f.read(4096)
        return b'\x00' not in head
    except Exception:
        return False


def read_text(path, max_bytes=MAX_READ_BYTES):
    if not os.path.isfile(path):
        raise BridgeError('不是文件或不存在：' + rel_of(path))
    if not is_text_file(path):
        raise BridgeError('这是二进制文件，不能用文本方式读取：' + rel_of(path))
    with open(path, 'rb') as f:
        data = f.read(max_bytes + 1)
    trunc = len(data) > max_bytes
    if trunc:
        data = data[:max_bytes]
    return data.decode('utf-8', 'replace'), trunc


# ---------------------------------------------------------------- 工具实现
def op_list(args):
    base = safe_path(args.get('path') or '')
    if not os.path.isdir(base):
        raise BridgeError('不是目录：' + (args.get('path') or '.'))
    depth = int(args.get('depth') or 2)
    depth = max(1, min(4, depth))
    entries = []
    truncated = False

    def walk(d, rel, lv):
        nonlocal truncated
        try:
            names = sorted(os.listdir(d), key=lambda x: (not os.path.isdir(os.path.join(d, x)), x.lower()))
        except Exception:
            return
        for nm in names:
            if len(entries) >= MAX_LIST:
                truncated = True
                return
            full = os.path.join(d, nm)
            r = (rel + '/' + nm) if rel else nm
            if os.path.isdir(full):
                if nm in SKIP_DIRS:
                    continue
                entries.append({'path': r + '/', 'dir': True, 'size': 0})
                if lv < depth:
                    walk(full, r, lv + 1)
            else:
                try:
                    sz = os.path.getsize(full)
                except Exception:
                    sz = 0
                entries.append({'path': r, 'dir': False, 'size': sz})

    walk(base, rel_of(base), 1)
    return {'ok': True, 'path': rel_of(base) or '.', 'entries': entries, 'truncated': truncated}


def op_read(args):
    path = safe_path(args.get('path') or '', must_exist=True)
    text, trunc = read_text(path)
    lines = text.split('\n')
    total = len(lines)
    offset = max(1, int(args.get('offset') or 1))
    limit = int(args.get('limit') or 200)
    limit = max(1, min(600, limit))
    chunk = lines[offset - 1: offset - 1 + limit]
    numbered = '\n'.join('%4d| %s' % (offset + i, ln) for i, ln in enumerate(chunk))
    return {
        'ok': True, 'path': rel_of(path), 'size': os.path.getsize(path),
        'totalLines': total, 'startLine': offset, 'endLine': offset + len(chunk) - 1,
        'numbered': numbered, 'truncated': trunc or (offset - 1 + limit < total),
    }



# ================= 0.18 文件快照 / 回滚 =================
# 快照存在工作区之外的 SNAP_DIR：<id>/manifest.json + <id>/blobs/0,1,2…
#   kind='full'：整个工作区（跳过依赖 / 构建目录；上限 600 个文件 / 24MB）
#   kind='op'：只记录本次会受影响的路径（写 / 改 / 删 / 移动前自动调用）
def _snap_id():
    d = time.localtime()
    return 's%04d%02d%02d-%02d%02d%02d-%s' % (d.tm_year, d.tm_mon, d.tm_mday, d.tm_hour, d.tm_min, d.tm_sec,
                                             ''.join(__import__('random').choice('abcdefghijklmnopqrstuvwxyz0123456789') for _ in range(4)))


def _snap_manifest_path(sid):
    return os.path.join(SNAP_DIR, sid, 'manifest.json')


def snap_list_raw():
    out = []
    try:
        names = os.listdir(SNAP_DIR)
    except Exception:
        return out
    for nm in names:
        if not re.match(r'^s[\w-]+$', nm):
            continue
        try:
            with open(_snap_manifest_path(nm), 'r', encoding='utf-8') as f:
                m = json.load(f)
            if isinstance(m, dict) and m.get('id') == nm and isinstance(m.get('files'), list):
                out.append(m)
        except Exception:
            pass
    out.sort(key=lambda m: -(m.get('t') or 0))
    return out


def snap_summary(m):
    files = m.get('files') or []
    return {
        'id': m.get('id'), 't': m.get('t'), 'label': m.get('label') or '', 'kind': m.get('kind') or 'op',
        'full': bool(m.get('full')), 'count': len(files), 'existed': sum(1 for f in files if f.get('existed')),
        'bytes': m.get('bytes') or 0, 'truncated': bool(m.get('truncated')),
        'paths': [f.get('path') for f in files[:12]],
    }


def snap_prune():
    try:
        lst = snap_list_raw()
        total = sum(int(m.get('bytes') or 0) for m in lst)
        for i in range(len(lst) - 1, -1, -1):
            m = lst[i]
            if (len(lst) - i) <= SNAP_MAX and total <= SNAP_TOTAL:
                break
            try:
                shutil.rmtree(os.path.join(SNAP_DIR, m['id']), ignore_errors=True)
            except Exception:
                pass
            total -= int(m.get('bytes') or 0)
    except Exception:
        pass


def _snap_add_file(full, rel, files, state):
    """把单个文件登记进快照清单（不复制；复制在 snap_create_now 里统一做）"""
    try:
        st = os.stat(full)
    except Exception:
        return
    if st.st_size > SNAP_FILE_MAX:
        files.append({'path': rel, 'existed': True, 'size': st.st_size, 'mt': int(st.st_mtime * 1000), 'skipped': True, 'blob': None})
        return
    if state['bytes'] + st.st_size > SNAP_MAX_BYTES:
        state['truncated'] = True
        return
    files.append({'path': rel, 'existed': True, 'size': st.st_size, 'mt': int(st.st_mtime * 1000), 'src': full})
    state['bytes'] += st.st_size


def _snap_walk(base_full, rel_base, files, state):
    try:
        ents = sorted(os.scandir(base_full), key=lambda e: e.name.lower())
    except Exception:
        return
    for de in ents:
        if len(files) >= SNAP_MAX_FILES or state['bytes'] >= SNAP_MAX_BYTES:
            state['truncated'] = True
            return
        rel = (rel_base + '/' + de.name) if rel_base else de.name
        try:
            if de.is_dir(follow_symlinks=False):
                if de.name in SKIP_DIRS:
                    continue
                _snap_walk(de.path, rel, files, state)
            elif de.is_file(follow_symlinks=False):
                _snap_add_file(de.path, rel, files, state)
        except Exception:
            continue


def snap_create_now(args):
    full = bool(args.get('full'))
    label = str(args.get('label') or ('工作区快照' if full else '自动快照'))[:80]
    kind = 'full' if full else 'op'
    sid = _snap_id()
    d = os.path.join(SNAP_DIR, sid)
    blobs = os.path.join(d, 'blobs')
    os.makedirs(blobs, exist_ok=True)
    files = []
    state = {'bytes': 0, 'truncated': False}
    try:
        if full:
            _snap_walk(ROOT, '', files, state)
        else:
            paths = args.get('paths') if isinstance(args.get('paths'), list) else []
            for rp in paths[:200]:
                rel = str(rp or '').replace('\\', '/').lstrip('/')
                if not rel:
                    continue
                try:
                    p = safe_path(rel)
                except Exception:
                    continue
                rn = rel_of(p) or rel
                if not os.path.exists(p):
                    files.append({'path': rn, 'existed': False, 'blob': None})
                    continue
                if os.path.isdir(p):
                    before = len(files)
                    _snap_walk(p, rn, files, state)
                    if len(files) == before:
                        files.append({'path': rn, 'existed': True, 'dir': True, 'blob': None})
                else:
                    if len(files) >= SNAP_MAX_FILES:
                        state['truncated'] = True
                        break
                    _snap_add_file(p, rn, files, state)
        blob_idx = 0
        total = 0
        out_files = []
        for f in files:
            o = {'path': f['path'], 'existed': bool(f.get('existed'))}
            if f.get('dir'):
                o['dir'] = True
            if f.get('skipped'):
                o['skipped'] = True
                o['size'] = f.get('size') or 0
                o['mt'] = f.get('mt') or 0
            elif f.get('src'):
                try:
                    shutil.copyfile(f['src'], os.path.join(blobs, str(blob_idx)))
                    o['blob'] = blob_idx
                    o['size'] = f.get('size') or 0
                    o['mt'] = f.get('mt') or 0
                    total += int(o['size'])
                    blob_idx += 1
                except Exception:
                    o['skipped'] = True
            out_files.append(o)
        sig = kind + ':' + '|'.join(
            (f['path'] + ':' + (('%d:%d' % (f.get('size') or 0, f.get('mt') or 0)) if f.get('existed') else '-1'))
            for f in out_files)
        if full:
            prev = None
            for m in snap_list_raw():
                if m.get('kind') == 'full' and os.path.realpath(m.get('root') or '') == os.path.realpath(ROOT):
                    prev = m
                    break
            if prev is not None and prev.get('sig') == sig:
                shutil.rmtree(d, ignore_errors=True)
                return prev
        m = {'id': sid, 't': int(time.time() * 1000), 'label': label, 'kind': kind, 'full': full, 'root': ROOT,
             'files': out_files, 'bytes': total, 'truncated': bool(state['truncated']), 'sig': sig}
        with open(os.path.join(d, 'manifest.json'), 'w', encoding='utf-8') as f:
            json.dump(m, f, ensure_ascii=False)
        snap_prune()
        return m
    except Exception:
        shutil.rmtree(d, ignore_errors=True)
        raise


def snap_auto(label, paths):
    try:
        return snap_create_now({'label': str(label or '自动快照')[:80], 'full': False, 'paths': paths or []})
    except Exception:
        return None


def snap_restore_now(args):
    wanted = str(args.get('id') or '').strip()
    lst = snap_list_raw()
    m = None
    if wanted:
        for x in lst:
            if x.get('id') == wanted:
                m = x
                break
    elif lst:
        m = lst[0]
    if m is None:
        raise BridgeError('找不到快照：' + wanted if wanted else '还没有任何快照（写文件 / 改文件 / 跑命令前会自动存）')
    if m.get('root') and os.path.realpath(m.get('root')) != os.path.realpath(ROOT):
        raise BridgeError('这份快照属于另一个工作区文件夹（%s），当前工作区是 %s，不能混用' % (m.get('root'), ROOT))
    blobs = os.path.join(SNAP_DIR, m['id'], 'blobs')
    restored = removed = skipped = 0
    errors = []
    if m.get('full'):
        known = set(f.get('path') for f in m.get('files') or [])
        extra = []
        _snap_walk(ROOT, '', extra, {'bytes': 0, 'truncated': False})
        for f in extra:
            if f['path'] in known:
                continue
            try:
                os.remove(f['src'])
                removed += 1
            except Exception as ex:
                errors.append(f['path'] + '：' + str(ex))
    for f in m.get('files') or []:
        try:
            target = safe_path(f.get('path') or '')
        except Exception:
            skipped += 1
            continue
        if f.get('existed'):
            if f.get('skipped') or f.get('blob') is None:
                if f.get('dir'):
                    try:
                        os.makedirs(target, exist_ok=True)
                    except Exception:
                        pass
                else:
                    skipped += 1
                continue
            try:
                os.makedirs(os.path.dirname(target) or ROOT, exist_ok=True)
                shutil.copyfile(os.path.join(blobs, str(f['blob'])), target)
                restored += 1
            except Exception as ex:
                errors.append(str(f.get('path')) + '：' + str(ex))
        else:
            try:
                if os.path.exists(target):
                    if os.path.isdir(target):
                        shutil.rmtree(target)
                    else:
                        os.remove(target)
                    removed += 1
            except Exception as ex:
                errors.append(str(f.get('path')) + '：' + str(ex))
    return {'ok': True, 'snapshot': {'id': m['id'], 'label': m.get('label') or '', 't': m.get('t'), 'kind': m.get('kind') or 'op'},
            'restored': restored, 'removed': removed, 'skipped': skipped, 'truncated': bool(m.get('truncated')), 'errors': errors}


def op_snap_list(args):
    return {'ok': True, 'items': [snap_summary(m) for m in snap_list_raw()], 'dir': SNAP_DIR, 'max': SNAP_MAX}


def op_snap_create(args):
    m = snap_create_now({'label': args.get('label') or '手动快照', 'full': True})
    return {'ok': True, 'snapshot': snap_summary(m)}


def op_snap_restore(args):
    return snap_restore_now(args)


def op_snap_delete(args):
    sid = str(args.get('id') or '').strip()
    if not re.match(r'^s[\w-]+$', sid):
        raise BridgeError('快照 id 不合法')
    d = os.path.join(SNAP_DIR, sid)
    if not os.path.isdir(d):
        raise BridgeError('找不到快照：' + sid)
    shutil.rmtree(d, ignore_errors=True)
    return {'ok': True, 'id': sid}


def op_write(args):
    path = safe_path(args.get('path') or '')
    content = args.get('content')
    if content is None:
        raise BridgeError('缺少 content')
    if str(args.get('encoding') or '').lower() == 'base64':
        import base64 as _b64
        raw_b64 = re.sub(r'^data:[^,]*,', '', str(args.get('content') or ''))
        try:
            data = _b64.b64decode(re.sub(r'\s+', '', raw_b64))
        except Exception:
            raise BridgeError('base64 内容无法解码')
        if len(data) > 40 * 1024 * 1024:
            raise BridgeError('二进制内容过大（超过 40MB）')
        existed = os.path.exists(path)
        if os.path.isdir(path):
            raise BridgeError('目标是目录，不能写入：' + rel_of(path))
        if existed:
            try:
                with open(path, 'rb') as f:
                    if f.read() == data:
                        return {'ok': True, 'path': rel_of(path), 'bytes': len(data), 'created': False, 'unchanged': True, 'binary': True}
            except Exception:
                pass
        snap = snap_auto(('写文件（覆盖） ' if existed else '写文件（新建） ') + rel_of(path), [rel_of(path)])
        os.makedirs(os.path.dirname(path) or ROOT, exist_ok=True)
        with open(path, 'wb') as f:
            f.write(data)
        return {'ok': True, 'path': rel_of(path), 'bytes': len(data), 'created': not existed, 'binary': True, 'snapshot': (snap or {}).get('id', '')}
    content = str(content)
    existed = os.path.exists(path)
    if os.path.isdir(path):
        raise BridgeError('目标是目录，不能写入：' + rel_of(path))
    if existed:
        try:
            with open(path, 'r', encoding='utf-8', newline='') as f:
                if f.read() == content:
                    return {'ok': True, 'path': rel_of(path), 'bytes': len(content.encode('utf-8')), 'created': False, 'unchanged': True}
        except Exception:
            pass
    snap = snap_auto(('写文件（覆盖） ' if existed else '写文件（新建） ') + rel_of(path), [rel_of(path)])
    os.makedirs(os.path.dirname(path) or ROOT, exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(content)
    return {'ok': True, 'path': rel_of(path), 'bytes': len(content.encode('utf-8')), 'created': not existed, 'snapshot': (snap or {}).get('id', '')}


def op_edit(args):
    path = safe_path(args.get('path') or '', must_exist=True)
    old = args.get('old_string')
    new = args.get('new_string')
    if old is None or new is None:
        raise BridgeError('缺少 old_string / new_string')
    old = str(old)
    new = str(new)
    if not old:
        raise BridgeError('old_string 不能为空')
    text, _ = read_text(path)
    all_ = bool(args.get('replace_all'))
    # 0.35：CRLF 兼容——模型给 LF，Windows 文件是 CRLF 也能匹配；写回保持原文件换行风格
    eol = '\r\n' if '\r\n' in text else '\n'
    to_eol = lambda v: str(v).replace('\r\n', '\n').replace('\n', eol)
    pairs = [(old, to_eol(new))]
    alt = (to_eol(old), to_eol(new))
    if alt != pairs[0]:
        pairs.append(alt)
    match = None
    for o, n in pairs:
        cnt = text.count(o)
        if cnt:
            match = (o, n, cnt)
            break
    if match is None:
        raise BridgeError('没找到要替换的原文（old_string 与文件内容不匹配，注意缩进和换行）')
    o, n, cnt = match
    if cnt > 1 and not all_:
        raise BridgeError('old_string 匹配到 %d 处；请补充更多上下文使其唯一，或传 replace_all=true' % cnt)
    out = text.replace(o, n) if all_ else text.replace(o, n, 1)
    snap = snap_auto('改文件 ' + rel_of(path), [rel_of(path)])
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(out)
    return {'ok': True, 'path': rel_of(path), 'replaced': cnt if all_ else 1, 'snapshot': (snap or {}).get('id', '')}


def op_delete(args):
    path = safe_path(args.get('path') or '', must_exist=True)
    if path == ROOT:
        raise BridgeError('不能删除工作区根目录')
    snap = snap_auto('删除 ' + rel_of(path), [rel_of(path)])
    if os.path.isdir(path):
        shutil.rmtree(path)
    else:
        os.remove(path)
    return {'ok': True, 'path': rel_of(path), 'snapshot': (snap or {}).get('id', '')}


def op_move(args):
    src = safe_path(args.get('from') or '', must_exist=True)
    dst = safe_path(args.get('to') or '')
    if src == ROOT:
        raise BridgeError('不能移动工作区根目录')
    if os.path.exists(dst):
        raise BridgeError('目标已存在：' + rel_of(dst))
    snap = snap_auto('移动 ' + rel_of(src) + ' → ' + rel_of(dst), [rel_of(src), rel_of(dst)])
    os.makedirs(os.path.dirname(dst) or ROOT, exist_ok=True)
    shutil.move(src, dst)
    return {'ok': True, 'from': rel_of(src), 'to': rel_of(dst), 'snapshot': (snap or {}).get('id', '')}


def op_fs_search(args):
    pattern = str(args.get('pattern') or '')
    if not pattern:
        raise BridgeError('缺少 pattern')
    base = safe_path(args.get('path') or '', must_exist=True)
    glob_pat = str(args.get('glob') or '').strip()
    use_regex = True
    try:
        rx = re.compile(pattern, re.IGNORECASE if args.get('ignore_case') else 0)
    except re.error as ex:
        raise BridgeError('正则表达式有误：%s（可去掉特殊字符按普通文本搜索）' % ex)
    limit = int(args.get('max') or 60)
    limit = max(1, min(200, limit))
    matches = []
    truncated = False

    def scan_file(full):
        nonlocal truncated
        if os.path.splitext(full)[1].lower() in ('.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf',
                                                 '.zip', '.gz', '.exe', '.dll', '.so', '.mp3', '.mp4', '.woff', '.woff2'):
            return
        if not is_text_file(full):
            return
        try:
            with open(full, 'rb') as f:
                data = f.read(512 * 1024)
        except Exception:
            return
        text = data.decode('utf-8', 'replace')
        for i, ln in enumerate(text.split('\n'), 1):
            if rx.search(ln):
                matches.append({'path': rel_of(full), 'line': i, 'text': ln.strip()[:240]})
                if len(matches) >= limit:
                    truncated = True
                    return

    if os.path.isfile(base):
        scan_file(base)
    else:
        for dp, dns, fns in os.walk(base):
            dns[:] = [d for d in dns if d not in SKIP_DIRS]
            for fn in sorted(fns):
                if glob_pat and not (fnmatch.fnmatch(fn.lower(), glob_pat.lower()) or fnmatch.fnmatch(os.path.join(dp, fn).lower(), glob_pat.lower())):
                    continue
                scan_file(os.path.join(dp, fn))
                if truncated:
                    break
            if truncated:
                break
    return {'ok': True, 'pattern': pattern, 'matches': matches, 'truncated': truncated}


def decode_bytes(b):
    if not b:
        return ''
    if b[:2] in (b'\xff\xfe', b'\xfe\xff'):
        try:
            return b.decode('utf-16', 'replace')
        except Exception:
            pass
    try:
        return b.decode('utf-8')
    except UnicodeDecodeError:
        try:
            return b.decode('gbk', 'replace')
        except Exception:
            return b.decode('utf-8', 'replace')


def trunc_out(s):
    s = s or ''
    if len(s) > MAX_OUT:
        return s[:MAX_OUT] + '\n…（输出过长，已截断，共 %d 字符）' % len(s)
    return s


def op_exec(args):
    if NO_SHELL or not SHELL_CMD:
        raise BridgeError('桥接启动时加了 --no-shell，或系统没有可用的 shell，命令执行已禁用')
    cmd = str(args.get('command') or args.get('cmd') or '').strip()
    if not cmd:
        raise BridgeError('缺少 command')
    blocked = check_command(cmd)
    if blocked:
        raise BridgeError(blocked)
    timeout = args.get('timeout') or 60
    try:
        timeout = float(timeout)
    except Exception:
        timeout = 60
    timeout = max(1, min(300, timeout))
    # 0.28：持久 shell 会话（session 参数）+ 相对工作区的 cwd
    if args.get('session'):
        return shell_session_exec(str(args.get('session')), rewrite_nested_ps(cmd), timeout, args.get('cwd'))
    run_cwd = ROOT
    if args.get('cwd') is not None and str(args.get('cwd')).strip() != '':
        run_cwd = safe_path(str(args.get('cwd')))
        if not os.path.isdir(run_cwd):
            raise BridgeError('工作目录不存在（或不是文件夹）：' + str(args.get('cwd')))
    exec_snap = ''
    try:
        sm = snap_create_now({'label': '跑命令：' + re.sub(r'\s+', ' ', cmd)[:60], 'full': True})
        exec_snap = (sm or {}).get('id', '')
    except Exception:
        exec_snap = ''
    env = dict(os.environ)
    env['PYTHONIOENCODING'] = 'utf-8'
    env.setdefault('LANG', 'C.UTF-8')
    # 0.23：超时要连子进程树一起杀（Windows 下 subprocess.run 只杀 shell 本身，
    # 无头浏览器之类的子进程会残留下来继续吃 CPU / 内存）
    proc = None
    try:
        proc = subprocess.Popen(SHELL_CMD + [rewrite_nested_ps(cmd)], cwd=run_cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            out_b, err_b = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            try:
                if os.name == 'nt':
                    subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                else:
                    proc.kill()
            except Exception:
                pass
            try:
                out_b, err_b = proc.communicate(timeout=3)
            except Exception:
                try: proc.kill()
                except Exception: pass
                out_b, err_b = b'', b''
            out = decode_bytes(out_b)
            err = decode_bytes(err_b)
            return {'ok': False, 'code': -1, 'stdout': trunc_out(out), 'stderr': trunc_out(err) + ('\n命令超时（%ss），已被终止（含子进程）' % int(timeout)), 'timedOut': True, 'shell': SHELL_LABEL, 'snapshot': exec_snap}
        out = decode_bytes(out_b)
        err = decode_bytes(err_b)
        return {'ok': proc.returncode == 0, 'code': proc.returncode, 'stdout': trunc_out(out), 'stderr': trunc_out(err), 'timedOut': False, 'shell': SHELL_LABEL, 'snapshot': exec_snap}
    except Exception as ex:
        if proc is not None:
            try: proc.kill()
            except Exception: pass
        return {'ok': False, 'code': -1, 'stdout': '', 'stderr': '启动命令失败：%s' % ex, 'timedOut': False, 'shell': SHELL_LABEL, 'snapshot': exec_snap}


class TextExtractor(html.parser.HTMLParser):
    SKIP = {'script', 'style', 'noscript', 'svg', 'head', 'nav', 'footer', 'iframe', 'form'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.title = ''
        self._skip = 0
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag == 'title':
            self._in_title = True
            return
        if tag in self.SKIP:
            self._skip += 1
            return
        if self._skip == 0 and tag in ('p', 'br', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'pre', 'blockquote'):
            self.parts.append('\n')

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == 'title':
            self._in_title = False
            return
        if tag in self.SKIP and self._skip > 0:
            self._skip -= 1
            return
        if self._skip == 0 and tag in ('p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote'):
            self.parts.append('\n')

    def handle_data(self, data):
        if self._in_title:
            self.title += data
            return
        if self._skip == 0:
            self.parts.append(data)


def html_to_text(raw):
    p = TextExtractor()
    try:
        p.feed(raw)
    except Exception:
        pass
    text = ''.join(p.parts)
    text = re.sub(r'[ \t\r\f\v]+', ' ', text)
    text = re.sub(r'\n\s*\n+', '\n\n', text)
    return html.unescape(p.title.strip()), text.strip()


UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) '
      'Chrome/131.0 Safari/537.36 WB-AgentBridge/' + VERSION)


def http_get(url, timeout=20, max_bytes=400000, headers=None, method='GET', body=None):
    if not re.match(r'^https?://', url or '', re.I):
        raise BridgeError('只支持 http:// 或 https:// 地址')
    req = urllib.request.Request(url, method=method, data=body)
    req.add_header('User-Agent', UA)
    req.add_header('Accept', 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8')
    req.add_header('Accept-Language', 'zh-CN,zh;q=0.9,en;q=0.7')
    for k, v in (headers or {}).items():
        if k.lower() in ('user-agent', 'host', 'content-length'):
            continue
        req.add_header(str(k), str(v))
    with urllib.request.urlopen(req, timeout=timeout) as res:
        data = res.read(max_bytes + 1)
        trunc = len(data) > max_bytes
        if trunc:
            data = data[:max_bytes]
        return res.geturl(), res.status, dict(res.headers), data, trunc


def op_fetch(args):
    url = str(args.get('url') or '').strip()
    if not url:
        raise BridgeError('缺少 url')
    method = str(args.get('method') or 'GET').upper()
    if method not in ('GET', 'POST'):
        method = 'GET'
    body = args.get('body')
    if body is not None and not isinstance(body, (bytes, bytearray)):
        body = str(body).encode('utf-8')
    try:
        final_url, status, headers, data, trunc = http_get(url, timeout=20, method=method, body=body, headers=args.get('headers') if isinstance(args.get('headers'), dict) else None)
    except urllib.error.HTTPError as ex:
        try:
            data = ex.read(20000)
        except Exception:
            data = b''
        return {'ok': False, 'status': ex.code, 'error': 'HTTP %d %s' % (ex.code, ex.reason), 'text': decode_bytes(data)[:2000]}
    except Exception as ex:
        return {'ok': False, 'error': '抓取失败：' + str(ex)}
    ctype = (headers.get('Content-Type') or headers.get('content-type') or '').lower()
    raw = decode_bytes(data)
    title, text = '', raw
    if 'html' in ctype or raw.lstrip()[:1] == '<':
        title, text = html_to_text(raw)
    if len(text) > 20000:
        text = text[:20000] + '\n…（正文过长，已截断）'
        trunc = True
    return {'ok': True, 'status': status, 'url': final_url, 'contentType': ctype, 'title': title, 'text': text, 'truncated': trunc}


class SearchParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.results = []
        self._cur = None
        self._mode = ''
        self._buf = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = a.get('class') or ''
        if tag == 'a' and 'result__a' in cls and a.get('href'):
            href = a['href']
            m = re.search(r'[?&]uddg=([^&]+)', href)
            if m:
                href = urllib.parse.unquote(m.group(1))
            self._cur = {'title': '', 'url': href, 'snippet': ''}
            self._mode = 'title'
            self._buf = []
        elif 'result__snippet' in cls and self._cur is not None:
            self._mode = 'snippet'
            self._buf = []

    def handle_data(self, data):
        if self._mode:
            self._buf.append(data)

    def handle_endtag(self, tag):
        if self._mode == 'title' and tag == 'a':
            self._cur['title'] = re.sub(r'\s+', ' ', ''.join(self._buf)).strip()
            self.results.append(self._cur)
            self._cur['_snippet_pending'] = True
            self._mode = ''
            self._buf = []
        elif self._mode == 'snippet' and tag in ('a', 'div', 'span', 'td'):
            if self._cur is not None:
                self._cur['snippet'] = re.sub(r'\s+', ' ', ''.join(self._buf)).strip()
            self._mode = ''
            self._buf = []


def op_search(args):
    q = str(args.get('query') or '').strip()
    if not q:
        raise BridgeError('缺少 query')
    count = int(args.get('count') or 6)
    count = max(1, min(10, count))
    attempts = [
        'https://html.duckduckgo.com/html/?q=' + urllib.parse.quote_plus(q),
        'https://lite.duckduckgo.com/lite/?q=' + urllib.parse.quote_plus(q),
    ]
    last_err = ''
    for u in attempts:
        try:
            final, status, headers, data, trunc = http_get(u, timeout=15, max_bytes=600000)
            p = SearchParser()
            p.feed(decode_bytes(data))
            hits = [r for r in p.results if r.get('title') and r.get('url') and re.match(r'^https?://', r['url'], re.I)]
            if hits:
                out = []
                for r in hits[:count]:
                    out.append({'title': r['title'], 'url': r['url'], 'snippet': r.get('snippet', '')})
                return {'ok': True, 'query': q, 'results': out}
            last_err = '没有解析到结果'
        except Exception as ex:
            last_err = str(ex)
    return {'ok': False, 'query': q, 'error': '搜索失败：' + last_err, 'results': []}


# ---------------- 0.18 MCP stdio 连接器代理 ----------------
# 外部 MCP 服务器以子进程 stdio 运行：写 JSON-RPC（每行一条 JSON），
# 握手 initialize → notifications/initialized → tools/list；同一 id 同时只跑一个进程。
MCP_MAX = 6
MCP_TIMEOUT = 120000
MCP_SERVERS = {}
MCP_LOCK = threading.Lock()


def _mcp_id(v):
    s = str(v or '').strip()
    if not re.match(r'^[A-Za-z0-9_-]{1,40}$', s):
        raise BridgeError('MCP 服务器 id 只能含字母 / 数字 / 下划线 / 连字符，1–40 位')
    return s


def _mcp_check_command(cmd_str):
    for rx, why in DENY_RULES:
        if rx.search(cmd_str):
            raise BridgeError('MCP 启动命令被拦截：' + why)


class McpServer(object):
    def __init__(self, sid, command, args, cwd, env, display=None):
        self.id = sid
        self.command = display or command
        self.args = list(args)
        self.cwd = cwd
        self.started_at = time.time()
        self.buf = b''
        self.next_id = 1
        self.pending = {}
        self.plock = threading.Lock()
        self.wlock = threading.Lock()
        self.events = []
        self.stderr_tail = ''
        self.dead = False
        self.last_err = ''
        self.tools = []
        self.server_info = {}
        self.protocol_version = ''
        kw = {}
        if os.name == 'nt':
            try:
                kw['creationflags'] = 0x08000000  # CREATE_NO_WINDOW
            except Exception:
                pass
        try:
            self.proc = subprocess.Popen(
                [command] + list(args), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                stderr=subprocess.PIPE, cwd=cwd, env=env, bufsize=0, **kw
            )
        except Exception as ex:
            raise BridgeError('启动 MCP 服务器失败：' + str(ex))
        threading.Thread(target=self._reader, daemon=True).start()
        threading.Thread(target=self._err_reader, daemon=True).start()

    def _send(self, obj):
        try:
            data = (json.dumps(obj, ensure_ascii=False) + '\n').encode('utf-8')
            with self.wlock:
                self.proc.stdin.write(data)
                self.proc.stdin.flush()
            return True
        except Exception as ex:
            self._fail('写入 stdin 失败：' + str(ex)[:120])
            return False

    def _fail(self, why):
        if self.dead:
            return
        self.dead = True
        self.last_err = str(why or '进程退出')[:200]
        with self.plock:
            pend = list(self.pending.values())
            self.pending.clear()
        for q in pend:
            try:
                q.put({'error': {'message': 'MCP 服务器已退出：' + self.last_err}})
            except Exception:
                pass

    def _on_exit(self):
        code = None
        try:
            code = self.proc.poll()
        except Exception:
            pass
        if code is None:
            try:
                code = self.proc.wait(timeout=1)
            except Exception:
                pass
        if not self.dead:
            self._fail('进程退出 code=%s' % code)
        else:
            self._flush_pending()

    def _flush_pending(self):
        with self.plock:
            pend = list(self.pending.values())
            self.pending.clear()
        for q in pend:
            try:
                q.put({'error': {'message': 'MCP 服务器已退出：' + self.last_err}})
            except Exception:
                pass

    def _err_reader(self):
        try:
            while True:
                chunk = self.proc.stderr.read(4096)
                if not chunk:
                    break
                self.stderr_tail = (self.stderr_tail + chunk.decode('utf-8', 'replace'))[-8192:]
        except Exception:
            pass

    def _handle(self, raw):
        try:
            msg = json.loads(raw)
        except Exception:
            return
        if not isinstance(msg, dict):
            return
        if msg.get('id') is not None and ('result' in msg or 'error' in msg):
            with self.plock:
                q = self.pending.pop(msg.get('id'), None)
            if q is not None:
                try:
                    q.put(msg)
                except Exception:
                    pass
            return
        if msg.get('method'):
            self.events.append({'t': int(time.time() * 1000), 'method': str(msg.get('method'))[:80]})
            if len(self.events) > 40:
                del self.events[:-40]
            if msg.get('id') is not None:
                if msg.get('method') == 'ping':
                    self._send({'jsonrpc': '2.0', 'id': msg.get('id'), 'result': {}})
                else:
                    self._send({'jsonrpc': '2.0', 'id': msg.get('id'), 'error': {'code': -32601, 'message': 'Not supported by wb-agent-bridge'}})

    def _reader(self):
        stream = self.proc.stdout
        try:
            while True:
                line = stream.readline()
                if not line:
                    break
                s = line.decode('utf-8', 'replace').strip()
                if not s:
                    continue
                m = re.match(r'^Content-Length:\s*(\d+)$', s, re.I)
                if m:
                    n = int(m.group(1))
                    while True:
                        hl = stream.readline()
                        if not hl or not hl.strip():
                            break
                    body = stream.read(n)
                    if body:
                        self._handle(body.decode('utf-8', 'replace'))
                    continue
                if s[0] in '{[':
                    self._handle(s)
        except Exception:
            pass
        self._on_exit()

    def request(self, method, params=None, timeout=30):
        if self.dead:
            raise BridgeError('MCP 服务器已退出：' + self.id + ('（' + self.last_err + '）' if self.last_err else ''))
        q = queue.Queue(maxsize=1)
        with self.plock:
            rid = self.next_id
            self.next_id += 1
            self.pending[rid] = q
        if not self._send({'jsonrpc': '2.0', 'id': rid, 'method': method, 'params': params if params is not None else {}}):
            with self.plock:
                self.pending.pop(rid, None)
            raise BridgeError('写入 MCP 服务器失败')
        try:
            msg = q.get(timeout=max(1, timeout))
        except queue.Empty:
            with self.plock:
                self.pending.pop(rid, None)
            raise BridgeError('MCP 请求超时（%ds）：%s' % (timeout, method))
        if msg.get('error'):
            err = msg.get('error')
            raise BridgeError('MCP 返回错误：' + str((err.get('message') if isinstance(err, dict) else err) or '未知错误')[:300])
        return msg.get('result')

    def kill(self):
        self.dead = True
        try:
            self.proc.kill()
        except Exception:
            pass
        self._flush_pending()

    def status(self):
        return {
            'id': self.id, 'command': self.command, 'args': self.args, 'cwd': self.cwd,
            'alive': not self.dead, 'serverInfo': self.server_info, 'protocolVersion': self.protocol_version,
            'tools': self.tools, 'startedAt': int(self.started_at * 1000), 'lastError': self.last_err,
            'stderr': self.stderr_tail[-1500:], 'events': self.events[-10:],
        }


def _mcp_srv(sid):
    s = _mcp_id(sid)
    with MCP_LOCK:
        srv = MCP_SERVERS.get(s)
    if not srv:
        raise BridgeError('MCP 服务器未运行：' + s + '（先 /mcp/start）')
    if srv.dead:
        raise BridgeError('MCP 服务器已退出：' + s + ('（' + srv.last_err + '）' if srv.last_err else ''))
    return srv


def _mcp_tools_norm(tools):
    out = []
    for t in (tools if isinstance(tools, list) else []):
        if not isinstance(t, dict) or not t.get('name'):
            continue
        sch = t.get('inputSchema')
        if not isinstance(sch, dict):
            sch = {'type': 'object', 'properties': {}}
        out.append({'name': str(t.get('name')), 'description': str(t.get('description') or '')[:2000], 'inputSchema': sch})
    return out


def op_mcp_start(args):
    a = args if isinstance(args, dict) else {}
    sid = _mcp_id(a.get('id'))
    with MCP_LOCK:
        if sid in MCP_SERVERS:
            raise BridgeError('MCP 服务器已在运行：' + sid + '（先 /mcp/stop）')
        if len(MCP_SERVERS) >= MCP_MAX:
            raise BridgeError('同时运行的 MCP 服务器最多 %d 个' % MCP_MAX)
    command = str(a.get('command') or '').strip()
    if not command:
        raise BridgeError('缺少 command')
    cargs = [str(x) for x in (a.get('args') if isinstance(a.get('args'), list) else [])]
    _mcp_check_command(' '.join([command] + cargs))
    cwd = ROOT
    if a.get('cwd'):
        c = os.path.abspath(str(a.get('cwd')))
        if not os.path.isdir(c):
            raise BridgeError('cwd 不是已存在的目录：' + str(a.get('cwd')))
        cwd = c
    env = dict(os.environ)
    if isinstance(a.get('env'), dict):
        for k, v in a['env'].items():
            if re.match(r'^[A-Za-z_][A-Za-z0-9_]*$', str(k)):
                env[str(k)] = str(v)
    # 允许的特殊命令：__demo__ = 内置示例 MCP 服务器
    run_cmd = command
    run_args = list(cargs)
    if command == '__demo__':
        run_cmd = sys.executable
        run_args = [os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mcp_demo_server.py')]
    srv = McpServer(sid, run_cmd, run_args, cwd, env, display=command)
    with MCP_LOCK:
        MCP_SERVERS[sid] = srv
    try:
        init = srv.request('initialize', {
            'protocolVersion': str(a.get('protocolVersion') or '2025-06-18'),
            'capabilities': {},
            'clientInfo': {'name': 'wb-agent-bridge', 'version': VERSION},
        }, 30)
        srv.server_info = (init or {}).get('serverInfo') or {}
        srv.protocol_version = str((init or {}).get('protocolVersion') or '')
        srv._send({'jsonrpc': '2.0', 'method': 'notifications/initialized'})
        tools = []
        tools_err = ''
        try:
            tl = srv.request('tools/list', {}, 30)
            tools = _mcp_tools_norm((tl or {}).get('tools'))
        except Exception as ex:
            tools_err = str(ex)
        srv.tools = tools
        return {'ok': True, 'id': sid, 'serverInfo': srv.server_info, 'protocolVersion': srv.protocol_version,
                'tools': tools, 'toolsError': tools_err, 'cwd': cwd}
    except Exception as ex:
        with MCP_LOCK:
            MCP_SERVERS.pop(sid, None)
        srv.kill()
        raise BridgeError('MCP 握手失败：' + str(ex) + ('｜stderr：' + srv.stderr_tail[-400:] if srv.stderr_tail else ''))


def op_mcp_rpc(args):
    a = args if isinstance(args, dict) else {}
    srv = _mcp_srv(a.get('id'))
    method = str(a.get('method') or '').strip()
    if not method:
        raise BridgeError('缺少 method')
    try:
        timeout = int(a.get('timeout') or (MCP_TIMEOUT if method == 'tools/call' else 30000))
    except Exception:
        timeout = 30000
    timeout = max(1, min(300, timeout // 1000 if timeout > 1000 else timeout))
    params = a.get('params') if isinstance(a.get('params'), dict) else {}
    result = srv.request(method, params, timeout)
    if method == 'tools/list' and isinstance(result, dict) and isinstance(result.get('tools'), list):
        srv.tools = _mcp_tools_norm(result.get('tools'))
    return {'ok': True, 'id': srv.id, 'result': result}


def op_mcp_call(args):
    a = args if isinstance(args, dict) else {}
    srv = _mcp_srv(a.get('id'))
    tool = str(a.get('tool') or '').strip()
    if not tool:
        raise BridgeError('缺少 tool')
    try:
        timeout = int(a.get('timeout') or MCP_TIMEOUT)
    except Exception:
        timeout = MCP_TIMEOUT
    timeout = max(1, min(300, timeout // 1000 if timeout > 1000 else timeout))
    tool_args = a.get('arguments') if isinstance(a.get('arguments'), dict) else {}
    result = srv.request('tools/call', {'name': tool, 'arguments': tool_args}, timeout)
    parts = []
    if isinstance(result, dict) and isinstance(result.get('content'), list):
        for c in result.get('content'):
            if not isinstance(c, dict):
                continue
            ct = c.get('type')
            if ct == 'text':
                parts.append(str(c.get('text') if c.get('text') is not None else ''))
            elif ct == 'image':
                n = len(str(c.get('data') or '')) * 3 // 4 // 1024
                parts.append('[图片 %s%s]' % (str(c.get('mimeType') or 'image'), ('，约 %dKB' % n) if n else ''))
            elif ct == 'resource':
                rsrc = c.get('resource') if isinstance(c.get('resource'), dict) else {}
                parts.append('[资源 %s]%s' % (str(rsrc.get('uri') or ''), ('\n' + str(rsrc.get('text'))) if rsrc.get('text') else ''))
            else:
                parts.append('[' + str(ct or '内容') + ']')
    text = '\n\n'.join(parts) or '（工具没有返回文本内容）'
    return {'ok': True, 'id': srv.id, 'tool': tool, 'isError': bool(isinstance(result, dict) and result.get('isError')),
            'text': trunc_out(text)[:MAX_OUT], 'result': result}


def op_mcp_stop(args):
    a = args if isinstance(args, dict) else {}
    sid = _mcp_id(a.get('id'))
    with MCP_LOCK:
        srv = MCP_SERVERS.pop(sid, None)
    if not srv:
        return {'ok': True, 'id': sid, 'already': True}
    srv.kill()
    return {'ok': True, 'id': sid}


def op_mcp_status(args=None):
    with MCP_LOCK:
        items = [s.status() for s in MCP_SERVERS.values()]
    return {'ok': True, 'servers': items}


def mcp_kill_all():
    with MCP_LOCK:
        items = list(MCP_SERVERS.values())
        MCP_SERVERS.clear()
    for s in items:
        s.kill()


# ---------------- 0.28：补上 env-report 缺口（运行时 / 持久会话 / 后台任务 / 快照差异） ----------------
def _which(name):
    try:
        return shutil.which(name) or ''
    except Exception:
        return ''


def _quick_exec(cmd_list, timeout=6):
    try:
        p = subprocess.run(cmd_list, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
        return p.returncode, decode_bytes(p.stdout).strip(), decode_bytes(p.stderr).strip()
    except Exception as ex:
        return -1, '', str(ex)


RUNTIME_CACHE = {'t': 0, 'data': None}


def get_runtime(force=False):
    now = time.time()
    if not force and RUNTIME_CACHE['data'] is not None and now - RUNTIME_CACHE['t'] < 60:
        return RUNTIME_CACHE['data']
    rt = {'os': platform.system(), 'platform': platform.system(), 'shell': SHELL_LABEL or '', 'version': VERSION,
          'electron': False, 'desktop': False, 'browser': False, 'clipboard': False, 'screen': False}
    rt['python'] = {'ok': True, 'version': platform.python_version(), 'path': sys.executable, 'args': [], 'via': '当前桥接解释器'}
    node = {'ok': False, 'version': '', 'path': '', 'via': ''}
    nb = os.environ.get('WB_NODE') or _which('node')
    if nb and os.path.exists(nb):
        code, out, err = _quick_exec([nb, '-v'])
        if code == 0:
            node = {'ok': True, 'version': out.strip().lstrip('vV'), 'path': nb, 'via': 'PATH'}
    rt['node'] = node
    git = {'ok': False, 'version': '', 'path': ''}
    gb = _which('git')
    if gb:
        code, out, err = _quick_exec([gb, '--version'])
        if code == 0 and 'git version' in out.lower():
            git = {'ok': True, 'version': re.sub(r'^git version\s*', '', out.strip(), flags=re.I), 'path': gb}
    rt['git'] = git
    npm = _which('npm')
    rt['npm'] = {'ok': bool(npm), 'path': npm or ''}
    RUNTIME_CACHE['t'] = now
    RUNTIME_CACHE['data'] = rt
    return rt


def op_runtime(args=None):
    args = args if isinstance(args, dict) else {}
    out = {'ok': True}
    out.update(get_runtime(bool(args.get('refresh'))))
    return out


def _run_proc(cmdline, cwd=None, timeout=60, env_extra=None):
    try:
        timeout = max(1, min(300, float(timeout or 60)))
    except Exception:
        timeout = 60
    env = dict(os.environ)
    if env_extra:
        env.update(env_extra)
    proc = None
    try:
        proc = subprocess.Popen(cmdline, cwd=cwd or ROOT, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            out_b, err_b = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            try:
                if os.name == 'nt':
                    subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                else:
                    proc.kill()
            except Exception:
                pass
            try:
                out_b, err_b = proc.communicate(timeout=3)
            except Exception:
                out_b, err_b = b'', b''
            return {'ok': False, 'code': -1, 'stdout': trunc_out(decode_bytes(out_b)),
                    'stderr': trunc_out(decode_bytes(err_b)) + ('\n命令超时（%ds），已被终止' % int(timeout)), 'timedOut': True}
        return {'ok': proc.returncode == 0, 'code': proc.returncode, 'stdout': trunc_out(decode_bytes(out_b)),
                'stderr': trunc_out(decode_bytes(err_b)), 'timedOut': False}
    except Exception as ex:
        return {'ok': False, 'code': -1, 'stdout': '', 'stderr': '启动失败：%s' % ex, 'timedOut': False}


def _run_cwd(args):
    cwd = ROOT
    if args.get('cwd') is not None and str(args.get('cwd')).strip() != '':
        cwd = safe_path(str(args.get('cwd')))
        if not os.path.isdir(cwd):
            raise BridgeError('工作目录不存在（或不是文件夹）：' + str(args.get('cwd')))
    return cwd


def op_run_node(args):
    rt = get_runtime()
    node = rt.get('node') or {}
    if not node.get('ok'):
        return {'ok': False, 'error': '这台机器上没有找到 Node.js（Python 桥接只能用系统 PATH 里的 node）。可以改用桌面端内置 Node，或用 run_js / run_python。'}
    options = [str(x) for x in args.get('options')] if isinstance(args.get('options'), list) else []
    rest = [str(x) for x in args.get('args')] if isinstance(args.get('args'), list) else []
    code_s = args.get('code')
    if code_s is not None and str(code_s).strip() != '':
        argv = options + ['-e', str(code_s)] + rest
    elif args.get('path'):
        argv = options + [safe_path(str(args.get('path')), must_exist=True)] + rest
    else:
        return {'ok': False, 'error': '需要 path（工作区里的 .js 文件）或 code（内联脚本）'}
    res = _run_proc([node['path']] + argv, cwd=_run_cwd(args), timeout=args.get('timeout') or 60)
    res['runtime'] = 'node ' + str(node.get('version') or '') + '（PATH）'
    return res


def op_run_python(args):
    options = [str(x) for x in args.get('options')] if isinstance(args.get('options'), list) else []
    rest = [str(x) for x in args.get('args')] if isinstance(args.get('args'), list) else []
    code_s = args.get('code')
    if code_s is not None and str(code_s).strip() != '':
        argv = ['-u'] + options + ['-c', str(code_s)] + rest
    elif args.get('path'):
        argv = ['-u'] + options + [safe_path(str(args.get('path')), must_exist=True)] + rest
    else:
        return {'ok': False, 'error': '需要 path 或 code'}
    res = _run_proc([sys.executable] + argv, cwd=_run_cwd(args), timeout=args.get('timeout') or 60,
                    env_extra={'PYTHONIOENCODING': 'utf-8', 'PYTHONUTF8': '1'})
    res['runtime'] = 'Python ' + platform.python_version() + '（桥接解释器）'
    return res


# ---------------- 持久 shell 会话（run_command 的 session 参数） ----------------
SESSIONS = {}
SESS_LOCK = threading.Lock()


class ShellSession(object):
    def __init__(self, sid):
        self.id = sid
        self.alive = False
        self.lock = threading.Lock()
        self.cv = threading.Condition()
        self.buf = ''
        self.child = None
        self.is_ps = 'power' in (SHELL_LABEL or '').lower()
        label = (SHELL_LABEL or '').lower()
        if self.is_ps:
            cmdline = [SHELL_CMD[0], '-NoLogo', '-NoProfile', '-Command', '-']
        elif label.startswith('cmd'):
            cmdline = None
        else:
            cmdline = [SHELL_CMD[0], '--norc', '--noprofile']
        if not cmdline:
            return
        env = dict(os.environ)
        env['PYTHONIOENCODING'] = 'utf-8'
        env['PYTHONUTF8'] = '1'
        env.setdefault('LANG', 'C.UTF-8')
        try:
            self.child = subprocess.Popen(cmdline, cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                          stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace', bufsize=1)
        except Exception:
            self.child = None
            return
        self.alive = True
        threading.Thread(target=self._reader, daemon=True).start()
        if self.is_ps:
            try:
                self.child.stdin.write('[Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Console]::OutputEncoding;\n')
                self.child.stdin.flush()
            except Exception:
                pass

    def _reader(self):
        try:
            for line in self.child.stdout:
                with self.cv:
                    self.buf += line
                    if len(self.buf) > 300000:
                        self.buf = self.buf[-150000:]
                    self.cv.notify_all()
        except Exception:
            pass
        finally:
            with self.cv:
                self.alive = False
                self.cv.notify_all()

    def kill(self):
        try:
            if os.name == 'nt':
                subprocess.run(['taskkill', '/PID', str(self.child.pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                self.child.kill()
        except Exception:
            pass


def _get_session(sid):
    sid = (str(sid or 'default').strip() or 'default')[:40]
    with SESS_LOCK:
        s = SESSIONS.get(sid)
        if s is not None and not s.alive:
            SESSIONS.pop(sid, None)
            s = None
        if s is None:
            s = ShellSession(sid)
            if s.child is None:
                raise BridgeError('没有可用的 bash / powershell，无法开启持久会话')
            SESSIONS[sid] = s
        return s


def shell_session_exec(sid, cmd, timeout, cwd_rel):
    if NO_SHELL or not SHELL_CMD:
        raise BridgeError('命令执行已禁用（--no-shell）')
    s = _get_session(sid)
    tok = 'wbt' + ''.join(random.choice('abcdefghijklmnopqrstuvwxyz0123456789') for _ in range(8))
    with s.lock:
        s.buf = ''
        prefix = ''
        if cwd_rel is not None and str(cwd_rel).strip() != '':
            full = safe_path(str(cwd_rel))
            if not os.path.isdir(full):
                raise BridgeError('工作目录不存在（或不是文件夹）：' + str(cwd_rel))
            if s.is_ps:
                prefix = 'Set-Location -LiteralPath "%s"\n' % full.replace('"', '`"')
            else:
                prefix = 'cd "%s"\n' % full.replace('\\', '/')
        if s.is_ps:
            marker = ('$__wb_ok=$?; $__wb_ec=$LASTEXITCODE; Write-Output ("__WBDONE_%s__" + $(if($__wb_ok){0}else{1}) + "__" + $(if($__wb_ec){$__wb_ec}else{0}) + "__"); $global:LASTEXITCODE=0\n' % tok)
        else:
            marker = ("__wb_ec=$?; printf '\\n__WBDONE_%s__%%s__%%s__\\n' \"$__wb_ec\" \"$__wb_ec\"\n" % tok)
        try:
            s.child.stdin.write(prefix + rewrite_nested_ps(cmd) + '\n' + marker)
            s.child.stdin.flush()
        except Exception:
            with SESS_LOCK:
                SESSIONS.pop(s.id, None)
            s.kill()
            raise BridgeError('持久会话写入失败（可能已经退出，下次会自动新开）')
        pat = re.compile(r'__WBDONE_%s__(\d+)__(-?\d+)__' % re.escape(tok))
        deadline = time.time() + timeout
        with s.cv:
            while True:
                m = pat.search(s.buf)
                if m:
                    body = s.buf[:m.start()].replace('\r\n', '\n').strip('\n')
                    flag = int(m.group(1))
                    ec = int(m.group(2))
                    code = 0 if flag == 0 else (ec or 1)
                    return {'ok': code == 0, 'code': code, 'stdout': trunc_out(body), 'stderr': '', 'timedOut': False, 'session': s.id}
                if not s.alive:
                    with SESS_LOCK:
                        SESSIONS.pop(s.id, None)
                    return {'ok': False, 'code': -1, 'stdout': trunc_out(s.buf.replace('\r\n', '\n')),
                            'stderr': '持久会话意外退出（可能执行了 exit）', 'timedOut': False, 'session': s.id}
                left = deadline - time.time()
                if left <= 0:
                    s.kill()
                    with SESS_LOCK:
                        SESSIONS.pop(s.id, None)
                    return {'ok': False, 'code': -1, 'stdout': trunc_out(s.buf[:MAX_OUT * 2]),
                            'stderr': '命令超时（%ds），持久会话已重置（下次会自动新开一个）' % int(timeout), 'timedOut': True, 'session': s.id}
                s.cv.wait(min(left, 0.2))


# ---------------- 后台任务（job start / list / poll / wait / stop） ----------------
JOBS = {}
JOBS_LOCK = threading.Lock()
JOB_DIR = os.path.join(os.path.expanduser('~'), '.pixel-classroom', 'jobs')
JOB_SEQ = [0]


def _job_read_tail(path, max_chars):
    try:
        total = os.path.getsize(path)
    except Exception:
        return '', 0
    take = min(total, max(4096, max_chars * 4))
    try:
        with open(path, 'rb') as f:
            f.seek(total - take)
            data = f.read(take)
    except Exception:
        return '', total
    text = decode_bytes(data).replace('\r\n', '\n')
    if len(text) > max_chars:
        text = '…' + text[-max_chars:]
    return text, total


def _job_view(j, tail):
    if j.get('running') and j.get('proc') is not None and j['proc'].returncode is not None:
        j['running'] = False
        j['code'] = j['proc'].returncode
        j['endedAt'] = int(time.time() * 1000)
    out, out_bytes = _job_read_tail(j['outFile'], tail)
    err, err_bytes = _job_read_tail(j['errFile'], min(tail, 6000))
    now = int(time.time() * 1000)
    return {'ok': True, 'id': j['id'], 'name': j['name'], 'command': j['command'], 'cwd': j['cwd'], 'running': bool(j['running']), 'code': j['code'],
            'startedAt': j['startedAt'], 'endedAt': j['endedAt'], 'ms': (j['endedAt'] or now) - j['startedAt'],
            'stdout': out, 'stderr': err, 'outBytes': out_bytes, 'errBytes': err_bytes}


def _job_find(jid):
    with JOBS_LOCK:
        j = JOBS.get(str(jid or '').strip())
    if not j:
        raise BridgeError('找不到后台任务：%s（用 action:list 看有哪些任务）' % jid)
    return j


def op_job_start(args):
    if NO_SHELL or not SHELL_CMD:
        raise BridgeError('命令执行已禁用，无法启动后台任务')
    cmd = str(args.get('command') or args.get('cmd') or '').strip()
    if not cmd:
        raise BridgeError('缺少 command')
    blocked = check_command(cmd)
    if blocked:
        raise BridgeError(blocked)
    cwd = _run_cwd(args)
    os.makedirs(JOB_DIR, exist_ok=True)
    JOB_SEQ[0] += 1
    jid = 'j' + format(int(time.time() * 1000), 'x') + str(JOB_SEQ[0])
    out_file = os.path.join(JOB_DIR, jid + '.out.log')
    err_file = os.path.join(JOB_DIR, jid + '.err.log')
    env = dict(os.environ)
    env['PYTHONIOENCODING'] = 'utf-8'
    env['PYTHONUTF8'] = '1'
    fo = open(out_file, 'wb')
    fe = open(err_file, 'wb')
    try:
        proc = subprocess.Popen(SHELL_CMD + [rewrite_nested_ps(cmd)], cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=fo, stderr=fe)
    except Exception as ex:
        try:
            fo.close()
            fe.close()
        except Exception:
            pass
        raise BridgeError('启动后台任务失败：%s' % ex)
    j = {'id': jid, 'name': str(args.get('name') or '')[:60] or cmd[:40], 'command': cmd,
         'cwd': '' if os.path.realpath(cwd) == os.path.realpath(ROOT) else rel_of(cwd),
         'startedAt': int(time.time() * 1000), 'endedAt': 0, 'code': None, 'running': True, 'proc': proc,
         'outFile': out_file, 'errFile': err_file}

    def _watch():
        try:
            code = proc.wait()
        except Exception:
            code = -1
        j['running'] = False
        j['code'] = code
        j['endedAt'] = int(time.time() * 1000)
        for h in (fo, fe):
            try:
                h.close()
            except Exception:
                pass

    threading.Thread(target=_watch, daemon=True).start()
    with JOBS_LOCK:
        JOBS[jid] = j
    return {'ok': True, 'id': jid, 'name': j['name'], 'command': cmd, 'cwd': j['cwd'], 'startedAt': j['startedAt'], 'running': True}


def op_job_list(args=None):
    with JOBS_LOCK:
        items = sorted(list(JOBS.values()), key=lambda x: -(x.get('startedAt') or 0))
    out = []
    now = int(time.time() * 1000)
    for j in items[:60]:
        try:
            ob = os.path.getsize(j['outFile'])
        except Exception:
            ob = 0
        out.append({'id': j['id'], 'name': j['name'], 'command': j['command'], 'running': bool(j['running']), 'code': j['code'],
                    'startedAt': j['startedAt'], 'endedAt': j['endedAt'], 'ms': (j['endedAt'] or now) - j['startedAt'], 'outBytes': ob})
    return {'ok': True, 'items': out, 'dir': JOB_DIR}


def _job_tail(args):
    try:
        return max(200, min(30000, int(args.get('tail') or 5000)))
    except Exception:
        return 5000


def op_job_poll(args):
    return _job_view(_job_find(args.get('id')), _job_tail(args))


def op_job_wait(args):
    j = _job_find(args.get('id'))
    try:
        to = max(1, min(120, float(args.get('timeout') or 30)))
    except Exception:
        to = 30
    t0 = time.time()
    while j['running'] and time.time() - t0 < to:
        time.sleep(0.15)
    return _job_view(j, _job_tail(args))


def _job_kill(j):
    if j.get('running') and j.get('proc') is not None:
        try:
            if os.name == 'nt':
                subprocess.run(['taskkill', '/PID', str(j['proc'].pid), '/T', '/F'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                j['proc'].kill()
        except Exception:
            pass


def op_job_stop(args):
    j = _job_find(args.get('id'))
    if j['running']:
        _job_kill(j)
        t0 = time.time()
        while j['running'] and time.time() - t0 < 1.6:
            time.sleep(0.1)
        if j['running']:
            j['running'] = False
            j['endedAt'] = int(time.time() * 1000)
            j['code'] = -1
    return _job_view(j, _job_tail(args))


def jobs_kill_all():
    with JOBS_LOCK:
        items = list(JOBS.values())
    for j in items:
        _job_kill(j)


def sessions_kill_all():
    with SESS_LOCK:
        items = list(SESSIONS.values())
        SESSIONS.clear()
    for s in items:
        s.kill()


# ---------------- 快照差异（unified diff，基于 difflib） ----------------
def op_snap_diff(args):
    import difflib
    args = args if isinstance(args, dict) else {}
    lst = snap_list_raw()
    if not lst:
        raise BridgeError('还没有任何快照，没法比较差异（写 / 改文件 / 跑命令前会自动存快照，也可以先调 snapshot_workspace）')
    id_a = str(args.get('id') or '').strip() or lst[0]['id']
    ma = None
    for x in lst:
        if x.get('id') == id_a:
            ma = x
            break
    if ma is None:
        raise BridgeError('找不到快照：' + id_a)
    mb = None
    if args.get('id_b'):
        want_b = str(args.get('id_b')).strip()
        for x in lst:
            if x.get('id') == want_b:
                mb = x
                break
        if mb is None:
            raise BridgeError('找不到快照：' + want_b)

    def _map_of(m):
        mp = {}
        for f in (m.get('files') or []):
            if f.get('dir'):
                continue
            mp[f['path']] = {'exists': bool(f.get('existed')), 'blob': f.get('blob'),
                             'skipped': bool(f.get('skipped')) or (bool(f.get('existed')) and f.get('blob') is None),
                             'size': f.get('size') or 0}
        return mp

    old_map = _map_of(ma)
    if mb is not None:
        new_map = _map_of(mb)
    else:
        new_map = {}
        extra = []
        _snap_walk(ROOT, '', extra, {'bytes': 0, 'truncated': False})
        for f in extra:
            new_map[f['path']] = {'exists': True, 'src': f.get('src') or '', 'blob': None,
                                  'skipped': bool(f.get('skipped')) or not f.get('src'), 'size': f.get('size') or 0}

    def _blob(m, f):
        try:
            with open(os.path.join(SNAP_DIR, m['id'], 'blobs', str(f.get('blob'))), 'rb') as fp:
                return fp.read()
        except Exception:
            return None

    files = []
    diff_all = ''
    truncated = False
    total = add_n = del_n = 0
    for p in sorted(set(list(old_map.keys()) + list(new_map.keys()))):
        old = old_map.get(p)
        new = new_map.get(p)
        was = bool(old and old.get('exists'))
        now = bool(new and new.get('exists'))
        if not was and not now:
            continue
        status = 'added' if (not was and now) else ('removed' if (was and not now) else None)
        old_buf = _blob(ma, old) if (was and old and not old.get('skipped')) else None
        new_buf = None
        if now and new:
            if mb is not None:
                if not new.get('skipped'):
                    new_buf = _blob(mb, new)
            elif not new.get('skipped') and new.get('src'):
                try:
                    if os.path.getsize(new['src']) <= SNAP_FILE_MAX:
                        with open(new['src'], 'rb') as fp:
                            new_buf = fp.read()
                except Exception:
                    new_buf = None
        if status is None:
            if old_buf is not None and new_buf is not None:
                status = 'same' if old_buf == new_buf else 'changed'
            elif old_buf is None and new_buf is None:
                status = 'same' if (old or {}).get('size') == (new or {}).get('size') else 'changed'
            else:
                status = 'changed'
        if status == 'same':
            continue
        total += 1
        info = {'path': p, 'status': status, 'add': 0, 'del': 0, 'binary': False, 'note': ''}
        if status == 'changed' and old_buf is not None and new_buf is not None and (b'\x00' in old_buf[:4096] or b'\x00' in new_buf[:4096]):
            info['binary'] = True
            info['note'] = '二进制文件（%d → %d 字节）' % (len(old_buf), len(new_buf))
        elif old_buf is not None or new_buf is not None:
            old_raw = old_buf or b''
            new_raw = new_buf or b''
            if len(old_raw) > 240000 or len(new_raw) > 240000:
                info['note'] = '文件过大，未逐行比较'
            else:
                old_t = old_raw.decode('utf-8', 'replace').replace('\r\n', '\n').split('\n')
                new_t = new_raw.decode('utf-8', 'replace').replace('\r\n', '\n').split('\n')
                ud = []
                a = 0
                d = 0
                for line in difflib.unified_diff(old_t, new_t, fromfile='a/' + p, tofile='b/' + p, lineterm='', n=3):
                    if line.startswith('---') or line.startswith('+++'):
                        ud.append(line)
                        continue
                    if line.startswith('+'):
                        a += 1
                    elif line.startswith('-'):
                        d += 1
                    ud.append(line)
                info['add'] = a
                info['del'] = d
                add_n += a
                del_n += d
                if ud:
                    piece = '\n'.join(ud) + '\n'
                    if len(diff_all) + len(piece) <= 28000:
                        diff_all += piece
                    else:
                        truncated = True
        else:
            info['note'] = '文件过大或未纳入快照内容，无法逐行比较'
        if len(files) < 150:
            files.append(info)
    return {'ok': True, 'base': {'id': ma['id'], 'label': ma.get('label') or '', 't': ma.get('t') or 0, 'kind': ma.get('kind') or ''},
            'target': ({'id': mb['id'], 'label': mb.get('label') or '', 't': mb.get('t') or 0} if mb is not None else None),
            'total': total, 'add': add_n, 'del': del_n, 'files': files, 'diff': diff_all, 'truncated': truncated}


def _desktop_only(name):
    return {'ok': False, 'error': name + ' 需要桌面端（Electron）内置桥接；Python 桥接不支持这一项。可以改用 启动桌面端.bat 打开桌面端，或换用 check_page / run_js 等已有工具。'}


def op_browser_check(args=None):
    return _desktop_only('真实浏览器验证（browser）')


def op_clip(args=None):
    return _desktop_only('剪贴板（clipboard）')


def op_screen_shot(args=None):
    return _desktop_only('整屏截图（screen_shot）')


def op_read_pdf(args=None):
    return _desktop_only('PDF 文本提取（read_pdf）')


OPS = {
    '/fs/list': op_list, '/fs/read': op_read, '/fs/write': op_write, '/fs/edit': op_edit,
    '/fs/delete': op_delete, '/fs/move': op_move, '/fs/search': op_fs_search,
    '/exec': op_exec, '/fetch': op_fetch, '/search': op_search,
    '/snap/list': op_snap_list, '/snap/create': op_snap_create, '/snap/restore': op_snap_restore, '/snap/delete': op_snap_delete,
    '/mcp/start': op_mcp_start, '/mcp/rpc': op_mcp_rpc, '/mcp/call': op_mcp_call, '/mcp/stop': op_mcp_stop, '/mcp/status': op_mcp_status,
    # 0.28：补上 env-report 缺口
    '/runtime': op_runtime, '/run/node': op_run_node, '/run/python': op_run_python,
    '/job/start': op_job_start, '/job/list': op_job_list, '/job/poll': op_job_poll, '/job/wait': op_job_wait, '/job/stop': op_job_stop,
    '/snap/diff': op_snap_diff, '/browser/check': op_browser_check, '/clip': op_clip, '/screen/shot': op_screen_shot, '/pdf/text': op_read_pdf,
}


class Handler(BaseHTTPRequestHandler):
    server_version = 'WBAgentBridge/' + VERSION
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        try:
            sys.stderr.write('[bridge] ' + (fmt % args) + '\n')
        except Exception:
            pass

    def _origin(self):
        o = self.headers.get('Origin')
        if o is None:
            return None  # 非浏览器（curl / 本机脚本）
        if o == 'null':
            return 'null'  # file:// 双击打开
        if re.match(r'^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$', o):
            return o
        return ''

    def _origin_ok(self):
        o = self._origin()
        return o is None or o != ''

    def _cors(self):
        o = self._origin()
        if o:
            self.send_header('Access-Control-Allow-Origin', o)
            self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Goog-Api-Key, Anthropic-Version, Anthropic-Dangerous-Direct-Browser-Access')
        self.send_header('Access-Control-Max-Age', '600')

    def _json(self, obj, status=200, close=False):
        raw = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self._cors()
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        if close:
            self.send_header('Connection', 'close')
            self.close_connection = True
        self.end_headers()
        try:
            self.wfile.write(raw)
        except Exception:
            pass

    def _reject_origin(self, drain=False):
        if drain:
            try:
                n = int(self.headers.get('Content-Length') or 0)
                if 0 < n <= 8 * 1024 * 1024:
                    self.rfile.read(n)
            except Exception:
                pass
        self._json({'ok': False, 'error': 'Origin 不被允许：本地桥接只接受 file:// 或本机 127.0.0.1 / localhost 页面'}, 403, True)

    def do_OPTIONS(self):
        if not self._origin_ok():
            self.send_response(403)
            self.send_header('Content-Length', '0')
            self.send_header('Connection', 'close')
            self.close_connection = True
            self.end_headers()
            return
        self.send_response(204)
        self._cors()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def _body(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except Exception:
            n = 0
        if n <= 0:
            return {}
        raw = self.rfile.read(min(n, 8 * 1024 * 1024))
        try:
            o = json.loads(raw.decode('utf-8', 'replace') or '{}')
            return o if isinstance(o, dict) else {}
        except Exception:
            raise BridgeError('请求体不是合法 JSON')

    def do_GET(self):
        if not self._origin_ok():
            return self._reject_origin()
        u = urllib.parse.urlparse(self.path)
        path = u.path.rstrip('/') or '/'
        q = urllib.parse.parse_qs(u.query)
        if path == '/health' or path == '/':
            return self._json({
                'ok': True, 'name': 'wb-agent-bridge', 'version': VERSION, 'root': ROOT,
                'platform': platform.system(), 'release': platform.release(),
                'shell': SHELL_LABEL or 'none', 'shellEnabled': not NO_SHELL,
                'execGuard': True, 'audit': len(AUDIT_RING),
                'snapshot': True, 'snapDir': SNAP_DIR, 'snapCount': len(snap_list_raw()), 'mcp': True, 'mcpCount': len(MCP_SERVERS),
                'python': platform.python_version(), 'time': int(time.time()),
            })
        if path == '/audit':
            try:
                lim = int((q.get('limit') or ['100'])[0])
            except Exception:
                lim = 100
            lim = max(1, min(AUDIT_MAX, lim))
            return self._json({'ok': True, 'items': AUDIT_RING[-lim:], 'file': AUDIT_FILE or '', 'total': len(AUDIT_RING)})
        if path == '/fs/download':
            try:
                rel = (q.get('path') or [''])[0]
                full = safe_path(rel, must_exist=True)
                if not os.path.isfile(full):
                    raise BridgeError('不是文件：' + rel)
                with open(full, 'rb') as f:
                    data = f.read()
                self.send_response(200)
                self._cors()
                self.send_header('Content-Type', 'application/octet-stream')
                fn = urllib.parse.quote(os.path.basename(full))
                self.send_header('Content-Disposition', "attachment; filename*=UTF-8''" + fn)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except BridgeError as ex:
                self._json({'ok': False, 'error': str(ex)})
            except Exception as ex:
                self._json({'ok': False, 'error': str(ex)}, 500)
            return
        self._json({'ok': False, 'error': '未知接口：' + path}, 404)

    def do_POST(self):
        if not self._origin_ok():
            return self._reject_origin(drain=True)
        u = urllib.parse.urlparse(self.path)
        path = u.path.rstrip('/') or '/'
        t0 = time.time()
        args = {}
        try:
            args = self._body()
            fn = OPS.get(path)
            if not fn:
                raise BridgeError('未知接口：' + path)
            res = fn(args)
            if not isinstance(res, dict):
                res = {'ok': True, 'result': res}
            if path in OPS:
                ok = res.get('ok') is not False
                audit_push(path, args, ok, '' if ok else str(res.get('error') or res.get('stderr') or ''), (time.time() - t0) * 1000)
            return self._json(res)
        except BridgeError as ex:
            if path in OPS:
                audit_push(path, args, False, str(ex), (time.time() - t0) * 1000)
            return self._json({'ok': False, 'error': str(ex)})
        except Exception as ex:
            if path in OPS:
                audit_push(path, args, False, str(ex), (time.time() - t0) * 1000)
            return self._json({'ok': False, 'error': '桥接内部错误：' + str(ex)}, 500)


def detect_shell():
    if NO_SHELL:
        return None, ''
    if os.name == 'nt':
        cands = []
        wb = shutil.which('bash')
        if wb:
            cands.append(wb)
        for p in (r'C:\Program Files\Git\bin\bash.exe', r'C:\Program Files\Git\usr\bin\bash.exe',
                  r'C:\Program Files (x86)\Git\bin\bash.exe', os.path.expandvars(r'%LOCALAPPDATA%\Programs\Git\bin\bash.exe')):
            if os.path.isfile(p):
                cands.append(p)
        if cands:
            return [cands[0], '-c'], 'bash (Git Bash)'
        ps = shutil.which('powershell') or shutil.which('pwsh')
        if ps:
            return [ps, '-NoProfile', '-NonInteractive', '-Command',
                    '$OutputEncoding=[Console]::OutputEncoding=[Text.Encoding]::UTF8; '], 'powershell'
        return [os.environ.get('COMSPEC', 'cmd.exe'), '/c'], 'cmd'
    sh = '/bin/bash' if os.path.isfile('/bin/bash') else (shutil.which('bash') or '/bin/sh')
    return [sh, '-c'], os.path.basename(sh)


def main():
    global ROOT, SHELL_CMD, SHELL_LABEL, NO_SHELL, AUDIT_FILE, SNAP_DIR
    ap = argparse.ArgumentParser(description='AI 卡册工作台 · 本地工具桥接（只监听 127.0.0.1）')
    ap.add_argument('--root', default=None, help='AI 可操作的工作区根目录（默认：工作台文件夹/agent-workspace）')
    ap.add_argument('--port', type=int, default=8766, help='监听端口（默认 8766）')
    ap.add_argument('--host', default='127.0.0.1', help='监听地址（默认 127.0.0.1）')
    ap.add_argument('--no-shell', action='store_true', help='禁止执行 shell 命令（只允许文件、抓取、搜索）')
    ap.add_argument('--audit', default=None, help='审计日志文件（JSONL，默认 ~/.pixel-classroom/bridge-audit.log）')
    ap.add_argument('--snap-dir', default=None, help='文件快照存放目录（默认 ~/.pixel-classroom/snapshots）')
    a = ap.parse_args()
    AUDIT_FILE = a.audit or os.path.join(os.path.expanduser('~'), '.pixel-classroom', 'bridge-audit.log')
    SNAP_DIR = a.snap_dir or os.path.join(os.path.expanduser('~'), '.pixel-classroom', 'snapshots')
    here = os.path.dirname(os.path.abspath(__file__))
    root = a.root or os.path.join(here, '..', 'agent-workspace')
    root = os.path.realpath(root)
    os.makedirs(root, exist_ok=True)
    ROOT = root
    NO_SHELL = bool(a.no_shell)
    SHELL_CMD, SHELL_LABEL = detect_shell()
    if ROOT not in sys.path:
        sys.path.insert(0, ROOT)
    server = ThreadingHTTPServer((a.host, a.port), Handler)
    server.daemon_threads = True
    print('=' * 58)
    print('  AI 卡册工作台 · 本地工具桥接 v' + VERSION)
    print('  地址   : http://%s:%d' % (a.host, a.port))
    print('  工作区 : ' + ROOT)
    print('  命令   : ' + (SHELL_LABEL if SHELL_CMD else '已禁用（--no-shell）'))
    print('  使用   : 打开工作台 → 右上角「🗂 工作区」→ 连接检测')
    print('  停止   : Ctrl+C')
    print('=' * 58, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n已停止。')
    finally:
        try:
            mcp_kill_all()
        except Exception:
            pass
        try:
            jobs_kill_all()
        except Exception:
            pass
        try:
            sessions_kill_all()
        except Exception:
            pass
        try:
            server.server_close()
        except Exception:
            pass


if __name__ == '__main__':
    main()
