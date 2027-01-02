#!/usr/bin/env node
/* =========================================================
   Tonari · 生成开源占位立绘（assets/chars/_placeholder/*.svg）
   - 干净 clone 不含 assets/chars/*.png（原立绘版权不明，已 .gitignore）
     时，前端会回退到这些 600×800 的占位图，卡册 / 工作台 / 剧情不破图。
   - 造型与配色全部为本项目原创（纯 SVG 几何绘制，不描任何现有作品），随项目以 MIT 授权；
     可以随时换成你自己的立绘（同名 3:4 PNG 放进 assets/chars/ 即可）。
   - 每位角色按 id 配一套发型 / 刘海 / 眼睛 / 领口 / 发饰，10 张各不相同。
   用法：node scripts/make-placeholders.mjs
   ========================================================= */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'chars', '_placeholder');
const src = fs.readFileSync(path.join(ROOT, 'js', 'characters.js'), 'utf8');

/* 从 characters.js 里按 id 顺序抽取 id / name / cn / role / accent / accent2 */
const chars = [];
const re = /id:\s*'([^']+)',[\s\S]*?name:\s*'([^']+)',\s*cn:\s*'([^']+)',\s*role:\s*'([^']+)'[\s\S]*?accent:\s*'([^']+)',\s*accent2:\s*'([^']+)'/g;
let m;
while ((m = re.exec(src))) chars.push({ id: m[1], name: m[2], cn: m[3], role: m[4], accent: m[5], accent2: m[6] });
if (!chars.length) { console.error('没在 js/characters.js 里解析到角色'); process.exit(1); }

/* 每位角色的造型套餐：hair 发型 / bangs 刘海 / eyes 眼睛 / collar 领口 / acc 发饰 */
const LOOKS = {
  deepseek: { hair: 'long',  bangs: 'straight', eyes: 'open',  collar: 'sailor', acc: 'fin' },
  claude:   { hair: 'curls', bangs: 'parted',   eyes: 'open',  collar: 'dress',  acc: 'bow' },
  gpt:      { hair: 'long',  bangs: 'swept',    eyes: 'open',  collar: 'coat',   acc: 'horns' },
  grok:     { hair: 'pony',  bangs: 'spiky',    eyes: 'wink',  collar: 'jacket', acc: 'star' },
  gemini:   { hair: 'twin',  bangs: 'straight', eyes: 'open',  collar: 'idol',   acc: 'catEars' },
  glm:      { hair: 'bob',   bangs: 'straight', eyes: 'open',  collar: 'sailor', acc: 'glasses' },
  qwen:     { hair: 'bun',   bangs: 'parted',   eyes: 'smile', collar: 'hanfu',  acc: 'pin' },
  kimi:     { hair: 'long',  bangs: 'swept',    eyes: 'open',  collar: 'coat',   acc: 'moon' },
  wenxin:   { hair: 'bun',   bangs: 'straight', eyes: 'smile', collar: 'hanfu',  acc: 'brush' },
  doubao:   { hair: 'buns2', bangs: 'straight', eyes: 'wink',  collar: 'hood',   acc: 'bow' },
};

const SKIN = '#fff1e2', SKIN_SH = '#ffe0c9', INK = '#2b2438';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* 颜色工具：hex → [r,g,b]，按比例混合 / 变深变浅 */
const toRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (r) => '#' + r.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const A = toRgb(a), B = toRgb(b); return toHex([0, 1, 2].map((i) => A[i] + (B[i] - A[i]) * t)); };
const dark = (c, t) => mix(c, '#241d33', t);
const light = (c, t) => mix(c, '#ffffff', t);

/* ---------- 发型：后层（在头之前画） ---------- */
function hairBack(h, c) {
  const gHair = 'url(#hair)';
  switch (h) {
    case 'long':
      return `
    <path d="M142 372 C142 196 206 118 300 118 C394 118 458 196 458 372 L476 690 C444 726 392 706 372 660 L228 660 C208 706 156 726 124 690 Z" fill="${gHair}"/>
    <path d="M150 372 C136 460 140 560 160 640 C170 560 172 450 186 380 Z" fill="${gHair}"/>
    <path d="M450 372 C464 460 460 560 440 640 C430 560 428 450 414 380 Z" fill="${gHair}"/>`;
    case 'bob':
      return `
    <path d="M146 366 C146 198 208 122 300 122 C392 122 454 198 454 366 C458 440 462 498 458 540 C420 566 372 552 356 520 L244 520 C228 552 180 566 142 540 C138 498 142 440 146 366 Z" fill="${gHair}"/>`;
    case 'curls':
      return `
    <path d="M146 366 C146 198 208 122 300 122 C392 122 454 198 454 366 C456 430 452 480 442 520 C404 552 356 540 344 508 L256 508 C244 540 196 552 158 520 C148 480 144 430 146 366 Z" fill="${gHair}"/>
    <circle cx="150" cy="520" r="52" fill="${gHair}"/>
    <circle cx="166" cy="592" r="42" fill="${gHair}"/>
    <circle cx="182" cy="654" r="32" fill="${gHair}"/>
    <circle cx="450" cy="520" r="52" fill="${gHair}"/>
    <circle cx="434" cy="592" r="42" fill="${gHair}"/>
    <circle cx="418" cy="654" r="32" fill="${gHair}"/>`;
    case 'twin':
      return `
    <path d="M146 366 C146 198 208 122 300 122 C392 122 454 198 454 366 L462 560 C430 600 380 588 364 556 L236 556 C220 588 170 600 138 560 Z" fill="${gHair}"/>
    <path d="M140 430 C104 470 90 560 96 660 C118 706 166 700 178 656 C168 580 170 502 188 452 Z" fill="${gHair}"/>
    <path d="M460 430 C496 470 510 560 504 660 C482 706 434 700 422 656 C432 580 430 502 412 452 Z" fill="${gHair}"/>
    <circle cx="168" cy="436" r="24" fill="${light(c.accent, 0.55)}"/>
    <circle cx="432" cy="436" r="24" fill="${light(c.accent, 0.55)}"/>`;
    case 'pony':
      return `
    <path d="M150 366 C150 200 212 124 300 124 C388 124 450 200 450 366 C452 420 448 466 440 500 C404 534 364 522 352 492 L248 492 C236 522 196 534 160 500 C152 466 148 420 150 366 Z" fill="${gHair}"/>
    <path d="M414 208 C486 196 548 250 552 340 C554 412 522 470 470 486 C492 432 496 370 470 320 C452 286 424 268 396 262 Z" fill="${gHair}"/>
    <path d="M404 232 C428 240 444 258 452 284 C446 262 430 246 408 238 Z" fill="${light(c.accent, 0.6)}"/>`;
    case 'bun':
      return `
    <path d="M148 370 C148 200 210 124 300 124 C390 124 452 200 452 370 C452 428 448 470 440 502 C402 534 362 522 350 492 L250 492 C238 522 198 534 160 502 C152 470 148 428 148 370 Z" fill="${gHair}"/>
    <circle cx="300" cy="104" r="58" fill="${gHair}"/>
    <path d="M262 92 C280 66 322 62 342 86 C320 78 288 82 266 108 Z" fill="${light(c.accent, 0.5)}"/>`;
    case 'buns2':
      return `
    <path d="M150 370 C150 200 212 126 300 126 C388 126 450 200 450 370 C452 424 448 466 440 498 C402 530 362 520 350 490 L250 490 C238 520 198 530 160 498 C152 466 148 424 150 370 Z" fill="${gHair}"/>
    <circle cx="196" cy="150" r="58" fill="${gHair}"/>
    <circle cx="404" cy="150" r="58" fill="${gHair}"/>`;
    default:
      return '';
  }
}

/* ---------- 发型：刘海（盖在脸上） ---------- */
function bangs(kind, c) {
  const g = 'url(#hair)';
  switch (kind) {
    case 'straight':
      return `<path d="M150 348 C150 202 210 130 300 130 C390 130 450 202 450 348 C436 300 420 280 400 270 L378 330 L352 268 L322 330 L300 268 L278 330 L248 268 L222 330 L200 270 C180 280 164 300 150 348 Z" fill="${g}"/>`;
    case 'parted':
      return `<path d="M150 348 C150 204 210 130 300 130 C390 130 450 204 450 348 C432 302 410 282 384 272 L352 318 L318 264 L300 300 L282 264 L248 318 L216 272 C190 282 168 302 150 348 Z" fill="${g}"/>`;
    case 'swept':
      return `<path d="M150 348 C150 202 210 130 300 130 C390 130 450 202 450 348 C430 296 400 270 362 262 L336 322 L300 262 L268 326 L236 268 C200 282 172 308 150 348 Z" fill="${g}"/>`;
    case 'spiky':
      return `<path d="M148 350 C148 200 210 128 300 128 C390 128 452 200 452 350 L424 292 L408 340 L382 280 L358 336 L330 274 L300 330 L270 274 L242 336 L218 280 L192 340 L176 292 Z" fill="${g}"/>`;
    default:
      return '';
  }
}

/* ---------- 眼睛 ---------- */
function eyes(kind, c) {
  const L = 232, R = 368, Y = 374;
  const open = (x, flip) => `
    <ellipse cx="${x}" cy="${Y}" rx="31" ry="36" fill="#ffffff"/>
    <ellipse cx="${x}" cy="${Y + 3}" rx="22" ry="27" fill="url(#iris)"/>
    <ellipse cx="${x}" cy="${Y + 5}" rx="11" ry="14" fill="${INK}"/>
    <circle cx="${x - 9}" cy="${Y - 10}" r="8" fill="#ffffff"/>
    <circle cx="${x + 10}" cy="${Y + 17}" r="4.5" fill="#ffffff" opacity="0.85"/>
    <path d="M${x - 32} ${Y - 20} Q${x} ${Y - 46} ${x + 32} ${Y - 20}" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>`;
  const smile = (x) => `<path d="M${x - 26} ${Y + 6} Q${x} ${Y - 28} ${x + 26} ${Y + 6}" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round"/>`;
  if (kind === 'smile') return smile(L) + smile(R);
  if (kind === 'wink') return open(L) + smile(R);
  return open(L) + open(R);
}

/* ---------- 领口 / 衣服 ---------- */
function collar(kind, c) {
  const a = c.accent, a2 = c.accent2;
  switch (kind) {
    case 'sailor':
      return `
    <path d="M214 648 L300 706 L386 648 L372 618 L300 668 L228 618 Z" fill="#ffffff" stroke="${a}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M268 700 L300 744 L332 700 L300 716 Z" fill="${a}"/>
    <path d="M300 716 L286 742 L300 758 L314 742 Z" fill="${a2}"/>`;
    case 'dress':
      return `
    <path d="M208 640 C236 676 264 694 300 694 C336 694 364 676 392 640 C372 620 336 606 300 606 C264 606 228 620 208 640 Z" fill="#ffffff" opacity="0.92"/>
    <path d="M208 640 C236 676 264 694 300 694 C336 694 364 676 392 640" fill="none" stroke="${a}" stroke-width="6"/>
    <circle cx="300" cy="700" r="14" fill="${a}"/>`;
    case 'coat':
      return `
    <path d="M212 636 L300 690 L388 636 L372 610 L300 656 L228 610 Z" fill="${a}" stroke="${dark(a, 0.25)}" stroke-width="5"/>
    <path d="M300 690 L300 800" stroke="${dark(a, 0.25)}" stroke-width="5"/>
    <circle cx="318" cy="726" r="7" fill="#ffffff" opacity="0.9"/>`;
    case 'jacket':
      return `
    <path d="M216 634 L300 682 L384 634 L366 606 L300 648 L234 606 Z" fill="${dark(a, 0.1)}" stroke="${INK}" stroke-width="5" opacity="0.95"/>
    <path d="M252 660 L300 700 L348 660" fill="none" stroke="${light(a2, 0.3)}" stroke-width="7"/>`;
    case 'idol':
      return `
    <path d="M206 646 C238 686 268 702 300 702 C332 702 362 686 394 646 C372 618 336 602 300 602 C264 602 228 618 206 646 Z" fill="#ffffff" stroke="${a}" stroke-width="6"/>
    <path d="M262 596 L300 636 L338 596 L300 610 Z" fill="${a}"/>
    <circle cx="300" cy="652" r="12" fill="${a2}"/>`;
    case 'hanfu':
      return `
    <path d="M210 640 C244 684 272 704 300 704 C328 704 356 684 390 640 L360 612 L300 672 L240 612 Z" fill="#ffffff" stroke="${a}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M240 612 L300 672 L360 612" fill="none" stroke="${a2}" stroke-width="8"/>`;
    case 'hood':
      return `
    <path d="M174 660 C174 566 228 520 300 520 C372 520 426 566 426 660 C426 700 396 726 300 726 C204 726 174 700 174 660 Z" fill="${light(a2, 0.25)}" stroke="${a}" stroke-width="7"/>
    <path d="M256 720 C270 742 284 754 300 754 C316 754 330 742 344 720" fill="none" stroke="${a}" stroke-width="7" stroke-linecap="round"/>`;
    default:
      return '';
  }
}

/* ---------- 发饰 ---------- */
function accessory(kind, c) {
  const a = c.accent, a2 = c.accent2;
  switch (kind) {
    case 'catEars':
      return `
    <path d="M196 186 L206 84 L272 128 Z" fill="${a}" stroke="${dark(a, 0.15)}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M212 170 L216 114 L248 138 Z" fill="${light(a2, 0.5)}"/>
    <path d="M404 186 L394 84 L328 128 Z" fill="${a}" stroke="${dark(a, 0.15)}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M388 170 L384 114 L352 138 Z" fill="${light(a2, 0.5)}"/>`;
    case 'horns':
      return `
    <path d="M222 168 C210 124 216 92 236 72 C244 104 250 132 248 170 Z" fill="${light(a2, 0.35)}" stroke="${dark(a, 0.1)}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M378 168 C390 124 384 92 364 72 C356 104 350 132 352 170 Z" fill="${light(a2, 0.35)}" stroke="${dark(a, 0.1)}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M232 118 C244 120 252 126 256 136" fill="none" stroke="${a}" stroke-width="5" stroke-linecap="round"/>`;
    case 'bow':
      return `
    <g transform="translate(444 214) rotate(14)">
      <path d="M0 0 L-56 -30 L-56 30 Z" fill="${a}"/>
      <path d="M0 0 L56 -30 L56 30 Z" fill="${a}"/>
      <circle cx="0" cy="0" r="16" fill="${light(a2, 0.3)}"/>
    </g>`;
    case 'star':
      return `
    <g transform="translate(452 206) rotate(-12)">
      <path d="M0 -46 L13 -14 L47 -12 L20 10 L30 44 L0 25 L-30 44 L-20 10 L-47 -12 L-13 -14 Z" fill="${light(a2, 0.2)}" stroke="${a}" stroke-width="6" stroke-linejoin="round"/>
    </g>`;
    case 'fin':
      return `
    <path d="M452 300 C500 272 532 284 544 318 C510 320 482 336 468 364 Z" fill="${a}" stroke="${dark(a, 0.12)}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M480 306 C504 300 520 306 530 318" fill="none" stroke="${light(a2, 0.5)}" stroke-width="6" stroke-linecap="round"/>`;
    case 'glasses':
      return `
    <g fill="none" stroke="${INK}" stroke-width="7">
      <rect x="180" y="336" width="104" height="84" rx="34" fill="#ffffff" fill-opacity="0.16"/>
      <rect x="316" y="336" width="104" height="84" rx="34" fill="#ffffff" fill-opacity="0.16"/>
      <path d="M284 374 L316 374"/>
      <path d="M180 366 L148 352"/>
      <path d="M420 366 L452 352"/>
    </g>`;
    case 'pin':
      return `
    <g transform="translate(440 216) rotate(20)">
      <rect x="-58" y="-7" width="116" height="14" rx="7" fill="${dark(a, 0.1)}"/>
      <circle cx="0" cy="0" r="24" fill="${light(a2, 0.15)}" stroke="${a}" stroke-width="6"/>
      <circle cx="-9" cy="-5" r="7" fill="${a}"/>
      <circle cx="9" cy="6" r="7" fill="${a}"/>
    </g>`;
    case 'moon':
      return `
    <g transform="translate(448 200) rotate(18)">
      <path d="M20 -44 A46 46 0 1 0 20 44 A36 36 0 1 1 20 -44 Z" fill="${light(a2, 0.2)}" stroke="${a}" stroke-width="6" stroke-linejoin="round"/>
    </g>`;
    case 'brush':
      return `
    <g transform="translate(448 210) rotate(28)">
      <rect x="-8" y="-52" width="16" height="80" rx="8" fill="${dark(a, 0.2)}"/>
      <path d="M-8 28 C-6 58 6 58 8 28 Z" fill="${light(a2, 0.15)}" stroke="${a}" stroke-width="5"/>
    </g>`;
    default:
      return '';
  }
}

function svg(c) {
  const look = LOOKS[c.id] || LOOKS.deepseek;
  const a = c.accent, a2 = c.accent2;
  const initial = esc(c.id.slice(0, 2).toUpperCase());
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800" role="img" aria-label="${esc(c.name)} 占位立绘">
  <defs>
    <linearGradient id="bg" x1="0.1" y1="0" x2="0.85" y2="1">
      <stop offset="0" stop-color="#fffdf7"/>
      <stop offset="0.45" stop-color="${light(a2, 0.35)}"/>
      <stop offset="1" stop-color="${a}"/>
    </linearGradient>
    <linearGradient id="hair" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="${light(a, 0.22)}"/>
      <stop offset="0.55" stop-color="${a}"/>
      <stop offset="1" stop-color="${dark(a, 0.16)}"/>
    </linearGradient>
    <radialGradient id="iris" cx="0.5" cy="0.35" r="0.75">
      <stop offset="0" stop-color="${light(a, 0.55)}"/>
      <stop offset="0.55" stop-color="${a}"/>
      <stop offset="1" stop-color="${dark(a, 0.45)}"/>
    </radialGradient>
    <radialGradient id="glow" cx="0.5" cy="0.4" r="0.6">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.85"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <!-- 背景 -->
  <rect width="600" height="800" fill="url(#bg)"/>
  <circle cx="76" cy="104" r="150" fill="#ffffff" opacity="0.28"/>
  <circle cx="548" cy="640" r="190" fill="#ffffff" opacity="0.2"/>
  <circle cx="300" cy="330" r="270" fill="url(#glow)"/>
  <rect x="-120" y="120" width="860" height="64" fill="#ffffff" opacity="0.16" transform="rotate(-16 300 150)"/>
  <rect x="-120" y="470" width="860" height="40" fill="#ffffff" opacity="0.12" transform="rotate(-16 300 490)"/>
  <g fill="#ffffff" opacity="0.9">
    <path d="M92 210 l7 18 18 7 -18 7 -7 18 -7 -18 -18 -7 18 -7z"/>
    <path d="M512 164 l5 13 13 5 -13 5 -5 13 -5 -13 -13 -5 13 -5z"/>
    <path d="M494 292 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4z"/>
    <circle cx="124" cy="320" r="5"/>
    <circle cx="464" cy="118" r="4"/>
    <circle cx="82" cy="420" r="3.5"/>
    <circle cx="536" cy="420" r="3.5"/>
  </g>

  <!-- 牌面角标 -->
  <g font-family="'Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif" font-weight="700">
    <rect x="30" y="30" width="132" height="44" rx="22" fill="#ffffff" opacity="0.92"/>
    <text x="96" y="60" text-anchor="middle" font-size="19" fill="${dark(a, 0.1)}">开源占位立绘</text>
    <rect x="486" y="30" width="84" height="44" rx="22" fill="#ffffff" opacity="0.92"/>
    <text x="528" y="61" text-anchor="middle" font-size="22" fill="${dark(a, 0.1)}">${initial}</text>
  </g>

  <!-- 头发（后层） -->
  ${hairBack(look.hair, c)}

  <!-- 身体 -->
  <path d="M96 800 C96 664 198 604 300 604 C402 604 504 664 504 800 Z" fill="#fffaf4" stroke="${a}" stroke-width="8" stroke-opacity="0.5"/>
  <rect x="268" y="514" width="64" height="96" rx="30" fill="${SKIN_SH}"/>
  ${collar(look.collar, c)}

  <!-- 头 -->
  <ellipse cx="300" cy="356" rx="150" ry="170" fill="${SKIN}" stroke="${a}" stroke-width="6" stroke-opacity="0.5"/>
  <!-- 耳朵（被头发挡一半） -->
  <ellipse cx="152" cy="392" rx="20" ry="28" fill="${SKIN_SH}"/>
  <ellipse cx="448" cy="392" rx="20" ry="28" fill="${SKIN_SH}"/>

  <!-- 眉毛 -->
  <path d="M196 306 Q228 290 262 304" fill="none" stroke="${dark(a, 0.45)}" stroke-width="7" stroke-linecap="round"/>
  <path d="M338 304 Q372 290 404 306" fill="none" stroke="${dark(a, 0.45)}" stroke-width="7" stroke-linecap="round"/>

  <!-- 眼睛 / 腮红 / 嘴 -->
  ${eyes(look.eyes, c)}
  <ellipse cx="188" cy="436" rx="28" ry="15" fill="#ff9bb0" opacity="0.5"/>
  <ellipse cx="412" cy="436" rx="28" ry="15" fill="#ff9bb0" opacity="0.5"/>
  <path d="M284 452 Q300 470 316 452" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>

  <!-- 刘海 -->
  ${bangs(look.bangs, c)}

  <!-- 发饰 -->
  ${accessory(look.acc, c)}

  <!-- 底部名牌 -->
  <rect x="62" y="684" width="476" height="88" rx="44" fill="#ffffff" opacity="0.94" stroke="${a}" stroke-width="5" stroke-opacity="0.85"/>
  <text x="300" y="724" text-anchor="middle" font-family="'Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif" font-size="29" font-weight="700" fill="${INK}">${esc(c.name)} · ${esc(c.cn)}</text>
  <text x="300" y="756" text-anchor="middle" font-family="'Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif" font-size="15" letter-spacing="1" fill="#6b6478">占位立绘 · PLACEHOLDER ART</text>
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });
for (const c of chars) {
  const file = path.join(OUT, c.id + '.svg');
  fs.writeFileSync(file, svg(c), 'utf8');
  console.log('wrote', path.relative(ROOT, file));
}
console.log('共 ' + chars.length + ' 张占位立绘 → ' + path.relative(ROOT, OUT));
