/* =========================================================
   Markdown 渲染（0.13）
   - 为什么要它：以前工作台用 textContent 直接显示回复，模型写出的表格 / 加粗 / 代码块
     会原样显示成「| # | 你说 | … |」「**重点**」；这里提供一套 XSS 安全的轻量 GFM 子集。
   - 支持：标题、段落、换行、加粗 / 斜体 / 删除线、行内代码、围栏代码块（带语言与复制按钮）、
     有序 / 无序 / 嵌套列表、任务列表、引用、分隔线、表格（含对齐）、链接、图片、裸链接。
   - 输出纯 HTML 字符串；所有原始文本先转义，危险协议（javascript: 等）不会变成链接。
   ========================================================= */
window.MD = (function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  /* 链接协议白名单：http(s) / mailto / 锚点 / 相对路径 / data:image */
  function safeUrl(u) {
    u = String(u == null ? '' : u).trim();
    if (!u) return '';
    if (/^(https?:|mailto:|#)/i.test(u)) return u;
    if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(u)) return u;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return ''; // javascript: data:text/html 等一律丢弃
    return u;
  }

  function inline(raw) {
    const slots = [];
    const hold = (html) => { slots.push(html); return '\u0000' + (slots.length - 1) + '\u0000'; };
    let s = String(raw == null ? '' : raw);

    /* 行内代码：先抠出来，里面的 * _ | 不再参与 markdown 解析 */
    s = s.replace(/`([^`\n]+)`/g, (m, c) => hold('<code>' + esc(c) + '</code>'));

    /* 图片（在链接之前处理，避免 ![alt](url) 被当成链接） */
    s = s.replace(/!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"\n]*")?\)/g, (m, alt, url) => {
      const u = safeUrl(url);
      if (!u) return esc(m);
      return hold('<img class="md-img" src="' + esc(u) + '" alt="' + esc(alt) + '" loading="lazy" draggable="false">');
    });

    s = esc(s);

    /* 强调 / 删除线 */
    s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+?)__/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~\n]+?)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*\w])\*([^*\n]+?)\*(?![*\w])/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^_\w])_([^_\n]+?)_(?![_\w])/g, '$1<em>$2</em>');

    /* [文字](链接) —— 文字递归行内解析，整体放进占位槽 */
    s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, label, url) => {
      const u = safeUrl(url.replace(/&amp;/g, '&'));
      if (!u) return m;
      return hold('<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + inline(label) + '</a>');
    });

    /* 裸链接（前面不能紧跟字母/引号/等号，避免吃掉上面 slot 以外的属性） */
    s = s.replace(/(^|[\s(（\[：:，,])((?:https?:\/\/)[^\s<>"'）)\]]+)/g, (m, pre, url) => {
      const tail = /[.,;!?，。；！？、]+$/.exec(url);
      const clean = tail ? url.slice(0, -tail[0].length) : url;
      if (!/^https?:\/\/[^\s]+$/i.test(clean)) return m;
      return pre + hold('<a href="' + esc(clean) + '" target="_blank" rel="noopener noreferrer">' + esc(clean) + '</a>') + (tail ? tail[0] : '');
    });

    /* 还原占位槽（内部不含占位符，一次即可） */
    return s.replace(/\u0000(\d+)\u0000/g, (m, i) => (slots[Number(i)] != null ? slots[Number(i)] : ''));
  }

  function codeBlock(lang, code) {
    const l = String(lang || '').trim().slice(0, 24) || 'code';
    return '<div class="md-code"><div class="md-code-h"><span>' + esc(l) + '</span>' +
      '<button type="button" class="md-copy" data-md-copy="1" title="复制代码">复制</button></div>' +
      '<pre><code>' + esc(code) + '</code></pre></div>';
  }

  /* 按未转义的 | 切分表格行 */
  function splitRow(line) {
    let s = String(line || '').trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|' && s.charAt(s.length - 2) !== '\\') s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    for (let i = 0; i < s.length; i++) {
      const ch = s.charAt(i);
      if (ch === '\\' && s.charAt(i + 1) === '|') { cur += '|'; i++; continue; }
      if (ch === '|') { cells.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  function tableAlign(line) {
    const cells = splitRow(line);
    if (!cells.length) return null;
    const aligns = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i].replace(/\s+/g, '');
      if (!/^:?-{1,}:?$/.test(c)) return null;
      aligns.push(c.charAt(0) === ':' && c.charAt(c.length - 1) === ':' ? 'center' : (c.charAt(c.length - 1) === ':' ? 'right' : (c.charAt(0) === ':' ? 'left' : '')));
    }
    return aligns;
  }

  function isTableStart(lines, i) {
    if (i + 1 >= lines.length) return null;
    if (lines[i].indexOf('|') < 0) return null;
    const al = tableAlign(lines[i + 1]);
    if (!al) return null;
    return al;
  }

  function renderTable(lines, start) {
    const aligns = tableAlign(lines[start + 1]) || [];
    const head = splitRow(lines[start]);
    const n = head.length;
    let i = start + 2;
    const rows = [];
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln.trim() || ln.indexOf('|') < 0) break;
      if (/^[ \t]*(`{3,}|~{3,})/.test(ln)) break;
      rows.push(splitRow(ln));
      i++;
    }
    const cell = (tag, txt, idx) => {
      const al = aligns[idx] || '';
      return '<' + tag + (al ? ' style="text-align:' + al + '"' : '') + '>' + inline(txt) + '</' + tag + '>';
    };
    let h = '<div class="md-table"><table><thead><tr>';
    for (let c = 0; c < n; c++) h += cell('th', head[c] || '', c);
    h += '</tr></thead><tbody>';
    rows.forEach((r) => {
      h += '<tr>';
      for (let c = 0; c < n; c++) h += cell('td', r[c] || '', c);
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    return { html: h, next: i };
  }

  /* 列表：支持缩进嵌套、任务列表、数字 / 圆点 */
  const LIST_RE = /^([ \t]*)([-*+]|\d+[.)])[ \t]+(.*)$/;
  function isListLine(ln) { return LIST_RE.test(ln); }

  function renderList(lines, start) {
    /* 先收集属于这个列表块的连续行（允许空行后紧跟列表项） */
    let i = start;
    const items = [];
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln.trim()) {
        /* 空行后如果还是列表项，继续；否则结束 */
        if (i + 1 < lines.length && isListLine(lines[i + 1])) { i++; continue; }
        break;
      }
      const m = LIST_RE.exec(ln);
      if (m) {
        const indent = m[1].replace(/\t/g, '  ').length;
        items.push({ indent: indent, ordered: /\d/.test(m[2]), text: m[3], children: [] });
        i++;
        continue;
      }
      /* 续行（缩进对齐上一项的正文） */
      if (items.length && /^[ \t]{2,}/.test(ln)) {
        items[items.length - 1].text += '\n' + ln.trim();
        i++;
        continue;
      }
      break;
    }
    if (!items.length) return { html: '', next: start + 1 };

    /* 用缩进栈建树 */
    const root = { children: [], indent: -1 };
    const stack = [root];
    items.forEach((it) => {
      while (stack.length > 1 && it.indent <= stack[stack.length - 1].indent) stack.pop();
      const parent = stack[stack.length - 1];
      parent.children.push(it);
      stack.push(it);
      it.indent = it.indent; // keep
    });
    /* 同层有序 / 无序分组输出 */
    function emitNode(node) {
      let html = '';
      let k = 0;
      while (k < node.children.length) {
        const first = node.children[k];
        const tag = first.ordered ? 'ol' : 'ul';
        let group = '';
        while (k < node.children.length && node.children[k].ordered === first.ordered) {
          const it = node.children[k];
          let txt = it.text;
          let task = '';
          const tm = /^\[([ xX])\][ \t]+([\s\S]*)$/.exec(txt);
          if (tm) {
            const done = tm[1].toLowerCase() === 'x';
            task = '<span class="md-task' + (done ? ' done' : '') + '">' + (done ? '☑' : '☐') + '</span> ';
            txt = tm[2];
          }
          group += '<li' + (task ? ' class="md-li-task"' : '') + '>' + task + inline(txt) +
            (it.children && it.children.length ? emitNode(it) : '') + '</li>';
          k++;
        }
        html += '<' + tag + '>' + group + '</' + tag + '>';
      }
      return html;
    }
    return { html: emitNode(root), next: i };
  }

  const BLOCK_START = /^[ \t]*(#{1,6}[ \t]+|>|(`{3,}|~{3,})|([-*+]|\d+[.)])[ \t]+|([-*_])([ \t]*\4){2,}[ \t]*$)/;

  function blocks(lines) {
    let out = '';
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      /* 围栏代码块（未闭合也按代码渲染，流式输出时不跳变） */
      let m = /^[ \t]*(`{3,}|~{3,})[ \t]*([^\n]*)$/.exec(line);
      if (m) {
        const ch = m[1].charAt(0);
        const minLen = m[1].length;
        const lang = m[2].trim();
        let j = i + 1;
        const body = [];
        const closeRe = new RegExp('^[ \\t]*' + (ch === '`' ? '`' : '~') + '{' + minLen + ',}[ \\t]*$');
        while (j < lines.length && !closeRe.test(lines[j])) { body.push(lines[j]); j++; }
        out += codeBlock(lang, body.join('\n'));
        i = j < lines.length ? j + 1 : j;
        continue;
      }

      /* 标题 */
      m = /^[ \t]*(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(line);
      if (m) {
        const lv = Math.min(4, m[1].length);
        out += '<h' + lv + ' class="md-h">' + inline(m[2]) + '</h' + lv + '>';
        i++;
        continue;
      }

      /* 分隔线 */
      if (/^[ \t]*([-*_])([ \t]*\1){2,}[ \t]*$/.test(line)) { out += '<hr>'; i++; continue; }

      /* 表格 */
      const tal = isTableStart(lines, i);
      if (tal) {
        const t = renderTable(lines, i);
        out += t.html;
        i = t.next;
        continue;
      }

      /* 引用 */
      if (/^[ \t]*>/.test(line)) {
        const inner = [];
        while (i < lines.length && /^[ \t]*>/.test(lines[i])) {
          inner.push(lines[i].replace(/^[ \t]*> ?/, ''));
          i++;
        }
        out += '<blockquote>' + blocks(inner) + '</blockquote>';
        continue;
      }

      /* 列表 */
      if (isListLine(line)) {
        const r = renderList(lines, i);
        out += r.html;
        i = Math.max(r.next, i + 1);
        continue;
      }

      /* 段落：连续非空、非块起始的行 */
      const para = [line];
      i++;
      while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i]) && !isTableStart(lines, i)) {
        para.push(lines[i]);
        i++;
      }
      out += '<p>' + inline(para.join('\n')).replace(/\n/g, '<br>') + '</p>';
    }
    return out;
  }

  function render(src) {
    const text = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
    if (!text.trim()) return '';
    return blocks(text.split('\n'));
  }

  return { render: render, inline: inline, esc: esc };
})();
