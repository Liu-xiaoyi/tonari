/* =========================================================
   AI 工作台
   - 角色列表 / 对话（每个角色各自一份 OpenAI 兼容 API，流式；未配置走离线人格）
   - 多段对话（左侧任务列表）：「新建对话」不会清掉旧的，按 今天 / 昨天 / 更早 分组
   - 共享记忆：同一段对话里，所有角色都记得说过的话（每段对话一根线程，切换角色只换接话的人）
   - 附件：拖进来 / 粘贴 / 点＋选图片或文本文件；图片在视觉模型下走 image_url 多模态，文本文件拼进提示词
   - @ 菜单：@角色（指名接话）+ @文件 / @文件夹（引用附件或重新带上）；发送文本里的 @角色名 也会自动换 TA 答
   - 语音输入：浏览器 Web Speech API（点麦克风说，再点一下停；不支持 / 失败会给出提示）
   - 协作卡包：每段对话可带一个卡包（cv.pack）；卡包条里的卡可拖到输入框（换 TA 接话）
     或拖到某条 AI 回复上（让 TA 接力继续）；接力在 thread 里存一条 {r:'u', hand:{from,to}} 指令
   - 思考过程：模型返回 reasoning 时折叠显示；每个角色可单独开 / 关
   - 等待回复时浮出「去 TA 的脑子里逛逛」，回复在后台继续
   - 侧栏「机柜余量」与脑子四家店的账本联动
   ========================================================= */
window.Workbench = (function () {
  'use strict';

  const KEY = 'ai-wb-chat-v1';
  const $ = (s, r) => (r || document).querySelector(s);
  const CHARS = window.CHARACTERS || [];
  const has = (id) => CHARS.some((c) => c.id === id);
  const getChar = (id) => CHARS.find((c) => c.id === id) || CHARS[0];
  const nameOf = (id) => { const c = CHARS.find((x) => x.id === id); return c ? c.name : String(id || ''); };
  const art = (id) => (window.CardCover && window.CardCover.url(id)) || ('assets/chars/' + id + '.png');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sfx = (n) => { if (window.Sfx) { try { Sfx.play(n); } catch (e) {} } };

  let debugDropHandler = null;
  const MAX_ATT = 6;
  const MAX_TXT = 20000;
  const MAX_IMG_SIDE = 1024;
  const MAX_PACK = 4;
  const MAX_DIR_FILES = 30;
  const MAX_DIR_FILE_CHARS = 4000;
  const MAX_DIR_TOTAL = 30000;
  const DIR_SKIP = /(^|\/)(node_modules|\.git|dist|build|out|coverage|__pycache__|\.next|\.nuxt|\.idea|\.vscode|vendor|target|\.cache)(\/|$)/i;
  const DIR_TEXT_RE = /\.(txt|md|markdown|json|jsonl|js|mjs|cjs|ts|tsx|jsx|html?|css|scss|less|csv|tsv|py|c|h|cpp|hpp|java|cs|go|rs|rb|php|sh|bat|ps1|xml|ya?ml|toml|ini|conf|cfg|log|sql|vue|svelte)$/i;

  function fmtSize(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }

  /* ---------------- 存档 v3：多段对话，每段一根共享线程 ---------------- */
  let db = { v: 3, convs: [], cur: '', last: 'deepseek' };
  const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const blankConv = () => ({ id: uid(), at: Date.now(), thread: [] });
  const curConv = () => db.convs.find((c) => c.id === db.cur) || db.convs[0];

  function cleanAtt(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    list.forEach((a) => {
      if (!a || typeof a !== 'object') return;
      if (a.k === 'img') {
        const data = (typeof a.data === 'string' && a.data.indexOf('data:image/') === 0) ? a.data : '';
        out.push({ k: 'img', name: String(a.name || '图片'), data: data, gone: !data });
      } else if (a.k === 'text') {
        const data = String(a.data || '');
        out.push({ k: 'text', name: String(a.name || '文本'), data: data.slice(0, MAX_TXT + 60), sz: Number(a.sz) || data.length });
      } else if (a.k === 'file') {
        /* 0.30：伙伴区传来的非文本文件 → 已存工作区，作为引用附件交给 Agent 用工具读取 */
        if (!a.path) return;
        out.push({ k: 'file', name: String(a.name || '文件').slice(0, 180), path: String(a.path).slice(0, 300), sz: Number(a.sz) || 0, mime: String(a.mime || '').slice(0, 80) });
      } else if (a.k === 'dir') {
        const files = [];
        (Array.isArray(a.files) ? a.files : []).forEach((f) => {
          if (!f || typeof f !== 'object' || files.length >= MAX_DIR_FILES) return;
          const name = String(f.name || '');
          if (!name) return;
          const data = String(f.data || '');
          files.push({ name: name.slice(0, 180), data: data.slice(0, MAX_DIR_FILE_CHARS + 80), sz: Number(f.sz) || data.length });
        });
        if (!files.length) return;
        let sz = 0;
        files.forEach((f) => { sz += f.sz || 0; });
        out.push({ k: 'dir', name: String(a.name || '文件夹').slice(0, 80), files: files, total: files.length, skipped: Math.max(0, Number(a.skipped) || 0), sz: sz });
      }
    });
    return out;
  }
  function cleanPack(p) {
    if (!p || typeof p !== 'object') return null;
    const chars = [];
    (Array.isArray(p.chars) ? p.chars : []).forEach((id) => {
      if (typeof id === 'string' && has(id) && chars.indexOf(id) < 0 && chars.length < MAX_PACK) chars.push(id);
    });
    if (!chars.length) return null;
    return { id: String(p.id || ''), name: String(p.name || '协作卡包').slice(0, 28), chars: chars };
  }
  /* 对话的自定义名字：去多余空白、最多 24 字；空串 = 用回自动标题 */
  function cleanConvName(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 24);
  }
  /* 助手消息的「块」：text（Markdown）/ tool（工具卡片）/ todos（待办清单） */
  function cleanBlocks(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    arr.forEach((b) => {
      if (!b || typeof b !== 'object' || out.length >= 80) return;
      if (b.k === 'text') {
        const t = String(b.t || '').slice(0, 60000);
        if (t) out.push({ k: 'text', t: t });
      } else if (b.k === 'tool') {
        const name = String(b.name || '').slice(0, 40);
        if (!name) return;
        const wasRun = b.state === 'run';
        const ok = !wasRun && b.ok === true;
        const o = {
          k: 'tool', id: String(b.id || '').slice(0, 80), name: name,
          a: String(b.a || '').slice(0, 500),
          state: ok ? 'ok' : 'err', ok: ok,
          sum: wasRun ? '执行中被打断' : String(b.sum || '').slice(0, 140),
          res: wasRun ? '（任务在执行这个工具时被刷新 / 关闭打断，没有拿到结果；可以点「▶ 继续」重试）' : String(b.res == null ? '' : b.res).slice(0, 2200),
          ms: Math.max(0, Number(b.ms) || 0)
        };
        if (b.path) o.path = String(b.path).slice(0, 200);
        out.push(o);
      } else if (b.k === 'todos') {
        const items = [];
        (Array.isArray(b.items) ? b.items : []).slice(0, 20).forEach((it) => {
          if (!it || !it.text) return;
          const st = it.status === 'done' ? 'done' : (it.status === 'in_progress' ? 'in_progress' : 'pending');
          items.push({ text: String(it.text).slice(0, 200), status: st });
        });
        if (items.length) out.push({ k: 'todos', items: items, done: items.filter((x) => x.status === 'done').length, total: items.length });
      }
    });
    return out;
  }

  function cleanThread(arr) {
    const out = [];
    (Array.isArray(arr) ? arr : []).forEach((m) => {
      if (!m || (m.r !== 'u' && m.r !== 'a')) return;
      if (m.r === 'u') {
        const att = cleanAtt(m.att);
        const o = { r: 'u', t: String(m.t || '') };
        if (att.length) o.att = att;
        if (!o.t && !att.length) return;
        if (m.hand && typeof m.hand === 'object' && has(String(m.hand.from || '')) && has(String(m.hand.to || ''))) {
          o.hand = { from: String(m.hand.from), to: String(m.hand.to) };
        }
        out.push(o);
      } else {
        let t = String(m.t || '');
        let err = typeof m.err === 'string' ? m.err.slice(0, 600) : '';
        let fb = !!m.fb;
        /* 旧存档兼容：以前把「接口没接通：…。先用离线人格回你）」直接拼在离线回复正文里，
           以后接通 API 时模型会把这句旧报错当成自己的话 / 当成现状（0.12 修）：这里把旧前缀剥出来存 err，正文只留离线回复 */
        const legacy = /（接口没接通：([\s\S]*?)。先用离线人格回你）\s*/.exec(t);
        if (legacy) {
          if (!err) err = String(legacy[1] || '').slice(0, 600);
          t = (t.slice(0, legacy.index) + t.slice(legacy.index + legacy[0].length)).trim();
          fb = true;
        }
        const o = { r: 'a', id: String(m.id || ''), t: t, off: !!m.off || !!legacy };
        if (m.rs) o.rs = String(m.rs);
        if (err) o.err = err;
        if (fb) o.fb = true;
        const blocks = cleanBlocks(m.blocks);
        if (blocks.length) o.blocks = blocks;
        if (m.stop) o.stop = true;
        if (m.trunc) o.trunc = true;
        if (m.limit) o.limit = true;
        if (m.toolsUsed) o.toolsUsed = true;
        /* 0.23.1：完成标里的「N 步 · Ns」也要能存下来，刷新后还看得到 */
        if (m.steps) o.steps = Math.max(0, Number(m.steps) || 0);
        if (m.secs) o.secs = Math.max(0, Number(m.secs) || 0);
        if (m.toolCalls) o.toolCalls = Math.max(0, Number(m.toolCalls) || 0);
        /* 0.17：刷新 / 崩溃时还没跑完的回复 → 保留已生成内容，标记「上次中断」，可点继续 */
        if (m.running && !m.stop) o.interrupted = true;
        if (m.fallback && typeof m.fallback === 'object' && m.fallback.to) {
          o.fallback = { from: String(m.fallback.from || ''), to: String(m.fallback.to), name: String(m.fallback.name || m.fallback.to) };
        }
        /* 0.32：本轮预估费用 */
        if (m.cost && window.WBCost && typeof WBCost.sanitize === 'function') {
          const _c = WBCost.sanitize(m.cost);
          if (_c) o.cost = _c;
        }
        out.push(o);
      }
    });
    return out;
  }
  (function loadDb() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      if (!o || typeof o !== 'object') return;
      const last = has(o.last) ? o.last : (CHARS[0] ? CHARS[0].id : 'deepseek');
      if (Array.isArray(o.convs)) {
        // v3
        const convs = [];
        o.convs.forEach((c) => {
          if (!c || typeof c !== 'object') return;
          const th = cleanThread(c.thread);
          const nm = cleanConvName(c.name);
          if (!th.length && !nm) return;
          const item = { id: String(c.id || uid()), at: Number(c.at) || Date.now(), thread: th };
          if (nm) item.name = nm;
          const pk = cleanPack(c.pack);
          if (pk) item.pack = pk;
          if (pk && c.packStowed) item.packStowed = true;
          if (c.group) item.group = true;
          convs.push(item);
        });
        db = { v: 3, convs: convs, cur: String(o.cur || ''), last: last };
      } else if (Array.isArray(o.thread)) {
        // v2：单根共享线程 → 第一段对话
        const th = cleanThread(o.thread);
        db = { v: 3, convs: th.length ? [{ id: uid(), at: Number(o.at) || Date.now(), thread: th }] : [], cur: '', last: last };
      } else if (o.chats && typeof o.chats === 'object') {
        // v1：每个角色各自一份聊天记录 → 合并成第一段共享对话
        const th = [];
        CHARS.forEach((c) => {
          const arr = Array.isArray(o.chats[c.id]) ? o.chats[c.id] : [];
          arr.forEach((m) => {
            if (!m || !m.t) return;
            if (m.r === 'u') th.push({ r: 'u', t: String(m.t) });
            else th.push({ r: 'a', id: c.id, t: String(m.t), off: !!m.off });
          });
        });
        db = { v: 3, convs: th.length ? [{ id: uid(), at: Date.now(), thread: th }] : [], cur: '', last: last };
      }
    } catch (e) { /* 忽略损坏存档 */ }
  })();
  if (!has(db.last)) db.last = CHARS.length ? CHARS[0].id : 'deepseek';
  if (!db.convs.length) db.convs.push(blankConv());
  if (!db.convs.some((c) => c.id === db.cur)) db.cur = db.convs[0].id;

  let curId = db.last;
  let opened = false;
  let busy = false;
  let hookBusy = false;   /* 0.18：发送前插件钩子在沙箱里异步执行，期间拦住重复发送 */
  let waitStart = 0;
  let waitInt = null;
  let pendingNotice = false;
  let timers = [];
  let live = null;
  let els = null;
  /* 0.23：流式渲染 / 排队 / 权限 状态 */
  let views = new Map();      /* 消息对象 → 当前 DOM 视图（切换角色重渲染后仍能更新到可见的那条） */
  let stickBottom = true;     /* 是否跟随滚动到底部（用户往上翻时不再抢滚） */
  let queuedMsg = null;       /* 运行中回车排队的一条消息 */
  let busyCharId = '';        /* 当前正在干活的是哪位 */
  let liveConvId = '';        /* 0.34：正在跑的那一轮属于哪个对话（插话只在同一对话、同一位角色生效） */
  let leftoverSteer = [];     /* 0.34：本轮结束时还没被模型消费的插话，收尾后自动补发成下一轮 */
  let roundStart = 0;
  let editingId = null;
  let draftAtts = [];
  let atState = null;
  let cmdState = null;      // 插件斜杠命令菜单 { items, idx, q }
  let cmdClosedFor = '';    // Esc 关掉时的输入值，避免立刻又弹出来
  let atPickRange = null;
  let micRec = null;
  let micOn = false;
  let micBase = null;
  let cardDragId = '';
  let packEdit = null;
  let mentionRE = null;

  function later(fn, ms) { const t = setTimeout(fn, ms); timers.push(t); return t; }

  /* 存档；存不下时先把旧对话 / 旧消息里的图片数据清掉再试 */
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e) {}
    db.convs.forEach((cv) => {
      if (cv.id === db.cur) return;
      cv.thread.forEach((m) => {
        if (m.att) m.att.forEach((a) => { if (a.k === 'img' && a.data) { a.data = ''; a.gone = true; } });
      });
    });
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e2) {}
    const cur = curConv();
    if (cur) {
      cur.thread.forEach((m, i) => {
        if (m.att && i < cur.thread.length - 4) {
          m.att.forEach((a) => { if (a.k === 'img' && a.data) { a.data = ''; a.gone = true; } });
        }
      });
    }
    try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch (e3) { return false; }
  }

  /* ---------------- 小工具 ---------------- */
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2400);
  }
  function lockSync() { if (window.syncOverlayLock) window.syncOverlayLock(); }
  /* 0.23：不再无脑抢滚 —— 只有贴在底部（或 force）时才跟随新内容；往上翻看思考过程时保持原位 */
  function updateJump() {
    if (!els || !els.jump) return;
    els.jump.hidden = !(busy && !stickBottom);
  }
  function scrollBottom(force) {
    if (!els || !els.log) return;
    if (force) stickBottom = true;
    if (stickBottom) els.log.scrollTop = els.log.scrollHeight;
    updateJump();
  }
  function onLogScroll() {
    if (!els || !els.log) return;
    const lg = els.log;
    stickBottom = (lg.scrollHeight - lg.scrollTop - lg.clientHeight) < 72;
    updateJump();
  }
  /* 0.17：运行中节流保存（断点续跑） */
  let ckTimer = 0;
  function checkpointSave(ms) {
    if (ckTimer) return;
    ckTimer = setTimeout(function () { ckTimer = 0; try { save(); } catch (e) {} }, ms == null ? 650 : ms);
  }

  /* ---------------- 0.15：消息文本 / 复制 / 朗读 / 导出 / 通知 / 桌宠联动 ---------------- */
  function msgPlain(m) {
    if (!m) return '';
    if (m.r === 'u') return String(m.t || '');
    if (Array.isArray(m.blocks) && m.blocks.length) {
      const t = m.blocks.filter((b) => b && b.k === 'text' && b.t).map((b) => b.t).join('\n\n');
      if (t) return t;
    }
    return String(m.t || '');
  }
  function legacyCopy(txt) {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  }
  function copyText(txt) {
    txt = String(txt == null ? '' : txt);
    if (!txt) return Promise.resolve(false);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).then(() => true, () => legacyCopy(txt));
    }
    return Promise.resolve(legacyCopy(txt));
  }
  function cleanSpeech(s) {
    s = String(s || '');
    s = s.replace(/```[\s\S]*?```/g, ' 代码块已省略。 ');
    s = s.replace(/`([^`]+)`/g, '$1');
    s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
    s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    s = s.replace(/^\s*[#>*\-+]+\s*/gm, '');
    s = s.replace(/\*\*|__|~~|\|/g, ' ');
    s = s.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '。\n');
    return s.trim().slice(0, 4000);
  }
  let ttsBtn = null;
  function stopSpeak() {
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
    if (ttsBtn) { ttsBtn.classList.remove('on'); ttsBtn.textContent = '🔊 朗读'; ttsBtn = null; }
  }
  function speak(text, btn) {
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') { toast('这个浏览器不支持语音朗读（换 Edge / Chrome 试试）'); return false; }
    const clean = cleanSpeech(text);
    if (!clean) { toast('这条消息没有可朗读的文字'); return false; }
    if (btn && ttsBtn === btn) { stopSpeak(); return false; }
    stopSpeak();
    try {
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = 'zh-CN';
      try {
        const voices = speechSynthesis.getVoices() || [];
        const v = voices.find((x) => /zh[-_]CN/i.test(x.lang)) || voices.find((x) => /Chinese|中文|普通话|Huihui|Yaoyao|Kangkang/i.test(x.name));
        if (v) u.voice = v;
      } catch (e) {}
      let rate = 1;
      try { rate = Number(Settings.get().chat.ttsRate) || 1; } catch (e) {}
      u.rate = Math.max(0.5, Math.min(2, rate));
      u.pitch = 1.04;
      ttsBtn = btn || null;
      if (btn) { btn.classList.add('on'); btn.textContent = '⏹ 停'; }
      const done = function () { if (ttsBtn === btn) { if (btn) { btn.classList.remove('on'); btn.textContent = '🔊 朗读'; } ttsBtn = null; } };
      u.onend = done; u.onerror = done;
      window.speechSynthesis.speak(u);
      return true;
    } catch (e) { toast('朗读启动失败：' + ((e && e.message) || e)); return false; }
  }
  function petEvent(type, payload) {
    if (!window.WBDESKTOP || !WBDESKTOP.pet || !WBDESKTOP.pet.event) return;
    try { WBDESKTOP.pet.event(type, payload || {}); } catch (e) {}
  }
  /* 0.16：让大肥鱼桌宠用已配置的模型想一句话（桌宠右键 / 设置按钮触发） */
  let petAiBusy = false;
  function petSayAi() {
    if (petAiBusy) return;
    const arr = ['我在呢，有事就叫我。', '戳戳～今天的活干完了吗？', '要不要把任务丢给工作台？', '大肥鱼今天也在认真看家。'];
    const fallback = () => { petEvent('say', { text: arr[Math.floor(Math.random() * arr.length)] }); };
    if (!window.LLM || typeof LLM.chatStep !== 'function') { fallback(); return; }
    let id = has(curId) ? curId : 'deepseek';
    let ids = [];
    try { ids = LLM.configuredIds ? LLM.configuredIds() : []; } catch (e) {}
    if (ids.indexOf(id) < 0) id = ids[0] || id;
    if (!LLM.configured(id)) { fallback(); return; }
    let c = null;
    try { c = getChar(id); } catch (e) {}
    if (!c) { fallback(); return; }
    const hh = new Date().getHours();
    const daypart = hh < 6 ? '凌晨' : hh < 11 ? '上午' : hh < 14 ? '中午' : hh < 18 ? '下午' : '晚上';
    const st = (busy ? '用户正在等你回复' : '工作台目前空闲') + '，现在是' + daypart + '。';
    let sys = '';
    try { sys = LLM.systemPrompt(c); } catch (e) {}
    sys = (sys || ('你是 ' + c.name + '。')) +
      '\n\n【桌面桌宠模式】现在你说的话会直接显示在桌面右下角「大肥鱼桌宠」的气泡里。请用一句不超过 32 个字的中文口语短句回应，可爱、自然、带一点角色口吻；不要 Markdown、列表、引号或括号动作描写，不要提“我是 AI”。';
    petAiBusy = true;
    let buf = '';
    try {
      LLM.chatStep({
        char: c,
        system: sys,
        messages: [{ role: 'user', content: '（用户点了点桌宠）' + st + ' 跟 TA 说一句合适的话吧。' }],
        timeout: 30000,
        onDelta: (d) => { buf += d; },
        onDone: (info) => {
          petAiBusy = false;
          let t = '';
          try { t = cleanSpeech((info && info.content) || buf).replace(/\s+/g, ' ').replace(/^[\s"“”'「」]+|[\s"“”'「」]+$/g, '').trim(); } catch (e) { t = ''; }
          if (t) petEvent('say', { text: t.slice(0, 46) }); else fallback();
        },
        onError: () => { petAiBusy = false; fallback(); }
      });
    } catch (e) { petAiBusy = false; fallback(); }
  }
  /* 0.25：全局「这一轮完成了」提醒 —— 用户正在玩游戏（千核市 / 第 1 天之后 / 夜巡档案 / 对账 / 玩法工坊里的自定义游戏）
     或右侧正在预览网页时，工作台里的 toast 会被盖住 / 看不到，所以单独做一个置顶小条（z-index 高于所有游戏层），
     点「回到工作台」会把游戏收起并打开工作台。 */
  let nudgeEl = null, nudgeTimer = 0;
  function hideDoneNudge() {
    if (nudgeEl) nudgeEl.classList.remove('show');
    clearTimeout(nudgeTimer); nudgeTimer = 0;
  }
  function leaveToWorkbench() {
    try { if (window.GameShop && GameShop.isPlaying && GameShop.isPlaying()) GameShop.closePlay(); } catch (e0) {}
    try { if (window.Town && Town.isOpen && Town.isOpen()) Town.close(); } catch (e1) {}
    try { if (window.City && City.isOpen && City.isOpen()) City.close(); } catch (e2) {}
    try { if (window.Mind && Mind.isOpen && Mind.isOpen()) Mind.close(); } catch (e3) {}
    try { if (window.Duel && Duel.isOpen && Duel.isOpen()) Duel.close(); } catch (e4) {}
    try { open(curId); } catch (e5) {}
  }
  function showDoneNudge(entry) {
    if (!entry) return;
    const ok = !entry.err, stop = !!entry.stop;
    const name = nameOf(entry.id || curId);
    let secs = Number(entry.secs) || 0;
    if (!secs && roundStart) secs = Math.max(1, Math.round((Date.now() - roundStart) / 1000));
    const dur = secs >= 60 ? (secs >= 3600 ? (Math.round(secs / 360) / 10) + ' 小时' : Math.round(secs / 60) + ' 分钟') : (secs || 1) + ' 秒';
    const parts = [];
    if (entry.steps) parts.push(entry.steps + ' 步');
    parts.push(dur);
    const title = stop ? (name + ' 已停止') : ok ? (name + ' 这一轮完成了') : (name + ' 这一轮没走通');
    const tip = stop ? '点开看看停在哪儿' : ok ? '点「回到工作台」看结果' : '点开看看出了什么问题';
    if (!nudgeEl) {
      nudgeEl = document.createElement('div');
      nudgeEl.id = 'doneNudge';
      nudgeEl.className = 'done-nudge';
      nudgeEl.setAttribute('role', 'status');
      nudgeEl.setAttribute('aria-live', 'polite');
      nudgeEl.innerHTML =
        '<span class="dn-ico" aria-hidden="true">✓</span>' +
        '<span class="dn-tx"><b></b><i></i></span>' +
        '<button type="button" class="dn-go">回到工作台</button>' +
        '<button type="button" class="dn-x" aria-label="关闭提醒">×</button>';
      document.body.appendChild(nudgeEl);
      nudgeEl.querySelector('.dn-go').addEventListener('click', function () { hideDoneNudge(); leaveToWorkbench(); });
      nudgeEl.querySelector('.dn-x').addEventListener('click', hideDoneNudge);
    }
    nudgeEl.classList.toggle('bad', !ok || stop);
    nudgeEl.querySelector('.dn-ico').textContent = stop ? '■' : ok ? '✓' : '!';
    nudgeEl.querySelector('.dn-tx b').textContent = title;
    nudgeEl.querySelector('.dn-tx i').textContent = parts.join(' · ') + ' · ' + tip;
    nudgeEl.classList.remove('show');
    void nudgeEl.offsetWidth;
    nudgeEl.classList.add('show');
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(hideDoneNudge, 15000);
  }
  /* 当前是否有任何「游戏类」界面盖在工作台上（含右侧预览里的网页小游戏） */
  function gameLayerOpen() {
    try {
      if (window.GameShop && GameShop.isPlaying && GameShop.isPlaying()) return true;
      if (window.Town && Town.isOpen && Town.isOpen()) return true;
      if (window.City && City.isOpen && City.isOpen()) return true;
      if (window.Mind && Mind.isOpen && Mind.isOpen()) return true;
      if (window.Duel && Duel.isOpen && Duel.isOpen()) return true;
      if (window.Preview && Preview.isOpen && Preview.isOpen() && Preview.current && Preview.current()) return true;
    } catch (e) {}
    return false;
  }

  function notifyDone(entry) {
    if (!entry) return;
    if (entry.stop) { petEvent('idle'); return; }
    let allow = true;
    try { allow = !window.Settings || Settings.get().general.notify !== false; } catch (e) {}
    const ok = !entry.err;
    const name = nameOf(entry.id || curId);
    const preview = ok ? cleanSpeech(msgPlain(entry)).replace(/\s+/g, ' ').slice(0, 90) : '';
    /* 桌宠气泡直接念出回复摘要（最多约 60 字，桌宠端会截断到 76 字） */
    petEvent('idle');
    petEvent('reply', { ok: ok, name: name, line: ok ? preview.slice(0, 60) : '' });
    if (!allow) return;
    const title = ok ? (name + ' 回复好了') : (name + ' 这条没走通');
    const body = ok ? (preview || '点开看看。') : String(entry.err || '点开看看出了什么问题').slice(0, 100);
    let hidden = true;
    try { hidden = document.hidden || !document.hasFocus(); } catch (e) { hidden = true; }
    if (!hidden) return;
    if (window.WBDESKTOP && WBDESKTOP.notify) { try { WBDESKTOP.notify(title, body); return; } catch (e) {} }
    try {
      if (window.Notification && Notification.permission === 'granted') {
        const n = new Notification(title, { body: body, tag: 'wb-reply', icon: art(entry.id || curId) });
        n.onclick = function () { try { window.focus(); } catch (e) {} n.close(); };
      }
    } catch (e) {}
  }
  function downloadText(name, text, mime) {
    const blob = new Blob([text], { type: (mime || 'text/markdown') + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 5000);
  }
  function convToMarkdown(cv) {
    const lines = ['# ' + convTitle(cv), '', '导出时间：' + new Date().toLocaleString('zh-CN') + ' · 共 ' + cv.thread.length + ' 条消息', ''];
    cv.thread.forEach((m) => {
      if (!m) return;
      if (m.r === 'u') {
        lines.push('## 你' + (m.hand ? '（接力 ' + nameOf(m.hand.from) + ' → ' + nameOf(m.hand.to) + '）' : ''), '');
        lines.push(String(m.t || '') || '（见附件）', '');
        (m.att || []).forEach((a) => lines.push('> 附件：' + (a.k === 'img' ? '🖼 ' : (a.k === 'dir' ? '📁 ' : '📄 ')) + (a.name || a.k)));
        if (m.att && m.att.length) lines.push('');
      } else {
        lines.push('## ' + nameOf(m.id) + '（' + (m.off ? '离线人格' : 'API') + (m.stop ? ' · 已停止' : '') + '）', '');
        lines.push(msgPlain(m) || '（空）', '');
        if (m.rs) lines.push('<details><summary>思考过程</summary>', '', '```text', String(m.rs).slice(0, 4000), '```', '', '</details>', '');
        const tools = (m.blocks || []).filter((b) => b && b.k === 'tool');
        if (tools.length) {
          lines.push('### 工具调用', '');
          tools.forEach((t) => lines.push('- `' + (t.name || '') + '` · ' + (t.ok ? '✓' : '✗') + ' ' + String(t.sum || '').replace(/\n/g, ' ')));
          lines.push('');
        }
      }
    });
    return lines.join('\n');
  }
  function exportConv(id) {
    const cv = db.convs.find((c) => c.id === (id || db.cur));
    if (!cv) return;
    if (!cv.thread.length) { toast('这段对话还是空的，没什么可导出'); return; }
    const name = (convTitle(cv) || '对话').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) + '.md';
    downloadText(name, convToMarkdown(cv));
    toast('已导出 Markdown：' + name);
  }
  function regenerate(entry) {
    if (busy) { toast('等这一轮回复完再操作'); return; }
    if (!entry || entry.r !== 'a') return;
    const cv = curConv();
    const i = cv.thread.indexOf(entry);
    if (i < 0) { toast('这条消息不在当前对话里'); return; }
    let ui = i - 1;
    while (ui >= 0 && cv.thread[ui].r !== 'u') ui--;
    if (ui < 0) { toast('没有找到对应的提问'); return; }
    const um = cv.thread[ui];
    stopSpeak();
    cv.thread.splice(ui);
    cv.at = Date.now();
    save(); renderChat(); renderConvs();
    send(um.t, { resend: um, noPlugin: true });
    toast('重新生成中…');
  }
  function editUserMsg(m) {
    if (busy) { toast('等这一轮回复完再操作'); return; }
    if (!m || m.r !== 'u') return;
    const cv = curConv();
    const i = cv.thread.indexOf(m);
    if (i < 0) return;
    const text = String(m.t || '');
    stopSpeak();
    cv.thread.splice(i);
    cv.at = Date.now();
    save(); renderChat(); renderConvs();
    draftAtts = (m.att || []).slice();
    if (typeof renderAtts === 'function') renderAtts();
    els.input.value = text;
    resizeInput();
    try { els.input.focus({ preventScroll: true }); const n = text.length; els.input.setSelectionRange(n, n); } catch (e) {}
    syncAtMenu();
    if (typeof syncCmdMenu === 'function') syncCmdMenu();
    toast('已把这条放回输入框，改完再发送');
  }

  /* ---------------- 对话列表 ---------------- */
  function relTime(t) {
    const d = Date.now() - (Number(t) || 0);
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
    if (d < 172800000) return '昨天';
    const dt = new Date(Number(t) || 0);
    return (dt.getMonth() + 1) + '-' + dt.getDate();
  }
  function convTitle(cv) {
    return cv.name || convTitleAuto(cv);
  }
  function convTitleAuto(cv) {
    const th = cv.thread || [];
    const m = th.find((x) => x.r === 'u');
    if (!m) return '新对话';
    if (m.t) {
      const s = m.t.replace(/\s+/g, ' ').trim();
      return s.length > 14 ? s.slice(0, 14) + '…' : s;
    }
    const a = (m.att || [])[0];
    return a ? (a.k === 'img' ? '🖼 ' + (a.name || '图片') : '📄 ' + (a.name || '文本')) : '新对话';
  }
  function convGroup(t) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const tt = Number(t) || 0;
    if (tt >= today) return '今天';
    if (tt >= today - 86400000) return '昨天';
    return '更早';
  }
  /* 对话重命名：name 留空 = 恢复自动标题（取首句）；返回 { ok, name } */
  function renameConv(id, name) {
    const cv = db.convs.find((c) => c.id === id);
    if (!cv) return { ok: false };
    const nm = cleanConvName(name);
    if (nm) cv.name = nm; else delete cv.name;
    save();
    return { ok: true, name: nm, title: convTitle(cv) };
  }
  let convEdit = null;
  function renderConvs() {
    if (!els || !els.convs) return;
    const list = db.convs.slice().sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    let html = '';
    let group = '';
    list.forEach((cv) => {
      const g = convGroup(cv.at);
      if (g !== group) {
        group = g;
        html += '<p class="wb-conv-group">' + g + '</p>';
      }
      const title = convTitle(cv);
      const auto = !cv.name;
      html += '<div class="wb-conv' + (cv.id === db.cur ? ' on' : '') + (cv.name ? ' named' : '') + '" data-conv="' + esc(cv.id) + '">' +
        '<button class="wb-conv-main" type="button" data-conv-open="' + esc(cv.id) + '" title="' + esc(title + (auto ? '（双击改个名字）' : ' · 自定义名 · 双击改名')) + '">' +
          '<span class="wb-conv-name">' + esc(title) + '</span>' +
          '<i>' + esc(relTime(cv.at)) + '</i>' +
        '</button>' +
        '<button class="wb-conv-exp" type="button" data-conv-export="' + esc(cv.id) + '" title="把这段对话导出为 Markdown" aria-label="导出对话">⇩</button>' +
        '<button class="wb-conv-edit" type="button" data-conv-rename="' + esc(cv.id) + '" title="重命名这段对话" aria-label="重命名这段对话">✎</button>' +
        '<button class="wb-conv-del" type="button" data-conv-del="' + esc(cv.id) + '" title="删除这段对话" aria-label="删除这段对话">×</button>' +
      '</div>';
    });
    els.convs.innerHTML = html;
  }
  /* 行内改名：把 .wb-conv-main 换成输入框；Enter / 失焦保存，Esc 取消，留空 = 恢复自动标题 */
  function beginConvRename(id) {
    if (!els || !els.convs) return false;
    if (convEdit && !convEdit.done && convEdit.id === id) {
      try { convEdit.inp.focus({ preventScroll: true }); convEdit.inp.select(); } catch (e) {}
      return true;
    }
    if (convEdit) finishConvRename(convEdit, true);
    const cv = db.convs.find((c) => c.id === id);
    const row = els.convs.querySelector('.wb-conv[data-conv="' + id + '"]');
    if (!cv || !row) return false;
    const main = row.querySelector('.wb-conv-main');
    if (!main) return false;
    const inp = document.createElement('input');
    inp.className = 'wb-conv-input';
    inp.type = 'text';
    inp.maxLength = 24;
    inp.value = cv.name || '';
    inp.placeholder = convTitleAuto(cv) + '（留空用自动标题）';
    inp.spellcheck = false;
    inp.setAttribute('aria-label', '对话名称');
    main.parentNode.insertBefore(inp, main);
    main.style.display = 'none';
    row.classList.add('editing');
    const state = { id: id, row: row, inp: inp, main: main, done: false };
    convEdit = state;
    inp.addEventListener('input', () => { inp.dataset.dirty = '1'; });
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finishConvRename(state, true); }
      else if (e.key === 'Escape') { e.preventDefault(); finishConvRename(state, false); }
    });
    inp.addEventListener('blur', () => {
      /* 失焦（点别处 / 点另一段对话 / 点 ×）：等这一下点击派发完再处理，避免把点击吞掉 */
      setTimeout(() => { finishConvRename(state, true, true); }, 120);
    });
    setTimeout(() => { try { inp.focus({ preventScroll: true }); inp.select(); } catch (e) {} }, 0);
    return true;
  }
  function finishConvRename(state, commit, fromBlur) {
    if (!state || state.done) return;
    state.done = true;
    if (convEdit === state) convEdit = null;
    let toastMsg = '';
    if (commit) {
      const cv = db.convs.find((c) => c.id === state.id);
      if (cv) {
        const before = cv.name || '';
        const nm = cleanConvName(state.inp.value);
        if (nm !== before) {
          if (nm) cv.name = nm; else delete cv.name;
          save();
          const title = convTitle(cv);
          toastMsg = nm ? ('已重命名为「' + title + '」') : '已恢复自动标题';
        }
      }
    }
    const refresh = () => {
      if (convEdit) return;
      if (els && els.convs) renderConvs();
      if (toastMsg) toast(toastMsg);
    };
    if (fromBlur) setTimeout(refresh, 40);
    else refresh();
  }

  /* ---------------- 初始化 DOM ---------------- */
  function init() {
    if (els) return;
    els = {
      wb: $('#workbench'), back: $('#wbBack'), avatar: $('#wbAvatar'), name: $('#wbName'), status: $('#wbStatus'),
      apiBtn: $('#wbApi'), archiveBtn: $('#wbArchive'), thinkBtn: $('#wbThink'), roster: $('#wbRoster'), newChat: $('#wbNewChat'), log: $('#wbLog'), jump: $('#wbJump'),
      convs: $('#wbConvs'),
      pack: $('#wbPack'), packName: $('#wbPackName'), packHint: $('#wbPackHint'), packCards: $('#wbPackCards'), packOff: $('#wbPackOff'), packRename: $('#wbPackRename'),
      packSwap: $('#wbPackSwap'), packMenu: $('#wbPackMenu'), groupBtn: $('#wbGroup'), thinkPop: $('#wbThinkPop'),
      packDrop: $('#wbPackDrop'), packPick: $('#wbPackPick'), packPickMenu: $('#wbPackPickMenu'),
      stop: $('#wbStop'), kbd: $('.wb-kbd'), wsBtn: $('#wbWorkspace'), thinkNote: $('#wbThinkNote'), settingsBtn: $('#wbSettings'), panelBtn: $('#wbPanelBtn'), partyBtn: $('#wbPartyBtn'), partyClose: $('#wbPartyClose'),
      apiProtocol: $('#apiProtocol'), apiVendor: $('#apiVendor'), apiVendorField: $('#apiVendorField'),
      wait: $('#wbWait'), timer: $('#wbTimer'), enterMind: $('#wbEnterMind'), enterTown: $('#wbEnterTown'), waitName: $('#wbWaitName'), waitAct: $('#wbWaitAct'),
      form: $('#wbForm'), input: $('#wbInput'), send: $('#wbSend'),
      atts: $('#wbAtts'), attach: $('#wbAttach'), file: $('#wbFile'), modelPick: $('#wbModelPick'), modelName: $('#wbModelName'),
      mic: $('#wbMic'), listen: $('#wbListen'),
      at: $('#wbAt'), atList: $('#wbAtList'), atFile: $('#wbAtFile'), atDir: $('#wbAtDir'),
      cmd: $('#wbCmd'), cmdList: $('#wbCmdList'),
      imgView: $('#imgView'), imgCap: $('#imgCap'),
      ctxBtn: $('#wbCtx'), ctxPct: $('#wbCtxPct'), ctxRing: $('#wbCtxRing'), ctxPop: $('#wbCtxPop'), ctxClose: $('#wbCtxClose'),
      ctxPctBig: $('#wbCtxPctBig'), ctxUsed: $('#wbCtxUsed'), ctxBar: $('#wbCtxBar'), ctxList: $('#wbCtxList'),
      ctxWinLabel: $('#wbCtxWinLabel'), ctxRange: $('#wbCtxRange'), ctxChips: $('#wbCtxChips'),
      poolVal: $('#wbPoolVal'), poolBar: $('#wbPoolBar'),
      apiModal: $('#apiModal'), apiClose: $('#apiClose'), apiPreset: $('#apiPreset'), apiWho: $('#apiWho'), apiBase: $('#apiBase'),
      apiModel: $('#apiModel'), apiKey: $('#apiKey'), apiThink: $('#apiThink'), apiEffort: $('#apiEffort'), apiVision: $('#apiVision'),
      apiQuick: $('#apiQuick'), apiFetchModels: $('#apiFetchModels'), apiModelList: $('#apiModelList'),
      apiSave: $('#apiSave'), apiClear: $('#apiClear'), apiHint: $('#apiHint')
    };

    els.log.addEventListener('scroll', onLogScroll, { passive: true });
    /* 0.23.1：鼠标滚轮在值班同事条上 = 横向滚动（侧栏打开时也能滑到被挡住的其他模型） */
    function bindHScroll(el) {
      if (!el) return;
      el.addEventListener('wheel', (e) => {
        if (e.ctrlKey) return;
        const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (!d) return;
        const max = el.scrollWidth - el.clientWidth;
        if (max <= 1) return;
        const next = Math.max(0, Math.min(max, el.scrollLeft + d));
        if (next !== el.scrollLeft) {
          el.scrollLeft = next;
          e.preventDefault();
        }
      }, { passive: false });
    }
    bindHScroll(els.roster);
    /* 0.32：卡包条也能用滚轮横向滚动（侧栏打开 / 窗口变窄时卡包被挤到显示不全） */
    bindHScroll(els.packCards);
    if (els.jump) els.jump.addEventListener('click', () => { stickBottom = true; scrollBottom(true); });

    els.back.addEventListener('click', close);
    els.newChat.addEventListener('click', newConversation);
    if (els.convs) {
      els.convs.addEventListener('click', (e) => {
        const ren = e.target.closest('[data-conv-rename]');
        if (ren) { e.stopPropagation(); beginConvRename(ren.dataset.convRename); return; }
        const exp = e.target.closest('[data-conv-export]');
        if (exp) { e.stopPropagation(); exportConv(exp.dataset.convExport); return; }
        const del = e.target.closest('[data-conv-del]');
        if (del) { e.stopPropagation(); deleteConv(del.dataset.convDel); return; }
        const openB = e.target.closest('[data-conv-open]');
        if (openB) switchConv(openB.dataset.convOpen);
      });
      /* 双击标题也能改名（窄屏没有 ✎ 按钮时靠这个） */
      els.convs.addEventListener('dblclick', (e) => {
        const openB = e.target.closest('[data-conv-open]');
        if (!openB || e.target.closest('input')) return;
        e.preventDefault();
        const row = openB.closest('.wb-conv');
        if (row) beginConvRename(row.dataset.conv);
      });
    }

    els.form.addEventListener('submit', (e) => {
      e.preventDefault();
      submitInput();
    });
    els.input.addEventListener('input', () => { resizeInput(); syncAtMenu(); syncCmdMenu(); scheduleCtxMeter(450); });
    els.input.addEventListener('click', () => { syncAtMenu(); syncCmdMenu(); });
    els.input.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== els.input) closeAt(); }, 120); });
    els.input.addEventListener('keydown', (e) => {
      if (atState && !e.isComposing) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const n = atState.items.length;
          if (n) {
            atState.idx = (atState.idx + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
            atHi();
          }
          return;
        }
        if ((e.key === 'Enter' || e.key === 'Tab') && atState.items.length) {
          e.preventDefault();
          atChoose();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeAt();
          return;
        }
      }
      if (cmdState && !e.isComposing) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const n = cmdState.items.length;
          if (n) {
            cmdState.idx = (cmdState.idx + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
            cmdHi();
          }
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          cmdChoose();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeCmd();
          return;
        }
      }
      if (e.key === 'Enter' && !e.isComposing) {
        const enterSend = !window.Settings || Settings.get().chat.enterSend !== false;
        if (enterSend && !e.shiftKey) {
          e.preventDefault();
          submitInput(e.altKey);
        } else if (!enterSend && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          submitInput(e.altKey);
        }
      }
    });
    els.input.addEventListener('keyup', (e) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'Tab') return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { syncAtMenu(); syncCmdMenu(); }
    });

    /* 语音输入 */
    if (els.mic) els.mic.addEventListener('click', toggleMic);

    /* @ 引用文件菜单 */
    if (els.at) {
      els.at.addEventListener('mousedown', (e) => { e.preventDefault(); });
      els.at.addEventListener('click', (e) => {
        const b = e.target.closest('[data-at-i]');
        if (!b || !atState) return;
        atState.idx = Number(b.dataset.atI) || 0;
        atChoose();
      });
    }
    if (els.atFile) els.atFile.addEventListener('change', onAtFilePicked);
    if (els.atDir) els.atDir.addEventListener('change', onAtDirPicked);
    if (els.cmd) {
      els.cmd.addEventListener('mousedown', (e) => { e.preventDefault(); });
      els.cmd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cmd-i]');
        if (!b || !cmdState) return;
        cmdState.idx = Number(b.dataset.cmdI) || 0;
        cmdChoose();
      });
    }
    bindPackUI();
    document.addEventListener('pointerdown', (e) => {
      if (cmdState && !(els.cmd && els.cmd.contains(e.target)) && e.target !== els.input) closeCmd();
      if (els.packMenu && !els.packMenu.hidden && !(els.pack && els.pack.contains(e.target))) closePackMenu();
      if (els.packPickMenu && !els.packPickMenu.hidden && !els.packPickMenu.contains(e.target) && !(els.packPick && els.packPick.contains(e.target))) closePickMenu();
      if (els.thinkPop && !els.thinkPop.hidden && !els.thinkPop.contains(e.target) && !(els.thinkBtn && els.thinkBtn.contains(e.target))) closeThinkPop();
      if (els.ctxPop && !els.ctxPop.hidden && !els.ctxPop.contains(e.target) && !(els.ctxBtn && els.ctxBtn.contains(e.target))) closeCtxPop();
      if (!atState) return;
      if (els.at && els.at.contains(e.target)) return;
      if (e.target === els.input) return;
      closeAt();
    });

    /* 附件：＋ 选文件 / 粘贴 / 拖进来 */
    if (els.atts) els.atts.addEventListener('click', (e) => {
      const b = e.target.closest('[data-att-del]');
      if (b) {
        draftAtts.splice(Number(b.dataset.attDel), 1);
        renderAtts();
        return;
      }
      /* 0.27：点草稿里的图片缩略图 → 打开大图查看（之前只有发送后才能点开） */
      const im = e.target.closest('[data-att-img]');
      if (im) {
        const a = draftAtts[Number(im.dataset.attImg)];
        if (a && a.k === 'img' && a.data) openImg(a.data, a.name || '图片', a.w, a.h);
      }
      /* 0.32：点草稿里的文件引用附件 → 侧栏预览 / 下载 */
      const fb = e.target.closest('[data-att-file]');
      if (fb) {
        const a = draftAtts[Number(fb.dataset.attFile)];
        if (a && a.k === 'file' && a.path) {
          if (window.Preview && Preview.canPreview && Preview.canPreview(a.path)) { try { Preview.open(a.path); } catch (err) {} }
          else if (window.Workspace && Workspace.download) Workspace.download(a.path);
        }
      }
    });
    if (els.attach && els.file) {
      els.attach.addEventListener('click', () => els.file.click());
      els.file.addEventListener('change', () => {
        if (els.file.files && els.file.files.length) addFiles(els.file.files, false);
        els.file.value = '';
      });
    }
    if (els.modelPick) els.modelPick.addEventListener('click', openApi);
    els.input.addEventListener('paste', (e) => {
      const cd = e.clipboardData;
      if (!cd) return;
      const files = [];
      if (cd.items) {
        for (let i = 0; i < cd.items.length; i++) {
          const it = cd.items[i];
          if (it.kind === 'file') { const f = it.getAsFile(); if (f) files.push(f); }
        }
      }
      if (!files.length && cd.files && cd.files.length) {
        for (let i = 0; i < cd.files.length; i++) files.push(cd.files[i]);
      }
      if (!files.length) return;
      e.preventDefault();
      addFiles(files, true);
    });

    const PARTY_DT = 'application/x-wb-party-file';
    const hasFiles = (e) => {
      const dt = e.dataTransfer;
      if (!dt) return false;
      const t = dt.types ? Array.prototype.slice.call(dt.types) : [];
      return t.indexOf('Files') >= 0 || t.indexOf('application/x-moz-file') >= 0 || t.indexOf(PARTY_DT) >= 0;
    };
    els.wb.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); els.wb.classList.add('dropping'); });
    els.wb.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) { try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {} }
      els.wb.classList.add('dropping');
    });
    els.wb.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && els.wb.contains(e.relatedTarget)) return;
      els.wb.classList.remove('dropping');
    });
    els.wb.addEventListener('drop', (e) => {
      const dt = e.dataTransfer;
      if (!dt) return;
      /* 0.34.2：只接文件 / 伙伴区文件的拖入；卡包卡片拖到回复上是接力（见 bindPackUI），不能被这里当成文件读取 */
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      els.wb.classList.remove('dropping');
      handleDropData(dt);
    });
    /* 0.17：支持拖入文件夹（递归读取文本 / 代码文件作为目录附件），不再只认图片 / 文本 */
    function handleDropData(dt) {
      /* 0.30：从伙伴区房间文件列表拖进来的文件 → 取回并作为附件交给 AI */
      let partyRec = null;
      try { const raw = dt.getData(PARTY_DT); if (raw) partyRec = JSON.parse(raw); } catch (e) {}
      if (partyRec && partyRec.id) { receivePartyFile(partyRec); return; }
      const finish = function (res) {
        const list = (res && res.files) || [];
        if (!list.length) {
          toast('没有读到可用的文件' + (res && res.skipped ? '（跳过了 ' + res.skipped + ' 个目录 / 文件）' : ''));
          return;
        }
        const groups = {};
        const plain = [];
        list.forEach(function (it) {
          if (!it || !it.file) return;
          if (it.top) {
            (groups[it.top] = groups[it.top] || []).push(it);
          } else {
            plain.push(it.file);
          }
        });
        let gotDir = 0;
        Object.keys(groups).forEach(function (top) {
          const arr = groups[top];
          const files = arr.map(function (it) {
            let f = it.file;
            try { Object.defineProperty(f, 'webkitRelativePath', { value: it.path, configurable: true }); }
            catch (err) { try { f = new File([f], f.name, { type: f.type }); Object.defineProperty(f, 'webkitRelativePath', { value: it.path, configurable: true }); } catch (e2) {} }
            return f;
          });
          readDirAtt(files, function (att) {
            if (!att) { toast('文件夹「' + top + '」里没有可读取的文本 / 代码文件（已跳过依赖目录与过大文件）'); return; }
            if (attachDirAtt(att)) gotDir++;
          });
        });
        if (plain.length) {
          addFiles(plain, false);
        }
        if (res && res.truncated) toast('文件太多，只读取了前 1500 个');
        if (Object.keys(groups).length && !gotDir) toast('文件夹里没有可读取的文本 / 代码文件');
      };
      if (window.Workspace && Workspace.collectDrop) {
        Workspace.collectDrop(dt, finish);
      } else {
        const files = dt.files;
        if (!files || !files.length) return;
        addFiles(files, false);
      }
    }
    debugDropHandler = handleDropData;
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (!opened) toast('先点「▸ 工作台」，再把图片 / 文本文件拖进输入框');
    });

    if (els.log) els.log.addEventListener('click', (e) => {
      const im = e.target.closest('.msg-img');
      if (im) { openImg(im.src, im.alt); return; }
      const af = e.target.closest('.att-ref[data-att-path]');
      if (af) {
        const p = af.dataset.attPath;
        if (p) {
          if (window.Preview && Preview.canPreview && Preview.canPreview(p)) { try { Preview.open(p); } catch (err) {} }
          else if (window.Workspace && Workspace.download) Workspace.download(p);
        }
        return;
      }
      /* 0.28：答复里的 [文件名](相对路径) 链接 → 直接在工作台右侧预览 / 运行（不再当外链打开） */
      const mlink = e.target.closest('.msg .md a[href]');
      if (mlink) {
        const href = String(mlink.getAttribute('href') || '').trim();
        if (href && !/^(https?:|mailto:|#|data:|blob:)/i.test(href)) {
          e.preventDefault();
          let rel = href.replace(/^\.?\/+/, '').replace(/\\/g, '/');
          try { rel = decodeURIComponent(rel); } catch (err) {}
          if (window.Preview && Preview.canPreview && Preview.canPreview(rel)) { Preview.open(rel); return; }
          if (window.Workspace && Workspace.download) { Workspace.download(rel); return; }
          toast('找不到可预览 / 下载的文件：' + rel);
          return;
        }
        return;
      }
      const cp = e.target.closest('[data-md-copy]');
      if (cp) {
        const box = cp.closest('.md-code');
        const code = box && box.querySelector('code');
        const txt = code ? code.textContent : '';
        const okCopy = () => { const oldTx = cp.textContent; cp.textContent = '已复制'; setTimeout(() => { try { cp.textContent = oldTx; } catch (err) {} }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(okCopy).catch(() => {});
        } else {
          try { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); okCopy(); } catch (err) {}
        }
        return;
      }
      const mcopy = e.target.closest('[data-msg-copy]');
      if (mcopy) {
        const row = mcopy.closest('.msg');
        const mm = row && row._msg;
        if (!mm) return;
        copyText(msgPlain(mm)).then((ok) => toast(ok ? '已复制到剪贴板' : '复制失败，请手动选中复制'));
        return;
      }
      const mtts = e.target.closest('[data-msg-tts]');
      if (mtts) {
        const row = mtts.closest('.msg');
        const mm = row && row._msg;
        if (mm) speak(msgPlain(mm), mtts);
        return;
      }
      const mregen = e.target.closest('[data-msg-regen]');
      if (mregen) {
        const row = mregen.closest('.msg');
        if (row && row._msg) regenerate(row._msg);
        return;
      }
      const medit = e.target.closest('[data-msg-edit]');
      if (medit) {
        const row = medit.closest('.msg');
        if (row && row._msg) editUserMsg(row._msg);
        return;
      }
      const cont = e.target.closest('[data-ag-continue]');
      if (cont) {
        if (busy) { toast('等这一轮回复完再继续'); return; }
        send('继续');
        return;
      }
      const sop = e.target.closest('[data-ag-open]');
      if (sop) {
        if (window.Preview) Preview.open(sop.dataset.agOpen);
        return;
      }
      const dl = e.target.closest('[data-ag-dl]');
      if (dl) { if (window.Workspace) Workspace.download(dl.dataset.agDl); return; }
    });
    if (els.imgView) els.imgView.addEventListener('click', closeImg);

    function afterWorld() {
      if (pendingNotice) {
        pendingNotice = false;
        toast(getChar(curId).name + ' 的回复已经好了');
        scrollBottom();
      }
      updatePool();
    }
    els.enterMind.addEventListener('click', () => {
      if (!window.Mind) return;
      Mind.open(curId, 'workbench', afterWorld);
    });
    if (els.enterTown) els.enterTown.addEventListener('click', () => {
      if (!window.Town) { toast('「明天见」还没准备好，先翻旧案吧'); return; }
      Town.open({ from: 'workbench', onClose: afterWorld });
    });
    els.roster.addEventListener('click', (e) => {
      const b = e.target.closest('.wb-ava');
      if (!b) return;
      /* 0.23：干活期间也能点别的同事看 / 准备下一条（正在跑的那条继续在后台流式更新） */
      selectChar(b.dataset.id);
    });

    if (els.archiveBtn) els.archiveBtn.addEventListener('click', () => { if (window.Mind) Mind.openArchive(); });

    if (els.thinkBtn) els.thinkBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!window.LLM) return;
      toggleThinkPop();
    });
    if (els.thinkPop) els.thinkPop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-effort]');
      if (!b) return;
      e.stopPropagation();
      setThinkChoice(b.dataset.effort);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (els.imgView && !els.imgView.hidden) { closeImg(); return; }
      if (els.ctxPop && !els.ctxPop.hidden) closeCtxPop();
      if (els.thinkPop && !els.thinkPop.hidden) closeThinkPop();
      if (els.packMenu && !els.packMenu.hidden) closePackMenu();
      if (els.packPickMenu && !els.packPickMenu.hidden) closePickMenu();
    });

    /* 0.27：上下文用量环 / 弹出面板 / 窗口滑块 / 预设 */
    if (els.ctxBtn) els.ctxBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleCtxPop(); });
    if (els.ctxClose) els.ctxClose.addEventListener('click', closeCtxPop);
    if (els.ctxRange) els.ctxRange.addEventListener('input', () => {
      if (!window.CtxWin) return;
      setCtxWindow(CtxWin.sliderTo(els.ctxRange.value));
    });
    if (els.ctxChips) els.ctxChips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ctx]');
      if (!b || !window.CtxWin) return;
      setCtxWindow(Number(b.dataset.ctx));
    });
    if (els.ctxPop) els.ctxPop.addEventListener('click', (e) => e.stopPropagation());

    if (els.wsBtn) els.wsBtn.addEventListener('click', () => {
      if (!window.Workspace) { toast('工作区模块还没加载'); return; }
      Workspace.openModal();
    });
    if (els.settingsBtn) els.settingsBtn.addEventListener('click', () => {
      if (!window.Settings) { toast('设置模块还没加载'); return; }
      Settings.open();
    });
    if (els.panelBtn) els.panelBtn.addEventListener('click', () => {
      if (!window.Preview) { toast('侧栏预览模块还没加载'); return; }
      Preview.toggle();
    });
    /* 0.30：伙伴区（工作台右侧停靠栏） */
    if (els.partyBtn) els.partyBtn.addEventListener('click', () => {
      if (!window.Party) { toast('伙伴区模块还没加载'); return; }
      Party.toggle();
    });
    if (els.partyClose) els.partyClose.addEventListener('click', () => { if (window.Party) Party.hideDock(); });
    if (els.stop) els.stop.addEventListener('click', stopReply);
    if (window.Settings && Settings.onChange) {
      Settings.onChange(function () {
        try { if (els) syncWho(); } catch (e) {}
        try { scheduleCtxMeter(120); } catch (e) {}
      });
    }

    /* 接口设置弹窗（每个角色各接各的） */
    els.apiBtn.addEventListener('click', openApi);
    els.apiClose.addEventListener('click', closeApi);
    els.apiModal.addEventListener('click', (e) => { if (e.target === els.apiModal) closeApi(); });
    els.apiModal.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeApi(); });
    if (els.apiWho) els.apiWho.addEventListener('change', () => {
      editingId = els.apiWho.value;
      fillApi();
    });
    els.apiPreset.addEventListener('change', () => {
      const p = LLM.PRESETS[els.apiPreset.value];
      if (p && els.apiPreset.value !== 'custom') {
        els.apiBase.value = p.baseUrl;
        els.apiModel.value = p.model;
        if (els.apiProtocol && p.protocol) els.apiProtocol.value = p.protocol;
        if (els.apiVendor && p.vendor) els.apiVendor.value = p.vendor;
        if (els.apiVision) els.apiVision.checked = LLM.isVisionModel(p.model);
      }
      syncVendorField();
    });
    els.apiModel.addEventListener('change', () => {
      if (els.apiVision) els.apiVision.checked = LLM.isVisionModel(els.apiModel.value.trim());
      syncApiHint();
    });
    if (els.apiProtocol) els.apiProtocol.addEventListener('change', syncVendorField);
    if (els.apiVendor) els.apiVendor.addEventListener('change', syncApiHint);
    if (els.apiQuick) els.apiQuick.addEventListener('click', (e) => {
      const b = e.target.closest('[data-model]');
      if (!b) return;
      els.apiModel.value = b.dataset.model;
      if (els.apiVision) els.apiVision.checked = LLM.isVisionModel(b.dataset.model);
      if (els.apiBase && !els.apiBase.value.trim()) els.apiBase.value = LLM.PRESETS.deepseek.baseUrl;
      syncApiHint();
    });
    if (els.apiFetchModels) els.apiFetchModels.addEventListener('click', () => {
      const base = els.apiBase.value.trim();
      if (!/^https?:\/\//i.test(base)) { toast('先填 Base URL，再拉取模型列表'); els.apiBase.focus(); return; }
      const btn = els.apiFetchModels;
      btn.disabled = true; btn.textContent = '拉取中…';
      LLM.listModels({
        preset: els.apiPreset.value,
        protocol: els.apiProtocol ? els.apiProtocol.value : 'openai',
        baseUrl: base, key: els.apiKey.value.trim(), model: els.apiModel.value.trim()
      }).then((ids) => {
        if (els.apiModelList) els.apiModelList.innerHTML = ids.map((id) => '<option value="' + esc(id) + '"></option>').join('');
        const cur = els.apiModel.value.trim();
        if (!cur || ids.indexOf(cur) < 0) els.apiModel.value = ids[0];
        if (els.apiVision) els.apiVision.checked = LLM.isVisionModel(els.apiModel.value);
        syncApiHint();
        toast('拉到 ' + ids.length + ' 个模型：' + ids.slice(0, 3).join(' / ') + (ids.length > 3 ? ' …' : '') + '（点模型名可选）');
      }).catch((err) => {
        toast('拉取模型列表失败：' + ((window.LLM && LLM.describeError) ? LLM.describeError(err) : ((err && err.message) || '网络错误')) + '，可直接手填模型名');
      }).then(() => { btn.disabled = false; btn.textContent = '拉取模型列表'; });
    });
    els.apiBase.addEventListener('input', syncApiHint);
    if (els.apiThink) els.apiThink.addEventListener('change', () => {
      if (els.apiEffort) els.apiEffort.disabled = !els.apiThink.checked;
      syncApiHint();
    });
    els.apiSave.addEventListener('click', () => {
      const who = getChar(editingId || curId);
      const baseUrl = els.apiBase.value.trim();
      const model = els.apiModel.value.trim();
      if (!/^https?:\/\//i.test(baseUrl)) { toast('Base URL 需要以 http:// 或 https:// 开头'); els.apiBase.focus(); return; }
      if (!model) { toast('请填写模型名'); els.apiModel.focus(); return; }
      const id = editingId || curId;
      const patch = {
        preset: els.apiPreset.value,
        protocol: els.apiProtocol ? els.apiProtocol.value : 'openai',
        vendor: els.apiVendor ? els.apiVendor.value : 'auto',
        baseUrl: baseUrl,
        model: model,
        key: els.apiKey.value.trim(),
        think: !!(els.apiThink && els.apiThink.checked),
        effort: els.apiEffort ? els.apiEffort.value : 'high'
      };
      if (els.apiVision) patch.vision = !!els.apiVision.checked;
      LLM.set(id, patch);
      closeApi();
      const okNow = window.LLM && LLM.configured(id);
      toast(who.name + (okNow ? ' 接口已保存 · ' + model + (patch.vision ? '（可看图）' : '') + '，发一条消息验证连通' : ' 已保存，但缺少 API Key，仍走离线人格'));
    });
    els.apiClear.addEventListener('click', () => {
      const id = editingId || curId;
      els.apiKey.value = '';
      if (window.LLM) LLM.set(id, { key: '' });
      toast(getChar(id).name + ' 的 API Key 已清除，改用离线人格');
    });

    document.addEventListener('keydown', (e) => {
      if (els.apiModal.hidden) return;
      if (e.key === 'Escape') { closeApi(); }
    });

    if (window.LLM) LLM.onChange(refreshAfterLLM);
    if (window.Mind) Mind.onChange(updatePool);
    /* 0.16：主进程转发「桌宠请求 AI 说话」 */
    if (window.WBDESKTOP && WBDESKTOP.pet && WBDESKTOP.pet.onAiRequest) {
      try { WBDESKTOP.pet.onAiRequest(function () { petSayAi(); }); } catch (e) {}
    }
    scheduleCtxMeter(0);
  }

  function refreshAfterLLM() {
    if (!els) return;
    syncWho();
    renderRoster();
    renderPack();
    if (!busy) renderChat();
  }

  /* ---------------- 协作卡包：卡包条 + 拖卡进对话框接力 ---------------- */
  function hasCardDrag(e) {
    const dt = e.dataTransfer;
    if (!dt || !dt.types) return false;
    for (let i = 0; i < dt.types.length; i++) if (dt.types[i] === 'text/x-wb-char') return true;
    return false;
  }
  function bindPackUI() {
    if (els.packOff) els.packOff.addEventListener('click', closePack);
    if (els.packDrop) els.packDrop.addEventListener('click', dropPack);
    if (els.packRename) els.packRename.addEventListener('click', startPackRename);
    if (els.groupBtn) els.groupBtn.addEventListener('click', toggleGroup);
    if (els.packSwap) els.packSwap.addEventListener('click', (e) => { e.stopPropagation(); togglePackMenu(); });
    if (els.packPick) els.packPick.addEventListener('click', (e) => { e.stopPropagation(); togglePickMenu(); });
    if (els.packMenu) els.packMenu.addEventListener('click', (e) => {
      const use = e.target.closest('[data-pack-use]');
      if (use) { e.stopPropagation(); switchPack(use.dataset.packUse); return; }
      const drop = e.target.closest('[data-pack-drop]');
      if (drop) { e.stopPropagation(); dropPack(); return; }
      const mg = e.target.closest('[data-pack-manage]');
      if (mg) {
        e.stopPropagation();
        closePackMenu();
        if (window.PackUI && PackUI.openModal) PackUI.openModal();
      }
    });
    if (els.packPickMenu) els.packPickMenu.addEventListener('click', (e) => {
      const use = e.target.closest('[data-pack-use]');
      if (use) { e.stopPropagation(); closePickMenu(); switchPack(use.dataset.packUse); return; }
      const mg = e.target.closest('[data-pack-manage]');
      if (mg) {
        e.stopPropagation();
        closePickMenu();
        if (window.PackUI && PackUI.openModal) PackUI.openModal();
      }
    });
    if (!els.packCards) return;
    els.packCards.addEventListener('dragstart', (e) => {
      const b = e.target.closest('.wb-pcard');
      if (!b) return;
      if (busy) { e.preventDefault(); return; }
      const id = b.dataset.pchar;
      cardDragId = id;
      try {
        e.dataTransfer.setData('text/x-wb-char', id);
        e.dataTransfer.setData('text/plain', nameOf(id));
        e.dataTransfer.effectAllowed = 'copy';
      } catch (err) {}
      els.wb.classList.add('card-dragging');
    });
    els.packCards.addEventListener('dragend', () => {
      cardDragId = '';
      els.wb.classList.remove('card-dragging');
      if (els.log) els.log.classList.remove('card-over');
      if (els.form) els.form.classList.remove('card-over');
    });
    els.packCards.addEventListener('click', (e) => {
      const b = e.target.closest('.wb-pcard');
      if (b) useCardInCompose(b.dataset.pchar);
    });
    els.packCards.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const b = e.target.closest('.wb-pcard');
      if (!b) return;
      e.preventDefault();
      useCardInCompose(b.dataset.pchar);
    });
    els.wb.addEventListener('dragover', (e) => {
      if (!hasCardDrag(e)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
      const t = e.target;
      const inForm = !!(t && t.closest && t.closest('#wbForm'));
      const onMsg = !!(t && t.closest && t.closest('#wbLog .msg.a'));
      els.log.classList.toggle('card-over', onMsg && !inForm);
      els.form.classList.toggle('card-over', inForm);
    });
    els.wb.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && els.wb.contains(e.relatedTarget)) return;
      els.log.classList.remove('card-over');
      els.form.classList.remove('card-over');
    });
    els.wb.addEventListener('drop', (e) => {
      if (!hasCardDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      let id = '';
      try { id = e.dataTransfer.getData('text/x-wb-char') || ''; } catch (err) { id = ''; }
      if (!id) id = cardDragId;
      cardDragId = '';
      els.log.classList.remove('card-over');
      els.form.classList.remove('card-over');
      els.wb.classList.remove('card-dragging');
      if (!id || !has(id)) return;
      if (busy) { toast('等 TA 回完这一条再接力'); return; }
      if (e.target.closest && e.target.closest('#wbForm')) { useCardInCompose(id); return; }
      handoff(id, e.target.closest ? e.target.closest('#wbLog .msg.a') : null);
    });
  }
  function packOf(cv) {
    return (cv && cv.pack) ? cleanPack(cv.pack) : null;
  }
  function groupOn(cv) {
    const pk = packOf(cv);
    return !!(cv && cv.group && pk && pk.chars.length > 1 && !cv.packStowed);
  }
  function closePackMenu() {
    if (!els || !els.packMenu || els.packMenu.hidden) return;
    els.packMenu.hidden = true;
    if (els.packSwap) els.packSwap.setAttribute('aria-expanded', 'false');
  }
  function paintPackMenu() {
    if (!els || !els.packMenu) return;
    const cur = packOf(curConv());
    const list = (window.Packs && Packs.list) ? Packs.list() : [];
    let html = '<p class="wb-pm-h">换用其他卡包<i>同一段对话继续，不用收包再重开</i></p>';
    if (!list.length) html += '<p class="wb-pm-empty">还没有保存的卡包</p>';
    html += list.map((p) => {
      const on = !!(cur && cur.id === p.id);
      return '<button type="button" class="wb-pm-item' + (on ? ' on' : '') + '" role="menuitem" data-pack-use="' + esc(p.id) + '"' + (on ? ' aria-current="true"' : '') + '>' +
        '<b>' + esc(p.name) + (on ? '<em>当前</em>' : '') + '</b>' +
        '<i>' + p.chars.length + ' 位 · ' + esc(p.chars.map(nameOf).join(' / ')) + '</i></button>';
    }).join('');
    if (cur) html += '<button type="button" class="wb-pm-manage wb-pm-drop" role="menuitem" data-pack-drop="1">卸下当前卡包（只从这段对话移出，不删卡包）</button>';
    html += '<button type="button" class="wb-pm-manage" data-pack-manage="1">＋ 新建 / 管理卡包…</button>';
    els.packMenu.innerHTML = html;
  }
  /* 工具栏「🎴 卡包」菜单：没挂卡包时直接给这段对话挑一个（不用退出回卡册） */
  function paintPickMenu() {
    if (!els || !els.packPickMenu) return;
    const list = (window.Packs && Packs.list) ? Packs.list() : [];
    let html = '<p class="wb-pm-h">给这段对话用卡包<i>不用退出回卡册，选了就挂上</i></p>';
    if (!list.length) html += '<p class="wb-pm-empty">还没有保存的卡包 · 去卡册把 2–4 位 AI 的卡向上滑，抽成一个卡包</p>';
    html += list.map((p) =>
      '<button type="button" class="wb-pm-item" role="menuitem" data-pack-use="' + esc(p.id) + '">' +
        '<b>' + esc(p.name) + '</b>' +
        '<i>' + p.chars.length + ' 位 · ' + esc(p.chars.map(nameOf).join(' / ')) + '</i></button>'
    ).join('');
    html += '<button type="button" class="wb-pm-manage" data-pack-manage="1">' + (list.length ? '＋ 新建 / 管理卡包…' : '＋ 去卡册抽卡组包 / 管理卡包…') + '</button>';
    els.packPickMenu.innerHTML = html;
  }
  function closePickMenu() {
    if (!els || !els.packPickMenu || els.packPickMenu.hidden) return;
    els.packPickMenu.hidden = true;
    if (els.packPick) els.packPick.setAttribute('aria-expanded', 'false');
  }
  function togglePickMenu() {
    if (!els || !els.packPickMenu) return;
    if (!els.packPickMenu.hidden) { closePickMenu(); return; }
    closePackMenu();
    closeThinkPop();
    paintPickMenu();
    els.packPickMenu.hidden = false;
    if (els.packPick) els.packPick.setAttribute('aria-expanded', 'true');
  }
  /* 没挂卡包时，工具栏出现「🎴 卡包」按钮；挂了（含已收起）就交给卡包条自己管 */
  function syncPackPick() {
    if (!els || !els.packPick) return;
    const hasPack = !!packOf(curConv());
    els.packPick.hidden = hasPack;
    if (hasPack) {
      els.packPick.title = '';
      closePickMenu();
      return;
    }
    const list = (window.Packs && Packs.list) ? Packs.list() : [];
    els.packPick.title = list.length
      ? '给这段对话挂一个卡包（' + list.length + ' 个已保存）· 不用退出回卡册'
      : '还没有卡包 · 点这里去抽卡组包（不用退出回卡册）';
  }
  function togglePackMenu() {
    if (!els || !els.packMenu) return;
    if (busy) { toast('等 TA 回完这一条再换卡包'); return; }
    if (!els.packMenu.hidden) { closePackMenu(); return; }
    closeThinkPop();
    paintPackMenu();
    els.packMenu.hidden = false;
    if (els.packSwap) els.packSwap.setAttribute('aria-expanded', 'true');
  }
  /* 直接换包：同一段对话、同一根共享线程继续，不清历史、不用回卡册重新开包 */
  function switchPack(id) {
    if (!els) return false;
    if (busy) { toast('等 TA 回完这一条再换卡包'); return false; }
    const pack = window.Packs ? Packs.get(id) : null;
    if (!pack || !pack.chars || !pack.chars.length) { toast('这个卡包不见了'); closePackMenu(); return false; }
    const chars = pack.chars.filter(has).slice(0, MAX_PACK);
    if (!chars.length) { toast('卡包里的角色都不在名单里'); closePackMenu(); return false; }
    const cv = curConv();
    const old = packOf(cv);
    const wasStowed = !!cv.packStowed;
    if (old && old.id === pack.id) {
      closePackMenu();
      closePickMenu();
      if (wasStowed) expandPack();
      return true;
    }
    cv.pack = { id: pack.id, name: pack.name, chars: chars };
    delete cv.packStowed;
    if (chars.length < 2) delete cv.group;
    let moved = false;
    if (chars.indexOf(curId) < 0) {
      curId = chars[0];
      db.last = curId;
      moved = true;
    }
    save();
    closePackMenu();
    closePickMenu();
    renderPack();
    renderRoster();
    syncWho();
    if (moved) {
      if (window.DeckUI) { try { DeckUI.focus(curId); } catch (e) {} }
      if (window.PluginHost) { try { PluginHost.emit('conv/switch', { charId: curId, convId: db.cur }); } catch (e) {} }
    }
    if (window.Packs) { try { Packs.setLast(pack.id); } catch (e) {} }
    if (window.PluginHost) { try { PluginHost.emit('pack/open', { packId: pack.id, charId: curId }); } catch (e) {} }
    toast((old ? '已换上卡包「' : '已用上卡包「') + pack.name + '」· ' + (old ? '同一段对话继续' : '卡和历史都还在这段对话里') + (groupOn(cv) ? ' · 群聊开' : ''));
    return true;
  }
  function toggleGroup() {
    if (!els) return;
    if (busy) { toast('等这一轮回复完再切换群聊'); return; }
    const cv = curConv();
    const pk = packOf(cv);
    if (!pk) { toast('先打开一个卡包再开群聊'); return; }
    if (cv.packStowed) { toast('卡包已收起 · 先点「取出卡包」放回台面，再开群聊'); return; }
    if (pk.chars.length < 2) { toast('卡包至少 2 位成员才能群聊'); return; }
    if (cv.group) delete cv.group; else cv.group = true;
    save();
    closePackMenu();
    renderPack();
    renderRoster();
    syncWho();
    toast(cv.group
      ? '群聊已开 · 发一句，卡包里 ' + pk.chars.length + ' 位都会看到并依次回复（@ 某人可让 TA 打头阵）'
      : '群聊已关 · 回到单人接话（点卡或 @ 换人）');
  }
  function renderPack() {
    if (!els || !els.pack) return;
    const cv = curConv();
    const pk = packOf(cv);
    if (!pk) {
      els.pack.hidden = true;
      els.pack.classList.remove('group-on', 'stowed');
      els.packCards.innerHTML = '';
      closePackMenu();
      syncPackPick();
      return;
    }
    cv.pack = pk;
    if (cv.group && pk.chars.length < 2) delete cv.group;
    const stow = !!cv.packStowed;
    const grp = groupOn(cv);
    els.pack.hidden = false;
    els.pack.classList.toggle('stowed', stow);
    els.pack.classList.toggle('group-on', grp);
    if (els.packName) els.packName.textContent = '『' + pk.name + '』· ' + pk.chars.length + ' 位' + (stow ? ' · 已收起' : '');
    if (els.packHint) els.packHint.innerHTML = stow
      ? '卡包和历史都还在 · 点「取出卡包」放回台面，随时接着用'
      : grp
      ? '群聊已开 · 发一句，这 <strong>' + pk.chars.length + ' 位</strong>都会看到并依次回复（@ 某人 = 让 TA 打头阵）'
      : '把卡 <strong>拖到输入框</strong>=换 TA 接话 · <strong>拖到某条回复上</strong>=让 TA 接力继续';
    if (els.groupBtn) {
      els.groupBtn.textContent = grp ? '群聊 开' : '群聊 关';
      els.groupBtn.classList.toggle('on', grp);
      els.groupBtn.setAttribute('aria-pressed', grp ? 'true' : 'false');
      els.groupBtn.title = grp
        ? '群聊已开：发一句，卡包里所有 AI 都会看到并依次回复；点一下关闭'
        : '群聊：打开后发一句，卡包里所有 AI 都会看到并依次回复，适合让多方交叉验证';
    }
    if (els.packOff) {
      els.packOff.textContent = stow ? '取出卡包' : '收包';
      els.packOff.title = stow
        ? '把卡包放回台面' + (cv.group && pk.chars.length > 1 ? '（群聊设置还在，取出后恢复）' : '')
        : '收起卡包 · 卡包和历史都还在，随时可点「取出卡包」放回台面';
      els.packOff.classList.toggle('take', stow);
    }
    els.packCards.innerHTML = pk.chars.map((id) => {
      const c = getChar(id);
      const live = !!(window.LLM && LLM.configured(id));
      return '<div class="wb-pcard' + (id === curId ? ' on' : '') + '" draggable="true" role="button" tabindex="0" data-pchar="' + id + '"' +
        ' style="--accent:' + esc(c.accent || '#7ea2ff') + '"' +
        ' title="' + esc(c.name + ' · ' + (live ? '已接通 ' + LLM.api(id).model : '离线人格') + '\n拖到输入框 = 换 TA 接话；拖到某条回复上 = 让 TA 接着做；点一下也能换 TA') + '">' +
        '<img src="' + art(id) + '" alt="" draggable="false">' +
        '<b>' + esc(c.name) + '</b>' +
        '<i class="' + (live ? 'live' : '') + '"></i>' +
      '</div>';
    }).join('');
    if (!els.packMenu.hidden) paintPackMenu();
    syncPackPick();
  }
  function lastAssistantId(cv) {
    const th = (cv && cv.thread) || [];
    for (let i = th.length - 1; i >= 0; i--) {
      const m = th[i];
      if (m && m.r === 'a' && has(m.id)) return m.id;
    }
    return '';
  }
  function useCardInCompose(id) {
    if (!els || !has(id)) return;
    if (busy) { toast('等 TA 回完这一条再换人'); return; }
    const c = getChar(id);
    if (id === curId) {
      toast(c.name + ' 正在接话 · 把 TA 拖到某条回复上可以让 TA 接力');
      try { els.input.focus({ preventScroll: true }); } catch (e) {}
      return;
    }
    selectChar(id);
    try { els.input.focus({ preventScroll: true }); } catch (e) {}
    toast('已换上 ' + c.name + ' 接话 · 写下要求 Enter 发送');
  }
  function handoff(toId, msgEl) {
    if (!els || !has(toId)) return;
    if (busy) { toast('等 TA 回完这一条再接力'); return; }
    const cv = curConv();
    const fromId = (msgEl && has(msgEl.dataset.id)) ? msgEl.dataset.id : lastAssistantId(cv);
    if (!fromId) { toast('还没有可接力的回复 · 先让某位同事说句话'); return; }
    if (fromId === toId) { toast(nameOf(toId) + ' 说完的活，交给卡包里的另一位接力吧'); return; }
    const extra = (els.input ? els.input.value : '').trim();
    const instruction = extra || ('接着上面 ' + nameOf(fromId) + ' 的结果继续处理，不要重复已有内容。');
    if (curId !== toId) {
      curId = toId;
      db.last = toId;
      save();
      renderRoster();
      syncWho();
      renderPack();
      if (window.DeckUI) { try { DeckUI.focus(toId); } catch (e) {} }
    }
    if (window.PluginHost) { try { PluginHost.emit('pack/handoff', { from: fromId, to: toId }); } catch (e) {} }
    send(instruction, { hand: { from: fromId, to: toId }, noMention: true, noPlugin: true });
    sfx('clue');
    toast('✨ 已交给 ' + nameOf(toId) + ' 接力 ' + nameOf(fromId) + ' 的结果');
  }
  /* 收包 = 收起（不再删除）：卡包挂在对话上但暂不参与接话，卡包条变成一条细条，可随时「取出卡包」 */
  function closePack() {
    if (!els) return;
    if (busy) { toast('等 TA 回完这一条再收包'); return; }
    const cv = curConv();
    const pk = packOf(cv);
    if (!pk) return;
    if (cv.packStowed) { expandPack(); return; }
    cv.pack = pk;
    cv.packStowed = true;
    closePackMenu();
    closePickMenu();
    closeThinkPop();
    save();
    renderPack();
    renderRoster();
    syncWho();
    toast('已收包 · 卡包和历史都还在，随时点「取出卡包」放回台面');
  }
  function expandPack() {
    if (!els) return false;
    if (busy) { toast('等 TA 回完这一条再取出卡包'); return false; }
    const cv = curConv();
    const pk = packOf(cv);
    if (!pk) return false;
    delete cv.packStowed;
    closePackMenu();
    closePickMenu();
    save();
    renderPack();
    renderRoster();
    syncWho();
    toast('已取出卡包「' + pk.name + '」' + (groupOn(cv) ? ' · 群聊还开着' : ' · 卡可以照常拖着接力'));
    return true;
  }
  /* 彻底卸下：只从这段对话移除（不删已保存的卡包），之后可用工具栏「🎴 卡包」重新挂上 */
  function dropPack() {
    if (!els) return false;
    if (busy) { toast('等 TA 回完这一条再卸下卡包'); return false; }
    const cv = curConv();
    if (!cv.pack) return false;
    const nm = cv.pack.name;
    delete cv.pack;
    delete cv.group;
    delete cv.packStowed;
    closePackMenu();
    closePickMenu();
    closeThinkPop();
    save();
    renderPack();
    renderRoster();
    syncWho();
    toast('已卸下卡包「' + nm + '」· 还在同一段对话里；想再用点工具栏的「🎴 卡包」');
    return true;
  }
  /* 卡包改名：把新名字同步进所有挂着这个卡包的对话（工作台卡包条 / 存档） */
  function syncPackName(id, name) {
    if (!id) return false;
    const nm = String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 28);
    if (!nm) return false;
    let hit = false;
    db.convs.forEach((cv) => {
      if (cv.pack && cv.pack.id === id) { cv.pack.name = nm; hit = true; }
    });
    if (hit) {
      save();
      if (els) renderPack();
    }
    return hit;
  }
  /* 卡包条上点 ✎ 原地改名（只改当前对话挂的卡包；也同步到 Packs 存档与其他挂着它的对话） */
  function startPackRename() {
    if (!els || !els.packName) return false;
    if (packEdit) return false;
    const cv = curConv();
    const pk = packOf(cv);
    if (!pk) return false;
    const span = els.packName;
    const host = span.parentNode;
    const hint = span.nextElementSibling;
    const inp = document.createElement('input');
    inp.className = 'wb-pack-input';
    inp.type = 'text';
    inp.maxLength = 28;
    inp.value = pk.name;
    inp.placeholder = '给卡包起个名字';
    inp.spellcheck = false;
    inp.setAttribute('aria-label', '卡包名称');
    span.hidden = true;
    if (hint) hint.hidden = true;
    if (els.packRename) els.packRename.hidden = true;
    host.insertBefore(inp, span);
    const state = { done: false, inp: inp, hint: hint, span: span };
    packEdit = state;
    const finish = (commit) => {
      if (state.done) return;
      state.done = true;
      if (packEdit === state) packEdit = null;
      const raw = inp.value;
      if (inp.parentNode) inp.parentNode.removeChild(inp);
      span.hidden = false;
      if (hint) hint.hidden = false;
      if (els.packRename) els.packRename.hidden = false;
      if (!commit) return;
      const nm = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 28);
      if (!nm) { toast('卡包名字不能为空 · 保留原名'); renderPack(); return; }
      if (nm === pk.name) return;
      if (window.Packs && Packs.rename(pk.id, nm)) {
        syncPackName(pk.id, nm);
        renderPack();
        toast('卡包已改名为「' + nm + '」');
      } else {
        toast('卡包没能改名');
      }
    };
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    setTimeout(() => { try { inp.focus({ preventScroll: true }); inp.select(); } catch (e) {} }, 0);
    return true;
  }

  function resizeInput() {
    if (!els) return;
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(140, Math.max(24, els.input.scrollHeight)) + 'px';
  }

  /* ---------------- 附件处理 ---------------- */
  function addFiles(files, fromPaste) {
    const arr = Array.prototype.slice.call(files || []);
    if (!arr.length) return 0;
    let added = 0, hasBinary = false;
    arr.forEach((file) => {
      if (!file) return;
      if (draftAtts.length >= MAX_ATT) { toast('一次最多带 ' + MAX_ATT + ' 个附件'); return; }
      const name = file.name || '';
      const type = file.type || '';
      const isImg = /^image\//.test(type) || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(name);
      const isTxt = !isImg && (/^text\//.test(type) || /json|xml|javascript|ecmascript|yaml|x-sh|sql|x-python/i.test(type) ||
        /\.(txt|md|markdown|json|jsonl|js|mjs|cjs|ts|tsx|jsx|html?|css|scss|less|csv|tsv|py|c|h|cpp|hpp|java|cs|go|rs|rb|php|sh|bat|ps1|xml|ya?ml|toml|ini|conf|cfg|log|sql|vue|svelte)$/i.test(name));
      if (isImg) { added++; readImageAtt(file, name); }
      else if (isTxt) { added++; readTextAtt(file, name); }
      else { added++; hasBinary = true; queueBinaryAtt(file, name); }
    });
    if (added && fromPaste) toast('已粘贴 ' + added + ' 个附件');
    else if (added && !hasBinary) toast('已添加 ' + added + ' 个附件 · 发送时一起交给 ' + getChar(curId).name);
    return added;
  }

  /* 0.32：PDF / Office / 压缩包 / 音视频等任意文件 —— 先存进工作区「附件/」再作为引用附件交给 AI（用 read_pdf / run_python 等工具读） */
  const MAX_BIN = 64 * 1024 * 1024;
  let binChain = Promise.resolve();
  function binaryUniqRel(name) {
    binChain = binChain.then(async function () {
      const safe = safeFileSeg(name || '文件');
      const dot = safe.lastIndexOf('.');
      const stem = dot > 0 ? safe.slice(0, dot) : safe;
      const ext = dot > 0 ? safe.slice(dot) : '';
      const used = new Set();
      try {
        if (window.Workspace && Workspace.list) {
          const r = await Workspace.list('附件', 1);
          ((r && r.entries) || []).forEach(function (en) { if (en && en.path) used.add(en.path); });
        }
      } catch (e) {}
      (draftAtts || []).forEach(function (a) { if (a && a.k === 'file' && a.path) used.add(a.path); });
      let rel = '附件/' + safe, n = 2;
      while (used.has(rel)) { rel = '附件/' + stem + ' (' + n + ')' + ext; n++; }
      return rel;
    });
    binChain = binChain.catch(function () {});
    return binChain;
  }
  async function queueBinaryAtt(file, name) {
    const nm = name || '文件';
    if (file.size > MAX_BIN) { toast('「' + nm + '」太大了（单个文件上限 64MB）'); return; }
    if (!window.Workspace || typeof Workspace.write !== 'function') { toast('工作区还没准备好，没法保存「' + nm + '」'); return; }
    try {
      const rel = await binaryUniqRel(nm);
      const b64 = await blobToB64Any(file);
      const wr = await Workspace.write(rel, b64, { encoding: 'base64' });
      if (!wr || !wr.ok) { toast('保存「' + nm + '」到工作区失败：' + ((wr && wr.error) || '未知错误')); return; }
      if (draftAtts.length >= MAX_ATT) { toast('一次最多带 ' + MAX_ATT + ' 个附件'); return; }
      const mime = file.type || guessMime(nm) || 'application/octet-stream';
      draftAtts.push({ k: 'file', name: nm, path: rel, sz: file.size || 0, mime: mime });
      renderAtts();
      const hint = /\.pdf$/i.test(nm) ? 'read_pdf' : 'run_python / run_node / run_command';
      toast('已添加「' + nm + '」→ 工作区 ' + rel + ' · 发送时 ' + getChar(curId).name + ' 会用 ' + hint + ' 读取');
    } catch (e) { toast('添加「' + nm + '」失败：' + ((e && e.message) || e)); }
  }

  function readImageAtt(file, name) {
    if (file.size > 25 * 1024 * 1024) { toast('图片太大了（25MB 以内）'); return; }
    const fallbackName = '粘贴图片' + (draftAtts.filter((a) => a.k === 'img').length + 1) + '.png';
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const nw = img.naturalWidth || 1, nh = img.naturalHeight || 1;
          const s = Math.min(1, MAX_IMG_SIDE / Math.max(nw, nh));
          const w = Math.max(1, Math.round(nw * s)), h = Math.max(1, Math.round(nh * s));
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let data = cv.toDataURL('image/webp', 0.82);
          if (data.indexOf('data:image/webp') !== 0) data = cv.toDataURL('image/jpeg', 0.82);
          if (draftAtts.length >= MAX_ATT) { toast('一次最多带 ' + MAX_ATT + ' 个附件'); return; }
          draftAtts.push({ k: 'img', name: name || fallbackName, data: data, w: w, h: h });
          renderAtts();
        } catch (e) { toast('这张图片处理失败，换一张试试'); }
      };
      img.onerror = () => toast('图片读不出来，换一张试试');
      img.src = String(reader.result || '');
    };
    reader.onerror = () => toast('读取图片失败');
    reader.readAsDataURL(file);
  }

  function readTextAtt(file, name) {
    if (file.size > 800 * 1024) { toast('文本文件太大了（800KB 以内）'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      let data = String(reader.result || '');
      const total = data.length;
      if (data.length > MAX_TXT) data = data.slice(0, MAX_TXT) + '\n…（后面还有 ' + (total - MAX_TXT) + ' 字已截断）';
      if (draftAtts.length >= MAX_ATT) { toast('一次最多带 ' + MAX_ATT + ' 个附件'); return; }
      draftAtts.push({ k: 'text', name: name || '未命名.txt', data: data, sz: file.size || total });
      renderAtts();
    };
    reader.onerror = () => toast('读取文件失败');
    reader.readAsText(file);
  }

  /* ---------------- 0.30：伙伴区文件 → 草稿附件 ---------------- */
  function guessMime(name) {
    const n = String(name || '').toLowerCase();
    if (/\.png$/.test(n)) return 'image/png';
    if (/\.jpe?g$/.test(n)) return 'image/jpeg';
    if (/\.webp$/.test(n)) return 'image/webp';
    if (/\.gif$/.test(n)) return 'image/gif';
    if (/\.bmp$/.test(n)) return 'image/bmp';
    if (/\.svg$/.test(n)) return 'image/svg+xml';
    if (/\.pdf$/.test(n)) return 'application/pdf';
    if (/\.json$/.test(n)) return 'application/json';
    if (/\.html?$/.test(n)) return 'text/html';
    if (/\.css$/.test(n)) return 'text/css';
    if (/\.(js|mjs|cjs)$/.test(n)) return 'text/javascript';
    if (/\.(md|markdown|txt|log|csv|tsv|py|c|h|cpp|hpp|java|cs|go|rs|rb|php|sh|bat|ps1|xml|ya?ml|toml|ini|conf|cfg|sql|vue|svelte)$/.test(n)) return 'text/plain';
    return '';
  }
  function safeFileSeg(s) {
    return String(s == null ? '' : s).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').trim().slice(0, 60) || '未命名';
  }
  function blobToB64Any(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || '').replace(/^data:[^,]*,/, ''));
      fr.onerror = () => reject(fr.error || new Error('读取失败'));
      fr.readAsDataURL(blob);
    });
  }
  /* 伙伴区房间文件 → 输入框草稿：图片 / 文本 / 代码直接变附件；其它先存工作区 伙伴文件/<房间>/<名> 再作为工作区引用附件（AI 用 read_pdf 等工具读） */
  async function receivePartyFile(rec) {
    if (!rec || !rec.id) return { ok: false, error: '没有文件信息' };
    if (!window.Party || typeof Party.fetchFile !== 'function') { toast('伙伴区模块还没加载'); return { ok: false, error: 'no_party' }; }
    init();
    const q = rec.name || '文件';
    if (draftAtts.length >= MAX_ATT) { toast('一次最多带 ' + MAX_ATT + ' 个附件'); return { ok: false, error: 'too_many' }; }
    const tip = toast('正在从伙伴区取「' + q + '」…', 30000);
    void tip;
    const r = await Party.fetchFile(rec.id);
    if (!r || !r.ok) { toast('取文件失败：' + ((r && r.error) || '未知错误')); return { ok: false, error: (r && r.error) || 'fetch_failed' }; }
    const name = r.name || q;
    const blob = r.blob;
    const mime = guessMime(name);
    const isImg = /^image\//.test(mime) || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(name);
    const isTxt = !isImg && (/^text\//.test(mime) || /json|xml|javascript|ecmascript|yaml|x-sh|sql|x-python/i.test(mime) ||
      /\.(txt|md|markdown|json|jsonl|js|mjs|cjs|ts|tsx|jsx|html?|css|scss|less|csv|tsv|py|c|h|cpp|hpp|java|cs|go|rs|rb|php|sh|bat|ps1|xml|ya?ml|toml|ini|conf|cfg|log|sql|vue|svelte)$/i.test(name));
    if (isImg || isTxt) {
      try {
        const file = new File([blob], name, { type: mime || (isImg ? 'image/png' : 'text/plain') });
        addFiles([file], false);
      } catch (e) { toast('添加附件失败：' + ((e && e.message) || e)); return { ok: false, error: 'file_failed' }; }
      toast('已把伙伴区的「' + name + '」加到输入框 · 发给 ' + getChar(curId).name + ' 吧');
      try { els.input.focus(); } catch (e) {}
      return { ok: true, kind: isImg ? 'img' : 'text', name: name };
    }
    /* 其它二进制：存工作区 → 引用附件 */
    let roomName = '伙伴区';
    try { const st = Party._debug && Party._debug.state(); roomName = (st && st.room && st.room.name) || '伙伴区'; } catch (e) {}
    const rel = '伙伴文件/' + safeFileSeg(roomName) + '/' + safeFileSeg(name);
    if (!window.Workspace || typeof Workspace.write !== 'function') { toast('工作区还没准备好，没法保存「' + name + '」'); return { ok: false, error: 'no_workspace' }; }
    let wr = null;
    try {
      const b64 = await blobToB64Any(blob);
      wr = await Workspace.write(rel, b64, { encoding: 'base64' });
    } catch (e) { wr = { ok: false, error: (e && e.message) || String(e) }; }
    if (!wr || !wr.ok) { toast('保存到工作区失败：' + ((wr && wr.error) || '未知错误')); return { ok: false, error: 'save_failed' }; }
    if (draftAtts.length >= MAX_ATT) { toast('一次最多带 ' + MAX_ATT + ' 个附件'); return { ok: false, error: 'too_many' }; }
    draftAtts.push({ k: 'file', name: name, path: rel, sz: (blob && blob.size) || r.size || 0, mime: mime || 'application/octet-stream' });
    renderAtts();
    toast('「' + name + '」已存到工作区并加为附件（' + rel + '）· 发送时 ' + getChar(curId).name + ' 会用工具去读它');
    try { els.input.focus(); } catch (e) {}
    return { ok: true, kind: 'file', name: name, path: rel };
  }

  function renderAtts() {
    if (!els || !els.atts) return;
    if (!draftAtts.length) {
      els.atts.hidden = true;
      els.atts.innerHTML = '';
      return;
    }
    els.atts.hidden = false;
    els.atts.innerHTML = draftAtts.map((a, i) => {
      if (a.k === 'img') {
        return '<div class="wb-att wb-att-img" title="' + esc(a.name + ' · ' + a.w + '×' + a.h + ' · ' + fmtSize(Math.round(a.data.length * 0.75)) + ' · 点击缩略图看大图') + '">' +
          '<img src="' + a.data + '" alt="' + esc(a.name || '图片') + '" data-att-img="' + i + '" title="点击看大图">' +
          '<b>' + esc(a.name) + '</b>' +
          '<button type="button" data-att-del="' + i + '" aria-label="移除附件">×</button>' +
        '</div>';
      }
      if (a.k === 'file') {
        return '<div class="wb-att wb-att-file" data-att-file="' + i + '" title="' + esc(a.name + ' · ' + fmtSize(a.sz || 0) + ' · 已存到工作区 ' + (a.path || '') + ' · 点击预览 / 下载 · 发送时 AI 会用工具去读它') + '">' +
          '<span>📎</span>' +
          '<b>' + esc(a.name) + '</b><i>' + esc(fmtSize(a.sz || 0)) + '</i>' +
          '<button type="button" data-att-del="' + i + '" aria-label="移除附件">×</button>' +
        '</div>';
      }
      if (a.k === 'dir') {
        return '<div class="wb-att wb-att-dir" title="' + esc('📁 ' + a.name + ' · ' + a.files.length + ' 个文件 · ' + fmtSize(a.sz) + ' · 发送时文本 / 代码文件内容会拼进提示词') + '">' +
          '<span>📁</span>' +
          '<b>' + esc(a.name) + '</b><i>' + a.files.length + ' 个文件</i>' +
          '<button type="button" data-att-del="' + i + '" aria-label="移除附件">×</button>' +
        '</div>';
      }
      return '<div class="wb-att" title="' + esc(a.name + ' · ' + fmtSize(a.sz) + ' · 发送时内容会一起交给模型') + '">' +
        '<span>📄</span>' +
        '<b>' + esc(a.name) + '</b><i>' + esc(fmtSize(a.sz)) + '</i>' +
        '<button type="button" data-att-del="' + i + '" aria-label="移除附件">×</button>' +
      '</div>';
    }).join('');
    scheduleCtxMeter(80);
  }

  /* ---------------- 图片大图 ---------------- */
  function openImg(src, alt, w, h) {
    if (!els || !els.imgView || !src) return;
    const im = $('img', els.imgView);
    const name = alt || '图片';
    if (im) {
      im.alt = name;
      im.onload = function () {
        if (!els || !els.imgCap) return;
        if (!(w && h) && im.naturalWidth) {
          els.imgCap.textContent = name + ' · ' + im.naturalWidth + '×' + im.naturalHeight + ' · 点击任意处或按 Esc 关闭';
        }
      };
      im.src = src;
    }
    if (els.imgCap) els.imgCap.textContent = name + (w && h ? ' · ' + w + '×' + h : '') + ' · 点击任意处或按 Esc 关闭';
    els.imgView.hidden = false;
    void els.imgView.offsetWidth;
    els.imgView.classList.add('open');
  }
  function closeImg() {
    if (!els || !els.imgView || els.imgView.hidden) return;
    els.imgView.classList.remove('open');
    setTimeout(() => { if (!els.imgView.classList.contains('open')) els.imgView.hidden = true; }, 200);
  }

  /* ---------------- 角色与状态 ---------------- */
  function syncThinkBtn() {
    if (!els || !els.thinkBtn) return;
    const api = window.LLM ? LLM.api(curId) : { think: true, effort: 'high' };
    const on = api.think !== false;
    const lv = (window.LLM && LLM.EFFORT_LABEL && LLM.EFFORT_LABEL[api.effort]) || '高';
    els.thinkBtn.textContent = (on ? '思考 ' + lv : '思考 关') + ' ▾';
    els.thinkBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    els.thinkBtn.classList.toggle('off', !on);
    els.thinkBtn.title = getChar(curId).name + ' 的思考设置 · 点一下选 关 / 低 / 高 / 最高（按当前服务商自动映射成 reasoning_effort / thinking_budget / enable_thinking 等参数）';
    if (els.thinkNote && window.LLM && LLM.effortNote) {
      try { els.thinkNote.innerHTML = '当前接口：' + LLM.effortNote(LLM.api(curId)); } catch (e) {}
    }
    if (els.thinkPop) {
      const cur = on ? api.effort : 'off';
      els.thinkPop.querySelectorAll('[data-effort]').forEach((b) => {
        const onB = b.dataset.effort === cur;
        b.classList.toggle('on', onB);
        b.setAttribute('aria-checked', onB ? 'true' : 'false');
      });
    }
  }
  function closeThinkPop() {
    if (!els || !els.thinkPop || els.thinkPop.hidden) return;
    els.thinkPop.hidden = true;
    if (els.thinkBtn) els.thinkBtn.setAttribute('aria-expanded', 'false');
  }
  function toggleThinkPop() {
    if (!els || !els.thinkPop) return;
    if (!els.thinkPop.hidden) { closeThinkPop(); return; }
    closePackMenu();
    closePickMenu();
    syncThinkBtn();
    els.thinkPop.hidden = false;
    if (els.thinkBtn) els.thinkBtn.setAttribute('aria-expanded', 'true');
  }
  function setThinkChoice(v) {
    if (busy && curId === busyCharId) { toast('等 TA 回完这一条再改它的思考设置'); closeThinkPop(); return; }
    if (!window.LLM) return;
    const c = getChar(curId);
    closeThinkPop();
    if (v === 'off') {
      LLM.set(curId, { think: false });
      toast(c.name + '：思考已关 · 下一条起生效');
    } else {
      if (['low', 'high', 'max'].indexOf(v) < 0) return;
      LLM.set(curId, { think: true, effort: v });
      toast(c.name + '：思考强度 ' + (LLM.EFFORT_LABEL[v] || v) + '（' + v + '）· 下一条起生效');
    }
  }

  function syncWho() {
    if (!els) return;
    const c = getChar(curId);
    const cvNow = curConv();
    const grpOn = groupOn(cvNow);
    const api = window.LLM ? LLM.api(c.id) : { model: '', think: true, effort: 'high', vision: false };
    els.avatar.src = art(c.id);
    els.avatar.alt = c.name;
    els.name.textContent = c.name + ' · ' + c.cn;
    const liveMode = !!(window.LLM && LLM.configured(c.id));
    const effLv = (window.LLM && LLM.EFFORT_LABEL && LLM.EFFORT_LABEL[api.effort]) || '高';
    const thinkTxt = api.think !== false ? (' · 思考' + effLv) : ' · 不思考';
    els.status.textContent = (liveMode
      ? ('已接通 · ' + api.model + (api.vision ? ' · 可看图' : '') + thinkTxt)
      : '离线人格 · 点「⚙ 接口设置」给 ' + c.name + ' 接上它自己的 API')
      + (grpOn ? ' · 群聊 ' + cvNow.pack.chars.length + ' 位都会回复' : '')
      + (busy ? (curId === busyCharId ? ' · 正在干活…' : ' · ' + getChar(busyCharId || curId).name + ' 正在干活…') : '');
    els.status.classList.toggle('live', !!liveMode);
    els.status.classList.toggle('busy', busy);
    if (els.waitName) els.waitName.textContent = c.name;
    if (els.enterMind) els.enterMind.dataset.id = c.id;
    if (els.input) els.input.placeholder = grpOn
      ? '给『' + cvNow.pack.name + '』的 ' + cvNow.pack.chars.length + ' 位派活…（发一句大家都会看到并依次回复 · @ 某人让 TA 打头阵）'
      : '给 ' + c.name + ' 派活…（' + ((window.Settings && Settings.sendKeyName) ? Settings.sendKeyName() : 'Enter') + ' 发送 · @ 指名同事 / 文件 / 文件夹）';
    if (els.modelName) els.modelName.textContent = liveMode ? (api.model || '已接通') : '离线人格';
    if (els.modelPick) {
      els.modelPick.classList.toggle('live', !!liveMode);
      els.modelPick.title = liveMode
        ? c.name + ' 已接通 ' + api.model + ' · 思考：' + (api.think !== false ? ('开 · ' + api.effort) : '关') + ' · 点一下改接口 / 思考强度 / 支持图片'
        : c.name + ' 还没接 API（离线人格）· 点一下配置它自己的接口';
    }
    syncThinkBtn();
    document.title = c.name + ' · AI 工作台';
  }

  function renderRoster() {
    if (!els) return;
    const th = curConv().thread;
    const pk = packOf(curConv());
    els.roster.innerHTML = CHARS.map((c) => {
      const cnt = th.filter((m) => m.r === 'a' && m.id === c.id).length;
      const liveMode = !!(window.LLM && LLM.configured(c.id));
      const inPack = !!(pk && pk.chars.indexOf(c.id) >= 0);
      return '<button class="wb-ava' + (c.id === curId ? ' on' : '') + (liveMode ? ' api' : '') + (inPack ? ' inpack' : '') + '" type="button" data-id="' + c.id + '" title="' + esc(c.name + ' · ' + c.cn + (liveMode ? ' · 已接自己的 API' : ' · 离线人格') + (inPack ? ' · 在卡包里' : '')) + '"' + '>' +
        '<span class="wb-ava-pic"><img src="' + art(c.id) + '" alt="" draggable="false"></span>' +
        '<span class="wb-ava-name">' + esc(c.name) + '</span>' +
        (cnt ? '<i>' + cnt + '</i>' : '') + '</button>';
    }).join('');
    els.newChat.disabled = busy;
    rosterReveal();
  }

  /* 0.23.1：头像条在侧栏打开 / 窄窗口下会被挤窄 —— 横向可滚（滚轮转换 + 细滚动条），选中的同事自动滚进可见区 */
  function rosterReveal() {
    if (!els || !els.roster) return;
    const b = els.roster.querySelector('.wb-ava.on');
    if (!b) return;
    const r = b.getBoundingClientRect();
    const cr = els.roster.getBoundingClientRect();
    if (!cr.width) return;
    if (r.left < cr.left + 2) els.roster.scrollLeft -= (cr.left - r.left + 8);
    else if (r.right > cr.right - 2) els.roster.scrollLeft += (r.right - cr.right + 8);
  }

  function setBusy(b) {
    busy = !!b;
    if (!els) return;
    /* 0.23：干活期间不再锁死整个界面 —— 值班同事随便点、可以接着打字（发送会排队），只禁用会搞乱上下文的「新建对话」 */
    els.send.disabled = false;
    if (els.stop) els.stop.hidden = !busy;
    /* 0.34：干活时提示改成「插话 / 排队」，让用户知道能中途说话 */
    if (els.kbd) {
      const sk = (window.Settings && Settings.sendKeyName) ? Settings.sendKeyName() : 'Enter';
      els.kbd.textContent = busy ? (sk + ' 插话（立刻生效）· Alt+' + sk + ' 排队') : (sk + ' 发送 · Shift+Enter 换行');
    }
    els.input.disabled = false;
    els.newChat.disabled = busy;
    if (els.thinkBtn) els.thinkBtn.disabled = false;
    els.roster.classList.remove('locked');
    els.roster.querySelectorAll('.wb-ava').forEach((btn) => { btn.disabled = false; });
    updateJump();
    syncWho();
  }

  function selectChar(id) {
    if (!has(id)) return;
    stopMic(true);
    closeAt();
    curId = id;
    db.last = id;
    save();
    if (!busy) queuedMsg = null; /* 换人后旧排队作废（忙碌时保留，等这轮完再发） */
    renderRoster();
    renderChat();
    syncWho();
    if (window.DeckUI) { try { DeckUI.focus(id); } catch (e) {} }
    if (window.PluginHost) { try { PluginHost.emit('conv/switch', { charId: curId, convId: db.cur }); } catch (e) {} }
  }

  /* ---------------- 新建 / 切换 / 删除对话 ---------------- */
  function newConversation() {
    if (!els) return;
    if (busy) { toast('等 TA 把这一条回完再开新对话'); return; }
    const cv = curConv();
    if (cv && !cv.thread.length) {
      toast('已经在新的对话里了');
      try { els.input.focus({ preventScroll: true }); } catch (e) {}
      return;
    }
    stopMic(true);
    closeAt();
    const nc = blankConv();
    db.convs.push(nc);
    db.cur = nc.id;
    save();
    renderConvs();
    renderChat();
    renderRoster();
    syncWho();
    try { els.input.focus({ preventScroll: true }); } catch (e) {}
    toast('已新建对话 · 上一段留在「最近对话」里，随时能切回去');
  }

  function switchConv(id) {
    if (!els) return;
    if (busy) { toast('等 TA 回完这一条再切换对话'); return; }
    if (id === db.cur) return;
    const cv = db.convs.find((c) => c.id === id);
    if (!cv) return;
    stopMic(true);
    closeAt();
    db.cur = id;
    save();
    renderConvs();
    renderChat();
    renderRoster();
    syncWho();
    try { els.input.focus({ preventScroll: true }); } catch (e) {}
    if (window.PluginHost) { try { PluginHost.emit('conv/switch', { charId: curId, convId: db.cur }); } catch (e) {} }
  }

  function deleteConv(id) {
    if (!els) return;
    if (busy) { toast('等 TA 回完这一条再删'); return; }
    const i = db.convs.findIndex((c) => c.id === id);
    if (i < 0) return;
    stopMic(true);
    closeAt();
    const del = db.convs[i];
    db.convs.splice(i, 1);
    if (!db.convs.length) db.convs.push(blankConv());
    if (db.cur === id) {
      const latest = db.convs.slice().sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))[0];
      db.cur = latest.id;
    }
    save();
    renderConvs();
    renderChat();
    renderRoster();
    syncWho();
    toast(del.thread.length ? '已删除这段对话' : '已移除空对话');
  }

  /* ---------------- 对话渲染 ---------------- */
  function welcome(c) {
    const mindOk = window.Mind && Mind.IDS.indexOf(c.id) >= 0;
    if (window.I18n && typeof I18n.welcome === 'function') { var _w = I18n.welcome(c.name, mindOk); if (_w) return _w; }
    return '我是 ' + c.name + '。把活交给我吧——接上 API 后我不只聊天，还会真的动手：读写工作区文件、改代码、跑命令、查网页、做计算。\n' +
      '点右上角「🗂 工作区」可以看 AI 写的文件、下载，或启动本地桥接直接操作你电脑上的项目文件夹。\n' +
      '输入 @ 可以指名某位同事接话（这一句就由 TA 来回），也能引用文件或文件夹；不想打字就点麦克风说。' +
      '同一段对话是共享记忆；想另起一段就点「＋ 新建对话」——之前那段会留在左边对话列表里随时切回。' +
      '如果是用卡包开的对话，把卡包里的卡拖到回复或输入框上，就能让下一位同事接力继续。' +
      (mindOk ? '等我干活的时候，你也可以去我的脑子里逛逛。' : '');
  }

  function buildUserBubble(b, m) {
    if (m.hand && has(m.hand.from) && has(m.hand.to)) {
      const h = document.createElement('div');
      h.className = 'msg-hand';
      h.innerHTML =
        '<span class="mh-ava"><img alt="" draggable="false"></span>' +
        '<i>⟶</i>' +
        '<span class="mh-ava"><img alt="" draggable="false"></span>' +
        '<b></b>';
      const imgs = h.querySelectorAll('img');
      imgs[0].src = art(m.hand.from); imgs[0].alt = nameOf(m.hand.from);
      imgs[1].src = art(m.hand.to); imgs[1].alt = nameOf(m.hand.to);
      $('b', h).textContent = '接力 · ' + nameOf(m.hand.from) + ' → ' + nameOf(m.hand.to);
      b.appendChild(h);
    }
    if (m.att && m.att.length) {
      const wrap = document.createElement('div');
      wrap.className = 'msg-atts';
      m.att.forEach((a) => {
        if (a.k === 'img') {
          if (a.data) {
            const im = document.createElement('img');
            im.className = 'msg-img';
            im.src = a.data;
            im.alt = a.name || '图片';
            im.title = (a.name || '图片') + ' · 点击看大图';
            im.draggable = false;
            wrap.appendChild(im);
          } else {
            const sp = document.createElement('span');
            sp.className = 'att-chip gone';
            sp.textContent = '🖼 ' + (a.name || '图片') + '（已清理以省空间）';
            wrap.appendChild(sp);
          }
        } else if (a.k === 'dir') {
          const det = document.createElement('details');
          det.className = 'att-file att-dir';
          det.innerHTML = '<summary>📁 <span></span><i></i></summary><pre></pre>';
          $('span', det).textContent = a.name || '文件夹';
          $('i', det).textContent = a.files.length + ' 个文件 · ' + fmtSize(a.sz || 0);
          let pre = '';
          a.files.forEach((f) => {
            pre += '── ' + (f.name || '') + ' ──\n' + String(f.data || '').slice(0, 1200) + '\n\n';
          });
          $('pre', det).textContent = pre.trim() || '（空文件夹）';
          wrap.appendChild(det);
        } else if (a.k === 'file') {
          const sp = document.createElement('span');
          sp.className = 'att-chip att-ref';
          sp.textContent = '📎 ' + (a.name || '文件') + (a.sz ? ' · ' + fmtSize(a.sz) : '') + (a.path ? ' · ' + a.path : '');
          sp.dataset.attPath = a.path || '';
          sp.title = '已保存在工作区：' + (a.path || '') + '（点击预览 / 下载；AI 会用工具读取它）';
          wrap.appendChild(sp);
        } else {
          const det = document.createElement('details');
          det.className = 'att-file';
          det.innerHTML = '<summary>📄 <span></span><i></i></summary><pre></pre>';
          $('span', det).textContent = a.name || '文本';
          $('i', det).textContent = fmtSize(a.sz || (a.data || '').length);
          $('pre', det).textContent = String(a.data || '').slice(0, 4000);
          wrap.appendChild(det);
        }
      });
      b.appendChild(wrap);
    }
    if (m.t) {
      const tx = document.createElement('span');
      tx.className = 'msg-utext';
      tx.textContent = m.t;
      b.appendChild(tx);
    }
  }

  const TOOL_ICO = {
    list_dir: '📁', read_file: '📄', write_file: '✍', edit_file: '✏', delete_file: '🗑', move_file: '↪',
    search_files: '🔎', run_command: '▶', web_fetch: '🌐', web_search: '🔍', run_js: '⚡', update_todos: '☑',
    check_page: '🖥', run_node: '🟩', run_python: '🐍', job: '⏱', browser: '🧭', snapshot_diff: '🧾',
    memory: '🧠', read_pdf: '📕', clipboard: '📋', screen_shot: '📸',
    snapshot_workspace: '📦', list_snapshots: '🗂', rollback_snapshot: '↩', dispatch_subagent: '🤖'
  };
  /* 0.28：哪些工具的结果算「本轮产物」（答复下方自动汇总成可点开的卡片条） */
  const ARTIFACT_TOOLS = { write_file: true, edit_file: true, browser: true, screen_shot: true };
  function fileIco(p) {
    const e = String(p || '').toLowerCase().split('.').pop();
    if (e === 'html' || e === 'htm') return '🌐';
    if (e === 'png' || e === 'jpg' || e === 'jpeg' || e === 'gif' || e === 'webp' || e === 'svg' || e === 'bmp') return '🖼';
    if (e === 'md' || e === 'txt') return '📝';
    if (e === 'js' || e === 'mjs' || e === 'css' || e === 'py' || e === 'json') return '📄';
    if (e === 'pdf') return '📕';
    if (e === 'zip') return '🗜';
    return '📦';
  }
  function paintFilesInto(box, blocks, running) {
    if (!box) return;
    if (running) { box.hidden = true; return; }
    const list = [];
    const seen = Object.create(null);
    const arr = Array.isArray(blocks) ? blocks : [];
    for (let i = arr.length - 1; i >= 0; i--) {
      const b = arr[i];
      if (!b || b.k !== 'tool' || b.state === 'run' || b.ok !== true || !b.path) continue;
      if (!ARTIFACT_TOOLS[b.name]) continue;
      const pth = String(b.path);
      if (seen[pth]) continue;
      seen[pth] = 1;
      list.unshift({ path: pth, name: b.name });
    }
    if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
    let html = '<div class="mf-head"><b>📦 本轮产物</b><span>' + list.length + ' 个 · 点一下在右侧打开</span></div><div class="mf-list">';
    list.forEach((f) => {
      const parts = f.path.split('/');
      const base = parts.pop();
      const dir = parts.join('/');
      const can = !!(window.Preview && Preview.canPreview && Preview.canPreview(f.path));
      const act = can ? (Preview.isHtmlPath(f.path) ? '在右侧运行 ' : '在右侧预览 ') : '下载 ';
      html += '<div class="mf-item">' +
        '<button type="button" class="mf-open" data-ag-open="' + esc(f.path) + '" title="' + esc(act + f.path) + '">' +
          '<span class="mf-ico">' + fileIco(f.path) + '</span>' +
          '<span class="mf-txt"><b>' + esc(base) + '</b>' + (dir ? '<i>' + esc(dir) + '/</i>' : '') + '</span>' +
        '</button>' +
        '<button type="button" class="mf-dl" data-ag-dl="' + esc(f.path) + '" title="下载 ' + esc(base) + '">⬇</button>' +
      '</div>';
    });
    html += '</div>';
    box.innerHTML = html;
    box.hidden = false;
  }
  function fmtMs(ms) {
    ms = Math.max(0, Number(ms) || 0);
    return ms >= 1000 ? (ms / 1000).toFixed(1) + 's' : Math.round(ms) + 'ms';
  }
  function toolArgPreview(b) {
    try {
      const o = JSON.parse(b.a || '{}');
      const v = o.path || o.command || o.url || o.query || o.pattern || o.from || (o.todos ? (o.todos.length + ' 项待办') : '');
      if (v != null && v !== '') {
        const str = String(v).replace(/\s+/g, ' ');
        return str.length > 54 ? str.slice(0, 54) + '…' : str;
      }
    } catch (e) {}
    const raw = String(b.a || '').replace(/\s+/g, ' ');
    return raw.length > 54 ? raw.slice(0, 54) + '…' : raw;
  }
  function prettyArgs(a) {
    try { return JSON.stringify(JSON.parse(a || '{}'), null, 2); } catch (e) { return String(a || ''); }
  }
  function replyTags(entry) {
    /* 0.23.1：老存档没有 toolsUsed 标记，但有工具卡也说明是 Agent 跑的 */
    const usedTools = !!(entry && (entry.toolsUsed || (Array.isArray(entry.blocks) && entry.blocks.some((b) => b && b.k === 'tool'))));
    let tag = entry.off
      ? '<span class="msg-tag">离线人格模拟</span>'
      : (usedTools ? '<span class="msg-tag live">API · Agent</span>' : '<span class="msg-tag live">API 回复</span>');
    if (entry.stop) tag += '<span class="msg-tag">已停止</span>';
    if (entry.steerCut) tag += '<span class="msg-tag">⚡ 插话打断</span>';
    if (entry.fallback) tag += '<span class="msg-tag">已降级 · ' + esc(entry.fallback.name || entry.fallback.to) + ' 接口</span>';
    if (entry.interrupted) tag += '<span class="msg-tag warn">上次中断</span>';
    if (entry.limit || entry.interrupted) {
      /* 0.14：步数用完单独标「步数上限」（不是模型输出被截断），给一键「继续」；0.17：中断也能续跑 */
      if (entry.limit) tag += '<span class="msg-tag warn">步数上限</span>';
      tag += '<button type="button" class="msg-continue" data-ag-continue="1" title="从停下的地方接着调用工具（会发送「继续」）">▶ 继续</button>';
    }
    if (entry.trunc) {
      tag += '<span class="msg-tag warn" title="模型这一条的回复碰到输出长度上限（finish_reason=length）；一般已自动接着写，还是断在半路就点「▶ 继续写」">输出被截断</span>';
      if (!entry.running) tag += '<button type="button" class="msg-continue" data-ag-continue="1" title="让 AI 从被截断的地方接着写（会发送「继续」）">▶ 继续写</button>';
    }
    /* 0.23：把「这一轮到底做完没有」写在明面上（完成后亮绿色完成牌 + 步数） */
    if (!entry.off && usedTools && !entry.stop && !entry.steerCut && !entry.err && !entry.limit && !entry.interrupted && !entry.trunc && !entry.running) {
      tag += '<span class="msg-tag done">✓ 本轮完成' + (entry.steps ? ' · ' + entry.steps + ' 步' : '') + (entry.secs ? ' · ' + entry.secs + 's' : '') + '</span>';
    } else if (entry.running) {
      tag += '<span class="msg-tag live">⏳ 进行中</span>';
    }
    /* 0.32：本轮预估费用（可在 设置 → 对话 关闭显示） */
    try {
      const showCost = !window.Settings || !Settings.get || !Settings.get().chat || Settings.get().chat.showCost !== false;
      if (showCost && entry.cost && window.WBCost && isFinite(Number(entry.cost.total))) {
        const c = entry.cost;
        tag += '<span class="msg-cost" title="' + esc(WBCost.tooltip(c)) + '">💰 ≈ ' + esc(WBCost.fmtMoney(c.total)) + (c.exact ? '' : '（粗估）') + '</span>';
      }
    } catch (eCost) {}
    return tag;
  }
  function makeToolEl() {
    const d = document.createElement('details');
    d.className = 'ag-tool';
    d.innerHTML =
      '<summary><span class="ag-ico"></span><b class="ag-name"></b><span class="ag-arg"></span><span class="ag-state"></span></summary>' +
      '<div class="ag-tool-body">' +
        '<div class="ag-sec"><span>参数</span><pre class="ag-args"></pre></div>' +
        '<div class="ag-sec"><span>结果</span><pre class="ag-res"></pre></div>' +
        '<div class="ag-tool-foot"></div>' +
      '</div>';
    return d;
  }
  function paintTool(el, b) {
    const st = b.state || (b.ok ? 'ok' : 'err');
    const sig = [st, b.sum || '', b.res || '', b.a || '', b.ms || 0, b.path || ''].join('\u0001');
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    el.dataset.state = st;
    const q = (sel) => el.querySelector(sel);
    q('.ag-ico').textContent = TOOL_ICO[b.name] || '🔧';
    q('.ag-name').textContent = b.name || 'tool';
    q('.ag-arg').textContent = toolArgPreview(b);
    q('.ag-state').textContent = st === 'run' ? '执行中…' : ((b.ok ? '✓ ' : '✗ ') + fmtMs(b.ms));
    el.title = (b.name || '') + (b.sum ? ' · ' + b.sum : '') + ' · 点击展开参数与结果';
    q('.ag-args').textContent = prettyArgs(b.a);
    q('.ag-res').textContent = st === 'run' ? '（执行中…）' : (String(b.res || '') || '（无输出）');
    const foot = q('.ag-tool-foot');
    if (b.path && st !== 'run') {
      foot.innerHTML = '';
      if (window.Preview && Preview.canPreview(b.path)) {
        const ob = document.createElement('button');
        ob.type = 'button'; ob.className = 'ag-open'; ob.dataset.agOpen = String(b.path);
        const isHtml = Preview.isHtmlPath(b.path);
        ob.textContent = isHtml ? '▶ 运行' : '▭ 预览';
        ob.title = (isHtml ? '在右侧栏直接运行这个网页' : '在右侧栏预览这个文件') + ' · ' + b.path;
        foot.appendChild(ob);
      }
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'ag-dl'; btn.dataset.agDl = String(b.path);
      btn.textContent = '⬇ 下载 ' + String(b.path).split('/').pop();
      btn.title = '下载 ' + b.path;
      foot.appendChild(btn);
    } else if (st !== 'run') {
      foot.textContent = b.sum ? String(b.sum) : '';
    } else {
      foot.textContent = '正在执行…';
    }
    const errAuto = !window.Settings || Settings.isAutoOpenErr();
    if (st === 'err' && errAuto && el.dataset.autoOpen !== '1') { el.dataset.autoOpen = '1'; el.open = true; }
  }
  function paintTodos(el, b) {
    const items = Array.isArray(b.items) ? b.items : [];
    const sig = items.map((x) => (x.status || '') + '|' + (x.text || '')).join('\n');
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    const done = items.filter((x) => x.status === 'done').length;
    el.innerHTML = '<div class="ag-todos-h"><span>☑ 任务清单</span><i>' + done + '/' + items.length + '</i></div><ul>' +
      items.map((x) => '<li class="' + esc(x.status || 'pending') + '"><i>' + (x.status === 'done' ? '☑' : (x.status === 'in_progress' ? '◐' : '◻')) + '</i><span>' + esc(x.text) + '</span></li>').join('') + '</ul>';
  }

  function buildMsg(m) {
    const row = document.createElement('div');
    if (m.r === 'u') {
      row.className = 'msg u' + (m.hand ? ' handoff' : '');
      row._msg = m;
      const b = document.createElement('div');
      b.className = 'msg-bubble';
      buildUserBubble(b, m);
      row.appendChild(b);
      const uacts = document.createElement('div');
      uacts.className = 'msg-acts msg-acts-u';
      uacts.innerHTML = '<button type="button" class="msg-act" data-msg-copy="1" title="复制这句话">⧉ 复制</button>' +
        '<button type="button" class="msg-act" data-msg-edit="1" title="把这条放回输入框，删掉它和之后的回复，改完再发送">✎ 编辑重发</button>';
      row.appendChild(uacts);
      return { row: row };
    }
    const id = has(m.id) ? m.id : curId;
    row.className = 'msg a';
    row.dataset.id = id;
    row._msg = m;
    row.innerHTML =
      '<img class="msg-ava" alt="" draggable="false">' +
      '<div class="msg-col">' +
        '<details class="msg-think" hidden>' +
          '<summary><span>思考过程</span><i class="th-state"></i></summary>' +
          '<div class="msg-think-body"></div>' +
        '</details>' +
        '<div class="msg-bubble">' +
          '<div class="msg-err" hidden><b></b><span></span></div>' +
          '<div class="msg-flow" hidden></div>' +
          '<span class="msg-text"></span>' +
        '</div>' +
        '<div class="msg-files" hidden></div>' +
        '<span class="msg-meta"></span>' +
      '</div>';
    const img = $('.msg-ava', row);
    img.src = art(id);
    img.alt = nameOf(id);
    const text = $('.msg-text', row);
    const meta = $('.msg-meta', row);
    const bubble = $('.msg-bubble', row);
    const flow = $('.msg-flow', row);
    const errBox = $('.msg-err', row);
    const errHead = $('.msg-err b', row);
    const errText = $('.msg-err span', row);
    const filesBox = $('.msg-files', row);
    function paintFiles() { try { paintFilesInto(filesBox, m.blocks, !!m.running); } catch (e) {} }
    const paintErr = (msg, fb) => {
      if (!msg) { errBox.hidden = true; return; }
      errHead.textContent = fb ? '⚠ 接口没接通' : '⚠ 回复中断';
      errText.textContent = String(msg) + (fb ? ' · 以下先用离线人格回复（不计入模型上下文）' : '');
      errBox.hidden = false;
    };
    if (m.err) paintErr(m.err, !!m.fb);
    const think = $('.msg-think', row);
    const thinkBody = $('.msg-think-body', row);
    const thinkState = $('.th-state', row);
    text.textContent = m.t || '';
    $('summary', think).addEventListener('click', () => { row.dataset.thinkManual = '1'; });
    const showThink = window.LLM ? LLM.api(id).think !== false : true;
    if (showThink && m.rs) {
      think.hidden = false;
      thinkBody.textContent = m.rs;
      thinkState.textContent = m.rs.length + ' 字 · 点击展开';
    }
    const nameTag = '<b class="msg-who">' + esc(nameOf(id)) + '</b>';
    if (m.off) meta.innerHTML = nameTag + '<span class="msg-tag">离线人格模拟</span>';
    else meta.innerHTML = nameTag + replyTags(m);
    if (!m.noActs) {
      const acts = document.createElement('div');
      acts.className = 'msg-acts';
      acts.innerHTML = '<button type="button" class="msg-act" data-msg-copy="1" title="复制这条回复">⧉ 复制</button>' +
        '<button type="button" class="msg-act" data-msg-tts="1" title="朗读这条回复（再点停止）">🔊 朗读</button>' +
        '<button type="button" class="msg-act" data-msg-regen="1" title="删掉这条回复并让 TA 重新回答">↻ 重新生成</button>';
      meta.insertAdjacentElement('afterend', acts);
    }

    /* 块渲染：text（Markdown）/ tool（执行卡片）/ todos（任务清单） */
    const blockEls = [];
    let paintTimer = 0, lastPaint = 0;
    function paintBlock(el, b) {
      if (!b) return;
      if (b.k === 'tool') paintTool(el, b);
      else if (b.k === 'todos') paintTodos(el, b);
      else {
        /* 0.23：文本块没变就不重复渲染 Markdown（流式时只重绘正在长的那一块） */
        const tt = b.t || '';
        if (el._lastT === tt) return;
        el._lastT = tt;
        el.innerHTML = window.MD ? MD.render(tt) : esc(tt);
      }
    }
    function renderBlocks() {
      if (paintTimer) { clearTimeout(paintTimer); paintTimer = 0; }
      lastPaint = Date.now();
      const blocks = Array.isArray(m.blocks) ? m.blocks : [];
      if (!blocks.length) {
        flow.hidden = true; bubble.classList.remove('has-flow');
        while (blockEls.length) { const e = blockEls.pop(); if (e && e.parentNode) e.parentNode.removeChild(e); }
        paintFiles();
        return;
      }
      flow.hidden = false; bubble.classList.add('has-flow');
      while (blockEls.length > blocks.length) { const e = blockEls.pop(); if (e && e.parentNode) e.parentNode.removeChild(e); }
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i] || {};
        const kind = b.k === 'tool' ? 'tool' : (b.k === 'todos' ? 'todos' : 'text');
        let el = blockEls[i];
        if (!el || el.dataset.k !== kind) {
          if (el && el.parentNode) el.parentNode.removeChild(el);
          el = kind === 'tool' ? makeToolEl() : document.createElement('div');
          el.dataset.k = kind;
          el.className = kind === 'tool' ? 'ag-tool' : (kind === 'todos' ? 'ag-todos' : 'ag-text msg-text md');
          flow.appendChild(el);
          blockEls[i] = el;
        }
        paintBlock(el, b);
      }
      paintFiles();
    }
    function syncBlocks(kind) {
      if (kind === 'text') {
        /* 0.23：流式文本 70ms → 160ms 合并一次，避免每来几个字就把整段 Markdown 重排一遍 */
        const wait = 160 - (Date.now() - lastPaint);
        if (wait > 0) {
          if (!paintTimer) paintTimer = setTimeout(function () { paintTimer = 0; renderBlocks(); }, wait);
          return;
        }
      }
      if (paintTimer) { clearTimeout(paintTimer); paintTimer = 0; }
      renderBlocks();
    }
    const initBlocks = Array.isArray(m.blocks) ? m.blocks : [];
    if (initBlocks.length) renderBlocks();
    else if (m.t) {
      if (window.MD) { text.classList.add('md'); text.innerHTML = MD.render(m.t); }
    }
    return { row: row, bubble: bubble, text: text, meta: meta, think: think, thinkBody: thinkBody, thinkState: thinkState, thinkId: id, errBox: errBox, paintErr: paintErr, flow: flow, syncBlocks: syncBlocks, paintFiles: paintFiles };
  }

  function appendMsg(m) {
    const o = buildMsg(m);
    els.log.appendChild(o.row);
    if (m && typeof m === 'object' && m.r !== 'u') views.set(m, o);
    scrollBottom();
    return o;
  }

  function renderChat() {
    if (!els) return;
    const cv = curConv();
    const c = getChar(curId);
    els.log.innerHTML = '';
    views = new Map();
    if (!cv.thread.length) {
      const w = appendMsg({ r: 'a', id: curId, t: welcome(c), noActs: true });
      if (w.meta) w.meta.innerHTML = '<b class="msg-who">' + esc(c.name) + '</b><span class="msg-tag ghost">开场白</span>';
    } else {
      cv.thread.forEach((m) => appendMsg(m));
    }
    renderPack();
    scrollBottom(true);
    scheduleCtxMeter(60);
  }

  /* 把当前对话的共享线程转成给某位角色看的上下文：自己的话 = assistant，别的同事的话 = user + 署名；
     助手消息里的工具调用（blocks）以「assistant tool_calls + tool 结果」回放，后续追问时模型知道自己动过什么 */
  function buildContext(c) {
    const cv = curConv();
    const vision = !!(window.LLM && LLM.vision && LLM.vision(c.id));
    /* 0.27：按上下文窗口（8K–1M）缩放：窗口越大带的历史越多、每条截得越宽；窗口越小越省 token、越早压缩 */
    const ctxWin = window.CtxWin ? CtxWin.current() : 131072;
    const ctxScale = Math.max(0.22, Math.min(8, ctxWin / 131072));
    const cut = (s, lim) => {
      s = String(s || '');
      lim = Math.max(220, Math.round((lim || 3000) * ctxScale));
      return s.length > lim ? s.slice(0, lim) + '…' : s;
    };
    const entries = [];
    const push = (role, text, imgs) => {
      if (!text && !(imgs && imgs.length)) return;
      const last = entries[entries.length - 1];
      if (last && last.role === role && last.text !== undefined) {
        if (text) last.text += (last.text ? '\n\n' : '') + text;
        if (imgs && imgs.length) last.imgs = (last.imgs || []).concat(imgs);
      } else {
        entries.push({ role: role, text: text || '', imgs: imgs && imgs.length ? imgs.slice() : [] });
      }
    };
    /* 离线占位 / 失败兜底不进入模型上下文（0.12 修）：否则接通 API 后，模型会把自己以前的
       「接口没接通：HTTP 401…」「离线人格回复」当成真发生过的话 / 现状，误以为自己还在离线，甚至复述旧报错 */
    const usable = cv.thread.filter((m) => {
      if (!m) return false;
      if (m.r !== 'a') return true;
      if (m.off) return false;
      if (m.err && !m.t && !(m.blocks && m.blocks.length)) return false;
      return !/（接口没接通：/.test(String(m.t || ''));
    });
    let replayTools = 0;
    let ctxN = 24;
    try { if (window.Settings) ctxN = Math.max(6, Math.min(60, Number(Settings.get().chat.ctxN) || 24)); } catch (e) {}
    const ctxNBase = ctxN;
    const ctxNFactor = Math.max(0.3, Math.min(8, ctxScale));
    ctxN = Math.max(3, Math.min(240, Math.round(ctxNBase * ctxNFactor)));
    const replayMax = Math.max(6, Math.min(180, Math.round(28 * Math.max(0.35, ctxScale))));
    /* 0.17：超出窗口的更早消息不再直接丢掉，而是压成一条要点摘要（有字数预算，不用额外 token 调模型） */
    function compactOlder(list) {
      const budget = Math.max(400, Math.round(1500 * ctxScale));
      const lines = [];
      let used = 0;
      for (let i = list.length - 1; i >= 0; i--) {
        const mm = list[i];
        if (!mm) continue;
        let line = '';
        if (mm.r === 'u') {
          const raw = String(mm.t || '').replace(/\s+/g, ' ').trim();
          const atts = (mm.att || []).map((a) => a.k === 'img' ? '🖼' : (a.name ? '📎' + a.name : '')).join(' ');
          const body = raw.slice(0, 140) + (raw.length > 140 ? '…' : '');
          line = '- 你：' + (body || atts || '（附件）') + (raw && atts ? ' ' + atts : (raw ? '' : ''));
        } else {
          const bTxt = Array.isArray(mm.blocks) ? mm.blocks.filter((b) => b && b.k === 'text' && b.t).map((b) => b.t).join(' ') : '';
          const raw = String(bTxt || mm.t || '').replace(/[#*`>|\-]+/g, ' ').replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();
          line = '- ' + nameOf(mm.id || '') + '：' + (raw.slice(0, 120) + (raw.length > 120 ? '…' : '') || '（略）');
        }
        if (used + line.length + 1 > budget) break;
        lines.unshift(line);
        used += line.length + 1;
      }
      if (!lines.length) return '';
      return '【更早对话摘要（系统自动压缩：共 ' + list.length + ' 条旧消息，原文已省略，以下为要点）】\n' + lines.join('\n');
    }
    const recentList = usable.slice(-ctxN);
    const olderList = usable.slice(0, Math.max(0, usable.length - ctxN));
    if (olderList.length) {
      const sumTxt = compactOlder(olderList);
      if (sumTxt) entries.push({ role: 'user', text: sumTxt, imgs: [] });
    }
    recentList.forEach((m) => {
      if (!m) return;
      if (m.r === 'u') {
        let text = cut(m.t || '');
        if (m.hand && has(m.hand.from) && has(m.hand.to)) {
          text = '【接力：' + nameOf(m.hand.from) + ' 的结果交给 ' + nameOf(m.hand.to) + ' 继续】' + (text ? '\n' + text : '');
        }
        const imgs = [];
        (m.att || []).forEach((a) => {
          if (a.k === 'text') {
            text += '\n\n[附件：' + (a.name || '文本') + ']\n' + cut(a.data || '');
          } else if (a.k === 'dir') {
            let d = '\n\n[文件夹：' + (a.name || '文件夹') + ' · ' + a.files.length + ' 个文件' +
              (a.skipped ? '，另有 ' + a.skipped + ' 个未包含（非文本 / 过大 / 超出数量）' : '') + ']\n';
            a.files.forEach((f) => { d += '--- ' + (f.name || '') + ' ---\n' + cut(f.data || '', 1500) + '\n'; });
            text += cut(d, 16000);
          } else if (a.k === 'img') {
            if (a.data) imgs.push(a);
            else text += '\n[附了一张图片' + (a.name ? '：' + a.name : '') + '（原图已清理以省空间）]';
          } else if (a.k === 'file') {
            /* 0.30：伙伴区拖来的 PDF / Office / 压缩包等，已存到工作区，提示模型用工具去读 */
            const hint = /\.pdf$/i.test(a.name || '') ? 'read_pdf' : (/\.(py)$/i.test(a.name || '') ? 'run_python' : 'run_python / run_node / run_command');
            text += '\n\n[附件：' + (a.name || '文件') + ' 已保存在工作区 ' + (a.path || '') + (a.sz ? '（' + fmtSize(a.sz) + '）' : '') +
              '。它不是文本文件，不能直接看到内容——请用工具读取它（如 ' + hint + '），读完再回答；不要假装看过内容]';
          }
        });
        if (!text && imgs.length) text = '（见附图）';
        push('user', text, imgs);
      } else if (m.id === c.id) {
        const blocks = Array.isArray(m.blocks) ? m.blocks : [];
        const tools = blocks.filter((b) => b && b.k === 'tool' && b.name);
        const texts = blocks.filter((b) => b && b.k === 'text' && b.t).map((b) => cut(b.t, 4000)).join('\n\n');
        const fullText = cut(texts || m.t || '', 4000);
        if (tools.length) {
          const used = [];
          tools.forEach((b, i) => {
            if (replayTools >= replayMax) return;   /* 0.24：16 → 28；0.27：随上下文窗口缩放（6–180） */
            replayTools++;
            let args = {};
            try { const o = JSON.parse(b.a || '{}'); if (o && typeof o === 'object') args = o; } catch (e) {}
            used.push({ tc: { id: String(b.id || ('call_h_' + replayTools + '_' + i)), name: String(b.name), args: args, rawArgs: String(b.a || '{}') }, tb: b });
          });
          if (used.length) {
            entries.push({ role: 'assistant', text: '', imgs: [], tool_calls: used.map((x) => x.tc) });
            used.forEach((x) => {
              entries.push({
                role: 'tool', tool_call_id: x.tc.id, name: x.tc.name,
                content: cut((x.tb.ok === false ? '[失败] ' : '') + String(x.tb.res || x.tb.sum || ''), 1200)
              });
            });
          }
          if (fullText) push('assistant', fullText, null);
        } else if (fullText) {
          push('assistant', fullText, null);
        }
      } else {
        const bTxt = Array.isArray(m.blocks) ? m.blocks.filter((b) => b && b.k === 'text' && b.t).map((b) => b.t).join('\n\n') : '';
        push('user', '[' + nameOf(m.id) + ' 说]\n' + cut(bTxt || m.t), null);
      }
    });
    /* 0.27：最后按窗口估算 token 再兜底裁一次（只从最旧的开始丢，assistant 的 tool_calls 与后续 tool 结果成组丢弃，不会拆散） */
    let kept = entries;
    try {
      if (window.CtxWin) {
        const budgetTok = Math.max(1000, Math.round(ctxWin * 0.65));
        const groups = [];
        entries.forEach((e) => {
          if (e.role === 'tool' && groups.length) groups[groups.length - 1].push(e);
          else groups.push([e]);
        });
        let total = 0;
        groups.forEach((g) => g.forEach((e) => {
          total += e.role === 'tool' ? (4 + CtxWin.estText(e.content || '') + 2) : CtxWin.estMessage({ role: e.role, content: e.text || '', tool_calls: e.tool_calls });
        }));
        let drop = 0;
        while (total > budgetTok && groups.length - drop > 1) {
          groups[drop].forEach((e) => {
            total -= e.role === 'tool' ? (4 + CtxWin.estText(e.content || '') + 2) : CtxWin.estMessage({ role: e.role, content: e.text || '', tool_calls: e.tool_calls });
          });
          drop++;
        }
        if (drop > 0) {
          kept = [];
          for (let gi = drop; gi < groups.length; gi++) groups[gi].forEach((e) => kept.push(e));
        }
      }
    } catch (eTrim) { kept = entries; }
    return kept.map((e) => {
      if (e.role === 'tool') return { role: 'tool', tool_call_id: e.tool_call_id, name: e.name, content: String(e.content || '') };
      let content;
      if (!e.imgs || !e.imgs.length) content = e.text;
      else if (!vision) {
        content = e.text + '\n[用户附了 ' + e.imgs.length + ' 张图片：' + e.imgs.map((a) => a.name || '图片').join('、') +
          '；当前接口未开启「支持图片（视觉模型）」，你看不到图片内容，请直接告诉用户你看不到]';
      } else {
        const parts = [{ type: 'text', text: e.text || '看一下这张图' }];
        e.imgs.forEach((a) => { parts.push({ type: 'image_url', image_url: { url: a.data } }); });
        content = parts;
      }
      const o = { role: e.role, content: content };
      if (e.tool_calls && e.tool_calls.length) o.tool_calls = e.tool_calls;
      return o;
    });
  }

  /* ---------------- 0.27 上下文用量面板 + 窗口调节（8K–1M） ---------------- */
  const CTX_PARTS = [
    { k: 'sys', name: '系统提示词', color: '#6aa7ff' },
    { k: 'tools', name: '工具定义', color: '#3fd0a0' },
    { k: 'msgs', name: '对话消息', color: '#f0a23a' },
    { k: 'toolRes', name: '工具结果', color: '#b48cff' },
    { k: 'draft', name: '输入草稿 / 附件', color: '#ff6fa5' }
  ];
  let ctxMeterTimer = 0;
  function ctxSystemEstimate(c) {
    try {
      if (window.Agent && Agent.buildSystem && window.CtxWin) {
        const bi = (window.Workspace && Workspace.bridgeInfo) ? Workspace.bridgeInfo() : null;
        const cap = {
          tools: !!(window.Workspace && Workspace.toolsEnabled()),
          bridge: !!bi, root: (bi && bi.info && bi.info.root) || '',
          shell: (bi && bi.info && bi.info.shell) || '', os: (bi && bi.info && bi.info.platform) || '',
          platform: (typeof navigator !== 'undefined' ? navigator.platform : '') + '',
          ua: String((typeof navigator !== 'undefined' && navigator.userAgent) || '').replace(/\s+/g, ' ').slice(0, 120),
          files: ''
        };
        return Math.round(CtxWin.estText(Agent.buildSystem(c, cap)));
      }
    } catch (e) {}
    return 0;
  }
  function ctxToolsEstimate() {
    try {
      if (window.Agent && Agent._debug && Agent._debug.allToolSchemas && window.CtxWin) {
        const schemas = Agent._debug.allToolSchemas(!!(window.Workspace && Workspace.toolsEnabled()), {});
        return Math.round(CtxWin.estTools(schemas));
      }
    } catch (e) {}
    return 0;
  }
  function ctxUsage() {
    if (!window.CtxWin) return { win: 131072, sys: 0, tools: 0, msgs: 0, toolRes: 0, draft: 0, used: 0, pct: 0 };
    const win = CtxWin.current();
    const c = getChar(curId);
    const sys = ctxSystemEstimate(c);
    const tools = ctxToolsEstimate();
    let msgs = 0, toolRes = 0;
    try {
      const list = buildContext(c);
      list.forEach((m) => {
        const t = CtxWin.estMessage(m);
        if (m.role === 'tool') toolRes += t; else msgs += t;
      });
    } catch (e) {}
    let draft = 0;
    try {
      if (els && els.input && els.input.value) draft += CtxWin.estText(els.input.value);
      (draftAtts || []).forEach((a) => {
        if (!a) return;
        if (a.k === 'img') draft += 1100;
        else if (a.k === 'dir') draft += 60 + (a.files || []).reduce((n, f) => n + 20 + CtxWin.estText(String(f.data || '').slice(0, 6000)), 0);
        else if (a.k === 'file') draft += 30 + CtxWin.estText(String(a.name || '') + ' ' + String(a.path || ''));
        else draft += 24 + CtxWin.estText(String(a.data || '').slice(0, 6000));
      });
    } catch (e) {}
    const used = sys + tools + msgs + toolRes + draft;
    const pct = win > 0 ? (used / win) * 100 : 0;
    return { win: win, sys: sys, tools: tools, msgs: msgs, toolRes: toolRes, draft: draft, used: used, pct: pct };
  }
  function paintCtxPop(u) {
    if (!els || !els.ctxPop) return;
    u = u || ctxUsage();
    const pct = u.pct;
    if (els.ctxPctBig) els.ctxPctBig.textContent = (pct >= 0.01 && pct < 10 ? pct.toFixed(2) : pct.toFixed(1)) + '%';
    if (els.ctxUsed) els.ctxUsed.textContent = '约 ' + CtxWin.fmtUse(u.used) + ' / ' + CtxWin.fmt(u.win) + ' tokens（估算）';
    if (els.ctxBar) {
      els.ctxBar.innerHTML = CTX_PARTS.map((p) => {
        const w = u.win ? Math.min(100, (u[p.k] || 0) / u.win * 100) : 0;
        return '<i data-k="' + p.k + '" style="width:' + w.toFixed(3) + '%;background:' + p.color + '"></i>';
      }).join('');
    }
    if (els.ctxList) {
      els.ctxList.innerHTML = CTX_PARTS.map((p) => {
        const v = u[p.k] || 0;
        const share = u.used > 0 ? (v / u.used * 100) : 0;
        return '<li data-k="' + p.k + '"><i style="background:' + p.color + '"></i><span>' + p.name + '</span><b>' + share.toFixed(1) + '%</b><em>' + CtxWin.fmtUse(v) + '</em></li>';
      }).join('');
    }
    if (els.ctxWinLabel) els.ctxWinLabel.textContent = CtxWin.fmt(u.win) + ' 上下文 · ' + CtxWin.level(u.win);
    if (els.ctxRange && document.activeElement !== els.ctxRange) els.ctxRange.value = String(CtxWin.tokensToSlider(u.win));
    if (els.ctxChips) els.ctxChips.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.ctx) === u.win));
  }
  function paintCtxMeter() {
    if (!els || !els.ctxBtn || !window.CtxWin) return;
    const u = ctxUsage();
    const pct = u.pct;
    const C = 2 * Math.PI * 7.5;
    if (els.ctxPct) els.ctxPct.textContent = (pct >= 0.05 && pct < 100 ? pct.toFixed(pct < 10 ? 1 : 0) : Math.round(pct)) + '%';
    if (els.ctxRing) {
      els.ctxRing.setAttribute('stroke-dasharray', C.toFixed(2));
      els.ctxRing.setAttribute('stroke-dashoffset', (C * (1 - Math.min(1, Math.max(0, pct) / 100))).toFixed(2));
    }
    els.ctxBtn.classList.toggle('warn', pct >= 75 && pct < 95);
    els.ctxBtn.classList.toggle('hot', pct >= 95);
    els.ctxBtn.title = '上下文用量约 ' + pct.toFixed(1) + '%（' + CtxWin.fmtUse(u.used) + ' / ' + CtxWin.fmt(u.win) + '）· 点开查看明细并调整窗口（8K–1M）';
    if (els.ctxPop && !els.ctxPop.hidden) paintCtxPop(u);
  }
  function scheduleCtxMeter(ms) {
    if (ctxMeterTimer) clearTimeout(ctxMeterTimer);
    ctxMeterTimer = setTimeout(function () { ctxMeterTimer = 0; try { paintCtxMeter(); } catch (e) {} }, ms == null ? 350 : ms);
  }
  function openCtxPop() {
    if (!els || !els.ctxPop || !window.CtxWin) return;
    paintCtxPop();
    els.ctxPop.hidden = false;
    if (els.ctxBtn) els.ctxBtn.setAttribute('aria-expanded', 'true');
  }
  function closeCtxPop() {
    if (!els || !els.ctxPop || els.ctxPop.hidden) return;
    els.ctxPop.hidden = true;
    if (els.ctxBtn) els.ctxBtn.setAttribute('aria-expanded', 'false');
  }
  function toggleCtxPop() { if (!els || !els.ctxPop) return; if (els.ctxPop.hidden) openCtxPop(); else closeCtxPop(); }
  function setCtxWindow(v) {
    if (!window.CtxWin) return;
    const win = CtxWin.set(v);
    paintCtxMeter();
    if (els && els.ctxPop && !els.ctxPop.hidden) paintCtxPop();
    return win;
  }

  /* ---------------- 等待面板 ---------------- */
  function showWait() {
    if (!els) return;
    /* 0.26：已经显示中 → 不重置计时（tool 开始 / 步骤提醒反复调用时，已等待秒数持续累加） */
    if (!els.wait.hidden && els.wait.classList.contains('show') && waitInt) return;
    waitStart = performance.now();
    els.wait.hidden = false;
    els.wait.classList.add('show');
    els.timer.textContent = '已等待 0 秒';
    clearInterval(waitInt);
    waitInt = setInterval(() => {
      const s = Math.floor((performance.now() - waitStart) / 1000);
      if (els && els.timer) els.timer.textContent = '已等待 ' + s + ' 秒';
    }, 250);
  }
  function hideWait() {
    if (!els) return;
    clearInterval(waitInt);
    waitInt = 0;
    els.wait.classList.remove('show');
    els.wait.hidden = true;
  }
  /* 0.26：等待条 = 「谁 + 正在干什么 + 已等待 N 秒」+ 常驻游戏入口（思考 / 工具 / 写回复全程可见） */
  function setWait(name, act) {
    if (!els) return;
    if (els.waitName && name != null) els.waitName.textContent = name;
    if (els.waitAct && act != null) els.waitAct.textContent = ' ' + act;
  }
  function waitAct(act) {
    if (!els) return;
    if (els.wait && els.wait.hidden) showWait();
    setWait(null, act);
  }

  /* ---------------- 0.23：敏感操作权限确认（run_command / delete_file / move_file / rollback_snapshot） ---------------- */
  const PERM_LABEL = { run_command: '执行命令', run_node: '运行 Node 脚本', run_python: '运行 Python 脚本', job: '启动 / 停止后台任务', delete_file: '删除文件 / 文件夹', move_file: '移动 / 重命名', rollback_snapshot: '回滚工作区快照' };
  let permQueue = [], permCurrent = null, permBox = null, permKeyBound = false;
  /* 0.24：「本轮对话全部允许」—— 按对话记一组工具，同一对话后续的同类敏感操作不再询问（内存级，刷新/新建对话后失效） */
  const convAllows = new Map();
  function allowBucket() {
    let cv = null;
    try { cv = curConv(); } catch (e) {}
    const id = (cv && cv.id) || '__cur';
    let b = convAllows.get(id);
    if (!b) { b = Object.create(null); convAllows.set(id, b); }
    return b;
  }
  function permDetail(req) {
    const a = (req && req.args) || {};
    const tool = (req && req.tool) || '';
    if (tool === 'run_command') {
      return { head: '它想在工作区里执行一条 shell 命令：', code: String(a.command || a.cmd || ''), note: '执行前会自动给工作区做一份快照；跑坏了可在「🗂 工作区」里回滚。' };
    }
    if (tool === 'delete_file') return { head: '它想删除工作区里的：', code: String(a.path || ''), note: '目录会递归删除（删除前会自动快照，可回滚）。' };
    if (tool === 'move_file') return { head: '它想移动 / 重命名：', code: String(a.from || '') + '  →  ' + String(a.to || ''), note: '移动前会自动快照。' };
    if (tool === 'rollback_snapshot') return { head: '它想把工作区回滚到快照：', code: String(a.id || '（最新一份）'), note: '快照之后新增的文件会被删除。' };
    if (tool === 'run_node') return { head: '它想用 Node 运行工作区里的代码：', code: 'node ' + ((a.options || []).join(' ') ? (a.options || []).join(' ') + ' ' : '') + (a.path || '(内联代码)') + (a.args && a.args.length ? ' ' + a.args.join(' ') : '') + (a.code ? '\n' + String(a.code).slice(0, 700) : ''), note: '代码会以当前用户身份在你的电脑上运行；跑之前会自动快照工作区。' };
    if (tool === 'run_python') return { head: '它想用 Python 运行工作区里的代码：', code: 'python ' + (a.path || '(内联代码)') + (a.args && a.args.length ? ' ' + a.args.join(' ') : '') + (a.code ? '\n' + String(a.code).slice(0, 700) : ''), note: '代码会以当前用户身份在你的电脑上运行；跑之前会自动快照工作区。' };
    if (tool === 'job') return { head: String(a.action || '').toLowerCase() === 'stop' ? '它想停止后台任务：' : '它想在后台启动一个任务：', code: String(a.command || a.id || ''), note: '后台任务同样是 shell 命令，会以当前用户身份运行；可在任务列表里停止。' };
    return { head: '它想调用工具 ' + tool + '：', code: String((req && req.rawArgs) || JSON.stringify(a, null, 2)).slice(0, 1400), note: '' };
  }
  function ensurePermUI() {
    if (permBox) return permBox;
    permBox = document.createElement('div');
    permBox.className = 'wb-perm-mask';
    permBox.id = 'wbPerm';
    permBox.hidden = true;
    permBox.innerHTML =
      '<div class="wb-perm-card" role="dialog" aria-modal="true" aria-labelledby="wbPermTitle">' +
        '<p class="wb-perm-k">PERMISSION · 需要你的确认</p>' +
        '<h3 id="wbPermTitle"></h3>' +
        '<p class="wb-perm-head"></p>' +
        '<pre class="wb-perm-code"></pre>' +
        '<p class="wb-perm-note"></p>' +
        '<div class="wb-perm-acts">' +
          '<button type="button" class="wb-perm-btn deny" data-perm="deny">拒绝</button>' +
          '<button type="button" class="wb-perm-btn once" data-perm="once">允许一次</button>' +
          '<button type="button" class="wb-perm-btn conv" data-perm="conv">本轮对话全部允许</button>' +
          '<button type="button" class="wb-perm-btn trust" data-perm="trust">以后都允许此工具</button>' +
          '<button type="button" class="wb-perm-btn all" data-perm="all">允许完全访问</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(permBox);
    permBox.addEventListener('click', function (e) {
      const b = e.target.closest('[data-perm]');
      if (b) { answerPerm(b.dataset.perm); return; }
      if (e.target === permBox) answerPerm('deny');
    });
    if (!permKeyBound) {
      permKeyBound = true;
      window.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && permCurrent) { e.preventDefault(); e.stopPropagation(); answerPerm('deny'); }
      }, true);
    }
    return permBox;
  }
  function renderPerm(item) {
    const box = ensurePermUI();
    const req = item.req || {};
    const tool = String(req.tool || '');
    const d = permDetail(req);
    const cb = $('.wb-perm-btn.conv', box);
    if (cb) {
      cb.title = '本次对话里，' + (PERM_LABEL[tool] || '这类操作') + '以后不再询问（新建对话 / 刷新后恢复询问）';
      cb.textContent = '本轮对话全部允许';
    }
    const tb = $('.wb-perm-btn.trust', box);
    if (tb) {
      tb.title = '以后这个工具（' + (PERM_LABEL[tool] || tool) + '）不再询问；其它敏感操作仍然会问（可在 设置 → 智能体 里一键恢复询问）';
      tb.textContent = '以后都允许「' + (PERM_LABEL[tool] || tool) + '」';
    }
    const ab = $('.wb-perm-btn.all', box);
    if (ab) ab.title = '以后所有「执行命令 / 删除 / 移动 / 回滚」都不再询问（可在 设置 → 智能体 重新打开确认）';
    box.querySelector('#wbPermTitle').textContent = (busyCharId && has(busyCharId) ? getChar(busyCharId).name : 'AI') + ' 想' + (PERM_LABEL[tool] || '调用工具');
    $('.wb-perm-head', box).textContent = d.head;
    $('.wb-perm-code', box).textContent = d.code || '（无参数）';
    $('.wb-perm-note', box).textContent = d.note || '';
    box.hidden = false;
    void box.offsetWidth;
    box.classList.add('open');
    setTimeout(function () { try { $('.wb-perm-btn.once', box).focus({ preventScroll: true }); } catch (e) {} }, 40);
  }
  function hidePermUI() {
    if (!permBox) return;
    permBox.classList.remove('open');
    permBox.hidden = true;
  }
  function askPerm(req) {
    return new Promise(function (resolve) {
      permQueue.push({ req: req || {}, resolve: resolve });
      pumpPerm();
    });
  }
  function pumpPerm() {
    if (permCurrent || !permQueue.length) return;
    permCurrent = permQueue.shift();
    renderPerm(permCurrent);
  }
  function answerPerm(ans) {
    if (!permCurrent) return;
    const cur = permCurrent;
    permCurrent = null;
    hidePermUI();
    const tool = String((cur.req && cur.req.tool) || '');
    let reply = 'deny';
    if (ans === 'once' || ans === 'allow') reply = 'once';
    else if (ans === 'trust') {
      /* 0.28：以后都允许这个工具（持久记住；可在 设置 → 智能体 恢复询问） */
      reply = 'once';
      if (tool) {
        try {
          const cur2 = (window.Settings && Settings.get().agent && Array.isArray(Settings.get().agent.trustedTools)) ? Settings.get().agent.trustedTools.slice() : [];
          if (cur2.indexOf(tool) < 0) cur2.push(tool);
          if (window.Settings) Settings.set({ agent: { trustedTools: cur2.slice(0, 20) } });
        } catch (e) {}
      }
      if (typeof toast === 'function') toast('已记住：以后「' + (PERM_LABEL[tool] || tool) + '」不再询问（设置 → 智能体 可恢复）', 4200);
    } else if (ans === 'conv' || ans === 'always') {
      /* 本轮对话全部允许：记进当前对话的工具白名单，这次先执行 */
      reply = 'once';
      if (tool) { try { allowBucket()[tool] = true; } catch (e) {} }
      if (typeof toast === 'function') toast('本次对话内「' + (PERM_LABEL[tool] || tool) + '」不再询问（新建对话或刷新后恢复）', 3600);
    } else if (ans === 'all') {
      /* 允许完全访问：关掉确认开关（持久化），设置里可重新打开 */
      reply = 'once';
      try { if (window.Settings && typeof Settings.set === 'function') Settings.set({ agent: { permConfirm: false } }); } catch (e) {}
      if (typeof toast === 'function') toast('已允许完全访问：以后不再弹权限确认（可在 设置 → 智能体 重新打开）', 5200);
    }
    try { cur.resolve(reply); } catch (e) {}
    setTimeout(pumpPerm, 40);
  }
  function cancelPerm() {
    if (permCurrent) {
      const cur = permCurrent; permCurrent = null;
      try { cur.resolve('deny'); } catch (e) {}
    }
    while (permQueue.length) {
      const q = permQueue.shift();
      try { q.resolve('deny'); } catch (e2) {}
    }
    hidePermUI();
  }
  function flushQueue() {
    if (!queuedMsg || busy) return;
    const q = queuedMsg;
    queuedMsg = null;
    if (q.charId && q.charId !== curId && has(q.charId)) { try { selectChar(q.charId); } catch (e) {} }
    if (q.atts && q.atts.length) { draftAtts = q.atts.slice(); try { renderAtts(); } catch (e) {} }
    setTimeout(function () { if (els) send(q.text); }, 90);
  }

  /* ---------------- 发送 / 接收 ---------------- */
  /* 文本里 @某个角色名（或英文 id / 中文名）→ 这一句就由 TA 来回 */
  function mentionedChar(text) {
    const s = String(text || '');
    if (s.indexOf('@') < 0 && s.indexOf('＠') < 0) return null;
    if (!mentionRE) {
      const names = [];
      CHARS.forEach((c) => {
        [c.name, c.cn, c.id].forEach((n) => { if (n && names.indexOf(n) < 0) names.push(n); });
      });
      names.sort((a, b) => b.length - a.length);
      const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      mentionRE = new RegExp('[@＠](' + names.map(escRe).join('|') + ')', 'i');
    }
    const m = s.match(mentionRE);
    if (!m) return null;
    const key = String(m[1] || '').toLowerCase();
    return CHARS.find((c) => c.name.toLowerCase() === key || c.id.toLowerCase() === key || String(c.cn || '').toLowerCase() === key) || null;
  }

  function stopReply() {
    if (!busy) return;
    cancelPerm();
    let hit = false;
    if (window.Agent && Agent.isRunning()) { try { hit = Agent.stop() || hit; } catch (e) {} }
    if (hit) toast('正在停止…已生成的内容会保留');
  }

  /* 0.34：插话（steer）——只有当这一轮真的在跑、且用户看着的正是那位角色 / 那段对话时才允许 */
  function canSteerNow() {
    return !!(busy && !hookBusy && window.Agent && typeof Agent.steer === 'function' && Agent.isRunning()
      && curId === busyCharId && curConv().id === liveConvId);
  }
  function steerNow(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return false;
    let n = 0;
    try { n = Agent.steer(t); } catch (e) { n = 0; }
    if (!n) return false;
    if (window.PluginHost) { try { PluginHost.emit('wb/send', { text: t, charId: busyCharId || curId, conv: liveConvId || curConv().id, steer: true, hand: null }); } catch (e) {} }
    if (els) {
      els.input.value = '';
      draftAtts.length = 0;
      renderAtts();
      resizeInput();
    }
    const who = getChar(busyCharId || curId).name;
    toast('⚡ 已插话 · ' + who + ' 会马上按你新说的调整');
    try { petEvent('busy', { name: who }); } catch (e) {}
    return true;
  }

  async function send(raw, opts) {
    if (!els) return;
    opts = opts || {};
    /* 0.34：正在干活时再发 → 默认「插话」（立刻进到这一轮里生效）；带附件 / Alt+Enter / 不在同一对话 / 离线模拟 时退回「排队」 */
    if (busy || hookBusy) {
      const qt = String(raw == null ? els.input.value : raw || '').trim();
      const qa = draftAtts.slice();
      if (!qt && !qa.length) return;
      if (!opts.queue && qt && !qa.length && canSteerNow() && steerNow(qt)) return;
      queuedMsg = { text: qt, atts: qa, charId: curId };
      els.input.value = '';
      draftAtts.length = 0;
      renderAtts();
      resizeInput();
      toast('已排队 · 等 ' + getChar(busyCharId || curId).name + ' 这一轮干完，就发给 ' + getChar(curId).name);
      return;
    }
    const autoApprove = !!opts.autoApprove;
    let cv = curConv();
    /* 0.15：重新生成 = 不新增提问，把原提问对象（opts.resend）重新挂回线程再跑一遍 */
    const resend = (opts.resend && opts.resend.r === 'u') ? opts.resend : null;
    let text = resend ? String(resend.t || '') : String(raw == null ? els.input.value : raw || '').trim();
    const atts = resend ? ((resend.att || []).slice()) : draftAtts.slice();
    if (!text && !atts.length) return;
    stopSpeak();
    if (!resend) {
      stopMic(true);
      closeAt();
      closePackMenu();
      closeThinkPop();
      /* 插件钩子：发送前改写 / 取消（handoff 的指令不经过钩子）；0.18 钩子在沙箱里运行 → 异步等它回话 */
      if (window.PluginHost && !opts.noPlugin && text && (typeof PluginHost.hasHandlers !== 'function' || PluginHost.hasHandlers('wb/before-send'))) {
        const ev0 = { text: text, raw: text, charId: curId, conv: cv.id, stop: false };
        let out = ev0;
        try {
          hookBusy = true;
          const r = await PluginHost.emitAsync('wb/before-send', ev0);
          out = (r && typeof r === 'object') ? r : ev0;
        } catch (e) { out = ev0; }
        hookBusy = false;
        if (!els) return;
        if (out.stop) { toast('已取消发送（插件拦截）'); return; }
        text = String(out.text == null ? text : out.text);
        if (!text.trim() && !atts.length) return;
      }
      /* 文本里 @了别的角色：这一句改由被指名的那位来接（输入框内容保留） */
      if (!opts.noMention && text) {
        const mt = mentionedChar(text);
        if (mt && mt.id !== curId) {
          selectChar(mt.id);
          cv = curConv();
          toast('已指名 ' + mt.name + ' 接这一句');
        }
      }
    }
    const c = getChar(curId);
    if (!Array.isArray(cv.thread)) cv.thread = [];

    const wasEmpty = !cv.thread.length;
    let um;
    if (resend) {
      um = resend;
    } else {
      um = { r: 'u', t: text };
      if (atts.length) um.att = atts;
      if (opts.hand && has(opts.hand.from) && has(opts.hand.to)) um.hand = { from: opts.hand.from, to: opts.hand.to };
    }
    cv.thread.push(um);
    cv.at = Date.now();
    if (wasEmpty) els.log.innerHTML = ''; // 开场白让位给第一句话
    stickBottom = true;
    appendMsg(um);
    if (window.PluginHost) { try { PluginHost.emit('wb/send', { text: text, charId: curId, conv: cv.id, hand: um.hand || null }); } catch (e) {} }
    if (!resend) {
      draftAtts.length = 0;
      renderAtts();
      els.input.value = '';
      resizeInput();
    }
    if (!save()) toast('本机存储已满，这段对话可能没能完整保存');
    renderConvs();
    // 和 TA 说上话：卡册里这张卡今天的点击好感上限 1 → 4
    if (window.DeckUI && DeckUI.markChat) { try { DeckUI.markChat(curId); } catch (e) {} }

    /* 群聊（0.12）：开了群聊且当前挂着 ≥2 位成员的卡包 → 卡包里所有成员依次回复；
       handoff（接力指令）只让目标单人回复；如果手动点了卡包外的同事，就按单人回 */
    const pk = packOf(cv);
    const members = (groupOn(cv) && !opts.hand) ? pk.chars.filter(has).slice(0, MAX_PACK) : [];
    let queue = [c];
    if (members.length > 1 && members.indexOf(c.id) >= 0) {
      queue = [c.id].concat(members.filter((id) => id !== c.id)).map((id) => getChar(id));
    }
    const multi = queue.length > 1;
    const offlineSeed = text || ('（发了 ' + atts.map((a) => a.name || (a.k === 'img' ? '图片' : '文件')).join('、') + '）');

    roundStart = Date.now();
    busyCharId = c.id;
    liveConvId = cv.id;
    leftoverSteer = [];
    setBusy(true);
    pendingNotice = false;
    petEvent('busy', { name: c.name });
    let qi = 0;
    let roundOver = false;
    let lastEntry = null;

    function finishRound() {
      if (roundOver) return;
      roundOver = true;
      live = null;
      liveConvId = '';
      cv.at = Date.now();
      save();
      renderConvs();
      hideWait();
      cancelPerm();
      setBusy(false);
      renderRoster();
      if (multi) renderPack();
      scrollBottom();
      if (lastEntry && (lastEntry.toolsUsed || (Date.now() - roundStart) > 12000)) {
        const nm = getChar(lastEntry.id || curId).name;
        toast((lastEntry.stop ? '已停止 · ' : '✓ ') + nm + (lastEntry.stop ? '' : ' 这一轮完成了') + (lastEntry.steps ? ' · ' + lastEntry.steps + ' 步' : '') + (lastEntry.secs ? ' · ' + lastEntry.secs + 's' : ''));
      }
      /* 0.25：正在玩游戏 / 看预览时，也要让用户明确知道「这一轮做完了」——置顶提醒条（高于所有游戏层） */
      try {
        if (lastEntry) {
          const spent = roundStart ? (Date.now() - roundStart) : 0;
          const inGame = gameLayerOpen();
          if (inGame || (!document.hidden && lastEntry.toolsUsed) || spent > 12000) showDoneNudge(lastEntry);
        }
      } catch (eNudge) {}
      /* 0.15：桌宠联动 + 系统通知（窗口在后台时） */
      try { notifyDone(lastEntry); } catch (e) {}
      if (els.wb && !els.wb.hidden) {
        const lastId = (lastEntry && has(lastEntry.id)) ? lastEntry.id : curId;
        if (window.Mind && Mind.isOpen()) pendingNotice = true;
        if (window.Town && Town.isOpen()) {
          pendingNotice = true;
          if (Town.notify) Town.notify(getChar(lastId).name + ' 的回复已经好了 · 随时可以回去看');
        } else if (window.City && City.isOpen()) {
          pendingNotice = true;
          if (City.notify) City.notify(getChar(lastId).name + ' 的回复已经好了 · 随时可以回去看');
        }
      }
      scheduleCtxMeter(60);
      flushQueue();
      /* 0.34：插话没来得及被模型读到（比如正好在最后一步才发）→ 收尾后补发成下一轮，不吞掉用户的话 */
      if (leftoverSteer.length) {
        const rest = leftoverSteer.splice(0);
        setTimeout(function () { rest.forEach(function (t) { try { send(t); } catch (e) {} }); }, 260);
      }
    }

    function startNext() {
      if (roundOver) return;
      if (qi >= queue.length) { finishRound(); return; }
      const cc = queue[qi];
      busyCharId = cc.id;
      /* 群聊时让页头 / 卡包条 / 值班同事的高亮跟着当前说话的人走（不重建聊天记录，保留正在流式的气泡） */
      if (multi && cc.id !== curId) {
        curId = cc.id;
        db.last = cc.id;
        renderRoster();
        renderPack();
      }
      syncWho();
      setWait(cc.name + (multi ? '（' + (qi + 1) + '/' + queue.length + '）' : ''), '正在思考…');
      const context = buildContext(cc);
      let entry = { r: 'a', id: cc.id, t: '', off: false, blocks: [], running: !!(window.Agent && LLM.configured(cc.id)) };
      cv.thread.push(entry);
      lastEntry = entry;
      let view = appendMsg(entry);
      view.bubble.classList.add('streaming');
      live = view;
      showWait();
      scrollBottom();
      if (entry.running) { try { save(); } catch (e) {} }

      let tEntryStart = Date.now();
      let finished = false;
      let got = false;
      let typed = null;
      const canThink = window.LLM ? LLM.api(cc.id).think !== false : true;
      const useApi = !!(window.LLM && LLM.configured(cc.id));

      /* 0.23：切换值班角色会 renderChat 重建 DOM —— 所有流式回调都打到「当前可见」的那份视图上 */
      function activeView() {
        const o = views.get(entry);
        return (o && o.row && o.row.isConnected) ? o : view;
      }

      /* 0.23：思考过程增量追加（appendData）而不是每来几个字就把 1.6 万字 textContent 整体重写：
         既省掉大量重排，也不会把用户正在看的滚动位置 / 选区冲掉 */
      /* 0.26：思考过程显示上限 1.6 万 → 4 万字；超过后只截显示、仍在计数并明确提示「仍在继续生成」，
         不再出现「思考中… 16000 字」一动不动像卡住 */
      const THINK_CAP = 40000;
      let thinkTotal = 0;
      let thinkTimer = 0, thinkView = null, thinkShown = 0;
      function flushThink() {
        thinkTimer = 0;
        if (finished) return;
        const tv = activeView();
        if (!tv || !tv.thinkBody) return;
        if (tv !== thinkView) {
          thinkView = tv; thinkShown = 0;
          tv.thinkBody.textContent = '';
          tv.thinkNode = document.createTextNode('');
          tv.thinkBody.appendChild(tv.thinkNode);
          tv.think.hidden = false;
          tv.think.open = true;
          tv.think.classList.add('thinking');
        }
        const full = entry.rs || '';
        if (full.length > thinkShown) {
          const tb = tv.thinkBody;
          const near = (tb.scrollHeight - tb.scrollTop - tb.clientHeight) < 40;
          const add = full.slice(thinkShown);
          if (tv.thinkNode && tv.thinkNode.parentNode === tb) tv.thinkNode.appendData(add);
          else { tv.thinkNode = document.createTextNode(add); tb.appendChild(tv.thinkNode); }
          const first = thinkShown === 0;
          thinkShown = full.length;
          /* 只有本来就贴着底部（或第一段）才把思考框滚到底；用户往上翻时保持不动 */
          if (first || near) tb.scrollTop = tb.scrollHeight;
        }
        const total = Math.max(thinkTotal, full.length);
        tv.thinkState.textContent = '思考中… ' + total + ' 字' + (total > full.length ? '（只显示前 ' + full.length + ' 字，仍在继续生成…）' : '');
        scrollBottom();
      }

      function done() {
        if (finished) return;
        if (thinkTimer) { clearTimeout(thinkTimer); thinkTimer = 0; }
        view = activeView();
        if (entry.rs && canThink) { try { flushThink(); } catch (e) {} }
        finished = true;
        clearInterval(typed);
        view.bubble.classList.remove('streaming');
        if (view.think && !view.think.hidden) {
          view.think.classList.remove('thinking');
          const kept = entry.rs ? entry.rs.length : 0;
          view.thinkState.textContent = (thinkTotal > kept ? '共 ' + thinkTotal + ' 字（保留前 ' + kept + ' 字）' : kept + ' 字') + ' · 点击展开';
        }
        if (Array.isArray(entry.blocks) && entry.blocks.length) {
          entry.t = entry.blocks.filter((b) => b && b.k === 'text' && b.t).map((b) => b.t).join('\n\n');
          if (view.syncBlocks) view.syncBlocks('final');
        } else if (view.text && window.MD) {
          view.text.classList.add('md');
          view.text.innerHTML = MD.render(entry.t || '');
        }
        entry.t = entry.t || '';
        if (!entry.secs) entry.secs = Math.max(1, Math.round((Date.now() - tEntryStart) / 1000));
        delete entry.running;
        delete entry.interrupted;
        if (view.paintFiles) { try { view.paintFiles(); } catch (e) {} }
        view.meta.innerHTML = '<b class="msg-who">' + esc(nameOf(entry.id)) + '</b>' + replyTags(entry);
        if (window.PluginHost) { try { PluginHost.emit('wb/reply-end', { charId: entry.id, text: entry.t, off: !!entry.off, conv: cv.id }); } catch (e) {} }
        cv.at = Date.now();
        save();
        renderConvs();
        live = null;
        hideWait();
        setWait(cc.name, '');
        scheduleCtxMeter(80);
        scrollBottom();
        /* 0.15：自动朗读（可在设置 → 对话里关掉） */
        try {
          if (!entry.stop && window.Settings && Settings.get().chat.autoRead) {
            const sayTxt = msgPlain(entry);
            if (sayTxt && !entry.off) speak(sayTxt, null);
          }
        } catch (e) {}
        qi++;
        if (qi < queue.length) later(startNext, 160);
        else finishRound();
      }

      function onReasoning(d) {
        if (finished || !d) return;
        if (!got) { got = true; waitAct('正在思考…'); }
        thinkTotal += d.length;
        if ((entry.rs || '').length < THINK_CAP) {
          const room = THINK_CAP - (entry.rs || '').length;
          entry.rs = (entry.rs || '') + (d.length > room ? d.slice(0, room) : d);
        }
        if (!canThink) return;
        if (!thinkTimer) thinkTimer = setTimeout(flushThink, 100);
      }

      function onDelta(d) {
        if (finished || !d) return;
        view = activeView();
        if (!got) { got = true; waitAct('正在写回复…'); }
        if (view.think && !view.think.hidden) {
          view.think.classList.remove('thinking');
          if (view.row.dataset.thinkManual !== '1' && view.think.open) view.think.open = false;
        }
        entry.t += d;
        view.text.textContent = entry.t;
        if (window.PluginHost) { try { PluginHost.emit('wb/reply-delta', { charId: entry.id, delta: d, text: entry.t }); } catch (e) {} }
        scrollBottom();
      }

      if (useApi) {
        /* 0.13：Agent 循环（多步工具调用 + Markdown 流式文本 + 工具卡片 + 停止） */
        if (!window.Agent) {
          entry.off = true;
          entry.err = 'Agent 模块未加载';
          entry.t = LLM.offline(cc, offlineSeed);
          entry.fb = true;
          view.text.textContent = entry.t;
          if (view.paintErr) view.paintErr(entry.err, true);
          done();
          return;
        }
        const emitReplyDelta = function () {
          if (window.PluginHost) { try { PluginHost.emit('wb/reply-delta', { charId: entry.id, delta: '', text: entry.t }); } catch (e) {} }
        };
        /* 0.23：模型每吐几个字都会回调这里 —— 文本合并到 130ms 一次再更新 DOM / 插件事件 / 断点保存 */
        let flushTimer = 0;
        function recomputeText() {
          entry.t = (entry.blocks || []).filter((b) => b && b.k === 'text' && b.t).map((b) => b.t).join('\n\n');
        }
        function flushText() {
          flushTimer = 0;
          if (finished) return;
          view = activeView();
          recomputeText();
          emitReplyDelta();
          if (view.syncBlocks) view.syncBlocks('text');
          checkpointSave();
          scrollBottom();
        }
        /* 0.34：插话 —— 把当前这条回复「封口」成独立一条（标「⚡ 插话打断」），再新开一条气泡接着写 */
        function sealForSteer(ent) {
          if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
          if (thinkTimer) { clearTimeout(thinkTimer); thinkTimer = 0; }
          ent.t = (ent.blocks || []).filter((b) => b && b.k === 'text' && b.t).map((b) => b.t).join('\n\n') || ent.t || '';
          if (!ent.secs) ent.secs = Math.max(1, Math.round((Date.now() - tEntryStart) / 1000));
          ent.steerCut = true;
          delete ent.running; delete ent.interrupted;
          const v = views.get(ent) || view;
          if (!v) return;
          if (v.bubble) v.bubble.classList.remove('streaming');
          if (v.think && !v.think.hidden) {
            v.think.classList.remove('thinking');
            const kept = ent.rs ? ent.rs.length : 0;
            if (v.thinkState) v.thinkState.textContent = (kept ? (kept + ' 字') : '') + ' · 已收起';
          }
          if (v.syncBlocks) { try { v.syncBlocks('final'); } catch (e) {} }
          if (v.meta) v.meta.innerHTML = '<b class="msg-who">' + esc(nameOf(ent.id)) + '</b>' + replyTags(ent);
          if (v.paintFiles) { try { v.paintFiles(); } catch (e) {} }
        }
        const onSteer = function (text) {
          if (finished) return null;
          try { sealForSteer(entry); } catch (e) {}
          const um = { r: 'u', t: text, steer: true };
          cv.thread.push(um);
          appendMsg(um);
          cv.at = Date.now();
          const ne = { r: 'a', id: cc.id, t: '', off: false, blocks: [], running: true, steerCont: true };
          cv.thread.push(ne);
          const nv = appendMsg(ne);
          if (nv.bubble) nv.bubble.classList.add('streaming');
          entry = ne;
          tEntryStart = Date.now();
          live = nv;
          view = nv;
          lastEntry = ne;
          got = false;
          showWait();
          setWait(cc.name, '听到你的插话 · 正在调整…');
          try { save(); } catch (e) {}
          renderConvs();
          scheduleCtxMeter(60);
          scrollBottom();
          return ne;
        };
        Agent.run({
          char: cc,
          messages: context,
          entry: entry,
          onSteer: onSteer,
          confirm: askPerm,
          autoApprove: autoApprove,
          allowTools: allowBucket(),
          onChange: function (kind, block) {
            if (finished) return;
            if (kind === 'text' || (kind === 'block' && block && block.k === 'text')) {
              if (!got) { got = true; waitAct('正在写回复…'); }
              if (!flushTimer) flushTimer = setTimeout(flushText, 130);
              return;
            }
            if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; recomputeText(); emitReplyDelta(); }
            view = activeView();
            if (kind === 'block') {
              if (view.syncBlocks) view.syncBlocks('final');
              emitReplyDelta();
              checkpointSave();
            } else if (kind === 'todos') {
              if (view.syncBlocks) view.syncBlocks('todos');
              checkpointSave();
            } else if (kind === 'tool' && block) {
              if (view.syncBlocks) view.syncBlocks('final');
              checkpointSave();
              if (block.state === 'run') {
                showWait();
                setWait(cc.name, '正在调用 ' + block.name + '…');
                petEvent('tool', { name: block.name });
                scheduleCtxMeter(500);
              } else {
                /* 0.26：工具回来不再收起等待条（后面通常还要继续思考 / 写回复），游戏入口保持常驻 */
                waitAct('继续处理…');
                if (block.ok && block.path && window.Preview) {
                  try { Preview.notify(block.path); } catch (e) {}
                  const auto = !window.Settings || Settings.get().agent.autoPreview !== false;
                  const fileTool = block.name === 'write_file' || block.name === 'edit_file' || block.name === 'move_file';
                  if (auto && fileTool && Preview.isHtmlPath(block.path)) {
                    try { Preview.open(block.path); } catch (e) {}
                  }
                }
              }
            }
            scrollBottom();
          },
          onStep: function (label) {
            if (finished) return;
            showWait();
            setWait(cc.name, label);
          },
          onReasoning: onReasoning
        }).then(function (res) {
          if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
          if (finished) return;
          res = res || { ok: false, error: 'Agent 没有返回结果' };
          /* 0.34：没被消费的插话记下来，本轮收尾后补发成下一轮 */
          if (Array.isArray(res.steerLeft) && res.steerLeft.length) { leftoverSteer = leftoverSteer.concat(res.steerLeft); res.steerLeft = null; }
          view = activeView();
          entry.steps = res.steps || entry.steps || 0;
          entry.toolCalls = res.toolCalls || entry.toolCalls || 0;
          /* 0.32：本轮预估费用（按接口 usage 优先；没有 usage 时 Agent 已用字符数粗估） */
          try {
            const u = res.usage || {};
            if (window.WBCost && (u.in || u.out || u.exactSteps || u.estSteps)) {
              const apiC = window.LLM ? LLM.api(cc.id) : {};
              const exact = (u.exactSteps || 0) > 0 && !(u.estSteps || 0);
              entry.cost = WBCost.sanitize(WBCost.estimate({
                model: apiC.model || '', baseUrl: apiC.baseUrl || '',
                prompt: u.in || 0, completion: u.out || 0, cached: u.cached || 0, exact: exact
              }));
            }
          } catch (eCost) {}
          const hasBlocks = Array.isArray(entry.blocks) && entry.blocks.length > 0;
          const hasTools = hasBlocks && entry.blocks.some((b) => b && b.k === 'tool');
          if (hasTools) entry.toolsUsed = true;
          if (res.stopped) {
            entry.stop = true;
            if (view.syncBlocks) view.syncBlocks('final');
            done();
            return;
          }
          if (!res.ok) {
            entry.err = String(res.error || '请求失败').slice(0, 600);
            /* 一点输出都没有（连工具都没调用过）→ 才退回离线人格兜底；有部分真实输出则保留并标「回复中断」 */
            if (!entry.t && !hasTools) {
              entry.off = true;
              entry.t = LLM.offline(cc, offlineSeed);
              entry.fb = true;
              view.text.textContent = entry.t;
            }
            if (view.paintErr) view.paintErr(entry.err, !!entry.fb);
            if (view.syncBlocks) view.syncBlocks('final');
            done();
            return;
          }
          if (res.truncated) entry.trunc = true;
          if (res.limitHit) entry.limit = true;
          if (res.fallback) entry.fallback = res.fallback;
          entry.t = (entry.blocks || []).filter((b) => b && b.k === 'text' && b.t).map((b) => b.t).join('\n\n') || entry.t || '';
          if (view.syncBlocks) view.syncBlocks('final');
          done();
        });
      } else {
        // 离线人格：先等一会（这段时间可以进 TA 的脑子），再逐字打出来；群聊时节奏快一点
        later(function () {
          if (finished) return;
          hideWait();
          const full = LLM.offline(cc, offlineSeed);
          entry.off = true;
          let i = 0;
          view.bubble.classList.add('typing');
          typed = setInterval(function () {
            if (finished) { clearInterval(typed); return; }
            i += 2;
            view.text.textContent = full.slice(0, i);
            scrollBottom();
            if (i >= full.length) {
              clearInterval(typed);
              view.text.textContent = full;
              entry.t = full;
              done();
            }
          }, 24);
        }, (multi ? 520 : 900) + Math.random() * (multi ? 360 : 700));
      }
    }

    startNext();
  }

  /* ---------------- 语音输入（Web Speech API） ---------------- */
  function speechCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }
  function setMicUI(on) {
    if (!els) return;
    if (els.mic) {
      els.mic.classList.toggle('rec', !!on);
      els.mic.setAttribute('aria-pressed', on ? 'true' : 'false');
      els.mic.title = on ? '正在听… 再点一下结束' : '语音输入（点一下开始说，再点一下结束）';
      els.mic.setAttribute('aria-label', on ? '停止语音输入' : '语音输入');
    }
    if (els.listen) els.listen.hidden = !on;
    if (els.form) els.form.classList.toggle('listening', !!on);
  }
  function micApply() {
    if (!els || !micBase) return;
    const ins = micBase.final + micBase.interim;
    els.input.value = micBase.before + ins + micBase.after;
    const caret = micBase.before.length + ins.length;
    try { els.input.setSelectionRange(caret, caret); } catch (e) {}
    resizeInput();
  }
  function stopMic(silent) {
    const r = micRec;
    micOn = false;
    setMicUI(false);
    if (silent) { micRec = null; micBase = null; }
    if (!r) return;
    try {
      if (silent && r.abort) r.abort();
      else r.stop();
    } catch (e) {
      if (micRec === r) { micRec = null; micBase = null; }
    }
  }
  function toggleMic() {
    if (!els) return;
    const SR = speechCtor();
    if (!SR) { toast('这个浏览器不支持语音输入 · 换 Chrome / Edge 试试'); return; }
    if (micOn) { stopMic(false); return; }
    let r = null;
    try { r = new SR(); } catch (e) { r = null; }
    if (!r) { toast('语音输入启动失败 · 换 Chrome / Edge 试试'); return; }
    r.lang = 'zh-CN';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    const el = els.input;
    const a = (el.selectionStart == null) ? el.value.length : el.selectionStart;
    const b = (el.selectionEnd == null) ? a : el.selectionEnd;
    micBase = { before: el.value.slice(0, a), after: el.value.slice(b), final: '', interim: '' };
    micRec = r;
    micOn = true;
    setMicUI(true);
    r.onresult = function (e) {
      if (!micBase || micRec !== r) return;
      let interim = '';
      const list = e && e.results ? e.results : [];
      const from = (e && typeof e.resultIndex === 'number') ? e.resultIndex : 0;
      for (let i = from; i < list.length; i++) {
        const res = list[i];
        const t = (res && res[0] && res[0].transcript) ? String(res[0].transcript) : '';
        if (res && res.isFinal) micBase.final += t;
        else interim += t;
      }
      micBase.interim = interim;
      micApply();
    };
    r.onerror = function (e) {
      const code = (e && e.error) ? String(e.error) : '';
      if (code === 'aborted') return;
      const map = {
        'not-allowed': '麦克风权限被拒绝 · 点地址栏左边允许麦克风后再试',
        'service-not-allowed': '浏览器不允许语音识别 · 检查系统麦克风权限',
        'no-speech': '没听到声音，再点麦克风试一次',
        'audio-capture': '没找到麦克风 · 检查设备连接',
        'network': '语音识别服务连不上（需要联网；用 file:// 打开可能被限制）',
        'language-not-supported': '这个浏览器不支持中文语音识别'
      };
      toast(map[code] || ('语音输入出错：' + (code || '未知错误')));
    };
    r.onend = function () {
      if (micRec !== r) return;
      micRec = null;
      micOn = false;
      micBase = null;
      setMicUI(false);
    };
    try {
      r.start();
    } catch (e) {
      micRec = null;
      micOn = false;
      micBase = null;
      setMicUI(false);
      toast('语音输入没能开启：' + ((e && e.message) || '浏览器拒绝'));
    }
  }

  /* ---------------- @ 菜单：角色 / 文件 / 文件夹 ---------------- */
  function atFiles() {
    const out = [];
    const seen = {};
    const add = (a, from) => {
      if (!a || !a.name) return;
      let key = '', item = null;
      if (a.k === 'img') {
        if (!a.data) return;
        key = 'img|' + a.name + '|' + a.data.length;
        item = { k: 'img', name: a.name, data: a.data, sz: a.sz || a.data.length, w: a.w, h: a.h, from: from };
      } else if (a.k === 'text') {
        if (!a.data) return;
        key = 'text|' + a.name + '|' + a.data.length;
        item = { k: 'text', name: a.name, data: a.data, sz: a.sz || a.data.length, from: from };
      } else if (a.k === 'dir') {
        if (!Array.isArray(a.files) || !a.files.length) return;
        key = 'dir|' + a.name + '|' + a.files.length + '|' + ((a.files[0] && a.files[0].name) || '');
        item = { k: 'dir', name: a.name, files: a.files, total: a.total || a.files.length, skipped: a.skipped || 0, sz: a.sz || 0, from: from };
      } else return;
      if (seen[key]) return;
      seen[key] = 1;
      out.push(item);
    };
    draftAtts.forEach((a) => add(a, 'draft'));
    const cur = curConv();
    const take = (cv, from) => {
      for (let i = cv.thread.length - 1; i >= 0; i--) {
        const m = cv.thread[i];
        if (m && m.att) m.att.forEach((a) => add(a, from));
      }
    };
    take(cur, 'conv');
    db.convs
      .filter((c) => c.id !== cur.id)
      .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))
      .slice(0, 10)
      .forEach((c) => take(c, 'old'));
    return out;
  }
  function atRoles(q) {
    const s = String(q || '').trim().toLowerCase();
    const cv = curConv();
    const packIds = (cv.pack && cv.pack.chars) || [];
    const rank = (c) => (packIds.indexOf(c.id) >= 0 ? packIds.indexOf(c.id) : (c.id === curId ? -1 : 10));
    const ranked = CHARS.slice().sort((a, b) => rank(a) - rank(b));
    const hit = s
      ? ranked.filter((c) => [c.name, c.cn, c.id, c.role].join(' ').toLowerCase().indexOf(s) >= 0)
      : ranked.slice(0, 5);
    return hit.slice(0, 10).map((c) => ({ act: 'role', id: c.id, name: c.name, char: c }));
  }
  function closeAt() {
    atState = null;
    if (els && els.at) {
      els.at.hidden = true;
      els.at.classList.remove('open');
    }
  }
  function atHi() {
    if (!els || !els.at || !atState) return;
    let active = null;
    els.atList.querySelectorAll('.wb-at-item').forEach((b) => {
      const on = Number(b.dataset.atI) === atState.idx;
      b.classList.toggle('on', on);
      if (on) active = b;
    });
    if (active && active.scrollIntoView) { try { active.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }
  /* ---------------- 插件斜杠命令（输入框行首 / 弹出菜单） ---------------- */
  function pluginCommands() { return window.PluginHost ? PluginHost.commandList() : []; }
  function closeCmd() {
    if (els && els.input && cmdState) cmdClosedFor = els.input.value;
    cmdState = null;
    if (els && els.cmd) { els.cmd.hidden = true; els.cmd.classList.remove('open'); }
  }
  function cmdHi() {
    if (!els || !els.cmd || !cmdState) return;
    let active = null;
    els.cmdList.querySelectorAll('.wb-cmd-item').forEach((b) => {
      const on = Number(b.dataset.cmdI) === cmdState.idx;
      b.classList.toggle('on', on);
      if (on) active = b;
    });
    if (active && active.scrollIntoView) { try { active.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }
  function cmdRender() {
    if (!els || !els.cmd || !cmdState) return;
    const items = cmdState.items;
    if (!items.length) { closeCmd(); return; }
    els.cmdList.innerHTML = items.map((it, i) =>
      '<button class="wb-at-item wb-cmd-item' + (i === cmdState.idx ? ' on' : '') + '" type="button" role="option" data-cmd-i="' + i + '" title="' + esc(it.usage || ('/' + it.name)) + '">' +
        '<span class="wb-at-ico">/</span>' +
        '<b>' + esc(it.name) + '</b><i>' + esc(it.desc || '（没有说明）') + '</i>' +
      '</button>'
    ).join('');
    els.cmd.hidden = false;
    els.cmd.classList.add('open');
  }
  function syncCmdMenu() {
    if (!els || !els.input) return;
    if (document.activeElement !== els.input || busy || (window.PackUI && PackUI.isPicking && PackUI.isPicking())) {
      if (cmdState) { cmdState = null; els.cmd.hidden = true; els.cmd.classList.remove('open'); }
      return;
    }
    const v = els.input.value;
    if (cmdState && cmdClosedFor === v) return;
    if (v !== cmdClosedFor) cmdClosedFor = '';
    const m = /^\/([^\s/]*)$/.exec(v);
    if (!m) {
      if (cmdState) { cmdState = null; els.cmd.hidden = true; els.cmd.classList.remove('open'); }
      return;
    }
    const q = m[1].toLowerCase();
    const items = pluginCommands().filter((it) => !q || it.name.toLowerCase().indexOf(q) >= 0 || (it.desc || '').toLowerCase().indexOf(q) >= 0).slice(0, 8);
    if (!items.length) {
      if (cmdState) { cmdState = null; els.cmd.hidden = true; els.cmd.classList.remove('open'); }
      return;
    }
    if (cmdState && cmdState.q === q && cmdState.items.length === items.length) return;
    cmdState = { items: items, idx: 0, q: q };
    cmdRender();
  }
  function cmdChoose() {
    if (!els || !cmdState || !cmdState.items.length) return;
    const it = cmdState.items[cmdState.idx];
    els.input.value = '/' + it.name + ' ';
    cmdClosedFor = '';
    cmdState = null;
    if (els.cmd) { els.cmd.hidden = true; els.cmd.classList.remove('open'); }
    try { els.input.focus({ preventScroll: true }); const n = els.input.value.length; els.input.setSelectionRange(n, n); } catch (e) {}
    resizeInput();
  }
  function applyCmdResult(r) {
    if (!r) return false;
    if (r.action === 'send') {
      els.input.value = '';
      resizeInput();
      cmdState = null;
      if (els.cmd) { els.cmd.hidden = true; els.cmd.classList.remove('open'); }
      send(r.text);
      return true;
    }
    if (r.action === 'insert') {
      els.input.value = r.text;
      resizeInput();
      try { els.input.focus({ preventScroll: true }); const n = els.input.value.length; els.input.setSelectionRange(n, n); } catch (e) {}
      return true;
    }
    if (r.action === 'toast') toast(r.text);
    els.input.value = '';
    resizeInput();
    cmdClosedFor = '';
    cmdState = null;
    if (els.cmd) { els.cmd.hidden = true; els.cmd.classList.remove('open'); }
    return true;
  }
  /* 回车 / 点发送：行首 / 命令交给插件（不发给模型），否则正常 send */
  /* 0.34：Alt+Enter（forceQueue）→ 排队到本轮结束；默认在忙时按发送 = 插话 */
  function submitInput(forceQueue) {
    if (!els) return;
    const text = els.input.value;
    if (window.PluginHost && /^\s*\//.test(text)) {
      const r = PluginHost.tryCommand(text);
      if (r && typeof r.then === 'function') {
        /* 0.18：命令在插件沙箱里执行，结果是异步回来的 */
        if (els.input) els.input.value = '';
        resizeInput();
        r.then(function (res) { if (res) applyCmdResult(res); });
        return;
      }
      if (r) { applyCmdResult(r); return; }
    }
    send(text, forceQueue ? { queue: true } : undefined);
  }

  function atRender() {
    if (!els || !els.at || !atState) return;
    const all = atFiles();
    const q = String(atState.q || '').toLowerCase();
    const roles = atRoles(atState.q);
    const files = all.filter((f) => !q || f.name.toLowerCase().indexOf(q) >= 0).slice(0, 8);
    const items = roles.slice();
    files.forEach((f) => items.push({ act: 'file', file: f }));
    items.push({ act: 'pick' });
    items.push({ act: 'pickdir' });
    atState.items = items;
    if (atState.idx >= items.length) atState.idx = 0;
    let group = '';
    const rows = items.map((it, i) => {
      const g = it.act === 'role' ? 'role' : (it.act === 'file' ? 'file' : 'act');
      let html = '';
      if (g !== group) {
        group = g;
        html += '<p class="wb-at-sec">' + (g === 'role' ? '角色 · 指名让 TA 接话' : (g === 'file' ? '引用文件 / 文件夹' : '从本机添加')) + '</p>';
      }
      const on = i === atState.idx ? ' on' : '';
      if (it.act === 'role') {
        const c = it.char;
        const live = !!(window.LLM && LLM.configured(c.id));
        html += '<button class="wb-at-item role' + on + '" type="button" data-at-i="' + i + '" title="' + esc('@' + c.name + ' · ' + c.cn + '（' + (live ? '已接通 API' : '离线人格') + '）') + '">' +
          '<span class="wb-at-ava"><img src="' + art(c.id) + '" alt="" draggable="false"><i class="' + (live ? 'live' : '') + '"></i></span>' +
          '<b>' + esc(c.name) + '</b><i>' + esc(c.cn + ' · 指名接话') + '</i></button>';
      } else if (it.act === 'pick') {
        html += '<button class="wb-at-item pick' + on + '" type="button" data-at-i="' + i + '">' +
          '<span class="wb-at-ico">＋</span><b>从本机选文件…</b><i>选完自动带上</i></button>';
      } else if (it.act === 'pickdir') {
        html += '<button class="wb-at-item pick' + on + '" type="button" data-at-i="' + i + '">' +
          '<span class="wb-at-ico">📁</span><b>从本机选文件夹…</b><i>读取其中的文本 / 代码文件</i></button>';
      } else {
        const f = it.file;
        const fromTxt = f.from === 'draft' ? '已带附件' : (f.from === 'old' ? '之前的对话' : '这段对话');
        const desc = f.k === 'img' ? ('图片' + (f.w ? ' ' + f.w + '×' + f.h : '')) : (f.k === 'dir' ? ((f.total || f.files.length) + ' 个文件') : fmtSize(f.sz));
        const ico = f.k === 'img' ? '🖼' : (f.k === 'dir' ? '📁' : '📄');
        html += '<button class="wb-at-item' + on + '" type="button" data-at-i="' + i + '" title="' + esc(f.name) + '">' +
          '<span class="wb-at-ico">' + ico + '</span>' +
          '<b>' + esc(f.name) + '</b><i>' + esc(fromTxt + ' · ' + desc) + '</i></button>';
      }
      return html;
    }).join('');
    let empty = '';
    if (!roles.length && !files.length) {
      empty = all.length
        ? '<p class="wb-at-empty">没有匹配「' + esc(atState.q) + '」的角色或文件</p>'
        : '<p class="wb-at-empty">没有匹配「' + esc(atState.q) + '」的角色 · 也可以从本机选文件 / 文件夹</p>';
    }
    els.atList.innerHTML = empty + rows;
    els.at.hidden = false;
    els.at.classList.add('open');
  }
  function syncAtMenu() {
    if (!els || !els.input) return;
    if (document.activeElement !== els.input) { if (atState) closeAt(); return; }
    const pos = els.input.selectionStart;
    if (pos == null || els.input.selectionEnd !== pos) { if (atState) closeAt(); return; }
    const before = els.input.value.slice(0, pos);
    const m = before.match(/(^|[\s(（\[【,，。:：、;；])[@＠]([^\s@＠]{0,26})$/);
    if (!m) { if (atState) closeAt(); return; }
    const start = pos - m[2].length - 1;
    const q = m[2];
    if (atState && atState.start === start && atState.q === q) return;
    atState = { start: start, end: pos, q: q, items: [], idx: 0 };
    atRender();
  }
  function atFlash() {
    if (!els || !els.input) return;
    els.input.classList.remove('at-flash');
    void els.input.offsetWidth;
    els.input.classList.add('at-flash');
    setTimeout(() => { if (els && els.input) els.input.classList.remove('at-flash'); }, 700);
  }
  function atInsert(range, piece) {
    if (!els || !range) return;
    const v = els.input.value;
    const start = Math.max(0, Math.min(range.start, range.end, v.length));
    const end = Math.max(start, Math.min(range.end, v.length));
    els.input.value = v.slice(0, start) + piece + v.slice(end);
    const caret = start + piece.length;
    try { els.input.focus({ preventScroll: true }); els.input.setSelectionRange(caret, caret); } catch (e) {}
    resizeInput();
  }
  function atUseFile(f, range) {
    if (!f) return;
    let blocked = false;
    const sameItem = (a) => {
      if (!a || a.k !== f.k || a.name !== f.name) return false;
      if (f.k === 'dir') {
        return !!(a.files && f.files && a.files.length === f.files.length &&
          ((a.files[0] && f.files[0]) ? a.files[0].name === f.files[0].name : true));
      }
      return a.data === f.data;
    };
    if (draftAtts.length >= MAX_ATT) {
      blocked = true;
      toast('一次最多带 ' + MAX_ATT + ' 个附件 · 只插入了名字');
    } else if (!draftAtts.some(sameItem)) {
      const item = { k: f.k, name: f.name };
      if (f.k === 'img') { item.data = f.data; item.sz = f.sz || f.data.length; item.w = f.w; item.h = f.h; }
      else if (f.k === 'text') { item.data = f.data; item.sz = f.sz || (f.data || '').length; }
      else if (f.k === 'dir') { item.files = f.files; item.total = f.total || f.files.length; item.skipped = f.skipped || 0; item.sz = f.sz || 0; }
      draftAtts.push(item);
      renderAtts();
    }
    atInsert(range, '@' + f.name + ' ');
    atFlash();
    if (!blocked) sfx('tap');
  }
  function atChoose() {
    if (!els || !atState || !atState.items.length) return;
    const it = atState.items[atState.idx];
    const range = { start: atState.start, end: atState.end };
    if (it.act === 'pick') {
      atPickRange = range;
      closeAt();
      if (els.atFile) {
        try { els.atFile.value = ''; els.atFile.click(); } catch (e) {}
      }
      return;
    }
    if (it.act === 'pickdir') {
      atPickRange = range;
      closeAt();
      if (els.atDir) {
        try { els.atDir.value = ''; els.atDir.click(); } catch (e) {}
      }
      return;
    }
    if (it.act === 'role') {
      closeAt();
      const c = getChar(it.id);
      atInsert(range, '@' + c.name + ' ');
      atFlash();
      if (it.id !== curId && !busy) {
        selectChar(it.id);
        toast('已指名 ' + c.name + ' 接话 · 这一句发给 TA');
      }
      return;
    }
    closeAt();
    atUseFile(it.file, range);
  }
  function onAtFilePicked() {
    if (!els || !els.atFile) return;
    const files = Array.prototype.slice.call(els.atFile.files || []);
    els.atFile.value = '';
    const range = atPickRange || { start: els.input.value.length, end: els.input.value.length };
    atPickRange = null;
    if (!files.length) {
      try { els.input.focus({ preventScroll: true }); } catch (e) {}
      return;
    }
    const names = files.map((f, i) => (f && f.name) || ('文件' + (i + 1)));
    atInsert(range, names.map((n) => '@' + n).join(' ') + ' ');
    addFiles(files, false);
    atFlash();
    try { els.input.focus({ preventScroll: true }); } catch (e) {}
  }

  /* 文件夹附件：只收文本 / 代码文件（跳过依赖目录、隐藏文件、体积过大的），总量封顶 */
  function readDirAtt(files, cb) {
    const first = files[0];
    const rel0 = (first && first.webkitRelativePath) || '';
    const slash = rel0.indexOf('/');
    const folder = slash > 0 ? rel0.slice(0, slash) : (first && first.name) || '文件夹';
    const picked = [];
    let skipped = 0;
    files.forEach((f) => {
      if (!f) return;
      const rel = String(f.webkitRelativePath || f.name || '');
      if (!rel) return;
      const base = rel.split('/').pop() || '';
      if (DIR_SKIP.test(rel)) return;
      if (base.charAt(0) === '.' || /^(thumbs\.db|desktop\.ini)$/i.test(base)) return;
      if (!DIR_TEXT_RE.test(base)) { skipped++; return; }
      if (f.size > 300 * 1024) { skipped++; return; }
      picked.push({ file: f, rel: rel });
    });
    picked.sort((a, b) => String(a.rel).localeCompare(String(b.rel)));
    const use = picked.slice(0, MAX_DIR_FILES);
    skipped += Math.max(0, picked.length - MAX_DIR_FILES);
    if (!use.length) { cb(null); return; }
    const out = [];
    let totalChars = 0;
    let idx = 0;
    function finish() {
      if (!out.length) { cb(null); return; }
      let sz = 0;
      out.forEach((x) => { sz += x.sz || 0; });
      cb({ k: 'dir', name: folder, files: out.slice(0, MAX_DIR_FILES), total: out.length, skipped: skipped, sz: sz });
    }
    function next() {
      if (idx >= use.length) { finish(); return; }
      const it = use[idx++];
      const reader = new FileReader();
      reader.onload = function () {
        const raw = String(reader.result || '');
        const remaining = Math.max(0, MAX_DIR_TOTAL - totalChars);
        if (remaining <= 0) { skipped++; if (idx >= use.length) finish(); else setTimeout(next, 0); return; }
        const cap = Math.min(MAX_DIR_FILE_CHARS, remaining);
        const data = raw.length > cap ? raw.slice(0, cap) + '\n…（已截断）' : raw;
        totalChars += data.length;
        const rel = it.rel;
        const relSlash = rel.indexOf('/');
        const inner = relSlash >= 0 ? rel.slice(relSlash + 1) : rel;
        out.push({ name: inner || rel, data: data, sz: it.file.size || raw.length });
        if (idx >= use.length) finish(); else setTimeout(next, 0);
      };
      reader.onerror = function () {
        skipped++;
        if (idx >= use.length) finish(); else setTimeout(next, 0);
      };
      reader.readAsText(it.file);
    }
    next();
  }
  function attachDirAtt(att) {
    if (!att) return false;
    const dup = draftAtts.some((a) => a.k === 'dir' && a.name === att.name && a.files.length === att.files.length &&
      ((a.files[0] && att.files[0]) ? a.files[0].name === att.files[0].name : true));
    if (draftAtts.length >= MAX_ATT) { toast('一次最多带 ' + MAX_ATT + ' 个附件'); return false; }
    if (dup) return false;
    draftAtts.push(att);
    renderAtts();
    toast('已带上文件夹「' + att.name + '」· ' + att.files.length + ' 个文件' + (att.skipped ? '（另有 ' + att.skipped + ' 个未包含）' : ''));
    return true;
  }
  function onAtDirPicked() {
    if (!els || !els.atDir) return;
    const files = Array.prototype.slice.call(els.atDir.files || []);
    els.atDir.value = '';
    const range = atPickRange || { start: els.input.value.length, end: els.input.value.length };
    atPickRange = null;
    const done = function (att) {
      if (!att) {
        toast('这个文件夹里没有可读取的文本 / 代码文件（已跳过依赖目录、图片和过大文件）');
        try { els.input.focus({ preventScroll: true }); } catch (e) {}
        return;
      }
      const accepted = attachDirAtt(att);
      atInsert(range, '@' + att.name + ' ');
      atFlash();
      if (!accepted && draftAtts.length >= MAX_ATT) toast('一次最多带 ' + MAX_ATT + ' 个附件 · 只插入了文件夹名字');
      try { els.input.focus({ preventScroll: true }); } catch (e) {}
    };
    if (!files.length) { done(null); return; }
    readDirAtt(files, done);
  }

  /* ---------------- 侧栏机柜余量 ---------------- */
  function updatePool() {
    if (!els) return;
    const res = window.Mind ? Mind.reserve() : 1024;
    if (els.poolVal) els.poolVal.textContent = String(res);
    if (els.poolBar) els.poolBar.style.width = Math.max(0, Math.min(100, (res / 1024) * 100)) + '%';
    const pool = $('#wbPool');
    if (pool) pool.classList.toggle('low', res < 1024);
  }

  /* ---------------- 打开 / 关闭 ---------------- */
  /* 打开卡包：新开一段带卡包的对话（当前这段还是空的就直接用它），由第一位成员先接话 */
  function openPack(id) {
    init();
    const pack = window.Packs ? Packs.get(id) : null;
    if (!pack || !pack.chars.length) { toast('这个卡包不见了'); return; }
    if (busy) { toast('等 TA 回完这一条再换卡包'); return; }
    const chars = pack.chars.filter(has).slice(0, MAX_PACK);
    if (!chars.length) { toast('卡包里的角色都不在名单里'); return; }
    const pk = { id: pack.id, name: pack.name, chars: chars };
    const cv = curConv();
    closePackMenu();
    closePickMenu();
    closeThinkPop();
    if (cv.thread.length) {
      const nc = blankConv();
      nc.pack = pk;
      db.convs.push(nc);
      db.cur = nc.id;
    } else {
      cv.pack = pk;
      delete cv.group;
      delete cv.packStowed;
      cv.at = Date.now();
    }
    curId = chars[0];
    db.last = curId;
    save();
    if (window.Packs) { try { Packs.setLast(pack.id); } catch (e) {} }
    open(curId);
    if (window.PluginHost) { try { PluginHost.emit('pack/open', { packId: pk.id, charId: curId }); } catch (e) {} }
    toast('🎴 卡包「' + pk.name + '」已打开 · 拖卡接力；卡包条上「换包」可直接切别的包，「群聊」让全包一起回');
  }
  function open(id) {
    init();
    if (has(id)) curId = id;
    db.last = curId;
    save();
    els.wb.hidden = false;
    void els.wb.offsetWidth;
    els.wb.classList.add('open');
    document.body.classList.add('overlay-open');
    document.body.classList.add('wb-open');
    opened = true;
    renderRoster();
    renderConvs();
    renderChat();
    syncWho();
    setBusy(busy);
    updatePool();
    if (window.Settings) { try { Settings.apply(); } catch (e) {} }
    if (window.Workspace) { try { Workspace.refreshBridge(); } catch (e) {} }
    if (window.Party && Party.onWorkbenchOpen) { try { Party.onWorkbenchOpen(); } catch (e) {} }
    sfx('open');
    setTimeout(function () { try { els.input.focus({ preventScroll: true }); } catch (e) {} }, 260);
  }

  function close() {
    if (!els || els.wb.hidden) return;
    cancelPerm();
    stopMic(true);
    closeAt();
    els.wb.classList.remove('open');
    setTimeout(function () {
      if (els.wb.classList.contains('open')) return;
      els.wb.hidden = true;
      document.body.classList.remove('wb-open');
      opened = false;
      try { if (window.Party && Party.hideDock) Party.hideDock(); } catch (e) {}
      lockSync();
      if (window.DeckUI) { try { DeckUI.focus(curId); } catch (e) {} }
    }, 240);
  }

  /* ---------------- 接口设置 ---------------- */
  function syncApiWhoOptions() {
    if (!els.apiWho) return;
    els.apiWho.innerHTML = CHARS.map((c) => {
      const liveMode = window.LLM && LLM.configured(c.id);
      return '<option value="' + c.id + '">' + esc(c.name) + ' · ' + (liveMode ? '已接通' : '离线') + '</option>';
    }).join('');
    els.apiWho.value = editingId || curId;
  }

  function fillApi() {
    if (!editingId) editingId = curId;
    syncApiWhoOptions();
    const api = LLM.api(editingId);
    const preset = LLM.PRESETS[api.preset] ? api.preset : 'custom';
    els.apiPreset.innerHTML = Object.keys(LLM.PRESETS).map((k) => '<option value="' + k + '">' + LLM.PRESETS[k].label + '</option>').join('');
    els.apiPreset.value = preset;
    if (els.apiProtocol) {
      els.apiProtocol.innerHTML = LLM.PROTOCOLS.map((k) => '<option value="' + k + '">' + esc(LLM.PROTOCOL_LABEL[k] || k) + '</option>').join('');
      els.apiProtocol.value = LLM.PROTOCOLS.indexOf(api.protocol) >= 0 ? api.protocol : 'openai';
    }
    if (els.apiVendor) {
      els.apiVendor.innerHTML = LLM.VENDORS.map((v) => '<option value="' + v.id + '">' + esc(v.label) + '</option>').join('');
      els.apiVendor.value = LLM.VENDORS.some((v) => v.id === api.vendor) ? api.vendor : 'auto';
    }
    els.apiBase.value = api.baseUrl || '';
    els.apiModel.value = api.model || '';
    els.apiKey.value = api.key || '';
    if (els.apiThink) els.apiThink.checked = api.think !== false;
    if (els.apiEffort) {
      els.apiEffort.value = api.effort || 'high';
      els.apiEffort.disabled = !(api.think !== false);
    }
    if (els.apiVision) els.apiVision.checked = !!api.vision;
    syncVendorField();
  }

  function syncVendorField() {
    if (!els || !els.apiVendor || !els.apiProtocol) return;
    const proto = els.apiProtocol.value;
    if (proto === 'openai' && (els.apiVendor.value === 'anthropic' || els.apiVendor.value === 'gemini')) els.apiVendor.value = 'auto';
    els.apiVendor.disabled = proto !== 'openai';
    if (els.apiVendorField) els.apiVendorField.classList.toggle('dim', proto !== 'openai');
    syncApiHint();
  }

  function syncApiHint() {
    if (!els || !els.apiHint) return;
    const base = els.apiBase.value.trim();
    const local = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1])[:/]/i.test(base);
    const proto = els.apiProtocol ? els.apiProtocol.value : 'openai';
    const vendor = els.apiVendor ? els.apiVendor.value : 'auto';
    const model = els.apiModel ? els.apiModel.value.trim() : '';
    const preview = !!(window.LLM && LLM.isPreviewPage && LLM.isPreviewPage());
    const effNote = (window.LLM && LLM.effortNote)
      ? LLM.effortNote({ preset: els.apiPreset.value, protocol: proto, vendor: vendor, baseUrl: base, model: model }) : '';
    els.apiHint.innerHTML =
      (local ? '检测到本机地址：通常不需要 API Key（Ollama 可直接填 <code>ollama</code>）。' : 'Key 只保存在这台设备的浏览器里；每个角色各存各的，退出重置不影响。请求由浏览器直接发往 <code>' + (base ? esc(base.replace(/\/+$/, '')) : '接口地址') + '</code>。<br>若服务商不支持浏览器跨域（CORS），可改用 Ollama / 自建代理。')
      + '<br><b>思考参数：</b>' + effNote
      + '<br><b>工具调用：</b>三种协议都支持 function calling；工作台会自动把可用工具（读写文件 / 命令 / 网页 / JS）发给支持工具调用的模型。'
      + (preview ? '<br><b>⚠ 当前是内置预览页：</b>预览服务的 <code>Content-Security-Policy</code> 只允许连本机地址，发往外部 API 的请求会被浏览器直接拦下（报 <code>Failed to fetch</code>，Key 不会被发出去）。接真 API 请<b>双击 index.html 用浏览器直接打开</b>（file:// 没有这层限制），或在文件夹里运行 <code>python -m http.server</code> 后访问 <code>http://127.0.0.1:8000</code>。<br>注意：预览页与双击打开是两套本地存档（<code>localStorage</code> 按来源隔离），接口配置和游戏进度不互通，需要在那边重新填一次 Key。' : '');
  }

  function openApi(forId) {
    editingId = (typeof forId === 'string' && has(forId)) ? forId : curId;
    fillApi();
    els.apiModal.hidden = false;
    void els.apiModal.offsetWidth;
    els.apiModal.classList.add('open');
    document.body.classList.add('overlay-open');
    sfx('open');
  }
  function closeApi() {
    if (!els || els.apiModal.hidden) return;
    els.apiModal.classList.remove('open');
    setTimeout(function () {
      if (els.apiModal.classList.contains('open')) return;
      els.apiModal.hidden = true;
      lockSync();
    }, 200);
  }

  /* ---------------- 插件桥（PluginHost 的 workbench 服务） ---------------- */
  function wbGetInput() { return els && els.input ? els.input.value : ''; }
  function wbSetInput(text) {
    if (!els || !els.input) return;
    els.input.value = String(text == null ? '' : text);
    resizeInput();
    try { els.input.focus({ preventScroll: true }); const n = els.input.value.length; els.input.setSelectionRange(n, n); } catch (e) {}
    syncAtMenu();
    if (typeof syncCmdMenu === 'function') syncCmdMenu();
  }
  function wbAppendInput(text) {
    if (!els || !els.input) return;
    const add = String(text == null ? '' : text);
    const v = els.input.value;
    els.input.value = v + (v && !/\s$/.test(v) && !/^\s/.test(add) ? ' ' : '') + add;
    resizeInput();
    try { els.input.focus({ preventScroll: true }); const n = els.input.value.length; els.input.setSelectionRange(n, n); } catch (e) {}
  }
  function wbSendText(text) { if (!els) return; send(String(text == null ? '' : text)); }
  /* 0.34：插件也能插话（只在 AI 正在干活且当前就在那段对话时生效；否则返回 false，调用方可改调 sendText 排队） */
  function wbSteerText(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t || !canSteerNow()) return false;
    return steerNow(t);
  }

  return {
    open: open,
    openPack: openPack,
    bridge: {
      getInput: wbGetInput, setInput: wbSetInput, appendInput: wbAppendInput, sendText: wbSendText, steerText: wbSteerText,
      charId: function () { return curId; },
      open: open,
      isOpen: function () { return !!(els && els.wb && !els.wb.hidden); },
      toast: toast
    },
    close: close,
    stopReply: stopReply,
    openApiFor: function (id) { openApi(id); },
    receivePartyFile: receivePartyFile,
    syncPackName: syncPackName,
    isOpen: function () { return !!(els && els.wb && !els.wb.hidden); },
    hasApiModal: function () { return !!(els && els.apiModal && !els.apiModal.hidden); },
    getChar: function () { return curId; },
    _debug: {
      send: send,
      thread: function () { return curConv().thread; },
      steer: steerNow,
      canSteer: canSteerNow,
      leftoverSteer: function () { return leftoverSteer.slice(); },
      select: selectChar,
      newConv: newConversation,
      switchConv: switchConv,
      deleteConv: deleteConv,
      attachFiles: addFiles,
      atts: function () { return draftAtts.slice(); },
      at: function () {
        return atState ? {
          q: atState.q, idx: atState.idx, start: atState.start, end: atState.end,
          items: atState.items.map((it) => {
            if (it.act === 'role') return { act: 'role', id: it.id, name: it.name };
            if (it.act === 'file') return { act: 'file', name: it.file.name, k: it.file.k, from: it.file.from };
            return { act: it.act };
          })
        } : null;
      },
      atFiles: atFiles,
      atInsert: atInsert,
      openPack: openPack,
      openApiFor: function (id) { openApi(id); },
      closePack: closePack,
      expandPack: expandPack,
      dropPack: dropPack,
      switchPack: switchPack,
      toggleGroup: toggleGroup,
      togglePickMenu: togglePickMenu,
      renameConv: function (id, name) { const r = renameConv(id, name); if (r.ok && els) renderConvs(); return r; },
      startConvRename: beginConvRename,
      startPackRename: startPackRename,
      handoff: handoff,
      useCard: useCardInCompose,
      mentioned: mentionedChar,
      packState: function () { const cv = curConv(); return { pack: cv.pack || null, conv: cv.id, curId: curId, busy: busy, group: !!cv.group, stowed: !!cv.packStowed, groupOn: groupOn(cv), pickShown: !!(els && els.packPick && !els.packPick.hidden), pickOpen: !!(els && els.packPickMenu && !els.packPickMenu.hidden) }; },
      micOn: function () { return micOn; },
      cmd: function () { return cmdState ? { q: cmdState.q, idx: cmdState.idx, items: cmdState.items.map((it) => it.name) } : null; },
      submitInput: submitInput,
      handleDropData: function (dt) { if (!debugDropHandler) return 'no_handler'; debugDropHandler(dt); return 'ok'; },
      stopReply: stopReply,
      buildContext: buildContext,
      ctxUsage: ctxUsage,
      paintCtx: paintCtxMeter,
      openCtxPop: openCtxPop,
      closeCtxPop: closeCtxPop,
      setCtxWindow: setCtxWindow,
      openImg: openImg,
      rerenderChat: renderChat,
      msgPlain: msgPlain,
      regenerate: regenerate,
      editUserMsg: editUserMsg,
      exportConv: exportConv,
      convToMarkdown: convToMarkdown,
      speak: function (text) { return speak(text, null); },
      stopSpeak: stopSpeak,
      petSayAi: petSayAi,
      renderBlocks: function (m) { return buildMsg(m); },
      bridge: { getInput: wbGetInput, setInput: wbSetInput, appendInput: wbAppendInput },
      state: function () { return { curId: curId, busy: busy, db: db, editingId: editingId, conv: curConv().id, input: els && els.input ? els.input.value : '' }; }
    }
  };
})();
