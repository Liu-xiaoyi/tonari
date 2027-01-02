/* =========================================================
   Tonari 0.35 · 工作区路径校验（0.35 修复：符号链接写穿）
   - 0.34 及以前 safePath 只在「目标本身已存在」时做 realpath；
     如果新文件的父目录是指向外部的符号链接 / junction，校验会放行，
     mkdir + writeFile 就顺着链接写到工作区外面了。
   - 现在：找到目标最近的已存在祖先（含自身）做 realpath，再把还不存在的
     尾段拼回去，再校验是否仍在工作区根目录内；失效的符号链接直接拒绝。
   - 纯 CommonJS，便于 node --test 单测（desktop/node-bridge.js 引用）。
   ========================================================= */
'use strict';
const fs = require('fs');
const path = require('path');

function isInside(root, full) {
  const rel = path.relative(root, full);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/* 把目标路径解析成「真实路径」：逐级向上找到存在的祖先并 realpath，
   再把未创建的尾段拼回去。这样父目录是符号链接时也能得到真实落点。 */
function realTarget(full) {
  let cur = full;
  const tail = [];
  for (;;) {
    let st = null;
    try { st = fs.lstatSync(cur); } catch (e) { st = null; }
    if (st) {
      let rp;
      try { rp = fs.realpathSync(cur); } catch (e) {
        throw new Error('路径包含无法解析的符号链接：' + cur);
      }
      return tail.length ? path.join(rp, ...tail.reverse()) : rp;
    }
    const parent = path.dirname(cur);
    if (parent === cur) return full;
    tail.push(path.basename(cur));
    cur = parent;
  }
}

/* 校验相对路径并返回应当读写的绝对路径；越界 / 绝对路径 / 符号链接逃逸都抛错 */
function safeResolve(root, rel) {
  const raw = String(rel == null ? '' : rel).replace(/\\/g, '/').trim();
  if (/^[A-Za-z]:/.test(raw) || raw.startsWith('/')) {
    throw new Error('请使用相对于工作区根目录的路径（例如 src/main.py），不要传绝对路径');
  }
  const full = path.resolve(root, raw);
  if (!isInside(root, full)) throw new Error('路径超出工作区根目录：' + raw);
  const real = realTarget(full);
  if (!isInside(root, real)) throw new Error('路径超出工作区根目录：' + raw);
  return full;
}

module.exports = { safeResolve, realTarget, isInside };
