/* =========================================================
   Tonari · 桌面端右键菜单（0.32）
   网页里右键有浏览器自带菜单；Electron 桌面端默认没有，需要自己建：
     - 输入框 / 文本域：撤销 / 重做 / 剪切 / 复制 / 粘贴 / 粘贴为纯文本 / 全选
     - 选中文字：复制 / 全选 / 用浏览器搜索
     - 其他位置：全选
   ========================================================= */
'use strict';

function buildContextMenuTemplate(params, deps) {
  const p = params || {};
  const sel = String(p.selectionText || '').trim();
  const editable = !!p.isEditable;
  const flags = p.editFlags || {};
  const shell = deps && deps.shell;
  const t = [];
  if (editable) {
    t.push({ role: 'undo', label: '撤销', enabled: flags.canUndo !== false });
    t.push({ role: 'redo', label: '重做', enabled: flags.canRedo !== false });
    t.push({ type: 'separator' });
    t.push({ role: 'cut', label: '剪切', enabled: flags.canCut !== false && (!!sel || flags.canCut === true) });
    t.push({ role: 'copy', label: '复制', enabled: flags.canCopy !== false && (!!sel || flags.canCopy === true) });
    t.push({ role: 'paste', label: '粘贴', enabled: flags.canPaste !== false });
    t.push({ role: 'pasteAndMatchStyle', label: '粘贴为纯文本', enabled: flags.canPaste !== false });
    t.push({ type: 'separator' });
    t.push({ role: 'selectAll', label: '全选', enabled: flags.canSelectAll !== false });
    return t;
  }
  if (sel) {
    const short = sel.length > 14 ? sel.slice(0, 14).replace(/\s+/g, ' ') + '…' : sel.replace(/\s+/g, ' ');
    t.push({ role: 'copy', label: '复制' + (sel.length > 24 ? '（' + sel.length + ' 字）' : ''), enabled: flags.canCopy !== false });
    t.push({ role: 'selectAll', label: '全选' });
    t.push({ type: 'separator' });
    t.push({
      label: '搜索「' + short + '」',
      click: function () {
        try {
          if (shell && shell.openExternal) shell.openExternal('https://www.bing.com/search?q=' + encodeURIComponent(sel.replace(/\s+/g, ' ').slice(0, 200)));
        } catch (e) {}
      }
    });
    return t;
  }
  t.push({ role: 'selectAll', label: '全选' });
  return t;
}

module.exports = { buildContextMenuTemplate };
