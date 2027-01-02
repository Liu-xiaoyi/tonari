/* =========================================================
   Tonari 0.35 · 文本替换（0.35 修复：CRLF 文件 edit_file 找不到原文）
   - 0.34 及以前直接 text.split(old_string)：Windows 记事本 / Excel 另存后
     文件是 CRLF，模型给的旧文本是 LF，永远匹配不上。
   - 现在：先按原样匹配；不中时把 old_string / new_string 的换行统一成
     文件实际的换行风格（CRLF 或 LF）再匹配，写回时保持文件的换行风格。
   - 纯函数，node-bridge.js 与测试共用。
   ========================================================= */
'use strict';

function eolOf(text) {
  return /\r\n/.test(String(text || '')) ? '\r\n' : '\n';
}

/* 把字符串里的换行统一为指定风格（先归一到 LF 再替换） */
function withEol(s, eol) {
  return String(s == null ? '' : s).replace(/\r\n/g, '\n').replace(/\n/g, eol);
}

/* 返回 { ok, error?, count?, text? }；不修改入参 */
function applyEdit(text, oldS, newS, all) {
  text = String(text == null ? '' : text);
  oldS = String(oldS == null ? '' : oldS);
  newS = String(newS == null ? '' : newS);
  if (!oldS) return { ok: false, error: 'old_string 不能为空' };
  const eol = eolOf(text);
  /* 新内容的换行始终跟随文件风格（CRLF 文件里追加 LF 会混出半截换行） */
  const n2 = withEol(newS, eol);
  const o2 = withEol(oldS, eol);
  const tries = o2 === oldS ? [[oldS, n2]] : [[oldS, n2], [o2, n2]];
  for (const [o, n] of tries) {
    const cnt = text.split(o).length - 1;
    if (!cnt) continue;
    if (cnt > 1 && !all) {
      return { ok: false, error: 'old_string 匹配到 ' + cnt + ' 处；请补充更多上下文使其唯一，或传 replace_all=true' };
    }
    const out = all ? text.split(o).join(n) : text.replace(o, () => n);
    return { ok: true, count: all ? cnt : 1, text: out };
  }
  return { ok: false, error: '没找到要替换的原文（old_string 与文件内容不匹配，注意缩进和换行）' };
}

module.exports = { applyEdit, eolOf, withEol };
