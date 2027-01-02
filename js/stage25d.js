/* =========================================================
   2.5D 选角演出 · 0.20（内嵌工作台）
   - 点卡册顶栏✦图标（#s25Btn）打开全屏演出层（stage25d.html?embed=1 的 iframe）
   - 角色列表 + 立绘实时取 CardCover.url(id)：换过封面的角色直接拿自定义封面（含 dataURL），
     没换过的用默认 assets/chars/<id>.png；在演出里选人后「✓ 就用这一位」会同步卡册到那位
   - 换封面时如果演出层开着，会重新推送立绘列表即时更新
   ========================================================= */
window.Stage25D = (function () {
  'use strict';
  var mask = null, frame = null, curId = '';

  function charsPayload() {
    var out = [];
    (window.CHARACTERS || []).forEach(function (c) {
      var art = '';
      try { art = (window.CardCover && typeof CardCover.url === 'function') ? CardCover.url(c.id) : ''; } catch (e) {}
      out.push({
        id: c.id, name: c.name, cn: c.cn || '', role: c.role || '', rarity: c.rarity || '',
        acc: c.accent || '#5b8cff', acc2: c.accent2 || '#a8d4ff', tag: c.tagline || '',
        art: art || ('assets/chars/' + c.id + '.png')
      });
    });
    return out;
  }
  function sendInit() {
    if (!mask || !frame) return;
    try { frame.contentWindow.postMessage({ type: 'wb-s25-init', chars: charsPayload(), cur: curId }, '*'); } catch (e) {}
  }
  function onKey(e) {
    if (e.key === 'Escape' && mask) { e.preventDefault(); close(); }
  }
  function close() {
    if (!mask) return;
    try { window.removeEventListener('keydown', onKey); } catch (e) {}
    try { mask.parentNode && mask.parentNode.removeChild(mask); } catch (e2) {}
    mask = null; frame = null;
    try { document.body.classList.remove('s25-lock'); } catch (e3) {}
    try { if (window.syncOverlayLock) window.syncOverlayLock(); } catch (e4) {}
  }
  function open(id) {
    close();
    curId = id || (window.DeckUI && DeckUI.current && DeckUI.current()) || '';
    mask = document.createElement('div');
    mask.id = 's25Mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-modal', 'true');
    mask.setAttribute('aria-label', '2.5D 选角演出');
    mask.innerHTML = '<div class="s25-box"><iframe id="s25Frame" title="2.5D 角色演出" allow="autoplay" src="stage25d.html?embed=1"></iframe></div>';
    document.body.appendChild(mask);
    frame = mask.querySelector('#s25Frame');
    frame.addEventListener('load', sendInit);
    window.addEventListener('keydown', onKey);
    try { document.body.classList.add('s25-lock'); } catch (e) {}
    try { if (window.syncOverlayLock) window.syncOverlayLock(); } catch (e2) {}
  }

  window.addEventListener('message', function (ev) {
    var d = ev.data || {};
    if (d.type === 'wb-s25-pick') {
      if (d.id && window.DeckUI && typeof DeckUI.focus === 'function') { try { DeckUI.focus(d.id); } catch (e) {} }
      close();
    } else if (d.type === 'wb-s25-close') {
      close();
    }
  });

  function init() {
    var btn = document.getElementById('s25Btn');
    if (btn && !btn._s25Bound) {
      btn._s25Bound = true;
      btn.addEventListener('click', function () { open(); });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else setTimeout(init, 0);

  try {
    if (window.CardCover && CardCover.onChange) {
      CardCover.onChange(function () { if (mask) sendInit(); });
    }
  } catch (e) {}

  return { open: open, close: close, _debug: { charsPayload: charsPayload, isOpen: function () { return !!mask; } } };
})();
