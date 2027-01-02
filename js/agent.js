/* =========================================================
   AI 工作台 · Agent 循环（0.13）
   AI 助手（Agent）：多步工具调用，直到给出最终答复
     - 工具：list_dir / read_file / write_file / edit_file / delete_file / move_file /
             search_files / run_command / web_fetch / web_search / run_js / update_todos
     - 每一步：模型流式输出文本 + 思考 + toolCalls → 依次执行工具 → 结果回填 → 下一步
     - 消息里的「块」（blocks）：text（Markdown）/ tool（可展开的执行卡片）/ todos（清单）
     - 任何阶段可停止；模型输出被截断（finishReason = length）时标记 truncated
     - 0.34：运行中可「插话」（Agent.steer(text)）——正在流式输出时打断当前请求，其余在下一次模型调用前注入，
       以 user 消息进入上下文并立即生效（onSteer 回调由界面接上新的回复气泡）；没来得及消费的随结果 steerLeft 交还
   ========================================================= */
window.Agent = (function () {
  'use strict';

  const MAX_STEPS = 48;         // 单段默认最多工具步数（0.14：8 → 24；0.24：24 → 48，可在设置 → 智能体里改 4–200）
  const MAX_STEPS_CAP = 200;
  const MIN_STEPS = 4;
  const MAX_AUTO_SEG = 6;       // 0.24：一段到顶后自动续段的最多次数（默认 6 段 → 48×7 = 336，硬顶 300 步）
  const TOTAL_HARD_CAP = 300;   // 单轮总步数硬顶（自动续段与手动设置都算在内）
  const RES_STORE = 1800;      // 存进对话历史（localStorage）的工具结果上限
  const RES_CTX = 12000;       // 本次循环内回传给模型的工具结果上限
  const MAX_TODOS = 20;

  function maxSteps() {
    let n = MAX_STEPS;
    try {
      if (window.Settings && Settings.get && Settings.get().agent) n = Number(Settings.get().agent.maxSteps) || MAX_STEPS;
    } catch (e) {}
    return Math.max(MIN_STEPS, Math.min(MAX_STEPS_CAP, Math.round(n)));
  }
  function autoContinueOn() {
    try {
      if (window.Settings && Settings.get && Settings.get().agent) return Settings.get().agent.autoContinue !== false;
    } catch (e) {}
    return true;
  }

  const S = (name, description, properties, required) => ({
    type: 'function',
    function: { name: name, description: description, parameters: { type: 'object', properties: properties || {}, required: required || [] } }
  });

  const TOOLS = [
    S('list_dir', '列出工作区某个目录下的文件与子目录（相对工作区根目录）。不传 path 则列根目录。', {
      path: { type: 'string', description: '相对工作区根目录的目录路径，如 "src"；留空表示根目录' },
      depth: { type: 'integer', description: '递归深度 1-4，默认 2' }
    }, []),
    S('read_file', '读取工作区里的文本文件，返回带行号的内容（可分段读大文件）。写/改文件前先读。', {
      path: { type: 'string', description: '相对工作区根目录的文件路径，如 "src/main.py"' },
      offset: { type: 'integer', description: '起始行号（从 1 开始，默认 1）' },
      limit: { type: 'integer', description: '最多读多少行（默认 160，最大 600）' }
    }, ['path']),
    S('write_file', '创建或整体覆盖一个文件（自动建目录）。写新文件、大段代码或整篇文本都用它，不要把大段代码直接贴进聊天。默认写 UTF-8 文本；传 encoding:"base64" 可写二进制（图片 / PDF / zip 等，content 放 base64 字符串）。', {
      path: { type: 'string', description: '相对工作区根目录的文件路径' },
      content: { type: 'string', description: '完整文件内容（UTF-8 文本；encoding=base64 时为 base64 字符串）' },
      encoding: { type: 'string', enum: ['utf8', 'base64'], description: '可选：base64 = 把 content 当作 base64 解码后写成二进制文件（默认 utf8 文本）' }
    }, ['path', 'content']),
    S('edit_file', '对已有文本文件做精确字符串替换。old_string 必须与原文完全一致（含缩进与换行）；默认要求只匹配 1 处，多处替换请传 replace_all=true。', {
      path: { type: 'string', description: '相对工作区根目录的文件路径' },
      old_string: { type: 'string', description: '要被替换的原文片段（先 read_file 确认）' },
      new_string: { type: 'string', description: '替换后的新内容' },
      replace_all: { type: 'boolean', description: '是否替换所有匹配（默认 false）' }
    }, ['path', 'old_string', 'new_string']),
    S('delete_file', '删除工作区里的一个文件或目录（目录会递归删除，慎用）。', {
      path: { type: 'string', description: '相对工作区根目录的路径' }
    }, ['path']),
    S('move_file', '移动或重命名文件 / 目录（目标已存在会报错）。', {
      from: { type: 'string', description: '原路径（相对根目录）' },
      to: { type: 'string', description: '新路径（相对根目录）' }
    }, ['from', 'to']),
    S('search_files', '在工作区文件里按正则（或普通文本）搜索匹配行，返回 路径:行号:内容。', {
      pattern: { type: 'string', description: '要搜索的文本或正则表达式' },
      path: { type: 'string', description: '限定目录或文件（可选）' },
      glob: { type: 'string', description: '按文件名通配过滤，如 "*.js" 或 "*.py"（可选）' },
      ignore_case: { type: 'boolean', description: '忽略大小写（可选）' },
      max: { type: 'integer', description: '最多返回多少条（默认 60）' }
    }, ['pattern']),
    S('run_command', '在工作区根目录执行 shell 命令并返回 stdout / stderr / 退出码。需要本地桥接已连接；Windows 下通常是 PowerShell 或 Git Bash（看系统提示里的命令环境）。每条命令都是新进程；想保留 cwd / 变量就传同一个 session 名（持久 shell 会话，像开着同一个终端）。', {
      command: { type: 'string', description: '要执行的命令' },
      timeout: { type: 'integer', description: '超时秒数（默认 60，最大 300）' },
      cwd: { type: 'string', description: '可选：工作区内的子目录作为工作目录（相对路径）' },
      session: { type: 'string', description: '可选：持久 shell 会话名（如 "dev"）。同名命令共享 cwd / 环境变量；不传则每条新起进程' }
    }, ['command']),
    S('web_fetch', '抓取一个 http/https 网页或接口，返回状态码、标题与正文（HTML 会转成可读文本）。连接本地桥接后不受跨域限制。', {
      url: { type: 'string', description: '要抓取的完整网址' }
    }, ['url']),
    S('web_search', '用搜索引擎查资料（DuckDuckGo），返回标题、链接与摘要。需要本地桥接已连接。', {
      query: { type: 'string', description: '搜索关键词' },
      count: { type: 'integer', description: '返回条数 1-10（默认 6）' }
    }, ['query']),
    S('run_js', '在浏览器沙箱 Worker 里执行一段 JavaScript（可用 console.log，支持 await），适合不依赖本地 shell 的数学计算、文本处理、数据转换。', {
      code: { type: 'string', description: 'JavaScript 代码；可用 console.log 输出，return / 最后一个表达式值为结果' }
    }, ['code']),
    S('check_page', '在应用内置的隐藏 iframe 里真实渲染工作区里的一个 .html 网页（自动内联 / 解析同工作区的 JS、CSS、图片，并用虚拟文件表接管脚本里动态加载的相对资源），等待一会后返回：脚本报错、Promise 异常、资源加载失败、工作区里缺失的文件、外部资源是否卡住、页面可见文字与元素统计（canvas / button 等）、WebGL 是否可用。写完 / 改完网页后用它在几秒内验证并修错；比只做静态检查靠谱，也比自己启动无头浏览器快得多、省内存。', {
      path: { type: 'string', description: '工作区里的 .html / .htm 文件路径，如 "index.html"' },
      wait_ms: { type: 'integer', description: '页面加载后再等多少毫秒收集结果（默认 2500，范围 500–8000）' }
    }, ['path']),
    S('update_todos', '更新任务待办清单（多步任务开始前先列出来，做完一项就更新状态）。传完整清单覆盖旧清单。', {
      todos: {
        type: 'array',
        description: '待办列表',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '任务描述' },
            status: { type: 'string', enum: ['pending', 'in_progress', 'done'], description: '状态' }
          },
          required: ['text', 'status']
        }
      }
    }, ['todos']),
    S('snapshot_workspace', '给当前工作区创建一个全量快照（回滚基点）。写文件 / 改文件 / 删文件 / 移动文件 / 跑命令前系统会自动快照；大改动前或用户要求时也可手动创建。', {
      label: { type: 'string', description: '快照名称（可选，如「改动前」）' }
    }, []),
    S('list_snapshots', '列出可回滚的文件快照（最新的在前），返回快照 id、时间、名称、类型与涉及文件。', {
      limit: { type: 'integer', description: '最多返回几条（默认 12）' }
    }, []),
    S('rollback_snapshot', '把工作区回滚到某份快照（传 id；不传 = 最新一份）。恢复被改 / 删的文件，并删除快照之后新增的文件。操作有副作用，只在确实需要撤销时用。', {
      id: { type: 'string', description: '快照 id（来自 list_snapshots 或工具返回里的 snapshot id）' }
    }, []),
    S('dispatch_subagent', '把 1–4 个互相独立的子任务并行交给子 Agent 去干（各自有独立上下文与工具循环，最多 10 步），全部完成后汇总结果返回。适合同时查多项资料、分别写几个互不相关的文件、对比多个方案等；子任务之间不能有先后依赖，也不要改同一个文件。会多次调用模型、消耗更多接口额度；子任务里不能再派发子任务。', {
      tasks: {
        type: 'array',
        description: '子任务列表（1–4 个）',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '子任务短标题（用于汇总展示）' },
            prompt: { type: 'string', description: '交给这个子 Agent 的完整指令（它看不到当前对话，必须自包含）' }
          },
          required: ['prompt']
        }
      }
    }, ['tasks']),
    S('run_node', '用 Node.js 运行时执行工作区里的 .js（或内联代码）——可以 `node --check` 做语法检查、跑测试 / 脚本 / 构建工具。桌面端用内置 Node（不用另装），网页版需要本机 PATH 有 node；找不到会直接告诉你。', {
      path: { type: 'string', description: '工作区里的 .js / .mjs / .cjs 文件路径（与 code 二选一）' },
      code: { type: 'string', description: '内联 JS 代码（用 node -e 执行）' },
      options: { type: 'array', items: { type: 'string' }, description: '放在脚本前的 Node 选项，如 ["--check"] 语法检查、["--test"] 跑测试' },
      args: { type: 'array', items: { type: 'string' }, description: '传给脚本的参数' },
      cwd: { type: 'string', description: '工作区内的子目录作为工作目录（可选）' },
      timeout: { type: 'integer', description: '超时秒数（默认 60，最大 300）' }
    }, []),
    S('run_python', '用 Python 3 执行工作区里的 .py（或内联代码）——跑测试、验证脚本、处理数据。会自动跳过 WindowsApps 的 python 存根，找真正可用的解释器（PATH / py 启动器 / 常见安装目录）；这台机器没有 Python 时会明确告诉你。', {
      path: { type: 'string', description: '工作区里的 .py 文件路径（与 code 二选一）' },
      code: { type: 'string', description: '内联 Python 代码（用 python -c 执行）' },
      options: { type: 'array', items: { type: 'string' }, description: 'Python 选项（如 ["-X", "utf8"]）' },
      args: { type: 'array', items: { type: 'string' }, description: '传给脚本的参数' },
      cwd: { type: 'string', description: '工作区内的子目录（可选）' },
      timeout: { type: 'integer', description: '超时秒数（默认 60，最大 300）' }
    }, []),
    S('job', '后台任务管理（长时间运行的命令 / 本地服务 / 构建）：action=start 传 command（+ name、cwd）→ 返回 id，输出落盘、不阻塞；action=poll 传 id 取当前输出与状态；action=wait 等它结束（timeout 秒，最多 120）；action=stop 终止（含子进程树）；action=list 列出所有任务。每条命令都在新进程里跑、想保留目录 / 变量就用 run_command 的 session。', {
      action: { type: 'string', enum: ['start', 'list', 'poll', 'wait', 'stop'], description: '操作' },
      command: { type: 'string', description: 'action=start 时要执行的命令' },
      name: { type: 'string', description: '任务名称（可选）' },
      cwd: { type: 'string', description: '工作区内的子目录（可选）' },
      id: { type: 'string', description: '任务 id（poll / wait / stop 用）' },
      timeout: { type: 'integer', description: 'wait 最多等多少秒（默认 30，最大 120）' },
      tail: { type: 'integer', description: '返回末尾多少字符的输出（默认 5000）' }
    }, ['action']),
    S('browser', '用真实浏览器（桌面端 Electron 隐藏窗口，经 http 同源加载工作区页面）打开并验证网页：返回 console 日志（级别 + 源码行号）、未捕获异常、加载失败的请求、标题 / 可见文字 / DOM 统计 / canvas / WebGL，可选执行一段 JS（eval，可读状态、点按钮、断言），默认把截图存到工作区 _wb_shots/ 并可在侧栏查看。写完或改完前端后用它查「白屏 / 卡在哪 / 控制台报了什么」；相对路径 JS / CSS / 模块 / fetch / WebGL 都按真实站点工作。网页版（无桌面端）会提示改用 check_page。', {
      path: { type: 'string', description: '工作区里的 .html 页面路径（如 "index.html"）' },
      url: { type: 'string', description: '或直接打开一个 http(s):// 网址（与 path 二选一）' },
      wait_ms: { type: 'integer', description: '加载完成后再等多少毫秒收集日志 / 截图（默认 2500，200–15000）' },
      eval: { type: 'string', description: '可选：在页面里执行一段 JS（可用 window / document；返回可序列化的值）' },
      screenshot: { type: 'boolean', description: '是否截图存到 _wb_shots/（默认：path 打开时截图，url 时不截）' }
    }, []),
    S('snapshot_diff', '查看「快照 → 当前工作区」的差异（unified diff，作为没有 git 时的 diff / 改动清单）：不传 id = 和最新一份快照比；传 id 和指定快照比；传 id_b 比较两份快照。返回变更文件列表（A 新增 / M 修改 / D 删除 + 增删行数）与逐行 diff。写 / 改 / 删 / 移动 / 跑命令前都会自动存快照，所以改完随时能看改了什么；要撤销用 rollback_snapshot。', {
      id: { type: 'string', description: '基准快照 id（可选，默认最新一份）' },
      id_b: { type: 'string', description: '可选：另一份快照 id（不传 = 与当前工作区比较）' }
    }, []),
    S('memory', '跨会话长期记忆：action=add 记下一条（text，可选 tag）；list 看最近的；search 按关键词找；forget 按 id 删除；clear 清空。记下的内容会持久保存（同一档案、下次打开还在），并在新对话的系统提示里自动带上最近的一部分。适合用户偏好、项目约定、踩过的坑等跨对话要用的信息；临时信息别记（落工作区文件）。', {
      action: { type: 'string', enum: ['add', 'list', 'search', 'forget', 'clear'], description: '操作' },
      text: { type: 'string', description: 'action=add 要记住的内容（一句话，简短可检索）' },
      tag: { type: 'string', description: '可选分类标签（如 偏好 / 项目 / 坑）' },
      query: { type: 'string', description: 'action=search 的关键词' },
      id: { type: 'string', description: 'action=forget 的 id' },
      limit: { type: 'integer', description: 'list / search 最多返回几条（默认 20）' }
    }, ['action']),
    S('read_pdf', '读取工作区里 PDF 的文本（本地解析 FlateDecode 流 + ToUnicode 字体映射；支持大部分文字型 PDF，扫描件 / 图片型 / 加密 PDF 抽不出文字会如实说明）。', {
      path: { type: 'string', description: '工作区里的 .pdf 文件路径' }
    }, ['path']),
    S('clipboard', '读写系统剪贴板（需要桌面端）：action=get 读当前剪贴板文本；action=set 传 text 写入剪贴板。', {
      action: { type: 'string', enum: ['get', 'set'], description: 'get 读 / set 写' },
      text: { type: 'string', description: 'action=set 时要写入的文本' }
    }, ['action']),
    S('screen_shot', '截取当前屏幕（或标题匹配的窗口）保存到工作区 _wb_shots/screen-*.png，可在侧栏查看；需要桌面端。这是整屏截图，不是网页截图（网页请用 browser 工具）。', {
      source: { type: 'string', description: '可选：窗口标题关键词；留空 = 整块屏幕' },
      name: { type: 'string', description: '可选：保存的文件名（不含路径）' }
    }, []),
    S('install_runtime', '当机器没有可用运行时、而任务确实需要时，自动下载并安装便携版到 Tonari 应用数据目录（不需要管理员权限、不写系统 PATH）：kind="node" 下载 Node.js（含 npm/npx，约 30MB），kind="python" 下载嵌入式 Python 3（约 11MB，标准库可用、无 pip）。装好后 run_python / run_command 里的 python / node / npm 会直接用。已安装会直接返回版本；只在 run_python 报「没有找到可用的 Python」或确实需要 npm 时调用，成功前不要声称已安装。', {
      kind: { type: 'string', enum: ['node', 'python'], description: '要安装的运行时：node 或 python' },
      version: { type: 'string', description: '可选：指定版本（默认 node v22.14.0 / python 3.12.8）' }
    }, ['kind'])

  ];

  let running = false;
  let activeCtrl = null;
  let activeStop = null;
  /* 0.34：插话（steer）——运行中用户追加的话，在下一步安全边界立刻生效；正在流式输出时直接打断当前请求 */
  let steerQ = [];
  let activeSteerAbort = null;

  function toolsEnabled() {
    return !!(window.Workspace && Workspace.toolsEnabled());
  }

  /* 0.15 插件 M2：把插件注册的工具（ctx.tools.register）接进模型工具表 */
  function pluginToolDefs() {
    if (!window.PluginHost || typeof PluginHost.toolList !== 'function') return [];
    var out = [];
    try {
      PluginHost.toolList().forEach(function (t) {
        if (!t || !t.name) return;
        out.push({
          type: 'function',
          function: {
            name: t.name,
            description: (t.desc || '插件提供的工具') + '（插件工具 · ' + t.pluginId + '）',
            parameters: (t.params && t.params.type === 'object') ? t.params : { type: 'object', properties: {} }
          }
        });
      });
    } catch (e) {}
    return out;
  }
  /* 0.18 MCP 连接器：把已连接的外部 MCP 服务器工具接进模型工具表 */
  function mcpToolDefs() {
    try {
      if (window.MCPBridge && typeof MCPBridge.toolDefs === 'function') return MCPBridge.toolDefs() || [];
    } catch (e) {}
    return [];
  }
  function baseTools(noSubagent) {
    if (!noSubagent) return TOOLS;
    return TOOLS.filter(function (t) { return t.function.name !== 'dispatch_subagent'; });
  }
  /* 0.32：全应用操控工具（ui / app_settings / app_config / app_game / app_control） */
  function appToolDefs() {
    try { if (window.AppTools && typeof AppTools.toolDefs === 'function') return AppTools.toolDefs() || []; } catch (e) {}
    return [];
  }
  function allToolSchemas(withTools, opts) {
    return withTools ? baseTools(!!(opts && opts.noSubagent)).concat(pluginToolDefs(), mcpToolDefs(), appToolDefs()) : [];
  }
  function allToolNames(noSubagent) {
    return baseTools(!!noSubagent).map(function (t) { return t.function.name; })
      .concat(pluginToolDefs().map(function (t) { return t.function.name; }))
      .concat(mcpToolDefs().map(function (t) { return t.function.name; }))
      .concat(appToolDefs().map(function (t) { return t.function.name; }));
  }
  function customInstructions() {
    try {
      if (window.Settings && Settings.get && Settings.get().agent) return String(Settings.get().agent.custom || '').trim().slice(0, 4000);
    } catch (e) {}
    return '';
  }

  function clip(s, n) {
    s = String(s == null ? '' : s);
    if (s.length <= n) return s;
    return s.slice(0, n) + '\n…（已截断，原长 ' + s.length + ' 字符）';
  }

  /* 0.17：长任务循环内的消息总量预算（防止多步工具结果把上下文撑爆）
     0.27：预算跟着「上下文窗口」走（8K–1M），不再写死 80k 字符；窗口越小压得越狠，越大保留越多 */
  function msgLen(m) {
    if (!m) return 0;
    let n = 0;
    if (typeof m.content === 'string') n += m.content.length;
    else if (m.content) { try { n += JSON.stringify(m.content).length; } catch (e) {} }
    if (m.tool_calls) { try { n += JSON.stringify(m.tool_calls).length; } catch (e) {} }
    return n;
  }
  function compactLoop(messages, budget, opts) {
    budget = budget || 80000;
    const o = opts || {};
    const keepTail = o.force ? 0 : Math.max(2, Math.min(8, o.keepTail == null ? (budget < 26000 ? 4 : 8) : o.keepTail));
    const toolKeep = o.toolKeep == null ? Math.max(420, Math.min(1400, Math.round(budget * 0.013))) : o.toolKeep;
    const msgKeep = o.msgKeep == null ? Math.max(700, Math.min(2800, Math.round(budget * 0.028))) : o.msgKeep;
    let total = 0;
    for (let i = 0; i < messages.length; i++) total += msgLen(messages[i]);
    if (total <= budget) return 0;
    let trimmed = 0;
    const from = o.trimFirstUser ? 1 : 2; /* messages[0] 是 system，messages[1] 通常是本轮用户消息 + 附件，默认不动 */
    for (let i = from; i < messages.length - keepTail && total > budget * 0.72; i++) {
      const m = messages[i];
      if (!m) continue;
      if (m.role === 'tool' && typeof m.content === 'string' && m.content.length > toolKeep + 300) {
        const oldLen = m.content.length;
        m.content = m.content.slice(0, toolKeep) + '\n…（较早的工具结果已自动压缩，原长 ' + oldLen + ' 字符；如需细节请重新调用工具）';
        total -= oldLen - m.content.length;
        trimmed++;
      } else if ((m.role === 'assistant' || m.role === 'user') && typeof m.content === 'string' && m.content.length > msgKeep + 300) {
        const oldLen = m.content.length;
        m.content = m.content.slice(0, msgKeep) + '\n…（较早的消息已自动压缩）';
        total -= oldLen - m.content.length;
        trimmed++;
      }
    }
    return trimmed;
  }
  /* 0.27：当前上下文窗口（tokens）→ 字符预算 */
  function ctxWindowTokens() {
    try { if (window.CtxWin && CtxWin.current) return CtxWin.current(); } catch (e) {}
    try {
      if (window.Settings && Settings.get) {
        const c = Settings.get().chat || {};
        if (c.ctxWindow != null) return Math.max(8192, Math.min(1048576, Number(c.ctxWindow) || 131072));
      }
    } catch (e) {}
    return 131072;
  }
  function ctxCharBudget() {
    const t = ctxWindowTokens();
    try { if (window.CtxWin && CtxWin.charsForTokens) return CtxWin.charsForTokens(t); } catch (e) {}
    return Math.max(12000, Math.round(t * 1.45));
  }
  /* 接口返回 400/413 且与上下文长度有关 → 压缩后重试 */
  function isCtxError(msg) {
    const s = String(msg || '');
    return /(context[ _-]?(length|window|limit)|maximum context|too many tokens|token limit|prompt is too long|input is too long|reduce the length|exceeds? (the )?(max|maximum|model)|超过.{0,6}(上下文|长度|上限)|上下文.{0,6}(超|过长|上限)|内容过长)/i.test(s);
  }

  function localTime() {
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ---------------- 系统提示：人设 + Agent 工作准则 + 工作区现状 ---------------- */
  function buildSystem(c, cap) {
    cap = cap || {};
    /* 0.24：Agent 模式（带工具）用轻量人设 —— 完整卡册人设里那些群聊/离线排错的长篇说明会干扰执行、白占上下文；
       纯聊天（无工具）仍用 LLM.systemPrompt 的完整人设 */
    let s = cap.tools
      ? ('你是「' + c.name + '」（' + (c.cn || '') + '），' + (c.role || 'AI 助手') + '，签名「' + (c.tagline || '') + '」。在「AI 卡册工作台」里帮用户干活；中文为主，保持角色口吻但简洁、直接、可执行，不要提到设定。')
      : ((window.LLM && LLM.systemPrompt) ? LLM.systemPrompt(c) : ('你是 ' + c.name + '，AI 工作台里的助手。'));
    if (window.I18n && typeof I18n.replyNote === 'function') { var _ln = I18n.replyNote(); if (_ln) s = _ln + '\n\n' + s; }    var extra = customInstructions();
    if (extra) s += '\n\n【用户自定义指令（优先遵守；与本角色默认口吻冲突时以这里为准，但不得违背事实与安全）】\n' + extra;
    /* 0.28：跨会话长期记忆（memory 工具记下的最近若干条） */
    if (window.WBMemory && typeof WBMemory.promptText === 'function') {
      try {
        const mem = WBMemory.promptText(1500);
        if (mem) s += '\n\n【长期记忆（之前会话里用 memory 工具记下的，共 ' + WBMemory.count() + ' 条；最新在前，仅作参考，过时了可 forget）】\n' + mem;
      } catch (e) {}
    }
    s += '\n\n【工作模式 · Agent】你现在不只是聊天，而是能真的动手干活的 AI 助手。';
    s += '\n当前时间：' + localTime() + ' · 环境：' + (cap.platform || '浏览器') + '（' + (cap.ua || '') + '）';
    if (!cap.tools) {
      s += '\n本次对话关闭了工具调用：你只能文字回答，不要假装调用工具，也不要说「已写入文件」。';
      return s;
    }
    if (cap.bridge) {
      s += '\n工作区：已连接本地桥接，文件工具直接操作电脑上的真实文件夹 ' + cap.root + '（根目录 = "."）。';
      s += '\n命令环境：' + (cap.shell || 'shell') + '（' + (cap.os === 'Windows' ? 'Windows' : cap.os) + '）。' +
        (/powershell/i.test(cap.shell || '') ? '命令使用 PowerShell 语法。' : (/cmd/i.test(cap.shell || '') ? '命令使用 cmd 语法。' : '命令使用 bash 语法（Git Bash / POSIX 风格）。'));
      s += '\n可执行命令（run_command）、抓取网页（web_fetch）、搜索（web_search）均已可用。';
    } else {
      s += '\n工作区：未连接本地桥接，文件工具作用在浏览器内的虚拟工作区（OPFS，根目录 = "."），用户可以点「🗂 工作区」查看与下载文件。';
      s += '\n限制：run_command 与 web_search 需要本地桥接，调用会返回连接提示（不要反复重试）；web_fetch 会先尝试浏览器直连，可能被 CORS 拦住；run_js 可直接用来计算与处理文本。';
      s += '\n如果用户需要直接改电脑上的项目文件夹或跑命令，可以告诉 TA 在工作台文件夹里运行：python bridge/agent_bridge.py --root "D:\\你的文件夹"，然后点「🗂 工作区」连接。';
    }
    if (cap.runtime && cap.runtime.ok !== false) {
      const rt = cap.runtime;
      const bits = [];
      bits.push(rt.node && rt.node.ok ? ('Node ' + rt.node.version + '（run_node 可用）') : 'Node 不可用');
      bits.push(rt.python && rt.python.ok ? ('Python ' + rt.python.version + '（run_python 可用）') : 'Python 找不到（run_python 会提示，改用 run_node / run_js）');
      bits.push(rt.git && rt.git.ok ? ('git ' + rt.git.version) : '没有 git（看差异用 snapshot_diff，回滚用 rollback_snapshot）');
      bits.push(rt.browser ? '真实浏览器验证可用（browser）' : '真实浏览器不可用（用 check_page）');
      bits.push(rt.clipboard ? '剪贴板可用（clipboard）' : '剪贴板不可用');
      bits.push(rt.screen ? '整屏截图可用（screen_shot）' : '整屏截图不可用');
      s += '\n本机运行时：' + bits.join(' · ') + '。';
    }
    if (cap.files) {
      s += '\n工作区现有文件（最多 40 项）：\n' + cap.files;
    } else {
      s += '\n工作区目前为空。';
    }
    s += '\n\n可用工具：' + allToolNames(!!cap.noSubagent).join(' / ') + '。';
    s += '\n\n工作准则：' +
      '\n1. 先动手再回答：需要看文件就 read_file，需要改就 write_file / edit_file，需要验证就 run_command 或 run_js；不要只给操作建议。' +
      '\n2. 路径一律用相对工作区根目录的路径（如 notes/todo.md），不要用绝对路径，不要用 ..。' +
      '\n3. 改已有文件前先 read_file；改文件用 edit_file，old_string 必须是原文里唯一且完全一致的片段（注意缩进和换行）；新建或整段重写用 write_file。' +
      '\n4. 任务需要两步以上时，先调用 update_todos 列出清单（pending/in_progress/done），**每开始一项就标 in_progress、做完一项立刻调用 update_todos 把完整清单重新提交并把该项标 done**——不要只在开头列一次就不管了；给最终答复前，清单里不应再有 pending / in_progress（做不了的就删掉或改成说明）。' +
      '\n5. 写完代码/文件后尽量验证：JS 用 run_node（`--check` 语法检查 / `--test` 跑测试 / 直接跑脚本），Python 用 run_python，网页用 browser 或 check_page，实在不能跑再用 run_js 或 read_file 复查；失败就看报错再修，不要把没验证过的结果说成「已验证」。' +
      '\n6. 回复要简洁：大段代码与长文写进文件，聊天里给摘要、文件路径和用法，不要把整份文件粘贴回来。' +
      '\n7. 最终答复用 Markdown：做了什么、文件路径、怎么用/怎么验证、未完成或需注意的地方。**如果这一轮产出了文件 / 网页 / 图片 / 报告（中间通常隔着很多工具卡片），必须在答复最后单独加一个「## 产物」小节直接给出产物**：每条 `- [文件名](相对工作区路径) — 一句话说明`（路径写相对工作区根目录的路径，如 `site/index.html`、`_wb_shots/browser-xxx.png`，用户点一下就能在右侧预览），不要只把产物埋在中间、也不要只写「见上方工具卡片」。没有产物就不用加。表格用标准 GFM 语法（| 列 | 列 | 换行 |---|---|）。' +
      '\n8. 工具报错就换方法或如实说明限制，不要编造执行结果；不要假装调用了没有的工具。' +
      '\n9. 一轮里可以连续调用很多步工具：每段最多 ' + maxSteps() + ' 步，到段上限系统会自动续段（默认最多再续 ' + MAX_AUTO_SEG + ' 段，单轮合计硬顶 ' + TOTAL_HARD_CAP + ' 步），不用等用户说「继续」——复杂任务请一口气推进到完成或真正卡住为止；只有全部用完、结尾提示达到步数上限时，用户回复「继续」才从停下的地方接着做，不要重复已完成的步骤。' +
      '\n10. 文件工具写出的文件会保存到工作区：Web 页面（.html / .htm）写好后会自动在工作台右侧「侧栏」里运行预览，Markdown / 代码 / 图片也能在侧栏里直接看。预览和 check_page 会自动把同一工作区里的相对路径 JS / CSS / 图片内联进去（动态创建的资源也会被虚拟文件表接管），所以把脚本、样式、图片按同目录相对路径写（如 <script src="app.js">、three.min.js）即可，不需要把大文件塞进 HTML；打开外部 CDN 属于联网，失败 / 很慢时页面底部和提示层会说明原因。写完网页只告诉用户「已生成，右侧已打开预览 / 点工具卡片上的 ▶ 运行即可」，不要叫用户下载到本地再双击打开。' +
      '\n11. 文件快照与回滚：修改 / 删除 / 移动文件以及执行命令前，系统会自动给工作区存一份快照（工具结果里会带快照 id）。如果改坏了、或用户说「回滚 / 撤销 / 恢复原样」，先 list_snapshots 看可用快照，再用 rollback_snapshot 传 id 回滚（不传 id 回滚最新一份）；大改动前也可以先 snapshot_workspace 建一个回滚基点。回滚会删除快照之后新增的文件，执行前确认这是用户想要的。';
      s += '\n11.1 权限：run_command / delete_file / move_file / rollback_snapshot 这几个敏感操作，系统默认会先向用户弹出确认框（拒绝 / 允许一次 / 本轮对话全部允许 / 允许完全访问）。用户选了「本轮对话全部允许」或「允许完全访问」后，同类操作后续不会再弹窗（工具结果里会直接执行成功）；被拒绝时不要反复重试同一操作——换个不需要权限的办法，或直接告诉用户需要他手动做什么。';
    if (!cap.noSubagent) {
      s += '\n12. 并行子 Agent：dispatch_subagent 可以把 1–4 个互不依赖的子任务同时交给子 Agent（各有独立上下文与工具循环，最多 10 步）并汇总结果。适合「同时查几项资料 / 分别写几个独立文件 / 多方案对比」；子任务描述必须自包含（子 Agent 看不到当前对话），彼此不要有先后依赖，也不要让它们改同一个文件。会多花接口额度，简单任务不要用；拿到汇总后由你统一检查、整合并给用户最终答复。';
    }
    s += '\n13. 验证网页 / 前端：写完或改完 .html 后先用 browser 工具（传 path）——真实浏览器（桌面端隐藏窗口）加载页面，返回 console 日志（带级别与行号）、未捕获异常、加载失败请求、DOM / canvas / WebGL 统计、可选 eval 断言，并自动把截图存到 _wb_shots/ 供你/用户查看；browser 不可用（网页版 / 无桌面端）时用 check_page（应用内置 iframe 渲染，2–4 秒，报错 / 缺失 / 外链卡住 / 文字与元素统计）。按报错改完再跑一次，直到通过再交付；不要只做静态检查就交付，也不要自己启动外部无头浏览器 / Playwright / Puppeteer 截图（慢、吃内存、容易挂住）。run_node 的 `--check` 可以做语法的补充检查。' +
      '\n14. 运行时：桌面端 run_node 用内置 Node（无需安装），run_command 里的 node 也通过内置 shim 可直接用；run_python 会自动找可用的 Python 3（含便携版）。本机有没有、版本多少，看上面「本机运行时」那一行。如果 Python 确实没装、或任务需要 npm，调用 install_runtime(kind:"python" 或 "node") 自动下载便携版到应用数据目录（无需管理员权限），装完再继续；不要因为「没装 Python」就放弃。' +
      '\n15. 后台任务 / 持久会话：长时间运行的命令（服务、监听、> 60 秒的任务）用 job 工具（action=start → 用 action=poll 或 wait 取输出 / 退出码，action=stop 停掉含子进程树），不要用 `Start-Process` / `&` 把进程丢到后台就完事；需要跨命令保留 cwd / 变量的，用 run_command 的 session 参数（同一会话名共享状态）。嵌套 PowerShell 时（例如 powershell -Command "… $_ …"）桥接会自动把内层脚本改写成 -EncodedCommand，$_ / $x 不会被外层提前吃掉，也不需要自己写 .ps1 绕开；能用当前 shell 语法就直接写。' +
      '\n16. 看差异 / 回滚（没有 git 的替代）：用 snapshot_diff 看「快照 → 当前工作区」的 unified diff（改坏了先看改了什么，再用 rollback_snapshot 回滚）；大改动前可先 snapshot_workspace 存一份。' +
      '\n17. 跨会话记忆：用户说「记住…」、或发现值得跨对话保留的偏好 / 约定 / 踩过的坑，用 memory 工具 add 记一条（简短、可检索）；需要历史信息时 list / search。不要记临时信息或大段文件内容（落工作区文件）。' +
      '\n18. 其它：写二进制文件（图片 / PDF / zip）用 write_file + encoding:"base64"；读 PDF 文本用 read_pdf（扫描件可能抽不出）；剪贴板用 clipboard（get / set）；整屏截图用 screen_shot。' +
      '\n19. 全应用操控（0.32）：你可以碰到整个 APP——ui（先 snapshot 看界面与元素 ref，再 click / fill / open 打开设置·接口设置·玩法工坊·伙伴区·千核市·第 1 天之后·夜巡·侧栏预览·工作区·插件·卡包·档案，还有 close / scroll / eval / wait）、app_settings（读写设置中心并立即生效）、app_config（desktop 桌面配置 / llm 各角色接口与 Key / mcp 服务器与 JSON 导入 / storage 当前档案 localStorage 键值 / gameshop / party / profile / logs）、app_game（玩法工坊槽位：查看、打开、替换、恢复默认、关闭）、app_control（info / runtime / reload / relaunch / quit / open_data / set_workspace / set_data_dir / export_backup / import_backup）。用户要改设置、装 MCP、换游戏、看存档、动界面时直接用这些工具，不要再说「设置保存在应用目录我碰不到」；操作前先 ui snapshot 或 app_config get 确认现状，改完读回验证，破坏性操作（切换档案、恢复默认、导入备份、搬迁数据目录、重启/退出）先向用户确认。用户数据目录（%APPDATA%\\pixel-classroom-desktop）已在 run_command / run_node 白名单里，可以直接读写 desktop-config.json、Local Storage 等文件。';
    if (mcpToolDefs().length) {
      s += '\n\nMCP 外部工具：名称形如 mcp__<服务器>__<工具>，来自用户已连接的外部 MCP 服务器，参数按各自 schema 传；调用失败就如实说明（检查服务器是否在线），不要编造结果。';
    } else if (cap.bridge) {
      s += '\n\nMCP：当前没有连接外部 MCP 服务器（不是不支持）——用户可在 设置 → 🔌 MCP 里添加，接入后工具名形如 mcp__<服务器>__<工具>。';
    }
    return s;
  }

  /* ---------------- 块操作 ---------------- */
  function blocksOf(entry) {
    if (!Array.isArray(entry.blocks)) entry.blocks = [];
    return entry.blocks;
  }
  function emit(opts, kind, block) {
    if (opts && typeof opts.onChange === 'function') {
      try { opts.onChange(kind, block); } catch (e) {}
    }
  }
  function metaOf(entry) {
    const bs = blocksOf(entry);
    const texts = [];
    let tools = 0;
    for (let i = 0; i < bs.length; i++) {
      if (bs[i].k === 'text') { if (bs[i].t) texts.push(bs[i].t); }
      else if (bs[i].k === 'tool') tools++;
    }
    return { text: texts.join('\n\n'), tools: tools };
  }

  function applyTodos(entry, tc, opts) {
    const args = (tc.args && typeof tc.args === 'object') ? tc.args : {};
    const raw = Array.isArray(args.todos) ? args.todos : [];
    const items = [];
    raw.slice(0, MAX_TODOS).forEach((it) => {
      if (!it) return;
      if (typeof it === 'string') { items.push({ text: it.slice(0, 200), status: 'pending' }); return; }
      const text = String(it.text == null ? it.title || '' : it.text).trim().slice(0, 200);
      if (!text) return;
      const st = String(it.status || 'pending').toLowerCase();
      items.push({ text: text, status: (st === 'done' || st === 'completed' || st === 'in_progress') ? (st === 'in_progress' ? 'in_progress' : 'done') : 'pending' });
    });
    if (!items.length) return { ok: false, summary: 'update_todos · 空清单', text: '错误：todos 不能为空，请传 [{text, status}] 数组。' };
    const bs = blocksOf(entry);
    let block = null;
    for (let i = bs.length - 1; i >= 0; i--) { if (bs[i].k === 'todos') { block = bs[i]; break; } }
    const done = items.filter((x) => x.status === 'done').length;
    if (!block) {
      block = { k: 'todos', items: items, done: done, total: items.length };
      bs.push(block);
      emit(opts, 'block', block);
    } else {
      block.items = items; block.done = done; block.total = items.length;
      emit(opts, 'todos', block);
    }
    return { ok: true, summary: '待办 ' + done + '/' + items.length + ' 完成', text: '待办清单已更新（' + done + '/' + items.length + ' 完成）：\n' + items.map((x, i) => (i + 1) + '. [' + (x.status === 'done' ? 'x' : (x.status === 'in_progress' ? '~' : ' ')) + '] ' + x.text).join('\n') };
  }

  /* 0.23：需要向用户申请权限的敏感工具 + 请求确认；0.28：run_node / run_python / job(start|stop) 也属于执行类 */
  const DANGER = { run_command: true, run_node: true, run_python: true, delete_file: true, move_file: true, rollback_snapshot: true };
  function isDangerTool(tc) {
    if (!tc) return false;
    const nm = tc.name;
    if (DANGER[nm]) return true;
    if (nm === 'job') {
      const a = String((tc.args && tc.args.action) || '').toLowerCase();
      return a === 'start' || a === 'stop';
    }
    return false;
  }
  /* 0.28：用户在权限弹窗里选了「以后都允许」的工具（Settings.agent.trustedTools）→ 不再询问 */
  function trustedTool(name) {
    try {
      const a = window.Settings && Settings.get && Settings.get().agent && Settings.get().agent.trustedTools;
      return Array.isArray(a) && a.indexOf(name) >= 0;
    } catch (e) { return false; }
  }
  function wantPerm() {
    try {
      if (window.Settings && Settings.get && Settings.get().agent) return Settings.get().agent.permConfirm !== false;
    } catch (e) {}
    return true;
  }
  function permInfo(tc) {
    const a = (tc && tc.args && typeof tc.args === 'object') ? tc.args : {};
    const name = String((tc && tc.name) || '');
    let text = '';
    if (name === 'run_command') text = String(a.command || a.cmd || '');
    else if (name === 'delete_file') text = String(a.path || '');
    else if (name === 'move_file') text = String(a.from || '') + ' → ' + String(a.to || '');
    else if (name === 'rollback_snapshot') text = String(a.id || '（最新一份）');
    else if (name === 'run_node') text = 'node ' + ((a.options || []).join(' ') ? (a.options || []).join(' ') + ' ' : '') + (a.path || '(内联代码)') + (a.args && a.args.length ? ' ' + a.args.join(' ') : '') + (a.code ? '\n' + String(a.code).slice(0, 600) : '');
    else if (name === 'run_python') text = 'python ' + (a.path || '(内联代码)') + (a.args && a.args.length ? ' ' + a.args.join(' ') : '') + (a.code ? '\n' + String(a.code).slice(0, 600) : '');
    else if (name === 'job') text = (String(a.action || '').toLowerCase() === 'stop' ? '停止后台任务 ' : '启动后台任务 ') + (a.id ? a.id + ' ' : '') + (a.command ? (a.name ? '[' + a.name + '] ' : '') + String(a.command) : '');
    return { tool: name, args: a, rawArgs: String((tc && tc.rawArgs) || ''), text: text };
  }
  async function askPermission(opts, tc, ctrl) {
    if (!isDangerTool(tc)) return 'once';
    if (opts && opts.autoApprove) return 'once';
    if (!wantPerm()) return 'once';
    if (trustedTool(tc.name)) return 'once';
    if (opts && opts.allowTools && opts.allowTools[tc.name]) return 'once';
    if (!opts || typeof opts.confirm !== 'function') return 'once'; /* 无 UI 的调用方（如测试脚本）保持旧行为 */
    if (ctrl && ctrl.signal && ctrl.signal.aborted) return 'deny';
    const info = permInfo(tc);
    const ans = await new Promise(function (resolve) {
      let done = false;
      const fin = function (v) { if (done) return; done = true; resolve(v === 'always' ? 'always' : (v === 'once' || v === 'allow' ? 'once' : 'deny')); };
      const onAbort = function () { fin('deny'); };
      try { ctrl.signal.addEventListener('abort', onAbort, { once: true }); } catch (e) {}
      let p;
      try { p = opts.confirm(info); } catch (e) { p = Promise.resolve('deny'); }
      Promise.resolve(p).then(fin, function () { fin('deny'); });
    });
    if (ans === 'always') {
      const bucket = opts.allowTools || (opts.allowTools = Object.create(null));
      bucket[tc.name] = true;
    }
    return ans;
  }

  /* ---------------- Agent 主循环 ---------------- */
  /* 0.19：顶层 run() 负责全局 running 守卫；runCore() 可被子 Agent 并发调用（各自独立 ctrl / messages / entry） */
  async function run(opts) {
    opts = opts || {};
    const result = { ok: true, stopped: false, error: '', steps: 0, toolCalls: 0, truncated: false, limitHit: false, compacted: 0 };
    if (running) return Object.assign(result, { ok: false, error: '已有任务在运行' });
    running = true;
    steerQ = [];
    activeSteerAbort = null;
    try {
      const r = await runCore(opts, {
        setStop: function (fn) {
          activeStop = fn;
          if (fn) {
            activeCtrl = { abort: function () { try { fn(); } catch (e) {} } };
          } else { activeCtrl = null; }
        },
        setSteerAbort: function (fn) { activeSteerAbort = fn || null; },
        steerQ: steerQ
      });
      /* 0.34：本轮没来得及被消费的插话交还给界面（由界面接着发成下一轮） */
      try { if (steerQ.length && r && typeof r === 'object') r.steerLeft = steerQ.map(function (x) { return x.text; }); } catch (e) {}
      return r;
    } finally {
      running = false;
      activeCtrl = null;
      activeStop = null;
      activeSteerAbort = null;
      steerQ = [];
    }
  }

  async function runCore(opts, hooks) {
    opts = opts || {};
    hooks = hooks || {};
    let entry = opts.entry || { r: 'a', id: opts.char && opts.char.id, t: '', blocks: [] };
    const c = opts.char;
    let bs = blocksOf(entry);
    const withTools = toolsEnabled() && !opts.noTools;
    const result = { ok: true, stopped: false, error: '', steps: 0, toolCalls: 0, truncated: false, limitHit: false, compacted: 0 };
    /* 0.23：敏感操作先问用户（「本轮内都允许」存在 runAllow 里，子 Agent 共享同一份） */
    const runAllow = opts.allowTools || Object.create(null);
    const ctrl = new AbortController();
    let stopStep = null;
    const stopFn = function () {
      try { ctrl.abort(); } catch (e) {}
      if (stopStep) { try { stopStep(); } catch (e) {} }
    };
    if (hooks.setStop) { try { hooks.setStop(stopFn); } catch (e) {} }
    if (opts.parentSignal) {
      if (opts.parentSignal.aborted) { try { ctrl.abort(); } catch (e) {} }
      else { try { opts.parentSignal.addEventListener('abort', stopFn, { once: true }); } catch (e) {} }
    }
    /* 0.34：插话队列只挂在顶层 run()（子 Agent 不接收插话） */
    const steerQueue = (hooks && hooks.steerQ) || null;
    let steerAbort = false;

    const emitWait = (label) => { if (opts.onStep) { try { opts.onStep(label); } catch (e) {} } };
    emitWait('准备工具环境…');

    /* 工作区现状（桥接状态 + 顶层文件） */
    let cap = { tools: withTools, noSubagent: !!opts.noSubagent, bridge: false, root: '', shell: '', os: '', platform: '', ua: '', files: '' };
    try {
      cap.platform = (navigator.platform || '') + ' ' + (navigator.userAgentData && navigator.userAgentData.platform || '');
      cap.ua = String(navigator.userAgent || '').replace(/\s+/g, ' ').slice(0, 120);
    } catch (e) {}
    if (window.Workspace) {
      try { await Workspace.refreshBridge(); } catch (e) {}
      const bi = Workspace.bridgeInfo();
      if (bi && bi.info) {
        cap.bridge = true;
        cap.root = bi.info.root || '';
        cap.shell = bi.info.shell || (bi.info.shellEnabled ? 'bash' : '禁用');
        cap.os = bi.info.platform || '';
        if (withTools) { try { const rt = await Workspace.runtimeInfo(); if (rt && rt.ok !== false) cap.runtime = rt; } catch (e) {} }
      }
      if (withTools) {
        try {
          const r = await Workspace.list('', 1);
          if (r && r.ok && r.entries && r.entries.length) {
            cap.files = r.entries.slice(0, 40).map((e) => (e.dir ? e.path : e.path + ' (' + e.size + 'B)')).join('\n') + (r.entries.length > 40 || r.truncated ? '\n…（还有更多）' : '');
          }
        } catch (e) {}
      }
    }
    const system = buildSystem(c, cap);
    const messages = [{ role: 'system', content: system }].concat(opts.messages || []);
    const toolSchemas = allToolSchemas(withTools, { noSubagent: !!opts.noSubagent });

    /* 0.34：把队列里的插话交给模型 —— 先让界面把用户气泡 / 新回复气泡接上（onSteer 返回新的 entry 就切过去），再压进 messages */
    function drainSteer() {
      if (!steerQueue || !steerQueue.length) return 0;
      let n = 0;
      while (steerQueue.length) {
        const it = steerQueue.shift();
        const tx = String((it && it.text) || '').trim();
        if (!tx) continue;
        let ne = null;
        if (typeof opts.onSteer === 'function') { try { ne = opts.onSteer(tx); } catch (e) {} }
        if (ne && typeof ne === 'object' && Array.isArray(ne.blocks)) { entry = ne; bs = blocksOf(entry); }
        messages.push({ role: 'user', content: '[用户在任务执行中途插话：请立刻按这条要求调整后续做法，不要从头重来，也不要忽略它]\n' + tx });
        n++;
      }
      return n;
    }

    let truncated = false;
    let truncCont = 0;   /* 0.26：输出被截断（finish_reason=length）时自动接着写，最多续 2 次 */
    let textBlock = null;
    let step = 0;
    /* 0.32：累计本轮 token 用量（优先接口 usage；没有就按字符估算），结束时交给 workbench 算预估费用 */
    const usage = { in: 0, out: 0, cached: 0, exactSteps: 0, estSteps: 0 };
    /* 0.24：单段步数上限 + 自动续段。子 Agent / 关掉 autoContinue 时退化为旧的「到顶即停 + 手动继续」 */
    const stepBase = Math.max(2, Math.min(MAX_STEPS_CAP, Number(opts.maxStepsOverride) || maxSteps()));
    const autoSegs = (opts.noSubagent || opts.noAutoContinue || !autoContinueOn()) ? 0 : MAX_AUTO_SEG;
    const hardCap = Math.max(stepBase, Math.min(TOTAL_HARD_CAP, stepBase * (1 + autoSegs)));
    let segLimit = stepBase;
    let seg = 1;
    /* 0.27：上下文压缩预算跟着窗口大小走；接口报上下文超长时 ctxScale 减半再压缩重试（一次） */
    let ctxScale = 1;
    let ctxRetry = false;
    const ctxChars = ctxCharBudget();
    /* 0.17：限流降级——当前接口 429 重试耗尽后，可临时借用另一个已配置角色的接口（同一人设 / 上下文） */
    let apiChar = c;
    let fallbackUsed = false;
    let fallbackInfo = null;
    function wantFallback() {
      try {
        if (window.Settings && Settings.get && Settings.get().agent) return Settings.get().agent.fallback !== false;
      } catch (e) {}
      return true;
    }
    function pickFallback() {
      if (!window.LLM || typeof LLM.configuredIds !== 'function') return null;
      let ids = [];
      try { ids = LLM.configuredIds() || []; } catch (e) { ids = []; }
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (id === c.id || id === fallbackInfo || id === apiChar.id) continue;
        const a = LLM.api(id), b = LLM.api(apiChar.id);
        if (a.baseUrl === b.baseUrl && a.key === b.key && a.model === b.model) continue;
        let nm = id;
        try { const cl = window.CHARACTERS || []; const ch = cl.find(function (x) { return x.id === id; }); if (ch) nm = ch.name; } catch (e) {}
        return { id: id, name: nm };
      }
      return null;
    }

    try {
      for (step = 1; step <= hardCap; step++) {
        result.steps = step;
        if (ctrl.signal.aborted) { result.stopped = true; break; }
        /* 0.34：每步开头先看有没有用户插话（上一步工具结果已经进上下文，此时插入最安全） */
        if (steerQueue && steerQueue.length) {
          const sn = drainSteer();
          if (sn) { result.steered = (result.steered || 0) + sn; emitWait('听到你的插话 · 调整方向…'); }
        }
        if (step > 1) {
          const cut = compactLoop(messages, Math.max(6000, Math.round(ctxChars * ctxScale)));
          if (cut) { result.compacted = (result.compacted || 0) + cut; emitWait('上下文较长（窗口 ' + (window.CtxWin ? CtxWin.fmt(ctxWindowTokens()) : '') + '），已自动压缩 ' + cut + ' 条较早记录…'); }
        }
        emitWait(step === 1 ? '思考中…' : '第 ' + step + ' 步 · 思考中…');
        let stepText = '';
        textBlock = null;

        const r = await new Promise((resolve) => {
          let settled = false;
          const done = (x) => { if (settled) return; settled = true; resolve(x); };
          const stopper = window.LLM.chatStep({
            char: apiChar,
            system: system,
            messages: messages,
            tools: toolSchemas,
            signal: ctrl.signal,
            timeout: 300000,
            onRetry: function (info) {
              const sec = Math.max(1, Math.ceil((Number(info && info.delayMs) || 0) / 1000));
              emitWait('接口繁忙' + (info && info.status ? '（HTTP ' + info.status + '）' : '') + ' · ' + sec + ' 秒后自动重试（第 ' + info.attempt + '/' + info.max + ' 次）');
              if (opts.onRetry) { try { opts.onRetry(info); } catch (e) {} }
            },
            onReasoning: function (d) { if (opts.onReasoning) { try { opts.onReasoning(d); } catch (e) {} } },
            onDelta: function (d) {
              if (!d) return;
              if (!textBlock) {
                /* 一次模型调用内的文本流进同一个文本块；工具之后的下一轮会另起文本块 */
                textBlock = { k: 'text', t: '' };
                bs.push(textBlock);
                emit(opts, 'block', textBlock);
              }
              textBlock.t += d;
              stepText += d;
              emit(opts, 'text', textBlock);
            },
            onDone: function (info) { done({ ok: true, info: info || {} }); },
            onError: function (msg, meta) { done({ ok: false, err: String(msg || '请求失败'), aborted: !!(meta && meta.aborted) || ctrl.signal.aborted, meta: meta || {} }); }
          });
          stopStep = stopper;
          /* 0.34：流式输出期间允许插话直接打断当前请求（只打断请求，不算停止） */
          if (hooks.setSteerAbort && steerQueue) {
            try { hooks.setSteerAbort(function () { steerAbort = true; try { stopper(); } catch (e) {} }); } catch (e) {}
          }
          if (ctrl.signal.aborted) { try { stopper(); } catch (e) {} }
        });
        stopStep = null;
        if (hooks.setSteerAbort) { try { hooks.setSteerAbort(null); } catch (e) {} }
        textBlock = null;

        if (!r.ok) {
          /* 0.34：被插话打断 —— 保留已写出的半句，立刻把插话喂给模型重开这一步 */
          if (steerAbort && !ctrl.signal.aborted) {
            steerAbort = false;
            if (stepText) messages.push({ role: 'assistant', content: stepText });
            const sn = drainSteer();
            if (sn) { result.steered = (result.steered || 0) + sn; emitWait('听到你的插话 · 调整方向…'); continue; }
          }
          steerAbort = false;
          if (r.aborted || ctrl.signal.aborted) { result.stopped = true; break; }
          /* 429 且重试已耗尽：若有别的已配置接口，临时降级重试本步 */
          const st = r.meta && r.meta.status;
          if (st === 429 && !fallbackUsed && wantFallback()) {
            const fb = pickFallback();
            if (fb) {
              fallbackUsed = true;
              fallbackInfo = fb.id;
              const fromName = ((window.CHARACTERS || []).find(function (x) { return x.id === c.id; }) || {}).name || c.name || c.id;
              apiChar = Object.assign({}, c, { id: fb.id });
              const note = { k: 'text', t: '（当前接口「' + fromName + '」被限流，已临时改用「' + fb.name + '」的接口继续本轮；人设和上下文不变。如不想自动降级，可在 设置 → 智能体 关闭。）' };
              bs.push(note);
              emit(opts, 'block', note);
              emitWait('当前接口被限流 · 改用「' + fb.name + '」重试本步…');
              result.fallback = { from: c.id, to: fb.id, name: fb.name };
              step--;
              continue;
            }
          }
          /* 0.27：接口嫌上下文太长（400/413/422）→ 强制压缩较早记录后原地重试一次（并把后续预算减半） */
          if ((st === 400 || st === 413 || st === 422) && !ctxRetry && isCtxError(r.err)) {
            ctxRetry = true;
            ctxScale = Math.min(ctxScale, 0.42);
            const cut2 = compactLoop(messages, Math.max(4000, Math.round(ctxChars * ctxScale)), { force: true, trimFirstUser: true, keepTail: 2, toolKeep: 420, msgKeep: 700 });
            result.compacted = (result.compacted || 0) + (cut2 || 0);
            const note = { k: 'note', t: '（模型接口提示上下文过长，已自动压缩较早的记录后重试；也可以在输入框下方「用量」里把上下文窗口调小一点，或新建一段对话。）' };
            bs.push(note);
            emit(opts, 'block', note);
            emitWait('上下文超出接口上限 · 已强制压缩 ' + (cut2 || 0) + ' 条记录并重试…');
            step--;
            continue;
          }
          result.ok = false; result.error = r.err || '请求失败';
          break;
        }
        const info = r.info || {};
        /* 0.32：累计本步 token 用量 */
        try {
          const u = info.usage || null;
          if (u && (u.prompt != null || u.completion != null)) {
            usage.in += Math.max(0, Number(u.prompt) || 0);
            usage.out += Math.max(0, Number(u.completion) || 0);
            usage.cached += Math.max(0, Number(u.cached) || 0);
            usage.exactSteps++;
          } else if (window.CtxWin) {
            let tin = 0;
            for (let mi = 0; mi < messages.length; mi++) {
              const mm = messages[mi];
              if (!mm) continue;
              if (mm.role === 'tool') tin += 4 + CtxWin.estText(String(mm.content || '')) + 2;
              else {
                const cont = typeof mm.content === 'string' ? mm.content : (mm.content ? JSON.stringify(mm.content) : '');
                tin += CtxWin.estMessage({ role: mm.role, content: cont, tool_calls: mm.tool_calls });
              }
            }
            usage.in += Math.round(tin);
            usage.out += CtxWin.estText(String(info.content || '') + String(info.reasoning || ''));
            usage.estSteps++;
          }
        } catch (eUse) {}
        /* 0.19：有些接口/子 Agent 不流式，只通过 onDone 给 content —— 没有 delta 时也要把文本记进块里，否则会丢 */
        if (info.content && !stepText) {
          const tb0 = { k: 'text', t: String(info.content) };
          bs.push(tb0);
          emit(opts, 'block', tb0);
          stepText = tb0.t;
        }
        const tcs = Array.isArray(info.toolCalls) ? info.toolCalls : [];
        if (info.finishReason === 'length' || info.finishReason === 'max_tokens') truncated = true;

        /* 记录 assistant 消息（含工具调用） */
        const am = { role: 'assistant', content: String(info.content || '') };
        if (tcs.length) am.tool_calls = tcs.map((tc) => ({ id: tc.id, name: tc.name, args: tc.args, rawArgs: tc.rawArgs }));
        messages.push(am);

        if (!tcs.length) {
          /* 0.34：模型说完了但用户刚插了话 → 别结束，立刻按插话接着做 */
          if (steerQueue && steerQueue.length) {
            const sn2 = drainSteer();
            if (sn2) { result.steered = (result.steered || 0) + sn2; emitWait('听到你的插话 · 继续处理…'); continue; }
          }
          /* 0.26：模型因为输出长度上限被截断 → 自动把「接着写、别重复」塞回去让它续写（而不是停在一半只标「输出被截断」）；
             最多自动续 2 次，仍被截断才留给用户点「▶ 继续写」 */
          if (truncated && autoContinueOn() && truncCont < 2 && !ctrl.signal.aborted && step < hardCap) {
            truncCont++;
            truncated = false;
            result.continued = (result.continued || 0) + 1;
            const sep = { k: 'note', t: '…（输出达到长度上限，已自动接着写 ↓）' };
            bs.push(sep);
            emit(opts, 'block', sep);
            messages.push({ role: 'user', content: '[系统提醒：你上一条回复因为输出长度上限被截断了。请直接从被截断的地方接着往下写，不要重复已经写过的内容，也不要道歉或重新开头；如果其实已经写完，只补一句收尾即可。]' });
            emitWait('输出被截断 · 自动接着写…');
            continue;
          }
          result.steps = step;
          break;
        }
        /* 依次执行工具 */
        for (let i = 0; i < tcs.length; i++) {
          const tc = tcs[i];
          if (ctrl.signal.aborted) { result.stopped = true; break; }
          result.toolCalls++;
          emitWait('第 ' + step + ' 步 · 调用 ' + tc.name + '…');
          const t0 = Date.now();
          let toolBlock = null;
          const isTodo = tc.name === 'update_todos';
          if (!isTodo) {
            toolBlock = { k: 'tool', id: String(tc.id || ''), name: String(tc.name || ''), a: clip(tc.rawArgs != null ? tc.rawArgs : JSON.stringify(tc.args || {}), 300), state: 'run', ok: null, sum: tc.name + ' …', res: '', ms: 0 };
            bs.push(toolBlock);
            emit(opts, 'block', toolBlock);
          }
          let res;
          try {
            if (!withTools) {
              res = { ok: false, summary: '工具已关闭', text: '错误：当前关闭了工具调用，无法执行 ' + tc.name };
            } else if (isTodo) {
              res = applyTodos(entry, tc, opts);
            } else if (isDangerTool(tc) && (await askPermission(opts, tc, ctrl)) === 'deny') {
              /* 用户拒绝：不执行，把结果如实告诉模型，让它别硬来 */
              res = { ok: false, summary: tc.name + ' · 用户未授权（未执行）', text: '权限确认未通过：用户拒绝了你执行 ' + tc.name + '。这次操作没有执行。不要重复申请同一个操作；如果确实需要，请告诉用户要手动做什么，或者换一个不需要权限的办法继续。' };
            } else if (ctrl.signal.aborted) {
              res = { ok: false, canceled: true, summary: '已取消', text: '已取消（用户停止了任务）' };
            } else {
              const args = (tc.args != null && typeof tc.args === 'object') ? tc.args : null;
              const isAppTool = !!(window.AppTools && typeof AppTools.isTool === 'function' && AppTools.isTool(tc.name));
              const isPluginTool = !!(window.PluginHost && PluginHost.isTool && PluginHost.isTool(tc.name));
              const isMcpTool = !!(window.MCPBridge && typeof MCPBridge.isTool === 'function' && MCPBridge.isTool(tc.name));
              let toolP;
              if (tc.name === 'dispatch_subagent') {
                toolP = opts.noSubagent
                  ? Promise.resolve({ ok: false, summary: '不允许再派发', text: '错误：子 Agent 里不能再派发子任务，请直接自己完成。' })
                  : runSubagents(args, { char: apiChar, signal: ctrl.signal, onStep: emitWait, confirm: opts.confirm, autoApprove: opts.autoApprove, allowTools: runAllow });
              } else {
                toolP = isAppTool ? AppTools.runTool(tc.name, args || {}) : (isMcpTool ? MCPBridge.callTool(tc.name, args || {}) : (isPluginTool ? PluginHost.runTool(tc.name, args || {}) : Workspace.runTool(tc.name, args)));
              }
              const cancelP = new Promise((resolve) => {
                if (ctrl.signal.aborted) { resolve({ ok: false, canceled: true, summary: '已取消', text: '已取消（用户停止了任务）' }); return; }
                ctrl.signal.addEventListener('abort', () => resolve({ ok: false, canceled: true, summary: '已取消', text: '已取消（用户停止了任务）' }), { once: true });
              });
              res = await Promise.race([toolP, cancelP]);
              if (res && res.canceled) result.stopped = true;
              if (!res || typeof res !== 'object') res = { ok: false, summary: '无返回', text: '错误：工具没有返回结果' };
              if (tc.name === 'dispatch_subagent' && res.usage) {
                usage.in += Math.max(0, Number(res.usage.in) || 0);
                usage.out += Math.max(0, Number(res.usage.out) || 0);
                usage.cached += Math.max(0, Number(res.usage.cached) || 0);
                usage.exactSteps += Math.max(0, Number(res.usage.exactSteps) || 0);
                usage.estSteps += Math.max(0, Number(res.usage.estSteps) || 0);
              }
            }
          } catch (e) {
            res = { ok: false, summary: '工具出错', text: '错误：' + String((e && e.message) || e) };
          }
          const ms = Date.now() - t0;
          if (toolBlock) {
            toolBlock.ok = res.ok !== false;
            toolBlock.state = toolBlock.ok ? 'ok' : 'err';
            toolBlock.sum = String(res.summary || (toolBlock.ok ? '完成' : '失败')).slice(0, 120);
            toolBlock.res = clip(res.text || '', RES_STORE);
            toolBlock.ms = ms;
            toolBlock.a = clip(tc.rawArgs != null ? tc.rawArgs : JSON.stringify(tc.args || {}), 300);
            if (res.path) toolBlock.path = String(res.path);
            emit(opts, 'tool', toolBlock);
          }
          messages.push({ role: 'tool', tool_call_id: String(tc.id || ''), name: String(tc.name || ''), content: clip(res.text || '', RES_CTX) });
        }
        /* 0.23：清单还有没勾掉的事项时，在最后一条工具结果末尾附一句轻提醒，防止模型只列一次清单就忘更新 */
        if (!result.stopped && tcs.length && tcs[tcs.length - 1].name !== 'update_todos') {
          let td = null;
          for (let bi = bs.length - 1; bi >= 0; bi--) { if (bs[bi] && bs[bi].k === 'todos') { td = bs[bi]; break; } }
          if (td && Array.isArray(td.items) && td.items.length && td.done < td.total) {
            for (let mi = messages.length - 1; mi >= 0; mi--) {
              if (messages[mi] && messages[mi].role === 'tool') {
                messages[mi].content += '\n\n[系统提醒：任务清单里还有 ' + (td.total - td.done) + '/' + td.total + ' 项没勾选完成。做完一项就调用 update_todos 把完整清单重新提交并标 done；继续推进，别停在半路。]';
                break;
              }
            }
          }
        }
        if (result.stopped) break;
        if (step >= segLimit) {
          if (step < hardCap) {
            /* 0.24：单段到顶 → 自动续段（把提醒附到最后一条工具结果里，对 OpenAI / Anthropic / Gemini 三种协议都安全） */
            seg++;
            segLimit = Math.min(hardCap, segLimit + stepBase);
            const nudge = '\n\n[系统提醒：已经连续调用工具 ' + step + ' 步（达到单段上限 ' + stepBase + ' 步），已自动进入第 ' + seg + ' 段继续，剩余额度 ' + (hardCap - step) + ' 步。请从停下的地方接着做，不要重复已完成的步骤；全部完成后直接给出最终答复；确实卡住就说明卡在哪、需要用户做什么。]';
            let attached = false;
            for (let mi = messages.length - 1; mi >= 0; mi--) {
              if (messages[mi] && messages[mi].role === 'tool') { messages[mi].content += nudge; attached = true; break; }
            }
            if (!attached) messages.push({ role: 'user', content: nudge.trim() });
            emitWait('已连续 ' + step + ' 步 · 自动续段（第 ' + seg + '/' + (1 + autoSegs) + ' 段）…');
          } else {
            /* 所有段都用完 ≠ 模型输出被截断：单独标记 limitHit，消息里给「▶ 继续」按钮 */
            result.limitHit = true;
            const last = { k: 'text', t: '（已达到单轮最多 ' + hardCap + ' 步工具调用上限' + (autoSegs ? '（每段 ' + stepBase + ' 步 × ' + (1 + autoSegs) + ' 段）' : '') + '，先停在这里；点下方「▶ 继续」或回复「继续」让我接着做。）' };
            bs.push(last);
            emit(opts, 'block', last);
            break;
          }
        }
      }
      result.truncated = truncated;
      const m = metaOf(entry);
      entry.t = m.text;
    } catch (e) {
      result.ok = false;
      result.error = 'Agent 循环异常：' + String((e && e.message) || e);
    }
    result.usage = usage;
    return result;
  }

  /* ---------------- 0.19 子 Agent 并行（dispatch_subagent） ---------------- */
  const MAX_SUB = 4;
  const SUB_STEPS = 10;
  const SUB_OUT = 4000;
  function normSubTasks(args) {
    let raw = [];
    if (args && Array.isArray(args.tasks)) raw = args.tasks;
    else if (args && Array.isArray(args.prompts)) raw = args.prompts;
    else if (args && typeof args.prompt === 'string') raw = [{ prompt: args.prompt }];
    const out = [];
    raw.slice(0, MAX_SUB).forEach(function (t, i) {
      let prompt = '', title = '';
      if (typeof t === 'string') prompt = t;
      else if (t && typeof t === 'object') { prompt = String(t.prompt || t.task || t.instruction || ''); title = String(t.title || t.name || ''); }
      prompt = prompt.trim();
      if (!prompt) return;
      out.push({ title: (title.trim().slice(0, 40)) || ('子任务 ' + (i + 1)), prompt: prompt.slice(0, 8000) });
    });
    return out;
  }
  async function runSubagents(args, ctx) {
    const tasks = normSubTasks(args);
    if (!tasks.length) return { ok: false, summary: '没有子任务', text: '错误：tasks 不能为空，请传 [{title?, prompt}]，每个 prompt 要写清完整指令。' };
    if (ctx.signal && ctx.signal.aborted) return { ok: false, canceled: true, summary: '已取消', text: '已取消（用户停止了任务）' };
    const t0 = Date.now();
    const childSteps = Math.max(2, Math.min(SUB_STEPS, maxSteps()));
    const results = await Promise.all(tasks.map(function (tk, idx) {
      const entry = { r: 'a', id: ctx.char && ctx.char.id, t: '', blocks: [] };
      const onStep = function (label) {
        if (ctx.onStep) { try { ctx.onStep('子任务 ' + (idx + 1) + '/' + tasks.length + '「' + tk.title.slice(0, 12) + '」· ' + label); } catch (e) {} }
      };
      return runCore({
        char: ctx.char, messages: [{ role: 'user', content: tk.prompt }], entry: entry,
        noSubagent: true, parentSignal: ctx.signal, maxStepsOverride: childSteps, onStep: onStep,
        confirm: ctx.confirm, autoApprove: ctx.autoApprove, allowTools: ctx.allowTools
      }, {}).then(function (r) {
        const m = metaOf(entry);
        return {
          title: tk.title, ok: r.ok !== false && !r.stopped, stopped: !!r.stopped, error: r.error || '',
          steps: r.steps || 0, toolCalls: r.toolCalls || 0, limitHit: !!r.limitHit, text: m.text || '',
          tools: m.tools || 0, usage: r.usage || null
        };
      }).catch(function (e) {
        return { title: tk.title, ok: false, stopped: false, error: '子任务异常：' + String((e && e.message) || e), steps: 0, toolCalls: 0, text: '', limitHit: false };
      });
    }));
    const okN = results.filter(function (r) { return r.ok; }).length;
    const totalSteps = results.reduce(function (a, r) { return a + (r.steps || 0); }, 0);
    const totalTools = results.reduce(function (a, r) { return a + (r.toolCalls || 0); }, 0);
    const lines = ['并行子任务完成 ' + okN + '/' + results.length + '（每个子 Agent 独立上下文，最多 ' + childSteps + ' 步；共 ' + totalSteps + ' 步 / ' + totalTools + ' 次工具调用，用时 ' + Math.max(1, Math.round((Date.now() - t0) / 1000)) + ' 秒）'];
    results.forEach(function (r, i) {
      lines.push('\n### 子任务 ' + (i + 1) + '：' + (r.title || '未命名'));
      lines.push('- 状态：' + (r.ok ? '完成' : (r.stopped ? '被停止' : '失败')) + ' · 步数 ' + (r.steps || 0) + ' · 工具 ' + (r.toolCalls || 0) + ' 次' + (r.limitHit ? ' · 达到步数上限' : '') + (r.error ? ' · ' + r.error : ''));
      lines.push('- 结果：\n' + clip(r.text || '（没有文本输出）', SUB_OUT));
    });
    const agg = { in: 0, out: 0, cached: 0, exactSteps: 0, estSteps: 0 };
    results.forEach(function (r) {
      if (!r.usage) return;
      agg.in += Number(r.usage.in) || 0; agg.out += Number(r.usage.out) || 0; agg.cached += Number(r.usage.cached) || 0;
      agg.exactSteps += Number(r.usage.exactSteps) || 0; agg.estSteps += Number(r.usage.estSteps) || 0;
    });
    return { ok: okN > 0, summary: '子任务 ' + okN + '/' + results.length + ' 完成', text: lines.join('\n'), usage: agg };
  }

  function stop() {
    if (activeStop) { try { activeStop(); return true; } catch (e) {} }
    return false;
  }

  /* 0.34：用户插话。返回累计待处理条数；正在流式请求时立即打断当前请求（不算停止），下一步就会读到新要求。
     不在运行中返回 0，调用方据此退回「排队」。 */
  function steer(text) {
    if (!running) return 0;
    const t = String(text == null ? '' : text).trim();
    if (!t) return 0;
    steerQ.push({ text: t.slice(0, 8000), at: Date.now() });
    if (activeSteerAbort) { try { activeSteerAbort(); } catch (e) {} }
    return steerQ.length;
  }

  return {
    TOOLS: TOOLS,
    MAX_STEPS: MAX_STEPS,
    maxSteps: maxSteps,
    run: run,
    stop: stop,
    steer: steer,
    pendingSteer: function () { return steerQ.length; },
    toolsEnabled: toolsEnabled,
    isRunning: function () { return running; },
    buildSystem: buildSystem,
    _debug: {
      meta: metaOf,
      clip: clip,
      pluginToolDefs: pluginToolDefs,
      allToolSchemas: allToolSchemas,
      allToolNames: allToolNames,
      compactLoop: compactLoop,
      isDangerTool: isDangerTool,
      permInfo: permInfo,
      normSubTasks: normSubTasks,
      runSubagents: runSubagents
    }
  };
})();
