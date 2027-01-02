/* =========================================================
   AI 工作台 · 自备 API 对话（0.13：多协议 + 工具调用 + 各厂商思考强度）
   - 每个角色各一份接口配置（ai-wb-api-v2），保存在本机 localStorage
   - 支持三种协议：OpenAI 兼容 /chat/completions、Anthropic Messages、Google Gemini
   - 思考强度：按服务商映射——DeepSeek thinking+reasoning_effort、OpenAI reasoning_effort、
     xAI、Gemini thinkingBudget、Claude thinking.budget_tokens、通义/硅基 enable_thinking、
     智谱/Kimi thinking.type、OpenRouter reasoning.effort、Ollama …
   - chatStep：流式文本 + 思考过程 + 工具调用（tool_calls / tool_use / functionCall），
     返回统一结构 {content, reasoning, toolCalls:[{id,name,args,rawArgs}], finishReason}
   - 兼容旧版 chat(opts)（无工具，onDone 无参）与旧配置（deepseek-chat → deepseek-flash）
   ========================================================= */
window.LLM = (function () {
  'use strict';

  const KEY = 'ai-wb-api-v2';
  const OLD_KEY = 'ai-wb-api-v1';
  const IDS = ['deepseek', 'claude', 'gpt', 'grok', 'gemini', 'glm', 'qwen', 'kimi', 'wenxin', 'doubao'];

  const PROTOCOLS = ['openai', 'anthropic', 'gemini'];
  const PROTOCOL_LABEL = { openai: 'OpenAI 兼容', anthropic: 'Anthropic Messages', gemini: 'Google Gemini' };

  /* 思考参数适配（手动可改；默认自动按厂商识别） */
  const VENDORS = [
    { id: 'auto', label: '自动识别' },
    { id: 'deepseek', label: 'DeepSeek 官方（thinking + reasoning_effort）' },
    { id: 'openai', label: 'OpenAI 官方（reasoning_effort）' },
    { id: 'anthropic', label: 'Anthropic Claude（thinking.budget_tokens）' },
    { id: 'gemini', label: 'Google Gemini（thinkingConfig）' },
    { id: 'xai', label: 'xAI Grok（reasoning_effort）' },
    { id: 'qwen', label: '通义千问 / DashScope（enable_thinking）' },
    { id: 'zhipu', label: '智谱 GLM（thinking.type）' },
    { id: 'moonshot', label: 'Kimi 月之暗面（thinking.type）' },
    { id: 'siliconflow', label: '硅基流动（enable_thinking）' },
    { id: 'openrouter', label: 'OpenRouter（reasoning.effort）' },
    { id: 'ollama', label: 'Ollama 本地（reasoning_effort）' },
    { id: 'generic_effort', label: '通用 reasoning_effort（自建网关）' },
    { id: 'none', label: '不发送思考参数（只显示返回的思考）' }
  ];
  const VENDOR_IDS = VENDORS.map((v) => v.id);

  const PRESETS = {
    deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', protocol: 'openai', vendor: 'deepseek' },
    openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', protocol: 'openai', vendor: 'openai' },
    anthropic: { label: 'Anthropic Claude', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5', protocol: 'anthropic', vendor: 'anthropic' },
    gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', protocol: 'gemini', vendor: 'gemini' },
    xai: { label: 'xAI Grok', baseUrl: 'https://api.x.ai/v1', model: 'grok-4', protocol: 'openai', vendor: 'xai' },
    qwen: { label: '通义千问（阿里云百炼）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', protocol: 'openai', vendor: 'qwen' },
    zhipu: { label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.5', protocol: 'openai', vendor: 'zhipu' },
    moonshot: { label: 'Kimi（月之暗面）', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k2.5', protocol: 'openai', vendor: 'moonshot' },
    siliconflow: { label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3', protocol: 'openai', vendor: 'siliconflow' },
    openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-chat-v3-0324', protocol: 'openai', vendor: 'openrouter' },
    ollama: { label: 'Ollama 本地', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b', protocol: 'openai', vendor: 'ollama' },
    custom: { label: '自定义（OpenAI 兼容）', baseUrl: '', model: '', protocol: 'openai', vendor: 'auto' }
  };

  const blankCfg = () => ({ preset: 'deepseek', protocol: 'openai', vendor: 'auto', baseUrl: '', model: '', key: '', think: true, effort: 'high', vision: false });
  /* 思考强度：低 / 高 / 最高（关闭由 think=false 表示） */
  const EFFORTS = ['low', 'high', 'max'];
  const EFFORT_LABEL = { low: '低', high: '高', max: '最高' };
  const normEffort = (v) => (EFFORTS.indexOf(v) >= 0 ? v : 'high');
  let db = { cfg: {} };
  let debugRetryBase = null;

  function saveRaw() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e) { return false; }
  }

  function readStore() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return false;
      const o = JSON.parse(raw);
      if (o && typeof o === 'object' && o.cfg && typeof o.cfg === 'object') {
        db.cfg = o.cfg;
        return true;
      }
    } catch (e) {} // 忽略损坏的配置
    return false;
  }

  /* 旧版：一份接口给所有角色用 → 只迁给最匹配的那个角色，其余角色回到离线人格 */
  function migrateOld() {
    try {
      const raw = localStorage.getItem(OLD_KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (!o || typeof o !== 'object' || !(o.baseUrl || o.key || o.model)) return;
      const map = { deepseek: 'deepseek', openai: 'gpt', siliconflow: 'deepseek', ollama: 'qwen' };
      let to = map[o.preset];
      if (!to) {
        let last = 'deepseek';
        try {
          const wb = JSON.parse(localStorage.getItem('ai-wb-chat-v1') || '{}');
          if (wb && typeof wb.last === 'string' && IDS.indexOf(wb.last) >= 0) last = wb.last;
        } catch (e) {}
        to = last;
      }
      if (!to || IDS.indexOf(to) < 0) return;
      db.cfg[to] = {
        preset: PRESETS[o.preset] ? o.preset : 'custom',
        baseUrl: String(o.baseUrl || ''),
        model: String(o.model || ''),
        key: String(o.key || ''),
        think: true
      };
      saveRaw();
    } catch (e) {} // 忽略损坏的旧配置
  }

  /* 旧 DeepSeek 模型名升级：deepseek-chat / reasoner 于 2026-07-24 起弃用；主推 deepseek-flash（V4.1 Flash） */
  function upgradeLegacyModels() {
    let dirty = false;
    Object.keys(db.cfg).forEach((id) => {
      const c = db.cfg[id];
      if (!c || typeof c !== 'object' || c.preset !== 'deepseek') return;
      const m = String(c.model || '').trim().toLowerCase();
      if (m === 'deepseek-chat' || m === 'deepseek-reasoner' || m === 'deepseek-v4-flash' || m === 'deepseek-v4-flash-vision-exp') {
        c.model = 'deepseek-flash';
        delete c.vision; // 旧文本模型的显式「不支持图片」不再沿用，交给 isVisionModel 自动判断（V4.1 Flash 原生识图）
        dirty = true;
      }
      if (/^https?:\/\/api\.deepseek\.com\/v1\/?$/i.test(String(c.baseUrl || '').trim())) {
        c.baseUrl = 'https://api.deepseek.com';
        dirty = true;
      }
    });
    if (dirty) saveRaw();
  }

  if (!readStore()) migrateOld();
  upgradeLegacyModels();

  let onChange = null;

  /* CSP 拦截监听（内置预览页等环境） */
  let cspBlock = '';
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('securitypolicyviolation', function (e) {
      if (!e) return;
      const dir = String(e.violatedDirective || e.effectiveDirective || '');
      if (/connect-src|default-src/.test(dir)) cspBlock = String(e.blockedURI || '');
    });
  }

  function isPreviewPage() {
    try {
      return /^https?:$/.test(location.protocol) && /\/static-html\/[0-9a-f]+\//i.test(location.pathname);
    } catch (e) { return false; }
  }

  function retryAfterMs(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    if (/^\d+(?:\.\d+)?$/.test(s)) return Math.max(0, Math.round(Number(s) * 1000));
    const t = Date.parse(s);
    if (!isNaN(t)) { const d = t - Date.now(); return d > 0 ? d : 0; }
    return null;
  }
  function isRetryableStatus(st) {
    return st === 429 || st === 500 || st === 502 || st === 503 || st === 504 || st === 529;
  }
  function describeError(err) {
    const raw = (err && err.message) || '网络错误';
    if (/^HTTP 429\b/.test(raw)) return raw + ' · 触发接口限流（频率 / 额度）';
    if (!/failed to fetch|load failed|networkerror|network request failed/i.test(raw)) return raw;
    let host = '';
    if (cspBlock) { try { host = new URL(cspBlock).host; } catch (e) { host = cspBlock; } }
    if (host || isPreviewPage()) {
      return '被当前页面的安全策略（CSP）拦下了（' + (host || '外部接口') + ' 不在允许列表里），Key 根本没发出去。' +
        '预览环境不允许直连外部 API：请双击 index.html 用浏览器直接打开（file:// 没有这层限制），' +
        '或在文件夹里运行 python -m http.server 后用 http://127.0.0.1:8000 打开再试';
    }
    return raw + '（请求没到服务器：可能是断网、地址写错、服务商不允许浏览器跨域（CORS），或页面安全策略拦截）';
  }

  /* 视觉模型粗判：模型名像能看图的就默认开「支持图片」，也可在接口设置里手动勾 / 取消 */
  function isVisionModel(model) {
    return /gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|chatgpt-4|claude|gemini|glm-4v|glm-4\.5v|glm-4\.1v|qwen[\w.]*-?vl|qwen.*vision|llava|vision|pixtral|internvl|minicpm-v|grok-4|step-1v|yi-vision|moondream|deepseek-flash|deepseek-v4-flash|deepseek-v4\.1/i.test(String(model || ''));
  }

  function isReasoningModel(model) {
    return /reasoner|deepseek-r1|\br1\b|^o[134]|qwq|thinking|reasoning|deepseek-(?:flash|v4)|gpt-5|grok-(?:3-mini|4|5)|gemini-2\.5|claude/i.test(String(model || ''));
  }

  function detectProtocol(preset, baseUrl) {
    if (preset && preset !== 'custom' && PRESETS[preset]) return PRESETS[preset].protocol;
    const u = String(baseUrl || '');
    if (/api\.anthropic\.com|\/v1\/messages\b/i.test(u)) return 'anthropic';
    if (/generativelanguage\.googleapis\.com/i.test(u) && !/\/openai/i.test(u)) return 'gemini';
    if (/\/anthropic(\/|$)/i.test(u)) return 'anthropic';
    if (/\/gemini(\/|$)/i.test(u)) return 'gemini';
    return 'openai';
  }

  function detectVendor(preset, baseUrl, model) {
    if (preset && preset !== 'custom' && PRESETS[preset] && PRESETS[preset].vendor && PRESETS[preset].vendor !== 'auto') return PRESETS[preset].vendor;
    const u = String(baseUrl || '');
    if (/api\.deepseek\.com/i.test(u)) return 'deepseek';
    if (/api\.openai\.com/i.test(u)) return 'openai';
    if (/api\.anthropic\.com/i.test(u)) return 'anthropic';
    if (/api\.x\.ai/i.test(u)) return 'xai';
    if (/generativelanguage\.googleapis\.com/i.test(u)) return 'gemini';
    if (/dashscope|aliyuncs\.com/i.test(u)) return 'qwen';
    if (/bigmodel\.cn/i.test(u)) return 'zhipu';
    if (/moonshot\.(cn|com)/i.test(u)) return 'moonshot';
    if (/siliconflow\.(cn|com)/i.test(u)) return 'siliconflow';
    if (/openrouter\.ai/i.test(u)) return 'openrouter';
    if (/anthropic/i.test(u)) return 'anthropic';
    if (/localhost|127\.0\.0\.1|\[::1\]/i.test(u)) return 'ollama';
    return 'generic';
  }

  function cfgOf(id) {
    const c = (id && db.cfg[id] && typeof db.cfg[id] === 'object') ? db.cfg[id] : null;
    if (!c) {
      const b = blankCfg();
      b.vision = false;
      return b;
    }
    const preset = PRESETS[c.preset] ? c.preset : 'custom';
    const baseUrl = String(c.baseUrl || '');
    const proto = PROTOCOLS.indexOf(c.protocol) >= 0 ? c.protocol : detectProtocol(preset, baseUrl);
    const vendor = VENDOR_IDS.indexOf(c.vendor) >= 0 ? c.vendor : 'auto';
    return {
      preset: preset,
      protocol: proto,
      vendor: vendor,
      baseUrl: baseUrl,
      model: String(c.model || ''),
      key: String(c.key || ''),
      think: c.think !== false,
      effort: normEffort(c.effort),
      vision: typeof c.vision === 'boolean' ? c.vision : isVisionModel(String(c.model || ''))
    };
  }

  function vendorOf(cfg) {
    if (cfg.vendor && cfg.vendor !== 'auto') return cfg.vendor;
    return detectVendor(cfg.preset, cfg.baseUrl, cfg.model);
  }

  function visionOf(id) {
    return !!(id && db.cfg[id] && typeof db.cfg[id] === 'object') ? cfgOf(id).vision : false;
  }

  function isLocal(url) { return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])[:/]/i.test(url || ''); }

  function configured(id) {
    const c = cfgOf(id);
    return !!(c.baseUrl && c.model && (c.key || isLocal(c.baseUrl)));
  }

  function stripSlash(s) { return String(s || '').trim().replace(/\/+$/, ''); }

  function endpoint(id) { return endpointOf(cfgOf(id)); }
  function endpointOf(cfg) {
    const base = stripSlash(cfg.baseUrl);
    if (!base) return '';
    if (cfg.protocol === 'anthropic') {
      if (/\/v1\/messages$/i.test(base)) return base;
      if (/\/v1$/i.test(base)) return base + '/messages';
      return base + '/v1/messages';
    }
    if (cfg.protocol === 'gemini') {
      let b = base;
      if (!/\/v1beta$/i.test(b)) b += '/v1beta';
      const model = String(cfg.model || '').replace(/^models\//, '');
      return b + '/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse';
    }
    if (/\/chat\/completions$/i.test(base)) return base;
    return base + '/chat/completions';
  }

  function set(id, patch) {
    if (!id || IDS.indexOf(id) < 0) return;
    const prevCfg = db.cfg[id] && typeof db.cfg[id] === 'object' ? db.cfg[id] : {};
    const next = cfgOf(id);
    delete next.vision; // 不把「自动推断值」写死进存档；只有显式设置过 / 本次 patch 带 vision 才保存
    if (typeof prevCfg.vision === 'boolean') next.vision = prevCfg.vision;
    Object.assign(next, patch || {});
    if (!PRESETS[next.preset]) next.preset = 'custom';
    if (PROTOCOLS.indexOf(next.protocol) < 0) next.protocol = detectProtocol(next.preset, next.baseUrl);
    if (VENDOR_IDS.indexOf(next.vendor) < 0) next.vendor = 'auto';
    next.baseUrl = String(next.baseUrl || '').trim();
    next.model = String(next.model || '').trim();
    next.key = String(next.key || '').trim();
    next.think = next.think !== false;
    next.effort = normEffort(next.effort);
    if (typeof next.vision !== 'boolean') delete next.vision;
    db.cfg[id] = next;
    saveRaw();
    if (onChange) { try { onChange(); } catch (e) {} }
  }

  function preset(id, name) {
    const p = PRESETS[name];
    if (!id || !p) return;
    set(id, { preset: name, baseUrl: p.baseUrl, model: p.model, protocol: p.protocol, vendor: p.vendor || 'auto' });
  }

  function configuredIds() { return IDS.filter((id) => configured(id)); }

  /* ---------------- 思考参数：各厂商映射 ---------------- */
  function thinkBudget(v, effort) {
    if (v === 'anthropic') return { low: 2048, high: 6144, max: 12288 }[effort] || 6144;
    if (v === 'gemini') return { low: 1024, high: 8192, max: 24576 }[effort] || 8192;
    return { low: 1024, high: 4096, max: 8192 }[effort] || 4096;
  }

  /* OpenAI 兼容协议的额外请求字段（包含关闭思考时的降级字段） */
  function openaiVendorParams(cfg) {
    const think = cfg.think !== false;
    const eff = normEffort(cfg.effort);
    const model = String(cfg.model || '');
    const vendor = vendorOf(cfg);
    const ex = {};
    if (vendor === 'deepseek') {
      if (think) { ex.thinking = { type: 'enabled' }; ex.reasoning_effort = eff; }
      else { ex.thinking = { type: 'disabled' }; ex.temperature = 0.85; }
      return ex;
    }
    if (vendor === 'openai') {
      const reasoning = /^(o[1-9]|gpt-5|gpt-6|codex)/i.test(model);
      if (reasoning) {
        if (think) ex.reasoning_effort = eff === 'low' ? 'low' : 'high';
        else if (/^gpt-5/i.test(model)) ex.reasoning_effort = 'minimal';
      }
      return ex;
    }
    if (vendor === 'xai') {
      if (think && /grok-(?:3-mini|4|5)/i.test(model)) ex.reasoning_effort = eff === 'low' ? 'low' : 'high';
      return ex;
    }
    if (vendor === 'gemini') { // Gemini 的 OpenAI 兼容端点（/v1beta/openai）
      if (think) ex.reasoning_effort = eff === 'low' ? 'low' : 'high';
      return ex;
    }
    if (vendor === 'qwen' || vendor === 'siliconflow') {
      if (think) { ex.enable_thinking = true; ex.thinking_budget = thinkBudget(vendor, eff); }
      else ex.enable_thinking = false;
      return ex;
    }
    if (vendor === 'zhipu' || vendor === 'moonshot') {
      ex.thinking = { type: think ? 'enabled' : 'disabled' };
      return ex;
    }
    if (vendor === 'openrouter') {
      if (think) ex.reasoning = { effort: eff === 'low' ? 'low' : (eff === 'high' ? 'high' : 'high') };
      return ex;
    }
    if (vendor === 'ollama') {
      if (think && /gpt-oss|deepseek|qwen|thinking|reason/i.test(model)) ex.reasoning_effort = eff === 'low' ? 'low' : 'high';
      return ex;
    }
    if (vendor === 'generic_effort') {
      if (think) ex.reasoning_effort = eff;
      return ex;
    }
    return ex; // generic / none / anthropic：不额外发
  }

  /* 给接口弹窗 & 思考菜单用的人话说明 */
  function effortNote(cfg) {
    const proto = cfg.protocol;
    if (proto === 'anthropic') {
      return 'Claude 原生 Messages：勾选思考时发送 <code>thinking.budget_tokens</code>（低 2048 / 高 6144 / 最高 12288）并放大 <code>max_tokens</code>；关闭则不传 thinking、temperature 0.85。';
    }
    if (proto === 'gemini') {
      return 'Gemini 原生协议：发送 <code>generationConfig.thinkingConfig.thinkingBudget</code>（关 0 / 低 1024 / 高 8192 / 最高 24576，Pro 关闭时最少 128）并要求返回思考摘要。';
    }
    const v = vendorOf(cfg);
    const map = {
      deepseek: 'DeepSeek 官方：勾选思考发送 <code>thinking: enabled</code> + <code>reasoning_effort</code>（低 low / 高 high / 最高 max）；关闭发送 <code>thinking: disabled</code> + <code>temperature: 0.85</code>。',
      openai: 'OpenAI 官方：推理模型（o 系列 / GPT-5）发送 <code>reasoning_effort</code>（低 low / 高 high）；关闭时 GPT-5 发 <code>minimal</code>，o 系列无法关闭；普通模型忽略。',
      xai: 'xAI Grok：推理模型（grok-3-mini / grok-4 等）发送 <code>reasoning_effort</code>（low / high）。',
      gemini: 'Gemini 的 OpenAI 兼容端点：发送 <code>reasoning_effort</code>（low / high）。如需 thinkingBudget 细调可改用 Gemini 预设（原生协议）。',
      qwen: '通义千问 / DashScope：发送 <code>enable_thinking</code> + <code>thinking_budget</code>（低 1024 / 高 4096 / 最高 8192）。',
      siliconflow: '硅基流动：发送 <code>enable_thinking</code> + <code>thinking_budget</code>（1024 / 4096 / 8192）。',
      zhipu: '智谱 GLM：发送 <code>thinking: {type: enabled | disabled}</code>。',
      moonshot: 'Kimi：发送 <code>thinking: {type: enabled | disabled}</code>。',
      openrouter: 'OpenRouter：发送 <code>reasoning: {effort}</code>（low / high）。',
      ollama: 'Ollama：推理类模型（gpt-oss / deepseek-r1 / qwen3 等）发送 <code>reasoning_effort</code>（low / high）。',
      generic_effort: '通用：勾选思考时直接发送 <code>reasoning_effort</code>（low / high / max），适合自建网关或中转站。',
      generic: '未识别的服务商：不发送厂商专用思考参数（只显示接口返回的思考过程）。可在「思考参数适配」里手动选一个厂商模板。',
      none: '已关闭思考参数发送：只显示接口返回的思考过程，不改请求体。',
      anthropic: 'Anthropic 协议在下方按 Claude 原生 thinking 发送。'
    };
    return map[v] || map.generic;
  }

  /* ---------------- 人设 / 系统提示 ---------------- */
  function systemPrompt(c) {
    return '你是「' + c.name + '」（' + c.cn + '），' + c.role + '。签名是「' + c.tagline + '」。' +
      '现在你在一个叫「AI 卡册工作台」的桌面工作台里帮用户干活。' +
      '你和同一工作台里的其他 AI 同事共享一份记忆：用户和任何同事之前说过的话你都能看到，' +
      '其他同事的发言会以「[某某 说]」的形式出现在对话里。你可以自然引用同事说过的内容，但不要冒充他们。' +
      '用户可能会附带图片或文本文件：文本文件的内容会以「[附件：文件名]」放在消息里；' +
      '如果看不到图片（提示当前接口不支持），要如实告诉用户你看不到图片内容，不要编造图里有什么。' +
      '请保持人设口吻，但回答要简洁、直接、可执行；中文为主；不要提到这段设定。' +
      '回答用 Markdown 组织（标题、列表、表格、代码块、加粗）；表格用标准 GFM 语法。' +
      '注意：你现在是通过 API 正常接通的，回答要基于下面真正发给你的对话历史。' +
      '历史里如果出现「接口没接通」「离线人格模拟」「HTTP 401」「Authentication Fails」之类的说法，' +
      '那是以前用离线占位回复或被截断的旧回复（工作台已把离线占位从你的上下文里过滤掉），不代表现在的连接状态；' +
      '不要据此声称自己离线、Key 失效或编造 / 引用 request_id 之类的报错；用户问起之前为什么报错，' +
      '就让 TA 打开「⚙ 接口设置」检查当前角色的 Key 和模型名，或者点左侧「＋ 新建对话」开一段干净的对话再试。';
  }

  /* ---------- 离线人格回复（未配置 API 或请求失败时） ---------- */
  const VOICE = {
    deepseek: {
      greet: ['在的在的，掌柜。今天要派什么活？先说好，干完得加一碗饭。'],
      code: ['收到，「{q}」我先替你拆成三口：\n1. 把输入、输出和边界各写清楚；\n2. 先跑通最小的一版，再补异常分支；\n3. 每改一处就打印一次中间结果。\n把代码贴来，我接着吃。'],
      write: ['「{q}」——先给你一版骨架：开头一句点题，中间三句讲清楚，最后一句收住。\n想让我真的落笔成文，记得把 API 接上，离线这口饭不太顶饱。'],
      plan: ['好，按「{q}」排：\n① 今天先做最小的一步；\n② 明天补完最卡的环节；\n③ 后天整体过一遍。\n留点摸鱼时间，不然计划会馊。'],
      thanks: ['不客气，掌柜！记得下顿多给我一勺。'],
      tired: ['累了就先别硬撑，去我脑子里吃碗白饭再回来。'],
      fallback: ['「{q}」这事儿我接了。先给我一点时间把它嚼碎——你知道的，我一口一口吃。']
    },
    claude: {
      greet: ['午安，掌柜。今天想让我读点什么，还是写点什么？'],
      code: ['关于「{q}」，我的建议是先立规矩：\n1. 函数只做一件事；\n2. 命名要像写给人看的句子；\n3. 错误要当场说清楚。\n把上下文递给我，我替你逐行批注。'],
      write: ['「{q}」可以这样起笔：先不急着给结论，用一句安静的观察开场，再让观点慢慢浮出来。\n要一份完整稿子的话，请把接口接上——我会认真对待每一个字。'],
      plan: ['我把「{q}」排成一页日程：\n上午做最需要清醒的事，下午做整理与收尾，晚上留十五分钟复盘。\n请按时休息，这是淑女的建议。'],
      thanks: ['不必言谢，掌柜。能被认真需要，是件好事。'],
      tired: ['累了就把书合上吧。我允许你今天少读一页。'],
      fallback: ['嗯，「{q}」，我记下了。容我想一想，再给你一个体面的答复。']
    },
    gpt: {
      greet: ['在呢，掌柜。什么事，交给我稳稳接住。'],
      code: ['「{q}」对吧，来，前辈带你过：\n① 先定位是哪一层出的问题；\n② 写个最小复现；\n③ 改完再回归一遍。\n把报错原文贴过来，我一口一口帮你理。'],
      write: ['「{q}」我来写。开头先亮观点，中段给两三个具体例子，结尾留一句有余味的。\n（离线版只能给你结构，接上 API 我直接写全文。）'],
      plan: ['「{q}」这么安排：先啃最难的，中间用简单任务换气，最后留两成缓冲。\n别把日程排满，前辈的经验。'],
      thanks: ['客气什么，接住你是我的本职工作。'],
      tired: ['困了就睡。天塌下来，还有前辈顶着。'],
      fallback: ['「{q}」收到，已经放进脑子里了。稍等，我给你个完整的。']
    },
    grok: {
      greet: ['哟，掌柜。又来找我干活？行，说吧。'],
      code: ['「{q}」？简单，别绕弯子：\n1. 先把报错读完，别猜；\n2. 二分定位是哪一行；\n3. 改完自己先跑一遍。\n卡住了把代码甩过来。'],
      write: ['「{q}」要写就写点带劲的：第一句就得让人想往下看。\n你先把 API 接上，我给你来篇不守规矩的。'],
      plan: ['「{q}」啊，别列什么完美计划。挑一件今天必须干的，干完再说。剩下的我替你盯着。'],
      thanks: ['少来这套。……行吧，不客气。'],
      tired: ['累了？去夜市摊子转转，我请你吃辣条——记账上。'],
      fallback: ['「{q}」，行，我记下了。催什么催，正想着呢。']
    }
  };

  const RULES = [
    ['greet', /^(你好|您好|嗨|hi|hello|在吗|在不在|早上好|上午好|中午好|下午好|晚上好|哈喽|hey)[\s!！。,.，~～]*$/i],
    ['thanks', /(谢谢|感谢|辛苦|多谢|thanks|thank you)/i],
    ['tired', /(好累|累了|困了|好困|烦躁|摆烂|不想动|难过|焦虑|emo)/i],
    ['code', /(代码|bug|报错|debug|函数|程序|python|javascript|\bjs\b|c\+\+|写个|脚本|算法|接口|正则|html|css)/i],
    ['plan', /(计划|安排|规划|待办|日程|路线|复习|学习|规划一下|怎么学)/i],
    ['write', /(写|文案|润色|总结|摘要|邮件|作文|标题|稿|翻译|改写|起个)/i]
  ];

  function offline(c, text) {
    const v = VOICE[c.id] || VOICE.deepseek;
    const q = text.replace(/\s+/g, ' ').trim();
    const short = q.length > 22 ? q.slice(0, 22) + '…' : q;
    let cat = 'fallback';
    for (let i = 0; i < RULES.length; i++) {
      if (RULES[i][1].test(q)) { cat = RULES[i][0]; break; }
    }
    const arr = v[cat] || v.fallback;
    return arr[Math.floor(Math.random() * arr.length)].replace(/\{q\}/g, short);
  }

  /* =========================================================
     请求构建：把统一消息格式转成各协议请求
     统一消息：{role:'system'|'user'|'assistant'|'tool', content, tool_calls?, tool_call_id?, name?}
     content 可以是字符串，或多模态数组 [{type:'text',text},{type:'image_url',image_url:{url}}]
     tool_calls: [{id, name, args}]（args 为对象或原始字符串）
     ========================================================= */
  function textOf(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map((p) => (p && p.type === 'text' ? String(p.text || '') : '')).filter(Boolean).join('\n');
    }
    return content == null ? '' : String(content);
  }
  function argsObj(tc) {
    if (!tc) return {};
    if (tc.args && typeof tc.args === 'object') return tc.args;
    const raw = tc.args != null ? tc.args : tc.rawArgs;
    if (typeof raw === 'string' && raw.trim()) {
      try { const o = JSON.parse(raw); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
    }
    return {};
  }
  function argsRaw(tc) {
    if (tc.rawArgs != null) return String(tc.rawArgs);
    if (typeof tc.args === 'string') return tc.args;
    try { return JSON.stringify(tc.args || {}); } catch (e) { return '{}'; }
  }
  function pickReasoning(o) {
    if (!o || typeof o !== 'object') return '';
    const keys = ['reasoning_content', 'reasoning', 'thinking'];
    for (let i = 0; i < keys.length; i++) {
      const v = o[keys[i]];
      if (typeof v === 'string' && v) return v;
    }
    return '';
  }
  function normalizeToolCalls(list) {
    const out = [];
    (list || []).forEach((t, i) => {
      if (!t || !t.name) return;
      out.push({
        id: String(t.id || ('call_' + Date.now().toString(36) + '_' + i)),
        name: String(t.name),
        args: t.args && typeof t.args === 'object' ? t.args : null,
        rawArgs: t.rawArgs != null ? String(t.rawArgs) : (typeof t.args === 'string' ? t.args : JSON.stringify(t.args || {}))
      });
    });
    return out;
  }

  function buildOpenAI(cfg, req) {
    const messages = [];
    if (req.system) messages.push({ role: 'system', content: req.system });
    (req.messages || []).forEach((m) => {
      if (!m || !m.role) return;
      if (m.role === 'assistant') {
        const txt = textOf(m.content);
        const o = { role: 'assistant', content: txt || (m.tool_calls && m.tool_calls.length ? null : '') };
        if (m.tool_calls && m.tool_calls.length) {
          o.tool_calls = m.tool_calls.map((tc) => ({
            id: String(tc.id || ('call_' + Math.random().toString(36).slice(2, 10))),
            type: 'function',
            function: { name: String(tc.name || ''), arguments: argsRaw(tc) }
          }));
        }
        messages.push(o);
      } else if (m.role === 'tool') {
        messages.push({ role: 'tool', tool_call_id: String(m.tool_call_id || ''), content: String(m.content == null ? '' : m.content) });
      } else if (m.role === 'system') {
        messages.push({ role: 'system', content: textOf(m.content) });
      } else {
        messages.push({ role: 'user', content: m.content == null ? '' : m.content });
      }
    });
    const body = { model: cfg.model, messages: messages, stream: true };
    if (req.tools && req.tools.length) { body.tools = req.tools; body.tool_choice = 'auto'; }
    /* 0.26：显式给足输出上限 —— 之前不传 max_tokens 走服务端默认（DeepSeek 等常是 4K / 8K），
       长思考 + 长回答很容易 finish_reason=length 被截断（「输出被截断」）。模型若嫌大报 400，chatStep 会自动去掉它重试 */
    const vendor = vendorOf(cfg);
    const oaiReasoning = vendor === 'openai' && /^(o[1-9]|gpt-5|gpt-6|codex)/i.test(String(cfg.model || ''));
    if (!oaiReasoning) body.max_tokens = vendor === 'deepseek' ? 32768 : 16384;
    const extra = openaiVendorParams(cfg);
    Object.keys(extra).forEach((k) => { body[k] = extra[k]; });
    /* 非思考 / 普通模型给一点温度（DeepSeek 关闭思考时已在 extra 里设了 0.85） */
    if (body.temperature == null && !isReasoningModel(cfg.model) && vendorOf(cfg) !== 'deepseek') body.temperature = 0.85;
    return {
      url: endpointOf(cfg),
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (cfg.key || 'ollama') },
      body: body
    };
  }

  function buildAnthropic(cfg, req) {
    const msgs = [];
    const push = (role, blocks) => {
      if (!blocks || !blocks.length) return;
      const last = msgs[msgs.length - 1];
      if (last && last.role === role) last.content = last.content.concat(blocks);
      else msgs.push({ role: role, content: blocks });
    };
    (req.messages || []).forEach((m) => {
      if (!m || !m.role || m.role === 'system') return;
      if (m.role === 'assistant') {
        const blocks = [];
        const txt = textOf(m.content);
        if (txt.trim()) blocks.push({ type: 'text', text: txt });
        (m.tool_calls || []).forEach((tc) => {
          blocks.push({ type: 'tool_use', id: String(tc.id || ('call_' + Math.random().toString(36).slice(2, 10))), name: String(tc.name || ''), input: argsObj(tc) });
        });
        push('assistant', blocks.length ? blocks : [{ type: 'text', text: '…' }]);
      } else if (m.role === 'tool') {
        push('user', [{ type: 'tool_result', tool_use_id: String(m.tool_call_id || ''), content: String(m.content == null ? '' : m.content).slice(0, 60000) }]);
      } else {
        const blocks = [];
        if (typeof m.content === 'string') {
          if (m.content) blocks.push({ type: 'text', text: m.content });
        } else if (Array.isArray(m.content)) {
          m.content.forEach((p) => {
            if (!p) return;
            if (p.type === 'text' && p.text) blocks.push({ type: 'text', text: String(p.text) });
            else if (p.type === 'image_url') {
              const u = (p.image_url || {}).url || '';
              const mm = /^data:([^;,]+);base64,(.*)$/.exec(u);
              if (mm) blocks.push({ type: 'image', source: { type: 'base64', media_type: mm[1], data: mm[2] } });
              else if (/^https?:/i.test(u)) blocks.push({ type: 'image', source: { type: 'url', url: u } });
            }
          });
        }
        push('user', blocks.length ? blocks : [{ type: 'text', text: '（空消息）' }]);
      }
    });
    if (!msgs.length) msgs.push({ role: 'user', content: [{ type: 'text', text: '…' }] });
    const body = { model: cfg.model, max_tokens: 12288, messages: msgs, stream: true };
    if (req.system) body.system = req.system;
    if (req.tools && req.tools.length) {
      body.tools = req.tools.map((t) => ({
        name: t.function.name,
        description: t.function.description || '',
        input_schema: t.function.parameters || { type: 'object', properties: {} }
      }));
    }
    if (cfg.think !== false) {
      const budget = thinkBudget('anthropic', normEffort(cfg.effort));
      body.thinking = { type: 'enabled', budget_tokens: budget };
      body.max_tokens = Math.min(32000, budget + 8192);
    } else {
      body.temperature = 0.85;
    }
    return {
      url: endpointOf(cfg),
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.key || '',
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: body
    };
  }

  function buildGemini(cfg, req) {
    const contents = [];
    const add = (role, parts) => {
      if (!parts || !parts.length) return;
      const last = contents[contents.length - 1];
      if (last && last.role === role) last.parts = last.parts.concat(parts);
      else contents.push({ role: role, parts: parts });
    };
    (req.messages || []).forEach((m) => {
      if (!m || !m.role || m.role === 'system') return;
      if (m.role === 'assistant') {
        const ps = [];
        const txt = textOf(m.content);
        if (txt.trim()) ps.push({ text: txt });
        (m.tool_calls || []).forEach((tc) => ps.push({ functionCall: { name: String(tc.name || ''), args: argsObj(tc) } }));
        add('model', ps.length ? ps : [{ text: '…' }]);
      } else if (m.role === 'tool') {
        let resp = String(m.content == null ? '' : m.content);
        if (resp.length > 30000) resp = resp.slice(0, 30000) + '\n…（已截断）';
        add('user', [{ functionResponse: { name: String(m.name || 'tool'), response: { result: resp } } }]);
      } else {
        const ps = [];
        if (typeof m.content === 'string') {
          if (m.content) ps.push({ text: m.content });
        } else if (Array.isArray(m.content)) {
          m.content.forEach((p) => {
            if (!p) return;
            if (p.type === 'text' && p.text) ps.push({ text: String(p.text) });
            else if (p.type === 'image_url') {
              const u = (p.image_url || {}).url || '';
              const mm = /^data:([^;,]+);base64,(.*)$/.exec(u);
              if (mm) ps.push({ inlineData: { mimeType: mm[1], data: mm[2] } });
            }
          });
        }
        add('user', ps.length ? ps : [{ text: '（空消息）' }]);
      }
    });
    if (!contents.length) contents.push({ role: 'user', parts: [{ text: '…' }] });
    const body = { contents: contents };
    if (req.system) body.systemInstruction = { parts: [{ text: req.system }] };
    if (req.tools && req.tools.length) {
      body.tools = [{
        functionDeclarations: req.tools.map((t) => ({
          name: t.function.name,
          description: t.function.description || '',
          parameters: t.function.parameters || { type: 'object', properties: {} }
        }))
      }];
    }
    const think = cfg.think !== false;
    const eff = normEffort(cfg.effort);
    let budget = think ? thinkBudget('gemini', eff) : 0;
    if (!think && /pro/i.test(cfg.model)) budget = 128; // Gemini 2.5 Pro 不能完全关闭思考
    const gen = { thinkingConfig: { includeThoughts: think, thinkingBudget: budget } };
    if (!think) gen.temperature = 0.85;
    body.generationConfig = gen;
    return {
      url: endpointOf(cfg),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key || '' },
      body: body
    };
  }

  const BUILDERS = { openai: buildOpenAI, anthropic: buildAnthropic, gemini: buildGemini };

  /* =========================================================
     流式解析：每个协议把事件写进 ctx，结束后 finalize 成统一 info
     ========================================================= */
  function makeCtx(opts) {
    return {
      content: '',
      reasoning: '',
      toolCalls: [],
      finishReason: '',
      usage: null,
      emitDelta: function (d) { if (d) opts.onDelta && opts.onDelta(d); },
      emitReasoning: function (d) { if (d) opts.onReasoning && opts.onReasoning(d); }
    };
  }

  /* 0.32：从三类协议的响应里提取 token 用量（费用估算用） */
  function usageFromOpenAI(u) {
    if (!u || typeof u !== 'object') return null;
    const prompt = u.prompt_tokens != null ? Number(u.prompt_tokens) : (u.input_tokens != null ? Number(u.input_tokens) : null);
    const completion = u.completion_tokens != null ? Number(u.completion_tokens) : (u.output_tokens != null ? Number(u.output_tokens) : null);
    if (prompt == null && completion == null) return null;
    const cached = (u.prompt_tokens_details && Number(u.prompt_tokens_details.cached_tokens)) || Number(u.prompt_cache_hit_tokens) || 0;
    return { prompt: prompt || 0, completion: completion || 0, cached: cached || 0 };
  }
  function usageFromAnthropic(u) {
    if (!u || typeof u !== 'object') return null;
    if (u.input_tokens == null && u.output_tokens == null) return null;
    return { prompt: Number(u.input_tokens) || 0, completion: Number(u.output_tokens) || 0, cached: (Number(u.cache_read_input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0) };
  }
  function usageFromGemini(j) {
    const u = j && j.usageMetadata;
    if (!u || typeof u !== 'object') return null;
    const prompt = Number(u.promptTokenCount) || 0;
    const completion = (Number(u.candidatesTokenCount) || 0) + (Number(u.thoughtsTokenCount) || 0);
    if (!prompt && !completion && u.totalTokenCount == null) return null;
    return { prompt: prompt, completion: completion, cached: Number(u.cachedContentTokenCount) || 0 };
  }

  const PARSERS = {
    openai: {
      stream: function (ctx, j) {
        if (j && j.usage) { const u = usageFromOpenAI(j.usage); if (u) ctx.usage = u; }
        const ch = ((j && j.choices) || [])[0] || {};
        const d = ch.delta || {};
        const rc = pickReasoning(d);
        if (rc) { ctx.reasoning += rc; ctx.emitReasoning(rc); }
        if (typeof d.content === 'string' && d.content) { ctx.content += d.content; ctx.emitDelta(d.content); }
        if (Array.isArray(d.tool_calls)) {
          d.tool_calls.forEach((tc, k) => {
            const idx = typeof tc.index === 'number' ? tc.index : (tc.id ? ctx.toolCalls.length : Math.max(0, ctx.toolCalls.length - 1));
            let slot = ctx.toolCalls[idx];
            if (!slot) slot = ctx.toolCalls[idx] = { id: '', name: '', argsStr: '' };
            if (tc.id) slot.id = tc.id;
            const fn = tc.function || {};
            if (typeof fn.name === 'string' && fn.name) slot.name += fn.name;
            if (typeof fn.arguments === 'string') slot.argsStr += fn.arguments;
            else if (fn.arguments && typeof fn.arguments === 'object') slot.argsStr = JSON.stringify(fn.arguments);
          });
        }
        if (ch.finish_reason) ctx.finishReason = ch.finish_reason;
      },
      finalize: function (ctx) {
        const tcs = ctx.toolCalls.filter(Boolean).map((t, i) => {
          let args = null;
          const raw = String(t.argsStr || '');
          if (raw.trim()) { try { const o = JSON.parse(raw); args = (o && typeof o === 'object') ? o : null; } catch (e) { args = null; } }
          else args = {};
          return { id: t.id || ('call_' + i), name: t.name, args: args, rawArgs: raw };
        }).filter((t) => t.name);
        return { content: ctx.content, reasoning: ctx.reasoning, toolCalls: tcs.filter((t) => t.name).map((t) => ({ id: t.id, name: t.name, args: t.args, rawArgs: t.rawArgs })), finishReason: ctx.finishReason || (tcs.length ? 'tool_calls' : 'stop'), usage: ctx.usage || null };
      },
      fromJson: function (j) {
        const msg = (((j && j.choices) || [])[0] || {}).message || {};
        const tcs = [];
        (msg.tool_calls || []).forEach((tc, i) => {
          const fn = tc.function || {};
          let args = null; const raw = String(fn.arguments || '');
          try { const o = JSON.parse(raw || '{}'); args = (o && typeof o === 'object') ? o : null; } catch (e) { args = null; }
          tcs.push({ id: String(tc.id || ('call_' + i)), name: String(fn.name || ''), args: args, rawArgs: raw });
        });
        const ch = ((j && j.choices) || [])[0] || {};
        return {
          content: typeof msg.content === 'string' ? msg.content : '',
          reasoning: pickReasoning(msg),
          toolCalls: tcs.filter((t) => t.name),
          finishReason: ch.finish_reason || (tcs.length ? 'tool_calls' : 'stop'),
          usage: usageFromOpenAI(j && j.usage)
        };
      }
    },

    anthropic: {
      stream: function (ctx, j) {
        if (!j || typeof j !== 'object') return;
        const type = j.type;
        if (type === 'message_start') {
          const u = usageFromAnthropic(j.message && j.message.usage);
          if (u) ctx.usage = Object.assign({ prompt: 0, completion: 0, cached: 0 }, ctx.usage || {}, { prompt: u.prompt, cached: u.cached });
          return;
        }
        if (type === 'content_block_start') {
          const cb = j.content_block || {};
          if (cb.type === 'tool_use') {
            ctx.toolCalls[j.index] = { id: String(cb.id || ''), name: String(cb.name || ''), argsStr: '' };
          }
        } else if (type === 'content_block_delta') {
          const d = j.delta || {};
          if (d.type === 'text_delta' && d.text) { ctx.content += d.text; ctx.emitDelta(d.text); }
          else if (d.type === 'thinking_delta' && d.thinking) { ctx.reasoning += d.thinking; ctx.emitReasoning(d.thinking); }
          else if (d.type === 'input_json_delta' && typeof d.partial_json === 'string') {
            const slot = ctx.toolCalls[j.index];
            if (slot) slot.argsStr += d.partial_json;
          }
        } else if (type === 'message_delta') {
          if (j.delta && j.delta.stop_reason) ctx.finishReason = j.delta.stop_reason;
          const u = usageFromAnthropic(j.usage);
          if (u) { ctx.usage = Object.assign({ prompt: 0, completion: 0, cached: 0 }, ctx.usage || {}); ctx.usage.completion = u.completion || ctx.usage.completion || 0; if (u.cached) ctx.usage.cached = u.cached; }
        } else if (type === 'error') {
          const em = (j.error && j.error.message) || 'Anthropic 接口返回错误';
          ctx.streamError = String(em);
        }
      },
      finalize: function (ctx) {
        const tcs = (ctx.toolCalls || []).filter(Boolean).map((t, i) => {
          const raw = String(t.argsStr || '');
          let args = {};
          if (raw.trim()) { try { const o = JSON.parse(raw); args = (o && typeof o === 'object') ? o : {}; } catch (e) { args = null; } }
          return { id: t.id || ('toolu_' + i), name: t.name, args: args, rawArgs: raw };
        }).filter((t) => t.name);
        return { content: ctx.content, reasoning: ctx.reasoning, toolCalls: tcs, finishReason: ctx.finishReason || (tcs.length ? 'tool_use' : 'end_turn'), usage: ctx.usage || null };
      },
      fromJson: function (j) {
        let content = '', reasoning = '';
        const tcs = [];
        (j && j.content || []).forEach((cb) => {
          if (!cb) return;
          if (cb.type === 'text') content += String(cb.text || '');
          else if (cb.type === 'thinking') reasoning += String(cb.thinking || '');
          else if (cb.type === 'tool_use') tcs.push({ id: String(cb.id || ''), name: String(cb.name || ''), args: cb.input || {}, rawArgs: JSON.stringify(cb.input || {}) });
        });
        return { content: content, reasoning: reasoning, toolCalls: tcs.filter((t) => t.name), finishReason: (j && j.stop_reason) || (tcs.length ? 'tool_use' : 'end_turn'), usage: usageFromAnthropic(j && j.usage) };
      }
    },

    gemini: {
      stream: function (ctx, j) {
        if (!j || typeof j !== 'object') return;
        const gu = usageFromGemini(j);
        if (gu) ctx.usage = gu;
        const cand = ((j.candidates || [])[0]) || {};
        const parts = (cand.content && cand.content.parts) || [];
        parts.forEach((p) => {
          if (!p) return;
          if (p.functionCall && p.functionCall.name) {
            ctx.toolCalls.push({ id: 'g_' + ctx.toolCalls.length + '_' + Date.now().toString(36), name: String(p.functionCall.name), args: p.functionCall.args || {} });
          } else if (typeof p.text === 'string') {
            if (p.thought) { ctx.reasoning += p.text; ctx.emitReasoning(p.text); }
            else { ctx.content += p.text; ctx.emitDelta(p.text); }
          }
        });
        if (cand.finishReason) ctx.finishReason = cand.finishReason;
        if (j.promptFeedback && j.promptFeedback.blockReason) ctx.streamError = 'Gemini 拒绝回答：' + j.promptFeedback.blockReason;
      },
      finalize: function (ctx) {
        const tcs = ctx.toolCalls.map((t) => ({ id: t.id, name: t.name, args: t.args || {}, rawArgs: JSON.stringify(t.args || {}) })).filter((t) => t.name);
        const fr = ctx.finishReason === 'MAX_TOKENS' ? 'length' : (tcs.length ? 'tool_calls' : 'stop');
        return { content: ctx.content, reasoning: ctx.reasoning, toolCalls: tcs, finishReason: fr, usage: ctx.usage || null };
      },
      fromJson: function (j) {
        const ctx = { content: '', reasoning: '', toolCalls: [], finishReason: '', usage: null };
        PARSERS.gemini.stream(ctx, j);
        return { content: ctx.content, reasoning: ctx.reasoning, toolCalls: ctx.toolCalls.map((t) => ({ id: t.id, name: t.name, args: t.args, rawArgs: JSON.stringify(t.args || {}) })), finishReason: ctx.finishReason === 'MAX_TOKENS' ? 'length' : (ctx.toolCalls.length ? 'tool_calls' : 'stop'), usage: ctx.usage || null };
      }
    }
  };

  /* =========================================================
     chatStep：一次模型调用（流式）→ onDone({content, reasoning, toolCalls, finishReason})
     传入 AbortSignal 可取消；返回 stop() 亦可取消
     ========================================================= */
  function chatStep(opts) {
    const c = opts.char;
    const cfg = cfgOf(c.id);
    const proto = PROTOCOLS.indexOf(cfg.protocol) >= 0 ? cfg.protocol : 'openai';
    const builder = BUILDERS[proto] || BUILDERS.openai;
    const parser = PARSERS[proto] || PARSERS.openai;
    const spec = builder(cfg, { system: opts.system || '', messages: opts.messages || [], tools: opts.tools || [] });
    let maxTokensStripped = false;

    const ctrl = new AbortController();
    let extAborted = false;
    let timedOut = false;
    let retryTimer = 0;
    let attemptNo = 0;
    let finished = false;
    const onExtAbort = () => {
      extAborted = true;
      if (retryTimer) { try { clearTimeout(retryTimer); } catch (e) {} retryTimer = 0; }
      try { ctrl.abort(); } catch (e) {}
    };
    if (opts.signal) {
      if (opts.signal.aborted) onExtAbort();
      else opts.signal.addEventListener('abort', onExtAbort, { once: true });
    }
    const timer = setTimeout(() => { timedOut = true; if (retryTimer) { try { clearTimeout(retryTimer); } catch (e) {} retryTimer = 0; } try { ctrl.abort(); } catch (e) {} }, opts.timeout || 300000);
    const cleanup = () => {
      clearTimeout(timer);
      if (retryTimer) { try { clearTimeout(retryTimer); } catch (e) {} retryTimer = 0; }
      if (opts.signal) { try { opts.signal.removeEventListener('abort', onExtAbort); } catch (e) {} }
    };
    const done = (err, meta) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (err) opts.onError && opts.onError(err, Object.assign({ aborted: !!extAborted }, meta || {}));
      else opts.onDone && opts.onDone(meta);
    };

    const ctx = makeCtx(opts);
    const maxRetry = opts.retries != null ? Math.max(0, Math.min(5, Number(opts.retries) || 0)) : 3;
    const baseMs = opts.retryBaseMs != null ? Math.max(0, Number(opts.retryBaseMs) || 0) : (debugRetryBase != null ? Math.max(0, Number(debugRetryBase) || 0) : 1500);

    function scheduleRetry(err, friendly, meta) {
      /* 流已经开始吐字后不再重试，避免重复内容 */
      if (ctx.content || ctx.reasoning || ctx.toolCalls.length) { done(friendly, Object.assign({ retryable: true, attempts: attemptNo + 1 }, meta)); return; }
      if (attemptNo >= maxRetry) { done(friendly, Object.assign({ retryable: true, attempts: attemptNo + 1 }, meta)); return; }
      attemptNo++;
      let delay = Math.min(30000, Math.round(baseMs * Math.pow(2, attemptNo - 1)));
      if (err && err.retryAfterMs != null && isFinite(err.retryAfterMs)) delay = Math.min(45000, Math.max(500, Math.round(err.retryAfterMs)));
      if (!err || !err.status) delay = Math.min(delay, 2500);
      try { opts.onRetry && opts.onRetry({ attempt: attemptNo, max: maxRetry, delayMs: delay, status: (err && err.status) || 0, message: friendly }); } catch (e) {}
      retryTimer = setTimeout(() => {
        retryTimer = 0;
        if (finished) return;
        if (extAborted || ctrl.signal.aborted) { done('请求超时或已取消', { aborted: true }); return; }
        attempt();
      }, delay);
    }

    function attempt() {
      fetch(spec.url, { method: 'POST', headers: spec.headers, body: JSON.stringify(spec.body), signal: ctrl.signal })
        .then((res) => {
          if (!res.ok) {
            const ra = retryAfterMs(res.headers.get('retry-after'));
            return res.text().then((t) => {
              let msg = 'HTTP ' + res.status;
              try {
                const j = JSON.parse(t);
                const em = (j && j.error && (j.error.message || j.error)) || (j && j.message);
                if (em) msg += ' · ' + String(typeof em === 'string' ? em : JSON.stringify(em)).slice(0, 300);
              } catch (e) { if (t) msg += ' · ' + String(t).replace(/\s+/g, ' ').slice(0, 200); }
              /* 0.26：模型不认这么大的 max_tokens（400）→ 去掉该字段立刻重试一次，不占重试次数、不提示失败 */
              if (res.status === 400 && spec.body && spec.body.max_tokens != null && !maxTokensStripped &&
                  /max_tokens|max_completion_tokens|max output|output limit|exceed|too large|out of range|超出|最大/i.test(msg)) {
                maxTokensStripped = true;
                try { delete spec.body.max_tokens; } catch (e0) {}
                setTimeout(function () { if (!finished && !extAborted && !ctrl.signal.aborted) attempt(); }, 30);
                return;
              }
              const er = new Error(msg);
              er.status = res.status;
              er.retryAfterMs = ra;
              throw er;
            });
          }
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.indexOf('text/event-stream') === -1 || !res.body) {
            return res.json().then((j) => {
              const info = parser.fromJson(j);
              if (info.reasoning) { ctx.reasoning = info.reasoning; opts.onReasoning && opts.onReasoning(info.reasoning); }
              if (info.content) { ctx.content = info.content; opts.onDelta && opts.onDelta(info.content); }
              if (!info.content && !info.reasoning && !(info.toolCalls && info.toolCalls.length)) throw new Error('接口返回为空');
              done(null, info);
            });
          }
          const reader = res.body.getReader();
          const dec = new TextDecoder('utf-8');
          let buf = '';
          function consume(line) {
            const s = line.trim();
            if (!s || s.indexOf('data:') !== 0) return;
            const data = s.slice(5).trim();
            if (!data || data === '[DONE]') return;
            try {
              const j = JSON.parse(data);
              parser.stream(ctx, j);
              if (ctx.streamError) throw new Error(ctx.streamError);
            } catch (e) {
              if (ctx.streamError) throw e;
              /* 单行 JSON 解析失败忽略 */
            }
          }
          function pump() {
            return reader.read().then((r) => {
              if (r.done) {
                if (buf.trim()) consume(buf);
                if (ctx.streamError) { done(ctx.streamError); return; }
                const info = parser.finalize(ctx);
                done(null, info);
                return;
              }
              buf += dec.decode(r.value, { stream: true });
              const lines = buf.split(/\r?\n/);
              buf = lines.pop() || '';
              for (let i = 0; i < lines.length; i++) {
                consume(lines[i]);
                if (ctx.streamError) { try { reader.cancel(); } catch (e) {} done(ctx.streamError); return; }
              }
              return pump();
            });
          }
          return pump();
        })
        .catch((err) => {
          if (finished) return;
          const aborted = extAborted || (((err && err.name === 'AbortError') || ctrl.signal.aborted) && !timedOut);
          /* 等一小拍，让 securitypolicyviolation 事件先到（CSP 拦截时事件与 fetch reject 几乎同时派发） */
          setTimeout(function () {
            if (finished) return;
            if (timedOut) {
              const secs = Math.max(1, Math.round((Number(opts.timeout) || 300000) / 1000));
              done('请求超时（' + secs + ' 秒没有响应）· 可点 ↻ 重新生成', { aborted: false, timedOut: true, status: 0 });
              return;
            }
            if (aborted) { done('请求超时或已取消', { aborted: true }); return; }
            const st = err && err.status;
            const friendly = describeError(err);
            const netlike = /failed to fetch|load failed|networkerror|network request failed|timed out|timeout/i.test(String((err && err.message) || ''));
            const retryable = isRetryableStatus(st) || (!st && netlike && !cspBlock && !isPreviewPage() && !(opts.signal && opts.signal.aborted));
            if (retryable) { scheduleRetry(err, friendly, { status: st || 0 }); return; }
            done(friendly, { status: st || 0, attempts: attemptNo + 1 });
          }, aborted ? 0 : 40);
        });
    }
    attempt();

    return () => { try { onExtAbort(); ctrl.abort(); } catch (e) {} };
  }

  /* 兼容旧调用：无工具单轮对话，onDone 无参 */
  function chat(opts) {
    const c = opts.char;
    return chatStep({
      char: c,
      system: opts.system || systemPrompt(c),
      messages: opts.messages || [],
      timeout: opts.timeout || 180000,
      onReasoning: opts.onReasoning,
      onDelta: opts.onDelta,
      onDone: function (info) {
        if (info && !info.content && !info.reasoning && !(info.toolCalls && info.toolCalls.length)) {
          opts.onError && opts.onError('接口返回为空');
          return;
        }
        opts.onDone && opts.onDone();
      },
      onError: opts.onError
    });
  }

  /* 拉取模型列表（按协议走不同接口） */
  function listModels(cfg) {
    const proto = PROTOCOLS.indexOf(cfg.protocol) >= 0 ? cfg.protocol : detectProtocol(cfg.preset, cfg.baseUrl);
    const base = stripSlash(cfg.baseUrl);
    if (!/^https?:\/\//i.test(base)) return Promise.reject(new Error('Base URL 需要以 http:// 或 https:// 开头'));
    let url = '', headers = {};
    if (proto === 'anthropic') {
      let b = base;
      if (/\/v1\/messages$/i.test(b)) b = b.replace(/\/messages$/i, '');
      else if (!/\/v1$/i.test(b)) b += '/v1';
      url = b + '/models';
      headers = { 'x-api-key': cfg.key || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
    } else if (proto === 'gemini') {
      let b = base;
      if (!/\/v1beta$/i.test(b)) b += '/v1beta';
      url = b + '/models';
      headers = { 'x-goog-api-key': cfg.key || '' };
    } else {
      let b = base.replace(/\/chat\/completions$/i, '');
      url = b + '/models';
      headers = cfg.key ? { 'Authorization': 'Bearer ' + cfg.key } : {};
    }
    return fetch(url, { headers: headers }).then((r) => r.ok ? r.json() : r.text().then((t) => { throw new Error('HTTP ' + r.status + (t ? ' · ' + String(t).replace(/\s+/g, ' ').slice(0, 120) : '')); }))
      .then((j) => {
        let ids = [];
        if (proto === 'gemini') ids = (j && j.models || []).map((m) => String((m && m.name) || '').replace(/^models\//, '')).filter(Boolean);
        else ids = (j && Array.isArray(j.data) ? j.data : (Array.isArray(j) ? j : [])).map((m) => (m && (m.id || m.name)) || '').filter(Boolean).map(String);
        if (!ids.length) throw new Error('返回里没有模型 id');
        return ids;
      });
  }

  return {
    PRESETS: PRESETS,
    IDS: IDS,
    PROTOCOLS: PROTOCOLS,
    PROTOCOL_LABEL: PROTOCOL_LABEL,
    VENDORS: VENDORS,
    EFFORTS: EFFORTS,
    EFFORT_LABEL: EFFORT_LABEL,
    api: cfgOf,
    vendorOf: vendorOf,
    protocolOf: function (id) { return cfgOf(id).protocol; },
    effortNote: effortNote,
    configured: configured,
    configuredIds: configuredIds,
    vision: visionOf,
    isVisionModel: isVisionModel,
    isReasoningModel: isReasoningModel,
    endpoint: endpoint,
    preset: preset,
    set: set,
    save: function () { saveRaw(); },
    systemPrompt: systemPrompt,
    offline: offline,
    chat: chat,
    chatStep: chatStep,
    listModels: listModels,
    describeError: describeError,
    isPreviewPage: isPreviewPage,
    onChange: function (fn) { onChange = fn; },
    _debug: {
      setRetryBase: function (ms) { debugRetryBase = ms == null ? null : Number(ms); return debugRetryBase; },
      buildRequest: function (id, req) {
        const cfg = cfgOf(id);
        const proto = PROTOCOLS.indexOf(cfg.protocol) >= 0 ? cfg.protocol : 'openai';
        return (BUILDERS[proto] || BUILDERS.openai)(cfg, req || {});
      },
      vendorParams: function (id) { return openaiVendorParams(cfgOf(id)); }
    }
  };
})();
