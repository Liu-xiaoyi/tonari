#!/usr/bin/env node
/* =========================================================
   Tonari · 开源仓库自检（无需安装依赖）
   跑法：node scripts/check.mjs
   检查：
   1) 关键 JS 语法（node --check）
   2) JSON 文件可解析（desktop/package.json 等）
   3) 版本号 5 处是否一致
   4) 暂存区 / 工作树里是否混入受限文件（exe、node_modules、原立绘 png、clips webm）
   5) 仓库文本里是否疑似出现 API Key（sk-… / ghp_… / AIza… 等）
   6) 可选：按本机外部词表扫描（词表不进仓库；设置 TONARI_BANNED_FILE 才跑）
   7) 必需的开源文档是否存在
   ========================================================= */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);

let pass = 0, fail = 0;
const ok = (cond, msg, extra) => {
  if (cond) { pass++; console.log('  ok   ' + msg); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '  → ' + extra : '')); }
};

console.log('== 1. JS 语法 ==');
const jsFiles = [];
function walk(dir, rel, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'dist') continue;
    const p = path.join(dir, ent.name);
    const r = rel ? rel + '/' + ent.name : ent.name;
    if (ent.isDirectory()) walk(p, r, out);
    else if (/\.(js|mjs)$/.test(ent.name)) out.push(r);
  }
}
for (const d of ['js', 'desktop', 'scripts', 'bridge', 'tests']) {
  if (fs.existsSync(d)) walk(d, d, jsFiles);
}
let syntaxBad = 0;
for (const f of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { syntaxBad++; console.log('       ' + f + ': ' + (r.stderr || '').split('\n')[0]); }
}
ok(syntaxBad === 0, `JS 语法检查（${jsFiles.length} 个文件）`);

console.log('== 2. JSON 可解析 ==');
for (const f of ['desktop/package.json', 'desktop/package-lock.json']) {
  let good = false;
  try { JSON.parse(fs.readFileSync(f, 'utf8')); good = true; } catch (e) {}
  ok(good, f + ' 可解析');
}

console.log('== 3. 版本号一致 ==');
const read = (f) => fs.readFileSync(f, 'utf8');
const ver = {
  'js/settings.js': (read('js/settings.js').match(/const VERSION = '([^']+)'/) || [])[1],
  'desktop/main.js': (read('desktop/main.js').match(/const APP_VERSION = '([^']+)'/) || [])[1],
  'desktop/node-bridge.js': (read('desktop/node-bridge.js').match(/const VERSION = '([^']+)'/) || [])[1],
  'desktop/package.json': JSON.parse(read('desktop/package.json')).version,
  'bridge/agent_bridge.py': (read('bridge/agent_bridge.py').match(/VERSION = '([^']+)'/) || [])[1],
};
const vers = Object.values(ver);
ok(vers.every(Boolean) && new Set(vers).size === 1, '5 处版本号一致：' + vers.join(' / '));

console.log('== 4. 受限文件未入库 ==');
const forbidden = [
  [/(^|\/)desktop\/node_modules\//, 'node_modules'],
  [/(^|\/)desktop\/dist\//, 'desktop/dist'],
  [/\.exe$/i, '.exe'],
  [/(^|\/)assets\/chars\/[^/]+\.png$/i, 'assets/chars/*.png（版权不明的原立绘）'],
  [/(^|\/)desktop\/clips\/[^/]+\.webm$/i, 'desktop/clips/*.webm（自备动作视频，不入库）'],
  [/(^|\/)_p0\d+\//, '_p0xx 临时目录'],
];
let gitList = [];
let inGit = false;
try {
  gitList = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  inGit = true;
} catch (e) {}
if (inGit) {
  const bad = gitList.filter((f) => forbidden.some(([re]) => re.test(f)));
  ok(bad.length === 0, `git 已跟踪 ${gitList.length} 个文件，无受限文件`, bad.slice(0, 5).join(', '));
  const big = [];
  for (const f of gitList) {
    try { const s = fs.statSync(f).size; if (s > 50 * 1024 * 1024) big.push(f + ' ' + (s / 1048576).toFixed(1) + 'MB'); } catch (e) {}
  }
  ok(big.length === 0, '没有 >50 MiB 的已跟踪文件', big.join(', '));
} else {
  console.log('  skip 未检测到 git 仓库，跳过已跟踪文件检查');
}
const workForbidden = [];
for (const [d, ext] of [['assets/chars', '.png'], ['desktop/clips', '.webm']]) {
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) {
    if (f.toLowerCase().endsWith(ext)) workForbidden.push(d + '/' + f);
  }
}
console.log('  info 本机存在 ' + workForbidden.filter((f) => f.endsWith('.png')).length + ' 张立绘 png、' +
  workForbidden.filter((f) => f.endsWith('.webm')).length + ' 段桌宠 webm（被 .gitignore 忽略属正常）');

console.log('== 5. 密钥扫描（已跟踪文本） ==');
const secretRe = /sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/;
const skipExt = /\.(png|jpg|jpeg|ico|gif|webm|exe|zip|pdf|woff2?)$/i;
let secretHits = [];
for (const f of gitList) {
  if (skipExt.test(f) || f === 'desktop/package-lock.json' || f === 'scripts/check.mjs') continue;
  let s = '';
  try { s = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
  const m = s.match(secretRe);
  if (m) secretHits.push(f + ': ' + m[0].slice(0, 12) + '…');
}
ok(secretHits.length === 0, '未发现疑似密钥 / 私钥', secretHits.join('; '));

console.log('== 6. 命名洁净（可选；词表不随仓库分发） ==');
/* 0.35：以前这里硬编码了一份禁用词表（外部产品 / 框架名 / 个人实名），
   虽然用字符串拼接躲过了自检，但任何读脚本的人都能还原出词表本身——
   等于把要藏的东西写在了门上。现在仓库里不存任何词条，只支持从本机文件读：
     TONARI_BANNED_FILE=/path/to/words.txt node scripts/check.mjs
   每行一个词（# 开头为注释），按不区分大小写的子串匹配扫描已跟踪文本。 */
const bannedFile = process.env.TONARI_BANNED_FILE || '';
if (!bannedFile) {
  console.log('  skip 未设置 TONARI_BANNED_FILE（公开仓库不内置敏感词表）');
} else if (!fs.existsSync(bannedFile)) {
  console.log('  skip 词表文件不存在：' + bannedFile);
} else {
  const words = fs.readFileSync(bannedFile, 'utf8').split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('#'));
  const escapeRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /* 纯英文/数字词按词边界匹配（避免 3 个字母的词命中类名），含中文的直接子串 */
  const res = words.map((w) => /^[\x00-\x7F]+$/.test(w)
    ? new RegExp('(?<![A-Za-z0-9])' + escapeRe(w) + '(?![A-Za-z0-9])', 'i')
    : new RegExp(escapeRe(w), 'i'));
  const scanList = inGit ? gitList : (() => {
    const out = [];
    (function w(dir, rel) {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', '.git', 'dist'].includes(ent.name)) continue;
        const p = path.join(dir, ent.name);
        const r = rel ? rel + '/' + ent.name : ent.name;
        if (ent.isDirectory()) w(p, r);
        else out.push(r);
      }
    })('.', '');
    return out;
  })();
  const hits = [];
  for (const f of scanList) {
    if (skipExt.test(f) || f === 'desktop/package-lock.json') continue;
    let t = '';
    try { t = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
    for (const re of res) {
      const m = t.match(re);
      if (m) hits.push(f + ' → ' + m[0]);
    }
  }
  ok(hits.length === 0, '未命中本地词表（' + words.length + ' 条）', hits.slice(0, 6).join('; '));
}

console.log('== 7. 开源文档齐备 ==');
for (const f of ['LICENSE', 'README.md', 'README.en.md', 'README.ja.md', 'API_GUIDE.md', 'API_GUIDE.en.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md', 'CHANGELOG.md', 'docs/HOW_TO_PLAY.md', 'docs/HISTORY.md', 'tests/path-guard.test.mjs', 'tests/text-edit.test.mjs', 'tests/bridge-policy.test.mjs', 'tests/node-bridge.test.mjs', '.gitignore', '.github/workflows/release.yml']) {
  ok(fs.existsSync(f), f);
}

console.log('\n==== ' + pass + ' passed, ' + fail + ' failed ====');
process.exit(fail ? 1 : 0);
