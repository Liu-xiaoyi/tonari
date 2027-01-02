/* =========================================================
   WPImgZoom —— 侧栏图片预览的缩放 / 平移（0.34.1）
   用法：WPImgZoom.attach(box, img) → { reset, setScale }
     · 滚轮 = 以光标为中心缩放（0.2× ~ 24×，相对「适应窗口」）
     · 按住拖动 = 平移（放大后才生效）
     · 双击 = 放大 2× / 复位
     · 右下角工具条：− / 百分比 / + / 适应 / 1:1
   纯 DOM，无依赖；图片被换掉时随 box 一起销毁，无需清理。
   ========================================================= */
window.WPImgZoom = (function () {
  'use strict';
  var MIN = 0.2, MAX = 24;

  function attach(box, img) {
    if (!box || !img) return null;
    var s = 1, tx = 0, ty = 0;
    var panning = false, pid = null, sx = 0, sy = 0, stx = 0, sty = 0;

    img.draggable = false;
    img.style.transformOrigin = 'center center';

    var bar = document.createElement('div');
    bar.className = 'wp-zoombar';
    bar.innerHTML =
      '<button type="button" class="wp-zbtn" data-z="out" title="缩小（滚轮向下）">−</button>' +
      '<span class="wp-zpct" title="当前缩放（相对适应窗口）">100%</span>' +
      '<button type="button" class="wp-zbtn" data-z="in" title="放大（滚轮向上）">+</button>' +
      '<button type="button" class="wp-zbtn wp-zwide" data-z="fit" title="适应窗口（双击也可复位）">适应</button>' +
      '<button type="button" class="wp-zbtn wp-zwide" data-z="one" title="按图片原始像素 1:1 显示">1:1</button>';
    box.appendChild(bar);
    var pct = bar.querySelector('.wp-zpct');

    function apply() {
      img.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + s + ')';
      img.style.cursor = s > 1.05 ? (panning ? 'grabbing' : 'grab') : 'zoom-in';
      if (pct) pct.textContent = Math.round(s * 100) + '%';
    }

    /* 以 (cx, cy)（相对 box 中心，px）为不动点缩放到 ns */
    function setScale(ns, cx, cy) {
      ns = Math.max(MIN, Math.min(MAX, ns));
      if (Math.abs(ns - s) < 1e-4) return;
      if (cx == null) { cx = 0; cy = 0; }
      var k = ns / s;
      tx = cx - (cx - tx) * k;
      ty = cy - (cy - ty) * k;
      s = ns;
      apply();
    }

    function relToCenter(e) {
      var r = box.getBoundingClientRect();
      return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) };
    }
    function zoomAt(factor, e) {
      var c = relToCenter(e);
      setScale(s * factor, c.x, c.y);
    }
    function reset() { s = 1; tx = 0; ty = 0; apply(); }

    box.addEventListener('wheel', function (e) {
      var d = e.deltaY;
      if (e.deltaMode === 1) d *= 32;
      else if (e.deltaMode === 2) d *= 300;
      e.preventDefault();
      zoomAt(Math.exp(-d * 0.0016), e);
    }, { passive: false });

    box.addEventListener('dblclick', function (e) {
      if (e.target && e.target.closest && e.target.closest('.wp-zoombar')) return;
      if (s > 1.05) reset();
      else zoomAt(2, e);
    });

    img.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || s <= 1.05) return;
      e.preventDefault();
      panning = true; pid = e.pointerId;
      sx = e.clientX; sy = e.clientY; stx = tx; sty = ty;
      try { img.setPointerCapture(pid); } catch (err) {}
      apply();
    });
    img.addEventListener('pointermove', function (e) {
      if (!panning) return;
      tx = stx + (e.clientX - sx);
      ty = sty + (e.clientY - sy);
      apply();
    });
    function endPan() {
      if (!panning) return;
      panning = false;
      try { img.releasePointerCapture(pid); } catch (err) {}
      apply();
    }
    img.addEventListener('pointerup', endPan);
    img.addEventListener('pointercancel', endPan);

    bar.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-z]') : null;
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      var a = b.getAttribute('data-z');
      if (a === 'in') setScale(s * 1.25);
      else if (a === 'out') setScale(s / 1.25);
      else if (a === 'fit') reset();
      else if (a === 'one') {
        var r = img.getBoundingClientRect();
        var fitW = r.width / s;                    /* scale=1 时的显示宽度 */
        var nw = img.naturalWidth || fitW;
        setScale(fitW > 0 ? nw / fitW : 1);
      }
    });

    apply();
    return { reset: reset, setScale: setScale };
  }

  return { attach: attach };
})();
