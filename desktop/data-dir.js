/* =========================================================
   Tonari · 数据目录迁移工具（0.32）
   - 默认 userData：%APPDATA%\pixel-classroom-desktop
   - 若默认目录里有 data-location.json（{dir: "D:\\..."}），启动时在 app ready 之前把 userData 指过去
   - 切换目录：复制（排除缓存）→ 写指针 → 重启生效；恢复默认：删指针 → 重启
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');

const POINTER = 'data-location.json';
/* 复制时跳过的顶层缓存 / 临时目录（可以自动重建，不必搬） */
const SKIP = [
  'Cache', 'Code Cache', 'GPUCache', 'ShaderCache', 'GrShaderCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
  'blob_storage', 'Session Storage', 'preview-open', 'party-files', 'logs', 'Crashpad', 'Crash Reports',
  'Network Persistent State', 'TransportSecurity', 'Trust Tokens', 'Trust Tokens-journal', 'Cookies-journal'
];

function defaultUserDataPath(appData) {
  return path.join(String(appData || ''), 'pixel-classroom-desktop');
}
function readPointer(defaultDir) {
  try {
    const f = path.join(String(defaultDir || ''), POINTER);
    if (!fs.existsSync(f)) return '';
    const o = JSON.parse(fs.readFileSync(f, 'utf8') || '{}');
    if (o && typeof o.dir === 'string' && o.dir.trim()) return path.resolve(o.dir.trim());
  } catch (e) {}
  return '';
}
function writePointer(defaultDir, dir) {
  const d = String(defaultDir || '');
  if (!d) return false;
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, POINTER);
  if (!dir) {
    try { fs.unlinkSync(f); } catch (e) {}
    return true;
  }
  fs.writeFileSync(f, JSON.stringify({ v: 1, dir: path.resolve(String(dir)), at: new Date().toISOString() }, null, 2), 'utf8');
  return true;
}
function copyDir(src, dst, opts) {
  opts = opts || {};
  const skip = new Set(opts.skip || SKIP);
  const srcAbs = path.resolve(String(src || ''));
  const dstAbs = path.resolve(String(dst || ''));
  if (!srcAbs || !dstAbs) throw new Error('缺少源目录或目标目录');
  if (srcAbs === dstAbs) return { copied: 0, bytes: 0 };
  const rel = path.relative(srcAbs, dstAbs);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('目标目录不能位于源目录内部');
  fs.mkdirSync(dstAbs, { recursive: true });
  let copied = 0, bytes = 0, skipped = 0;
  (function walk(s, d, depth) {
    let ents = [];
    try { ents = fs.readdirSync(s, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of ents) {
      if (depth === 0 && skip.has(ent.name)) continue;
      if (depth === 0 && ent.name === POINTER) continue; /* 不把指针文件本身复制进新目录 */
      if (ent.name === 'lockfile') continue;
      const sp = path.join(s, ent.name);
      const dp = path.join(d, ent.name);
      try {
        if (ent.isDirectory()) {
          fs.mkdirSync(dp, { recursive: true });
          walk(sp, dp, depth + 1);
        } else if (ent.isFile()) {
          const st = fs.statSync(sp);
          fs.copyFileSync(sp, dp);
          copied++; bytes += st.size;
        } else { skipped++; }
      } catch (e) { skipped++; }
    }
  })(srcAbs, dstAbs, 0);
  return { copied: copied, bytes: bytes, skipped: skipped };
}
function dirStats(dir) {
  let files = 0, bytes = 0;
  const skip = new Set(SKIP);
  (function walk(d, depth) {
    if (depth > 4) return;
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of ents) {
      const p = path.join(d, ent.name);
      try {
        if (ent.isDirectory()) { if (depth === 0 && skip.has(ent.name)) continue; walk(p, depth + 1); }
        else if (ent.isFile()) { files++; bytes += fs.statSync(p).size; }
      } catch (e) {}
    }
  })(String(dir || ''), 0);
  return { files: files, bytes: bytes };
}

module.exports = { POINTER, SKIP, defaultUserDataPath, readPointer, writePointer, copyDir, dirStats };
