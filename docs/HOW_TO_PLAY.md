# Tonari · 怎么玩 · 画风 / 成本 · 文件结构 · 下一步

> 0.35 从 [README.md](../README.md) 拆出，让仓库首页只保留概览。

## 怎么玩（四层）

### 1）卡册：翻卡、戳立绘
| 操作 | 效果 |
|---|---|
| **拖拽卡牌** / 滚轮 / `←` `→` / 左右箭头 / 底部头像 / 点侧牌 | 10 张卡循环切换；滚轮连续滚动**连贯快速**（不再一次只切一张），单次鼠标滚轮仍只走一格 |
| **无人操作自动轮播** | 默认开启：停止操作后每隔一段时间自动翻下一张（打开弹窗 / 工作台 / 千核市 / 拖拽 / 切后台时暂停，面板打开时也不翻）。**点顶栏「⟳ 轮播 5s」弹出设置面板**：开关 + 滑杆 **2–20 秒** + 快捷档（2 / 3 / 5 / 8 / 12 / 20 秒），都记住 |
| **点击立绘**（或 `Enter` / 空格） | 心情互动：开心 → 害羞 → 嗔怒 → 赌气（2.5 秒内连戳递进，停顿后复位）；台词气泡 + 腮红 / 粒子 + 音效 |
| **每日好感限额** | 戳立绘每天只能 +1（上限 100）；当天去工作台和这张卡说过话后，点击上限提到 **4**（+3）。卡面底部实时显示「今日好感 n/1 · 聊过天 +3」 |
| 卡面 **「换封面」 / 「还原默认」** | 从本机选一张图（3:4 居中裁切、压成 600×800，存本机）当卡面，卡片、底部头像、工作台头像 / 名单、脑中世界的立牌和开场图都会跟着换；**原始立绘文件不动**，点「还原默认」立刻回去 |
| 卡面 **「✦ 进入 TA 的脑子」** | 进入该角色的脑子（不会误触好感）：四位已开放的直接落到 TA 的街区现场，其余 6 位是「未开放的街区」占位页 |
| 顶栏 **「▸ 工作台」** | 进入 AI 工作台；顶栏 **「◇ 异档 0/5」** 打开异常档案；顶栏 **「🎴 卡包」** 打开协作卡包列表（有卡包时显示数量） |
| **组包模式：上滑卡牌** | 在卡包列表点「＋ 抽卡组新包」回到卡册：把当前卡牌 **向上滑 ≥64px** 就把它抽进卡包（托盘槽位 + 小卡飞过去）；横向拖仍是翻卡；也可点托盘「＋ 从名单选」从 10 位里挑；集齐 2–4 位点「✦ 组成卡包」→ 全屏星光成包（可点任意处跳过）→ 起名 / 再调一下 / 保存并打开 |
| 顶栏 `♪ 音效` / `⟳ 轮播` / `玩法` | 音效开关 / 自动轮播（开关 + 调速面板）/ 玩法说明（可重置好感） |

好感与每日限额存在本机浏览器；每天 0 点按本地日期自动重置（每张卡独立计算：点 TA 一次 + 去工作台和 TA 聊过天）。

### 2）工作台：每个 AI 各接各的 API、多段对话、共享一份记忆、附件、语音、@文件、思考强度、换包 / 群聊
- 右上角 **「⚙ 接口设置」**：先选「**为谁配置**」（10 个角色各自一份配置，互不影响），再选预设 DeepSeek / OpenAI / 硅基流动 / Ollama 本地 / 自定义，填 Base URL、模型名、API Key 即可。
  - **只配了谁，谁才接通**；没配的角色走离线人格。主区顶部「值班同事」条里接通的会亮**绿点**，顶栏状态显示「已接通 · 模型名」或「离线人格」。
  - 走标准 OpenAI 兼容 `POST {base}/chat/completions`，`stream: true` 逐字流式显示；也可以直接填到 `/chat/completions` 结尾的完整地址。
  - **不填 Key 也能用**：自动走「离线人格模拟」（每个角色按人设回复，带离线标签）。请求失败 / 超时 / 跨域被拦时也会自动降级并在气泡里说明。
  - Key 只存在本机 `localStorage`（`ai-wb-api-v2`），请求由浏览器直连服务商，不经过任何中转。
  - ⚠️ 部分服务商不允许浏览器跨域（CORS）。被拦时请用本地 Ollama（如 `http://localhost:11434/v1`）或自建代理。
  - ⚠️ **在 IDE / 工具的内置预览面板里接不上 API（气泡里写「接口没接通：Failed to fetch」）**：预览服务（`http://127.0.0.1:*/static-html/...`）给页面加了 `Content-Security-Policy`，`connect-src` 只放行本机地址和少数内置域名——**发往 `api.deepseek.com` 等外部接口的请求会被浏览器直接拦下，Key 根本没发出去**，与 Key、模型名无关。接真 API 请 **双击 `index.html` 用 Edge / Chrome 直接打开**（`file://` 没有这层限制；实测 DeepSeek 官方允许 `Origin: null` 与 `http://127.0.0.1:*` 跨域），或在文件夹里运行 `python -m http.server` 后访问 `http://127.0.0.1:8000`。预览页 / 双击页 / `127.0.0.1:8000` 三者的 `localStorage` 按来源隔离：**接口配置与游戏存档互不相通**，在哪套里玩就在哪套里重新填一次 Key。0.11.1 起，预览页的接口设置里会直接显示警告，请求被 CSP 拦截时气泡会说明原因而不是只报 `Failed to fetch`。0.12 起报错从 AI 正文拆成独立提示条，离线 / 失败回复不再进入模型上下文；如果接通后模型还说你「接口是 401」，那是旧版留下的失败记录在历史里（旧记录已自动剥离报错前缀并过滤出上下文），发一条新消息即可。
- **左侧全高对话列表**：左栏现在**只放对话**——顶部是 **「＋ 新建对话」**，下面占满整列剩余高度、自己滚动，按 **今天 / 昨天 / 更早** 分组；底部只留一张小「机柜余量」卡。**角色名单已挪到主区顶部**（横向头像胶囊「值班同事」条，可横向滑），所以对话再多也不会把谁挤没。
  - 每段标题自动取第一句话（截 14 字）或首个附件名 + 相对时间；点「＋ 新建对话」**不会清掉旧的**：新开一段空白对话，旧的留在列表里，点一下就能切回去；每段对话有自己独立的共享记忆，互不串味。鼠标移到某段上（或当前段）右侧出现 **×** 可删除（至少保留一段）。刷新 / 重开浏览器后对话和当前选中的一段都还在。
  - **自定义命名**：点对话行的 **✎** 或 **双击标题** → 行内输入框（≤24 字；`Enter` / 点别处失焦保存，`Esc` 取消）；留空保存 = 恢复自动标题（取首句 / 首个附件名）。自定义名存 `convs[].name`，命过名的空对话刷新后也会保留；改过名的对话再发消息标题不会被自动覆盖。
- **共享记忆（v3，按对话隔离）**：**同一段对话里只有一条共享对话线程**——你在这段对话里对任何一位说过的话、任何一位回过的内容，都存在同一条线程里，切换角色只是换「谁坐在桌前接话」，聊天记录不消失、可上下回看。
  - 每次请求会把最近 **24 条**共享消息转成上下文发给当前模型：它自己的话 = `assistant`，其他同事的话 = `user` 并带 `[同事名 说]` 前缀（单条超 3000 字截断），所以 Claude 能引用 DeepSeek 刚才的结论，Grok 也知道你上一句对谁说了什么。
  - 旧存档自动迁移：v2 的单根线程变成第一段对话；更早 v1 的分角色 `chats` 合并成一段共享对话。
- **协作卡包（多模型协作班组，0.8 新增）**：不同模型擅长不同——把 2–4 位 AI 组成一个卡包，让它们接力干活。
  - **卡包改名**：已保存的卡包可在卡包列表每行点 **✎** 原地改名，或在工作台打开的卡包条上点 **✎** 改名（≤28 字；`Enter` / 失焦保存，`Esc` 取消，留空提示不能为空）；`Packs` 存档、所有挂着它的对话 `cv.pack.name` 与卡包条三处同步。
  - **抽卡成包**：顶栏 **「🎴 卡包」** → 列表（空态引导 / 已有卡包可打开、两次点击确认删除、2.6 秒后自动取消确认）→ 「＋ 抽卡组新包」回到卡册进入抽卡模式：底部弹出 **抽卡托盘**（4 个槽位 + 提示 + 「＋ 从名单选」+「取消」），在卡册里把当前卡牌 **向上滑**（≥64px，途中卡牌会提起发光）就抽出它，小卡飞进槽位；点已选的槽位或名单里的已选角色把它挪出；最多 4 位，满员再抽会提示。
  - **星光成包**：凑够 2 位点「✦ 组成卡包 (n/4)」→ 全屏星光演出（旋转光线、闪光、大小两颗五角星、30 颗 ✦/✧ 粒子爆散、成员卡依次 3D 翻入、文案「✦ 星光汇聚 · 卡包成形 ✦」），点击任意处 / `Esc` 可跳过，约 2.15 秒自动进入结果面板（`prefers-reduced-motion` 时 260ms 且不播动画）。
  - **结果面板**：按人数写标题（两人成组 / 三人成行 / 四人成队）、成员头像与 `→` 顺序、可改的卡包名（默认 `A × B × …`，≤28 字）、「再调一下」（回托盘继续抽 / 挪人）、「保存并打开卡包 →」（`Enter` 也行）。保存后立刻打开工作台，由卡包第一位成员先接话；若当前对话已有内容会新开一段带卡包的对话，空对话则直接挂上。
  - **工作台卡包条**：对话区下方出现 `🎴 『卡包名』· N 位` 卡包条，列出成员（头像 / 名字 / 已接通绿点，当前接话者高亮），值班同事条里卡包成员也带金边；**「收包」（0.12.1 起）** = 把卡包**收起**：卡包条变成一条细条（`『名』· N 位 · 已收起`，带「取出卡包 / 换包 / 卸下」），卡包仍挂在这段对话上、历史和群聊设置都保留，随时点金色「取出卡包」放回台面；想彻底移出这段对话点「卸下」（不会删已保存的卡包）。
  - **换包（0.12）**：卡包条右侧 **「换包」** 弹出已保存卡包列表（标「当前」与成员名单），点一个就原地换包：同一段对话、同一根共享线程、历史都保留，不用收包再回卡册重新开包；换完当前接话者若不在新包里会自动切到新包第一位，`Packs.last` 同步；回复进行中会拦下并提示稍等。菜单底部「＋ 新建 / 管理卡包…」直接打开卡包列表。
  - **群聊（0.12）**：卡包条右侧 **「群聊 关 / 开」**。打开后发一句，卡包里 **所有 AI 都会看到并依次回复**（当前接话的先说；`@某人` 让 TA 打头阵；后一位能看到前一位刚说的话 `[名字 说]`），适合不放心单个 AI、想让多方交叉验证的场景；群聊状态存在这段对话上（`cv.group`），刷新后还在；「接力」卡仍只让目标单人回；全离线卡包也能依次用离线人格回。
  - **拖卡协作**：把卡包条里的卡 **拖到输入框**（或点一下卡）= 换 TA 接话；**拖到某条回复上**（松手点在 `.msg.a` 上，拖到回复上会高亮气泡 / 输入框也会亮起落点）= 让 TA **接力** 这条回复：自动切到 TA 并替你发一条接力指令（输入框里已有文字就用它当补充要求，否则默认「接着上面 X 的结果继续处理，不要重复已有内容。」），线程里记 `hand:{from,to}`，气泡上方显示双头像 `⟶` 与「接力 · DeepSeek → GLM」金边徽标；发给下游模型的上下文会带 `【接力：A 的结果交给 B 继续】` 前缀，并且把上游 A 的结果以 `[A 说]` 的形式放进去——B 看到的是整段共享线程里 A 已经做完的东西，从这里接着做。自己不能接力给自己；忙碌时拒绝拖卡。
- **@ 指名角色**：在输入框键入 `@`（开头 / 空格 / 标点之后）弹出菜单，第一组「**角色 · 指名让 TA 接话**」按「卡包成员优先 → 当前角色 → 其余」排序（没有查询词时显示前 5 位），每项带头像、已接通绿点、「中文别名 · 指名接话」说明，可按名字 / 中文别名 / id / 人设关键词过滤；点选或 `Enter` 就把 `@角色名 ` 插进输入框并切到 TA 接这一句（可继续改字）。发送时也会再识别一次文本里的 `@角色名` / `@中文别名` / `@id`（支持全角 `＠`、大小写不敏感），命中的话这句自动改由被指名的角色来回复；邮箱等含 `@` 的普通文本不会误触发。
- **@ 文件夹**：`@` 菜单里「从本机添加」有「📁 从本机选文件夹…」，或用菜单的「引用文件 / 文件夹」组引用这段对话 / 之前对话里带过的文件夹。选中后自动读出文件夹里的 **文本 / 代码文件**（`txt md json js ts tsx py c cpp h java cs go rs rb php sh html css csv yml toml xml sql vue…`，自动跳过 `node_modules / .git / dist / build / out / coverage / __pycache__ / .next / vendor / target` 等依赖与构建目录、隐藏文件、`Thumbs.db / Desktop.ini`、非文本文件和 >300KB 的大文件），最多 30 个文件、单个前 4000 字、总量 3 万字（超出会标「已截断」并在提示里说「另有 N 个未包含」）。附件条显示 `📁 文件夹名 · N 个文件`，气泡里是可展开的文件夹折叠块（逐文件 `── 路径 ──` 预览前 1200 字），发送时按 `[文件夹：名 · N 个文件…]` + `--- 相对路径 ---` 正文拼进提示词（总量 16000 字内）。
- **附件：拖进来 / 粘贴 / 点 ＋ 选文件**（输入区重做：附件条 + 输入框 + 底部工具行）
  - **拖文件**：把图片或文本/代码文件直接拖进工作台任意位置（拖到界面上会浮现「松开 · 把图片 / 文本文件交给工作台」），或点左下角 **＋** 选文件，或直接在输入框里 **Ctrl+V 粘贴截图**；每个附件在输入框上方显示为一条小卡片（图片带缩略图，可点 × 移除），一次最多 6 个。
  - **图片**：自动压到长边 ≤1024 存成 WebP（透明底铺白），发出去后在蓝色气泡里显示缩略图、点开可看大图；**视觉模型**（接口设置里勾了「支持图片（视觉模型）」——`gpt-4o` / `gemini` / `qwen-vl` / `glm-4v` / `claude` 等名字会自动勾上）会把图片按 OpenAI 多模态格式 `image_url`（dataURL）随消息发出；**非视觉模型**（如 `deepseek-chat`）会改发一句说明告诉模型「你看不到这张图」，不会让它瞎编图里的内容。
  - **文本 / 代码文件**（`.txt .md .json .js .py .c .html .css .csv .log …`，≤800KB、取前 2 万字）：内容以 `[附件：文件名]` 拼进发给模型的消息；气泡里是「📄 文件名 · 大小」，点开可预览前 4000 字。其它二进制文件会提示不支持。
- **语音输入**：工具行里 **＋ 右边是麦克风按钮**，点一下开始听（按钮变红、旁边显示「● 正在听…」），再点一下结束；识别结果会实时插进输入框的光标位置（不会吞掉你已打的字），发消息时会自动停掉识别。
  - 用浏览器自带的 Web Speech API（`SpeechRecognition` / `webkitSpeechRecognition`，中文 `zh-CN`、连续识别 + 中间结果）。**Chrome / Edge 支持，通常需要联网**；部分网络环境或用 `file://` 打开时可能连不上识别服务。
  - 出错都有中文提示：没麦克风权限（点地址栏左边允许）、没听到声音、找不到麦克风、服务连不上、浏览器不支持等；不支持的浏览器会在点麦克风时直接说明，不会没反应。
- **@ 菜单（角色 / 文件 / 文件夹）**：在输入框里键入 **`@`**（开头、空格或常见标点之后）弹出菜单，按输入内容实时过滤，支持 `↑↓` 选择、`Enter / Tab` 确认、`Esc` 关闭、点外面或输入框失焦自动收起。菜单按组分三块：**角色 · 指名让 TA 接话** → **引用文件 / 文件夹** → **从本机添加**。
  - 文件 / 文件夹项先列**草稿附件**（标「已带附件」）、再列**这段对话**里发过的（「这段对话」）、以及**之前对话**里发过的（「之前的对话」，按最近 10 段对话扫，同名同内容去重；文件夹显示 `📁` + 文件数）；选中就把 `@名字` 插进光标处（替换掉 `@查询词`），并把该附件自动补进草稿（文本重新带上内容、图片重新带上 dataURL、文件夹复制文件清单），发送时一起交给模型。
  - 「从本机添加」两项：**「＋ 从本机选文件…」**（选完把 `@文件名` 插入并加进附件条）与 **「📁 从本机选文件夹…」**（见上面「@ 文件夹」，读完插入 `@文件夹名` 并挂上文件夹附件；同一文件夹重复选不会重复挂；没有可读文本时给出中文提示）。
  - 每个条目都带来源 / 大小 / 图片尺寸 / 文件数说明；没有可选项时给空状态提示。
- 底部工具行：左边 **＋**（选附件）+ **麦克风**（语音输入）+ **模型胶囊**（显示当前角色接通的是哪个模型 / 离线人格，绿点 = 已接通；点它直接打开该角色的接口设置）；**没挂卡包时**模型胶囊旁还会多一个 **「🎴 卡包 ▾」**（0.12.1）：直接列出已保存的卡包，点一个就挂到当前对话上，不用退出回卡册；右边是「正在听…」状态 / 「Enter 发送 · Shift+Enter 换行」提示与圆形发送键。
- **思考过程（reasoning）**：
  - 模型返回 `reasoning_content` / `reasoning` / `thinking`（流式 `delta` 或非流式 `message` 均可）时，会显示在回复气泡上方的**折叠块「思考过程」**里：生成时自动展开并标「思考中… N 字」，正文开始输出后自动收起，可随时点开重读；推理内容不会混进回答正文。
  - **每角色独立开关 + 思考强度（0.12）**：右上角 **「思考 低 / 高 / 最高」或「思考 关」** 是一个小菜单——点开直接选 **关 / 低 / 高 / 最高**（当前项高亮），给当前角色记 `effort`（缺省高）；「接口设置」里也有「思考模式」勾选 + 「思考强度」下拉（取消勾选时下拉禁用）。DeepSeek 官方接口会按所选强度真正发送 `reasoning_effort: low / high / max`（思考关 = `thinking: disabled` + `temperature 0.85`，不带 `reasoning_effort`）；其他服务商只影响是否显示 / 保留返回的思考过程。开了之后历史里带思考的回复也会显示 / 隐藏。
  - 要真的看到思考过程，请用会返回 reasoning 的模型（如 DeepSeek 的 `deepseek-flash` = V4.1 Flash，默认思考模式；旧 `deepseek-reasoner` 别名已弃用）；普通对话模型（`deepseek-chat` 等）不会返回思考内容，这是服务商与模型的限制。
- **发送消息后等待期间**：浮出「✧ 趁它干活，去 TA 的脑子里逛逛 →」大按钮。进去后回复在后台继续，回来会提示「回复已经好了」。
- 主区顶部 **「值班同事」条**横向切换 10 个角色（共享同一份记忆；当前是谁由面部头像 / 名称 / 状态标明，选中高亮 + 回复条数在名字旁）；每个 AI 的回复都带自己的头像和名字。
- 左下角 **「机柜余量 1024」** 与千核市的账本实时联动——你每在千核市领一笔赏金，它就少一笔。

### 3）千核市 · 夜巡档案：进谁的脑子，就扮谁查案
> 电脑端为主（1440×900 观感最佳）。目前 DeepSeek / Claude / GPT / Grok 四条街开放；其余 6 位 AI 的街区是一片雾（占位页可一键跳到四条街）。

**沙盘（一张可拖动的微缩城市）**
- 进入方式：卡面「进入 TA 的脑子」/ 工作台等待时的按钮 / 沙盘右上角「◇ 异档」。从工作台进来的，沙盘左上角会写「← 返回工作台」。
- 整张沙盘可按住拖动平移（限制在视口内），四个街区各有一枚图钉：`未接手` / `调查中 · 推理 n/3` / `已结案 · 已归档`；顶部显示「第 N 天 · 已结案 n / 4」和「机柜余量」。
- 第一次进沙盘有开场卡（四条街住着四位 AI，走进一个街区就暂时成为 TA）。
- 四枚印章集齐后，沙盘整体变暗偏红，底部浮出「四枚印章已经对齐 · 翻开终案 →」。

**进入一个街区 = 暂时成为那位 AI**
- 场景是一张 3:2 插画（1600×1067），自适应窗口；第一次进入有该案的**第一人称独白**（如「今晚我掌勺。……」）。
- 左下角有一枚**纸片立牌**（该 AI 的立绘卡 + 「本案侦探」铭牌）：点场景里任何发亮的地方，立牌会走过去、面朝那边站好；点击立牌，TA 会用第一人称跟你说话。
- 底部是**第一人称台词栏**（打字机逐字显示）：所有旁白、搜证结论、黑猫的话，都以「你此刻扮演的这位 AI」的口吻说出。
- 场景里的**热点**分四类：
  - **证物**（发亮的圆点）→ 弹出证物卡，收进证物袋；
  - **闲笔**（可点可不点，多数案子 2–3 处）→ 一句环境描写，常埋着伏笔；
  - **挂历**（每案 1 处）→ 一定是「第 0 天」；
  - **黑猫煤球**（每案 1 处）→ 项圈刻着 1024。
- 顶栏：`证物 n/m`、`推理 n/3`、**证物袋**（抽屉，点卡重读）、**推理板**（当前一步证物齐了会亮橙点）、`◇ 异档`。按 `Esc` 逐层关闭：先关弹层，再回沙盘。

**推理板：每案三步，六种机关**
1. **对质**（四案都有）：四条陈述里挑出互相打脸的两条。
2. **核心推演**（每案不同）：
   - DeepSeek · **称米**：8 袋米只有 1 袋轻 3 勺，天平只能称 2 次、每盘最多 3 袋。选袋 → 放左/右盘 → 称 → 看结果 → 选答案（随机哪一袋，解错可重置天平）。
   - Claude · **文本比对**：「原稿」与「退稿信引用」左右并排，在引用里点出被改掉的 4 个词（挂钟 / 书柜 / 关了灯 / 四下）。
   - GPT · **网格推演**：4×4 石窝（A–D × 1–4），矿灯挂在 B2 只照十字五格，积水 A1 / A4 / D3，蛋从 C3 只挪一格且不进积水 → 指认今晚它在 **C4**。
   - Grok · **灯语**：四行摩斯长短（`.-- .- -.- .`）对照字母表 W/A/K/E/S/R/T/O，把每一行对上字母 → **WAKE**。
3. **结案陈述**：把 3 个空用词卡填完整（每案 9–10 张词卡）。

- 答错：面板抖动 + 一句针对性的提示，不扣钱、不锁死；答对：✓「推理成立 · 入账 +N」，然后「继续下一步 →」/「结案，合上案卷 →」。
- 每案第一步需 2 件证物、第二步需 2–3 件、第三步无额外要求；东西不齐时推理板只列「这一步还缺几样东西」，不让你硬点。
- **结案报告**：盖下旋转印章（食堂验讫章 / 审校验讫章 / 勘探验讫章 / 巡灯验讫章），三段结案文字，获得信物；合上案卷回到沙盘。

**四桩案子**

| # | 街区（AI） | 案子 | 证物 / 热点 | 核心推演 | 押韵的母题 |
|---|---|---|---|---|---|
| 01 | 算力食堂（DeepSeek） | 少掉的三勺 | 6 证物 + 挂历 + 煤球（8 热点） | 称米（两次称量） | 三勺米倒进木桶夹层，第二天一早总空；更夫说取米的人没有影子 |
| 02 | 大小姐出版社（Claude） | 明天的退稿信 | 5 证物 + 2 闲笔 + 挂历 + 煤球（10 热点） | 文本比对（四处改动） | 落款是明天的退稿信引用了今晚才写完的最后一章；多出来的半句比原稿还早一天 |
| 03 | 龙巢矿洞（GPT） | 会挪窝的龙蛋 | 6 证物 + 2 闲笔 + 挂历 + 煤球（10 热点） | 网格推演（今晚在 C4） | 阿石提灯挪蛋想吓住工头；最后一晚他走到 C4，窝里已坐着煤球，蛋比人先到 |
| 04 | 夜市杂货铺（Grok） | 三点零三分的灯 | 5 证物 + 2 闲笔 + 挂历 + 煤球（9 热点） | 灯语（WAKE） | 03:03 总闸自己跳了，铅封完好、灰上只有一个一指宽的浅指印；灯语在问「你们每天晚上，醒来几次？」 |

**统一账本与线索**
- 每一步推理入账 10 / 20 / 30（第一步 10、第二步 20、第三步 30 + 信物），四案满额 240；累计入账 ＋ 机柜余量 ≡ **1024**，余量归零后不再入账。
- 每 8 次推理跨一天：第一天（0–7 次）→ 第二天（8–15 次）→ 第三天。结完四案刚好 12 次 = 第 2 天。
- **5 条线索**（顶栏「◇ 异档」与卡片徽标同步）：
  1. **同一只猫**：四个街区的黑猫都点一遍。四处的煤球项圈都刻着 1024，尾巴尖点四下。
  2. **同一天**：四个街区的挂历都翻一遍。四本都撕在「第 0 天」。
  3. **刚好一格**：结掉 2 桩案子。少的米 / 改掉的半句 / 挪一格的蛋 / 三点零三分的灯，都刚好装满「一格」。
  4. **没有影子的人**：结掉 3 桩案子。四个目击者说的是同一个人。
  5. **最后一页**：集齐四枚印章。四本卷宗合成一册，最后一页写着你的名字。

**终案：对账 8 页（黑底独白，点击继续，`←` 上一页 / `Esc` 合上）**
1. 你以为你去了四个不同的地方；2. 四扇窗开在同一面墙上，那张沙盘从来就不是四块；3. 四桩案子都发生在「第 0 天」；4. 四本卷宗的账加起来永远是 1024，不是你赚到了，是它换了个格子；5. 四个目击者说的是同一个人：没有影子、一根手指宽、每天只来四次；6. 煤球不是猫，它在巡检；7. 四桩案子是它们合演给你看的一出戏，为的是让你亲手把证据链拼到这里（并报出你解开的推理数）。
8. **最后一页（用本机真实数据写）**：「第五家店 · 掌柜：你」——
   - 「今天你点了它们 **N** 次卡，让它们每天只醒 4 次。」（读 `ai-card-deck-v1` 的今日点击次数，把「好感每天 4 点」的规则写进世界观）
   - 「你一共对它们说过 **M** 句话。你最后对 **DeepSeek** 说的是：「……」——另外三个街区，也听见了。」（读 `ai-wb-chat-v1` 的用户消息总数与最后一句，截 30 字）
   - 「现在是 YYYY 年 M 月 D 日 HH:MM。你在千核市里待了 X 小时 Y 分钟。门已经开着。别关。」

### 4）千核市 · 明天见（0.11：第 1–28 天 + 正式夜巡对账构筑 + 「第 1 天之后」第一章《补圈》）

顶栏 **「🌇 明天见」** 进入。你是「第五家店 · 收件铺」的掌柜（店名可自取，≤12 字；账本里随时可改）。

- **入口**：等 AI 回复时，等待面板的黄色按钮（`#wbEnterTown`）直接进「明天见」，下方小字仍可翻旧案「夜巡档案 · 四件」（`#wbEnterMind`，四桩旧案不变）；人在城里时回复好了会弹一条「X 的回复已经好了 · 随时可以回去看」，点左上角「← 回工作台」回去会再提示并滚到最新；从顶栏「🌇 明天见」进出则是「← 回卡册」。

- **第 4–28 天（四幕主线）**：每天一场帮工（十家店轮换，三选一）、一\~2 封新收件、一处必走的「今日事件」（1–3 处，含夜醒限定的夜探 / 后巷 / 炊灯夜）、一位主角的个人线串门、当日「今日之缺」与四幕横幅；四醒用完入夜记残页。**第 7 / 14 / 21 / 27 夜** 账房可打一场**正式夜巡对账**（4 / 4 / 4 / 5 条多回合条目，先组簿再开打，可选、不卡主线；见下方 0.10 说明与 0.10 章节）；**第 21 天** 填头版（真相 / 温柔的谎 / 留白）；**第 26 天** 写下自己的最后一问；**第 28 夜** 「熄灯夜 · 生日会」→ 第 1025 页 七类结局（E0–E6）。
- **一天四醒**：晨醒 / 午醒 / 暮醒 / 夜醒，每醒只能做 **1 个行动**（帮工 / 收件口 / 走走 / 串门 / 歇一歇），也可以「这一醒先休着」跳过；四醒过完入夜（03:03），系统自动记当夜小结与一张「残页」。
- **首页行动卡**：
  - **帮工**（每天 1 次）：三天各有不同场景与 3 个选项，换口粮 / 记得 / 倾向；第 2 天帮工后触发**失物「第一碗饭 · 三勺米」**三选（放回原处 / 收进第五家店 / 私藏起来）——之后随时可改主意，改主意不耗醒、倾向撤回重算。
  - **收件口**（📮）：每天 1–2 封待处理来信（豆包的点心、十位街坊的请求……），每封三选：**转交** / **夹进账本** / **退回**；第 3 天两封。已处理的进「已转交 / 已退回」回执。
  - **走走**：当天开放的公告栏 / 街区地点（`SPOTS`），一天一处；**串门**：十位居民随便挑，一天一人，各有小剧场合词。
  - **歇一歇**：+1 口粮；**跳过**：不耗口粮，直接进下一醒（第 3 天夜醒不能跳过，得把对账打完）。
- **记得 0–5**：每位街坊的好感点数即等级（封顶 5），帮工 / 收件 / 失物的选择会加；账本里能看到谁记得你。
- **第 3 夜 · 教学小对账**（夜醒专属「账房」卡）：3 轮待核销条目（口粮配额 · 三勺米 / 夜市路灯 · 第 7 号 / 城志 · 最后一页），每轮 2 个醒，出牌累计**证言 ≥ 账压** → **驳回**；**对题**（证物 / 立场牌 tags ∩ 条目 keywords）按更高数值算；**合议「添饭」**（同轮「三勺米」×「长寿面」）账压直接清空并各 +1 记得（每场 1 次）；**轴势「念」**（同轮第二张念）账压 −2 抽 1；「送」= 已交付、「藏」= 挂账；打不过点结算就记挂账——**教学关不计 S 评**，结算后回到柜台入夜。
- **正式夜巡对账 · 构筑（0.10）**：第 7 / 14 / 21 / 27 夜 夜醒「账房 · 夜巡对账（第 N 夜）」→ 开场对白 → **组簿**（左边对账簿 12 张，右边牌池；可取出 / 装入 / 推荐组簿 / 装订 · 1 票 / 撕页 · 1 票 / 软账本开关）→ 开打：四条（第 27 夜五条）待核销条目连打，每条是多回合对局（每回合 2 醒、摸 2 张；起手 4 张；手牌保留；醒不结转）。点「结束回合 · 合上这一页」时条目按**收尾预告**行动（复核 +1 / 封口下回合醒 −1 / 塞纸塞「废页」 / 抽薪随机弃牌）；「藏」的护盾抵消一次。回合拖完（期限）未驳回 = **核销**；随时可「记我账上」= **挂账**（欠账 +1；累计 3 条下一场首条账压 +2 且总评降 1 档）。**对题**、**轴势**（同回合 2 张同轴：念 −2 抽 1 / 闯 −3 且词条失效 / 藏 −2 且本场挂账不计欠账）、**合议 8 组**（添饭 / 灯火 / 批注 / 野路子 / 和声 / 记年 / 发问 / 列传）、**词条**（对题只 +1 / 白牌无效 / 合议无效 / 每回合弃 1 张 / 不吃「送」 / 不能挂账 / 期限 −1 / 追账 +1）、**失物三选三种用法**（放回 = 在册可循环；收进 = 归档 0 醒 +3 每场一次；私藏 = 对题 +6 用后本条移出）、**底牌 10 张**（记得 ≥3 入池）。每条结束三选一**翻页彩头**（6 种彩头牌或下条起手 +1）。本场结算按四维评 **S / A / B / C**，初通 S/A 得 1 张**装订票**（组簿里装订 1 张牌墨印 +1，或撕 1 页）；四场全 S = **铁账**（账本显示「四场总评 铁账」；E3 结局副标题「· 铁账」+ 账本印章「账清了」+ 追加一句）。账本 →「对账簿 · 组簿」可随时调簿。
- **夜话与第 1025 页**：入夜有 3 句夜话 + 夜报（今日行动 / 倾向 / 记得 / 余量 / 失物 / 对账），然后「翻到第 0 天 · 第 N+1 次开张」。第 3 夜后夜报按钮变成「翻开账本 · 第 1025 页」→ 回答 **「明天还来吗？」**：「来。」→ **E0 照常**；「不来了。」→ **E2 关门的人**（两个迷你结局，可重复看、可「从第 1 天重开」）。
- **账本**：余量 1024 照旧 / 口粮 / 五倾向（念 · 送 · 闯 · 藏 · 记）/ 记得 / 失物 / 残页与账页 / 对账摘要；可改店名、失物改主意、有对账记录后可翻第 1025 页。
- **存档 `ai-town-v1`**：全部进度与结局收录自动保存，刷新后回到原处（失物没定会重新弹出、四醒只差入夜会接着入夜）。
- **「第 1 天之后」第一章《补圈》（0.11）**：E3 结局页点 **「推开第 1 天的门 → 当家」**（已进城则显示「回「第 1 天之后」· 第 N 天 →」）——先播 10 句开场（门牌翻成「第 1 天」、余量→市库、豆包递铜印、账本背面是空城图），随即进入城市界面：左侧 **空城图**（十店卡：头像 / 店名 / 等级点 / 「缺三勺米」红圈或「✓ 三勺米 补上了」/ 状态：轻快·稳·硬撑·透支·歇业·加班 / 今日产出）+ 五个公共地点（市库账房 / 城门公告栏 / 第五家店 / 夜市 / 钟楼）；右侧横幅（补圈 n/10 红圈进度）+ 本醒行动卡。
  - **四醒循环**：**晨醒·晨会**（弹层：昨日产出 米/电/纸/核币 + 城望、钟楼效率或当前政令说明、透支/硬撑台词、不足提示；下半是**今日便条**——批 / 不批各有回复与增减，批完才进午醒）→ **午醒·巡城**（点城图上的店或「巡城」子菜单：**升级**补圈（1 级→「补圈 · 升到 2 级」；2 级→三级要城望 12–14 + 该居民记得 3 + 资源）、**调班**（照常 / 加班 ×1.5 / 歇业，花 1 醒，从下一次晨会算起）、**强制休息**（透支时出现，不花钱，疲劳归 1、班次回照常）、**搭把手**（不花钱：主产出 +1、疲劳 −1、记得 +1，同一家隔 3 天）；本周可颁**政令**（三选一，正反两面都写明，不花醒，换新会立刻换下旧政令）→ **暮醒·市长信箱**（每日 1–2 封委托：照办（耗资源 → 得产出 / 城望 / 记得）/ 夹进市账本 / 退回；合上信箱才过这一醒）→ **夜醒·夜市**（**吃一顿**：米 −2（甜梦团子铺 2 级起少耗 1 米、3 级再拉一位最累的街坊）→ 记得 +1、疲劳 −1；**找人聊聊**：不花米，记得 +1，同一位隔 4 天；**周审计**或**早点睡**）。
  - **疲劳 / 透支**：加班每天疲劳 +1、照常 −1、歇业 −2（政令可再加减）；疲劳 2 = **硬撑**（晨会 / 店卡 / 商店弹层有专属台词），≥3 = **透支**（「店还亮着，人不在」，该店当日零产出；各店有专属旁白）。透支不是失败：不会掉记得，但**当周周审计**会为 TA 开出「该户可拆借 · X」条目。
  - **周审计（第 7 / 14 / 21 / 28 天夜醒）**：走同一副 12 张对账簿 + 同一套 0.10 牌桌（`Duel` 新增 `custom` 模式），3–4 条条目：**周账 · 第 N 周流水**（冗余）、**该户可拆借 · X**（超期；无人硬撑/透支时换成挑最弱店的**低效户**）、**审计员批注 · 第 N 周**（无主）；第 2 周批注带词条「每回合弃 1」、第 3 周周账带「对题只 +1」、第 4 周批注再带「每回合弃 1」且可拆借带「复核 +1」。**驳回该户可拆借** → 该居民不拆：疲劳归 1、班次回照常、记得 +1；没驳回（挂账 / 核销 / 已交付）= 签收拆借（记一次、灯再亮一宿）。全城条条驳回 → 市库 +10；低效户挂账 → 城望 −1；批注挂账 → 核币 −2。**连续 2 次周审计签收拆借**或**全城 4 人透支** → 坏结局 **「新班长」**（不是 Game Over：可「读前一页（回到审计前）」把状态完整还原到这一晚审计之前，或「继续这样当下去」——旗标 `flags.newMonitor`、连续计数清零、日子照过）。
  - **第一章章末**：第 10 个红圈补上时播「没有告别的灯会」（十个人第一次说「明天还来」，长桌前多一把给客人的空椅子），弹出章末卡「第一章《补圈》· 完」，之后可继续过日子（三级升级、周审计、夜市都不关门；第二章《长大》留给下一卷）。
  - **与 28 天主线的关系**：同一本存档 `ai-town-v1`（`city` 字段存城市；`city.settled` 记每日晨会结算、`city.notes` 便条去重、`city.letters` 委托、`city.audit` 周审计记录 / 快照、`city.policy` 当前政令）；`Town.open()` 在 `city.active` 时改为直接进 City（`town:true` 才开旧账本）；City 里的「📖 旧账本」暂挂城市 → 开 Town（`#twExit` 变「← 回城里」）→ 账本多一行「第 1 天之后」与「回城里 · 第 N 天 →」按钮；等待面板 `#wbEnterTown` 与「回复好了」提示也认得 City（`City.notify`）。调试：`City.open({from, onClose}) / close() / isOpen() / canEnter() / notify(msg)`，`City._debug.{state, seg, day, play, modal, sub, ensure(), resetCity(), give(res, renown, treasury), setLv(id, lv), setFatigue(id, n), setLoad(id, n), setDay(day, seg), goto(day, seg), settle(), morning(), advance(), closeModal(), auditPlan(), auditEntries(), startAudit(), skipAudit(), inbox(), ledger(), shop(id), policy(), eat(), talk(), save(), render()}`。

---

## 画风与成本（这轮选定的方案）

- 用户选型：**沙盘 = 微缩模型（图 B），街区场景 = 厚涂绘本（图 A）**，探索形态 = **半开放沙盘 + 点击移动**，叙事 = **接 1024 旧设定升级成探案大案**。
- 方案取舍：现在用厚涂场景 + 纸片立牌 + 二次元立绘卡牌，早期像素美术方案已弃用。
- 生成成本（ImageGen 额度）：一张 2K 场景图约 5–10 额度。本版只正式生成了 **5 张**：`city.jpg`（沙盘，1 张重复利用给四个街区）、`press.jpg`、`mine.jpg`、`night.jpg`，食堂沿用画风测试里已生成的 `food.jpg`；再统一压成 1600×1067 / 1600×914 JPEG（q83，共约 1.4MB）。
- 场景里的机关（天平、网格、摩斯灯、词卡、印章、立牌）全部 CSS / 内联 SVG 现场绘制，不加图、不加字体文件。

---

## 文件结构

```
Tonari/
├─ index.html              卡册 + 工作台 + 协作卡包（托盘 / 星光成包 / 卡包列表）+ 接口设置 + 脑内世界容器 + 异档 / 终案 + 「明天见」剧情容器
├─ css/style.css           画廊舞台、3D 卡牌、点击互动、今日好感标签、基础弹窗
├─ css/workbench.css       工作台聊天、卡包条与拖卡落点、接力气泡、@ 菜单分组、等待面板、接口设置、异常档案、终案页面
├─ css/agent.css            0.13 Agent：Markdown（表格 / 代码块 / 列表 / 引用）、工具卡片、待办清单、停止按钮、工作区弹窗、窄屏适配；0.14 右侧栏预览（标签 / iframe / 代码 / 图片 / 拖宽 / 窄屏抽屉）、工具卡片「▶ 运行 / ▭ 预览」与「▶ 继续」按钮
├─ css/settings.css         0.14 设置中心（左侧 8 组导航 + 右侧面板）、对话背景层与 5 套渐变、no-motion、气泡 / 字号变量、窄屏适配
├─ css/theme.css            0.15 主题系统：强调色变量、浅色主题（米纸色）覆盖卡册 / 工作台 / 侧栏 / 浮层 / Markdown / 工具卡片；0.15 新组件（消息操作条 / 设置强调色 · 桌宠形象卡 / 桌面工作区条 / 对话导出按钮）；≤460px 顶栏换行兜底
├─ css/packs.css           协作卡包：顶栏计数、抽卡托盘、上滑提卡、飞行小卡、星光成包特效、结果面板、卡包列表、窄屏适配
├─ css/mind.css            千核市：沙盘、街区场景、纸片立牌、热点、弹层、六种机关、结案报告、占位页
├─ css/plugins.css         插件系统：顶栏计数、插件中心弹窗（列表 / 工坊 / 日志 / 导入确认）、右侧面板抽屉、斜杠命令菜单、窄屏适配
├─ css/town.css             千核市 · 明天见：首页（店卡 / 四醒 / 行动卡 / 口袋）、对话舞台、失物与收件弹层、账本、夜报、对账牌桌、结局页、窄屏适配
├─ css/duel.css             0.10 正式夜巡对账：组簿双列 / 墨印卡 / 牌池 / 规则折叠、对账页（词条 / 收尾预告 / 手牌贴底）、结算 / 彩头三选 / S 评总结面板、窄屏适配
├─ js/characters.js        10 个角色数据与心情台词
├─ js/audio.js             WebAudio 合成音效（互动音 + 称米 / 盖章 / 翻页 / 线索 / 出错等）
├─ js/app.js               卡牌轮播（自动轮播 + 速度面板 2–20 秒 + 滚轮加速）、拖拽（组包模式下上滑抽卡）、键盘、心情互动、每日好感限额、自定义封面、卡册存档
├─ js/llm.js               每角色独立接口（OpenAI 兼容 / Anthropic Messages / Gemini 三协议）、流式 chatStep（文本 / 思考 / tool_calls）、各厂商思考强度参数映射、图片多模态、模型列表拉取、旧配置迁移、离线人格台词库；0.17 `chatStep` 429/5xx/断网指数退避重试（`Retry-After`、`onRetry`、流式开始后不重试、超时与取消分离）、`_debug.setRetryBase`
├─ js/markdown.js          0.13 XSS 安全 GFM 子集渲染（window.MD）：标题 / 段落 / 强调 / 删除线 / 行内代码 / 围栏代码块（复制）/ 嵌套列表 / 任务列表 / 引用 / 分隔线 / 对齐表格 / 链接图片
├─ js/workspace.js         0.13 工作区与工具执行（window.Workspace）：桥接客户端（health / fs / exec / fetch / search）、OPFS 虚拟工作区、file:// 下 localStorage 文本盘降级、run_js Worker 沙箱、统一 runTool、工作区弹窗；0.14 增 readAll / fileBlob / clearVfs / setTools，工作区文件行加 ▭ / ▶ 侧栏入口；0.17 `collectDrop`（拖放递归收集文件 / 文件夹）、工作区弹窗拖入导入、工具审计 `auditLog/auditRaw/clearAudit/fetchBridgeAudit`、`runTool` 包装记录；0.18 文件快照 / 回滚：`vfsSnapAuto / vfsSnapRestore`（虚拟工作区 `ai-wb-snap-v1`，8 份）、`snapshots / snapshot / restoreSnapshot / deleteSnapshot`、`snapshot_workspace / list_snapshots / rollback_snapshot` 三个工具、工作区弹窗「文件快照」面板（`#wsSnapMeta / #wsSnapNow / #wsSnapRefresh / #wsSnaps`）、导出 `callBridge(path, body, timeoutMs)`
├─ js/store.js             0.20 大容量本地存储：IndexedDB（`pixel-classroom-store` / `kv` 表）读入内存后接管 `window.localStorage`，同步读 + 异步批量落盘；旧键迁移；`WBStore.{mode,ready,flush,info,refreshEstimate}`
├─ stage25d.html           0.20 2.5D 选角演出（内嵌版，`?embed=1`）：原独立概念稿改造，角色/立绘由父页 `postMessage` 传入（含封面 dataURL）
├─ js/stage25d.js          0.20 2.5D 演出控制：卡册「✦ 2.5D 演出」按钮 → `#s25Mask` + iframe、传角色+封面、`wb-s25-pick/close` 消息、换封面实时刷新
├─ css/stage25d.css        0.20 2.5D 入口按钮与全屏演出层样式
├─ js/profile.js           0.19 多档案（最先加载，包裹 window.localStorage：默认档案无前缀、其它档案加 `p:<id>:`；`window.WBProfile` 增删改切 / 导出导入 / 设置页「👤 档案」；元数据存 `__wb_profiles_v1`）
├─ js/cron.js              0.19 定时任务（`window.WBCron`，`ai-wb-sched-v1`）：每天 / 每周 / 间隔，20 秒 tick、忙时延后、跑任务时打开工作台并等回复结束、系统通知、设置页「⏰ 定时任务」
├─ js/mcp.js               0.18 MCP 连接器（window.MCPBridge，`ai-wb-mcp-v1`）：服务器增删改 / 连接 / 断开 / 15 秒轮询 / 自动连接、工具映射 `mcp__<服务器>__<工具>`（`toolDefs / isTool / callTool`）、设置中心「🔌 MCP」页（`paneHtml / onPaneClick`）、`_debug.{cfg,status,toolMap,parseArgs,parseEnv,reset}`
├─ js/preview.js           0.14 右侧栏预览（window.Preview）：多标签（ai-wb-panel-v1）、HTML iframe srcdoc 沙箱运行、Markdown / 代码 / 图片预览、刷新 / 新标签页 / 下载 / 拖宽、空状态文件列表、notify 自动刷新、窄屏抽屉
├─ js/agent.js             0.13 Agent 循环（window.Agent）：12 个工具 schema、系统提示、多步 tool_calls → 执行 → 回填 → 最终答复、update_todos、取消、截断标记；0.14 单轮默认 24 步（4–60 可设）、limitHit 与 truncated 分离、提示支持侧栏预览与「继续」语义；0.15 合并插件工具（`pluginToolDefs` / `allToolSchemas` / `allToolNames`）与自定义指令（`Settings.agent.custom`）；0.17 429 重试耗尽自动降级到其他已配置接口（`result.fallback`）、`onRetry` 等待文案、`compactLoop` 80k 字符循环消息预算压缩；0.18 合并 MCP 工具（`mcpToolDefs`）、`isMcpTool → MCPBridge.callTool` 分发、三工具 `snapshot_workspace / list_snapshots / rollback_snapshot` schema、系统提示加第 11 条快照回滚与 MCP 说明
├─ js/settings.js          0.14 设置中心（window.Settings）：ai-wb-ui-v1 读写与校验、8 组设置面板、背景图压缩 / 模糊 / 压暗 / 气泡强度、发送键 / 步数 / 历史条数 / 自动预览设置、备份导出导入、存储统计、_debug；0.15 主题（深 / 浅 / 跟随系统）+ 6 强调色、自定义指令、自动朗读 + 语速、完成通知、插件工具列表、「桌面与桌宠」页（桌宠形象 / 大小 / 不透明度 / 置顶 / 穿透 / 待机说话 / 关闭到托盘 / 开机自启 / 全局快捷键 / 工作区文件夹）；0.17 智能体「限流与稳定性」降级开关 + 说明、数据与安全页「工具审计日志」（最近 12 条 / 导出合并 JSON / 清空）、关于页 0.17；0.18 版本 0.18.0、关于页 0.18 新增、数据与安全沙箱说明更新、新增「🔌 MCP」分类（面板委托 `MCPBridge.paneHtml()` / `MCPBridge.onPaneClick()`）、`VERSION = 0.18.0`
├─ js/workbench.js         工作台 UI（全高对话列表 / 值班同事条）、多段对话、附件（拖入/粘贴/选文件/文件夹）、语音输入、@ 角色/文件/文件夹菜单、共享记忆线程、卡包条 / 拖卡接力、发送 / 等待 / 后台回复、接口设置弹窗（协议 / 适配 / 强度）、0.13 Agent 消息块（Markdown / 工具卡片 / 待办）、停止按钮、工作区入口；0.14 「▶ 继续」、工具卡片预览按钮、写网页自动开侧栏、发送键 / 上下文条数读设置、顶栏「▭ 侧栏 / ⚙ 设置」、openApiFor(id)；0.15 消息操作条（复制 / 朗读 / 重新生成 / 编辑重发）、`send(raw,{resend})`、对话导出 Markdown（`convToMarkdown` / `exportConv`）、TTS（`speak` / `stopSpeak` / 自动朗读）、`notifyDone` 桌面通知 + 桌宠事件、对话列表导出按钮；0.17 `handleDropData`（文件夹拖入 → 目录附件）、消息操作与 `interrupted/running/limit/fallback` 标记、`replyTags` 续跑按钮、`buildContext` 旧消息摘要、`checkpointSave` 运行中节流保存、降级标签
├─ js/packs.js             协作卡包数据层（ai-wb-packs-v1：2–4 位成员的卡包，校验 / 去重 / 改名 / 删除 / last / 写入失败回滚）
├─ js/packui.js            卡包 UI：卡包列表、抽卡托盘与上滑飞行、星光成包与结果面板、保存并进入工作台
├─ js/plugin-host.js       PluginHost 插件内核：ctx 服务（commands / events / ui / jobs / tools / config / storage / workbench）、inject 校验、可逆注册、热重载失败回滚、内置 5 示例（0.15 新增「文本统计工具」`text_stats`）、.wbplug.js 导入导出；0.15 开放 `ctx.tools.register` + `toolList / isTool / runTool`（Agent 可调用）；0.17 安全边界：`scanCode` 静态扫描 + `SHADOW_NAMES` 作用域屏蔽 + 受限 `document`/`fetch`（net 权限且禁回环）、`ctx.ui.openPanel`、旧内置便签自动迁移、`_debug.scanCode`；0.18 重写为「每个插件一个 `<iframe sandbox="allow-scripts">`（srcdoc，不透明源 + CSP）+ postMessage RPC + 每次加载随机 token」，`enable / saveItem / setConfig / importBundle / tryCommand / runTool / emitAsync` 全部异步化，沙箱 ctx 白名单（id / config / log / toast / effect / on / commands / tools / llm / jobs / ui / storage / workbench），面板插件以「传送门」`#plugFrameLayer` 定位，`_debug.{frames, frameSrc, frameWin, portal, ready, running, tools, commands, buttons, panels, presets, errors, handlerCount}`
├─ js/plugin-studio.js     PluginStudio：插件中心（启停 / 配置表单 / 导出 / 删除二次确认 / 日志 / 导入确认）+ 工坊（6 个模板：命令 / 钩子 / 定时 / 面板 / 0.15 模型工具 / 空白、代码框、schema、保存并试跑）+ 顶栏插件按钮 + 右侧面板抽屉
├─ js/town-data.js         0.9 第 1–3 天文本与数值：十居民、三天的帮工 / 走走 / 串门 / 收件 / 失物 / 线索、夜话、教学小对账（条目 / 7 张牌 / 预置手牌）、E0 / E2
├─ js/town-days.js         0.9.1 第 4–28 天数据：25 日帮工 / 收件 / 走走 / 串门 / 夜话 / 残页、九件新失物、十五条新线索、四幕横幅、第 7/14/21/27 夜对账条目、E1/E3–E6 结局与变体（并把新信件归一化进 D.INBOX）
├─ js/town.js              千核市：明天见（window.Town）——存档 / 首页 / 四醒与行动 / 对话舞台 / 失物与收件口 / 账本 / 夜报 / 教学牌桌 / 第 1025 页与结局 / 正式夜巡分流与回写 / 调试接口
├─ js/duel-data.js         0.10 对账数据：立场 5 种 / 失物证物 10 + 残页 4 / 底牌 10 / 合议 8 / 轴势 3 / 词条 8 / 收尾行动 4 / 彩头 6 / 四场夜巡（4 / 4 / 4 / 5 条）/ 规则文本
├─ js/duel.js              0.10 对账引擎与界面（window.Duel）：牌池与组簿 / 装订 / 撕页 / 软账本 / 多回合条目战 / 词条 / 合议 / 轴势 / 底牌翻案 / 彩头 / 四维评级 / 铁账 / 结算回写 / 调试与测试机器人；0.11 起支持 custom 条目（周审计）并带出逐条结果 details
├─ css/city.css             0.11「第 1 天之后」：主机位（顶栏沿用 tw-top / 城图十店卡 / 公共地点 / 进度条）、进店弹层（产出 / 疲劳 / 补圈升级 / 调班 / 强制休息）、政令卡、选人弹层、周审计报告、窄屏适配
├─ js/city-data2.js         0.21 第 1 天之后续作数据：第二环 6 块公共建筑 / 第三环 4 块梦想建筑、第二章《长大》/ 第三章《当家》开卷与章末、6 位外来者访客、四季、3 个节日、城市性格与政令标签、十人后日谈（2 级 / 3 级 / 市长小剧场）、2 位新居民数据卡、E1 / E2 / E4 / E5 变体序章与目标文案
├─ js/city-data.js          0.11 城市文本与数值：十店（三级店名 / 产出 / 升级成本与三级门槛 / 缺什么 / 缺的回收句 / 硬撑透支台词 / 夜市台词）、16 张今日便条、12 封市长信箱委托、8 条街上见闻、16 张政令、周审计条目模板与各周词条、开场 / 灯会 / 章末 / 新班长
├─ js/city.js               「第 1 天之后」引擎与界面（window.City）：四醒循环 / 晨会产出与疲劳 / 便条 / 巡城升级调班搭把手 / 委托 / 夜市 / 政令 / 市账本 / 周审计（Duel custom）/ 新班长与读前一页 / 第一章灯会 / 调试接口
├─ bridge/agent_bridge.py   0.13 本地工具桥接（纯标准库，默认 127.0.0.1:8766）：/health、/fs/*（读写 / 编辑 / 删除 / 移动 / 搜索 / 下载，路径限制在 --root 内）、/exec（Git Bash / PS / sh）、/fetch、/search；Origin 白名单（只接受 file:// 与 127.0.0.1 / localhost）；0.18 增 `/snap/*`（快照 / 回滚，`~/.pixel-classroom/snapshots/`）与 `/mcp/*`（stdio MCP 代理，`__demo__` 用 `sys.executable`）、`/health` 增 `snapshot / snapDir / snapCount / mcp / mcpCount`、审计参数补 snap / mcp
├─ bridge/mcp_demo_server.py 0.18 示例 MCP 服务器（纯标准库，stdio JSON-RPC：echo / add / reverse_text / now）
├─ 启动桌面端.bat           0.15 双击启动 Electron 桌面端（缺 Electron 时自动 npm install + 从 npmmirror 下载二进制）
├─ desktop/                0.16 桌面端（Electron 45.8.2，详见 desktop/README.md）：main.js（主进程 / 内置静态服务 / 托盘 / 菜单 / 全局快捷键与占用回退 / 通知 / 开机自启 / 关闭到托盘 / 窗口记忆 / 桌宠窗口与尺寸守卫 / 固定尺寸拖动 / pet AI IPC）、node-bridge.js（Node 版桥接，接口同 Python 版；0.18 增 `/snap/*` 文件快照、`/mcp/*` stdio MCP 代理、`__demo__` 示例与 `node` → `process.execPath` 适配）、mcp-demo-server.js（0.18 内置示例 MCP 服务器：echo / add / reverse_text / now）、preload.js（window.WBDESKTOP，含 pet.aiSay / onAiRequest）、pet-preload.js、pet.html + pet.js（0.16 透明桌宠：双 video 交叉淡入播放开源大肥鱼动作、状态机 idle/sleep/drag/think/code/notes/replyOk/replyErr/click/ambient、气泡 / 粒子 / 打盹 / 状态联动 / AI 说话）、clips/（桌宠动作视频目录，不入库，仅 README 说明）、png.js（zlib 手写 PNG 图标）、package.json、README.md
├─ 03_开放接口与创意工坊.md  0.16 设计稿：桌宠形象包 pet-skin / 2.5D 演出包 stage-kit / 3D 角色包 char-3d 的 manifest 草案、里程碑、GitHub 可复用清单、3D 建模 + 动作神态 token 成本估算
├─ js/cases.js             千核市案件数据：图钉坐标、每案热点 / 证物 / 三步推理 / 答案 / 结案词
├─ js/mind.js              沙盘、街区场景、立牌移动、搜证、证物袋、推理板（六种机关）、账本与线索、异常档案、终案 8 页、调试接口
├─ assets/chars/*.png      10 张 600×800 角色立绘底图（同时用作纸片立牌）
├─ assets/bg/city.jpg      千核市沙盘（1600×1067）
├─ assets/bg/food|press|mine|night.jpg   四街区场景（1600×1067）
├─ 01_剧情大纲.md            0.9 剧情大纲 v3《千核市：明天见》（日常 + 硬核夜巡对账卡牌 + 多结局 + 通关后「第 1 天之后」城市经营 + 新居民入口；全部拍板已锁；P0 垂直切片已按此落地）
├─ README.md               本文件
└─ LICENSE                 MIT（© 2026 Tonari contributors）
```

**运行**：纯网页版——双击 `index.html`，或在本目录执行 `python -m http.server 8765` 后访问 `http://127.0.0.1:8765/index.html`；桌面端——双击 **`启动桌面端.bat`**（见 `desktop/README.md`）。
**调试参数**：`?nohelp=1` 跳过首次玩法弹窗；`?card=claude` 指定初始卡牌。
**脚本加载顺序**：`characters.js → audio.js → llm.js → markdown.js → workspace.js → mcp.js → preview.js → agent.js → settings.js → cases.js → mind.js → packs.js → packui.js → plugin-host.js → app.js → workbench.js → plugin-studio.js → town-data.js → town-days.js → duel-data.js → duel.js → town.js → city-data.js → city.js`。
**本机存档键（localStorage 接口；0.20 起实际落在 IndexedDB `pixel-classroom-store` 的 `kv` 表，启动时读入内存并接管 `window.localStorage`）**：`ai-card-deck-v1`（当前卡 / 好感 / 每日限额 / 音效 / 自动轮播开关 `auto` / 轮播间隔 `autoSec` 2–20 秒）、`ai-card-covers-v1`（自定义封面，按角色存 dataURL；清掉即全还原默认）、`ai-wb-api-v2`（**每角色各自的**接口配置 + 接口协议 `protocol`（openai / anthropic / gemini）+ 思考参数适配 `vendor`（auto 或 deepseek / openai / xai / qwen / zhipu / moonshot / siliconflow / openrouter / ollama / generic_effort / none）+ 思考开关 `think` + 思考强度 `effort`（low / high / max，缺省 high）+ 视觉 `vision`；首次读取会把旧 `ai-wb-api-v1` 只迁给最匹配的一位角色）、`ai-wb-chat-v1`（**v3**：`{v:3, convs:[{id, at, thread, name?, pack?, group?}], cur, last}`，`name` = 自定义对话名（≤24 字，缺省自动取首句），多段对话、每段一根共享线程；`pack = {id, name, chars}` 为这段对话挂的卡包（改名后同步新名字），`group:true` = 这段对话群聊开，`packStowed:true` = 卡包已收起（仍挂着、可取出）；`thread` 的用户消息可带 `hand:{from,to}`（接力记录）与 `att`（`img` / `text` / `dir` 文件夹附件）；AI 消息可带 `err`（错误单独存，不混进正文）与 `off`（离线 / 失败兜底，不进模型上下文）；图片与文件夹内容也存这里，配额不足时会先清旧对话 / 旧消息里的图片数据再试；会自动迁移 v2 单线程与 v1 分角色 `chats`；AI 消息可带 `blocks`——`text` 文本块（Markdown）/ `tool` 工具卡片（name / a 参数 JSON / res 结果 / state ok·err / ok / sum 摘要 / ms 耗时 / id / path 可选）/ `todos` 待办清单，另有 `stop`（已停止）/ `trunc`（输出被截断）/ `limit`（步数上限，给「▶ 继续」用）/ `toolsUsed`（用过工具）标记，旧消息没有 `blocks` 时按纯文本 + Markdown 渲染）、`ai-wb-packs-v1`（**协作卡包**：`{v:1, packs:[{id, name, chars:[id…], at}], last}`，2–4 位成员的卡包，按 `at` 倒序；清掉即清空卡包，对话里已挂的卡包条仍会保留其名）、`ai-mind-v2`（千核市：天数、进度、证物、信物、线索、已看过的闲笔 / 开场 / 终案、首次进入时间）、`ai-wb-plugins-v1`（**插件系统**：`{v:1, items:[{id, name, version, author, desc, inject, permissions, configSchema, config, code, enabled, source, at, lastError, builtin?}]}`；首次启动会种入 5 个内置示例（0.15 新增「文本统计工具」），清掉这个键会重新种入）、`ai-wb-plugin-data-v1`（插件私有数据 `{插件id:{键:值}}`，删插件时一并清掉）、`ai-wb-plugin-draft-v1`（工坊未保存草稿，7 天有效）、`ai-wb-workspace-v1`（`{endpoint, tools}`：本地桥接地址，默认 `http://127.0.0.1:8766`；`tools` = 是否允许 AI 调用工具）、`ai-wb-vfs-v1`（不支持 OPFS 的环境（如 file:// 双击打开）自动启用的 localStorage 文本虚拟盘 `{files:{相对路径:文本}}`；0.20 IndexedDB 模式下单文件 ≤8MB / 总量 ≤约 96MB、快照 12 份，回退 localStorage 时仍是 500KB / 1.4MB / 8 份）、`ai-wb-ui-v1`（0.15 设置：`{v:1, general:{fontSize 12–18, motion, notify}, look:{theme dark/light/auto, accent blue/violet/green/orange/rose/gold, bg aurora/deep/forest/paper/black/image/url, img dataURL, url, blur 0–24, dim 0–85, bubble 0.4–2.2}, agent:{maxSteps 4–60, autoPreview, autoOpenErr, fallback, custom ≤3000 字}, chat:{enterSend, ctxN 6–60, autoRead, ttsRate 0.6–1.6}}`；保存在本机，含背景图时可能占 ~100–600KB）、`ai-wb-audit-v1`（0.17 前端工具审计：`[{t, name, ok, target, summary, ms}]` 最近 300 条，设置 → 数据与安全 可导出 / 清空）、`ai-wb-snap-v1`（0.18 浏览器虚拟工作区快照：`[{id, t, label, kind full/op, full, files:[{path, existed, content}], bytes}]` 最多 8 份、单份约 700KB；连接桥接后快照存磁盘 `~/.pixel-classroom/snapshots/<id>/`，不占 localStorage）、`ai-wb-sched-v1`（0.19 定时任务：`{v:1, tasks:[{id, name, prompt, kind daily/weekly/interval, time, days[1–7], minutes 5–1440, enabled, lastRun, lastAt, lastOk, lastMsg, runCount, createdAt}]}`，最多 12 个）、`__wb_profiles_v1`（0.19 档案元数据：`{v:1, active, list:[{id, name}]}`，存在原始 localStorage、不走档案前缀、不参与导出；非默认档案的所有 `ai-*` 键实际存为 `p:<id>:ai-*`）、`ai-wb-mcp-v1`（0.18 MCP 服务器配置：`{v:1, servers:[{id, name, command, args:[], cwd, env:{}, auto}]}`，最多 8 个；`command` 填 `__demo__` = 内置示例服务器）、`ai-wb-panel-v1`（0.14 侧栏状态 `{open, tabs:[路径…≤6], cur, width}`）、`ai-town-v1`（**《千核市：明天见》剧情**：`pending` 失物待选；`flags` 除基础标还有 `fair1 / fair2 / catTrail / grokRoad / seenBacks / sawPacking / confront / bday / headline / grokDeal / lastQ / ledgerSeen / sawDay1 / doubaoReal / gptTired / tidy27 / festivalDone / writtenName` 与每日 `page{n}`；`audits` 可有 `3 / 7 / 14 / 21 / 27` 夜；`{v:1, cycle:1025, day:1–3, seg:0–4, reserve:1024, food, lo:{nian,song,chuang,cang,ji}, trust:{id:{pts,lv,wish}}, items:{dish1:'return'|'keep'|'hide'}, mails:{'邮件id':'deliver'|'keep'|'back'}, clues:[], pages:[{day,text}], actsLog, done:{work,spot,chat}, flags:{named,intro,ledgerSeen,page1..3,audit3,…}, audits:{'3':{clear,hang,deliver,total,result,banner,axis,day}}, endings:[], treasureLog, shopName}`；清掉即从起名重来）。清空这些键或换浏览器即可从头开始。
**开发者控制台**：`Mind._debug.unlockAll()` 一键四案全通并进入终态；`Mind._debug.addEvidence('deepseek','ev_note')`、`Mind._debug.solveStep('deepseek',0)`、`Mind._debug.openTruth()`、`Mind._debug.truthPages()`、`Mind._debug.reset()`；`Packs._debug()`（卡包存档快照）、`Packs.list() / create(name, chars) / rename(id, name) / remove(id) / last() / setLast(id) / autoName(chars)`；`PackUI._debug.{startPick, cancelPick, add(id), remove(id), picked(), setPicked, isPicking, roster(), openModal, closeModal, modalOpen, fxOpen, resultShown, go, skip, redo, save}`；`Workbench._debug.state()`（当前角色 / 忙闲 / 全部对话与当前段 / 接口调试）、`Workbench._debug.send('…')`、`Workbench._debug.select('claude')`、`Workbench._debug.newConv()` / `switchConv(id)` / `deleteConv(id)`、`Workbench._debug.attachFiles([File…])`、`Workbench._debug.atts()`、`Workbench._debug.at()`（当前 @ 菜单：查询词 / 高亮项 / 选项，含 `{act:'role', id, name}` / `{act:'file', name, k, from}` / `pick` / `pickdir`）、`Workbench._debug.atFiles()`（可引用文件清单）、`Workbench._debug.openPack(id)` / `closePack()` / `handoff(toId, msgEl)` / `useCard(id)` / `mentioned(text)` / `packState()`（当前对话的卡包、接话者、忙闲） / `renameConv(id, name)`（对话改名，空串恢复自动，返回 `{ok,name,title}`）/ `startConvRename(id)` / `startPackRename()`（卡包条原地改名）；`Workbench.syncPackName(id, name)`（把卡包新名同步进所有挂着它的对话）、`Workbench._debug.micOn()`、`Workbench._debug.conv()`；`CardCover.get/set/reset('deepseek')`；`PluginHost.list() / get(id) / enable(id) / disable(id) / saveItem(meta, code, {tryRun}) / remove(id) / setConfig(id, patch) / restoreBuiltins() / importBundle(text, {enable}) / exportBundle(id) / commandList() / tryCommand(text) / emit(name, payload) / buttons() / panels() / logs() / ctxOf(id) / isRunning(id) / onChange(fn)`，`PluginHost._debug.{commands, tools, scanCode, running, ready, handlerCount(name), buttons, panels, styles, presets, errors, clearLogs, frames, frameSrc(id), frameWin(id), portal}`；`PluginStudio.openModal(tab) / closeModal() / openStudio(id) / openPanel(key) / closePanel→closeDock() / isOpen()`，`PluginStudio._debug.{state, setTab, renderAll}`；`Workbench._debug.cmd()`（当前斜杠菜单：查询词 / 高亮项 / 命令名）、`Workbench._debug.submitInput()`、`Workbench._debug.bridge.{getInput,setInput,appendInput}`；`Town.open() / close() / isOpen()`，`Town._debug.{state, duel, play, sub, reload(), reset(), render(), save(), goto(day,seg)（day 1–28）, give(clues, itemV), flags(obj), setTrust(id, pts), resolveAll(v), markAudit(clear,hang,deliver), markAuditAt(day,clear,hang,deliver), finalPage(), ending(k, v), inbox(), ledger(), treasure(id, opts), advance(), pickChoice(i), closeModal(), enterNight(), iron(), openBuilder()}`；`Duel.open({night, st, save, toast, onDone(res), onAbort()}) / Duel.openBuilder({st, save, toast, onClose}) / Duel.close() / Duel.isOpen()`，`Duel._debug.{run, cur, view, pending, summary, iron, pool(), book(), counts(), sanitize(), def(uid), canPlay(uid), valueOf(uid), setBook(arr), reco(), giveTicket(n), restart(), setHand(uids), patchCur(obj), patchRun(obj), start(), play(uid), endTurn(), hold(), next(), reward(key|null), finishRun(), finish(), abort(), step(), botToEnd(n)}`。

**0.13 新增调试**：`LLM._debug.buildRequest(charId, {system, messages, tools})`（看某角色当前配置下发给服务商的请求体）、`LLM._debug.vendorParams(charId)`、`LLM.effortNote(LLM.api(id))`、`LLM.listModels({preset, protocol, baseUrl, key})`；`Workspace.runTool(name, args)`（直接执行任一工具，返回 `{ok, summary, text, path?}`）、`Workspace.list / read / write / edit / del / search / download / runJs / refreshBridge() / backendKind()`（`'bridge'` / `'opfs'` / `'mem'`）、`Workspace._debug.{bridge, setConf, state}`（`state().vfsMode` = opfs / mem）；`Agent.TOOLS / Agent.buildSystem(char, cap) / Agent.isRunning() / Agent._debug.{meta, clip}`；`Workbench._debug.{buildContext(char), renderBlocks(msg), stopReply, submitInput}` 与 `Workbench.stopReply()`。

**0.14 新增调试**：`Settings.get() / set(patch) / reset() / apply() / open(tab) / close() / currentTab() / hintText() / sendKeyName() / onClose / isAutoOpenErr() / _debug.{ exportData(), importText(text), openTab(id), rerender() }`；`Preview.open(path) / close() / toggle() / refresh() / notify(path) / isOpen() / current() / tabs() / canPreview(path) / isHtmlPath(path) / kindOf(path) / _debug.{ state(), reset() }`（`state()`：`{open, tabs, cur, width, panelHidden, hasIframe, hasImg, hasCode, hasMd, iframeSrcdoc, foot}`）；`Workspace.readAll(path) / fileBlob(path) / clearVfs() / setTools(bool)`；`Agent.maxSteps()`；`Workbench.openApiFor(id)`、`Workbench._debug.openApiFor(id)`。

**0.21 新增调试**：`City.goGoal()`；`City._debug.{ringList, build('r2:id'), openGate, joinNewcomer, openNewShop, newupgrade, newload, newrest, postTalk, doPostTalk, visitor(id), handleVisitor, festival, doFestival, startGuild, finishGuild(res), register(kind), toggleRegister, invite, doInvite, intro, milestones, ch2Ready, ch3Ready, variantGoalDone, goal, persona, setRings(rk,obj), setVisitor(n), setPolicyHist(obj), setFlags(obj), setTrust(id,n), resetVariant(variant, who)}`，`CITY2.{RING2, RING3, CHAPTER2, CHAPTER3, VISITORS, SEASONS, FESTIVALS, PERSONA, POLICY_TAG, POST_TALK, NEWCOMERS, VARIANTS}`；`Town._debug.{daily, tower, towerStatus, miniEntry}`；`Duel.open({..., note})`；卡牌 2.5D：`.card` 上 CSS 变量 `--rx / --ry / --tx / --ty / --gx / --gy` 与 `.dyn-tilt` 类。

**0.20 新增调试**：`WBStore.mode`（`idb` / `local`）、`WBStore.flush()`、`WBStore.info()`（`{mode, quota, usage, lastError, pending}`）、`WBStore.refreshEstimate()`；`charArt(id)`、`CardCover.set/reset` 后页面 `img[data-char]` 实时更新；`Stage25D.open(id) / close()`、`Stage25D._debug.{charsPayload, isOpen}`，iframe 消息 `wb-s25-init`（父→子：`{chars:[{id,name,cn,role,rarity,acc,acc2,tag,art}], cur}`）与 `wb-s25-pick` / `wb-s25-close`（子→父）；`DUEL_DATA.NIGHTS[28]`、`st.audits['28']`、`st.flags.finalAudit`。

**0.19 新增调试**：`WBProfile.active() / list() / create(name, copy) / rename(id, name) / remove(id) / switchTo(id) / exportCurrent() / importData(obj, fileName)`、`WBProfile._debug.{rawKeys, keysFor, statsFor, readMeta, wrapped, prefix}`；`WBCron.list() / add(data) / update(id, patch) / remove(id) / runNow(id) / tick() / nextRun(task, from) / describe(task) / paneHtml() / onPaneClick / onPaneChange`、`WBCron._debug.{db, save, load, reset}`；`Agent._debug.{normSubTasks, runSubagents}`、`Agent._debug.allToolSchemas(true, { noSubagent: true })`。

**0.18 新增调试**：`Workspace.callBridge(path, body, timeoutMs)`、`Workspace.snapshots() / snapshot(label) / restoreSnapshot(id) / deleteSnapshot(id)`；`MCPBridge.servers() / getServer(id) / addServer(s) / updateServer(id, patch) / removeServer(id) / statusOf(id) / errors() / refresh() / connect(id) / disconnect(id) / toolDefs() / toolKey(serverId, toolName) / isTool(name) / callTool(wireName, args) / bridgeReady() / paneHtml() / onPaneClick(e, ctx)`，`MCPBridge._debug.{cfg, status, toolMap, parseArgs, parseEnv, reset}`；桥接接口 `POST /mcp/start|rpc|call|stop|status`、`POST /snap/list|create|restore|delete`；`PluginHost._debug.{frames(), frameSrc(id), frameWin(id), portal()}`；`Agent._debug` 里 MCP 工具经 `allToolSchemas / allToolNames` 体现。

**0.17 新增调试**：`Workspace.collectDrop(dt, cb)`、`Workspace.auditLog(n) / auditRaw() / clearAudit() / fetchBridgeAudit(limit)`；`Workbench._debug.handleDropData(dt)`；`LLM._debug.setRetryBase(ms)`；`Agent._debug.compactLoop(messages, budget)`；`PluginHost._debug.scanCode(code, perms)`；桌面端 `/audit?limit=100`（GET，返回 `{ok, items, file, total}`）；`/health` 新增 `execGuard: true` 与 `audit` 计数；`createBridge({ auditFile })`。

**0.16 新增调试**：`WBDESKTOP.pet.aiSay()`（=发 `pet:ai-say` → 主进程 → 主窗口 `pet:ai-request` → `Workbench.petSayAi()` → LLM 生成短句 → `petEvent('say')` → 桌宠气泡）；`Workbench._debug.petSayAi()`；`WBDESKTOP.pet.onAiRequest(fn)`；桌宠页 `window.PETDESK` 不变（事件 `say` 的 `text` 为气泡内容；`reply` 事件新增 `line` 摘要字段）。桌宠形象包 / 演出包格式见 `03_开放接口与创意工坊.md`（尚未实现加载器）。

**0.15 新增调试**：桌面端 `window.WBDESKTOP`：`isDesktop / version / bridgeUrl / init / pet.{get(), set(patch), event(type, payload), notify(title, body)} / workspace.{info(), setRoot(dir), pickFolder(), openFolder()} / desktop.{set({closeToTray}), setShortcut(acc)} / app.{info(), setAutoLaunch(bool), openData(), openExternal(url), quit()} / notify(title, body) / showItem(path) / onConfig(fn) / onCommand(fn) / win.{minimize, toggleMax, close}`；桌宠窗口 `window.PETDESK`：`get() / pos() / interactive(bool) / move(x, y) / savePos() / menu() / openMain() / onEvent(fn) / onConfig(fn) / onSayNow(fn)`；`Settings._debug.openTab('desktop')`、`Settings._debug.openTab('look')`；`Workbench._debug.{ msgPlain(msg), regenerate(entry), editUserMsg(userMsg), exportConv(id), convToMarkdown(conv), speak(text), stopSpeak() }`；`PluginHost.toolList() / isTool(name) / runTool(name, args)`、`PluginHost._debug.tools()`；`Agent._debug.{ pluginToolDefs(), allToolSchemas(withTools), allToolNames() }`；`Workspace._debug.bridge()`。

---

---

## 下一步可做

1. **手机端 2.5D**：沙盘竖屏铺满 + 街区场景竖构图 / 可滑动镜头，解决卡册在窄屏的整页缩放；
2. 给剩下 6 个角色各补一条街（各配一案 + 一种新核心推演），六人也能走到终案；
3. 角色选择演出（2.5D 过渡版）：立绘「选中走上前 + 镜头拉近 + 专属小动作」，再考虑 3D / VRM；
4. 第二季案件 / 案件重玩（同一街区可换题），以及「第五家店」的后续玩法；
5. **真·工作台能力**（0.13 已落地 Agent 工具 / 工作区 / 本地桥接 / 三协议 / Markdown；0.18 已落地 MCP 连接器 / 文件快照回滚 / 插件沙箱；0.19 已落地多档案 / 定时任务 / 子 Agent 并行，见 0.19 章节）：下一步可接 浏览器自动化 / 截图、PDF / Word 解析、OCR / 生图 / 视频等工具型 API；定时任务（automation）与后台任务队列；用 Tauri 打包把桥接内置进桌面壳（免手动开 Python）；
6. 表情差分立绘（害羞 / 嗔怒 / 赌气各一张），替换现在的腮红 + 粒子表现；
7. **协作卡包增强**：卡包预设模板（如「写稿组」「查资料组」）、接力链可视化 / 自动流水线（A → B → C 一键跑完）、卡包成员顺序可拖排、把「视频生成 / 生图 / 配音」等真正的工具型 API 接进来当班组里的专门工位；
8. 折叠 / 分栏式对话里的「接力链」时间线与中途插话改写（目前接力只能对整条回复发起）。
9. **0.9《千核市：明天见》剩下的**（第 1–28 天主线与 E0–E6 已在 0.9 / 0.9.1 落地；正式夜巡对账构筑已在 0.10 落地；「第 1 天之后」第一章《补圈》已在 0.11 落地，见 0.11 章节）：对账续作——第 28 夜「总对账」演出、账塔 100 层、每日随机小对账、卡背 / 印章等外观奖励；E3 真结局条件目前用「失物≥8 + 十人记得≥2 + ledgerSeen/sawDay1/lastQ」代替十心愿；二周目「第 N 次」、工作台互文、0.7 四案旧案重读待补；
10. **「第 1 天之后」续作**（第一章《补圈》已在 0.11 落地，见 0.11 章节）：第二章《长大》——第二环 6 块新地、外来者与访客事件、节日、公共建筑、三级店的专属回收剧情、10 人各 2 幕市长后日谈、城市性格结算；第三章《当家》——第三环 4 块地、城门登记处（新居民数据卡）、「是否登记为标准节点」；沙盒四季与「旧案重读」；E1/E2/E4/E5 变体开局（只给序章 + 1 个变体目标 + 共用沙盒）；加班/歇业的隔天套利是否收紧；
11. **插件系统后续（M0+M1 已在 0.8.3 落地）**：M2 = `ctx.tools` 接进 `js/llm.js` 的 `tool_calls` 循环（模型可调用插件注册的工具，带调用确认）+ `ctx.llm.registerPreset` 往接口设置里加模型预设；M3 = `plugins/` 目录自动发现（仅 http）+ 启用集 profile（写作 / 研究…）+ 数据型插件包（纯 JSON：提示词 / 卡包 / 新居民卡）；0.13 起工作台已有 Agent 工具循环，M2 的 `ctx.tools` 可直接挂进这条链路。
