/* =========================================================
   桌宠 · 大肥鱼（独立透明窗口渲染进程）
   - 形象与动作：desktop/clips/*.webm（透明 WebM，自备）；没有视频或加载失败时显示 pet-fallback.svg 静态占位
   - 状态：待机呼吸 / 睡觉 / 拖动 / 干活思考·写码 / 点击反应 / 回复开心·出错
   - 与主窗口联动：AI 干活时切到工作动作、回复好后切到开心动作并念出回复摘要
   - 桌宠说话：AI 请求（由工作台用已配置的模型生成一句话）→ 气泡显示
   ========================================================= */
(function () {
  'use strict';
  var PD = window.PETDESK;
  if (!PD) return;

  var CLIP = {
    idle: 'idle_breathing',
    drag: 'drag_dragged_in_midair',
    sleep: 'daily_quick_nap',
    think: 'work_deep_thought',
    code: 'work_coding',
    notes: 'work_taking_notes',
    replyOk: ['clicks_cheerful_wave', 'clicks_happy_hop', 'special_blue_whale_appears', 'clicks_arrival_wave'],
    replyErr: 'daily_startled_awake',
    click: ['clicks_arrival_wave', 'clicks_cheerful_wave', 'clicks_happy_hop', 'clicks_shy_surprise', 'clicks_tsundere_pout', 'clicks_ticklish_giggle', 'daily_maid_curtsy'],
    ambient: ['turn_looking_around', 'daily_big_stretch', 'daily_gentle_spin', 'daily_maid_curtsy', 'special_whale_bubbles', 'special_whale_tail_slap', 'memes_eating_tokens', 'music_light_sway_dance', 'food_eating_rice', 'daily_sleepy_yawn', 'daily_attentive_listening', 'clicks_ticklish_giggle']
  };
  var TOOL_CLIP = {
    list_dir: 'work_taking_notes', read_file: 'work_taking_notes', write_file: 'work_coding', edit_file: 'work_coding',
    delete_file: 'work_taking_notes', move_file: 'work_taking_notes', search_files: 'work_taking_notes',
    run_command: 'work_coding', web_fetch: 'work_deep_thought', web_search: 'work_deep_thought',
    run_js: 'work_coding', update_todos: 'work_taking_notes'
  };
  var TOOL_CN = {
    list_dir: '翻文件夹', read_file: '翻文件', write_file: '写文件', edit_file: '改文件',
    delete_file: '整理文件', move_file: '整理文件', search_files: '找东西', run_command: '跑命令',
    web_fetch: '看网页', web_search: '查资料', run_js: '算东西', update_todos: '排计划'
  };
  var CLICK_LINES = [
    '喵——不是，鲸鱼！', '别戳啦，尾巴要甩了。', '摸鱼被我抓到了？', '我在看着你哦。',
    '要不要把任务丢给工作台？', '点我两下就能打开工作台。', '拖我去你想待的角落吧。', '今天的 token 好吃吗？'
  ];
  var OK_LINES = ['回复好啦，快去看！', '搞定！', '办完了，去工作台看看。', '做好了～'];
  var FAIL_LINES = ['呜…出错了，去看看设置吧。', '这一步没走通呢。', '接口好像没接通…'];
  var IDLE_LINES = [
    '今天也把活交给我吧。', '别盯太久屏幕，眨眨眼。', '我在这儿守着，你安心忙。',
    '要不要喝口水？', '有任务就丢给工作台。', '坐久了记得伸个懒腰。', '我靠着你的桌面打个盹。'
  ];

  var cfg = { idleTalk: true, locked: false };

  var vids = [document.getElementById('v0'), document.getElementById('v1')];
  var fbEl = document.getElementById('petFallback');
  var noClips = false;        // 没有动作视频 → 用静态占位图
  var bubbleEl = document.getElementById('bubble');
  var fxEl = document.getElementById('fx');
  var zzzEl = document.getElementById('zzz');
  var hit = document.getElementById('petHit');

  var curIdx = 0;
  var curName = '';
  var playToken = 0;
  var mode = 'idle';        // idle | sleep | drag
  var busy = false;         // AI 正在干活
  var workClip = CLIP.think;
  var dragging = false;
  var drag = null;
  var hover = false;
  var clickTimer = 0;
  var bubbleTimer = 0;
  var nowFn = function () { return performance.now(); };
  var startedAt = nowFn();
  var lastInteract = startedAt;
  var lastAmbient = startedAt + 9000;
  var nextAmbientGap = 15000 + Math.random() * 9000;
  var lastTalk = startedAt;
  var lastToolTalk = 0;

  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function now() { return nowFn(); }

  /* 0.23.1 尺寸：窗口按 scale 缩放（基准 480×330），视频用百分比跟随窗口；--k 以 480 宽为 1，迷你档下限 0.68 */
  function fitScale() {
    try { document.documentElement.style.setProperty('--k', String(Math.max(0.68, window.innerWidth / 480))); } catch (e) {}
  }
  window.addEventListener('resize', fitScale);
  fitScale();

  function say(text, ms) {
    text = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, 76);
    if (!text) return;
    bubbleEl.textContent = text;
    bubbleEl.classList.add('show');
    lastTalk = now();
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(function () { bubbleEl.classList.remove('show'); }, Math.max(1500, ms || 3200));
  }
  function burst(chars, n) {
    for (var i = 0; i < n; i++) {
      var s = document.createElement('span');
      s.className = 'p';
      s.textContent = chars[Math.floor(Math.random() * chars.length)];
      s.style.fontSize = (12 + Math.floor(Math.random() * 8)) + 'px';
      s.style.color = ['#ff8fb3', '#ffd45c', '#9fd8ff', '#a8f0cf'][Math.floor(Math.random() * 4)];
      s.style.setProperty('--dx', (Math.round(Math.random() * 70 - 35)) + 'px');
      s.style.setProperty('--dy', (-34 - Math.round(Math.random() * 30)) + 'px');
      s.style.setProperty('--r', (Math.round(Math.random() * 40 - 20)) + 'deg');
      s.style.animationDelay = (i * 70) + 'ms';
      fxEl.appendChild(s);
      (function (el) { setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1300); })(s);
    }
  }
  function wake() {
    lastInteract = now();
    if (mode === 'sleep') mode = 'idle';
    zzzEl.hidden = true;
  }

  /* ---------------- 视频片段播放（双视频交叉淡入） ---------------- */
  function baseName() {
    if (dragging) return CLIP.drag;
    if (busy) return workClip || CLIP.think;
    if (mode === 'sleep') return CLIP.sleep;
    return CLIP.idle;
  }
  function playBase() { play(baseName(), { loop: true }); }

  function useFallback() {
    if (noClips) return;
    noClips = true;
    try { vids[0].pause(); vids[1].pause(); } catch (e) {}
    if (fbEl) { fbEl.setAttribute('data-state', baseName()); fbEl.hidden = false; fbEl.classList.add('on'); }
  }
  function play(name, opts) {
    opts = opts || {};
    var loop = !!opts.loop;
    var token = ++playToken;
    if (noClips) {
      if (fbEl) fbEl.setAttribute('data-state', String(name || ''));
      if (opts.then) setTimeout(opts.then, 900);
      return;
    }
    var cur = vids[curIdx], nxt = vids[1 - curIdx];
    var src = 'clips/' + name + '.webm';
    curName = name;
    nxt.loop = loop;
    nxt.onended = function () { if (token === playToken) { if (opts.then) opts.then(); else playBase(); } };
    var setSrc = nxt.getAttribute('data-src') !== src;
    if (setSrc) { nxt.src = src; nxt.setAttribute('data-src', src); }

    var begin = function () {
      if (token !== playToken) return;
      try {
        var at = 0;
        if (opts.startFrac && isFinite(nxt.duration) && nxt.duration > 1.5) {
          at = Math.max(0, Math.min(nxt.duration - 1.2, nxt.duration * opts.startFrac));
        }
        nxt.currentTime = at;
      } catch (e) {}
      var p = null;
      try { p = nxt.play(); } catch (e) {}
      if (p && p.catch) p.catch(function () {});
      nxt.classList.add('on');
      cur.classList.remove('on');
      curIdx = 1 - curIdx;
      setTimeout(function () { try { cur.pause(); } catch (e) {} }, 260);
    };

    if (setSrc) {
      var onMeta = function () { nxt.removeEventListener('loadedmetadata', onMeta); begin(); };
      nxt.addEventListener('loadedmetadata', onMeta);
      var onFail = function () { if (token === playToken && !noClips) useFallback(); };
      nxt.addEventListener('error', onFail, { once: true });
      /* 视频文件缺失时有的内核不触发 error：超时仍没元数据就切占位图 */
      setTimeout(function () { if (token === playToken && !noClips && (nxt.readyState < 1 || !nxt.videoWidth)) useFallback(); }, 2200);
      try { nxt.load(); } catch (e) {}
    } else if (nxt.readyState >= 1) {
      begin();
    } else {
      var onMeta2 = function () { nxt.removeEventListener('loadedmetadata', onMeta2); begin(); };
      nxt.addEventListener('loadedmetadata', onMeta2);
    }

    if (opts.maxMs) {
      setTimeout(function () { if (token === playToken) playBase(); }, opts.maxMs);
    }
  }
  /* 一次性动作：从片段约 1/4 处开始播，避开开头静止段；最多播 5~6 秒后回基础状态 */
  function react(name, maxMs) {
    play(name, { loop: false, startFrac: 0.26, maxMs: maxMs || 5600 });
  }

  /* ---------------- 与主窗口的事件联动 ---------------- */
  PD.onEvent(function (d) {
    if (!d || !d.type) return;
    var t = now();
    if (d.type === 'busy') {
      busy = true; wake();
      workClip = CLIP.think;
      playBase();
      if (t - lastTalk > 18000) say(d.name ? (d.name + ' 在忙…') : '在干活呢…', 2200);
    } else if (d.type === 'tool') {
      if (busy && t - lastToolTalk > 3800) {
        lastToolTalk = t;
        workClip = TOOL_CLIP[d.name] || CLIP.code;
        playBase();
        say('正在' + (TOOL_CN[d.name] || '用工具') + '…', 2000);
      }
    } else if (d.type === 'reply') {
      busy = false; wake();
      if (d.ok === false) {
        react(CLIP.replyErr, 4200);
        burst(['✧', '…'], 2);
        say(pick(FAIL_LINES), 3200);
      } else {
        react(pick(CLIP.replyOk), 5400);
        burst(['♥', '✧', '★', '♪'], 4);
        say(d.line ? String(d.line) : pick(OK_LINES), d.line ? 6200 : 3200);
      }
    } else if (d.type === 'idle') {
      busy = false;
      if (!dragging) playBase();
    } else if (d.type === 'say') {
      wake();
      say(d.text, 4200);
      if (!busy && !dragging && mode === 'idle') react('daily_attentive_listening', 4200);
    }
  });
  PD.onSayNow(function () {
    wake();
    burst(['♪', '♥'], 3);
    say(pick(CLICK_LINES), 3000);
    if (!busy && !dragging && mode !== 'sleep') react(pick(CLIP.click), 5200);
  });
  PD.onConfig(function (c) {
    if (!c) return;
    cfg = Object.assign(cfg, c);
    if (cfg.locked) { hover = false; PD.interactive(false); }
  });

  /* ---------------- 交互 ---------------- */
  function overHit(x, y) {
    var r = hit.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  function setHover(v) {
    if (cfg.locked) v = false;
    if (v === hover) return;
    hover = v;
    PD.interactive(v);
  }
  window.addEventListener('mousemove', function (e) { if (!dragging) setHover(overHit(e.clientX, e.clientY)); });
  window.addEventListener('mouseleave', function () { if (!dragging) setHover(false); });

  function reactClick() {
    wake();
    if (mode === 'sleep') playBase();
    burst(['♥', '✧', '♪'], 2 + Math.floor(Math.random() * 2));
    say(pick(CLICK_LINES), 2800);
    if (!busy && !dragging) react(pick(CLIP.click), 5200);
  }

  hit.addEventListener('pointerdown', function (e) {
    if (cfg.locked || e.button !== 0) return;
    wake();
    var pos = PD.pos() || { x: 0, y: 0 };
    drag = {
      id: e.pointerId, ox: e.screenX - pos.x, oy: e.screenY - pos.y,
      sx: e.screenX, sy: e.screenY, x: pos.x, y: pos.y, moved: false, raf: 0
    };
    try { hit.setPointerCapture(e.pointerId); } catch (err) {}
  });
  hit.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      /* 阈值调大：长按 / 手抖不超过 9px 不算拖动，避免误拖与窗口漂移 */
      if (Math.abs(e.screenX - drag.sx) + Math.abs(e.screenY - drag.sy) > 9) {
        drag.moved = true; dragging = true; hit.classList.add('dragging');
        if (mode === 'sleep') mode = 'idle';
        playBase();
      }
    }
    if (drag.moved) {
      drag.x = e.screenX - drag.ox;
      drag.y = e.screenY - drag.oy;
      var d = drag;
      if (!d.raf) {
        d.raf = requestAnimationFrame(function () {
          d.raf = 0;
          if (drag === d && d.moved) PD.move(d.x, d.y);
        });
      }
    }
  });
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var d = drag; drag = null;
    if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; }
    try { hit.releasePointerCapture(d.id); } catch (err) {}
    var wasMoved = d.moved;
    dragging = false; hit.classList.remove('dragging');
    if (wasMoved) {
      PD.move(d.x, d.y);
      setTimeout(function () { PD.savePos(); }, 60);
      lastInteract = now();
      playBase();
    } else if (!e || e.type !== 'pointercancel') {
      if (e && e.detail >= 2) return;
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = setTimeout(function () { clickTimer = 0; reactClick(); }, 200);
    }
    setHover(overHit((e && e.clientX) || -1, (e && e.clientY) || -1));
  }
  hit.addEventListener('pointerup', endDrag);
  hit.addEventListener('pointercancel', endDrag);
  hit.addEventListener('dblclick', function (e) {
    e.preventDefault();
    if (cfg.locked) return;
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = 0; }
    wake();
    burst(['♥', '!'], 3);
    say('来啦！', 1800);
    PD.openMain();
  });
  hit.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    if (cfg.locked) return;
    wake();
    PD.menu();
  });

  /* ---------------- 待机循环：打盹 / 随机小动作 / 偶尔说话 ---------------- */
  function tick() {
    var t = now();
    if (!busy && !dragging) {
      if (mode === 'idle' && t - lastInteract > 90000) {
        mode = 'sleep';
        zzzEl.hidden = false;
        playBase();
      }
      if (mode === 'idle' && t - lastInteract > 3000 && t > lastAmbient) {
        lastAmbient = t + nextAmbientGap;
        nextAmbientGap = 15000 + Math.random() * 15000;
        react(pick(CLIP.ambient), 6800);
      }
      if (mode === 'idle' && cfg.idleTalk && t - lastTalk > 52000 && t - lastInteract > 16000) {
        say(pick(IDLE_LINES), 3400);
      }
    }
    zzzEl.hidden = mode !== 'sleep';
    /* 兜底：若当前动作被系统 / 电源策略暂停而仍处于显示状态，自动续播 */
    var av = vids[curIdx];
    if (av && av.classList.contains('on') && av.paused && !av.ended) {
      try { var pp = av.play(); if (pp && pp.catch) pp.catch(function () {}); } catch (e) {}
    }
    requestAnimationFrame(tick);
  }

  /* ---------------- 启动 ---------------- */
  try {
    var initCfg = PD.get();
    if (initCfg) cfg = Object.assign(cfg, initCfg);
  } catch (e) {}
  if (cfg.locked) { try { PD.interactive(false); } catch (e) {} }
  /* 首次先播一段待机（若视频就绪），随后进场挥个手 */
  playBase();
  setTimeout(function () {
    if (!busy && !dragging && mode === 'idle') react('clicks_arrival_wave', 4800);
  }, 900);
  requestAnimationFrame(tick);
})();
