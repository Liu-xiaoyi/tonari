/* =========================================================
   Tonari 0.35 · 桥接回退策略（修复「静默换盘」）
   - 0.34 及以前 js/workspace.js 用 /桥接|连不上|超时/ 判断是否回退到
     OPFS 虚拟工作区：一次 30 秒写超时就把文件写进浏览器虚拟盘，工具却
     回报「已写入」，下一次读真磁盘时文件不存在。
   - 现在只有确认「桥接连不上 / 未连接」才允许退回虚拟工作区；
     超时、HTTP 错误、业务错误一律把错误返回给调用方。
   - UMD：浏览器挂到 window.BridgePolicy，Node 里 require 做单测。
   ========================================================= */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BridgePolicy = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function isBridgeDown(err) {
    const s = String(err || '');
    if (!s) return false;
    if (/超时|timed?\s*out|timeout|桥接返回 HTTP/i.test(s)) return false;
    return /连不上本地桥接|本地桥接未连接|Failed to fetch|NetworkError|ECONNREFUSED|fetch failed|网络错误/i.test(s);
  }
  return { isBridgeDown: isBridgeDown };
});
