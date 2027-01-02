/* =========================================================
   Tonari · 本轮对话预估费用（0.32）
   按公开价目粗略换算成人民币（USD→CNY 7.2），仅做量级参考：
     - 优先用接口返回的 usage（prompt / completion tokens）
     - 接口没有返回 usage 时，按字符数用 CtxWin 估算（标记「粗估」）
     - 未计缓存折扣、批量优惠、活动价、汇率波动、图片 / 工具附加计费
   ========================================================= */
window.WBCost = (function () {
  'use strict';
  const USD = 7.2;
  /* 单位：人民币元 / 1M tokens（in = 输入，out = 输出） */
  const PRICING = [
    { re: /^local$|^ollama$/i, label: '本地模型（免费）', in: 0, out: 0, local: true },
    /* DeepSeek */
    { re: /deepseek[-_ ]?(flash|chat|v4|v3)/i, label: 'DeepSeek Flash / Chat', in: 2, out: 8 },
    { re: /deepseek[-_ ]?(reasoner|r1)/i, label: 'DeepSeek Reasoner', in: 4, out: 16 },
    /* Anthropic Claude */
    { re: /claude.*(opus)/i, label: 'Claude Opus', in: 108, out: 540 },
    { re: /claude.*(sonnet)/i, label: 'Claude Sonnet', in: 21.6, out: 108 },
    { re: /claude.*(haiku)/i, label: 'Claude Haiku', in: 5.8, out: 28.8 },
    /* OpenAI */
    { re: /gpt[-_ ]?4o[-_ ]?mini/i, label: 'GPT-4o mini', in: 1.1, out: 4.4 },
    { re: /gpt[-_ ]?4\.1[-_ ]?mini/i, label: 'GPT-4.1 mini', in: 3.2, out: 12.8 },
    { re: /gpt[-_ ]?4\.1/i, label: 'GPT-4.1', in: 14.4, out: 57.6 },
    { re: /gpt[-_ ]?5[-_ ]?mini/i, label: 'GPT-5 mini', in: 2.2, out: 17.6 },
    { re: /gpt[-_ ]?5/i, label: 'GPT-5', in: 10.8, out: 86.4 },
    { re: /gpt[-_ ]?4o/i, label: 'GPT-4o', in: 18, out: 72 },
    { re: /o4[-_ ]?mini/i, label: 'o4-mini', in: 8.6, out: 34.6 },
    { re: /(^|[-_/])o3([-_/]|$)/i, label: 'o3', in: 14.4, out: 57.6 },
    { re: /(^|[-_/])o1([-_/]|$)/i, label: 'o1', in: 108, out: 432 },
    /* Google Gemini */
    { re: /gemini.*flash[-_ ]?lite|flash[-_ ]?lite/i, label: 'Gemini Flash-Lite', in: 0.55, out: 2.2 },
    { re: /gemini.*flash/i, label: 'Gemini Flash', in: 2.2, out: 18 },
    { re: /gemini.*pro/i, label: 'Gemini Pro', in: 9, out: 72 },
    /* xAI Grok */
    { re: /grok[-_ ]?4[-_ ]?fast/i, label: 'Grok 4 Fast', in: 1.5, out: 3.6 },
    { re: /grok[-_ ]?3[-_ ]?mini/i, label: 'Grok 3 mini', in: 2.2, out: 8.6 },
    { re: /grok/i, label: 'Grok', in: 21.6, out: 108 },
    /* 通义千问 */
    { re: /qwen.*turbo/i, label: 'Qwen Turbo', in: 0.3, out: 0.6 },
    { re: /qwen.*plus/i, label: 'Qwen Plus', in: 0.8, out: 2 },
    { re: /qwen.*max/i, label: 'Qwen Max', in: 2.4, out: 9.6 },
    { re: /qwen/i, label: 'Qwen', in: 1.5, out: 6 },
    /* 智谱 GLM */
    { re: /glm.*air/i, label: 'GLM Air', in: 0.8, out: 2 },
    { re: /glm[-_ ]?4\.5|glm/i, label: 'GLM', in: 2, out: 8 },
    /* Kimi / 月之暗面 */
    { re: /kimi|moonshot/i, label: 'Kimi / Moonshot', in: 4, out: 16 },
    /* 豆包 / 文心 */
    { re: /doubao|豆包/i, label: '豆包', in: 0.8, out: 2 },
    { re: /ernie|wenxin|文心/i, label: '文心 ERNIE', in: 0.8, out: 2 },
    /* 兜底 */
    { re: /.*/, label: '默认价目', in: 2, out: 8, assumed: true }
  ];

  function priceOf(model, baseUrl) {
    const u = String(baseUrl || '');
    if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(\/|$)/i.test(u)) return { label: '本地模型（免费）', in: 0, out: 0, local: true };
    const m = String(model || '').trim().toLowerCase();
    if (!m) return PRICING[PRICING.length - 1];
    for (let i = 0; i < PRICING.length; i++) { if (PRICING[i].re.test(m)) return PRICING[i]; }
    return PRICING[PRICING.length - 1];
  }

  function estTokens(text) {
    const t = String(text || '');
    if (!t) return 0;
    try { if (window.CtxWin && typeof CtxWin.estText === 'function') return CtxWin.estText(t); } catch (e) {}
    return Math.ceil(t.length / 2);
  }

  /* opts: { model, baseUrl, prompt, completion, cached, inText, outText, exact } */
  function estimate(opts) {
    const o = opts || {};
    const p = priceOf(o.model, o.baseUrl);
    const hasNums = o.prompt != null || o.completion != null;
    const tin = o.prompt != null ? Math.max(0, Number(o.prompt) || 0) : estTokens(o.inText || '');
    const tout = o.completion != null ? Math.max(0, Number(o.completion) || 0) : estTokens(o.outText || '');
    const cin = tin * p.in / 1e6;
    const cout = tout * p.out / 1e6;
    const total = cin + cout;
    return {
      v: 1, model: String(o.model || ''), label: p.label, in: Math.round(tin), out: Math.round(tout),
      cached: Math.round(Number(o.cached) || 0),
      cin: Math.round(cin * 1e6) / 1e6, cout: Math.round(cout * 1e6) / 1e6, total: Math.round(total * 1e6) / 1e6,
      cur: 'CNY', priceIn: p.in, priceOut: p.out,
      exact: !!o.exact && hasNums, assumed: !!p.assumed, local: !!p.local, at: Date.now()
    };
  }

  function fmtMoney(n) {
    n = Number(n) || 0;
    if (n <= 0) return '¥0';
    if (n < 0.00005) return '<¥0.0001';
    if (n < 0.01) return '¥' + n.toFixed(4);
    if (n < 1) return '¥' + n.toFixed(3);
    return '¥' + n.toFixed(2);
  }
  function short(c) { if (!c) return ''; return '≈ ' + fmtMoney(c.total); }
  function tooltip(c) {
    if (!c) return '';
    const parts = [
      '本轮费用估算：输入 ' + Number(c.in || 0).toLocaleString() + ' tokens × ¥' + c.priceIn + '/M + 输出 ' + Number(c.out || 0).toLocaleString() + ' tokens × ¥' + c.priceOut + '/M = ' + fmtMoney(c.total),
      c.exact ? '按接口返回的 usage 计算' : '接口未返回 usage，按字符数粗估',
      c.assumed ? '模型价目未知，按默认 ¥2 / ¥8 估算' : '',
      c.local ? '本地模型，不计费' : '',
      '未计缓存折扣、优惠活动与汇率波动；仅供参考'
    ];
    return parts.filter(Boolean).join(' · ');
  }
  function describe(c) {
    if (!c) return '';
    return '本轮预估费用 ' + fmtMoney(c.total) + '（输入 ' + c.in + ' / 输出 ' + c.out + ' tokens' + (c.exact ? '' : '，粗估') + '）';
  }
  function sanitize(c) {
    if (!c || typeof c !== 'object') return null;
    const total = Number(c.total);
    if (!isFinite(total)) return null;
    const o = {
      v: 1, model: String(c.model || '').slice(0, 80), label: String(c.label || '').slice(0, 60),
      in: Math.max(0, Math.round(Number(c.in) || 0)), out: Math.max(0, Math.round(Number(c.out) || 0)),
      total: Math.max(0, total), cur: 'CNY', priceIn: Number(c.priceIn) || 0, priceOut: Number(c.priceOut) || 0,
      exact: !!c.exact, assumed: !!c.assumed, local: !!c.local, at: Number(c.at) || Date.now()
    };
    if (c.cached) o.cached = Math.max(0, Math.round(Number(c.cached) || 0));
    return o;
  }

  return { USD: USD, PRICING: PRICING, priceOf: priceOf, estimate: estimate, fmtMoney: fmtMoney, short: short, tooltip: tooltip, describe: describe, sanitize: sanitize, estTokens: estTokens };
})();
