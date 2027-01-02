/* =========================================================
   像素图标生成（不依赖任何图片库）
   - 用 zlib 手写 PNG 编码，把 16×16 像素画放大成任意尺寸
   - 供窗口图标 / 托盘图标 / 通知图标使用
   ========================================================= */
'use strict';
const zlib = require('zlib');

const CRC_TABLE = (function () {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/* 16×16 像素猫脸（Tonari 托盘图标备用） */
const PALETTE = {
  b: [91, 140, 255, 255],    // 描边蓝
  B: [20, 24, 48, 255],      // 深蓝底
  O: [242, 160, 61, 255],    // 橘猫
  P: [255, 179, 184, 255],   // 耳内粉
  E: [42, 30, 24, 255],      // 眼睛
  N: [255, 143, 122, 255],   // 鼻子
  W: [255, 243, 220, 255]    // 奶油白
};
const ICON = [
  '..bbbbbbbbbbbb..',
  '.bBBBBBBBBBBBBb.',
  'bBBBBBBBBBBBBBBb',
  'bBBBBBBBBBBBBBBb',
  'bBBOOBBBBBBBOOBb',
  'bBOOPOBBBBBOOPOb',
  'bBOOOOOOOOOOOOOb',
  'bBOOOOOOOOOOOOOb',
  'bBOEEOOOOOOEEOOb',
  'bBOEEOOOOOOEEOOb',
  'bBOOOOOONNOOOOOb',
  'bBOOOOOOONOOOOOb',
  'bBBOOOOOOOOOOBBb',
  'bBBBWWWWWWWWBBBb',
  '.bBBBBBBBBBBBBb.',
  '..bbbbbbbbbbbb..'
];

function makeIconPng(size) {
  size = Math.max(16, Math.round(size || 256));
  const src = 16;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const sy = Math.min(src - 1, Math.floor(y * src / size));
    const row = ICON[sy] || '';
    for (let x = 0; x < size; x++) {
      const sx = Math.min(src - 1, Math.floor(x * src / size));
      const ch = row[sx] || '.';
      const col = PALETTE[ch];
      const o = (y * size + x) * 4;
      if (col) { rgba[o] = col[0]; rgba[o + 1] = col[1]; rgba[o + 2] = col[2]; rgba[o + 3] = col[3]; }
      else { rgba[o] = 0; rgba[o + 1] = 0; rgba[o + 2] = 0; rgba[o + 3] = 0; }
    }
  }
  return encodePng(size, size, rgba);
}

module.exports = { makeIconPng, encodePng };
