/* =========================================================
   AI 工作台 · 上下文窗口与用量估算（0.27）
   - 窗口可在 8K – 1M tokens 之间自由调（默认 128K），存 Settings.chat.ctxWindow
   - token 数按中英混合粗估（中文 ≈ 0.68 token/字，英文/符号 ≈ 0.3 token/字符，图片按 1100 token/张）
     只是本地估算，用来显示「用得差不多了」和决定何时压缩；真实计费 / 模型上限以接口为准
   - 依赖 window.Settings（可选，没有就用默认值）
   ========================================================= */
window.CtxWin = (function () {
  'use strict';

  const MIN = 8192;        // 8K
  const MAX = 1048576;     // 1M
  const DEFAULT = 131072;  // 128K
  const PRESETS = [8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576];
  const K1 = 1024;

  function norm(n) {
    n = Number(n);
    if (!isFinite(n) || n <= 0) return DEFAULT;
    if (n <= MIN) return MIN;
    if (n >= MAX) return MAX;
    return Math.round(n / K1) * K1;
  }
  function current() {
    try {
      if (window.Settings && typeof Settings.get === 'function') {
        const c = Settings.get().chat || {};
        if (c.ctxWindow != null) return norm(c.ctxWindow);
      }
    } catch (e) {}
    return DEFAULT;
  }
  function set(n) {
    const v = norm(n);
    try {
      if (window.Settings && typeof Settings.set === 'function') Settings.set({ chat: { ctxWindow: v } });
    } catch (e) {}
    return v;
  }
  function fmt(n) {
    n = norm(n);
    return n >= MAX ? '1M' : Math.round(n / K1) + 'K';
  }
  function fmtUse(n) {
    n = Math.max(0, Number(n) || 0);
    if (n >= 1048576) return (n / 1048576).toFixed(2) + 'M';
    if (n >= 1024) return (n / K1).toFixed(1) + 'K';
    return String(Math.round(n));
  }
  function level(n) {
    n = norm(n);
    if (n <= 32768) return '轻量';
    if (n <= 131072) return '适中';
    if (n <= 262144) return '大';
    if (n <= 524288) return '超大';
    return '极限';
  }

  /* ------- token 粗估 ------- */
  function estText(s) {
    s = String(s == null ? '' : s);
    let t = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF) { t += 1.3; i++; }
      else if (c >= 0x2E80) t += 0.68;                       // CJK / 全角标点
      else if (c === 32 || c === 10 || c === 13 || c === 9) t += 0.22;
      else t += 0.3;                                          // 英文 / 数字 / 半角符号
    }
    return t;
  }
  function estContent(c) {
    if (c == null) return 0;
    if (typeof c === 'string') return estText(c);
    if (Array.isArray(c)) {
      let t = 0;
      c.forEach((p) => {
        if (!p) return;
        if (typeof p === 'string') { t += estText(p); return; }
        if (p.type === 'text' || p.type === 'input_text') t += estText(p.text || '');
        else if (p.type === 'image_url' || p.type === 'image' || p.type === 'input_image') t += 1100;
        else { try { t += estText(JSON.stringify(p)); } catch (e) {} }
      });
      return t;
    }
    if (typeof c === 'object') { try { return estText(JSON.stringify(c)); } catch (e) { return 0; } }
    return estText(String(c));
  }
  function estMessage(m) {
    if (!m) return 0;
    let t = 4 + estContent(m.content);
    if (m.tool_calls) { try { t += estText(JSON.stringify(m.tool_calls)) + 8; } catch (e) {} }
    if (m.name) t += 2;
    return t;
  }
  function estMessages(list) {
    let t = 0;
    (list || []).forEach((m) => { t += estMessage(m); });
    return t;
  }
  function estTools(schemas) {
    if (!Array.isArray(schemas) || !schemas.length) return 0;
    try { return 40 + estText(JSON.stringify(schemas)); } catch (e) { return 0; }
  }
  /* 窗口 token → 历史文本可用的字符预算（Agent.compactLoop 用） */
  function charsForTokens(tokens) {
    return Math.max(4000, Math.round((Number(tokens) || DEFAULT) * 1.45));
  }
  /* 滑块 0–100 ↔ 窗口大小（指数刻度：8K 16K 32K 64K…1M 均匀分布） */
  function sliderTo(v) {
    v = Math.max(0, Math.min(100, Number(v) || 0));
    if (v <= 0) return MIN;
    if (v >= 100) return MAX;
    return norm(MIN * Math.pow(MAX / MIN, v / 100));
  }
  function tokensToSlider(t) {
    t = norm(t);
    return Math.max(0, Math.min(100, Math.log(t / MIN) / Math.log(MAX / MIN) * 100));
  }

  return {
    MIN: MIN, MAX: MAX, DEFAULT: DEFAULT, PRESETS: PRESETS,
    norm: norm, current: current, set: set,
    fmt: fmt, fmtUse: fmtUse, level: level,
    estText: estText, estContent: estContent, estMessage: estMessage, estMessages: estMessages, estTools: estTools,
    charsForTokens: charsForTokens, sliderTo: sliderTo, tokensToSlider: tokensToSlider
  };
})();
