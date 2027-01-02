/* =========================================================
   Tonari · English UI dictionary (0.31)
   中文是源语言（业务代码里的原文），这里按「原文 → 译文」查表；未收录的文本保留中文。
   t = 整串精确匹配 · f = 前缀匹配（长段落）· p = 正则（动态数字 / 句子）· h = 整段 HTML 覆盖
   ========================================================= */
window.I18n.add('en', {
  t: {
    /* ---- 顶栏 / ⋯ 更多 ---- */
    '▸ 工作台': '▸ Workbench',
    '🌇 千核市': '🌇 Qianhe City',
    '默认档案': 'Default profile',
    '更多': 'More',
    '界面语言': 'Language',
    '异档': 'Anomalies',
    '◇ 异档': '◇ Anomalies',
    '音效': 'Sound',
    '开': 'On',
    '关': 'Off',
    '自动轮播': 'Auto slideshow',
    '停止操作后，每隔一段时间自动翻到下一张卡': 'When idle, flip to the next card after a while',
    '间隔': 'Interval',
    '玩法工坊': 'Game workshop',
    '换游戏 ↗': 'Swap games ↗',
    '玩法说明': 'How to play',
    '工具': 'Tools',
    '2.5D 选角演出': '2.5D casting show',
    '协作卡包': 'Squad decks',
    '插件中心': 'Plugin center',
    '更多设置': 'More settings',

    /* ---- 工作台 ---- */
    '← 卡册': '← Deck',
    '不思考 · 不发 thinking': "Off · don't send thinking",
    '低 · low': 'Low · low',
    '更快、省 token': 'Faster · saves tokens',
    '高 · high': 'High · high',
    '默认强度': 'Default effort',
    '最高 · max': 'Max · max',
    '想得最深、最慢': 'Deepest · slowest',
    '思考 关 ▾': 'Think Off ▾',
    '思考 低 ▾': 'Think Low ▾',
    '思考 高 ▾': 'Think High ▾',
    '思考 最高 ▾': 'Think Max ▾',
    '思考 关': 'Think Off',
    '思考 低': 'Think Low',
    '思考 高': 'Think High',
    '思考 最高': 'Think Max',
    '伙伴区': 'Party',
    '👥 伙伴区': '👥 Party',
    '侧栏': 'Preview',
    '🗂 工作区': '🗂 Workspace',
    '设置': 'Settings',
    '接口设置': 'API settings',
    '＋ 新建对话': '＋ New chat',
    '今天': 'Today',
    '新对话': 'New chat',
    '刚刚': 'just now',
    '机柜余量': 'Rack headroom',
    '共享集群 · 四家店通用': 'Shared cluster · all four shops',
    '值班同事': 'On-duty crew',
    '点一下换 TA 接话': 'Click to hand the reply over',
    '思考过程': 'Thinking process',
    '开场白': 'Opening',
    '↓ 回到最新': '↓ Back to latest',
    '卡包': 'Deck',
    '🎴 卡包': '🎴 Deck',
    '把卡': 'Drag a card',
    '拖到输入框': 'into the input',
    '=换 TA 接话 ·': '= to hand the reply over ·',
    '拖到某条回复上': 'onto a reply',
    '=让 TA 接力继续': '= to let them carry on',
    '群聊 关': 'Group chat off',
    '群聊 开': 'Group chat on',
    '换包 ▾': 'Swap deck ▾',
    '收包': 'Stow deck',
    '卸下': 'Detach',
    '正在思考…': 'Thinking…',
    '正在写回复…': 'Writing reply…',
    '继续处理…': 'Continuing…',
    '趁它干活，去「明天见」转一圈 →': 'While it works, visit “See You Tomorrow” →',
    '🧠 进入 TA 的脑子 · 夜巡档案（四桩旧案）': '🧠 Step into their mind · Night Watch (four cold cases)',
    '思考 / 调用工具 / 写回复期间都可以去玩 · 回复在后台继续，回来就能看到': 'Play while it thinks, calls tools or writes — the reply keeps going in the background',
    '插件命令': 'Plugin commands',
    '↑↓ 选 · Enter 填入 · Esc 关闭': '↑↓ select · Enter insert · Esc close',
    '@ 角色 / 文件 / 文件夹': '@ character / file / folder',
    '↑↓ 选 · Enter 确认 · Esc 关闭': '↑↓ select · Enter confirm · Esc close',
    '上下文用量': 'Context usage',
    '系统提示词': 'System prompt',
    '工具定义': 'Tool definitions',
    '对话消息': 'Messages',
    '工具结果': 'Tool results',
    '输入草稿 / 附件': 'Draft / attachments',
    '离线人格': 'Offline persona',
    '正在听…': 'Listening…',
    'Enter 发送 · Shift+Enter 换行': 'Enter to send · Shift+Enter for a new line',
    '■ 停止': '■ Stop',
    '同一局域网 · 聊天 / 传文件 / 联机': 'Same Wi-Fi · chat / files / LAN games',
    '文心一言': 'ERNIE Bot',
    '豆包': 'Doubao',
    '离线人格模拟': 'Offline persona',
    'API 回复': 'API reply',
    '已停止': 'Stopped',
    '上次中断': 'Interrupted',
    '步数上限': 'Step limit',
    '输出被截断': 'Truncated',
    '⏳ 进行中': '⏳ Working',
    '进行中': 'Working',
    '⧉ 复制': '⧉ Copy',
    '✎ 编辑重发': '✎ Edit & resend',
    '🔊 朗读': '🔊 Read aloud',
    '↻ 重新生成': '↻ Regenerate',
    '▶ 继续': '▶ Continue',
    '▶ 继续写': '▶ Keep writing',
    '📦 本轮产物': '📦 Artifacts this round',

    /* ---- 权限弹窗 ---- */
    'PERMISSION · 需要你的确认': 'PERMISSION · your confirmation needed',
    '拒绝': 'Deny',
    '允许一次': 'Allow once',
    '本轮对话全部允许': 'Allow all in this chat',
    '以后都允许此工具': 'Always allow this tool',
    '允许完全访问': 'Full access',
    '（无参数）': '(no arguments)',
    '执行命令': 'run commands',
    '运行 Node 脚本': 'run Node scripts',
    '运行 Python 脚本': 'run Python scripts',
    '启动 / 停止后台任务': 'start / stop background jobs',
    '删除文件 / 文件夹': 'delete files / folders',
    '移动 / 重命名': 'move / rename',
    '回滚工作区快照': 'roll back the workspace snapshot',
    '它想在工作区里执行一条 shell 命令：': 'It wants to run a shell command in the workspace:',
    '执行前会自动给工作区做一份快照；跑坏了可在「🗂 工作区」里回滚。': 'A workspace snapshot is taken first; roll back from “🗂 Workspace” if something breaks.',
    '它想删除工作区里的：': 'It wants to delete from the workspace:',
    '目录会递归删除（删除前会自动快照，可回滚）。': 'Folders are deleted recursively (a snapshot is taken first; rollback is possible).',
    '它想移动 / 重命名：': 'It wants to move / rename:',
    '移动前会自动快照。': 'A snapshot is taken first.',
    '它想把工作区回滚到快照：': 'It wants to roll the workspace back to snapshot:',
    '快照之后新增的文件会被删除。': 'Files added after the snapshot will be deleted.',
    '它想用 Node 运行工作区里的代码：': 'It wants to run workspace code with Node:',
    '它想用 Python 运行工作区里的代码：': 'It wants to run workspace code with Python:',
    '代码会以当前用户身份在你的电脑上运行；跑之前会自动快照工作区。': 'The code runs on your computer as you; the workspace is snapshotted first.',
    '它想停止后台任务：': 'It wants to stop a background job:',
    '它想在后台启动一个任务：': 'It wants to start a background job:',
    '后台任务同样是 shell 命令，会以当前用户身份运行；可在任务列表里停止。': 'Background jobs are shell commands running as you; stop them from the job list.',

    /* ---- 设置：导航 + 通用 + 关于标题 ---- */
    '通用': 'General',
    '档案': 'Profiles',
    '外观': 'Appearance',
    '智能体': 'Agent',
    '定时任务': 'Scheduled tasks',
    '对话': 'Chat',
    '模型': 'Models',
    '桌面与桌宠': 'Desktop & pet',
    '快捷键': 'Shortcuts',
    '数据与安全': 'Data & security',
    '关于': 'About',
    '对话区的阅读舒适度与界面表现。': 'Reading comfort and presentation of the chat area.',
    '显示': 'Display',
    '改动立即生效并自动保存': 'Changes apply instantly and save automatically',
    '对话正文字号': 'Chat font size',
    '只影响对话气泡里的文字大小（12–18 px），代码块与工具卡片不变。': 'Only affects message text size (12–18 px); code blocks and tool cards stay the same.',
    '界面动效': 'UI motion',
    '消息淡入、弹层过渡、打字光标等动画。电脑卡顿或不喜欢动效时可以关掉。': 'Fade-ins, transitions, typing cursor and similar animations. Turn off if your computer lags or you prefer less motion.',
    '回复完成时发系统通知（窗口在后台时）': 'Notify when a reply finishes (window in background)',
    'AI 回复好了而窗口没在前台时，弹一条系统通知；桌面端用 Windows 原生通知，浏览器里会先请求通知权限。': 'Shows a system notification when the AI reply is ready while the window is in the background. The desktop app uses native Windows notifications; browsers ask for permission first.',
    '界面语言 · Language': 'Language',
    '简体中文 / English / 日本語，点一下立即切换并记住。界面文字实时翻译；卡册故事、千核市剧情、游戏正文与更新日志仍是中文原文。': '简体中文 / English / 日本語 — click to switch instantly (remembered). UI text is translated live; card stories, Qianhe City plot, game content and the changelog remain in Chinese.',
    '简体中文': '简体中文',
    '给用户的提示': 'Tips',
    '工具与桥接': 'Tools & bridge',
    '接口与工作区': 'API & workspace',
    '每个角色的 API Key、协议、思考强度在顶栏「接口设置」；本地文件夹桥接与工具开关在「🗂 工作区」或本设置「智能体」里。': 'Each character’s API key, protocol and thinking effort live in “API settings” in the header; the local folder bridge and tool switches are under “🗂 Workspace” or “Agent” in Settings.',
    '配置当前角色接口': 'Configure current character',

    /* ---- 伙伴区（首页 / 房间 / 预览层） ---- */
    '伙伴区 · 同一局域网一起玩': 'Party · play together on the same Wi-Fi',
    '我当房主 · 创建房间': 'Host a room',
    '房间名': 'Room name',
    '你的昵称': 'Your nickname',
    '房间密码': 'Room password',
    '至少 4 位': 'At least 4 characters',
    '端口': 'Port',
    '可不填（默认 45900 起自动找）': 'Optional (auto from 45900)',
    '🏠 创建并进入房间': '🏠 Create and enter room',
    '加入伙伴的房间': "Join a friend's room",
    '附近的房间': 'Nearby rooms',
    '🔎 搜索同一 Wi-Fi 里的房间': '🔎 Search rooms on this Wi-Fi',
    '点「搜索」自动找同一局域网里正在开房的伙伴（走 UDP 发现，不用知道 IP）。': 'Click Search to find hosts on your LAN automatically (UDP discovery — no IP needed).',
    '房主地址': 'Host address',
    'IP:端口，也支持完整 http:// 地址': 'IP:port, or a full http:// address',
    '🚪 加入房间': '🚪 Join room',
    '🔒 只能连': '🔒 Only',
    '本机 / 同一局域网（192.168.*、10.*、172.16–31.*）': 'localhost / LAN addresses (192.168.*, 10.*, 172.16–31.*)',
    '的地址；房主会看到你的昵称，输错密码 6 次会被临时挡住 1 分钟。': 'are allowed; the host sees your nickname; 6 wrong passwords block you for a minute.',
    '房主': 'Host',
    '自动': 'Auto',
    '起个名字': 'Name your room',
    '房主设的密码': 'Password set by the host',
    '只有知道密码的人能进': 'Only people with the password can join',
    '📎 房间文件': '📎 Room files',
    '🎲 游戏大厅': '🎲 Game lobby',
    '💾 对局自动存档：离开、刷新、关房重开都会接着下': '💾 Games auto-save: leave, refresh or reopen the room and continue where you left off',
    '👥 在线伙伴': '👥 Online',
    '说点什么…（Enter 发送）': 'Say something… (Enter to send)',
    '传文件给房间里的伙伴（≤48MB）': 'Send a file to the room (≤48MB)',
    '交给 AI': 'To AI',
    '🤖 交给 AI': '🤖 To AI',
    '保存': 'Save',
    '⬇ 保存': '⬇ Save',
    '关闭（Esc）': 'Close (Esc)',
    '文件预览': 'File preview',
    '作为附件加到 AI 输入框': 'Add as an attachment to the AI input',
    '保存到工作区 伙伴文件/': 'Save to workspace 伙伴文件/',
    '（空文件）': '(empty file)',
    '点空白处或按 Esc 关闭': 'Click outside or press Esc to close',
    '点播放试听 · 点空白处或按 Esc 关闭': 'Press play to listen · click outside or press Esc to close',
    '点播放 · 点空白处或按 Esc 关闭': 'Press play · click outside or press Esc to close',
    'PDF 预览 · 如果一片空白，说明本机没有 PDF 查看组件，点右上「⬇ 保存」后在电脑上打开': 'PDF preview · if blank, this system has no PDF viewer — click “⬇ Save” and open it locally',

    /* ---- 玩法工坊 ---- */
    'GAME WORKSHOP · 玩法工坊': 'GAME WORKSHOP',
    '换一个游戏来玩': 'Swap in another game',
    '千核市：明天见': 'Qianhe City: See You Tomorrow',
    '默认自带': 'Built-in',
    '第五家店收件铺 · 28 天经营 × 剧情 × 对账': 'Fifth shop, the parcel office · 28 days of business × story × reconciliation',
    '入口：顶栏「🌇 千核市」、工作台等待面板': 'Entry: “🌇 Qianhe City” in the header, and the workbench wait bar',
    '＋ 换成我的游戏…': '＋ Use my game…',
    '第 1 天之后': 'After Day 1',
    '城图三章 · 补圈 / 长大 / 当家 · 无尽沙盒': 'Three chapters · Grow / Rule / Own · endless sandbox',
    '入口：第 1 天之后结局、千核市账本「进城」': 'Entry: After Day 1 endings, or the city ledger → “Enter the city”',
    '夜巡档案': 'Night Watch files',
    '四桩旧案 · 四个街区搜证推理（同一条街的前传）': 'Four cold cases · sleuth across four districts (prequel on the same street)',
    '入口：「⋯ → 异档」、工作台「进入 TA 的脑子」、千核市「旧案重读」': 'Entry: ⋯ → Anomalies, workbench “Step into their mind”, Qianhe City “Re-read old cases”',
    '对账簿': 'Reconciliation ledger',
    '组簿 / 装订 / 撕页（账本里的对账簿入口）': 'Bind / staple / tear pages (the ledger entry inside the city)',
    '入口：千核市 / 城内 账本 → 对账簿': 'Entry: the ledger inside Qianhe City → reconciliation ledger',
    '联机游戏（伙伴区）': 'LAN games (Party)',
    '同一局域网的伙伴一起玩 · 内置联机五子棋；可换成自己写的联机 HTML（用 window.WBParty 收发消息）': 'Play with people on your Wi-Fi · built-in LAN Gomoku; swap in your own HTML (send/receive with window.WBParty)',
    '入口：顶部「⋯ → 👥 伙伴区」→ 游戏大厅 开一桌': 'Entry: ⋯ → 👥 Party → Game lobby → start a table',
    '关闭': 'Close'
  },

  /* ---- 前缀匹配（长段落整段翻译） ---- */
  f: [
    ['我是 DeepSeek。把活交给我吧', "I'm DeepSeek. Hand me the work — once an API is connected I don't just chat: I read and write workspace files, edit code, run commands, browse the web and do the math."],
    ['点右上角「🗂 工作区」可以看 AI 写的文件', 'Use “🗂 Workspace” at the top right to browse or download files the AI wrote, or start the local bridge to work directly on a project folder on your computer.'],
    ['输入 @ 可以指名某位同事接话', 'Type @ to pick which crew member answers (for that message), or to reference a file or folder. Tap the mic instead of typing. One conversation shares memory; start a fresh one with “＋ New chat” — the old one stays in the list on the left. In a deck conversation, drag a card onto a reply or into the input box to let the next crew member take over. While I work, you can also step into my mind.'],
    ['窗口大小只决定本地', 'The window size only sets the local auto-compaction threshold and this estimate: a bigger window carries more history and compresses later (and costs more). What the model can really accept is capped by the API; if the API says the context is too long, older turns are compacted automatically and the request is retried.'],
    ['每个角色的 API Key 只保存在本机浏览器', "Each character's API key stays in this browser · Tool calling (Agent) on: read/write workspace files · run commands · browse the web · Connect a local folder in “🗂 Workspace” · Type @ to pick a character or reference files or folders · Characters without a key use the offline persona."],
  ],

  /* ---- 正则（动态句子） ---- */
  p: [
    ['^💾 存档 (\\d+) 手$', '💾 Saved · $1 moves'],
    ['^(\\d+) 秒$', '$1 s'],
    ['^正在调用 (.+)…$', 'Calling $1…'],
    ['^已等待 (\\d+) 秒$', 'Waited $1 s'],
    ['^约 (.+) tokens（估算）$', '~$1 tokens (est.)'],
    ['^(.+?) 上下文 · 适中$', '$1 context · Balanced'],
    ['^(.+?) 上下文 · 偏小$', '$1 context · Compact'],
    ['^(.+?) 上下文 · 偏大$', '$1 context · Roomy'],
    ['^(.+?) 上下文 · 小$', '$1 context · Small'],
    ['^(.+?) 上下文 · 大$', '$1 context · Large'],
    ['^上下文用量约 (.+?)（(.+?)）· 点开查看明细并调整窗口（8K–1M）$', 'Context ~$1 ($2) · click for details and window size (8K–1M)'],
    ['^(.+?) 还没接 API（离线人格）· 点一下配置它自己的接口$', "$1 isn't connected to an API yet (offline persona) · click to set up its own"],
    ['^(.+?) 想执行命令$', '$1 wants to run a command'],
    ['^(.+?) 想运行 Node 脚本$', '$1 wants to run a Node script'],
    ['^(.+?) 想运行 Python 脚本$', '$1 wants to run a Python script'],
    ['^(.+?) 想启动 / 停止后台任务$', '$1 wants to start / stop a background job'],
    ['^(.+?) 想删除文件 / 文件夹$', '$1 wants to delete files / folders'],
    ['^(.+?) 想移动 / 重命名$', '$1 wants to move / rename'],
    ['^(.+?) 想回滚工作区快照$', '$1 wants to roll back the workspace snapshot'],
    ['^已保存到工作区：(.+)$', 'Saved to workspace: $1'],
    ['^已发送「(.+)」$', 'Sent “$1”'],
    ['^插件中心：用一段 JS 自由创建插件.*$', 'Plugin center: build plugins with a snippet of JS'],
    ['^🧠 进入 TA 的脑子 · 夜巡档案.*$', '🧠 Step into their mind · Night Watch (four cold cases)']
  ],

  /* ---- 整段 HTML 覆盖 ---- */
  h: {
    '#pmHomeLead': 'Open a room with people on <b>the same Wi-Fi / LAN</b>: the host sets a password and friends join by address — <b>chat, swap files and play LAN games together</b>. The host can also show a <strong>phone QR code</strong> so phones can send photos / files straight into the room; any room file can be <strong>dragged into the AI input on the left</strong>. Everything stays on your own LAN; the room exists only while the host keeps this app open.',
    '#pmHomeTip': '💡 The first time, Windows may show a “Windows Security Alert” — tick <b>Private networks</b> and click <b>Allow access</b>, or friends on the same Wi-Fi cannot connect. The room keeps running while the host minimizes or closes the window to the tray.',
    '#pmFilesTip': 'Click a file to preview it (images / text / audio / video / PDF); drag it into the AI input on the left, or click “To AI”; “Save” writes it to <code>伙伴文件/</code> in your workspace. Files are staged on the host’s computer and cleared when the room closes (≤ 48 MB each).',
    '#pmGamesTip': 'Start a table and friends click “Join”: the first two play, others spectate; swap in your own HTML in the Game workshop (use <code>WBParty</code> to send and receive messages).',
    '#gsLead': 'All built-in games stay. Put your own web mini-game (<b>a single HTML file</b>, inline CSS / JS welcome) in any game slot: <b>the entry stays the same</b> and opens your game; “Restore default” at any time. Import a page written by the AI (e.g. snake.html from the preview) directly; finished ones can be <strong>shared locally</strong> (download a .wbgame file or copy a share code — no server involved). The <strong>🎲 LAN games (Party)</strong> slot at the bottom takes a multiplayer game (use <code>WBParty</code> to send and receive messages) for a whole room to play.',
    '#gsTip': 'Max 2 MB per game; runs offline; keyboard, touch, Canvas and localStorage saves supported (stored in the current profile). Import again to replace a custom game.',
    '#helpModal .modal-card': `
    <button class="modal-x" id="helpClose" type="button" aria-label="Close">×</button>
    <p class="modal-kicker">HOW TO PLAY</p>
    <h2 id="helpTitle">Tonari — your desk-side AI companion</h2>
    <ul class="help-list">
      <li><span class="hi">🛟</span><div><b>Stuck? Ask the AI in the workbench first</b><p>Once an API is connected, it is more than a chat: it reads workspace files, opens settings, runs checks, edits code and inspects errors — <b>it solves most day-to-day problems itself</b>. Just tell it what went wrong (e.g. “my API returns 401, check my settings”). For install / API-key walkthroughs read <code>API_GUIDE.md</code> (Chinese); if the app won't start or no API is connected yet, open an Issue on GitHub.</p></div></li>
      <li><span class="hi">▸</span><div><b>Workbench: an AI agent that actually does the work</b><p>Click 「▸ Workbench」 at the top right. Connect each character to its own API in 「API settings」 (OpenAI-compatible providers such as DeepSeek / OpenAI / Grok / Qwen / Kimi / OpenRouter / Ollama, Anthropic Claude, or Google Gemini). With a key it becomes a real Agent: it reads and writes workspace files, edits code, runs commands, browses the web and keeps a todo list. Without a key it talks as an offline persona.</p></div></li>
      <li><span class="hi">🗂</span><div><b>Workspace, preview and permissions</b><p>「🗂 Workspace」 shows files the AI wrote and can connect a real folder on your computer through the local bridge. Web pages and code open in the side preview without downloading. Before sensitive actions (shell commands, deleting, moving, rolling back) it asks first: Deny / Allow once / Allow all in this chat / Always allow this tool / Full access.</p></div></li>
      <li><span class="hi">👥</span><div><b>Party: same Wi-Fi, zero cloud</b><p>In the Workbench header click 「👥 Party」 to open the right-hand dock. The host (desktop app) sets a room password; friends join by address, chat, swap files and play LAN games. The host can show a phone QR code — scan it to send photos or files from a phone. Drag any room file into the AI input or click 「To AI」.</p></div></li>
      <li><span class="hi">🎴</span><div><b>Deck, games and workshop</b><p>The deck screen (「AI 卡册」) is the showcase: characters, 2.5D cards and a story city. Under 「⋯ → Game workshop」 you can swap in your own HTML mini-games, including a multiplayer one for Party. Card stories, Qianhe City and the mystery games are written in Chinese for now.</p></div></li>
      <li><span class="hi">🌐</span><div><b>Language &amp; privacy</b><p>Switch between 简体中文 / English / 日本語 any time under 「⋯ → Language」 or Settings → General. Everything — chats, keys, decks, saves — stays in this browser / on this computer; nothing is uploaded to us.</p></div></li>
    </ul>
    <div class="modal-foot"><button class="btn primary" id="helpOk" type="button">Start</button></div>`
  }
});



/* ---- 0.31 追加：伙伴区房间 / 预览层 / 标题 / 角色昵称 ---- */
window.I18n.add('en', {
  t: {
    '🏠 房主': '🏠 Host',
    '已连接': 'Connected',
    '重连中…': 'Reconnecting…',
    '我是': 'You are',
    '📱 扫码传文件': '📱 Phone upload',
    '✕ 关闭房间': '✕ Close room',
    '↩ 离开房间': '↩ Leave room',
    '📮 邀请伙伴（同一 Wi-Fi）输入这个地址：': '📮 Invite friends (same Wi-Fi) — give them this address:',
    '密码：你刚才设的那个 · 桌面端 / 网页版都能加入': 'Password: the one you set · desktop and web can both join',
    '手机扫码传文件': 'Phone QR upload',
    '（未检测到局域网地址）': '(no LAN address detected)',
    '📋 复制链接': '📋 Copy link',
    '🔄 换一张码': '🔄 New code',
    '收起二维码': 'Hide QR',
    '同一 Wi-Fi 才能打开；也可以手动输入下面的链接：': 'Must be on the same Wi-Fi; or type the link below:',
    '移出': 'Remove',
    '我': 'me',
    '还没有伙伴，把地址发给他们吧': 'No one here yet — send them the address',
    '现在没有进行中的对局，点上面开一桌。': 'No games in progress — start a table above.',
    '加入': 'Join',
    '进入': 'Enter',
    '联机五子棋': 'LAN Gomoku',
    '自定义联机游戏': 'Custom LAN game',
    '等待连接…': 'Waiting…',
    '正在加载…': 'Loading…',
    '大肥鱼': 'Big Whale',
    '橙发大小姐': 'Orange-haired Lady',
    '银发龙娘': 'Silver-haired Dragon Girl',
    '夜市摊主': 'Night Market Stallkeeper',
    '双倍猫耳': 'Twin Cat Ears',
    '黑猫书虫': 'Black Cat Bookworm',
    '执扇千问': 'Fan-bearing Qianwen',
    '月读少女': 'Tsukuyomi Girl',
    '文心先生': 'Mr. ERNIE',
    '快乐团子': 'Happy Dumpling'
  },
  f: [
    ['手机连同一个 Wi-Fi，用相机 / 微信扫左边的码', 'Connect the phone to the same Wi-Fi, scan the code with the camera or WeChat → open the web page and tap “Take photo / Choose file” to send to the room. No app, no password; you can also send a quick message.'],
    ['没检测到局域网地址（电脑没连 Wi-Fi？）', 'No LAN address found (is this computer offline?) — phones cannot scan right now; connect to the same router and try again.'],
    ['还在房间', 'still in the room']
  ],
  p: [
    ['^(.+?) · 你是房主$', '$1 · you are the host'],
    ['^(.+?) · 已加入房间$', '$1 · joined'],
    ['^正在加载「(.+)」…$', 'Loading “$1”…'],
    ['^(\\d+) × (\\d+) 像素 · 共 (.+) · 点空白处或按 Esc 关闭$', '$1 × $2 px · $3 total · click outside or press Esc to close'],
    ['^文本较长，只显示前 (\\d+) KB（共 (.+)） · 点空白处或按 Esc 关闭$', 'Long text — showing the first $1 KB (of $2) · click outside or press Esc to close'],
    ['^(.+?) · AI 卡册$', '$1 · AI Deck'],
    ['^AI 卡册$', 'AI Deck'],
    ['^离线人格 · 点「⚙ 接口设置」给 (.+) 接上它自己的 API$', '$1 is an offline persona · click “⚙ API settings” to connect its own API'],
    ['^给 (.+) 派活…（Enter 发送 · @ 指名同事 / 文件 / 文件夹）$', 'Give $1 a task… (Enter to send · @ to pick a crew member / file / folder)']
  ]
});

/* ---- 0.31 追加 2：角色全名 + DeepSeek 思考说明 ---- */
window.I18n.add('en', {
  t: {
    'DeepSeek · 大肥鱼': 'DeepSeek · Big Whale',
    'Claude · 橙发大小姐': 'Claude · Orange-haired Lady',
    'GPT · 银发龙娘': 'GPT · Silver-haired Dragon Girl',
    'Grok · 夜市摊主': 'Grok · Night Market Stallkeeper',
    'Gemini · 双倍猫耳': 'Gemini · Twin Cat Ears',
    'GLM · 黑猫书虫': 'GLM · Black Cat Bookworm',
    'Qwen · 执扇千问': 'Qwen · Fan-bearing Qianwen',
    'Kimi · 月读少女': 'Kimi · Tsukuyomi Girl',
    '文心一言 · 文心先生': 'ERNIE Bot · Mr. ERNIE',
    '豆包 · 快乐团子': 'Doubao · Happy Dumpling',
    '当前接口：DeepSeek 官方：勾选思考发送': 'Current API: DeepSeek official — sends thinking when enabled',
    '（低 low / 高 high / 最高 max）；关闭发送': ' (low / high / max); Off sends nothing'
  }
});

/* ---- 0.31 追加 3：开场白 / 房间空态 / 开一桌 / 开房提示 ---- */
window.I18n.add('en', {
  t: {
    '还没有文件。点聊天框左边的 📎 发一个，或者用上面的「📱 手机扫码」从手机传。': 'No files yet. Use the 📎 next to the chat box to send one, or the 「📱 Phone upload」 panel above to send from your phone.',
    '还没有文件。点聊天框左边的 📎 发一个。': 'No files yet. Use the 📎 next to the chat box to send one.',
    '房间开好了！把上面的地址发给同一局域网里的伙伴，密码是你设的那个；手机想传文件的话扫左边的码就行。': 'Room is open! Share the address above with friends on your Wi-Fi — the password is the one you set. For files from a phone, scan the QR code on the left.',
    '你好，我是 Tonari': 'Hello, this is Tonari'
  },
  p: [
    ['^🎲 开一桌：(.+)$', '🎲 Start a table: $1'],
    ['^房间已开始 · 本机 (.+)$', 'Room started · local $1']
  ],
  w: function (name, mindOk) {
    return "I'm " + name + ". Hand me the work — once an API is connected I don't just chat: I read and write workspace files, edit code, run commands, browse the web and do the math.\n" +
      "Use “🗂 Workspace” at the top right to browse or download files the AI wrote, or start the local bridge to work directly on a project folder on your computer.\n" +
      "Type @ to pick which crew member answers (for that message), or to reference a file or folder; tap the mic instead of typing. " +
      "One conversation shares memory; start a fresh one with “＋ New chat” — the old one stays in the list on the left. " +
      "In a deck conversation, drag a card onto a reply or into the input box to let the next crew member take over." +
      (mindOk ? ' While I work, you can also step into my mind.' : '');
  }
});
