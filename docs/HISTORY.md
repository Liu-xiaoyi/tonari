# Tonari · 逐版本开发记录（0.7 → 0.34）

> 0.35 从 [README.md](../README.md) 拆出。按时间倒序堆叠，是当时的开发记录与验证笔记，保留原貌；新版本变更见 [CHANGELOG.md](../CHANGELOG.md)。

## 验证情况（2026-12-19 · 0.7）

- `node --check` 全部 JS 通过（`cases.js` / `mind.js` 新增或重写）。
- **无头 Edge（CDP，真实时钟，1440×900）全流程自动化 200 项 + 工作台接线 14 项，全部通过、0 运行时异常**：
  - 从卡册进入 DeepSeek → 首次独白 → 8 个热点全部点击（立牌行走 + 证物卡 / 闲笔 / 挂历 / 黑猫）→ 证物 6/6 → 证物袋重读 → `Esc` 逐层关弹层 → 推理板缺证物提示 → 对质（先错后对）→ 称米（按真实结果两称推出轻袋，先选错再选对，验证重置天平）→ 填词 → 结案报告与验讫章 → 回沙盘；
  - 沙盘拖动平移、开场卡、图钉状态、真实鼠标点图钉进入 Claude；
  - Claude 对质 / 文本比对（错误圈选 + 4 处正解）/ 填词；GPT 对质 / 网格（错误格 + C4）/ 填词；Grok 对质 / 灯语（WAKS 错 → 改回 WAKE）/ 填词；四枚印章后沙盘 `.is-finale`、终案按钮出现、账本 240 + 784 = 1024、第 2 天；
  - 异常档案（四枚信物、四本卷宗、等式、5 条线索）→ 翻开终案 → 8 页逐页翻阅、上一页、合上后档案变「重读终案」；预置今日点卡 5 次与 1 句对话后，最后一页正确读出「点了它们 5 次卡」「说过 1 句话」「最后对 DeepSeek 说的是『…』」、日期时间与停留分钟；
  - 未开放街区占位页（Qwen）与一键跳转；已结案街区再进入不再弹独白、推理板礼貌拒绝；刷新后 240 / 784 / 4 / 5 全部恢复；顶栏徽标 5/5；工作台路径（发送消息 → 等待 → 进入脑子 → 返回工作台 → 沙盘「返回工作台」→ 离线回复已在后台完成 → 机柜余量同步 784）。
  - 截图目检了 1440×900 下沙盘 / 四街区场景（含热点标签对位）/ 六种机关 / 证物卡 / 证物袋 / 结案报告 / 沙盘终态 / 异常档案 / 终案首页与最后一页 / 占位页 / 玩法弹窗。
  - 实测中修掉的问题：空存档未初始化 `evidence[aiId]` 导致首次进入拿不了证物（致命，已修）；玩法弹窗里行内 `<b>` 被块级样式拆行；异常档案吸底按钮压住线索文字；DeepSeek 立牌初始站位挡住黑猫热点（右移到 43%）。
- 未测 / 未做：其余 6 个角色未开放；**手机端 2.5D 未做**（390 宽下卡册本身会整页缩放，街区场景未做移动端适配，留到手机版）；3D 选角演出未做；真实服务商 API / CORS 未实测（思考过程与多角色独立接口用本地假 SSE / JSON 响应验证了协议层，未连真服务商）；Safari / Firefox 未测；每案只有一套固定案情，结案后不能重解（可清 `ai-mind-v2` 重来）。

### 0.7.1 工作台增强（2026-12-19 晚，实际体验反馈后）

- **每角色独立 API**（`ai-wb-api-v2`）：接口设置弹窗新增「为谁配置」下拉（10 个角色，标注 已接通/离线）；只配了谁，谁才接通；名单亮绿点、状态分 已接通 / 离线人格。旧单接口 `ai-wb-api-v1` 首次读取只迁给最匹配的一位（deepseek→DeepSeek、openai→GPT、siliconflow→DeepSeek、ollama→Qwen，自定义→上次对话的角色），不再一个 Key 通吃全部。
- **共享记忆**（`ai-wb-chat-v1` v2）：整个工作台改为一根 `thread`，切换角色只换接话的人、聊天记录不丢；发给模型的上下文含最近 24 条，自己的话是 `assistant`，其他同事的话是 `user` + `[名字 说]`（单条 3000 字截断）；「新对话」清空全体共享记忆。旧分角色 `chats` 自动合并迁移。终案最后一页的 `wbStats()` 同步兼容 v1/v2。
- **思考过程**：`llm.js` 分别捕获流式 / 非流式的 `reasoning_content`、`reasoning`、`thinking`，不混进回答正文；工作台在气泡上方渲染折叠「思考过程」（生成时自动展开 + 「思考中… N 字」，正文开始自动收起，点开可重读）；每角色单独开关（顶栏「思考 开/关」+ 接口设置勾选），带思考的回复与开关一并持久化；推理模型（`deepseek-reasoner` 等）请求体自动不带 `temperature`。
- **卡面自由选封面**：卡面操作行在「进入 TA 的脑子」旁加「换封面」/「还原默认」。本机选图 → canvas 3:4 居中裁切 → 600×800、优先 WebP 压缩 → 存 `ai-card-covers-v1`；卡片、底部头像、工作台头像/名单、脑中世界的立牌、占位页、开场独白图全部跟随；原 `assets/chars/*.png` 永不改动，随时一键还原；超配额会提示并回滚。
- **无人操作自动轮播**：约 5 秒无操作自动翻下一张（默认开，`ai-card-deck-v1.auto` 持久化，顶栏「⟳ 轮播」开关）；打开弹窗 / 工作台 / 千核市 / 拖拽 / 切后台时暂停，关闭玩法弹窗或返回卡册后重新计 5 秒；窄屏隐藏该按钮。
- **滚轮更顺**：冷却 520ms → 125ms、阈值 36 → 46、反向滚动清余量、滚动中切到短过渡（`.deck.quick`，0.28s），连续滚动可顺次翻 6 张（旧版 1–2 张）；单次鼠标滚轮仍严格只走 1 张（不会一跳两格）。
- **验证**：`node --check` 全过；无头 Edge（CDP，1440×900）**84 项断言全部通过、0 控制台错误 / 异常**：
  - 旧单接口与旧分角色聊天迁移（只迁 deepseek、线程 5 条带发言人）；弹窗给 Claude 单独配 fake 接口后 DeepSeek 原配置不动、GPT 仍未接通；名单 2 个绿点；
  - 假 SSE 流式：Claude 用自己端点 / Key / 模型发出，`reasoning_content` 不混入正文；再切 DeepSeek 发问，请求体含 `[Claude 说] + 上一条` 与原句（对所有同事共享记忆）；历史回复显示各自头像 / 名字；上下文合并为单条 user（复合）；
  - 思考块流式自动展开（`thinking` 类）→ 答案到达自动收起；顶栏开关隐藏 / 显示、按角色持久化；
  - 封面：DataTransfer 注入 400×500 PNG → 卡面/轨道/工作台头像名单变 dataURL、还原按钮出现 → 还原后回 `assets/chars/deepseek.png`、存储清空、原图仍可加载；
  - 自动轮播：空闲 6.3 秒恰好 +1 张，关掉后 5.8 秒不动；单格滚轮 +1、不重复，6 次快速滚动 +6 张，上滚 −1，`.quick` 及时清除；
  - 终案最后一页正确统计 v2 线程（2 句 + 最后一句 + Claude）并兼容 v1；窄屏 390 下顶栏 / 卡面操作行 / 工作台头部 / 输入框不溢出（390 下整页缩放为 0.7 遗留问题）；
  - 额外校验：`deepseek-reasoner` 请求体无 `temperature`、推理/正文回调顺序正确；非流式 JSON 的 `reasoning_content` 也能捕获；
  - 截图目检：卡面新按钮行、接口设置弹窗（为谁配置 + 思考勾选）、工作台思考块折叠 / 展开、各角色头像与绿点、封面生效（自绘测试图）与还原。
- 本版改动文件：`js/llm.js`、`js/workbench.js`（重写）、`js/app.js`、`js/mind.js`（封面引用 + wbStats v2）、`index.html`、`css/style.css`、`css/workbench.css`。未改：`js/cases.js`、`css/mind.css`、`assets/*`。

### 0.7.2 工作台再打磨（多段对话 / 附件 / 输入区 / 轮播调速）

- **多段对话**（`ai-wb-chat-v1` 升 **v3**：`{v:3, convs:[{id, at, thread}], cur, last}`）：左栏「＋ 新建对话」不再清空记忆，而是新开一段并保留旧的；下面「最近对话」按最近活跃排序，标题取该段第一句话（或首个附件名）+ 相对时间，当前段高亮；点击切换、× 删除（至少保留一段，删当前会自动跳最近的一段）。每段对话各自一根共享线程、互不串味。v2 单线程 → 第一段对话，v1 分角色 `chats` → 合并成第一段；保存配额不足时先清旧对话 / 旧消息里的图片 dataURL 再重试。终案最后一页 `wbStats()` 兼容 v3（按段汇总用户消息数，取最后一句）。
- **附件**：
  - 拖入：`dragenter / dragover / dragleave / drop` 挂在 `#workbench`（仅 `Files` 类型接管，拖到界面上加 `.dropping` 浮层提示），页面级 `dragover/drop` 阻止浏览器直接打开文件；不在工作台时提示先开工作台。
  - 粘贴：输入框 `paste` 读 `clipboardData.items` 里的文件（截图）自动转附件；`＋` 按钮开隐藏 `input[type=file][multiple]`（`accept` 图片 + 文本 / 代码后缀）。
  - 图片：`FileReader → Image → canvas` 长边压到 ≤1024、铺白底、WebP 0.82（回退 JPEG）→ `{k:'img', name, data, w, h}`；输入区显示带缩略图的附件条；消息里显示缩略图（≤150×190，点开 `#imgView` 大图）；单张 ≤25MB。
  - 文本：`readAsText` 取前 2 万字（超出标「已截断」）→ `{k:'text', name, data, sz}`；气泡内 `<details class="att-file">` 可展开看前 4000 字；≤800KB。其它类型提示不支持。最多 6 个附件。
  - 发送时：文本附件拼成 `[附件：文件名]\n内容`；图片在视觉模型下变成 `content: [{type:'text'},{type:'image_url', image_url:{url:dataURL}}]`（历史消息里的图也一起带上），在非视觉模型下改为一句「用户附了 N 张图片…当前接口未开启「支持图片（视觉模型）」，你看不到图片内容」；`llm.js` 的 `messages` 映射不再 `String(content)`，保留数组。
- **视觉模型开关**：`ai-wb-api-v2` 每角色新增 `vision`（三态：未设 = 按模型名自动判断 `isVisionModel()`；保存弹窗勾选结果后固定为 true/false）。接口设置弹窗新增「支持图片（视觉模型）」勾选；换预设 / 改模型名会自动按名字勾上或取消；工作台顶栏状态在接通且视觉时显示「· 可看图」。
- **输入区重做**：`.wb-compose` 改成纵向三段——附件条（`.wb-atts`）+ 自适应 textarea + 底部工具行（左：圆形 ＋、模型胶囊 `#wbModelPick`（绿点 + 模型名 / 离线人格，点开接口设置）；右：`Enter 发送 · Shift+Enter 换行` 提示 + 圆形发送键）。
- **轮播调速**：顶栏 `⟳ 轮播 5s` 改为弹层入口（`.auto-wrap` + `#autoPop`）：开关按钮、速度滑杆 2–20 秒、快捷档 2/3/5/8/12/20 秒；`ai-card-deck-v1.autoSec` 持久化；`autoTick` 用 `autoSec()*1000` 当空闲阈值，面板打开时不翻；点外面 / `Esc` 收起，按钮文字实时显示「⟳ 轮播 Ns / 关」。
- **验证**：`node --check` 全过；无头 Edge（CDP，1440×900 + 390×844）**87 项断言全部通过、0 控制台错误 / 异常**：
  - 轮播面板：初始 5s → 任务 3s / 滑杆 8s / 关闭 / 再开 / 点外面收起；2 秒档无人操作 3.1 秒内翻了一张；开关与速度刷新后保留；
  - 多段对话：首条「你好」2 条消息（开场白让位，不再多一条）、标题取首句；新建对话后 2 段、旧段消息不变、新段为空且显示开场白；新段发「第二段」不污染旧段；点击列表切回旧段只显示旧段内容；删除非当前段当前段不变；刷新后对话 / 图片附件 / 轮播设置都在；v2 线程迁成 1 段、v1 `chats` 合并成 1 段；
  - 附件：`DataTransfer` 注入 `note.txt` 触发 `drop` → 文本附件条；`ClipboardEvent` 注入 1600×1200 PNG → 压成 1024×768 图片附件条；点 × 移除；发送后气泡里有缩略图 + 可展开的 `note.txt`；点图开大图 / 点大图关闭；附件条发送后清空；
  - 假 `fetch` 拦请求体：视觉模型（gpt-4o + vision:true）历史带图消息是 `image_url` 多模态数组；切 `deepseek-chat` + vision:false 后全部 content 为纯文本、含「当前接口未开启」、文本附件内容拼进提示词、带 temperature；模型胶囊同步模型名 / 绿点 / 弹窗视觉勾选自动跟随模型名；
  - 截图目检：卡册轮播面板、工作台多段对话列表、附件条与带附件气泡、删除后状态、390 宽布局（已知 0.7 遗留：390 整页缩放，未修）。
- 本版改动文件：`index.html`、`css/workbench.css`、`js/workbench.js`（重写）、`js/llm.js`、`js/app.js`、`js/mind.js`（wbStats v3）、`README.md`。未改：`js/characters.js`、`js/audio.js`、`js/cases.js`、`css/style.css`、`css/mind.css`、`assets/*`。

### 0.7.3 左侧对话列表独占全高 + 值班同事条 + 语音输入 + @ 引用文件

- **布局重排**：
  - `.wb-side` 只留下「＋ 新建对话」、`#wbConvs`（`flex:1 1 auto; min-height:0; overflow-y:auto`，占满整列剩余高度）和底部小「机柜余量」卡；去掉了侧栏里的角色名单。
  - `renderConvs()` 改为按 `今天 / 昨天 / 更早` 分组（`.wb-conv-group`），仍按最后活跃 `at` 倒序、标题取第一句话 / 首个附件名、相对时间、当前段高亮、× 删除。
  - 角色名单改为主区顶部 `.wb-team` 横向条（标题「值班同事 / 点一下换 TA 接话」+ `#wbRoster`），每人是「圆形头像 + 名字（+ 本段回复数）」胶囊，接通的亮绿点；横向溢出可滑；`renderRoster()` 的节点结构随之改为 `.wb-ava-pic > img` / `.wb-ava-name`，`.wb-ava.api .wb-ava-pic::before` 画绿点。
  - 680 宽以下：左栏变一行（新建按钮 + 对话横滑条），机柜余量隐藏，角色条仍在主区顶部横向可滑。
- **语音输入**（`js/workbench.js`）：工具行 `＋` 后新增 `#wbMic` 麦克风按钮，失败 / 状态提示用 `#wbListen`「● 正在听…」。
  - `toggleMic()` 取 `SpeechRecognition || webkitSpeechRecognition`，设 `lang='zh-CN'`、`continuous=true`、`interimResults=true`；记录当前光标位置前后文本 `micBase = {before, after, final, interim}`，`onresult` 按 `resultIndex` 累积定稿 + 中间结果并实时回写输入框（插入光标处），不吞掉已打的字。
  - 再点按钮 `stop()`（保留 `onresult` 直到 `onend` 收尾）；发送 / 新建 / 切换 / 删除对话 / 切换角色 / 关闭工作台时 `abort()` 中止并复位。`onerror` 给出中文提示（权限被拒 / 未找到麦克风 / 没听到声音 / 服务连不上 / 不支持中文），无 `SpeechRecognition` 或 `start()` 抛错也有说明。
- **@ 引用文件**（`js/workbench.js` + `index.html` + `css/workbench.css`）：
  - 输入框 `input / click / 方向键 keyup` 时 `syncAtMenu()` 检测光标前「开头或空白 / 标点后的 `@` + 查询词」，弹 `#wbAt` 菜单（绝对定位在输入框上方，`↑↓` 选择 / `Enter`、`Tab` 确认 / `Esc` 关闭 / 点外面或失焦关闭）。
  - `atFiles()` 汇总可引用文件：草稿附件（`draft`）→ 当前对话历史附件（`conv`）→ 最近 10 段其它对话的附件（`old`），按「类型 + 文件名 + 内容长度」去重；`atRender()` 渲染过滤结果 + 空状态 / 无匹配提示 + 固定「＋ 从本机选文件…」项。
  - 选中文件：把 `@文件名 ` 插到光标处并替换 `@查询词`，同时若草稿未带该文件且未满 6 个则自动加入草稿附件（文本重带内容、图片重带 dataURL）；「从本机选文件…」走隐藏 `#wbAtFile`，选完把 `@文件名` 插入并 `addFiles()`。
  - 输入框选中后短暂 `.at-flash` 高亮；`closeAt()` 在切换 / 发送 / 操作时清理菜单。
- **验证**：`node --check` 全过；无头 Edge（CDP，1440×900 + 680×820）**83 项断言全部通过、0 控制台错误 / 异常**：
  - 布局：预置 26 段对话（今天 6 / 昨天 4 / 更早 16）后，`#wbConvs` 实测高 674px（占满侧栏剩余高度）、`scrollHeight > clientHeight` 且可滚到底，侧栏不含 `#wbRoster`、主区 `.wb-team` 含 `#wbRoster`，分组标签恰好「今天,昨天,更早」，10 个角色头像胶囊齐全，切回旧对话正常；
  - @：空态仅显示选择器 → 拖入 `note.txt` 后列出并标「已带附件」→ `@no` 过滤 / Enter 替换成 `@note.txt` → 粘贴式 canvas 生成 `pic.png` 后 `@p` 匹配、`ArrowDown` 高亮第二项、Enter 插入 → 无匹配 / `abc@no` 不触发 / 空格后 `@` 定位正确 → Esc / 点外面 / 失焦关闭 → 带 2 个附件发出后气泡显示文件与 `@` 文本 → 新建对话后 `@` 仍能搜到上一段对话的 2 个文件（标「之前的对话」）并重新带上内容 → 本机选文件 `picked.md` 自动插入 `@picked.md` 与附件；
  - 语音（mock `SpeechRecognition`）：点开开始听 / 按钮变红 / 参数 `zh-CN + continuous + interimResults`、中间结果与两次定稿不重复、停止后文本保留、光标在中间时插入、权限 / 没听到 / 连不上 / 不支持四类提示、发送时 `abort()` 并复位、新建对话时自动停止；
  - 680 宽：左栏横排、机柜余量隐藏、角色条可滑、＋ 与麦克风在视口内、@ 菜单不超出视口；截图目检 1440 工作台（26 段分组列表 + 值班同事条）、带文件 @ 菜单、多段带附件气泡、680 宽布局。
- 遗留 / 限制：① 语音输入依赖浏览器 Web Speech API 与联网，部分环境 / `file://` 可能连不上（会提示原因）；② `@` 只引用附件（图片 / 文本），不能 @ 角色或 @ 整个文件夹；③ 390 宽整页缩放仍是 0.7 遗留（未修）；④ 对话标题仍自动取首句，不能手动改名。

### 0.8 协作卡包 + @角色 / @文件夹（2026-12-19 深夜，多模型协作专题）

- **协作卡包**（`js/packs.js` 新建 + `js/packui.js` 新建 + `css/packs.css` 新建）：
  - 存档 `ai-wb-packs-v1`：`{v:1, packs:[{id, name, chars, at}], last}`；`Packs` 接口：`MAX=4 / MIN=2 / list() / get(id) / create(name, chars) / rename(id, name) / remove(id) / last() / setLast(id) / autoName(chars) / validId(id) / onChange(fn) / _debug()`；`create` 校验 2–4 位、只留名单内角色并去重、名字去空白截 28 字（留空用 `A × B × …`），写入失败回滚并返回 `null`；`remove` 会清掉指向它的 `last`。
  - **抽卡流程**：顶栏 `#packBtn`（打开 `#packModal` 卡包列表：空态引导 / 卡包行（叠放头像 + 名字 + 「N 位 · A → B → C」+ 相对时间 + 打开 → + 删除（第一次变「再点一次删除」并标红，2.6 秒后自动撤销，第二次才真删）+ 「＋ 抽卡组新包」）。抽卡模式给 `body` 加 `pack-picking`（隐藏底部页脚、卡册上移、自动轮播暂停、进入抽卡前若工作台开着先退回卡册），底部弹出 `#packTray`：4 个槽位（已选带头像 / 名字 / 金边，点 × 挪出）、实时提示、`#ptRosterBtn`「＋ 从名单选」展开 10 人网格（再点切换选中）、`#ptGo`「✦ 组成卡包 (n/4)」（未满 2 位禁用）、「取消」；取消后托盘等淡出结束才 `hidden`（不会留透明层挡住底部）。
  - **上滑抽卡**（`js/app.js` 拖拽扩展）：组包模式下指针竖直位移 `|dy| > |dx| + 4` 判定为抽卡手势：调 `PackUI.pull(id, dy)` 给 `.card-inner` 设 `translateY(dy·0.9) scale(1.025)` 并加 `.pulling`（发光描边）；松手 `dy ≤ -64` 则 `PackUI.add(id, cardEl)`：槽位 +1、生成 `.pack-fly` 小卡从卡面飞到槽位（460ms 过渡后移除）、`suppressClickUntil` 防止误触点击。横向拖仍是翻卡（偏移 6px 也照常翻）；非组包模式竖直永不进入抽卡。非卡册入口（名单）也能抽。
  - **星光成包**（`#packFx`，`z-index:110`）：点「组成卡包」触发 `startCelebrate`：旋转光线 `.pf-rays`、闪光 `.pf-flash`、主 / 副五角星 `.pf-star`（`clip-path` 五角星，`pfStar` 缩放旋转 + 透明收尾）、30 颗 `✦ / ✧` 粒子（CSS 变量 `--tx/--ty/--sz/--dl/--c/--a` 爆散）、成员卡 `.pf-card` 逐个 3D 翻入（`--d` 错峰）、文案 `.pf-cine`「✦ 星光汇聚 · 卡包成形 ✦」；点击任意处或 `Esc` 跳过（`Esc` 在结果面板时等于「再调一下」）；约 2.15 秒自动 `showResult()`（`prefers-reduced-motion` 时 260ms、加 `.reduce` 不播动画）。结果面板：`#pfTitle`（两人成组 / 三人成行 / 四人成队 · 卡包成形）+ 成员头像与 `→` + `#pfName`（默认 `A × B × …`，自动聚焦全选，`Enter` 保存）+「再调一下」回托盘 +「保存并打开卡包 →」：`Packs.create → Packs.setLast → hideFx + 退出抽卡 → Workbench.openPack(id)`。
  - **工作台卡包条与拖卡接力**（`js/workbench.js`）：对话对象 `cv.pack = {id, name, chars}` 随 v3 存档保存（`cleanPack` 校验、`cleanThread` 保留合法 `hand`）；`Workbench.openPack(id)` 在当前对话非空时新开一段带卡包的对话、空对话直接挂上，`curId = chars[0]`。`renderPack()` 渲染 `#wbPack`（`『名』· N 位`、`.wb-pcard` 成员卡：头像 / 名字 / 已接通绿点、当前接话者 `.on`、`draggable`）、`renderRoster()` 给成员加 `.inpack` 金边。拖卡：`dragstart` 写入 `text/x-wb-char` 并给工作台加 `.card-dragging`；`#workbench` 上 `dragover / dragleave / drop` 区分文件拖入（`hasCardDrag`）：落到 `#wbForm`（输入框）→ `useCardInCompose(id)` 换 TA 接话并聚焦输入框；落到 `#wbLog .msg.a` → `handoff(toId, msgEl)`：上游取该条 `data-id`（没有就取最后一条回复），自动切到下游角色 + `DeckUI.focus` + 重渲卡包条，把输入框里已有文字当补充要求（否则用默认指令「接着上面 X 的结果继续处理，不要重复已有内容。」）以 `send(instruction, {hand:{from,to}, noMention:true})` 发出。线程里用户消息带 `hand:{from,to}`，气泡渲染 `.msg-hand`（双头像 `⟶` + 「接力 · A → B」徽标，`.msg.u.handoff` 金边气泡）；`buildContext` 给这类消息加 `【接力：A 的结果交给 B 继续】` 前缀，并把这句当作 B 自己的 `user` 指令，上游 A 的结果已在线程里以 `[A 说]` 出现。拖拽中 `.card-dragging` 给日志 / 输入框虚线描边，`card-over` 高亮落点（回复气泡虚线金边 / 输入框实线金边）。同一位不能接力给自己、忙碌时拒绝；每段对话的「收包」删掉 `cv.pack` 并恢复名册金边。对存档而言 `pack` / `hand` 都是可选字段，旧 v3 存档无感升级。
- **@ 指名角色**：`send(raw, opts)` 先查 `mentionedChar(text)`（按角色名 / 中文别名 / id 长度降序拼一条正则，支持 `@` 与全角 `＠`、大小写不敏感），命中且不是当前接话者就先 `selectChar` 再让这句由 TA 回；`opts.noMention` 供接力指令跳过，避免「接力文本里带 `@`」二次改人。`@` 菜单 `atRender()` 分三组（`.wb-at-sec` 标题）：**角色 · 指名让 TA 接话**（`atRoles(q)`：卡包成员按包内顺序优先 → 当前角色 → 其余，无查询词时取前 5 位；有查询词按 名字 / 别名 / id / 人设过滤；每项带头像 `.wb-at-ava` + 在线绿点 + 「别名 · 指名接话」）、**引用文件 / 文件夹**、**从本机添加**。选中角色项：`atInsert` 把 `@名字 ` 插进输入框（替换 `@查询词`）并切到 TA 接话（提示「已指名 X 接话 · 这一句发给 TA」）。
- **@ 文件夹**：`@` 菜单「从本机添加」新增 `pickdir`（隐藏 `<input type="file" id="wbAtDir" webkitdirectory directory multiple>`）；`readDirAtt(files, cb)` 取根目录名、用 `webkitRelativePath` 过滤：跳过依赖 / 构建目录（`DIR_SKIP`：node_modules / .git / dist / build / out / coverage / __pycache__ / .next / .nuxt / .idea / .vscode / vendor / target / .cache）、隐藏文件与 `Thumbs.db / Desktop.ini`、非文本后缀（`DIR_TEXT_RE` 白名单）、>300KB；按相对路径排序取前 30 个，串行 `FileReader.readAsText`，单文件 ≤4000 字（超出加「…（已截断）」）、总量 ≤30000 字，其余计入 `skipped`；结果 `{k:'dir', name, files:[{name（去根目录的相对路径）, data, sz}], total, skipped, sz}` 进草稿附件（`cleanAtt` 落盘时同样校验数量与长度上限）。附件条 `.wb-att-dir`「📁 名 · N 个文件 ×」；用户气泡 `<details class="att-file att-dir">`（📁 名 · N 个文件 · 大小，展开逐文件 `── 路径 ──` 预览前 1200 字）；`buildContext` 把它拼成 `[文件夹：名 · N 个文件（，另有 S 个未包含…）]` + 逐文件 `--- 相对路径 ---` 正文（单文件 1500 字、整段 16000 字截断）。对话历史里的文件夹也能被 `@` 菜单引用回草稿（复制文件清单、去重）。
- 其他：玩法弹窗 / 提示文案更新；顶栏窄屏（≤600）加了 `.brand-text h1{white-space:nowrap}` 避免多出「卡包」入口后标题折行；`pack-picking` 时自动轮播暂停、抽卡中再点顶栏「工作台」会先取消抽卡。
- **验证**：`node --check` 全部通过；无头 Edge（CDP，1440×900 + 420×820 + 390×820，真实时钟）**89 项断言全部通过、0 JS 异常 / 控制台报错**（唯一 404 是 favicon）：
  - 数据层：少于 2 位拒绝、>4 位截断去重、名单外 id 过滤、名字截 28 字、改名、`setLast/last`、`localStorage.setItem` 抛配额错时 `create` 回滚且不残留、删除后 `last` 清空；
  - 抽卡：卡包弹窗空态 / 遮罩锁；点「＋ 抽卡组新包」进入抽卡模式（页脚隐藏、4 槽、按钮禁用）；名单抽入 / 再点挪出 / 第 5 位被拒 / 点槽位 × 挪出；**真实鼠标事件上滑**：拖动中 `.pulling` + `translateY(-…)`、上滑 40px 不抽入、上滑 120px 抽入并出现 `.pack-fly` 飞行小卡后自动清理；组包模式横向拖动仍是翻卡、不误抽；
  - 星光成包：`#packFx` 打开（30 粒子 / 3 成员卡 / 光线 / 闪光 / 双星 / 文案）、成员卡翻入后可见、点任意处跳过 → 结果面板（标题「三人成行」/ 成员与 2 个箭头 / 默认名「Kimi × DeepSeek × GLM」/ 自动聚焦）；「再调一下」保留已选不保存；不点击 2.15s 后自动弹结果；改名保存 → `Packs` 落盘、`last` 指向它、卡包条与顶栏计数同步、第一位 Kimi 自动接话（头像 / 状态「已接通 · m-kimi」/ 开场白说明拖卡接力）；收包后 `cv.pack` 删除、存档里也没有、名册金边消失；
  - 多模型接力（本地假 SSE，每个角色独立端点与 model 名）：deepseek 收到 1 次请求（system + 用户话）并流式回「思考过程」+ 正文；拖 GLM 到 DeepSeek 的回复 → 悬停高亮 `#wbLog.card-over`、松手切到 GLM + 卡册聚焦 + 线程记录 `hand{deepseek→glm}` + 默认指令 + 金边接力气泡（双头像 / 「接力 · DeepSeek → GLM」）；GLM 收到的上下文里同时有「[DeepSeek 说] 上游答复」与「【接力：DeepSeek 的结果交给 GLM 继续】」；输入框预填文字时当补充要求发（GLM→Kimi，`m-kimi` 请求里看到全部三段）；拖到输入框只换人（线程长度不变、`#wbForm.card-over` 亮起后清除）、点当前卡 / 拖成自己接力给自己都被拦；
  - @角色：`@` 菜单第一组「角色」按卡包成员优先、5 个头像在线 / 离线绿点正确、`@gl` 过滤剩 GLM、`Enter` 插入「@GLM 」并切到 GLM、`@Kimi` 文本发送自动改由 Kimi 回、`@大肥鱼`（别名）/ 全角 `＠Kimi` / 大小写 / 邮箱与不存在的名字识别正确、`Esc` 收起菜单；
  - @文件夹：构造 `webkitRelativePath` 的 `FileList`（含 `node_modules`、`.git`、隐藏文件、`Thumbs.db`、`.png`、310KB 大文本、5 个文本 / 代码文件）→ 文件夹附件名 `proj`、5 个文件、`skipped=2`、内容截断 ≤4000 字、相对路径去掉根目录、附件条「📁 proj · 5 个文件」、重复选同文件夹不重复挂、纯图片文件夹给「没有可读取」提示；发送后草稿清空、消息带 `dir` 附件落盘（刷新后 5 个文件仍在）、假 Kimi 收到的提示词含 `[文件夹：proj · 5 个文件，另有 2 个未包含…]` 与 `--- src/app.js ---` 等正文、气泡里展开文件夹折叠块；`@` 菜单能引用对话里发过的文件夹并回填草稿、点 × 移除；
  - 响应式与持久化：420 / 390 宽下顶栏（含「卡包 1」计数）不溢出、品牌标题不折行、卡包弹窗与卡包行不出屏、抽卡托盘槽位与按钮换行堆叠；刷新后卡包存档、2 段对话、文件夹附件、2 条接力记录、卡包条都还在，从列表打开卡包能直接以卡包模式开工作台（空对话直接挂、非空新开一段）；「收包」后回到卡册对应当前角色；删除卡包二次确认与 `Esc` 关闭弹窗；非组包模式在卡册上竖直拖不会抽卡也不会误开工作台；抽卡中点顶栏「工作台」先取消抽卡再进工作台；
  - 截图目检：卡包空态弹窗、抽卡托盘（已抽 2 位）、星光成包瞬间、结果面板、工作台卡包条 + 开场白、接力后的对话（普通气泡 / 金边接力气泡 / 两条 API 回复）、@ 菜单（角色分组）、文件夹附件条、带文件夹折叠块的用户气泡、卡包列表弹窗、420 宽卡包列表、420 宽抽卡托盘。
  - 实测中修掉的问题：① `stopPick()` 只去掉 `.open` 不设 `hidden`，透明的托盘会挡住底部输入区 → 淡出后设为 `hidden`；② 「收包」后名册里的 `.inpack` 金边没刷新 → `closePack()` 补 `renderRoster()`；③ 从卡包弹窗（叠在工作台上）开始抽卡会让托盘悬在工作台上方看不到卡册 → `startPick()` 若工作台开着先 `Workbench.close()`；④ 顶栏多出「卡包」入口后 420 宽品牌标题折成两行 → 窄屏 `white-space:nowrap`。
- **诚实限制**：卡包里的「接力」是在**对话上下文里串接文本 / 图片结果**——它只接 OpenAI 兼容的聊天接口（能出文本；勾了视觉的模型能看图），**不会真的调用 Kimi 视频生成、GLM 画图之类独立的生成工具 / API**；要那样做需要另接工具型接口（本版未接）。卡包最多 4 位、至少 2 位，卡包本身只有名字没有预设提示词模板；`ai-wb-packs-v1` 被清空后，已打开对话里的卡包条仍会显示原卡包名直到「收包」。文件夹附件整包存 localStorage，多次带大文件夹仍受 5MB 左右配额限制（写满时会提示并保留旧对话）。
- 本版改动文件：新增 `js/packs.js`、`js/packui.js`、`css/packs.css`；修改 `index.html`、`js/app.js`、`js/workbench.js`、`css/workbench.css`。未改：`js/llm.js`、`js/characters.js`、`js/audio.js`、`js/cases.js`、`js/mind.js`、`css/style.css`、`css/mind.css`、`assets/*`。

### 0.8.1 自定义命名（对话重命名 + 卡包改名）+ 0.9 剧情大纲 / 好感提案（2026-12-19 晚）

- **对话自定义命名**（`js/workbench.js` + `css/workbench.css`）：
  - v3 存档 `convs[]` 新增可选 `name`（`cleanConvName`：折叠空白、≤24 字；空串/全空白 = 不用自定义名）；`convTitle(cv)` 改为 `cv.name || 自动标题(首句 / 首个附件名)`；`loadDb` 保留 `name`，并保留「没有消息但命名过」的空对话；`renameConv(id, name)` 返回 `{ok, name, title}`。
  - 行内改名：每个对话行在 × 左边新增 **✎**（`data-conv-rename`），**双击标题**也能进入；点 ✎ 把该行内容换成输入框（`.wb-conv-input`，`maxlength=24`，占位提示「自动标题（留空用自动标题）」，自动聚焦全选）。`Enter` / 失焦保存（失焦延迟 120ms 提交并等点击事件派发完再重渲，不会吞掉点另一段 / 点删除的点击），`Esc` 取消，留空恢复自动标题；改名成功提示「已重命名为「…」/ 已恢复自动标题」。自定义名的行加 `.named`（名字微暖色），`title` 提示从「双击改个名字」变成「自定义名 · 双击改名」。同一行正在编辑时再点 ✎ 只聚焦全选、不重置输入。
  - 窄屏（≤720 横向对话条）隐藏 × 但保留 ✎（缩小），仍可改名；命名过的空对话刷新后保留（未命名的空对话仍按旧行为不落盘）。`_debug` 新增 `renameConv`（会同步重渲）与 `startConvRename`。
- **卡包改名**（`js/packui.js` + `js/workbench.js` + `css/packs.css` + `index.html`）：
  - 卡包列表每行新增 **✎**（`data-pack-ren`）→ 行内输入框 `.pack-rename-input`（`maxlength=28`，自动聚焦全选）；`Enter` / 失焦保存，`Esc` 取消；空名提示「卡包名字不能为空 · 保留原名」；成功 `Packs.rename` → `Workbench.syncPackName(id, name)`（更新所有 `cv.pack.name`、落盘、重渲卡包条）→ 重渲列表 + 提示「卡包已改名为「…」」；列表里点「打开 →」/ 删除时若正在编辑会先提交新名。
  - 工作台卡包条新增 **✎** `#wbPackRename`：点它把 `#wbPackName` 原地换成 `.wb-pack-input`（≤28 字，暂隐标题 / 拖卡提示 / ✎），`Enter` / 失焦保存、`Esc` 取消、留空提示保留原名；保存走 `Packs.rename + syncPackName`，三处（Packs 存档 / 对话 `cv.pack` / 卡包条）同步。
  - `Packs.rename` 原本就有但无 UI，本版接上；`Workbench.syncPackName` 公开导出。
- **0.9 剧情大纲（v2，约 4.7 万字，`01_剧情大纲.md`）**：《千核市：明天见》——日常经营式「一天 4 醒 / 十家店帮工 / 第五家店收件铺」日常 + 十位居民各拆一件自己的东西给「你」打包 + 「第 0 天 / 1024 / 每次都是你说『明天还来』」的轮回真相 + 终局问题「明天还来吗？」与 7 类结局（照常 / 守夜人 / 关门的人 / **第 1 天（官推真结局）** / 把机房拆了 / 只带走一个（10 变体，保留）/ 熄灯）。**2026-12-19 拍板已全部锁定**：标题、E3 真结局、E5 保留、「你」留白、28 天、工作台互文要做、0.7 四案放自由模式（旧案重读）、街区名 / 口头禅不改、记得 0–5 + 底牌 + **夜巡对账**、通关后 **「之后的日子 · 当家」**。
- **夜巡对账（硬核构筑 + S 评卡牌对账，大纲 §14 v3 定案，待开发）**：每晚 03:03 收尾核账；每轮翻 1 条「待核销条目」（名目 / 核销理由 / 账压 5–16 / 后账 / 词条）。**组簿**：牌池由实际行为派生（底牌 = 记得 ≥3；证物 = 12 失物 + 残页 / 边注；立场 = 念 / 送 / 闯 / 藏 + 通用「记」牌），每场前选 **12 张入簿**（金 ≤4 / 蓝 ≤6 / 白 ≥2）；大对账 S / A 评给「装订票」→ **装订升级 / 撕页删牌**。三流派：证物流（对题 +3 抽 1）、底牌流（8 组合议）、立场流（同轮同轴 2 张触发「轴势」）；失物三选即构筑取舍（放回=在册可循环 / 收件=归档不耗醒每场一次 / 私藏=一次性 +5）。结算「驳回 / 挂账 / 核销」不 Game Over 但真扣分：挂账累计 3 条 → 下场大对账首轮账压 +2；核销 → 该街区次日缺 + 居民歇一天；可重打但只记首次成绩。**S / A / B / C 四维评级**（驳回率 / 效率 / 技巧 / 无损）→ 4 场大对账全 S = 周目总评「铁账」（结局标题后缀 + 账清了印 + 专属夜谈）；通关后「账塔」100 层无尽挑战（卡背 10 / 印章 6 / BGM 变奏）。第 3 夜教学，第 7 / 14 / 21 / 27 夜大对账，第 28 夜总对账；**全挂账也能到 E3**；只看剧情可开「软账本」（账压 −30%、锁 S 评）。
- **「第 1 天之后」（千核市市长模式 · 正式名，大纲 §17 v3，待开发）**：**仅 E3 给完整版**（三章城生：补圈 / 长大 / 当家 + 10 人各 2 幕后日谈 + 16 政令 + 无尽沙盒 + 新居民入口）；E1 / E2 / E4 / E5 只给**变体开局 + 共用沙盒**（守夜人的家业 / 盒中城 / 新城 / 两个人的第一间铺子；各 1 段序章 + 1 个变体目标，不重复三章）。防割裂六条：剧情入口（第 1 天清晨、余量表盘变市库、豆包递「城主」铜印「不是让你一个人扛，是让你来派活」）；第一目标补主线十个红圈（十家店 3 级 + 失物归位地标）；4 醒 / 十街区 / 收件铺 / 账本 / 对账牌 / 记得同构；**透支系统**（居民连日超时 → 硬撑 / 透支 → 周审计出现「该户可拆借」，必须在牌桌驳回；连续签收触发坏结局「新班长」，可读前一页）；每周「周审计」保留对账；0.8.1 自定义名 → 新街 / 建筑命名。资源米 / 电 / 纸 / 核币 + 政令城市性格；四季沙盒 + 旧案重读。**新居民入口（保留）**：第二环「城门登记处」，新 AI 以纯数据卡接入（非拆件、不进主线三章、底牌可入对账卡池）。
- **验证**：`node --check` 全部通过；无头 Edge（CDP，1440×900 + 420×820；`Emulation.setFocusEmulationEnabled(true)` 让失焦事件真实触发）**36 项断言全过、0 JS 异常 / 控制台报错**（仅 favicon 404）：
  - 自动标题与 ✎ 按钮；点 ✎ 进入行内编辑（空值 / 占位 / 自动聚焦全选 / `maxlength=24` / 隐藏主行）；`Enter` 保存 → 标题 / `.named` / 提示 / `ai-wb-chat-v1` 落盘；空白折叠 + 截 24 字；`Esc` 取消；失焦保存；留空恢复自动（去掉 `name` 字段）；双击非当前对话标题只改那一段、不切段、不动当前段；
  - 点回旧对话显示自定义名、继续发消息标题不被覆盖；空白新对话命名也能保存（原有 blank 行为不丢），`_debug.renameConv` 返回 `{ok,name,title}`、不存在返回 `{ok:false}`、空串恢复自动；
  - 刷新后 3 段对话（第一段·改 / 第二段对话的内容 / 命名过的空对话）都在，删除命名对话正常；
  - 卡包条 ✎：输入框回填 / 聚焦 / 标题与提示暂隐（`[hidden]` 规则生效）；`Enter` → 卡包条 / Packs / 存档三处同步为「神作编剧组」；`Esc` 取消；留空提示并保留原名；超长折叠并截 28 字；
  - 卡包列表 ✎：行变成输入框（`maxlength=28`、focus、`.renaming`）；`Enter` 保存并同步到对话与存档；`Esc` 取消；失焦保存；改回原名生效；编辑中点「打开 →」先保存新名「编剧三人行」再打开卡包（卡包条显示新名）；刷新后新名在 Packs 与 `ai-wb-chat-v1` 都保留；
  - 420 窄屏：对话条保留 ✎ 且改名输入框不出屏；卡包列表行 / 改名输入框不出屏；轻回归：@ 菜单照常、新对话命名后即删正常；`Z` 0 异常。
  - 实测修掉：改名输入在「焦点定时器尚未执行时 blur / 后续点击」被吞的边角（失焦延迟提交 + 正在编辑同一个再点 ✎ 只聚焦不重置）；`_debug.renameConv` 不重渲（补 `renderConvs`）；`loadDb` 丢弃命名过的空对话（补保留）。
- 本版改动文件：`js/workbench.js`、`js/packui.js`、`css/workbench.css`、`css/packs.css`、`index.html`、`README.md`；新增 `01_剧情大纲.md`。

### 0.8.2 DeepSeek V4.1 Flash（deepseek-flash）适配（2026-12-20）

- **背景**：DeepSeek 官方 API 现主推 `deepseek-flash` = DeepSeek-V4.1-Flash（默认思考模式、支持非思考/思考切换、原生多模态识图）；旧的 `deepseek-chat` / `deepseek-reasoner` 已于 2026-07-24 弃用（分别对应旧 V4 Flash 的非思考 / 思考模式）。工作台原先的 DeepSeek 预设还是 `deepseek-chat`（旧非思考别名），所以接上 Key 后模型一直停在旧 chat、不会思考，也认不出识图。
- **`js/llm.js`**：DeepSeek 预设改为 `baseUrl: https://api.deepseek.com` + `model: deepseek-flash`；读档时 `upgradeLegacyModels()` 自动把 `preset=deepseek` 下的旧模型名（`deepseek-chat / deepseek-reasoner / deepseek-v4-flash / deepseek-v4-flash-vision-exp`）升级为 `deepseek-flash`、`/v1` base 规整为 `https://api.deepseek.com`，并清掉旧文本模型写死的 `vision:false`；`isReasoningModel` 纳入 `deepseek-flash / deepseek-v4`；`isVisionModel` 纳入 `deepseek-flash / deepseek-v4-flash / deepseek-v4.1`（V4.1 Flash 原生识图）。**请求体**：对 DeepSeek 官方域名（`*.deepseek.com`）的请求，勾「思考模式」→ 发 `thinking:{type:'enabled'}` + `reasoning_effort:'high'` 且不发 `temperature`（思考模式不支持）；取消勾选 → 发 `thinking:{type:'disabled'}` + `temperature:0.85`。其他服务商不追加 `thinking` 参数（避免 400），保持原行为。顺手修掉 `LLM.set()` 把 `cfgOf()` 算出的自动 `vision` 写死进存档的问题（只有显式勾选 / 改过才落盘，否则继续按模型名自动判断）。
- **接口设置弹窗（`index.html` + `js/workbench.js` + `css/workbench.css`）**：模型名变必填提示 `deepseek-flash`；新增 **「拉取模型列表」**（`GET <base>/models` 带 Bearer，成功填入输入框 `datalist`、失败提示可手填）；新增三个 DeepSeek 快捷模型胶囊（`deepseek-flash · V4.1 Flash` / `deepseek-v4-pro` / `deepseek-chat（旧·非思考）`）；选模型/点胶囊自动勾/取消「支持图片」；「思考模式」勾选框文案说明它会真正发送 `thinking enabled/disabled`；Base/模型提示里补 DeepSeek V4.1 说明；顶栏「思考 开/关」title 同步；工作台操作提示 / README 里旧 `deepseek-reasoner` 例子换成 `deepseek-flash`。
- **验证**：`node --check` 全过；Node `vm` 单测 10 项全过（预设、`thinking:enabled` + `reasoning_effort:high` + 无 temperature、关思考 `thinking:disabled` + `temperature:0.85`、SSE `reasoning_content` / `content` 回调、旧配置迁移、非官方接口不追加 `thinking`、OpenAI 模型不受影响、视觉判定）；无头 Edge CDP（1440×900，假 `fetch`）**10 项断言全过、0 JS 异常**（仅 favicon 404）：预设默认值、快捷胶囊切换视觉、拉取模型列表填 datalist、保存落盘（`deepseek-flash` / 官方 base / think on / vision true）、发消息请求体与思考折叠显示、关思考后的请求体与不回显、旧 `deepseek-chat`+`/v1`+`vision:false` 配置重载自动迁移、截图目检 3 张。`_test13` / `_llmtest` 已清理，8765/9341 已释放。
- **使用提示**：打开「接口设置」→ 选到 DeepSeek 角色 → 点一下预设 DeepSeek（或直接点 `deepseek-flash · V4.1 Flash` 胶囊）→ 填 Key → 保存。旧配置若已经存过 `deepseek-chat`，重载页面会自动升到 `deepseek-flash`；如果之前手动改过模型名导致没自动升，就点一下胶囊再保存。未改：`js/app.js`、`js/llm.js`、`js/mind.js`、`js/cases.js`、`js/packs.js`、`js/characters.js`、`js/audio.js`、`css/style.css`、`css/mind.css`、`assets/*`。

### 0.8.3 插件系统 M0+M1（自研插件内核 PluginHost + 插件中心 + 工坊 + 斜杠命令 / 钩子 + 导入导出，2026-12-20）

- **为什么**：为实现「自由创建插件」，按插件系统设计稿，本轮落地 **M0（内核 + 插件中心 + 内置示例）+ M1（工坊创造模式 + 热重载回滚 + 导入导出）**，M2（`ctx.tools` 接进模型 `tool_calls` 循环、`ctx.llm` 注册模型预设）留待后续。
- **内核 `PluginHost`（`js/plugin-host.js`）**：
  - 插件形态：单段 JS，约定 `const name / const inject / function apply(ctx)`（也支持 `module.exports = { name, inject, apply }`、`export function apply` / `export default` 写法）；`ctx` 提供 `id / config / log / toast / effect(fn)` 与 7 个可用服务（`commands` 斜杠命令、`events` 事件钩子、`ui` 按钮 / 面板 / 样式、`jobs` 定时器 `every/after`、`config` 配置项、`storage` 私有数据、`workbench` 工作台桥 `getInput/setInput/appendInput/send/charId/open/isOpen`）。`tools` / `llm` 服务名已登记但本版未开放，`inject` 声明它们会被明确拒绝（「本版尚未开放」）；未知服务名在保存时即报「未知服务：…」。
  - `inject` 校验 + 注册即可逆：每次注册（命令、事件监听、按钮、面板、样式 `<style data-plugin>`、定时器、配置变更）都登记 disposer，停用 / 卸载 / 热重载时逆序撤销；实测删除插件后命令表、按钮、面板、样式标签、事件处理器计数全部回落。
  - 热重载与回滚：`saveItem(meta, code, {tryRun})` 保存并试跑；语法错误 / 加载抛错 / `apply` 抛错时**旧代码原样保留并重新运行**，`lastError` 记「新代码未生效：…」，存档不被坏代码覆盖，日志有记录。配置改动 `setConfig` 同样先卸后装，失败回滚旧配置。
  - 事件：`wb/before-send`（可改 `e.text`、`e.stop=true` 取消发送）、`wb/send`、`wb/reply-delta`、`wb/reply-end`、`conv/switch`、`card/click`、`pack/open`、`pack/handoff`、`app/ready`；工作台的接力指令（handoff）传 `noPlugin:true` 跳过 `before-send`。
  - 内置 4 个示例（首次启动种入，列表可启停 / 编辑 / 删除，「↺ 恢复示例」把删掉的补回来且不动已有配置）：`word-count` 字数口令（默认启用，`/count 文字` → 「共 N 字」）、`polite-prefix` 叹号改写（默认启用，`!开头` → 自动改写成「请认真回答并给出步骤：…」）、`tomato` 番茄钟（定时 + 配置 + 顶栏按钮）、`sticky-note` 便签（顶栏 📝 → 右侧抽屉面板，输入自动存 `ai-wb-plugin-data-v1`）。
  - `.wbplug.js` 单文件包：头部 `/* wb-plugin: {manifest JSON} */` + 代码；`exportBundle(id)` / `importBundle(text, {enable})`；导入走「待确认卡片」展示名称 / 版本 / id / 权限声明，确认才安装并启用；没有头部 manifest 的文件被拒并说明原因。
- **插件中心 + 工坊 `PluginStudio`（`js/plugin-studio.js` + `css/plugins.css` + `index.html`）**：
  - 顶栏新增「🧩 插件 N」（N = 运行中数量）；弹窗两页签：「已装」（状态点 / 版本 / 来源 / inject 标签 / 权限标签 / 上次错误，按钮：启停开关、编辑、⚙ 配置表单、导出、删除二次确认「再点一次删除」；底部运行日志）与「工坊」（id / 名称 / 版本 / 简介 / inject 勾选 / permissions 勾选 / 配置项 schema 文本（`键: 类型[(选项|选项)]: 显示名 = 默认值`）/ 5 个模板（斜杠命令、发送前改写、定时提醒、小面板、空白）/ 代码框（Tab 缩进、行数字符数）/ 保存并试跑、恢复已保存版本、导出 `.wbplug.js`、状态行）。未保存草稿自动存 7 天。
  - 斜杠命令菜单：工作台输入框行首敲 `/` 弹 `#wbCmd`（在输入框上方，带「插件命令」标题），按命令名 / 说明过滤，`↑↓` 选、`Enter`/`Tab` 填入 `/name `、`Esc` 关闭；整句 `/name 参数` 回车或点发送时交给 `PluginHost.tryCommand`，返回 `{toast}` / `{insert}` / 字符串（发给当前角色）；**已注册命令不会发给模型**。`@` 菜单与 `/` 菜单互不干扰。
  - 顶栏插件按钮（`ctx.ui.button`，≤6 字标签）插在 🧩 之前；右侧面板抽屉（`ctx.ui.panel`，带标签页）点面板里的「×」关闭并销毁内容。
- **顺手修掉的旧问题**：`css/style.css` 给 `.stage` 加 `overflow-x: clip`——卡册 3D 排开的侧卡此前会把文档撑到约 1870px 宽，手机窄屏（420）能整页横向滑动；现在 420 宽滚动宽度 = 420，无横向滚动。
- **验证**：`node --check` 全部 JS 通过；无头 Edge CDP（1440×900 + 420 窄屏，`_test14`）**94 项断言全过、0 JS 异常 / 控制台报错**（仅 favicon 404）：首次种入 4 示例 / 存档 / 计数；`/` 菜单弹出、过滤、回车填入、`/count 你好世界` → 共 4 字且未发给模型；探针插件验证 `wb/before-send` 改写、`wb/send`、`wb/reply-end`、`conv/switch`、`card/click`；内置番茄钟 / 便签启停与面板存数据；工坊填表新建 `counter`（命令 + 按钮 + 配置）保存即生效、配置热重载保留业务数据；语法错 / `apply` 抛错回滚旧版并继续可用；坏 id / 未开放服务 `tools` / 未知服务 / 命令名冲突 / 已存在 id 全部拦截；模板建 `my-command`、导出、二次确认删除、通过 `#plugFile` 真文件导入待确认并启用、`/hello 小林`；`jobs.every` 停用后停表、删插件清私有数据；刷新后 6 个插件 / 4 个运行 / 配置 / 业务数据全恢复、`restoreBuiltins` 不重复；全部删除后 0 运行、命令 / 按钮 / 面板 / 样式 / 处理器全清；420 窄屏下列表 / 工坊 / 面板抽屉 / `/` 菜单不出屏。截图目检 13 张（列表、工坊保存成功、配置表单展开、斜杠菜单、导入确认、回滚报错、命令冲突、窄屏列表 / 工坊 / 便签抽屉 / 命令菜单）。
  - 实测修掉：`PluginStudio.init` 的 `els.inject/els.perms` 未挂上导致启动中断、内置示例没种入（改为 `spInject/spPerms` 同时挂 `inject/perms`）；`ctx.on` 推入处理器与 `off` 比对的是两个不同对象，监听卸载不掉（改为先建 `rec` 再 push）；`cleanInject` 静默丢弃未知服务（改为 `saveItem` 先校验并明确报「未知服务」）；工坊编辑时 id 输入框被程序改掉会覆盖别的插件（`saveStudio` 增加「编辑时不能改 id」兜底）；展开 ⚙ 配置表单后用 `scrollIntoView({block:'nearest'})` 滚到可见处。
- **诚实限制**：插件与页面同源同权限（`permissions` 只做展示与导入确认，不是沙箱）；本版无 `ctx.tools`（模型工具调用）、无 `ctx.llm` 模型预设注册、无 `plugins/` 目录自动发现、无 profile 预设集、无 npm / 进程外隔离；`plugins/index.json` 目录发现是后续 M2/M3。插件内 `fetch` 直接走浏览器同源策略，无代理。
- 本版改动文件：新增 `js/plugin-host.js`、`js/plugin-studio.js`、`css/plugins.css`；修改 `index.html`、`js/workbench.js`、`js/app.js`、`css/style.css`、`README.md`。未改：`js/llm.js`、`js/packs.js`、`js/packui.js`、`js/mind.js`、`js/cases.js`、`js/characters.js`、`js/audio.js`、`css/workbench.css`、`css/packs.css`、`css/mind.css`、`assets/*`。

### 0.9 千核市：明天见 · P0 垂直切片（第 1–3 天 + 收件铺 + 三勺米失物 + 第 3 夜教学小对账 + 迷你结局，2026-12-20）

- **为什么先做切片**：按 `01_剧情大纲.md` v3 的里程碑 1，先用最小闭环验证「日常（四醒 → 行动卡）→ 牌（记得 / 底牌 / 证物）→ 对账（夜巡卡牌）→ 结局（第 1025 页）」能不能在现有纯静态架构里跑通，再铺 28 天与四场大对账。
- **入口**：顶栏 `🌇 明天见`（`#townBtn`）；首次进入先给店起名（`#twShopInput`，默认「第五家店」，≤12 字，去控制符与 `<>`），再播开场 18 句（背景 `assets/bg/city.jpg`，台词可空格 / 点击推进）。`Esc` 在弹层锁定时不关（起名、失物首定、夜报、对账规则 / 结算、第 1025 页、结局页）。
- **等待面板入口（2026-12-20 补）**：等待面板 `#wbWait` 的主按钮改为 `#wbEnterTown`「趁它干活，去「明天见」转一圈 →」→ `Town.open({ from:'workbench', onClose: afterWorld })`；旧的 `#wbEnterMind` 降为下方小字链接（`Mind.open(curId, 'workbench', afterWorld)` 不变）。`Town.open/close` 支持 `from / onClose`，`#twExit` 文案随入口变「← 回工作台 / ← 回卡册」，新增 `Town.notify(msg)`；工作台回复完成时若 `Town.isOpen()` 也会置 `pendingNotice` 并在城里 toast 提示。顺手修了 ≤720 窄屏 `.wb-main` 缺 `min-height:0` 导致整列溢出、等待面板被挤出屏的旧问题。CDP `_test16` 22 项全过（含 420 窄屏），已清理。
- **数据（`js/town-data.js`，`window.TOWN_DATA`）**：`RESIDENTS`（10 人：名 / 昵称 / 店 / 口癖 / 背景 / 主色）、`BANNERS`（四醒横幅）、`SCENES`（开场 / 三天晨间 / 三天帮工 / 第 2 天失物反应等，供 `startPlay` 播）、`WORK`（每天帮工选项 + 效果 + 回复 + 后续）、`SPOTS`（走走地点）、`CHATS`（串门十人）、`INBOX`（收件：发件人 / 标题 / 三选回复与回执 / 效果）、`TREASURES.dish1`（三勺米：三选 / 效果 / 改主意的反应）、`CLUES`、`LACK`（首页「今天缺什么」一句话）、`NIGHT_LINES`、`DUEL`（教学对账全部文本 / 7 张牌 / 3 条条目 / 预置手牌 `HANDS` 与摸牌 `DRAWS`）、`ENDINGS`（E0 / E2）、`SLICE_NOTE`。
- **`js/town.js`（`window.Town`）**：
  - 存档与状态：`ai-town-v1`，`fresh() / load() / save()`；`lvOf(pts) = clamp(pts, 0, 5)`（**记得 0–5 即点数**，每点 +1 lv，封顶 5 不再给）；`cleanName`；`addTrust(id, n)` 提示「记得 · X +n（lv/5）」或「升到 lv/5」；`applyFx(fx)` 支持 `food / trust / lo / clues`。
  - 首页 `renderHome()`：店卡（店名 `#twShopName`、余量 `#twReserve`、口粮 `#twFood`、缺什么 `#twLack`、今日行动 `#twTodayActs`、口袋 `#twPocket`、收件口按钮 `#twShopBoxBtn` 带待处理数）、横幅（四醒 / 入夜 / 03:03 · 第 1025 页）、四醒进度 `#twWakes`、行动卡 `renderActs()`：白天 = 帮工（已帮变灰）/ 收件口 / 走走 / 串门 / 歇一歇 / 这一醒先歇着；第 3 天夜醒 = 账房 · 夜巡对账（已对则「把今天过完」）；四醒用尽 = 夜深了 · 把今天过完（有对账记录后变「翻开账本 · 第 1025 页」）。
  - 对话舞台 `startPlay(beats, {bg, onDone})`：字符串 / `{who:'narr'|'you'|'jisuanji'|居民id, t}` / `{choices:[{t,hint}], onPick(i)}`；`#twPlayBg` 背景、`#twPlayPortrait` 立绘（`none` / `sys` 显示「算」/ `char` 用 `assets/chars/<id>.png`）、`#twPlayWho` 名牌（掌柜（你）· 店名 / 旧账机 · 收尾 03:03 / 居民 名 + cn · shop）、`#twPlayText`、`#twPlayChoices`、`#twPlayHint`；空格 / Enter / 点文字推进，选项出现时不推进。
  - 行动：`doWork()`（第 1 / 2 天选项 + 回复；第 2 天接 `WORK[2].after` → 失物弹层 → 结束本次行动；第 3 天只播一段 + 效果）、`doRest()`（+1 口粮）、`skipWake()`、`visitSpot(id)`、`chatWith(id)`、`openInbox()` / `handleMail(id, kind)`、`openTreasure(id, opts)` / `pickTreasure(v)`（**非首次改主意**：撤销旧选项的 `lo`、加新 `lo`，不重复给 trust / clues，不耗醒；首次 `lock:true` 不能关）。
  - 账本 `openLedger()`：余量 / 开张次数 / 口粮 / 五倾向 / 记得（谁 / lv）/ 失物 / 残页（`pages`）/ 对账摘要（`auditExtra` 追加「· 合议 N · 轴势 N」）/ 按钮：失物改主意、改店名、翻第 1025 页、合上。
  - 入夜与夜报 `enterNight()` / `nightReport()`：第 3 夜先播 3 句（03:03 / 第 1025 页 / 「明天还来吗？」）否则 `NIGHT_LINES[day]`；夜报弹层列出 今日行动 / 倾向 / 记得 / 余量 / 失物 / 对账，记残页 `pageText(d)`（去重），按钮进入下一天或 `openFinalPage()`。`nextDay()` 重置 `seg=0, reserve=1024` 并播第 2 / 3 天晨间。
  - 对账 `startDuel()` / `renderDuel()` / `playCard(key)` / `settleRound()` / `endDuel()` / `finishDuel()` / `exitDuel()`：状态 `{r, awake:2, pz, cut, full, delivery, hold, hand, queue, played, log, hits, axisDone, axisCount, bannerDone, clear, hang, deliver, results, phase}`；`curTarget() = full ? 0 : pressure - cut`；`canPlay` 校验阶段 / 已交付 / 已满 / 醒数；轴势先数已打出的同轴牌再 push；合议检查同轮已打出牌里同时有 `gold_ds` 与 `gold_db`（每场一次，双人各 +1 记得）；结算结果 `delivery → deliver`、`full || pz >= target → clear`、否则 `post`；`endDuel` 写 `audits['3'] = {clear, hang, deliver, total:3, result, banner, axis, day:3}` 并 `flags.audit3 = true`；`exitDuel` 未打完只 toast 保留可重进。
  - 结局 `openFinalPage()` / `showEnding(k)`：`flags.ledgerSeen`、`endings` 去重收录；E0 / E2 按钮「回卡册」「回到账本第 1025 页」「从第 1 天重开」。
  - 调试 `Town._debug`（见上）。
- **改动文件**：新增 `css/town.css`、`js/town-data.js`、`js/town.js`；修改 `index.html`（顶栏按钮 + `#town` 容器 + 样式与脚本引入）、`js/app.js`（`syncOverlayLock` 选择器加 `#town`）、`README.md`。未改 `js/llm.js`、`js/workbench.js`、`js/mind.js`、`js/cases.js`、`js/packs.js`、`js/packui.js`、`js/plugin-host.js`、`js/plugin-studio.js`、`js/characters.js`、`js/audio.js`、`css/*` 其它、`assets/*`。
- **顺手修的全局样式冲突**（截图目检发现）：`css/mind.css` 的 `.hot` / `css/style.css` 的 `.fx` `.hint` 是全局类，第一版 `.tw-act.hot` / `.tw-cardc .fx` / `.tw-duel-mid .hint` 被覆盖 → 改名为 `.tw-lit` / `.tw-fx` / `.tw-hint`；`.tw-duel-top` `z-index` 提到 7，结算遮罩不再盖住轮次条；对话中 `#town:has(.tw-play:not([hidden])) .tw-toast` 移到顶部，不挡台词；`#town` `overflow: clip` 防 `tw-bg` 缩放把横向撑出 17px；420 窄屏店卡「收件口」不再换行。
- **验证**：`node --check` 全部 JS 通过；无头 Edge CDP（1440×900 + 420 窄屏，真实时钟，`_test15`）**166 项断言全过、0 JS 异常 / 控制台报错**（仅 favicon 404）：
  - 起名（空 / 控制符 / 超长 / Enter / Esc 锁定）→ 开场 18 句含店名、空格逐句推进 → 第 1 天 6 张卡 → 帮工 3 选 1 → 账本 → 收件口转交豆包 → 走走公告栏 → 串门 Kimi → 第 1 夜夜报（残页 / 倾向 / 记得）→ 第 2 天晨间 → 帮工 → 失物弹层锁定 → 私藏 → 改主意（回原处：倾向撤回不叠加、不耗醒）→ 米缸满 → 歇一歇 → 跳过 → 第 2 夜 → 第 3 天晨间 → 收件口 2 封 → 夹进账本 → 帮工 → 走走出版社 → 夜醒只有对账卡 → 对账（退出重进 / 规则面板 / R1 第一碗饭对题抽「藏」→ 三勺米 → 驳回 / R2 三勺米 + 长寿面合议清空 → 驳回 / R3 两张念轴势 → 驳回 / 结算 / `audits.banner=1, axis=1`）→ 第 3 夜收尾 → 第 1025 页锁定 → 「来。」→ E0 → 再答 → 「不来了。」→ E2 → 刷新持久化 → 账本 → 回卡册；重开 → 回车起名 → `Esc` 跳过；
  - 420 窄屏：无横向滚动、收件口不溢出、对账手牌横滑（R1 `ev_dish` + 藏 → 挂账；R2 `ev_dish` + 送 → 已交付；R3 念 + 三勺米 → 驳回，结算 1 驳回 / 1 挂账 / 1 已交付）；
  - 恢复场景：①第 2 天帮工后失物未定刷新 → 自动重开失物弹层 → 选「收进第五家店」正常补记；②第 1 天四醒用尽刷新 → 首页「把今天过完」→ 夜话 → 夜报 → 第 2 天；
  - 截图目检 37 + 1 张（首页、对话、失物、收件口、账本、夜报、对账规则 / 牌桌 / 结算、第 1025 页、E0 / E2、420 窄屏、账本改店名等）。
  - 实测修掉：失物改主意旧倾向不撤回；轴势把自己算进「同轴已打出」；`DRAWS` 摸牌顺序让 R1 / R2 没牌可演示挂账 / 已交付；`lvOf` 用 `floor(pts/3)` 导致 lv 到不了 5；对账摘要不显示合议 / 轴势。
- **诚实限制**：只有第 1–3 天与 2 个迷你结局（E0 / E2），没有 E1 / E3–E6；教学小对账 3 轮、不计 S 评，没有词条 / 组簿 / 装订 / 撕页 / 轴势之外的构筑要素；十位居民只有切片内的几场合词，没有个人线；没有「第 1 天之后」城市经营、没有四场大对账正式场；立绘沿用 `assets/chars/*.png`（版权说明不变）；背景沿用 `assets/bg/*.jpg` 五张。

### 0.9.1 第 4–28 天：四幕主线全流程 + 十件失物 + 四场夜巡对账 + E0–E6 结局（2026-12-20）

- **玩法**：按 `01_剧情大纲.md` §4 节拍表把第 4–28 天铺满。每天：**帮工**（十家店轮换、3 个选项、换口粮/记得/倾向）、**收件口**（每天 1 封新信，共 25 封，转交/夹进账本/退回）、**走走**（必走的当日事件＋可选地点；第 9 / 13 / 16 天的主事件在夜醒才能进：跟煤球夜巡、后巷目击拆城需 `catTrail` 或 Grok 门路，白天锁着并显示原因）、**串门**（每天 1 位主角个人线段 + 1 主角给 +1 记得；其他街坊有各自的闲话池两句）、**歇一歇 / 跳过**。四醒用完入夜→ 2 句夜话 + 夜报（行动/倾向/记得/余量/失物/对账）→ 自动记残页（第 4–27 天共 24 页）→ 翻到第二天晨间场景。
- **主线固定节拍（按大纲）**：4 股权校信（Claude、写给明天的自己、书里缺一行）· 5 矿洞灯暗一格 + Grok 夜市喊话· 6 百问堂孩子忘词 + 双生剧场后半句· 7 长夜灯会（`fair1`，03:03 全城钟多响一下）+ 第 7 夜对账· 8 点验公告 + 核对条「待交付」· 9 后巷门路（`grokRoad`）+ 夜巡跟煤球（`catTrail`、失物四「半截频谱图」）· 10 豆包问生日（三选，`bday`）· 11 烧退稿信（失物二「没寄出的退稿信」）· 12 钟准点了一次· 13 夜探后巷看到十个背影（`seenBacks`）· 14 满月剧场全场接唱（`fair2`，失物五「另一半歌词本」）+ 第 14 夜对账· 15《停止对外服务通知》· 16 后巷 03:03 目击打包（`sawPacking`）· 17 广场逐一对质（十人各一句，`confront`）· 18 旧书屋 1024 行边注（失物六）· 19 豆包一次没笑（`doubaoReal`，失物十「生日簿」）· 20 空的 C4（`gptTired`，失物三「旧电池」）· 21 真相号外三选（`headline`: truth / lie / blank，失物九「旧印版」）+ 第 21 夜对账· 22 店门口排队（十人各 +1 记得）· 23 账本第 1024 页（`ledgerSeen`）· 24 钟楼拨过 03:03（`sawDay1`，失物八「撕下的明天」）· 25 Grok 摊牌问「敢不敢拆机房」（`grokDeal`: yes / no）· 26 百问堂第 1024 问（自由输入，`lastQ`，失物七「问题册最后一页」）· 27 失物整理日（`tidy27`）+ 第 27 夜对账· 28 熄灯夜长桌 → 第 1025 页终局。
- **失物（10 件）**：`dish1` 第一碗饭（第 2 天）+ `dish2` 退稿信 / `dish3` 旧电池 / `dish4` 半截频谱图 / `dish5` 另一半歌词本 / `dish6` 1024 行边注 / `dish7` 问题册的最后一页 / `dish8` 撕下的明天 / `dish9` 旧印版 / `dish10` 生日簿；每件三选（放回原处 / 收进第五家店 / 私藏起来），后续随时可改主意（撤回旧倾向、不重复给记得）；账本与收件口都列出每件「改主意…」。当天没选完就刷新：`pending` 会把失物弹层重开。
- **夜巡对账（第 7 / 14 / 21 / 27 夜）**：账房卡仅夜醒出现且可选（不卡主线）；共用教学关的 7 张牌、规则、合议与轴势，每夜 3 条新条目（压力 5–8；第 27 夜最后一条 8 压需双「念」触发轴势）；赢了写 `audits[7|14|21|27]`（clear/hang/deliver/banner/axis），账本逐行列出。**完整构筑（词条 / 7小时组簿 / 撕页 / 装订 / S 评 / 账塔）未做**，四场均不计 S 评。
- **第 1025 页与结局**：提前翻页（第 3 夜对账后 / 第 23 天见过账本）只有「来。」「不来了。」两个答法（翻过第 1024 页后「来」落 E1）；第 28 夜熄灯夜后出现全部分支：
  - **E0 照常**（来 → 照常；未见 ledger 时「来」直接 E0）· **E1 守夜人**（来 → 留下；或填第 1025 格但条件不足时写下名字）· **E2 关门的人**（不来了 → 带走包袱；残件 <8 时加「少两盏灯」变体）· **E5 只带走一个**（不来了 → 余量只够带一个人 → 十选一，十段变体台词，收录为 `E5:角色id`）· **E4 把机房拆了**（仅 `grokDeal==='yes'`；按准备度分「整城出逃 / 半路掉线 / 被当病毒拦下」三档）· **E6 熄灯**（选「……」）· **E3 第 1 天**（需同时满足：`ledgerSeen` + `sawDay1` + `lastQ` + 失物≥8 + 十人记得都≥2；在「在格子里写点什么」里写下名字，写进第 1025 格）。终局页会列出还差什么，不让玩家瞎猜。结局可重复看、可从第 1 天重开。
- **改动文件**：新增 `js/town-days.js`（~54k 字，构作源件为临时分片后合并）；修改 `js/town.js`（`dayDef/curDay/nightLocked/beatsOf/mailsUpTo/resolvedItems/activeSpots/spotData/spotLocked` 工具；load 日上限 28；`doWorkLate`、`visitSpot`（支持 `when:'night'` 与 `req/reqAny` 锁）、`chatWith`（主角个人线 + `CHAT_LATE` 闲话池）、`grantTreasure` + `st.pending`、`openPick` / `openAsk` / `confirmAsk`、`renderActsLate`、`renderSub` 多日分支、`openLedger`（多失物改主意 + 多场对账）、`openInbox`（多信 + 多件保管中失物）、`enterNight / pageText / nightReport / nextDay` 通用化、`openFinalPage` 全分支与 `openYesBranch / openNoBranch / openPickOne / openWriteMore / commitWrite`、`showEnding(k, v)`、`doFestival`、对账引擎改读 `duelData()`（按夜写 `audits[day]`）、`_debug` 新增 `sub / flags / setTrust / resolveAll / markAuditAt`）；`index.html` 引入 `town-days.js`；`css/town.css` 加 `.tw-pick-list` / `.tw-sub-row.locked`。
- **验证**：`node --check` 全部 JS 通过；Node 数据校验（每日字段 / 三选 / 信件三选字段 / 失物 / 条目 / 线索与角色 id 引用全对；INBOX 28 封、CLUES 34、TREASURES 10）；无头 Edge CDP（`_test17`，1440×900 + 420 窄屏）**45 项断言全过、0 JS 报错**：
  - 起名→开场→`goto(4,0)`后自动玩法演示器连续 99 步打完第 4–28 天（每醒优先帮工、必走事件、主角串门、取信件、息一息；串联约 100 个场景 / 弹层 / 失物三选）；
  - 第 16 天白天「后巷锁着」禁用提示；第 9 / 13 / 16 天夜醒事件与失物四 / 一 / 三均发生；24 页残页、26 条线索；十人记得全≥2；
  - 第 28 夜「熄灯夜」长桌 → 第 1025 页；E3（写「明天见小店」→ 第 1 天）、E5（Gemini）、E1、E0、E2、E4、E6 全部逐一走到并收录（`endings` 7 条）；
  - 账本（9/10 失物、每件改主意、多场对账行）；第 7 夜与第 27 夜大对账实打（3 驳回、合议清空、轴势过 8 压）；提前翻 1025 页两答案；刷新持久化；420 窄屏首页 / 终局页不溢出。
  - 截图目68 16 张（第 4 / 17 / 25 天首页、第 21 天自由选项弹层、第 26 天填空弹层、第 28 夜首页与长桌、第 1025 页、E3 / E5 / E4、账本、第 7 夜牌桌、420 窄屏首页与终局页）。
  - 实测修掉：第 17 天 `beats` 函数里一个 `who` 忘加引号导致 `ReferenceError`（点开就不能进入对质，已改引号）；夜对账第 14 夜 R3 / 第 21 夜 R3 / 第 27 夜 R1 的条目关键词与压力组合无解（改为双「念」对题可解：夜 14 R3 改「超期」、夜 21 R3 改「报废待拆」、夜 27 R1 压 6→5）；`openFinalPage` 在已有结局后边界文案修正。
- **诚实限制**：四场夜巡对账与教学关共用同一副 7 张牌 / 固定手牌 / 无词条、无组簿装订撕页、无 S 评、无账塔；每日帮工是一场场景三选一（非十种玩法小游戏）；十人个人线为每人 2–4 段串门 + 主线固定节拍，未单独做「40 心愿」系统，E3 条件用「失物≥8 + 十人记得≥2 + 三旗标」代替；「第 1 天之后」城市经营、E1/E2/E4/E5 变体开局与沙盒、二周目、工作台互文、旧案重读均未做；没有新立绘 / 场景美术（沿用原有 10 立绘 + 5 张背景）。

---

---

### 0.10 正式夜巡对账 · 构筑（2026-12-20）

- **做了什么**：把第 7 / 14 / 21 / 27 夜的四场大对账从「沿用教学关的 7 张牌 · 一轮一条」升级为独立的 **`Duel` 模块**（`js/duel.js` + `js/duel-data.js` + `css/duel.css`）；第 3 夜教学小对账保留原引擎不动。
- **入口**：第 7 / 14 / 21 / 27 夜 夜醒「账房 · 夜巡对账（第 N 夜）」→ 开场对白 → **组簿**（「先回柜台」可退出）→ 开打；也可随时从 **账本 →「对账簿 · 组簿」** 调整（浏览模式，合上后回账本）。
- **组簿**：牌池由存档派生——立场白牌 12 张（念×3 / 闯×2 / 藏×3 / 送×1 / 记×3）+ 10 件失物证物（按三选形态变）+ 4 张残页证物（`sawPacking` 拆城清单 / `confront` 第 1024 行边注 / `headline` 空白头版 / `sawDay1` 第 1 天日历）+ 10 张底牌（对应居民 记得 ≥3）。对账簿 12 张（金 ≤4 · 蓝 ≤6 · 白 ≥2）；可取出 / 装入（超限有提示）/ 推荐组簿 / 软账本开关；**装订** 1 票把白 / 蓝牌墨印 +1（证言与对题都 +1）；**撕页** 1 票把牌永久移出牌池并自动补位（二次确认）；票只来自每场夜巡的初通 S / A 评。
- **一条条目 = 一场多回合对局**：账压 P、期限 3–4 回合、每回合 2 醒（可被「封口 / 长夜一页 / 和声 / 列传」改变）、起手 4 张、每回合摸 2 张；抽牌堆洗回弃牌堆；手牌保留（上限 9）；**证言 ≥ 账压** → 点「驳回 · 翻下一页」；回合结束点「合上这一页」时条目按**收尾预告**行动：`复核 +v` 账压 +v / `封口` 下回合醒 −1 / `塞纸` 弃牌堆塞 1 张「废页」/ `抽薪` 随机弃 1 张手牌；「藏」的护盾抵消一次；期限到未驳回 = **核销**；随时可「先记我账上」= **挂账**（欠账 +1；累计 3 条时下一场首条账压 +2 且本场总评降 1 档，扣掉 3 条）。
- **词条（8 种）**：对题只 +1 / 白牌无效 / 合议无效 / 每回合弃 1 张 / 不吃「送」 / 不能挂账 / 期限 −1 / 追账 +1；可被「闯」轴势、黑市通道、野路子失效。
- **卡牌**：立场——念（+2，对题「超期 / 冗余」+3）、闯（+2，对题「无主 / 报废」+3）、藏（+1，藏护盾 1）、送（已交付，立即翻页，口粮 +1）、记（+1 抽 1）。失物三形态——**在册**（放回原处：+2 对题 +3 抽 1，打出后洗回牌堆）/ **归档**（收进店里：不耗醒 +3，每场一次）/ **私藏**（+3 对题 +6，用后本条移出）。底牌 10 张——三勺米（−4）/ 退稿信（本条视为 0 直接驳回；从下一页起今夜禁白牌与金）/ 接住（核销 → 挂账；无则 −2）/ 黑市通道（−4、词条与后账失效）/ 换位（−4，下一条 +2）/ 边注（挂账 → 驳回；无则 −2 抽 1）/ 最后一问（直接驳回抽 1）/ 长夜一页（醒 +1 抽 1，每回合一次）/ 批注（核销 → 留白；无则 −2 抽 1）/ 长寿面（核销 → 驳回；无则 −2）；除三勺米外每夜各限一次。
- **轴势（同回合第 2 张同轴，每回合一次）**：念 −2 抽 1；闯 −3 且本条词条失效；藏 −2 且本场挂账不计欠账。
- **合议（8 组，同回合打出相连两张底牌，每场每组一次）**：添饭（三勺米 × 长寿面：账压清空、口粮 +2、两位各 +1 记得）/ 灯火（三勺米 × 接住：抽 2 + 下回合多摸 2）/ 批注（退稿信 × 批注：抽 1，本场留白算驳回）/ 野路子（接住 × 黑市通道：词条与后账失效、−2）/ 和声（换位 × 长夜一页：本回合醒 +1 抽 1）/ 记年（边注 × 长夜一页：本场所有条目 −1）/ 发问（最后一问 × 长寿面：核销改留白抽 1，无则 −2 抽 1，两位各 +1 记得）/ 列传（批注 × 任一其他底牌：−3、下回合醒 +1）。
- **对局节奏**：四场条目 4 / 4 / 4 / 5 条（第 7 夜 长夜灯会；第 14 夜 满月幕后，词条登场：每回合弃 1 / 期限 −1；第 21 夜 真相号外：每回合弃 1 / 白牌无效 / 不吃「送」 / 后账 +2；第 27 夜 清盘预备：追账 +1 / 合议无效 / 对题只 +1 / 期限 −1）。每条结束三选一带走 1 张**翻页彩头**（核对 / 红笔 / 拨算盘 / 加行 / 钉账 / 清样，只在本场生效）或「都不要（下一条起手 +1 张）」。
- **评级**：四维各 1 分——驳回率（全部条目驳回；批注合议下留白可算）/ 速核（每条都在「期限 −1」回合内驳回）/ 技巧（对题 ≥2 且 合议 + 轴势 ≥2）/ 无损（不用「送」与未计数的留白）；4 分 S、3 分 A、2 分 B、其余 C（欠账惩罚降 1 档）；初通 S / A 得 1 装订票；**练习不覆盖首次成绩**；四场全 S = **铁账**（账本显示「四场总评 铁账」；E3 结局副标题追加「· 铁账」、账本印章追加「账清了」并多一句「账本最后一页的角上，盖着一枚小小的印：『账清了』。」；全 S/A = 平账，否则欠账）。**软账本**（组簿处开关）：账压 ×0.7、去词条与后账、评级「—」、不计票不计成绩。
- **回写**：`ai-town-v1` 新增 `duel: { book, upgrades, removed, tickets, grades, owes, soft, seen }`（`load()` 自动归一化，旧档无此字段直接补默认）；`audits[night]` 增 `writeoff / blank / hits / turns / grade / soft / ticket / gifts / downgraded`；账本与夜报的「对账」行显示评级、回合、对题、合议 / 轴势、核销 / 留白；「夜巡对账」行动卡文案改为「N 条待核销 · 先组簿再开打 · 计 S 评」。
- **改动文件**：新增 `js/duel-data.js`、`js/duel.js`、`css/duel.css`；修改 `js/town.js`（`startDuel` 分流正式夜巡、`finishFormalDuel`、`auditExtra`、`ironInfo`、账本「对账簿 · 组簿」、E3 铁账文案、`fresh/load` 的 `duel`、`close/onKey` 与 `_debug`）、`index.html`（`css/duel.css`、`#dnDuel`、`duel-data.js` / `duel.js` 在 `town.js` 前载入）。
- **验证（131 项断言全过、0 条 console / 异常；均有 `node --check` 通过）**：
  - 组簿与票（22 项）：默认 12 张计数、满簿 / 金上限 / 蓝上限 / 白下限提示、自定义簿、暂未满 12 张时开始按钮禁用「还差 1 张」、撕页二次确认 + 扣票 + 自动补位、装订 +1 且扣票、推荐组簿、软账本开关、开始对账。
  - 引擎与卡牌（60 项）：对题数值、词条 7 种（`hit1 / noWhite / noPair / discard1 / noDeliver / noHold / recheck1`）+ 期限 −1（第 14 / 27 夜真实条目验证）、收尾四条行动、藏护盾、期限核销与后账 carry、挂账与不能挂账、轴势 ×3（念 / 闯 / 藏 含 debtForgiven）、失物三形态（在册洗回 / 归档本夜移出 / 私藏本条移出）、合议（添饭、灯火、和声、列传、发问/批注/接住/边注/长寿面翻案连招、noPair 阻断）、底牌 10 张、送（已交付）、洗牌。
  - 集成（37 项）：S 评级与装订票、练习不覆盖首次成绩、软账本（账压 0.7 / 无词条 / 评级「—」）、欠账惩罚（首条 +2、降 1 档、消耗欠账）、挂账进 `owes`、铁账 / 平账 / 欠账与账本 / E3 文案、账本进组簿浏览并返回账本、第 14 / 21 / 27 夜条目与词条 / 期限 −1、黑市 `noCarry`、真实点击打完夜 7 → 夜报显示评级 → 第 8 天晨醒、第 3 夜旧教学对账回归、刷新持久化、旧存档无 `duel` 字段兼容。
  - 窄屏 420×820（12 项）：组簿单列、对账页无横向溢出、手牌横向滚动、结算 / 彩头 / 总结面板在屏内、夜报在屏内、返回首页。
  - 平衡与可达性（CDP 机器人，非断言）：按各夜真实牌池（夜 7 只有 1 件失物 2–3 张底牌；夜 14 / 21 / 27 逐步放开）各跑 5–6 局：四场都能全驳回，贪心机器人拿 A / B 为主、偶尔 S 或 C（挂账）；专门构筑（念 / 闯 轴势簿、连携簿）在四场都打出过 S，证明铁账可达。
  - 截图目检（30+ 张，临时测试目录已清理）：组簿桌面与窄屏、对账页（词条 / 收尾预告 / 轴势 flash / 合议手牌 / 手牌贴底）、结算（驳回 / 核销 / 挂账 / 已交付）、彩头三选、S / C 总结、账本铁账、E3 铁账结局、夜报、窄屏全套。
  - 实测修掉：撕页后 `sanitizeBook` 要求 12 张导致「取出 1 张」被立刻推荐替换（改为允许暂未满 12 张，开始按钮提示「还差 n 张」）；「归档」形态被标成对题（`valueOf` 仅在有对题加值 / 抽牌 / 削账压时才算对题）；`长寿面 / 接住 / 批注 / 边注` 在无目标时打不出导致「添饭 / 灯火 / 批注 / 列传」合议不可达（加无目标兜底：−2 或 −2 抽 1）；退稿信当回合锁死金导致「退稿信 × 批注」不可达（改为从下一页起锁）；「最后一问」原写「下回合多摸 1」但本身直接结条（改为抽 1 张）；底牌费用统一为 1（否则 2 醒回合凑不出合议）；组簿窄屏双滚动条（窄屏取消列表内部高度上限）；手牌未贴底（加 `margin-top:auto`）；截图缓存导致旧 CSS 被误判（测试禁用缓存）。
- **诚实限制**：还没有第 28 夜「总对账」演出（铁账只在账本 / E3 文案体现）、账塔 100 层与卡背 / 印章等纯外观奖励；合议按「一回合内打出两张相连底牌」的简化口径（不要求银牌绑定居民）；没有每日随机小对账；数值是机器人 + 人工估的初版，第一次玩可能偏易（贪心机器人四场都能全驳回）——如果嫌简单，下一步先做总对账与更硬的清盘 / 账塔，而不是直接上调账压卡住休闲玩家；「第 1 天之后」城市经营仍未做（见 0.11「第 1 天之后」章节的「经营 × 剧情」合体方案）；帮工 / 个人线仍是 0.9.1 的规模，立绘与美术未换。

### 0.11「第 1 天之后」第一章《补圈》（2026-12-21）

- **做了什么**：E3 结局页金按钮直接翻进城市经营（不切菜单、不换存档）；十店三级数据（补圈 = 升 2 级；三级为下一章留线）、空城图红圈进度、资源 米/电/纸/核币 + 城望 + 市库、四醒循环（晨会产出 + 今日便条 / 巡城升级·调班·强制休息·搭把手·政令 / 市长信箱委托 / 夜市吃一顿·聊聊·周审计·早睡）、疲劳-硬撑-透支与强制休息、16 张便条、12 封委托、16 张政令（正反两面 + 一句居民态度）、8 条街上见闻、周审计（接 `Duel` 的 custom 模式：周账 / 该户可拆借 或 低效户 / 审计员批注；各周词条；驳回保住人 vs 签收拆借；全清市库 +10；低效户城望 −1；批注核币 −2）、坏结局「新班长」（连续 2 次签收拆借或 4 人透支；读前一页 = 完整快照还原；继续 = 记旗标并清零计数）、第一章章末「没有告别的灯会」+ 章末卡；City ↔ Town（旧账本 / 回城里 / 顶栏明天见 / 等待面板 / 回复好了提示）、刷新恢复（晨会未批恢复弹层；已批未完成自动进午醒）。
- **改动文件**：新增 `js/city-data.js`（553 行）、`js/city.js`（约 1680 行）、`css/city.css`（约 205 行）；修改 `js/duel.js`（`ctx.custom` / `startRun` 用 custom 条目与强制关软账本 / `finishRun` 不写 grades·owes / `buildResult` 增 `details` / 组簿与结算文案，`#dnDuel` 移到 body 级且 `.dn` 改 `position:fixed; z-index:90` 并自带配色变量）、`js/town.js`（`open()` 在城市激活时委托 City / `town:true` 开关；E3 结局按钮 `#twEndCity`；账本「第 1 天之后」行与 `#twLedgerCity`）、`js/app.js`（遮罩锁加 `#city` `#dnDuel`）、`js/workbench.js`（等待提示认 City 并用 `City.notify`）、`index.html`（`#city` 容器 + play / modal / toast、`css/city.css`、`city-data.js` / `city.js`、移出 `#dnDuel`）；文档 `README.md` §30。
- **验证**：全部 JS `node --check` 通过；无头 Edge CDP 按真实点击走 **114 项断言全过、0 条 console 报错 / 异常**——t1 入门+巡城 24（E3→进城→开场→晨会锁 Esc/批便条/回复→升级补圈→调班→搭把手含冷却→透支强制休息）、t2 暮醒+夜醒 26（政令三选一·一周一张·第 9 天再开；信箱照办/留档/退回/Esc 不耗醒；街上转转；吃一顿/聊一聊/冷却/团子铺 3 级多带一人）、t3 周审计 17（条目与压力、custom 组簿无软账本、Esc 退出重开、机器人打通 3/3 A 评、报告与逐条一致、grades/owes 不受影响、跳过审计→新班长→读前一页完整还原→继续当下去→第 8 天、第 2 周 4 条含词条、4 人透支触发）、t4 机器人整章 7（第 1 天从头打到第 23 天补完 10 圈，三场周审计、四张政令、19 顿夜市，灯会章末正常弹出）、t5 入口/持久化/窄屏 25（刷新后顶栏直达 City、旧账本往返、收起城图、等待面板回调、420 宽全套：晨会/主界面/进店/信箱/组簿/出牌/报告/晨会/灯会）、t6 0.10 回归 10（全新起名→第 7 夜正式夜巡仍走普通模式：4 条条目、机器人 4/4 S 评、audits[7]/grades[7] 回写、夜报显示对账、ticket 正常）、t7 等待面板链路 5（#wbEnterTown 进 City、City.notify、收起回工作台）。t2 连跑 8 次全过。
- **实测修掉**：全局类名冲突——`mind.css` 的 `.ct-map`（千核市探案的绝对定位城图）和 `.ct-top` 把城市的城图 / 顶栏顶坏 → 改名 `.ct-plots` / `.ct-bar`，并全量比对 59 个 `ct-*` 类确认不再冲突；`Duel` 的 `penalized` 在 custom 模式会误用夜巡欠账 → 审计不受欠账惩罚；跳过审计没拍快照导致「读前一页」无页可读 → `skipAudit` 也拍快照；市账本「下次周审计」日期在第 7/14 天算错 → 按「今天未对就是今天」修正；信箱提示重复写「耗 X → 耗 X」→ 改为直接用数据的 hint；顶栏徽标在窄屏与商店关闭按钮挤到标题 → 弹层右内边距加到 40px；升级成本首版过低（机器人 11 天就补完 10 圈）→ L2 总成本提到 核币 110 / 纸 38 / 电 21 / 米 18，机器人第 23 天补完，正常手玩约 24–30 天。
- **平衡（机器人，非断言）**：刻意优化且每天吃一顿/搭把手的机器人第 23 天补完（城望 62，三场周审计均 3/3 驳回 A 评）；它的 记得 在周 1 前靠帮工/夜市涨到 3，牌池随之解锁底牌——「记得 → 底牌 → 周审计更容易过 → 驳回后记得 +1」这条回路按设计转起来了。加班 ×1.5 与照常 −1 疲劳的搭配在现模型里偏「隔天加班不吃亏」，第一版先不收紧，等看实际玩感。
- **诚实限制**：**只有第一章《补圈》**——没有第二章《长大》（第二环 6 块地、外来者、节日）、第三章《当家》（第三环、城门登记处、是否登记为标准节点）、10 人各 2 幕市长后日谈；三级店铺目前只给产出 / 效率与一句回收台词（没有三级专属剧情或新公共建筑）；只有 16 张政令、没有「城市性格」结算与访客事件；E1 / E2 / E4 / E5 变体开局与共用沙盒还没做（只有 E3 能进城）；周审计的评级只作参考不进「铁账」，没有总对账演出 / 账塔 / 外观奖励；加班 / 歇业 的隔天套利未收紧；新居民数据卡、十人后日谈、沙盒四季都未做；立绘与美术仍沿用旧素材（版权未清）。

### 0.11.1 接口「接不上」排查：预览页 CSP 拦截（2026-12-22）

- **现象**：用户确认 API Key 没问题，但在页面里发消息，气泡显示 `（接口没接通：Failed to fetch。先用离线人格回你）`，模型名 / Base URL / Key 都对着 DeepSeek 官方文档（`https://api.deepseek.com` + `deepseek-flash`）。
- **定位**：查看本机已保存配置与报错记录——`http://127.0.0.1:62824/static-html/.../index.html`（内置静态预览服务）里 `deepseek` / `gpt` 两个角色都已正确配置 `https://api.deepseek.com` + `deepseek-flash` + 35 位 Key；报错是 `Failed to fetch` 而不是 `HTTP 401`，说明请求没到服务器。`curl -I` 该预览页看到响应头 **`Content-Security-Policy: ... connect-src 'self' http://127.0.0.1:* ...`**（只放行本机与少数内置域名，不含 `api.deepseek.com`），浏览器因此在发出请求前就拒绝了 —— **不是 Key、不是 CORS、不是模型名**（用 `curl -X OPTIONS/POST` 带 `Origin: null` 与 `Origin: http://127.0.0.1:*` 实测 DeepSeek 都会回 `access-control-allow-origin`，401 错误体也能正常读）。
- **修复（`js/llm.js` + `js/workbench.js`）**：监听 `securitypolicyviolation` 事件记录被拦地址；新增 `LLM.isPreviewPage()`（识别 `/static-html/<hash>/` 路径）与 `LLM.describeError(err)`——`Failed to fetch` 类错误若命中 CSP 或预览页，气泡直接写明「被当前页面的安全策略（CSP）拦下了（api.deepseek.com 不在允许列表里），Key 根本没发出去…请双击 index.html 或本地 http.server 访问」，否则补充网络 / 代理排查提示；`fetch` 的 catch 延迟 40ms 等 CSP 事件先到。接口设置弹窗在预览页里常驻警告（说明 CSP 限制 + 预览页 / 双击页存档不互通）；「拉取模型列表」失败也走 `describeError`；保存提示由「已接通」改为「接口已保存 · 发一条消息验证连通」（避免把「配置已保存」误当成「已验证连通」）。
- **验证**：`node --check` 通过；无头 Edge CDP 6/6（`_test20`，已清理）：A1 预览页 `isPreviewPage()` 为 true；A2 预览页接口弹窗出现 CSP 警告；A3 预览页 `LLM.chat` 用假 Key 报错为 CSP 说明且带「Key 根本没发出去」「双击 index.html」；B1 `file://` 页 `isPreviewPage()` 为 false；B2 `file://` 下浏览器直连 DeepSeek（假 Key）拿到可读的 `HTTP 401` JSON（证明 CORS 与网络通）；B3 `file://` 下 `LLM.chat` 报错为 `HTTP 401`（不是网络 / CSP 错），即真 Key 可通。未改动存档格式。
- **给用户的操作**：① 别再在内置预览面板里配接口——**双击桌面文件夹里的 `index.html` 用 Edge 打开**（或 `python -m http.server` 后开 `http://127.0.0.1:8000`）；② 在那边的「⚙ 接口设置」里重新填一次 Key（双击版里可能还留着旧 Key / 旧 `deepseek-chat`，重载会自动升级为 `deepseek-flash`，但 Key 要换成新的）；③ 注意两套打开的存档 / 对话不互通，以后固定用同一种方式打开。

### 0.12 可信回复 · 思考强度 · 换包 · 群聊（2026-12-22）

- **① 查清「模型自称接口还是 401」（不是 Key 的问题）**：
  - **现象**：用户已切到双击打开的新页面（`file://`）并填了新 Key（`…f26c`），回复其实已经成功返回（带思考过程、带「API 回复」标签），但模型在回复里说「接口还是那个 401，key 没修好，下面这段是离线人格凭记忆聊的，不作准」「我不糊弄你…request_id 是硬证据」。
  - **根因**：那几条 401 是真的（更早用旧 Key `…eb2f` 时被拒，报错 JSON 里有 request_id），但 **0.11.1 及以前把报错前缀和离线兜底一起写进了 AI 正文**；接通后 `buildContext` 又把整段历史（包括「（接口没接通：HTTP 401…）+ 离线回复」）原样发给 DeepSeek——模型看到自己「以前」全是 401 和「先用离线人格回你」，就顺势判断现在还在 401，甚至把旧失败记录当证据复述给用户。**「失败 / 离线消息没从上下文里过滤」+「报错混在正文里」两个问题叠加**，与 Key、网络都无关。
  - **修复**（`js/workbench.js` 存档迁移 `cleanThread` + 渲染 + `send` + `buildContext`，`js/llm.js` 系统提示）：新 AI 消息把错误单独存 `err`（≤600 字）、`off` 标离线兜底，正文 `t` 只留离线人格回复；读旧存档时把 `（接口没接通：…）` 前缀剥到 `err`、正文只剩回复；气泡里用独立的橙色提示条 `.msg-err` 显示「接口没接通 / 回复中断 + 原因」，不再混在正文里；**`buildContext` 过滤所有 `off` 回复、没有正文的失败条目、带旧前缀的正文**——失败 / 离线兜底永远不再进模型上下文；系统提示补一句「历史里的离线提示是旧故障记录，不是现状，不要据此声称自己离线」；失败兜底回复在界面上仍照常显示，只是不再污染模型。
- **② 思考强度可选**（`js/llm.js` + `js/workbench.js` + `index.html` + `css/workbench.css`）：
  - DeepSeek 官方 Chat Completions 的 `reasoning_effort` 支持 `low / high / max`。`LLM` 配置新增 `effort`（缺省 `high`，`LLM.EFFORTS = ['low','high','max']`、`LLM.EFFORT_LABEL = {low:'低', high:'高', max:'最高'}`，`LLM.set` 归一化）；思考开启时发 `thinking:{type:'enabled'}` + `reasoning_effort: <effort>`（不带 temperature）；关闭 = `thinking:{type:'disabled'}` + `temperature: 0.85`、不带 `reasoning_effort`。
  - 顶栏「思考 低 / 高 / 最高 / 关」按钮改为小弹层（`#wbThinkPop`：四个选项 `[data-effort]` + 「关」，当前项高亮，点外面 / Esc 关闭），点一下就能给当前角色换强度；「接口设置」新增「思考强度」下拉（`#apiEffort`，取消勾选「思考模式」时自动禁用）。
  - 顶栏按钮、「模型胶囊」提示、接口设置弹窗、`LLM.api(id)` 都读同一个 `effort`；旧配置没有 `effort` 时自动补 `high`，默认行为与之前一致。
- **③ 卡包原地换包**（`js/workbench.js`）：卡包条右侧新增 **「换包」**（`#wbPackSwap`）与弹层 `#wbPackMenu`：列出已保存卡包（名称、成员、当前标记），点一下 `switchPack(id)` 直接把当前对话的 `cv.pack` 换掉——同一段对话、同一根共享线程、历史保留，不用「收包」再回卡册重新打开；当前接话者不在新包则切到新包第一位（同步卡册聚焦、值班条、`Packs.last`）；群聊开着且新包 ≥2 人则保持群聊；回复进行中会拦下并提示「等 TA 回完这一条再换卡包」；底部「＋ 新建 / 管理卡包…」直接开卡包列表。
- **④ 群聊开关**（`js/workbench.js`）：卡包条右侧新增 **「群聊 关 / 开」**（`#wbGroup`），状态存 `cv.group`（持久化，刷新 / 切对话仍保留）。
  - 打开后发一句：`send` 把回复队列排成「当前接话者（或被 `@` 的人）打头阵 + 卡包其余成员依次」，每人各发一条自己的回复（各自头像 / 名字 / 标签），后一位的上下文里能看到前一位刚说的话（`[名字 说]`），适合多方交叉验证；队列进行中页头、卡包条、值班条的高亮跟着当前说话的人走。
  - 「接力」卡（`opts.hand`）仍只让目标单人回复；手动点卡包外的同事按单人回；全离线卡包也能依次用离线人格回；单人失败 / 全员失败都各自带错误提示条与离线兜底，整轮继续走完。
  - 卡包只剩 1 人或收包时自动关闭群聊；`Workbench._debug.packState()` 可查当前卡包 / 接话者 / 忙闲 / `group`。
- **改动文件**：`js/llm.js`（`effort` / `EFFORTS` / `EFFORT_LABEL`、请求体 `reasoning_effort`、系统提示防误判）、`js/workbench.js`（错误独立存储与迁移、`.msg-err` 提示条渲染、`buildContext` 过滤离线 / 失败、思考强度弹层、`switchPack` / `paintPackMenu`、`toggleGroup` / 群聊队列）、`index.html`（顶栏思考弹层 `#wbThinkPop`、卡包条 `#wbPackSwap` / `#wbPackMenu` / `#wbGroup`、接口设置 `#apiEffort`）、`css/workbench.css`（`.msg-err`、`.wb-think-pop`、`.wb-pack-acts` / `.wb-pack-menu`、`.api-effort-field`、窄屏适配）。存档格式：`ai-wb-api-v2` 增 `effort`，`ai-wb-chat-v1` 的 AI 消息可带 `err` / `off`、对话可带 `group`（均为可选，旧档自动迁移）。
- **验证**：全部 JS `node --check` 通过；无头 Edge CDP `_test21` **46/46 断言全过、0 条 JS 报错 / 异常**：
  - T1 旧存档迁移与上下文（8 项）：旧「接口没接通」前缀剥到 `err`，界面独立提示条显示、正文不含报错；模型历史里只有用户消息（无离线 / 失败回复、无 `Failed to fetch`），用户自己的话保留，系统提示含防误判说明；默认 `effort=high` 请求体 `thinking enabled + reasoning_effort high`、无 temperature；新回复带 `off=false` 与思考内容。
  - T2 失败路径（5 项）：失败后忙碌解除；`err` 单独存、`off=true`、正文只有离线兜底；气泡显示「接口没接通 + Failed to fetch」；下一次成功请求上下文只有 1 条 assistant（T1 的成功回复），不含失败兜底。
  - T3 思考强度（12 项）：接口设置下拉默认 high；改 max 保存后配置 / 存档 / 顶栏显示「思考 最高」；请求体 `reasoning_effort=max`；顶栏弹层高亮当前项，选「低」变 low 并收起、请求体 low；选「关」→ `think=false`、按钮「思考 关」置灰、请求体 `thinking disabled + temperature 0.85` 且无 `reasoning_effort`；取消勾选思考模式时下拉禁用、重新勾选恢复；保存回「高 / 开启」。
  - T4 换包（7 项）：双人包打开默认非群聊；卡包内发消息正常；「换包」列表出现、当前项标记；换包后对话 ID 与历史保留、卡包换成备用三人组、当前角色切到新包首位；值班条高亮与 `Packs.last` 同步；再换回原包历史仍在、当前角色回到原首位；忙碌时换包被拦并提示。
  - T5 群聊（14 项）：开启后按钮 / 卡包条 / 页头 / 输入框提示切换；一轮两位都通过 API 回复且顺序正确（当前接话者先、另一位后）；后一位上下文含前一位 `[DeepSeek 说]`、前一位看不到后一位；一轮结束停在最后一位、群聊保持、忙碌解除；刷新后群聊与卡包仍在；关闭后只回 1 条；群聊里 `@DeepSeek` 让 DeepSeek 打头阵、另一位随后也回；群聊开着用卡牌接力只目标单人回；换到备用三人组群聊保持；全离线卡包三人依次离线回；全员失败整轮走完且各自有错误提示条与兜底；恢复后再群聊顺序正确、上下文不含失败兜底。
  - 420 宽窄屏实测：思考弹层、卡包条（换包 / 群聊 / 收包）、换包菜单都在屏内，无横向溢出。
  - 临时目录 `_test21`、诊断脚本 `_diag_ls.py`、`_new_send.js` 已删除，测试端口 8765 / 9361 已释放。
- **诚实限制**：群聊是一轮内按顺序逐个请求（不是真并发，也不做「模型之间自由讨论 N 轮」）；群聊里每个成员都会消耗自己的 API 额度（卡包 4 人 = 一句 4 次请求）；思考强度目前只对 DeepSeek 官方接口发 `reasoning_effort`（其他 OpenAI 兼容服务商只影响界面显示与是否保留思考，不保证支持 low / max）；换包不新建对话（历史继续沿用），想给换包后的协作另起一段请先「新建对话」再打开卡包；旧存档里的历史失败消息会被过滤出上下文，但气泡里仍保留其独立提示条（可删掉那段对话）。

### 0.12.1 弹层置顶 · 收包可取出 · 工具栏「🎴 卡包」（2026-12-22）

- **修掉「思考」弹层被挡住**：顶栏 `.wb-head` 有 `backdrop-filter`，会自成一个层叠上下文；它没定位也没 `z-index`，弹层里的 `z-index:46` 被困在顶栏里，容易被主区内容（同事条、消息气泡）压住，看起来半透明、字叠在一起。修复：`.wb-head{position:relative; z-index:50}` 把顶栏整体抬到主区之上；`.wb-think-pop` 背景改成不透明纯色 `#101120`。桌面与 420 窄屏下用 `elementFromPoint` 验证弹层各点都命中弹层自身。
- **「收包」不再丢卡包**：以前点「收包」= `delete cv.pack` + `delete cv.group`，卡包条直接消失，想再用只能退出回卡册重新开包。现在「收包」= **收起**（`cv.packStowed = true`）：
  - 卡包条不消失，变成一条虚线细条：`『测试双人组』· 2 位 · 已收起`，右侧按钮为金色 **「取出卡包」** + 「换包 ▾」 + 「卸下」；卡片 / 群聊按钮 / ✎ 改名隐藏。
  - 收起期间卡包只是不参与接话：群聊暂停（`groupOn` 为 false，发消息只由当前接话者单人回），但 `cv.group` 保留；点「取出卡包」立刻恢复原样，群聊自动接着开。
  - 收起状态写进存档（`ai-wb-chat-v1` 对话对象 `packStowed: true`），刷新 / 切对话仍是一根细条。
  - **卸下**（`dropPack`）：从收起条或「换包 ▾」菜单里的「卸下当前卡包」触发，只把卡包从这段对话移出（同时清群聊），**不删除**已保存的卡包，历史保留；之后可用工具栏「🎴 卡包」再挂回来。
- **工具栏「🎴 卡包」**（`#wbPackPick` + `#wbPackPickMenu`）：没挂卡包（删掉 / 卸下 / 新建对话）时，输入框工具行在模型胶囊旁出现「🎴 卡包 ▾」——点开直接列已保存的卡包（名称 + 成员），点一个就调用 `switchPack` 挂到**当前这段对话**（不新开对话、历史保留，接话者若不在新包自动切到新包首位）；还没有卡包时显示空态并可一键打开卡包列表去抽卡。挂了卡包（含已收起）后按钮自动隐藏，交给卡包条管理。
- **改动文件**：`index.html`（`#wbPackDrop`、`#wbPackPick`、`#wbPackPickMenu`、`#wbPackOff` 提示文案）、`css/workbench.css`（`.wb-head` 层级、`.wb-think-pop` 实色、`.wb-pack.stowed` 细条与按钮排序、`.wb-pack-pick` / `.wb-packpick`、`.wb-pm-drop`）、`js/workbench.js`（`packStowed` 读写与 `groupOn` 暂停、`closePack` 改为收起、`expandPack`、`dropPack`、`syncPackPick`、`paintPickMenu` / `togglePickMenu` / `closePickMenu`、换包菜单加「卸下当前卡包」、切换 / 新建 / 删除对话补 `syncWho`、`_debug` 增 `expandPack` / `dropPack` / `togglePickMenu`，`packState()` 增 `stowed` / `pickShown` / `pickOpen`）。
- **验证**：`node --check` 通过；无头 Edge CDP `_test22` **31/31 断言全过、0 条 JS 报错**——S1 弹层层级与命中测试（6）、S2 收起 / 单人回 / 取出恢复群聊（6）、S3 刷新持久化（2）、S4 卸下 + 工具栏卡包重挂 / 空对话直接挂包 / 管理入口（8）、S5 420 宽弹层与细条三按钮可点、菜单在屏内、工作台无溢出（6）、S0 初始状态（2）+ S6 无报错（1）。截图目检：桌面思考弹层（实色盖住正文不再透字）、桌面收起细条、工具栏卡包菜单、420 宽弹层 / 细条 / 选择菜单。临时目录 `_test22` 已删，8765 / 9362 端口已释放。
- **诚实限制**：420 宽下卡册主页（未开工作台）顶部栏仍有 3px 的横向溢出（`body{overflow-x:hidden}` 已裁掉，属旧问题，未动）；群聊在「收起」期间暂停，不会后台继续让全员接话（需要全员回复就取出卡包）；工具栏「🎴 卡包」只在当前对话没有挂卡包时出现，已挂卡包请用卡包条上的「换包 / 收起 / 卸下」。

### 0.13 工作台 Agent 化：工具调用 · 工作区 / 本地桥接 · 三协议 · 全厂商思考强度 · Markdown（2026-12-22）

**起因（三张截图 / 反馈）**：① 工作台里的 AI 只会聊天，不是 agent——缺工具调用通道（文件 / shell / 联网）与多步执行；② 思考弹层写着「其他服务商只影响是否显示思考过程」，问别的厂商能不能也按强度发参数；③ 有模型想输出 Markdown 表格，但界面用 `textContent` 显示，整行 `| # | 你说 | … |`、`|---|`、`**加粗**` 全成了裸文本（回复超长被截断也没有提示）。

**一、Agent 循环（`js/agent.js`）**
- 每轮发送不再只调一次模型：`LLM.chatStep` 流式拿到 `content / reasoning / toolCalls`，有 `toolCalls` 就逐个执行、把结果作为 `tool` 消息回填，再进下一步；没有工具调用即最终答复。单轮最多 **8 步**（到达上限会追加一句提示并标 `trunc`）——**0.14 已改为默认 24 步、可设置 4–60，并改标「步数上限」+「▶ 继续」，见 0.14 章节**。
- 助手消息改为 **blocks 时间线**：`text`（Markdown 文本块）/ `todos`（待办清单）/ `tool`（可展开执行卡片：图标、工具名、参数摘要、参数 JSON、结果、耗时、状态、文件下载按钮；失败自动展开）。思考过程仍在气泡上方折叠。标签：`API · Agent` / `API 回复` / `已停止` / `输出被截断` / `离线人格模拟`。
- 运行中显示 **■ 停止**（`#wbStop`）：中止当前请求；正在执行的工具也立刻停止等待（桥接里的子进程会自己跑完超时，不会强杀）。`finish_reason=length/max_tokens` → `entry.trunc=true`。接口失败仍走「错误独立提示条 + 离线兜底」，且离线/失败消息不进模型上下文。
- 工具记录与文本块写入 `ai-wb-chat-v1`（`cleanBlocks` 校验，最多 80 块/条、工具结果存 1.8k 字）；刷新后卡片、待办、表格原样恢复；**追问时 `buildContext` 把历史工具调用回放成 `assistant.tool_calls` + `tool` 消息**（最近 16 个工具，结果 1.2k 字截断），模型知道自己之前写过哪些文件。群聊 / 手卡接力照旧按人顺序执行。
- 系统提示（`Agent.buildSystem`）：原人设 + Agent 工作准则（先动手、相对路径、先读后改、多步先列待办、写文件不贴长代码、收尾 Markdown 总结、报错不编造）+ 工作区现状（根目录顶层文件最多 40 项、后端是真实文件夹还是虚拟盘、shell 类型、当前时间 / 平台）。

**二、工具清单（12 个 function tools，OpenAI `tools` / Anthropic `input_schema` / Gemini `functionDeclarations` 三协议自动转换）**

| 工具 | 作用 | 需要桥接 |
|---|---|---|
| `list_dir` | 列目录（`path`、`depth` 1–4，默认 2；跳过 node_modules/.git 等） | 否 |
| `read_file` | 读文本文件，返回带行号片段（`offset` / `limit`，默认 160 行、最多 600） | 否 |
| `write_file` | 新建 / 覆盖文件（自动建目录） | 否 |
| `edit_file` | 精确字符串替换（必须唯一；`replace_all` 可全替） | 否 |
| `delete_file` / `move_file` | 删除 / 移动重命名（目录可递归；目标已存在会报错） | 否 |
| `search_files` | 正则 / 文本搜索（`path`、`glob`、`ignore_case`、`max`） | 否 |
| `run_command` | 在工作区根目录跑 shell，返回 stdout / stderr / 退出码 / 超时（默认 60s，最长 300s） | **是** |
| `web_fetch` | 抓网页 / 接口：HTML 转可读正文 + 标题 + 状态码（跳过 script/nav/footer）；无桥接时尝试浏览器直连（受 CORS 限制） | 抓取受限站点需 |
| `web_search` | DuckDuckGo 搜索标题 / 链接 / 摘要 | **是** |
| `run_js` | 浏览器 Worker 沙箱跑 JS（`console.log` + 返回值，12s 超时；Worker 被禁时退回主线程 AsyncFunction） | 否 |
| `update_todos` | 更新任务清单（`pending / in_progress / done`）→ 气泡里的可勾选样式清单（`☑ 任务清单 2/5`） | 否 |

路径一律相对工作区根目录；`../`、绝对路径、盘符一律拒绝。

**三、工作区（`js/workspace.js` + 右上角「🗂 工作区」）**
- 弹窗内容：连接状态（绿点 = 本地桥接 / 橙点 = 浏览器虚拟工作区）、桥接启动命令（带复制按钮）、地址输入 + 「连接检测」、**允许 AI 调用工具** 开关（`ai-wb-workspace-v1.tools`，关闭后只聊天、请求不带 `tools`）、文件列表（进入目录 / 返回上级 / 点击预览 / ⬇ 下载 / 🗑 二次确认删除 / ＋ 新建行内输入 / ⬆ 上传文本 / ↻ 刷新）、底部预览框。顶栏按钮有绿点表示已连桥接。
- 后端优先级：**本地桥接在线 → 直接操作真实磁盘**；否则 **浏览器虚拟工作区**：http(s) 下用 OPFS；**`file://` 双击打开时 Chrome/Edge 禁止 OPFS（`SecurityError`）→ 自动降级为 localStorage 文本盘 `ai-wb-vfs-v1`**（单文件 500KB / 总量 1.4MB，超限给出提示，刷新后仍在），保证双击版也能用文件类工具。
- 下载：桥接走 `/fs/download` 取 blob；虚拟盘直接用内存文本生成 blob。`run_js` 用 Blob Worker，失败自动退回主线程。

**四、本地工具桥接（`bridge/agent_bridge.py`，纯标准库 Python 3.8+）**
- 启动：`python bridge/agent_bridge.py --root "D:\你的项目文件夹"`（`--root` 省略 = 工作台文件夹/agent-workspace，自动创建；`--port` 默认 8766；`--no-shell` 禁用命令执行）。只监听 `127.0.0.1`。
- 接口：`GET /health`、`POST /fs/{list,read,write,edit,delete,move,search}`、`GET /fs/download?path=`、`POST /exec`（Windows 自动选 Git Bash → 无则 PowerShell → cmd；Linux/macOS 用 bash/sh；UTF-8 解码 + 超时；stdout/stderr 各 30k 截断）、`POST /fetch`（20s，HTMLParser 提取正文，跳过 script/style/nav/footer 等）、`POST /search`（DuckDuckGo HTML，再试 lite，失败返回可读错误）。
- 安全：① 路径 `realpath` 校验必须落在 `root` 内；② **Origin 白名单**——只接受 `file://`（`Origin: null`）、`http://127.0.0.1:*`、`http://localhost:*`、`http://[::1]:*` 与无 Origin 的本机脚本（curl）；其他网站（`https://evil.example`）一律 403 且**不回显 CORS 头**、排空请求体并关闭连接（防止随便打开一个网页通过浏览器偷调本地 shell）；③ 不执行上传的二进制，文本读取上限 400KB。

**五、多协议 + 全厂商思考强度（`js/llm.js`）**
- 接口设置新增两个下拉：**接口协议**（OpenAI 兼容 / Anthropic Messages / Google Gemini）与 **思考参数适配**（自动 / DeepSeek / OpenAI / Anthropic / Google Gemini / xAI / 通义千问 / 智谱 GLM / Kimi / 硅基流动 / OpenRouter / Ollama / 通用 reasoning_effort / 不发送）。预设扩展为：DeepSeek、OpenAI、Anthropic Claude、Google Gemini、xAI Grok、通义千问、智谱 GLM、Kimi、硅基流动、OpenRouter、Ollama、自定义；切预设自动填 Base / 模型 / 协议 / 适配；模型列表拉取按协议走 `/models`、`/v1/models`、`/v1beta/models`。
- 思考映射（顶栏「思考」弹层按当前角色接口动态显示对应说明）：

| 适配 | 开启（低 / 高 / 最高） | 关闭 |
|---|---|---|
| DeepSeek 官方 | `thinking:{type:'enabled'}` + `reasoning_effort: low / high / max` | `thinking:{type:'disabled'}` + `temperature 0.85` |
| OpenAI 官方 | 推理模型（o 系列 / GPT-5）`reasoning_effort: low / high / high` | GPT-5 → `minimal`；o 系列不传；普通模型忽略 |
| xAI Grok | grok-4 等 `reasoning_effort: low / high` | 不传 |
| Gemini（OpenAI 兼容端点） | `reasoning_effort: low / high` | 不传 |
| Claude（原生 Messages） | `thinking:{type:'enabled', budget_tokens: 2048 / 6144 / 12288}`，`max_tokens = budget + 8192` | 不传 thinking，`temperature 0.85` |
| Gemini（原生协议） | `generationConfig.thinkingConfig:{includeThoughts:true, thinkingBudget: 1024 / 8192 / 24576}` | `budget 0`（Pro 最低 128） |
| 通义千问 / 硅基流动 | `enable_thinking:true` + `thinking_budget: 1024 / 4096 / 8192` | `enable_thinking:false` |
| 智谱 / Kimi | `thinking:{type:'enabled'}` | `thinking:{type:'disabled'}` |
| OpenRouter | `reasoning:{effort:'low' / 'high'}` | 不传 |
| Ollama / 通用网关 | `reasoning_effort: low / high / max` | 不传 |
| 未识别 / none | 不发厂商专用字段（只展示接口返回的思考） | 同左 |

- 三协议都支持工具调用：OpenAI 走标准 `tool_calls` 流式增量累加；Anthropic 走 `tool_use` + `input_json_delta` / `tool_result`；Gemini 走 `functionCall` / `functionResponse`。流式之外也兼容非 SSE 的 JSON 响应；解析统一收敛到 `LLM.chatStep({char, system, messages, tools, onReasoning, onDelta, onDone, onError, signal})` → `{content, reasoning, toolCalls, finishReason}`。
- 旧配置自动补齐 `protocol / vendor / effort`（旧 DeepSeek 模型名升级逻辑保留）；`LLM.systemPrompt` 改为允许工具（工作准则由 Agent 追加）。

**六、Markdown 渲染（`js/markdown.js`，`window.MD`）**
- 支持：标题 h1–h4、段落与换行、加粗 / 斜体 / 删除线、行内代码、围栏代码块（语言标签 + 复制按钮，未闭合也按代码渲染不跳变）、有序 / 无序 / 嵌套列表、任务列表 `- [x]`、引用、分隔线、GFM 表格（列对齐、`\|` 转义、横向滚动）、链接（`http/https/mailto/#/相对` 白名单，`javascript:` 等不生成链接）、图片、裸链。先整段 HTML 转义再套标签，防 XSS；流式每 70ms 节流重排；代码块「复制」用事件委托。
- 助手消息（含旧存档里没有 blocks 的纯文本消息）最终都按 Markdown 渲染；旧对话刷新即可看到表格正常。用户消息保持原样纯文本。

**七、改动文件**
- 新增：`js/markdown.js`、`js/workspace.js`、`js/agent.js`、`css/agent.css`、`bridge/agent_bridge.py`。
- 修改：`js/llm.js`（三协议 / 思考映射 / 工具 / chatStep / listModels / 新预设）、`js/workbench.js`（消息 blocks 与渲染、Agent 接入、停止、工作区按钮、接口弹窗协议与适配、工具历史上下文、Markdown 化）、`index.html`（工作区按钮与弹窗、停止按钮、协议 / 适配下拉、脚本与样式引用、帮助说明）、`js/app.js`（遮罩锁加 `#wsModal`）。
- 验证：`node --check` 全部通过、`python -m py_compile bridge/agent_bridge.py` 通过；无头 Edge CDP（本地 mock LLM 8767 + 真实桥接 8768 + 静态服务 8765）`_test23/test.mjs` **67/67**、`test2.mjs` **14/14**，共 **81 项断言全过、0 条 JS 报错**（覆盖 Markdown 表格 / XSS、12 工具 × 三协议请求体、SSE 流式解析、OPFS / localStorage 虚拟盘 / 真实磁盘 / shell / 抓取、完整 Agent 界面循环与刷新恢复、追问工具回放、输出截断、停止、接口失败兜底、Anthropic 与 Gemini 界面循环、工作区弹窗全操作、420 窄屏、`file://` 双击降级与持久化、接口弹窗 / 模型列表 / 思考说明、关闭工具、桥接 Origin 白名单）；截图目检桌面 Agent 会话、工作区弹窗、420 宽对话与弹窗。临时目录 `_test23`、mock / 桥接 / 静态服务 / 无头 Edge 已清理，8765 / 8767 / 8768 / 9365 已释放。
- **诚实限制**：① 工具只在**工作台**里；千核市 / 卡册玩法、插件系统暂未接入这些工具（`ctx.tools` M2 仍待做）；② 没有 MCP 连接器、浏览器自动化（点网页）、PDF / Word / Excel 解析、OCR / 生图 / 视频生成工具、子 Agent 并行、定时任务 / 后台队列；③ `run_command` / `web_search` / 受 CORS 限制的 `web_fetch` 必须手动启动 Python 桥接（桌面壳一键启动未做）；④ 浏览器虚拟盘：OPFS 用于 http 127.0.0.1，`file://` 降级为 localStorage 文本盘，仅文本、单文件 ≤500KB / 总量 ≤1.4MB，且清浏览器站点数据会清空；⑤ 停止不会杀死桥接里已启动的子进程（只停止等待，子进程按自身超时结束）；⑥ 不同服务商的思考参数与工具调用按 2026-12 文档实现，用本地 mock 验证了请求 / 流式协议，**未连真服务商逐个实测**（尤其 Gemini / Claude 的浏览器 CORS 与各家中转的兼容性、某些模型不支持 tools 或会报 400）；⑦ Markdown 是轻量实现（无脚注 / 数学 / Mermaid / HTML 透传）；⑧ 工具结果存档截断：单次回填 12k 字、存档 1.8k 字，历史工具回放只回最近 16 个且每条 1.2k 字；⑨ 群聊时每个角色都跑一遍 Agent 循环（顺序执行、各自计费），没有共享一次工具结果缓存；⑩ 桥接每次启动只服务一个 `--root`，换项目要重启并改 `--root`；⑪ 420 宽卡册主页 topbar 的 3px 溢出属旧问题未动。


### 0.14 右侧栏直接运行 · 步数上限修复 · 设置中心（2026-12-22）

**一、修掉「8 步就被截断」**
- 截图里的「（已达到单轮最多 8 步工具调用上限…）」来自 `js/agent.js` 写死 `MAX_STEPS = 8`，且把步数用完也设成 `truncated`，于是消息被标成「输出被截断」。0.14：默认步数 **24**，设置 → 智能体可调 **4–60**；步数用完改走独立 `limitHit`（标签「步数上限」+ 金色 **▶ 继续** 按钮，点击自动发送「继续」，模型带着此前工具记录与助手 / 工具消息接着做）；`truncated`（「输出被截断」）只在模型 `finish_reason=length` 时出现。
- 系统提示新增：一轮可连续多步、收到「继续」不要重复已完成步骤；「写出的网页会自动在右侧栏预览，不要再叫用户下载到本地再打开」。

**二、右侧栏预览（`js/preview.js`，`window.Preview`）**
- 工作台右侧新增侧栏：最多 6 个标签（状态存 `ai-wb-panel-v1`，刷新后恢复打开状态与标签）；HTML / HTM 用 `iframe srcdoc` 沙箱（`allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads`）**直接运行、可点击交互**；Markdown 走 `MD.render`；代码 / 文本等宽显示；图片用 blob 查看；空状态列出工作区可预览文件；桌面拖左边缘调宽（双击复位），≤960px 变覆盖式抽屉（标签与 × 可点）。工具栏：↻ 刷新、↗ 新标签页打开、⬇ 下载、× 收起。
- 入口：工具卡片（写 / 改 / 移动文件成功）多 **▶ 运行 / ▭ 预览** 按钮（另有下载）；工作区弹窗每个文件行多 ▭ / ▶ 按钮（点击会关弹窗并进侧栏）；顶栏 **▭ 侧栏** 开关；设置 → 智能体「写出网页后自动在侧栏打开预览」（默认开）——Agent 写 / 改 `.html` 成功时自动打开，改文件时若当前标签正是它会自动 `notify` 重读刷新。
- 工作区模块新增 `readAll(path)`、`fileBlob(path)`、`clearVfs()`、`setTools(bool)`；`file://` 双击模式（mem 虚拟盘）实测侧栏脚本、点击、iframe 内 localStorage 均正常。

**三、设置中心（`js/settings.js` + `css/settings.css`，`window.Settings`）**
- 顶栏「⚙ 设置」打开设置弹窗：左侧 8 组导航，右侧面板，全部真实生效并保存到 `ai-wb-ui-v1`：
  - **通用**：对话正文字号 12–18px（CSS 变量 `--wb-fs`）、界面动效（`no-motion`）、界面语言说明（仅简体中文）、当前角色接口快捷入口；
  - **外观**：对话背景 5 套渐变（默认极光 / 深海蓝 / 墨绿 / 暖褐 / 纯黑）+ **本地上传图片**（canvas 压缩长边 ≤1600px、JPEG 存本地，保存失败自动回滚并提示）+ **图片链接**；背景模糊 0–24px、背景压暗 0–85%、AI 气泡底色强度 ×0.4–×2.2，全部实时生效；恢复默认外观；
  - **智能体**：允许工具（与 `ai-wb-workspace-v1.tools` 同步）、单轮最多步数 4–60、写出网页自动打开预览、工具报错自动展开、桥接状态 + 打开工作区；
  - **对话**：发送键（Enter 发送 / Ctrl+Enter 发送，输入框占位与 `.wb-kbd` 提示联动）、共享记忆携带历史条数 6–60（`buildContext` 读取）；
  - **模型**：10 位同事接通状态，每条「配置 / 修改」直达该角色接口弹窗（`Workbench.openApiFor(id)`）；
  - **快捷键**：速查表；
  - **数据与安全**：存储占用（`ai-*` 键估算 / 5MB 进度条）、导出全部数据 JSON（含 API Key，界面有提醒）、导入备份（二次确认后覆盖 `ai-*` 并刷新）、清空虚拟工作区、清空全部对话、重置所有设置（危险操作均需再点一次确认）；
  - **关于**：版本 0.14.0 与更新说明。
- 背景层 `#wbBgImg` 绝对定位在内容之下；不加 transform、`.wb-body` 不再设 z-index，避免 420 窄屏滚动溢出和窄屏侧栏被顶栏盖住。

**四、改动文件**
- 新增：`js/preview.js`、`js/settings.js`、`css/settings.css`。
- 修改：`js/agent.js`、`js/workspace.js`、`js/workbench.js`、`index.html`、`css/agent.css`、`js/app.js`（遮罩锁加 `#setModal`）。
- 验证：`node --check` 全部 JS 通过、mock 脚本 `py_compile` 通过；无头 Edge CDP（mock LLM 8767 + 静态服务 8765）`_test24/test.mjs` **56/56 断言全过、0 条 JS 报错**：设置 8 组逐项（字号 / 动效 / 背景预设 / 图片链接 / 模糊 / 压暗 / 气泡 / 本地上传压缩 / 默认外观 / 工具与步数 / 自动预览 / 发送键真按键 / 历史条数 / 模型跳转接口 / 快捷键 / 数据导出导入 / 关于）；步数上限 4 步停止 → 标「步数上限」+▶ 继续 → 发「继续」带着工具记录收尾；`finish_reason=length` 仍标「输出被截断」；侧栏 iframe 运行 / 点击交互 / 自动刷新 / 重载 / Markdown 表格 / 代码 / 标签切换关闭 / 收起展开 / 空状态文件列表 / Agent 写 HTML 自动打开 / 关自动预览 / 工作区入口；420 窄屏抽屉与设置弹窗；刷新持久化。另在 `file://` 双击模式单独验证侧栏运行、点击与 iframe localStorage 正常。截图目检设置外观页 / 关于页 / 步数上限消息 / 桌面与窄屏侧栏 / 窄屏设置。临时目录 `_test24` 已删，8765 / 8767 / 9370 已释放。
- **诚实限制**：① 侧栏 HTML 用 `srcdoc`，相对路径引用的外部 css/js/图片不会按工作区加载（单文件页面没问题；有外链时请让 AI 内联）；② 只有写 / 改 / 移动文件会触发自动预览，`run_command` 产出文件不会自动弹出；③ `write_file` 仅文本，图片预览主要面向真实文件夹（本地桥接）；④ 设置只作用于工作台（卡册 / 千核市主题未做）；⑤ 导入备份整包覆盖当前浏览器的 `ai-*` 键；⑥ 背景图存 localStorage，占 5MB 配额（压缩后通常 100–600KB）；⑦ 未做主题换肤 / 浅色模式 / 多语言。

### 0.15 桌面端 APP + 桌宠 + 主题换肤 + 桌面级对话体验（2026-12-22）

**一、Electron 桌面端（`desktop/`，启动：`启动桌面端.bat`）**
- `desktop/main.js`：单实例锁；内置静态服务（`http://127.0.0.1:<随机端口>/index.html`，避开 `file://` 的 OPFS 禁用 / CSP / localStorage 三套隔离问题）；启动即在 8766 起 **内置 Node 桥接**（`node-bridge.js`，8766 被占用时自动 8767…8772），**不再需要装 Python / 手开桥接**；主窗口 1360×860（最小 960×620，记忆大小 / 位置 / 最大化）；系统托盘（打开工作台、显隐桌宠、当前工作区、更换工作区文件夹、在资源管理器打开、开机自启、关闭到托盘、重新加载、退出）；应用菜单（文件 / 编辑角色 / 视图 / 帮助）；全局快捷键默认 `Ctrl+Alt+W`，启动注册失败自动回退 `Ctrl+Shift+W → Ctrl+Alt+K → Alt+Shift+W → F9`；关闭到托盘（首次提示）；`setLoginItemSettings` 开机自启；原生 `Notification`（回复完成、窗口在后台）；外链用系统浏览器打开；`F12` / 菜单开发者工具。
- `desktop/node-bridge.js`：与 `bridge/agent_bridge.py` 同接口的 Node 实现——`/health`、`/fs/{list,read,write,edit,delete,move,search,download}`、`/exec`（Windows 自动找 Git Bash → PowerShell → cmd；UTF-16/UTF-8/GBK 解码；超时 taskkill 进程树）、`/fetch`（HTML→正文）、`/search`（DuckDuckGo html / lite）；Origin 白名单（无 Origin / `null` / `127.0.0.1` / `localhost` / `[::1]`，其余 403 + 排空 body + Connection: close）；路径严格锁在根目录内。
- `desktop/preload.js` / `pet-preload.js`：`contextBridge` 暴露 `window.WBDESKTOP` 与 `window.PETDESK`（contextIsolation 开、nodeIntegration 关）。
- `desktop/png.js`：zlib 手写 PNG，运行期生成 16×16 像素猫图标（32 托盘 / 256 窗口 / 通知）。
- 网页端适配：`js/workspace.js` 检测 `WBDESKTOP.bridgeUrl` 自动连内置桥接（地址只读），工作区弹窗显示「桌面端 · 内置桥接已自动启动」+ 更换文件夹 / 打开文件夹；`Settings` 在桌面端多出「桌面与桌宠」页；`README`/`desktop/README.md`。
- 桌宠尺寸守卫 + 位置可见性判断：外部 DPI / 缩放把窗口拉变形时自动拉回 `224×256×scale`；存的位置若在所有屏幕之外则回到主屏右下角。

**二、桌宠（`desktop/pet.html` + `pet.js`）**
- 透明无边框置顶窗口（`alwaysOnTop('screen-saver')`、`skipTaskbar`、`hasShadow:false`）；`Canvas 40×44` 逻辑像素 ×4 像素化渲染；4 个形象：橘子 / 芝麻 / 米粒 / 小西柚（各自毛色、耳内、眼睛、围巾、叶子）；状态：idle（呼吸 + 眨眼 + 尾巴摆）、busy（快抖 + 冒汗 + 看下方）、happy（跳 + 爱心 / 星星 / 音符粒子）、sleep（90 秒空闲打盹 + zzz）、drag（> < 眼睛）。
- 交互：悬停判定（只有鼠标落在小猫 / 气泡区域才 `setIgnoreMouseEvents(false)`，其余区域穿透、不挡桌面）；单击（延迟 200ms 以兼容双击）台词 + 粒子；拖动（Pointer Capture + rAF 限流 `pet:move`，松手 `pet:savepos`）；双击 `pet:open-main` 唤回工作台；右键原生菜单（打开工作台 / 让 TA 说句话 / 形象 / 大小 / 透明度 / 始终置顶 / 鼠标穿透 / 待机说话 / 隐藏 / 退出）；`pet:say-now`。
- 与主窗口联动：发送消息 → `busy`；工具调用 → `tool`（映射成「翻文件 / 跑命令 / 查资料…」并节流 3.8s）；回复完成 / 出错 → `reply`（ok / 失败台词 + 不同粒子）；空闲 → `idle`；`say` 通用气泡。设置页可开关桌宠（销毁 / 重建窗口）、切形象、调大小（0.8–1.6×）/ 不透明度（40–100%）、置顶、鼠标穿透、待机说话（`idleTalk`，52 秒 + 16 秒无交互才说，不烦人）、「让 TA 说句话」。

**三、主题与强调色（`css/theme.css`）**
- `html[data-theme]`：深色（默认）/ 浅色（米纸色，与设置面板统一）/ 跟随系统（`matchMedia` 监听切换）；浅色覆盖卡册页（背景轨道、顶栏、按钮、底部头像栏、导航、轮播面板）、工作台（顶栏 / 侧栏 / 对话列表 / 值班同事 / 气泡 / Markdown / 表格 / 工具卡片 / 待办 / 等待面板 / 输入区 / 卡包条 / @ 菜单 / 思考弹层 / 卡包菜单）、右侧栏预览、空状态与加载；千核市街道保留自己的暗色美术配色。
- 6 种强调色（极光蓝 / 星云紫 / 薄荷绿 / 落日橙 / 蔷薇粉 / 琥珀金）→ `--accent` / `--accent2`；改造主按钮、发送键、用户气泡、进度条、选中态跟随变量。`js/app.js` 的角色主题色改为只写到 `#stage` 上（不再写 `documentElement`），用户强调色不再被切卡覆盖。
- 窄屏：≤460px 顶栏操作区允许换行并收窄内边距，410px 下 `scrollWidth == clientWidth`。

**四、桌面级对话体验**
- **消息操作条**：每条 AI 消息下方「⧉ 复制 / 🔊 朗读 / ↻ 重新生成」；每条用户消息（右对齐）下方「⧉ 复制 / ✎ 编辑重发」；欢迎语不显示。`msgPlain(m)` 取 AI 文本块（或旧 `t`）。
- **重新生成**：`_debug.regenerate(entry)` 从该条往前找最近的用户提问，切掉其后全部消息，用 `send(text, { resend: um })` 把原提问对象（含附件 / 接力标记）重新挂回线程再跑；失败 / 停止可重试；不新增提问、不经过 before-send 钩子。
- **编辑重发**：切掉该 user 消息及之后内容，把文本与附件放回输入框并聚焦，改完再发。
- **朗读（系统 TTS）**：`speak` 用 `SpeechSynthesisUtterance`（zh-CN 优先；清理 Markdown / 代码块 / 链接后朗读；语速读 `chat.ttsRate` 0.6–1.6×）；消息按钮可手动开关、再点停止；设置 → 对话「自动朗读 AI 回复」（`chat.autoRead`，离线不回放）；发送新消息自动停止朗读。
- **导出 Markdown**：每段对话 hover 出现 `⇩`（`exportConv`），导出 `# 标题 / ## 你 / ## 角色（API·离线） / 思考过程折叠 / ### 工具调用`；`convToMarkdown(cv)`。
- **系统通知**：回复完成且窗口在后台 / 失焦时触发；桌面端走 Windows 原生通知（点击唤回窗口），网页版走 `Notification`（打开开关时申请权限）；设置 → 通用可关（`general.notify`）。
- **自定义指令**：设置 → 智能体 textarea（≤3000 字）追加到系统提示词人设之后，所有角色生效（Agent.buildSystem）；离线人格不读接口，不生效。

**五、插件 M2：`ctx.tools`**
- `LIVE_SERVICES` 加入 `tools`；`ctx.tools.register({ name, desc, params, run })`：必须 `inject:['tools']`、名称 `[A-Za-z_][\w-]{1,31}`、不得与 12 个内置工具或已注册插件工具重名；`run(args)` 可返回字符串 / `{ok, summary, text, path?}` / Promise；出错记日志并返回失败结果；停用 / 热重载自动注销（`notify('tools')`）。
- `Agent` 每次运行把 `PluginHost.toolList()` 转成 function schema 追加到 `tools`，系统提示「可用工具」也列出插件工具；执行时 `PluginHost.isTool(name)` 走 `PluginHost.runTool`（带停止 / 取消 race），否则 `Workspace.runTool`；插件工具卡片默认图标 🔧。
- 内置示例新增「文本统计工具」（`text_stats`，enabled）：字数 / 不含空白 / 汉字 / 英文数字词 / 行数；工坊新增「模型工具」模板；老存档启动时自动补种新内置示例（不覆盖已有 / 已删）。
- 设置 → 智能体显示插件工具列表（名称 / 说明 / 插件 id）。

**六、验证**
- `node --check` 全部 JS（含 `desktop/*.js`）通过；mock LLM（8767）OpenAI 流式 + tool_calls 脚本。
- **Electron 端到端（无头 CDP 9380 + 内置桥接 + 桌宠窗口）`_test25/e_test.mjs` 54/54 全过、0 未捕获异常**：内置桥接 `/fs write·read·edit·list·search`、`run_command`（Git Bash `echo`）、`web_fetch`（抓本机 mock）、`run_js`；工作区弹窗桌面条与真实文件列表；插件工具 `text_stats`、未声明 inject 被拒、自定义工具注册 → 进 Agent 工具表 → 移除后消失；自定义指令进系统提示；浅色 + 强调色、切卡不覆盖用户强调色；mock Agent 调用 `text_stats` 并回填结果、工具卡片与消息操作条渲染、复制提示、重新生成（线程长度不变、重新调工具）、编辑重发（清线程 + 回填输入框）、写网页（真实磁盘 `demo/test.html`）→ 侧栏自动打开预览；导出 Markdown 含工具小节；桌宠窗口 224×256 基准、回复联动气泡、主窗口 → 桌宠 `say` 气泡、单击台词、双击打开工作台、拖动后位置保存、设置页换形象（小西柚）→ 桌宠窗口同步配置、待机说话开关、关闭 / 重新打开桌宠（窗口销毁 / 重建）；全局快捷键注册或自动回退并可重设；通知 IPC 无异常。
- **网页版（无头 Edge 9381 + 静态服务 8765 + mock 8767）`_test25/w_test.mjs` 17/17 全过、0 异常**：无 `WBDESKTOP`、设置 8 组无桌面页、浅色 + 薄荷绿、虚拟盘（OPFS）Agent 调 `text_stats`、写 `demo/test.html` 虚拟盘并自动侧栏 iframe 预览、虚拟盘读回、导出 Markdown、重新生成、深色 + 星云紫、410 窄屏无横向溢出；`file://` 双击打开：插件工具已载入、离线回复 + 消息操作条、虚拟盘（mem 降级）读写、浅色截图、0 异常。
- 截图目检：浅色卡册（蓝 / 橙强调色）、浅色工作台 + 工具卡片 + 消息操作条、浅色侧栏预览（HTML 脚本执行）、工作区弹窗（桌面内置条）、设置外观页 / 桌面与桌宠页、桌宠橘子 / 小西柚、深色工作台（新操作条回归）、410 窄屏。
- 清理：`_test25`、mock / 静态服务 / 无头 Edge / 桌面端测试实例全部退出，8765 / 8766 / 8767 / 9380 / 9381 已释放。
- **诚实限制**：① 桌面端没做安装包（NSIS），直接跑 `desktop/node_modules` + bat（373 MB）；② 托盘菜单、全局快捷键实际按键、Windows 原生通知弹窗、透明区穿透、开机自启注册未在无头会话里逐项目检（仅验证 IPC / 配置 / 窗口创建 / 尺寸守卫，开机自启为避免改注册表未真的打开）；③ 桌宠只做了基本拖拽与悬停穿透，未做多屏不同 DPI 逐屏适配、没有桌宠动作快捷键；④ 浅色主题不含千核市街道 / 对账 / 城池（保留美术配色）；⑤ 侧栏 HTML 仍是单文件 `srcdoc`（外链不加载）；⑥ 朗读依赖系统中文语音包；⑦ 桌面端与网页版 localStorage 不互通（用备份导出 / 导入搬运）；⑧ 插件 `ctx.llm.registerPreset` 仍未开放；M3 目录发现 / 数据包、MCP 连接器、浏览器自动化、PDF / OCR / 生图 / 视频工具、子 Agent、定时任务仍未做。

### 0.16 桌宠换「大肥鱼」+ 修拖大（2026-12-22）

**一、桌宠：像素小猫 → 「大肥鱼」透明动作视频**
- 素材：`desktop/clips/` 里的 25 段 640×360 透明 WebM（待机 / 点击反应 6 / 干活 3 / 拖拽 / 打盹 / 伸懒腰 / 转圈 / 吃饭 / 吃 token / 甩尾 / 泡泡 / 惊起 等）。**0.34 起仓库与 Release 均不再附带这些视频**：`desktop/clips/` 只带一份说明 README，未放视频时桌宠显示原创静态占位图 `desktop/pet-fallback.svg`。
- 渲染：`desktop/pet.html` 改为两个 `<video>` 交叉淡入；窗口基准 `240×330`，视频 640×360 偏移 `left:-206px; top:-18px` 裁到角色 + 顶部 40px 气泡位；命中区避开透明边缘。`pet.js` 重写：`play(name,{loop,startFrac,maxMs})`、`playBase()`（按 dragging/busy/mode 选 idle / drag / workClip / sleep）、`react(name,ms)`（从片段 26% 处起播 ~5 秒后回基础态，避开 10 秒片段的静止开头）、双视频 180ms 淡入、`tick()` 里自动续播被系统暂停的当前动作。
- 状态联动：`busy` → `work_deep_thought`；`tool` → `write/edit/run_js/run_command → work_coding`、其余 → `work_taking_notes`（3.8s 节流 + 台词）；`reply` ok → `clicks_cheerful_wave / clicks_happy_hop / special_blue_whale_appears / clicks_arrival_wave` + 爱心粒子 + **气泡显示回复摘要**（工作台 `notifyDone` 新增 `line`），err → `daily_startled_awake`；`idle` → 回基础；`say` → 气泡 + `daily_attentive_listening`。单击 → 随机点击动作 + 台词；拖动（阈值 9px）→ `drag_dragged_in_midair` 循环；90 秒无交互 → `daily_quick_nap` 打盹 + zzz；待机每 15–30 秒随机小动作；待机 50 秒 + 16 秒无交互偶尔说离线台词。
- 桌宠 AI 说话：`WBDESKTOP.pet.aiSay()` → `pet:ai-say` → 主进程 `requestPetAi()` → 主窗口 `pet:ai-request` → `Workbench.petSayAi()`：取当前角色（未配置则取第一个已配置的）用 `LLM.chatStep` 生成 ≤32 字短句（system 追加「桌面桌宠模式」）→ `petEvent('say',{text})` → 桌宠气泡；未配置 / 出错回离线台词；30 秒超时。入口：桌宠右键「让大肥鱼用 AI 想句话…」、设置 → 桌面与桌宠「让大肥鱼想句话（AI）」。
- 设置 / 菜单：去掉四只猫的形象选择器与右键「形象」子菜单（改为大肥鱼说明）；`settings.js` 文案、快捷键、关于页与 `index.html` 说明同步；`settings.js` VERSION、`desktop/main.js` APP_VERSION、`desktop/package.json` 均 0.16.0。

**二、修「拖一次 / 长按就变大」**
- 复现（Electron + CDP，175% 缩放）：旧版 `pet:move` 每帧只调 `petWin.setPosition()`，实测每次 pointermove 让窗口尺寸 +~1.4 DIP（224×256 → 226 → 228 → … → 236×268），`resize` 守卫 140ms 防抖且只在偏差 >6 DIP 时拉回 → 拖动 / 长按期间越变越大；小拖动留下的 2–3 DIP 永久残留；长按手抖 >5px 就被判成拖动。`fit()` 再按 `innerWidth/224` 把 stage 放大，看起来就是「猫变大了」。
- 修复：`pet:move` 改为 `setBounds({x,y,width:w,height:h})`（每次带固定宽高）；守卫阈值 6→2 DIP、防抖 140→80ms；`pet.js` 拖动阈值 5→9px；新增当前视频被暂停自动续播。实测拖动 14 步 / 长按抖动 12 次，`innerWidth×innerHeight` 始终 241×331（240×330 基准在 175% 缩放下的取整）不变。

**三、验证（Electron + CDP，mock LLM 8771）**
- 15/15 断言全过、0 JS 异常：窗口基准 / 动作视频在播（readyState 4、paused=false、currentTime 前进）、单击台词 + 点击动作、拖动 14 步尺寸不变、松手回基础动作、长按抖动不变大、`busy→work_deep_thought`、`tool→work_coding`、`reply→开心动作 + 气泡=回复摘要`、AI 说话（未配置兜底 / 配置 mock 后气泡=模型回复）、设置页无旧四猫选择器且出现大肥鱼。截图目检：桌宠大肥鱼（伸懒腰帧）、设置「桌面与桌宠」页。
- 抓帧确认 10 秒片段动作在中段（`clicks_happy_hop` 约 5 秒处冒爱心），因此一次性反应从 26% 处起播。

**四、独立预览 & 设计稿**
- 独立的 2.5D 演出概念稿（本地外部目录，未随本仓库发布；+ 两张效果图）：AI 形象 2.5D 选角演出概念稿（纸感高调舞台 / 三层视差 / 3D 倾斜 / 镜头推近 / 光扫 / 粒子 / 10 角色切换），独立目录，未接入主程序、未改程序。
- `03_开放接口与创意工坊.md`：pet-skin / stage-kit / char-3d 三个包格式草案、P0–P3 里程碑、GitHub 可复用项目表（3D / Live2D / 桌宠框架候选）、3D 建模 + 动作 / 神态成本估算（单角色约 20–70 万 tokens 当量 + API ¥5–180；10 角色约 250–700 万 tokens 当量 + API ¥100–800，不含人工与显卡）。
- **诚实限制**：桌宠动作视频需自备（仓库不含）；视频为 10 秒片段，一次性反应截取 ~1/4 起播 5 秒，不是逐动作精剪；未做 Live2D / 3D 桌宠（按规划留给工坊）；桌宠 AI 说话用当前角色接口、无独立人格记忆；`pet-skin / stage-kit / char-3d` 加载器尚未实现（只有格式设计）；2.5D 演出尚未接入选角页。

### 0.17 拖放修复 + 限流 / 断点 + 安全红线（2026-12-24）

**一、拖放（修「文件拖不进去」）**
- 根因：旧版 `drop` 只接 `dataTransfer.files` 并只认图片 / 文本附件，拖文件夹或其它文件落空 / 只弹「暂不支持」；工作区弹窗完全没有拖放处理。
- `Workspace.collectDrop(dt, cb)`：同步取 `dataTransfer.items` 的 `webkitGetAsEntry()`，递归遍历目录（跳过 `node_modules/.git/dist/build/...`，深度 14、上限 1500 文件，标记 truncated）；返回 `{files:[{file, path, top}]}`；无 `webkitGetAsEntry` 时退回 `files` + `webkitRelativePath`。
- 工作台 `handleDropData(dt)`：目录分组 → 定义 `webkitRelativePath` → 复用 `readDirAtt` 生成目录附件（≤30 文件 / 单文件 4k 字 / 总 30k 字，超出跳过并提示）；普通文件走 `addFiles`（图片 / 文本 / 代码），混合拖入都处理。
- 工作区弹窗 `#wsModal .ws-card`：dragenter/dragover/dragleave/drop 高亮 + 导入（`WS_TEXT_RE` 文本 / 代码，≤800KB，最多 120 个；写入当前 `wsCur` 目录并保留子路径；真实桥接写磁盘，虚拟盘写 OPFS / mem）。
- 实测：伪目录树 `proj/{a.js, sub/b.md, skip.bin}` → 目录附件 2 个文件；CDP 原生拖真实目录 `dropdir` → 出现目录附件；工作区弹窗原生拖 `sample_ws.txt` → 导入成功并高亮。

**二、限流重试、降级与超时**
- `llm.js`：`chatStep` 改为 `attempt()` 可重试；429 / 500 / 502 / 503 / 504 / 529 与网络类错误自动重试（默认 3 次；`Retry-After` 秒数或 HTTP 日期优先，否则 1.5s→3s→6s 指数退避，429 最长 45s；网络类封顶 2.5s）；`onRetry({attempt,max,delayMs,status,message})`；**流式已开始吐字后不再重试**；请求超时独立标记 `timedOut`，返回「请求超时（N 秒没有响应）」且 `aborted:false`，不再被 Agent 当成用户停止；错误 meta 带 `status/attempts/retryable`；`describeError` 给 429 加「触发接口限流」。
- `agent.js`：把 `onRetry` 转成等待条「接口繁忙（HTTP 429）· N 秒后自动重试（第 x/3 次）」；当前接口 429 且重试耗尽 → 若 `Settings.agent.fallback`（默认开）且另一个角色配了不同 baseUrl/key/model 的接口，临时把 `apiChar` 换成它的配置继续同一人设 / 上下文 / 本步，消息插入说明块并记 `result.fallback`，workbench 标签「已降级 · XX 接口」；同一轮只降级一次。设置 → 智能体新增开关与说明。
- 实测（mock 8772）：`mock-429-once` + `Retry-After: 0.5` → 等待文案出现、500ms 后成功、mock 记录同 key 2 次请求；`mock-429-always` + 备用 claude 接口 → 回复「备用接口收到」、`fallback.to==='claude'`、界面有降级标签；`mock-slow` 400ms timeout → 超时错误 `timedOut:true, aborted:false`。

**三、上下文压缩与断点续跑**
- `buildContext`：超出设置窗口（`ctxN`）的更早消息不再直接丢弃 → `compactOlder` 生成 ≤1500 字符要点摘要（你 / 角色各截 140 / 120 字，从最近往前取），作为首条 user 消息「更早对话摘要（系统自动压缩…）」；最近 `ctxN` 条保持原样（含附件、工具回放）。
- `agent.js` `compactLoop(messages, 80000)`：每步前统计字符总量，超过预算时把较早工具结果压到 900 字、较早 assistant/user 文本压到 2200 字（保留 system、首条用户消息、最后 8 条），直到 ≤72% 预算；`result.compacted` 计数。
- 断点：`startNext` 给 AI 消息置 `running:true` 并立即保存；`onChange` 每次块 / 文本 / 工具更新调用 `checkpointSave()`（650ms 节流）；正常结束 / 停止 / 出错时 `delete running` 并保存；`cleanThread` 加载时把残留 `running` → `interrupted:true`（不再保留 running）、`cleanBlocks` 把 `state:'run'` 工具改成「执行中被打断」并提示可继续；`replyTags` 显示「上次中断」+「▶ 继续」，点击走原 `data-ag-continue` 发送「继续」，上下文含半截 blocks；顺带修了 `limit` 跨刷新丢失、`cleanThread` 不保留 `limit` 的问题。
- 实测：`mock-slow` 吐第一句后 1.5s 刷新 → 重载后 `interrupted:true`、半截文本保留、按钮出现；切回 `mock-ok` 点继续 → 新回复完成且原中断消息仍在。

**四、安全红线**
- **插件 Key 保护（尽力而为，非强沙箱）**：`plugin-host.js` 新增 `stripForScan`（去注释 / 字符串）+ `scanCode`：识别 `localStorage/sessionStorage/indexedDB`、`document.cookie`、`defaultView/ownerDocument/contentWindow/__proto__/constructor`、`eval/new Function`、`importScripts`、`WBDESKTOP/LLM/Workbench/Workspace/Agent/Settings/PluginHost/PluginStudio`、`window/globalThis/self/top/parent/opener/frames`、`XMLHttpRequest/WebSocket/EventSource/sendBeacon/Worker`、`require()/process.env/...`、`ai-wb-api` 等存储键；未声明 `permissions:['net']` 时 `fetch` 也拒；命中即拒绝加载 / 保存（旧版本保持）；`compile` 把 31 个危险全局作为同名参数传入 `undefined` 做作用域屏蔽，`fetch` 仅在 net 权限下提供受控包装（禁 127.0.0.1 / localhost / [::1] 回环，防插件打本地桥接），`document` 换成只有 `createElement/createTextNode/createDocumentFragment` 的代理；`ctx.ui.openPanel(key)` 取代 `window.PluginStudio`（内置便签、工坊面板模板同步，旧内置便签自动迁移）。
- **桥接命令防护（Node `desktop/node-bridge.js` 与 Python `bridge/agent_bridge.py` 同步）**：`checkCommand` 拒绝格式 / 磁盘分区、关机重启、注册表 / 账户 / 权限修改、taskkill、`curl|wget … | sh`、PowerShell `-enc`、fork 炸弹、chmod 777 /；`rm -rf` 仅允许工作区内相对普通路径（禁 `/`、`~`、`*`、`.`、`..`、绝对路径）；`rd/rmdir/del /s` 同理；扫描 token 阻止工作区外路径（`C:\`、`/etc`、`/c/...`、`..`、`~`、`$HOME/%APPDATA%` 等，放行 `/dev/null`）——返回「危险命令被拦截」「命令访问了工作区外的路径」；既有的路径锁（`safePath` 防 `..` / 符号链接越界）、超时（1–300s 杀进程树）、Origin 白名单不变。
- **审计**：前端 `Workspace.runTool` 包装记录每次工具调用 `{t,name,ok,target,summary,ms}` 到 `ai-wb-audit-v1`（最近 300）；桥接 `auditPush` 记录全部 `/exec /fs/* /fetch /search`（含失败 / 拦截）到内存环 600 + JSONL `auditFile`（桌面端 `userData/bridge-audit.log`，>2MB 轮转 `.1`；Python 版 `~/.pixel-classroom/bridge-audit.log` 可用 `--audit` 改）；`GET /audit?limit=`；设置 → 数据与安全显示最近 12 条、导出合并 JSON、清空前端记录；`/health` 返回 `execGuard:true` 与 `audit` 计数。
- 实测：恶意插件读 `localStorage.getItem('ai-wb-api-v2')` / 访问 `window` / 未声明 net 的 `fetch` 均被拒；正常命令插件可保存运行；桌面端 `rm -rf /`、`cat /etc/passwd` 被拦截，`echo hello017` 正常，写 / 读 `notes/a.txt` 正常，`../secret.txt` 被拒；`/audit` 含 exec / fs/write 成功与失败记录，JSONL 落盘；设置页显示 6 条审计并截图目检。

**五、验证与诚实限制**
- `node --check`：全部 `js/*.js`、`desktop/*.js` 通过；`python -m py_compile bridge/agent_bridge.py` 通过。
- 无头 Edge + 静态服务 8765 + mock 8772：`t1.mjs` 18/18（429 重试 / 降级 / 插件扫描与拒绝 / 审计 / 上下文摘要 / Agent 循环压缩，0 异常）；`t2.mjs` 9/9（文件夹伪目录拖放、工作区拖入、原生目录拖放、断点中断与继续、真实 Agent 工具调用 + 审计，0 异常）；`t3` 超时分类通过。
- Electron 桌面端（CDP 9389 + 内置桥接 + 临时 userData）：`d1.cjs` 12/12（execGuard、命令拦截 / 放行、写入 / 读取、路径穿越拒绝、桥接审计 + JSONL、前端审计、恶意插件拦截、设置审计页渲染，0 异常）；截图目检设置 → 数据与安全 → 工具审计日志。
- Python 桥接单测：`check_command` 对 7 条样例判定正确、`audit_push` 落盘。
- **诚实限制**：① 插件隔离是静态扫描 + 作用域屏蔽，插件仍与工作台同页运行，有决心的攻击者仍可能绕过（0.18 已升级为 sandbox iframe + CSP + postMessage RPC，见 0.18 章节；仍是浏览器内隔离，不是进程级沙箱）；② 命令防护是启发式（挡住常见危险命令与显式越界路径，挡不住 `python -c` 里字符串拼接 / 编码绕过），文件工具才是严格路径锁；③ ~~没有文件系统级自动回滚 / 快照~~（0.18 已实现文件快照 / 回滚，见 0.18 章节）；④ 审计文件是普通 JSONL，不是不可篡改日志；⑤ 前端审计存 localStorage，本机脚本可改；⑥ 上下文压缩是按字符预算的抽取式摘要，不是 token 计数 / 模型滚动总结；⑦ 仍是单 profile（浏览器 / Electron userData 隔离，没有应用内多 profile 切换）；⑧ npm 包安装可借 `run_command` 跑，但没有专门工具 / 依赖隔离；MCP、浏览器自动化、PDF / OCR、子 Agent、定时任务仍未做。

---

## 0.18 新能力与验证（2026-12-24）

**一、真插件沙箱（`js/plugin-host.js` 重写）**
- 每个启用的插件跑在独立的 `<iframe sandbox="allow-scripts">` 里（srcdoc，不透明源，没有 allow-same-origin）：拿不到宿主 DOM / localStorage / cookie / API Key，`eval` / `new Function` 被 CSP 拦，`connect-src 'none'`（声明 `net` 权限才放行 https / http，且 `safeFetch` 拦 127.0.0.1 / localhost / [::1] 回环）。
- 宿主 ↔ 沙箱只走 `postMessage` + 每次加载随机 token：`hello / applied / fatal / log / toast / cmd / tool / btn / panel / preset / store-set / store-remove / open-panel / wb / cmd-run / tool-run / btn-click / panel-mount / panel-unmount / wb-state / event`。`PluginHost` 的 `enable / saveItem / setConfig / importBundle / tryCommand / runTool / emitAsync` 全部异步化，工作台与工坊改为 `await` / `Promise.resolve`。
- 面板类插件（便签 / 工坊面板）渲染在沙箱自己的文档里，宿主 `#plugFrameLayer` 按侧边抽屉的 rect 做「传送门」定位（80ms 同步），点击输入经 RPC 回宿主；停用 / 出错 / 热重载时整帧销毁、注册表清理。
- 静态扫描（`scanCode`）保留为第一道闸门；内置 5 个示例（字数口令 / 叹号改写 / 番茄钟 / 便签 / 文本统计）都在沙箱里跑通。
- 验证：`_cdp018/test_sandbox.js` 22/22（3 个沙箱 iframe、`sandbox="allow-scripts"`、沙箱内 `localStorage` / `document.cookie` 被拦、宿主读沙箱 DOM 得到 SecurityError、异步命令 / 工具 / 钩子 / 按钮 / 面板 / 配置 / 导入导出 / 热重载 / 失败回滚 / 便签输入落库），截图目检便签面板。

**二、文件快照与回滚（Node 桥接 / Python 桥接 / 浏览器虚拟工作区三端）**
- 桥接端快照存在工作区外 `~/.pixel-classroom/snapshots/<id>/`（`manifest.json` + `blobs/0,1…`）：`kind='full'`（手动 / 跑命令前）与 `kind='op'`（写 / 改 / 删 / 移动前自动，只记受影响路径）；同内容写入直接 no-op 不去快照；全量快照与上一份全量内容签名相同则去重复用；保留 40 份 / 80MB，单文件 2MB、全量 600 文件 / 24MB。
- 接口：`POST /snap/list /snap/create /snap/restore /snap/delete`（restore 不传 id = 最新一份；全量恢复会删掉快照之后新增的文件）；`/fs/write|edit|delete|move`、`/exec` 结果里带 `snapshot` id；`/health` 增 `snapshot / snapDir / snapCount`；审计 `auditArgs` 记录 snap 与 mcp 参数。
- 前端 `js/workspace.js`：新增 `vfsSnapAuto / vfsSnapRestore`（虚拟工作区存 `ai-wb-snap-v1`，最多 8 份、单份约 700KB），「🗂 工作区」弹窗新增「文件快照」面板（`#wsSnapMeta / #wsSnapNow / #wsSnapRefresh / #wsSnaps`）：立即快照、点两次确认回滚、删除；Agent 新增 `snapshot_workspace / list_snapshots / rollback_snapshot` 三个工具，系统提示写明自动快照与回滚用法。
- 验证：`test_bridge_snap.js` 20/20、`test_py_bridge_snap.py` 17/17（写 / 改 / 删 / 移动 / exec 自动快照、去重、回滚恢复与删新增文件、审计、`/health`）；`test_e2e_018.js` 34/34 与 `test_vfs_snap.js` 14/14 覆盖弹窗 UI、按钮、三个工具、虚拟工作区与无桥接降级。

**三、MCP 连接器**
- 桥接端（Node `desktop/node-bridge.js` 与 Python `bridge/agent_bridge.py` 同步）：`POST /mcp/start { id, command, args, cwd?, env? }` 启动 stdio 子进程 → `initialize` → `notifications/initialized` → `tools/list`；`/mcp/rpc { id, method, params, timeout? }`、`/mcp/call { id, tool, arguments }`（把 `content[]` 拼成文本，`isError` 透传）、`/mcp/stop`、`/mcp/status`；JSON-RPC 2.0 按行分帧并兼容 `Content-Length`；同一 id 只跑一个进程、最多 6 个、单次调用超时 120s，stderr 留最后 8KB；启动命令只过危险命令拦截（MCP 服务器常在别处，不限制路径）；`command:'__demo__'` 启动内置示例服务器（Node 用 `process.execPath`，Python 用 `sys.executable`）；`node` 命令在桌面端自动改用 `process.execPath` + `ELECTRON_RUN_AS_NODE=1`；`/health` 增 `mcp / mcpCount`；审计记录 `/mcp/*`。
- 前端 `js/mcp.js`（`window.MCPBridge`，配置键 `ai-wb-mcp-v1`）：服务器增删改、连接 / 断开、15 秒轮询状态、自动连接、工具映射为 `mcp__<服务器>__<工具>`（≤64 字符，非字母数字转 `_`）；`Agent` 的 `allToolSchemas / allToolNames` 合并 MCP 工具、循环里 `MCPBridge.isTool()` → `MCPBridge.callTool()` 分发，系统提示加 MCP 说明。
- 设置中心新增「🔌 MCP」页：本地桥接状态、已配置服务器卡片（状态 · 服务器名/版本/协议 · 工具列表 · 命令 · 错误信息 · 连接 / 断开 / 测试调用 / 自动连接 / 删除）、添加表单（id / 名称 / 命令 / 参数（支持引号）/ 工作目录 / 环境变量 / 自动连接）、「一键添加示例服务器」。
- 内置示例：`desktop/mcp-demo-server.js` 与 `bridge/mcp_demo_server.py`（零依赖，工具 `echo / add / reverse_text / now`）。
- 验证：`test_mcp.js` 25/25（Node 桥接）、`test_py_mcp.py` 22/22（Python 桥接）；`test_e2e_018.js` 覆盖设置页按钮、连接、工具表、调用、模拟 LLM 的 Agent 闭环（MCP 工具 + 快照工具）、断开后工具消失、持久化；无桥接时卡片给出明确错误；截图目检 MCP 设置页与工作区快照面板。

**诚实边界（0.18）**
- 插件沙箱是浏览器内的 iframe 沙箱（独立源 + CSP），不是 OS 进程沙箱；拥有 `allow-scripts` 的插件仍可向宿主发 RPC 消息，宿主只按白名单处理。
- 快照上限（40 份 / 80MB / 单文件 2MB）以内才能保证回滚；超大工作区、二进制文件不会进快照；虚拟工作区受 localStorage 限制（8 份、~700KB）。
- MCP 服务器是你显式添加的本机子进程，权限等同你本人；只添加信任的服务器；工具结果会进模型上下文，注意敏感数据；目前只支持 stdio（未做 SSE / Streamable HTTP 与 OAuth）。
- MCP 工具名冲突时后注册者被忽略；服务器中途崩溃后需重新连接（状态轮询会把卡片标成出错）；`run_command` 在桥接模式下跑命令前只做全量快照，虚拟工作区不自动为 `run_command` 快照。

---

## 0.19 新能力与验证（2026-12-24 晚）

**一、多档案（`js/profile.js`，在 `index.html` 中最先加载）**
- 原理：读取 `__wb_profiles_v1` 得到当前档案 id，然后把 `window.localStorage` 用 `Object.defineProperty` 换成代理：`getItem / setItem / removeItem / key / clear / length` 全部按当前档案加前缀（默认档案 `default` 前缀为空 → 老存档原样可读；其它档案为 `p:<id>:`）。所有模块（对话、接口 Key、设置、虚拟工作区快照、插件、MCP、审计、记事本…）零改动自动隔离。
- 元数据与数据分离：档案列表 / 当前档案存在原始 localStorage 的 `__wb_profiles_v1`，不参与导出也不受前缀影响；`WBProfile.exportCurrent()` 导出当前档案全部键（`{type:'wb-profile', v:1, name, keys}`），`importData()` 校验后建新档案写入。
- 限制：最多 12 个档案；默认档案不可删除（可改名）；删除非当前档案会清掉它的全部带前缀键；切换 = 写 active 后 `location.reload()`（会中断正在运行的任务）。环境不允许覆盖 `localStorage` 时 `WBProfile.wrapped=false`，档案页给出降级提示，不假装成功。
- UI：顶栏「👤 档案名」按钮 → 设置 → 档案；设置页列表（当前 / 数据项数 / 占用字节 / 前缀说明）、新建（可勾选「复制当前档案的内容」）、切换、行内改名、删除需点两次、导出 JSON（下载）、导入文件。样式在 `css/settings.css` `.pf-*`。
- 验证：`_cdp019/test_019.js` 28/28（包装生效、默认无前缀、新档案看不到旧数据且写入带前缀、切回数据完好、同名 / 空名拒绝、导出导入复制删除、默认档案不可删、面板与顶栏入口渲染）；截图目检档案页。

**二、定时任务（`js/cron.js`，`window.WBCron`）**
- 规则：`daily`（每天 `time`）、`weekly`（每周 `days` 的 `time`，1=周一…7=周日）、`interval`（每 `minutes` 分钟，从创建 / 上次运行起算）；最多 12 个，存 `ai-wb-sched-v1`。
- 调度：加载后 3.5 秒先 tick 一次，之后每 20 秒 tick；到点的启用任务若 `Agent.isRunning()` 或工作台 `busy` → 延后（不改 `lastRun`，最多每 90 秒提示一次），空闲后再跑；运行流程 = `Workbench.open()` → `Workbench._debug.send(prompt)` → 轮询等 `busy` 变 true 再等回 false（最长 15 分钟）→ 取当前对话最后一条 AI 文本写入 `lastMsg` / `lastOk` / `lastAt`，并发 `WBDESKTOP.notify` 或系统通知 + toast + 插件事件 `cron/done`。「▶ 立即运行」走同一条路。
- 边界：只在工作台开着时触发（桌面端「关闭窗口时最小化到托盘」时页面仍在后台）；应用退出期间错过的时间点不补跑；任务会打开工作台并把提示词追加到**当前对话**；消耗用户自己的接口额度。
- UI：设置 → ⏰ 定时任务：任务卡片（名称、规则描述、启用状态、提示词摘要、下次 / 上次时间、上次结果、停用 / 立即运行 / 删除（两次确认））+ 新建表单（名称、频率、时间 / 间隔、星期多选、提示词；频率切换显隐对应字段）。样式 `.cr-*`。
- 验证：`_cdp019/test_run.js`（定时任务部分 10 项：表单添加与描述、nextRun、间隔 / 每周任务、mock LLM 下 tick 自动运行并把回复写入当前对话、重启后恢复、忙碌时延后且不记为已运行）。

**三、子 Agent 并行（`js/agent.js`）**
- 重构：原 `run()` 拆成 `runCore(opts, hooks)`（不碰全局 `running`，自建 `AbortController`，支持 `parentSignal` 传播停止、`maxStepsOverride`、`noSubagent`）；顶层 `run()` 负责「已有任务在运行」守卫和 `activeStop` 注册。
- 工具 `dispatch_subagent`：参数 `tasks:[{title?, prompt}]`（1–4 个，空 prompt 过滤，`prompt` ≤8000 字）；子 Agent 用当前角色接口、独立 `entry` 与消息、工具表去掉 `dispatch_subagent`、最多 `min(maxSteps, 10)` 步；`Promise.all` 并发；每个子任务结果截断 4000 字，汇总文本含状态 / 步数 / 工具次数 / 用时；工具卡片摘要「子任务 n/m 完成」；子任务里再次调用会被拒绝；父任务停止会 abort 所有子任务。
- 系统提示：工作准则新增第 12 条（何时用 / 子任务描述要自包含 / 不要改同一文件 / 会多花额度）；`PluginHost.BUILTIN_TOOLS` 加入 `dispatch_subagent` 防插件工具重名。
- 顺手修复：`runCore` 在模型没有流式输出、只在 `onDone` 里给 `content` 时，会补建文本块（否则子 Agent 汇总拿不到文本）。
- 验证：`test_run.js` 子 Agent 部分 8 项（一次模型调用触发 2 个子任务：两者并行 `maxActive=2`、子 Agent 工具表无 `dispatch_subagent`、汇总含两个答案、卡片 2/2 完成、父 Agent 最终答复正常、schema 过滤与 4 个上限）。

**四、桌宠缩放修复（`desktop/pet.html` + `pet.js`）**
- 原因：`.vid` 固定 `640×360` 且 `left:-206px; top:-18px`，窗口按 `scale` 变小时只露出视频中间一条、底部被裁掉（腿没了），只有 1.5× 窗口够高能看到整帧。
- 修复：视频移到 `#stage` 直接子节点，按窗口百分比布局（`left:-74.52%; top:0; width:244.44%; height:100%` → 240×330 基准下整帧等比缩到高 330px、宽 586.7px，纵向完整；`#petHit` 用百分比覆盖并置于视频上层）；`pet.js` 用 `--k = innerWidth/240` 等比缩放气泡字号；窗口尺寸变化时 `--k` 跟随。各档（0.85 / 1 / 1.25 / 1.5）现在真正整只缩放。
- 验证：`test_run.js` 用 240×330、360×495、204×280 三个视口量 `.vid` 的 rect：高度均等于视口高、宽高比保持 640/360、大 > 中 > 小、底边不超出窗口。

**五、跨平台（桌面端）**
- `desktop/main.js`：`APP_ROOT` 在打包后取 `resources/app`（开发时仍是上一级）；`applyAutoLaunch` 在非 Windows 只传 `openAtLogin`；新增 `setPetMouse(ignore, forward)` 封装（Linux 不支持 `forward` 时退化为普通穿透，不崩）；macOS 托盘点击交给菜单、退出快捷键用 `Command+Q`。
- `desktop/package.json`：版本 0.19.0；`build` 配置（`asar:false`、`files` 只打桌面端文件、`extraResources` 把前端 `index.html / js / css / assets / bridge / LICENSE` 放进 `resources/app`）+ 脚本 `build:win / build:mac / build:linux / build:all`。需先 `cd desktop && npm i -D electron-builder` 并在目标系统上构建；Windows 未实际产出安装包，macOS / Linux 完全未实机验证，属于「配置与代码就绪」。

**诚实边界（0.19）**
- 档案切换会刷新页面并中断正在运行的任务；导出 JSON 含 API Key 明文；桥接工作区的真实文件不在档案里（快照仍在 `~/.pixel-classroom/snapshots/`）。环境不允许覆盖 `localStorage` 时档案功能不可用。
- 定时任务不是后台守护进程：工作台完全退出时不跑、错过不补；任务占用当前对话与用户接口额度；最小间隔 5 分钟。
- 子 Agent 并行会成倍消耗模型额度、并发写同一文件可能互相覆盖（提示词里已约束）；子任务只回传最终文本和统计，不回传中间工具卡片。
- 桌宠：视频等比缩放后在「中」尺寸下比原来老版略小一点（整帧完整显示换来的）；`--k` 只缩气泡字号，`zzz` 字号不变。
- 跨平台未在 macOS / Linux 实机运行；Linux 下未锁定桌宠不能悬停变鼠标指针（无 `forward`）。

---

## 0.20 新能力与验证（2026-12-26）

**一、大容量存储（`js/store.js` + `index.html` 启动器）**
- 背景：0.19 之前所有数据存 `localStorage`（浏览器上限约 5 MB），深度当主力 harness 用（长对话 + 图片附件 + 快照 + 虚拟工作区）会撞墙。
- 做法：`store.js` 以 `pixel-classroom-store`（IndexedDB，`kv` 表）为后端；启动时 `getAll` 读进内存 Map，首次把旧 localStorage 里 `ai-*` / `__wb_profiles_v1` / `p:<id>:*` 迁进 IDB 并清掉旧键，然后把 `window.localStorage` 用 getter 换成「同步读内存 + 写入排队异步批量落盘」的对象（`getItem / setItem / removeItem / clear / key / length`）；`profile.js` 仍在其后叠一层前缀代理（默认档案无前缀），全部模块零改动。
- 启动顺序：`index.html` 只直接引 `js/store.js` 和一个内联加载器，等 `WBStore.ready` 后再按原顺序逐个注入 26 个 `<script>`（`async=false`，前一个 `onload` 再加载下一个）；只有 3 个模块监听 `DOMContentLoaded` 且都有 `readyState` 兜底分支。IndexedDB 打不开/不可用时 `WBStore.mode='local'`，保留原生 localStorage。
- 限额：`workspace.js` 在 `WBStore.mode==='idb'` 时放宽虚拟盘（单文件 8MB / 总量 96MB）与本地快照（12 份 / 单份 6MB、总取 4MB 文件）；`WBProfile.switchTo` 先 `WBStore.flush()` 再 reload；导出 / 导入备份沿用 `localStorage` 接口。
- 设置页：数据与安全改为「本地大容量存储（IndexedDB）· 浏览器配额约 X」，说明回退行为。
- 验证（`test_store.js`，headless Edge file://）：idb 模式启用、档案代理叠加、写入 6MB 成功（11ms）、重载后 6MB 与聊天存档仍在、新建/切换档案数据隔离、切回默认后数据完好、删除生效、数据页显示 IndexedDB 文案（配额约 10 GB）。12/12。

**二、换封面联动（剧情立绘 / 头像 / 2.5D）**
- `js/characters.js` 末尾新增 `window.charArt(id)`：优先 `CardCover.url(id)`（换过封面即自定义图），否则 `assets/chars/<id>.png`。
- `town.js`（`setPortrait` + 串门/subMode 头像 2 处）与 `city.js`（`ava()` + `setPortrait`）全部改用 `charArt`，`img` 加 `data-char="<id>"`；`app.js` 的 `emitCover(id)` 在原有回调之外，顺手把页面里所有 `img[data-char="id"]` 的 `src` 原地换成新封面 → 换封面后已打开的游戏界面也立即更新。`mind.js / workbench.js / packui.js / settings.js` 原本就走 `CardCover`，不用改。
- `test_features.js` 验证：`CardCover.set → charArt`、页面 `img[data-char]` 原地换图、`reset` 回默认。

**三、2.5D 选角演出内嵌（`stage25d.html` + `js/stage25d.js` + `css/stage25d.css`）**
- 由 2.5D 演出概念稿（本地外部目录，未随本仓库发布）复制改造：`?embed=1` 隐藏页头/说明/页脚、舞台铺满 16:9、默认深色底；角色数据不再写死，改为 `postMessage({type:'wb-s25-init', chars, cur})` 注入，其中 `art` 字段是 `CardCover.url(id)`（含 dataURL）——**换封面后 2.5D 跟着换图**。
- 父页：舞台左下「✦ 2.5D 演出」→ 全屏 `#s25Mask` + iframe；接收 `wb-s25-pick` → `DeckUI.focus(id)` + 关闭，`wb-s25-close` / `Esc` 关闭；`CardCover.onChange` 且演出层开着时重新推送立绘列表；iframe 内 `←/→` 换人、`Enter/Space` 重播上前演出。
- 验证：`test_features.js` 覆盖演出层打开、`charsPayload` 中 `art` 为封面；截图目检（自定义红色封面 → 舞台立绘立即变红）；`test_ui2.js` 验证父页收到 pick 后关闭并切到 Claude（`DeckUI.current()==='claude'`）。

**四、第 28 夜 · 总对账（玩法 / 剧情补完）**
- `duel-data.js` 增加 `NIGHTS[28]`：5 条（余量·三勺米 / 第 1025 格·没写名字的空格 / 第十一件失物·没等到的失主 / 第 1 天的日历 / 一直空着的位置），复用既有词条（`discard1 / noPair / recheck1 / hit1 / turnsMinus`）与收尾行动，标题「第 28 夜 · 总对账 · 明天还来吗」，计 S 评。
- `town.js`：第 28 夜「熄灯夜」渲染新增可选按钮（`data-act="finalaudit"`），仅未对过时显示；`startFinalDuel()` 调 `Duel.open({night:28})`，`finishFinalDuel(res)` 写 `st.audits['28']` / `st.flags.finalAudit`，**不改 `seg`**（对完仍可参加生日会）；对账结果在账本（`auditLine` 标为「第 28 夜 · 总对账」）与终局页显示。不卡主线（可跳过直接生日会）。
- 验证：`test_features.js` 断言 `NIGHTS[28]` 存在 5 条、第 28 夜同时出现「总对账」与「生日会」按钮、点击后进入对账界面；`test_ui2.js` + 截图目检总对账组簿界面。

**诚实边界（0.20）**
- IndexedDB 落盘是异步的：崩溃/强制杀进程可能丢掉最后几十毫秒内还没落盘的写入（正常刷新/关闭前会 flush；`profile.js` 切档案已等 flush）；清浏览器站点数据会同时清掉 IDB。
- 迁移是一次性的：成功迁完后旧 `localStorage` 键被清掉，老版本程序不再能读到新数据（降级要重新导入备份）。
- 2.5D 仍是「单张立绘 + 透视/视差/运镜」的 2.5D 观感，不是真 3D / Live2D；白底封面才能融进纸底，透明或深色封面会直接铺在舞台上。
- 总对账是复用现有 Duel 引擎的可选场，没有独立 CG/新机制（E1/E2/E4/E5 变体开局与第 1 天之后第二 / 三章已在 0.21 补齐）。

---

---

## 0.30 伙伴区进工作台 / 手机扫码传文件 / 伙伴文件拖给 AI / 修 hostStart 报错（2026-12-28 晚）

- **用户反馈**：① 伙伴区移动进工作台里面；② 增加手机扫码传文件；③ 伙伴区里传的文件也能拖动交给 AI 对话框；④ 截图「创建房间失败：Error invoking remote method 'party:hostStart': Error: No handler registered for 'party:hostStart'」；⑤ 同步更新安装包。
- **hostStart 报错根因与修复**：`desktop/main.js` 从 0.29 起来才有 `party:hostStart` 的 `ipcMain.handle`；如果桌面端主进程是在 0.29 代码之前启动的，之后页面被刷新（或新开窗口加载了新 preload / js），渲染层会 `ipcRenderer.invoke('party:hostStart')` 而旧主进程没注册 → Electron 报 `No handler registered`。修复：`main.js` 新增 `ipcMain.on('party:ping', e => { e.returnValue = true; })`；`preload.js` 启动时 `ipcRenderer.sendSync('party:ping')` 得到 `WBDESKTOP.party.available`；`js/party.js hostStart()` 先判 `available === false` 并在 catch 到 `/No handler registered/` 时给出人话提示「桌面端主进程还是旧版本（应用启动后没有完全刷新）：请完全退出应用（托盘图标右键 → 退出）再重新打开」（9 秒 toast）。重新打包后的 0.30 安装包已包含新主进程，正常启动即不会再出现。
- **伙伴区停靠栏（`index.html`、`js/party.js`、`css/party.css`、`js/app.js`、`js/workbench.js`、`js/preview.js`）**：移除 ⋯ 菜单 `#partyBtn`；工作台顶栏新增 `#wbPartyBtn`（👥 伙伴区，激活带 `.on`）；`#workbench .wb-body` 中 `main.wb-main` 与 `aside.wb-panel` 之间新增 `aside#wbPartyDock`（头部标题 + 副标题 `#wbPartySub` + 关闭 × + `#wbPartyBody`）；`Party.ensureUI()` 改为把 `#partyModal.pm-dock-inner` 挂进 `#wbPartyBody`，不再用全屏 modal；`Party.open()` 若工作台没开则先 `Workbench.open()`，若侧栏预览开着则 `Preview.close()`；`hideDock()/toggle()/onWorkbenchOpen()`；`Preview.open/toggle` 打开侧栏时调用 `Party.hideDock()` 互斥；`Workbench.close()` 收面板但不退房间、`Workbench.open()` 若面板仍开则重渲染；`app.js` 浮层锁列表 `#partyModal` → `#wbPartyDock`。停靠栏宽度 `clamp(400px, 34vw, 580px)`、`max-width:54%`，窄窗（≤900px）变右侧抽屉；房间在停靠栏里改成单列（房间文件 / 游戏大厅 / 在线伙伴 在上，聊天在下，`.pm-side` 最大 46vh 自滚）；文件区移到侧栏第一块。
- **手机扫码传文件（`desktop/party-server.js`、`desktop/main.js`、`desktop/preload.js`、`js/party.js`、`js/qrcode.js`）**：房主房间生成随机 16 位十六进制 `phoneKey`；`phoneInfo()` 返回 `{ key, urls:[http://<lan-ip>:<port>/party/phone?k=<key>] }`（只随 `party:hostStart` / `party:status` / `/party/phone/info` 给房主，公开 `/party/info` 不含）；`/party/phone?k=` 返回自包含移动端网页（内联 CSS/JS：`📷 拍照 / 选照片`（`capture=environment`）、`📎 选文件`（multiple）、XHR 上传进度条、`💬 顺手说一句`、已发列表；上传码失效返回 403 提示页）；`POST /party/phone/upload?k=` 与 `/party/phone/say?k=` 用上传码鉴权（恒定时间比较），昵称固定 `📱 手机`，上传后走同一套文件广播 / 下载鉴权；`/party/phone/info`（GET/POST，仅房主）与 `/party/phone/rotate`（仅房主，换新码旧码立刻失效）；`_onUpload/_onSay` 增加 `_phoneActor(url)` 回退。前端 `renderPhone()` 用 `qrcode-generator` 生成 SVG（`createSvgTag({cellSize:4, margin:12, scalable:true})`），显示链接、复制链接、换一张码、收起二维码（收起后房间头部出现「📱 扫码传文件」小按钮）；只检测到 127.0.0.1 时不给二维码并提示检查 Wi-Fi。
- **伙伴文件拖给 AI（`js/party.js`、`js/workbench.js`、`css/party.css`）**：`.pm-file-item[draggable=true][data-pf-id]`，`dragstart` 设置 `application/x-wb-party-file` JSON 与 `text/plain` 文件名、`effectAllowed='copy'`、加 `.dragging`；`workbench.js` `PARTY_DT='application/x-wb-party-file'` 纳入 `hasFiles`（dragenter/dragover/drop 与窗口级监听都认），`handleDropData` 先解析该类型并调用 `receivePartyFile(rec)`：`Party.fetchFile(id)` 取 blob → 图片 / 文本 / 代码走 `addFiles([File])` 变 `img`/`text` 草稿附件；其它类型用 `Workspace.write('伙伴文件/<房间>/<文件名>', base64, {encoding:'base64'})` 落盘后加入 `{k:'file', name, path, sz, mime}` 引用附件；新增 `guessMime / safeFileSeg / blobToB64Any`；`Workbench.receivePartyFile` 对外暴露给「🤖 交给 AI」按钮（`Party.toAI(id)`）与拖放共用。附件类型 `k:'file'` 贯通：`cleanAtt` 持久化、`buildContext` 拼接 `[附件：xxx 已保存在工作区 … 请用工具读取（read_pdf / run_python …），不要假装看过内容]`、`renderAtts` 草稿 chip（`.wb-att-file`）、消息附件 chip（`.att-chip.att-ref`）、`ctxUsage` 草稿估算。
- **版本与打包**：`js/settings.js` / `desktop/main.js` / `desktop/node-bridge.js` / `desktop/package.json` / `bridge/agent_bridge.py` 全部 0.30.0；重打 `desktop/dist/像素教室工作台-安装包-0.30.0.exe`（NSIS）与 `像素教室工作台-免安装-0.30.0.exe`（portable）、`win-unpacked/`；帮助卡与设置 → 关于新增 0.30 条目（0.29 条目入口说明同步）。
- **验证**：① 房间服务单测 22/22（公开 info 无上传码；`phoneInfo`；手机页 200 含房间名/拍照/选文件/上传码、坏码与无码 403；手机上传 → 广播给成员与房主 + 成员可下载；坏码上传 403；手机发言广播 / 坏码 403；`phone/info` GET+POST 房主可、成员 403；`rotate` 成员 403、房主换码后旧码页面与上传均 403、新码 200；普通成员上传不受影响）。② 无头 Edge 29/29（停靠栏在工作台内且主区仍 ≥280px 无横向溢出；旧 ⋯ 入口已移除；stale 主进程 `available:false` → toast 含「旧版本 / 完全退出」且不显示原始 IPC 报错；真实房间 stub 开房 → SVG 二维码 + 手机链接 + 单列布局；真实手机页与手机上传 2 个文件（txt + pdf）→ SSE 进停靠栏且 `draggable`；手机发言上屏；`dragstart` 负载；拖 txt → 文本附件；拖 pdf → 写入虚拟工作区 `伙伴文件/测试房间30/报告.pdf` 32 字节 + `k:'file'` 附件；发消息后 `buildContext` 同时带文本内联与 `read_pdf` 工作区提示、草稿清空；「交给 AI」按钮；换码旧 403 新 200；收起/再显示二维码；预览与伙伴区互斥；关/开工作台后停靠栏隐藏、再点回房间状态仍在；关房回首页；无页面异常）+ 截图目检。③ 真实 Electron 主程序 10/10（`party.available === true`、版本 0.30.0、真实点击打开工作台与停靠栏、真实 `party:hostStart` 返回 16 位 key 与 `http://192.168.1.5:45900/party/phone?k=…` 并渲染 SVG、手机页 200、LAN URL 可取、手机上传经 SSE 出现在停靠栏且可拖、UI 换码、关房、无异常）+ 截图。④ 打包版 `win-unpacked` 冒烟（见下）。诚实边界：手机页与房间同为明文 HTTP（仅局域网 + 12 位随机上传码，拿到二维码的人可上传，可「换一张码」或「收起」补救）；iOS 上「拍照」调用相机、部分安卓会弹相册选择；校园网 / 访客 Wi-Fi 开了 AP 隔离时手机打不开；`read_pdf` 等工具仍仅桌面端 / 具备对应桥接时可用；未做两台真实设备联机测试。

---

## 0.29 伙伴区（局域网房间）/ 联机游戏工坊 / 新图标 / 安装包（2026-12-28）

- **用户需求**：① 做一个「伙伴区」：同一局域网的用户（要有房主设密码之类的保护）加入成为伙伴，聊天、互相传文件资料、一起玩联机游戏；② 游戏工坊因此可以加可联机的游戏（可能比单机大）；③ GitHub 上好像有成熟方案，能借就借；④ 用用户设计的图标；⑤ 删掉应用里借鉴其它产品的表述；⑥ 打包成可以直接发给别人下载安装的形式。
- **方案取舍（为什么没直接引第三方联机框架）**：主流的浏览器联机方案（PeerJS / WebRTC 需要信令服务器、常需公网或 HTTPS；Socket.IO / Colyseus 等要带 Node 依赖或独立进程）与本应用「双击 / 安装包离线可用、零额外运行时、房间只在一个进程里」的目标冲突。因此用 Node 内置模块实现了等价能力：HTTP + SSE 事件流（聊天 / 成员 / 文件 / 游戏消息）、UDP 广播发现、scrypt 口令校验、随机令牌。协议做法（房间发现、令牌、事件广播、房主中继）借鉴了常见局域网联机实现，代码为本项目自写。
- **房间服务（`desktop/party-server.js` 新增，纯 Node 内置 `http / crypto / dgram / fs`）**：`PartyRoom`：`/party/ping`、`/party/info`、`/party/join`（昵称、密码；scrypt + `timingSafeEqual`；重名自动加序号）、`/party/events?token=`（SSE；连上先推当前成员，15 秒心跳）、`/party/say`、`/party/upload`（原始字节流，`X-Party-Name`，≤48MB）、`/party/file/<id>?token=`、`/party/leave`、`/party/kick`（仅房主）、`/party/game`（`create / join / leave / close / msg / get_html`；桌前最多 16 人、房间最多 12 桌；`create` 可携带 ≤2MB 自定义 HTML，`get_html` 只给桌前成员）。成员上限 24、消息留最近 200、文件留 80 个、同 IP 6 次输错锁 60 秒、UDP 发现端口 45888（房主 800ms 广播一次，搜索方监听 1.9 秒；同时向 255.255.255.255 与本机各网卡 /24 广播地址发送）。**只接受私有 / 本机地址**（`isPrivateAddr`：127/10/192.168/172.16–31/fe80/fc00/fd00），公网来源直接 403。房间文件存 `userData/party-files/room-<时间>`，关房删上传文件。`discover({timeout})` 收广播去重返回 `{id,name,host,port,ip,addr,count}`。
- **桌面端主进程 / preload（`desktop/main.js`、`desktop/preload.js`）**：主进程持有 `partyRoom`（最小化到托盘 / 关窗口仍在服务；`before-quit` 关闭）；IPC：`party:hostStart({name,hostNick,password,port})`（密码 <4 返回错误；端口默认 45900–45905 自动找，允许自定义）、`party:hostStop`、`party:status`、`party:discover`、`party:lanAddrs`；preload 暴露 `WBDESKTOP.party.{hostStart,hostStop,status,discover,lanAddrs}`。网页版没有 `WBDESKTOP.party` → 只能作为伙伴加入（UI 会说明）。
- **伙伴区界面（`js/party.js`、`css/party.css`、`index.html`、`js/app.js`）**：顶栏「⋯ 更多」新增 **👥 伙伴区**；`app.js` 绑定入口并把 `#partyModal / #partyGame` 加进 `syncOverlayLock`。弹窗沿用暖纸色卡片风格：
  - 首页：左「我当房主 · 创建房间」（房间名 / 昵称 / 密码 ≥4 位 / 可选端口 + 防火墙提示；网页版禁用并说明），右「加入伙伴的房间」（桌面端「🔎 搜索同一 Wi-Fi 里的房间」→ 附近房间列表 → 点「填地址」；手动填 `IP:端口` / 完整 `http://` 地址；不写端口自动尝试 45900–45905；昵称 / 密码）。记住上次昵称 / 地址 / 房主表单。
  - 房间页：房主看到「邀请伙伴」地址条（`data-copy` 一键复制）；在线伙伴列表（房主可「移出」）；🎲 游戏大厅（开一桌「当前联机游戏」、桌前列表「加入 / 进入」）；📎 房间文件（保存到工作区：`Workspace.write('伙伴文件/<房间名>/<文件名>', base64, {encoding:'base64'})`，无工作区则退回浏览器下载）；聊天区（系统消息 / 气泡、自己的消息右对齐、Enter 发送、自动贴底）；📎 上传多个文件。
  - SSE 掉线 / 房主关房：`EventSource.onerror` 后探测 `/party/info`，连续两次失败即回首页并提示「房主关闭了房间…」；弹窗关闭后连接保留（最小化也能继续收消息，来消息用 `.pm-toast` 轻提示；「离开 / 关闭房间」才真正退出；房主关房会 `party:hostStop`）。
- **联机游戏框架（`js/party.js` 内）**：全屏 `#partyGame`（`.pg-bar`：桌名 / 桌上成员 / 返回 / 房主专属「收桌」+ iframe `sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock"`）。宿主往游戏 HTML 的 `<head>` 注入引导脚本：`window.WBParty = { send(data), onEvent(fn) / on / onMessage, me, table, members, info }`；父页面 ↔ iframe 用 `postMessage({__wbp:1,...})`：`ready`（等 `DOMContentLoaded` 后发，避免游戏脚本还没注册就握手）→ 父发 `hello`（me/table/members）；晚注册的 `onEvent` 会收到一次补发的 `hello`；`table / members / table_gone / msg(game)` 事件实时转发；游戏 `send` → `POST /party/game {action:'msg'}` → 服务端加序号广播给所有人（含发送者），保证顺序一致。
- **内置联机五子棋（`js/party-gomoku.js` 新增，`window.WBPartyGomoku`）**：单文件 HTML（Canvas 15×15 木纹棋盘、星位、渐变棋子、最后一手标记）；桌前成员前两位按加入顺序执黑 / 执白，其余观战；黑先，五连判胜 / 棋盘满和棋；观战点击提示、非己回合提示；房主（开桌人）可「↺ 再来一局」；新加入者由房主收到 `table` 事件后发 `sync`（完整着法回放）；顶部显示「你执黑 / 你执白 / 你在观战」与双方昵称。
- **游戏工坊（`js/gameshop.js`）**：`SLOTS` 新增第 5 项 `party`「🎲 联机游戏（伙伴区）」——默认入口进伙伴区；导入自定义 HTML 后，伙伴区开桌标题 / 内容变成它，并随桌分发给客人（≤2MB）；`setCustom / restore` 通知 `Party.refreshLobby()` 刷新大厅按钮；导入 `party` 槽位不再单独全屏试玩，而是直接打开伙伴区；`openDefault('party')` 打开伙伴区；`.wbgame` 分享 / 分享码自动支持该槽位。
- **新图标**：由用户提供的 1024×1024 图标生成 `assets/icon.png`（512）、`icon-256 / 128 / 64 / 32 / 16.png`、`assets/favicon.ico`（16–256 多尺寸 ICO）、`desktop/icon.png`、`desktop/icon-256.png`、`desktop/build/icon.ico`、`desktop/build/icon.png`。`desktop/main.js` 启动时优先 `nativeImage.createFromPath(APP_ROOT/assets/icon-256.png)`（窗口图标、通知）与 `assets/icon-32.png`（托盘），找不到才回退到原来的程序生成图标；`index.html` 加 `<link rel="icon" href="assets/favicon.ico">`，标题改为「像素教室工作台 · AI 卡册与伙伴区」，主窗口标题改为「像素教室工作台」。
- **文案清理**：`index.html`（插件按钮提示 / 帮助卡 / 工作区说明 / 插件页说明）、`js/workbench.js`（离线人格自我介绍 / 预览页提示 / 注释）、`js/workspace.js`（桥接安装提示）、`js/agent.js`（注释 + Agent 模式系统提示）、`js/settings.js`（智能体页副标题 / 关于页 / 注释）、`js/plugin-host.js`、`js/plugin-studio.js`、`js/preview.js`、`js/llm.js`、`css/settings.css`、`css/workbench.css` 中所有借用品牌字样已移除或改成中性描述（复扫 0 处；独立开发设计文档保留历史对标记录）。
- **打包（`desktop/package.json` + electron-builder 26.18.0）**：`devDependencies` 增加 `electron-builder`；`build` 配置：`asar:false`、`files` 增加 `party-server.js`、`extraResources` 仍把前端（含 `js/party*.js`、`css/party.css`、`assets/**`）复制到 `resources/app`；`electronDist: node_modules/electron/dist`（复用已装好的 Electron 45.8.2，离线可打）；`win.target` = nsis + portable（x64）；`win.icon = build/icon.ico`；`nsis`：oneClick=false、perMachine=false、可改安装目录、创建桌面 / 开始菜单快捷方式（名称「像素教室工作台」）、自定义安装 / 卸载 / 页眉图标、`uninstallDisplayName`、`artifactName: 像素教室工作台-安装包-${version}.exe`、卸载不删用户数据；`portable.artifactName: 像素教室工作台-免安装-${version}.exe`；mac / linux 图标指向 `build/icon.png`（未实产）。构建用 npmmirror 的 electron-builder-binaries 镜像下载 NSIS 组件。
  - 产物（`desktop/dist/`）：`像素教室工作台-安装包-0.29.0.exe`（NSIS，136MB）、`像素教室工作台-免安装-0.29.0.exe`（126MB）、`像素教室工作台-安装包-0.29.0.exe.blockmap`、`win-unpacked/`（`像素教室工作台.exe` + `resources/app/{main.js,party-server.js,index.html,js,css,assets,...}`）。
- **验证**：① 房间服务单测 `t_party_server.js` **21/21**（info、错密码拒绝、加入、重名改名、聊天 SSE 广播、上传 / 下载 / 无令牌 401、开桌 / 加入 / 消息中继 / 非成员被拒、非房主不能踢人、房主踢人、离开、UDP 发现、6 次错密码限速、私有 IP 判断、关房清理文件）。② 无头 Edge 网页端 E2E `t_party_web.js` **46/46**（3 个页面：房主 + 2 伙伴；真实菜单入口、首页、创建 / 加入、错密码提示、附近房间列表、点击填充、成员同步、系统消息、聊天送达与不重复、文件上传广播与保存进工作区、开桌 / 加入 / 座位（黑 / 白 / 观战）、落子同步、观战点击无效、五连判胜、房主专属再来一局、重开同步、离桌 / 收桌、观战被踢出、房间内成员数更新、工坊第 5 槽位、自定义联机游戏 HTML 随桌分发 + 双方 `WBParty` hello、`WBParty.send` 中继、恢复默认、房主关房后客人自动回首页、无页面异常、页面无借用品牌字样）。③ 真实 Electron 主程序 `t_electron_party.js` **18/18**（v0.29 file:// 加载、`WBDESKTOP.party` 暴露、图标文件存在、真实 `party:hostStart` IPC、`/party/info`、`lanAddrs`、`party:status`、外部客人加入真实房间并发消息、界面打开伙伴区、点「创建并进入房间」走真实主进程、邀请地址显示真实 WLAN IP、UDP 发现到该房间、客人加入后房主列表实时出现、客人开桌房主大厅出现、关闭房间后端口关闭）。④ 打包产物冒烟 `t_packaged.js` **9/9**（启动 `win-unpacked/像素教室工作台.exe`：v0.29.0、`appRoot=resources/app`、party API / 五子棋 / party.css / favicon 存在、file:// 加载、`js/party.js` 可读、打包版 `hostStart` 成功、客人加入、`hostStop`、伙伴区首页渲染）。合计 **94 项**。
- **诚实边界**：① 当房主需要桌面端（网页版只能加入）；② 局域网自动搜索依赖 UDP 广播与同一二层网络，部分校园网 / 访客 Wi-Fi 开了 AP 隔离或禁止广播时搜不到也连不上（可以连同一手机热点）；③ 首次开房 Windows 防火墙会询问，必须允许「专用网络」否则别人连不上；④ 房间内是明文 HTTP + SSE（仅局域网、密码只用于进房校验），不是端到端加密，同网段抓包可见聊天与文件；⑤ 聊天 / 文件 / 桌列表只在内存里留最近 200 条 / 80 个，关房不落盘（上传文件在 `userData/party-files/` 暂存并在关房时清理，下载后由用户保存到工作区）；⑥ 文件上限 48MB / 个；⑦ 自定义联机游戏需要自己处理同步（只提供 `WBParty` 收发与 `hello/table/members` 事件，没有断线重连 / 帧同步）；⑧ 安装包与免安装 exe 均**未做代码签名**，Windows SmartScreen 会提示未知发布者；⑨ 安装包已生成并通过了 `win-unpacked` 冒烟，但**本机没有实际走完 NSIS 安装 / 卸载向导**（双击安装的 UI 流程未实测）；mac / linux 产物未实产；⑩ 网页版与桌面端没有做跨机器的真实两台电脑联机测试（都在本机完成，UDP 广播 / 私网校验已在同机与真实 WLAN IP 上验证）。

---

## 0.28 真实浏览器 / Node / Python / 后台任务 / 持久终端 / 产物直达（2026-12-28 上午）

- **用户反馈**：对照「环境实测报告」列出的缺口直接说「给我补上」：① 没有浏览器自动化（之前系统提示只禁无头浏览器、只给了 `check_page` 隐藏 iframe）；② 不能跑 Node / Python 脚本（只能 shell）；③ 没有后台任务与持久终端；④ 没有 snapshot diff；⑤ 不能写二进制 / 读 PDF / 剪贴板 / 整屏截图；⑥ 命令黑名单把 `Get-Date -Format o`、`Format-Table` 误杀；⑦ 回复结尾找不到产物（「还有就是结尾直接给出产物，不然太难找了」）。
- **桌面端桥接（`desktop/node-bridge.js`，0.28.0）**：可选加载 Electron（`BrowserWindow / clipboard / desktopCapturer`），纯 node 环境下这些能力返回「仅桌面端可用」。
  - `/runtime`：`node / python / git / browser(是否有 Electron) / shell / platform` 与版本；Python 探测跳过 `WindowsApps` 存根；Electron 环境下 node 用 `process.execPath + ELECTRON_RUN_AS_NODE`。
  - `/run/node`、`/run/python`：`{ code | path, args, cwd, timeout }`，返回 `{ ok, code, stdout, stderr, timedOut, runtime }`；`node --check` 语法错误能被捕获；Python 用系统 `python/py`（跳过 WindowsApps 假 python）。
  - `/exec`：新增 `cwd`（相对工作区，校验越界）与 `session`（同名会话持久：PowerShell 用 stdin 常驻会话，保留变量与目录；会话出错不退出；不传为一次性命令）。
  - `/job/start|poll|wait|stop|list`：后台任务（独立进程 + 输出落盘 `jobs/<id>.log`），`poll` 返回 `running / exitCode / stdout(增量)`，`wait` 等结束，`stop` 杀进程树（`taskkill /T /F`）。
  - `/snap/diff`：不需要 git 的 unified diff（对比工作区当前状态或指定快照 id）。
  - `/fs/write`：`encoding:'base64'` 写二进制（≤40MB，返回 `binary:true` 与字节数）。
  - `/pdf/read`：自解析 PDF 文本（对象流解析、FlateDecode、ToUnicode CMap、TJ 数组、`Tj` / `'` / `"` 操作符；加密 / 扫描件提示无法抽取）。
  - `/clipboard`：Electron `clipboard` 读写文本（`get / set`）。
  - `/screen/shot`：Electron `desktopCapturer.getSources({ types:['screen'], thumbnailSize })` 截整屏存工作区 `_wb_shots/`，返回路径与尺寸。
  - `/browser/check`：Electron 隐藏 `BrowserWindow`（show:false，1200×800，独立 session 分区），经内置 `/site/` 静态服务加载工作区里的 HTML（相对路径 JS / CSS / 图片按工作区直接可读；虚拟工作区先落临时目录），收集：带行号与来源的 console 日志、`pageerror` / 未捕获异常、失败请求（HTTP 4xx/5xx / 网络错误）、DOM 元素统计、canvas 数量与尺寸、WebGL 是否可用；可选 `eval` 表达式在页面里执行并返回值（可模拟点击后读状态）；`screenshot` 为 true 时存 `_wb_shots/` 截图；支持 `wait_ms`。
  - 命令安全：`checkCommand` 黑名单改为「只在命令位置匹配」——`Get-Date -Format o`、`Get-PSDrive | Format-Table` 不再被当磁盘格式化；工作区外路径检查按管道 / 分号分段，只读探测命令（`Test-Path`、`Get-ChildItem`、`Get-Content`、`where`、`node -v` 等）允许查看工作区外的路径；越界写删、`format`、`shutdown`、下载脚本直接执行等仍拦截。
- **Python 桥（`bridge/agent_bridge.py`，0.28.0）**：对齐 `/runtime`、`/run/python`、`/run/node`、`/exec` 的 `cwd` / `session`、`/job/*`、`/snap/diff`、`/fs/write` base64、`/pdf/read`；`/browser/*`、`/clipboard`、`/screen/shot` 返回 `ok:false` + 中文说明（请用 Electron 桌面端，或改用 `check_page` / `run_node` / `run_python`）；`detect_shell` 与 node-bridge 同逻辑（Windows 优先 Git Bash，其次 PowerShell，再 cmd）。
- **Agent（`js/agent.js`）**：工具 16 → 25：`run_node`、`run_python`、`job`（`action: start/poll/wait/stop/list`）、`browser`、`snapshot_diff`、`memory`（`action: add/list/search/forget/clear`）、`read_pdf`、`clipboard`（`action: get/set`）、`screen_shot`；`write_file` 增 `encoding`（`utf8 | base64`）；`run_command` 增 `cwd`、`session`。系统提示：① 首段注入「运行时能力」行（node / python / git / 浏览器 / shell 与版本），模型据此选工具；② 注入长期记忆最近片段与「记忆」用法；③ 新增规则：优先用专属工具而不是拼 shell 命令、长任务用 `job`、网页验收优先 `browser`（桌面端）或 `check_page`、回复最后单列「## 产物」并写出文件相对路径；④ 权限弹窗「以后都允许此工具」通过 `trustedTool(name)` 放行（`Settings.agent.trustedTools`，上限 20，`askPermission` 先查信任表）。
- **长期记忆（`js/memory.js` 新增）**：`window.WBMemory`，存储键 `ai-wb-memory-v1`，上限 200 条（超出丢最旧）；条目 `{ id, t, text, tags, at }`；`add / list(n) / search(q) / forget(id|q) / clear() / recent(n) / format(n)`；`index.html` 在 `workspace.js` 之前加载。跨档案跟随 `profile.js` 前缀隔离。
- **产物直达（`js/workbench.js`、`css/workbench.css`、`js/markdown.js`）**：每条 AI 回复最下方渲染 `.msg-files`「📦 本轮产物」：从该条 `blocks` 的工具调用参数里提取 `path`，去重并过滤明显非产物（`_wb_shots/` 截图、临时 / 测试文件等），每个文件一个 `.mf-item`（图标 + 文件名 + 类型说明 + 下载按钮）；点文件名 → `Preview.open(path)` 侧栏打开；`.mf-dl` 下载。Markdown 渲染里指向工作区相对路径的链接（`[x](index.html)`、`notes.md`）统一拦截为侧栏预览打开，而不是浏览器跳转 404。权限弹窗新增「以后都允许此工具」绿色按钮（`.wb-perm-btn.trust`），点击后写入 `trustedTools` 并放行本次。消息持久化 `cleanThread` 保留产物所需字段。
- **设置（`js/settings.js`）**：智能体页新增「已记住放行的工具（0.28）」（列出 + 一键清除）与「跨会话长期记忆（0.28）」（条数 + 清空）；关于页新增 0.28 说明；`agent.trustedTools` 默认 `[]`，sanitize 为字符串数组上限 20。
- **帮助卡（`index.html`）**：顶部帮助新增 0.28 条目，说明新工具、命令黑名单修正、权限「以后都允许」与「本轮产物」卡片。
- **版本**：`js/settings.js` / `desktop/main.js` / `desktop/node-bridge.js` / `desktop/package.json` / `bridge/agent_bridge.py` 全部 0.28.0；工具 25 个。
- **验证**：① 网页端无头 Edge UI 测试 27/27（版本、WBMemory 增删查清、新工具与 schema、系统提示记忆注入与新规则、产物 chips 去重过滤 / 点击开预览、Markdown 相对链接开预览、权限弹窗「以后都允许」→ trustedTools → 第二轮跳过询问且工具仍执行、无页面异常）；② 工作台工具层 + 桥接联调 25/25（runtime、系统提示运行时行、run_node / run_python、cwd / 持久会话、job start/poll/wait/list/stop、base64 写、snapshot_diff、read_pdf、browser / clipboard / screen_shot 在网页端的说明、命令护栏不误杀）；③ Python 桥 21/21（runtime、run_python / run_node、cwd / session、job、snap diff、base64、PDF stub、护栏）；④ Electron 主进程内 43/43（runtime、run_node 含 `--check`、PowerShell cwd / `Get-Date -Format o` / `Format-Table` 放行、越界写与 `format C:` 仍拦、PowerShell 持久会话变量与目录保持、错误码与错误后存活、job start/poll/wait/stop/list、snap diff unified hunk、剪贴板读写、browser 页面加载 + console info/error 带来源 + 失败请求 + 断图统计 + canvas/WebGL + 截图存 `_wb_shots/` + 干净页面 + eval 返回值 / 模拟点击后读状态 + `screenshot:false`、`/site/` 正常与越界 404、read_pdf 简单与 Flate+ToUnicode+TJ、screen_shot 存 PNG、base64 写）。合计 116 项。
- **诚实边界**：`browser` 依赖桌面端 Electron（网页版只能 `check_page` 隐藏 iframe）；`screen_shot` 是整屏截图（Electron `desktopCapturer`），网页版无此能力；`clipboard` 仅桌面端；Python 桥无浏览器 / 剪贴板 / 截屏；命令防护仍是启发式（按段判断，不解析引号内语义，可能更保守）；PDF 自解析不处理加密、扫描件、复杂 CMap；`browser` 截图与整屏截图写到工作区 `_wb_shots/`（会出现在文件列表，产物卡片已过滤）；产物卡片从工具调用参数推断，不是从模型回复文本里猜；`trustedTools` 只对会弹窗的敏感工具生效；**Electron 桌面端只做了上述针对性验证（43 项），未重跑 0.22–0.27 的全流程回归**。

---

## 0.27 上下文用量（8K–1M）/ 图片大图 / 预览内联 / check_page（2026-12-27 上午）

- **用户反馈**：① 截断是不是对应「上下文用量」？能不能也做一个，自己选多少 K、从默认 8K 到 1M 自由调；② 图片传过去 / 贴在输入框上点不开查看；③ Agent 说「我没法在这个环境里真实渲染（无头浏览器又慢又容易挂），只做了静态验证」，为什么、能不能解决；④ 预览「果冻 3D 魔方」一直停在「加载果冻中…」转圈。
- **上下文用量（`js/ctxwin.js` 新增、`js/settings.js`、`index.html`、`css/workbench.css`、`css/theme.css`、`js/workbench.js`）**：`CtxWin.MIN/MAX/DEFAULT = 8K/1M/128K`，`norm()` 按 1K 对齐并夹住两端；`sliderTo / tokensToSlider` 用 `8K × (128)^(v/100)` 指数刻度（滑块 0 / 50 / 100 ≈ 8K / 91K / 1M）；token 估算：CJK ≈ 0.68 token/字、ASCII ≈ 0.3/字符、图片 1100/张 + 每条 4 token 开销；`Settings.chat.ctxWindow` 默认 `131072`（sanitize 8192–1048576），设置 → 对话有滑杆 `#setCtxRange` + 6 个预设（8K / 32K / 128K / 256K / 512K / 1M）+ 数值 `#setCtxVal`。工作台输入框工具行新增 `#wbCtx`（小圆环 `#wbCtxRing` + `#wbCtxPct`，≥75% 变橙、≥95% 变红），点击打开 `#wbCtxPop`（按已用量显示 5 类占比 + 每类 token 数：系统提示词 / 工具定义 / 对话消息 / 工具结果 / 输入草稿附件）；滑块 / 预设直接改 `Settings`；外部点击 / Esc / × 关闭；`Settings.onChange`、`renderChat / finishRound / done / renderAtts / 输入 / 工具调用` 都会节流刷新用量环。**窗口真正生效**：`buildContext` 用 `ctxScale = clamp(win/128K, 0.22, 8)` 缩放历史条数 `ctxN`（×0.3–8，3–240）、每条截断上限（按比例，最小 220 字）、更早对话摘要预算（1500×scale，最小 400）、工具回放（28×scale，6–180），最后按 `ctxWin×0.65` token 估算成组裁掉最旧消息；`Agent.runCore` `ctxChars = CtxWin.charsForTokens(win)` → `compactLoop(messages, ctxChars*ctxScale)`；`compactLoop` 新增 `opts.force / trimFirstUser / toolKeep / msgKeep`，预算小于 26k 时默认只保留尾部 4 条；接口返回 400 / 413 / 422 且错误文本命中 `isCtxError` 时把 `ctxScale` 压到 ≤0.42、强制压缩（含首条用户消息）并原地重试同一 step 一次，消息流里插入 note 说明（用户可再调小窗口）。**同类产品的「上下文用量 61.3% · 已用 368K/600K · 600K 上下文·适中」是同一思路**：只是我们换成 8K–1M 可调、按本地中英混合粗估。诚实边界：token 数是估算（与真实计费 / 模型 tokenizer 有偏差）；窗口只决定本地压缩阈值与百分比，模型真正能吃多少仍由接口上限决定，接口报错时会自动压缩重试；`ctxN` 仍作为「每 128K 窗口携带条数」基准。
- **图片附件点开大图（`js/workbench.js`、`index.html`、`css/workbench.css`）**：根因是草稿附件条里的图片只渲染成 22px 缩略图、没有点击处理（发送后的 `.msg-img` 本来能点）。`renderAtts` 给图片缩略图加 `data-att-img` 与「点击看大图」提示；`#wbAtts` 点击委托先判删除按钮再判缩略图 → `openImg(data, name, w, h)`；`openImg` 写入 `#imgCap`（文件名 · 宽×高 · 点击任意处或按 Esc 关闭，发送后的图从 `naturalWidth` 补全），`#imgView` 改 flex 列布局居中 + 说明；`Esc` 在 workbench 全局 keydown 里优先关大图；点背景 / 图本身关闭。
- **预览内联 / 虚拟文件表（`js/preview.js` 重写、`js/workspace.js`）**：新增 `Preview.assemble(path,text,opts)`（`assemble` 也挂在 `Preview` 上）。静态：`<script src>` 内联（保留除 src/integrity/crossorigin/nonce 外的属性，末尾 `//# sourceURL=wb://…`，ES Module 相对 import 记 note 提醒）；`<link rel=stylesheet>` → `<style>`（`media` 保留），`icon` 链接移除；`img / source / audio / video / embed / input[type=image] / track / object` 的 `src / poster / data` → 文件 ≤5MB 转 `data:` URL、否则 blob URL；`<style>` 与 `style=""` 里的 `url()` 相对 CSS 所在目录重写；缺失记入 `missing`（img 填透明 1×1，其余删属性）；`Workspace.list('', 3)` 取工作区非 HTML 文件（前 90 个、≤3MB）建 VFS → blob URL；`<head>` 最前注入 `__wbRuntime`（函数 toString + JSON 配置）：包装 script/link/img/media 的 `src/href` setter、`Element.prototype.setAttribute`、`window.fetch`、`XHR.open`，把相对路径按页面目录解析到 VFS；监听 `error`（含资源失败）、`unhandledrejection`、`console.error / warn`；缓存 `curUrls` 随 `clearBody / close / 换文件` 统一 revoke；`loadCur` 的 HTML 分支 `await assemble` 后再设 `frame.srcdoc`，底栏 `title` 里写内联 / 缺失 / 备注；`docForTab('html')` 返回 `curData.htmlAsm`（新标签页 / 桌面端默认浏览器也能跑本地脚本 / 样式 / 图片）；`_debug.state()` 增加 `asm`。`js/workspace.js` `fileBlob`：桥接 `/fs/download` 对不存在的文件返回 HTTP 200 + `application/json` `{ok:false,error}`，以前被当二进制内容读走（`missing.html` 的 `nope.js / nope.png` 被当成“已内联”），现在检测到 JSON content-type 直接抛错 → `readAll` 返回失败 → 正常进 `missing`。
- **预览右下角「⚠ 预览提示」浮层（运行时）**：`CFG.missing`、脚本 / 资源错误、以及「外链超过 8 秒还没加载完」（从运行时启动就开始计时，不依赖 `DOMContentLoaded`——被 `<head>` 里卡住的外链堵住时它也不会触发）都会生成 `#__wbDiag` 浮层（fixed 右下，可滚动，不影响页面）；外链是否加载完成结合 Resource Timing（`responseEnd > 0`）判断，已加载完的外链不会被误报；只对 `mode:'preview'` 显示。真实「果冻 3D 魔方」`index.html`：内联 `cube-core.js + app.js`，VFS 接管动态 `three.min.js`，`#loading` 终于加上 `.hide`，canvas 正常渲染。
- **`check_page` 工具（`js/agent.js`、`js/preview.js`、`js/workspace.js`）**：TOOLS 加 `check_page { path, wait_ms? }`；`Workspace.runToolInner` 转发到 `Preview.checkPage(args)`。`checkPage` 读取 HTML → `assemble(path, text, {checkId, waitMs})` → 隐藏 iframe（fixed 0,0 1200×800, opacity 0, pointer-events none, `sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"`，同源保证 blob URL 可用）→ 运行时在 `load` 后 `waitMs` 或 `DOMContentLoaded` 后 `waitMs+3800` 兜底时 `parent.postMessage({__wbCheck:id, ...snapshot})`，父侧 `waitMs+4200` 再 `__wbAsk` 询问、`waitMs+5600` 强制收尾、`+9000` 硬顶；`snapshot` 包含 title / readyState / bodyText（前 700 字）/ DOM 计数 / 首个 canvas 尺寸 / WebGL / errors / warns / pending 外链 / 仍可见的加载层（`isHiddenEl` 沿祖先检查 display / visibility / opacity 0）。`formatCheckResult` 输出中文报告 + `{ok, summary, text, path}`（有报错 / 缺失 / 外链卡住 → `ok:false`）。系统提示第 13 条改写为「先用 check_page 真实渲染再交付，不要只做静态检查，也不要启动无头浏览器截图」，第 10 条补充相对路径资源会自动内联；顺带修 `window.CHARS` → `window.CHARACTERS`。
- **验证**：无头 Edge（`_cdp027`，隔离工作区副本 + 自建 http 静态服务 8788 + 本地桥接 8799 + 故意不回包的慢服务器 8797）**32/32 通过**：上下文默认 128K、弹层 5 行 / 5 档、8K↔1M 芯片与滑块端点 / 50≈91K、Esc、设置页同步、用量环跟随设置、`check_page` 在工具表与系统提示、`compactLoop` 小预算、400 上下文超长强制压缩重试一次并成功；草稿图点击开大图（含 160×100 说明）/ Esc / 点背景关；发送后图点击开；`local-ok.html`（内联 css/helper + 动态 `dyn.js` + `fetch('data.json')` + img）通过并实际执行出 `LOCAL_OK / DYN_OK / FETCH_OK`；`missing.html` 报缺 2 个文件；`broken.html` 报 `boom-test` + `ReferenceError` + 加载层仍可见；`hang.html`（慢服务器）报外链超时；真实「果冻 3D 魔方」`check_page` 通过 + 预览 `#loading.hide` + 无诊断浮层；预览 broken/missing/hang 三张浮层截图目检；另有 t4 无桥接 OPFS 虚拟工作区（`site/index.html + a.js + s.css`）通过 + 浅色主题弹层 / 设置截图、t5 外链正常加载 9.5 秒后无浮层误报。诚实边界：只改写经典外链与常见资源属性，ES Module 相对 `import` / Worker / `import()` / WebSocket / Service Worker 不处理（note 提示）；VFS 上限 90 文件 × 3MB（超过走原 URL 可能 404）；跨域外链若 Resource Timing 被清空理论上可能误报；`check_page` 的隐藏 iframe 与页面同源（AI 生成的页面代码可访问本页存储，只用于检查工作区里刚写的网页）；token 为本地粗估；**未跑 Electron 0.27 全流程回归**（桌面端共用渲染层，改的是 `js/*` + CSS + `index.html`，重启桌面端生效；`node-bridge` 仅版本号 0.27.0）。

---

## 0.26 等待条常驻 / 截断自动续写 / 本地分享（2026-12-27 上午）

- **等待条（`index.html`、`css/workbench.css`、`js/workbench.js`）**：`#wbWait` 结构改为 `<b id="wbWaitName">DeepSeek</b><span id="wbWaitAct"> 正在思考…</span> <span id="wbTimer">…</span>`，按钮 `#wbEnterTown` / `#wbEnterMind`（文案「🧠 进入 TA 的脑子 · 夜巡档案（四桩旧案）」），提示改「思考 / 调用工具 / 写回复期间都可以去玩」。`showWait()` 若已在显示（`!hidden && .show && waitInt`）直接返回不重置计时；`waitAct(act)` 确保显示并只改动作文案；`onReasoning` 首次进入思考时 `waitAct('正在思考…')`；`onDelta` / `onChange(text)` →「正在写回复…」；tool `run` →「正在调用 X…」；tool 完成 → `waitAct('继续处理…')`（不再 hideWait）；`onStep` → `setWait(cc.name, label)`。`done()` / `finishRound()` / 离线逐字开始时才 `hideWait()`。
- **思考上限（`js/workbench.js`）**：`const THINK_CAP = 40000; let thinkTotal = 0;` `onReasoning` 累计总长、只存前 40000；`flushThink` 的 `.th-state` 用 `thinkTotal` 并带「（只显示前 N 字，仍在继续生成…）」；`done()` 输出「共 X 字（保留前 Y 字）· 点击展开」。
- **截断（`js/llm.js`、`js/agent.js`、`js/workbench.js`）**：见上方摘要 ③；`LLM._debug.buildRequest` 可直接断言 `body.max_tokens`。
- **本地分享（`js/gameshop.js`、`css/gameshop.css`）**：见上方摘要 ④；`window.GameShop` 新增 `shareText / parseShare / makeShare / downloadShare`；`cleanName` 同时去 `.wbgame`；`imported()` 前先 `closeShare()`；分享码在 `#gsShareCode` 只读文本框内（聚焦自动全选），复制走 `navigator.clipboard` 失败回退 `execCommand('copy')`。
- **验证**：无头 Edge `t_026` 20/20 —— 思考中 `#wbWait` 可见 + 动作文案 + 计时 + 两个入口可见（文案含「进入 TA 的脑子」）；45,000 字思考显示「45000 字（只显示前 40000 字，仍在继续生成…）」且 `msg-think-body` 长 40000；一轮正常收尾后无截断标；截断一次 → 自动续写 1 次拼出「前半段。后半段。」+ note 块 + 提醒消息、最终无截断；永不停止 → 自动续 2 次（共 3 次调用）后标「输出被截断」+「▶ 继续写」；`max_tokens` 默认值 32768 / 16384 / o3 无；假 `fetch` 首次 400(max_tokens) → 自动去掉字段重试成功；分享码与应用内分享面板、`.wbgame` JSON 解析、粘贴分享码导入另一槽位并试玩、全屏条分享按钮；无运行时报错。另测计时器 1.35s →「已等待 1 秒」。截图目检 `a_thinking`、`d_share`。**诚实边界**：截断自动续写上限 2 次（再长需点继续写）；分享码是完整 HTML 的 base64（大游戏码很长，建议发 `.wbgame` 文件）；`max_tokens` 对个别小上限模型可能触发一次 400 重试（自动降级）；Electron 端只是共用渲染层 + 版本号，未重跑桌面端全流程。

## 0.25 玩法工坊 / 夜巡与明天见打通 / 完成提醒 / 预览新标签页（2026-12-27 上午）

- **玩法工坊（`js/gameshop.js`、`css/gameshop.css`、`index.html`、`js/app.js`）**：`window.GameShop`，键 `ai-wb-gameshop-v1`。槽位 `SLOTS`：`town` 千核市：明天见、`city` 第 1 天之后、`mind` 夜巡档案、`ledger` 对账簿。`validate`（空 / 非 HTML / >2 MB 拒绝）、`setCustom`、`restore`、`play / closePlay / isPlaying`、`open / close`、`_debug.{state,reset,origHandlers}`。`play()` 全屏 `#gsPlay`（z-index 96）：`.gs-bar`（`#gsPlayName / #gsPlaySub / #gsPlayRestore / #gsPlayExit`）+ `iframe#gsFrame[sandbox=allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock]`，`srcdoc = html`，`closePlay()` 清空 `srcdoc`；`restore` 后 `openDefault(slot)` 直接回默认。工坊弹窗 `#gsModal`（z-index 104，`#gsSlot` 4 张卡 + `#gsImport` 导入面板：`#gsName`、`#gsFile`、`#gsWsList` 工作区 HTML、`#gsPaste`；`imported()` 先 `close()` 再 `play()` 试玩）。`index.html` 载入 `css/gameshop.css`、脚本池加 `js/gameshop.js`（`city.js` 后）、`⋯ 更多` 菜单加 `#gameShopBtn`；`app.js` `syncOverlayLock` 加 `#gsPlay / #gsModal` 并绑 `#gameShopBtn → GameShop.open()`。
- **互链（`js/mind.js`、`js/town.js`、`index.html`、`css/mind.css`）**：`goTown()`（closeArchive + close → 260ms 后 `Town.open({town:true})`）；异常档案 `.ar-lead` 增「前传旧案」说明 + `#archiveToTown`；`mountCity` HUD 与 `mountScene` HUD 加 `[data-totown]`「🌇 明天见 →」；`mountCity` 返回文案三态（工作台 / 明天见 / 卡册）；`#town` 顶栏加 `#twMindBtn`（`openOldCasesFromTown`，`Mind.openCity('town', cb)`）。
- **完成提醒（`js/workbench.js`、`css/workbench.css`）**：`showDoneNudge / hideDoneNudge / gameLayerOpen / leaveToWorkbench`；`finishRound` 里 `inGame = gameLayerOpen()`（GameShop / Town / City / Mind / Duel / Preview 打开且有当前文件），满足 `inGame || toolsUsed || spent>12s` 即显示 `#doneNudge`；`.done-nudge` 深 / 浅色两套（右上角，`z-index:160`，`.show`）。
- **预览新标签页（`js/preview.js`、`desktop/preload.js`、`desktop/main.js`）**：`docForTab(name, kind)`（html 原样 / md 渲染纸面 / code `<pre>` / image blob）；`openInNewTab()`：桌面走 `WBDESKTOP.app.openPreviewTab`（IPC `preview:open-tab`：写 `userData/preview-open/<ts>-<name>`，最多留 20 份，`WB_NO_OPEN_PREVIEW` 可跳过打开）；网页走 `window.open('','_blank')` + `document.write`，失败退回 blob。
- **验证**：无头 Edge 35/35 —— 工坊入口与 4 槽位、校验、粘贴导入 → 试玩（iframe 内点击计数 0→2）、`Town.open/City.open/Mind.openArchive/Duel.openBuilder` 四处拦截与恢复默认、自定义存档跨刷新仍在、工作区导入、夜巡 ↔ 明天见双跳 5 项、游戏中完成提醒（`#doneNudge.show` 文案含「这一轮完成了」+ 点「回到工作台」收游戏回工作台）、网页版新标签页真实鼠标点击后新 target 内容 `SNAKE-MARK-025`、无运行时报错；Electron 真实主程序（临时 userData、`WB_NO_OPEN_PREVIEW=1`）`openPreviewTab` 返回 `{ok:true,path}` 且文件内容正确。截图目检 `gs_modal / gs_play / t7_nudge`。**诚实边界**：自定义游戏与预览一样带 `allow-same-origin`（能读写本页 localStorage，只导入你信任的 HTML）；`ledger` 只替换账本里的「对账簿」入口，第 7/14/21/27 夜剧情对账与账塔 / 每日小对账仍走默认引擎；工坊不做在线分享 / 市场；桌面端只测了 IPC，未重跑全流程。

## 0.24 自动续段 / 权限四选项 / 桌面端数据持久与迁移（2026-12-26 傍晚）

- **自动续段（`js/agent.js`）**：`MAX_STEPS` 24→48、`MAX_STEPS_CAP` 60→200、`MAX_AUTO_SEG=6`、`TOTAL_HARD_CAP=300`；`autoContinueOn()` 读 `agent.autoContinue`（默认 true）；`runCore` 的 `stepLimit` 拆为 `stepBase` / `hardCap` / `segLimit`；`step >= segLimit` 且未到硬顶时 `seg++`、往最后一条 `tool` 消息追加 `[系统提醒：已经连续调用工具 N 步…已自动进入第 M 段…]`、`emitWait('已连续 N 步 · 自动续段…')`；否则 `limitHit` 文案带「每段 X 步 × Y 段」。子 Agent（`noSubagent`）不续段。
- **权限（`js/workbench.js` + `js/agent.js` + `js/settings.js` + `css/workbench.css`）**：`convAllows` Map（convId → 工具白名单）+ `allowBucket()`，调用 `Agent.run` 传 `allowTools: allowBucket()`；弹窗按钮 `deny / once / conv / all`，`answerPerm` 处理 `conv`（记白名单 + toast）与 `all`（`Settings.set({ agent: { permConfirm: false } })` + toast）；`#wbPerm` CSS 增 `.wb-perm-btn.conv / .all`；系统提示 11.1 与帮助卡文案更新；设置页「先问我」说明更新为四种选择。
- **桌面端数据持久（`desktop/main.js` + `desktop/migrate.js` + `desktop/package.json`）**：`createMainWindow` 改 `loadFile(path.join(APP_ROOT,'index.html'))`；`will-navigate` 用 `file:` + APP_ROOT 判断；移除 `startStatic()` 启动调用；`app.whenReady` 里在 `createMainWindow` 前 `await migrateLegacyData({ userData, log })`；`booting` 标志；`package.json` `files` 加 `migrate.js`。
- **`desktop/migrate.js`**：`scanOrigins`（IDB 目录 `http_127.0.0.1_<port>.indexeddb.leveldb` + Local Storage leveldb 二进制 `127.0.0.1:<port>`，端口 49152–65535）；`collectOrigin`（临时 http server + 隐藏窗口读 `localStorage` 与 IDB `pixel-classroom-store/kv`）；`buildPlan` / `mergeChat`（纯函数：fresh 全量按 mtime 旧→新覆盖、非 fresh 只补缺；对话按 id 合并取较长；只保留 `ai-* / __wb_profiles* / p:*` 键）；`READ_FILE_JS / WRITE_FILE_JS` 在 file:// 临时页操作 IDB kv（原子 clear+put）并同步 localStorage；`legacy-migration.json` 记已迁端口；总预算 8s、并发 3、单源 4.5s；失败端口下次重试。
- **验证**：纯函数单测（T1–T4）；真实 `%APPDATA%` 存储副本集成测试（17 旧来源 → 13 键，11 个 conv 中 3 个有真实对话，`ai-wb-api-v2`、`ai-town-v1`、`ai-card-deck-v1`、插件等找回；幂等 skipped）；Electron 真实主程序（临时 userData）启动：URL=file://、WBDESKTOP 注入、WBStore=idb、桥接 on（endpoint 8766）、写键后重启仍在；无头 Edge 回归 15/15：默认值（maxSteps 48 / autoContinue / permConfirm）、四个按钮文案与截图、本轮对话全部允许后同类不再弹、允许完全访问 → permConfirm=false 且后续不弹、新对话再问、允许一次不记忆、拒绝不执行、B1 4 步上限下 5 步才收尾（无 limitHit、nudge 1 次）、B2 永不停 28 步 limitHit（nudge 6 次）、B3 关闭续段 4 步 limitHit、B4 clamp 200。**诚实边界**：迁移只识别 49152–65535 端口来源；老来源很多时首次启动会多等几秒（之后不再扫）；`台账/档案` 等与旧来源冲突时按「新覆盖旧」取一份，不做逐项合并；打包版未实产；桌面端主程序仅做了启动 + 持久化 + 桥接冒烟。
- 版本：`settings.js` / `main.js` / `node-bridge.js` / `package.json` 0.24.0、`agent_bridge.py` 0.24.0。

## 0.23.1 桌宠显示不全修复 / 完成标复原 / 头像条滚动（2026-12-26 下午）

- **桌宠**：`desktop/main.js` `PET_W` 240→480（`PET_H` 仍 330）；`loadCfg` 一次性迁移 `pet.geoV2`：旧 `pet.x -= (480-240)*scale/2`（角色屏幕位置不变）；`desktop/pet.html` `.vid{left:-11.111%;width:122.222%;height:100%}`、`#petHit{left:20%;right:20%;top:8%;bottom:3%}`、`#bubble{left:16%;right:16%;top:1.2%}`；`desktop/pet.js` `fitScale` 以 480 为 1（迷你档 `--k` 下限 0.68 不变）。
  - 实测：640×360 帧，25 段动作透明像素总范围 x=100..546（15.6%–85.3%）、y=20..336；旧窗口仅显示 x 195..457（30.5%–71.4%）。新窗口显示 x 58..582（9.1%–90.9%）。Electron 独立窗口实测 0.55 档 264×184、1 档 482×332：`shownFrameX` = 9.09%–90.9%，视频在播，截图角色完整。
- **完成标**：`js/workbench.js` `cleanThread` 保留 `steps / secs / toolCalls`；`replyTags` `usedTools = entry.toolsUsed || blocks 里有 k==='tool'`。无头 Edge 回归：注入无 `toolsUsed` 的老消息 → 显示「DeepSeek API · Agent ✓ 本轮完成 · 7 步 · 601s」；加载后存档里 steps=7 / secs=601 仍在。
- **头像条**：`css/workbench.css` `.wb-roster{scrollbar-width:thin; overflow-y:hidden; padding-bottom:4px}` + `::-webkit-scrollbar{height:5px; display:block}`；`css/theme.css` 浅色滚动条；`js/workbench.js` 初始化时 `wheel` 监听（deltaY → scrollLeft，可滚时 preventDefault）+ `rosterReveal()` 在 `renderRoster` 末尾把 `.on` 滚进可见区。无头 Edge 620px 宽验证：clientWidth 600 / scrollWidth 771，dispatch wheel(+140) 后 scrollLeft=140，点最后一位「豆包」后 visible=true。
- 版本：`settings.js` / `main.js` / `node-bridge.js` / `package.json` 0.23.1、`agent_bridge.py` 0.23.1。**诚实边界**：运行中的桌面端要重启才生效（主进程窗口尺寸 + 迁移）；Electron 只单独验证了桌宠窗口，未重跑桌面端全流程。

## 0.23 流式性能 / 权限确认 / 完成状态（2026-12-26 下午）

- **流式（`js/workbench.js`）**：`onReasoning` 只累加 `entry.rs`（上限 16000），`flushThink()` 100ms 合并一次、用 `thinking` 文本节点 `appendData` 增量追加，开头 / 贴底时才 `scrollTop = scrollHeight`；`done()` 前强制 flush。`Agent.run` 的 `onChange` 文本事件改为 130ms 合并（`flushText`），`syncBlocks('text')` 160ms 节流；`paintBlock` 文本块记 `_lastT` 相同跳过。`scrollBottom(force)` + `stickBottom` + `#wbJump`（滚动监听 `onLogScroll`）。`replyTags` 增 `✓ 本轮完成` / `⏳ 进行中`；`entry.steps / toolCalls / secs` 落盘。`startNext` 用 `views: Map(entry → view)` + `activeView()`，切角色重渲染后回调仍更新可见消息。`send` 忙碌时写 `queuedMsg` 并清输入，`flushQueue()` 在 `finishRound` 里换人 / 回填附件后发出。
- **权限（`js/agent.js` + `js/workbench.js` + `js/settings.js`）**：`DANGER = {run_command, delete_file, move_file, rollback_snapshot}`；`askPermission(opts, tc, ctrl)` 依据 `agent.permConfirm`（默认 true）、`opts.confirm`、`opts.allowTools`、`opts.autoApprove`、`ctrl.signal` 决定；`runSubagents` 透传 `confirm / autoApprove / allowTools`。`#wbPerm` 弹窗由 `askPerm / pumpPerm / answerPerm / cancelPerm` 管理；`stopReply`、`finishRound`、`close` 会取消并拒绝挂起请求；`cron.js` 传 `{ autoApprove: true }`。
- **待办提醒（`js/agent.js`）**：每步工具执行完后，若清单 `done < total` 且最后一个工具不是 `update_todos`，在最后一条 `tool` 消息末尾追加系统提醒。
- **忙碌不锁死**：`setBusy` 不再禁用值班同事 / 思考按钮 / 发送按钮、不 `locked`；`selectChar` 去掉 `busy` 拦截；`syncWho` 状态栏追加「正在干活…」；`setThinkChoice` 只拦当前干活的那位。
- **进程与提示**：`desktop/node-bridge.js` `opExec` 显式 `stdio:['ignore','pipe','pipe']`、超时 `taskkill /T /F` 后 1.8s 强制 `finish(-1)`；`bridge/agent_bridge.py` `op_exec` 改 `Popen + communicate(timeout)`，超时 `taskkill /PID /T /F`（POSIX `kill`）再收尾；系统提示新增第 13 条无头浏览器提醒、第 4 条待办要求加强、第 11.1 条权限说明。
- **样式（`css/workbench.css`）**：`body.wb-open` 隐藏并暂停舞台 / 背景动画；`.wb-jump`、`.msg-tag.done`、`.wb-perm-*`。
- **验证（无头 Edge + 模拟 LLM 流式）**：700 段思考（≈40k 字，截到 16k）+ 300 段正文流式期间 rAF 帧间隔 max 17ms / p95 17ms；日志上翻后 `scrollTop` 保持 120、`#wbJump` 出现、点击回底；思考框上翻 `scrollTop=0` 保持不被冲走；权限弹窗：点「允许一次」前工具未执行、允许后执行且 meta 出现「✓ 本轮完成 · 2 步 · 1s」；「拒绝」不执行并回填拒绝说明；两个命令点「本轮内都允许」只弹一次；关闭 `agent.permConfirm` 不弹窗直接执行；待办提醒出现在下一次调用的 tool 消息里，清单从 0/2 更新到 2/2；忙碌中切到 Claude 后正在流式的 DeepSeek 回复仍在可见行持续增长；忙碌时回车排队在本轮结束 0.1s 后自动发给当时选中的 Kimi；`settings.js` 智能体页出现新开关。`node --check` / Python AST 语法通过。**诚实边界**：权限只覆盖 4 个敏感工具（write_file / edit_file 仍直接执行，靠快照兜底）；无头浏览器只是提示 + 确认框，不硬拦；Electron 桌面端只改了版本号与 `node-bridge.js` 超时逻辑，未重跑 Electron 全流程。

## 0.22 界面精简与 2.5D 全屏修复（2026-12-26）

- **顶栏结构**：`index.html` 顶栏改为 `brand | counter + sep + #workBtn + #townBtn + sep + .top-icons(#s25Btn/#packBtn/#plugBtn/#profileBtn/.more-wrap(#moreBtn/#morePop))`；`css/style.css` 新增 `.top-sep / .top-icons / .icon-btn / .ghost-btn / .more-pop / .more-row / .more-sec` 与响应式（≤1040 收窄档案名、≤860 只留头像、≤560 隐藏档案按钮与分隔线）；`css/theme.css` 增浅色覆盖（含 `#townBtn` 浅色文字对比度）并删掉 `workbench.css` 里旧的 `#soundBtn/#autoBtn` 隐藏规则。
- **交互**：`js/app.js` 用 `#moreBtn / #morePop` 统一菜单（`setMore`；点外面 / Esc 收起；打开时不自动轮播），`#soundBtn` 变开关（`syncSoundBtn` 写开/关 + `#soundSec.off`），`#autoSw / #autoSpeed / #autoChips` 复用原逻辑（`autoSecOf()`）；`#archiveBtn / #helpBtn` 在菜单内点击后自动收起；`#s25Mask` 纳入 `syncOverlayLock`。`js/packui.js` / `js/plugin-studio.js` 改为图标 + `.cnt` 角标渲染，插件自定顶栏按钮改插到 `.top-icons` 之前（`#plugCount` 为 0 时隐藏）。
- **2.5D**：`css/stage25d.css` 重写为全屏层（`#s25Mask` inset:0、`.s25-box` 100vw×100dvh、无圆角无边框），`js/stage25d.js` body 类改 `s25-lock` 并同步 overlay 锁；`stage25d.html` embed 模式 `.wrap` 相对定位、`.scene` 绝对铺满、`#btnZoom2` 右上角按钮、`select()` 改为只滚头像条、`drawFx` 空角色守卫、`overflow:clip`。
- **验证**：CDP 无头 Edge 1440×900 / 1280×720 / 1024×768 / 820×800 / 480×800 / 390×760 无横向溢出；深/浅主题截图目检；更多菜单开关、音效 / 轮播 / 玩法 / 异档 / 卡包 / 插件 / 档案入口、2.5D 全屏 1440×900、选人回写卡册（`DeckUI.current()` → `gpt`）、Esc 关闭均通过；豆包（第 10 位）切换不再左移。

## 0.21 新能力与验证（2026-12-26 晚）

**一、每张卡牌 2.5D 动态（`js/app.js` + `css/style.css`）**
- 卡片 DOM 新增 `.aura`（accent 双色光晕）与 `.sheen`（斜向扫光）；`updateGlare()` 改为 2.5D 驱动：鼠标在当前卡 ±110px 内时写入 `--tx / --ty`（-0.5..0.5）、`--rx = -ty*9deg`、`--ry = tx*11deg`、`--gx / --gy` 并加 `.dyn-tilt`，离开、切卡、拖拽、窗口失焦即回正。
- CSS：`.card-inner` 用 `rotateX(var(--rx)) rotateY(var(--ry))` + 动画 `cardFloat`（6.4s 上下 7px）；非当前卡 `cardFloatSm`；`.art img` 反向平移 18/13px 并 scale 1.07，`.badge` / `.info` 正向浮动，`.shade` 跟随，`.glare` 跟随鼠标；`.aura` 9s 呼吸，`.sheen` 5.6s 掠过高光；`prefers-reduced-motion` 全部停用。
- 验证：无头 Edge 派发 pointermove 后当前卡 `--rx=1.81deg / --ry=2.74deg`、class 含 `dyn-tilt`、`animationName` 为 `cardFloat` / `cardSheen`；截图目检倾斜与视差正常。

**二、「第 1 天之后」完整三章 / 十人后日谈 / 新居民 / 沙盒（`js/city-data2.js` + `js/city.js`）**
- 状态升级 `city.v = 2`：新增 `rings{r2,r3}`、`new{}`、`joined{}`、`todayVisitor`、`visitorSeen`、`festival{last,count}`、`postSeen`、`policyHist` 与阶段旗标 `ch2Intro/ch2Done/ch3Intro/ch3Done/registered/sandbox/variantDone/who`；旧存档由 `ensureCity` 自动补全。
- 第二章《长大》：第 29 天晨会 `checkMilestones` 播放开卷；第二环 6 块地（花费 + 城望门槛 + 每日产出/城望/访客加成）在城图直接点击建造（花 1 醒）；每日 `settleMorning` 按 `rollVisitor` 生成外来者（第 3 天必出 / 其余按概率 + 桥与公告栏加成），晨会卡片可「接住 / 婉拒」；条件 = 二环 6 块全建 + 城望 ≥60 + 访客 ≥2 + 第 100 天 → 章末《钟楼第一次走到第 100 天》→ `chapter=3`。
- 第三章《当家》：第三环 4 块地；`ch3Ready` = 十店三级 + 十人记得 ≥4 + 城望 100 + 三环 4 块 → 夜醒出现「终章 · 大型合议审计」（Duel 自定义 3 条目：全城账目 / 该户可拆借或低效户 / 最后一页批注）→ 结算后「自己当家 / 登记为标准节点」二选一（登记：城望 +5、产出 +5%；`toggleRegister` 可在账本随时改）→ 章节推进为终章无尽沙盒。
- 沙盒：每 28 天轮换四季（各自 +产出 / 城望）；城市性格按 `policyHist` 累计（最高 ≥2 生效，否则均衡）；每 14 天可办一次节日（3 选 1，花资源换城望 / 疲劳 / 记得）；旧案重读入口 `Mind.openCity`。
- 后日谈：`POST_TALK` 十人 ×（2 级后日谈 / 3 级后日谈 / 市长小剧场），地点「📖 后日谈」列出解锁 / 已读状态；2 级需店 2 级、3 级需店 3 级、市长小剧场需记得 ≥3；阅读不耗醒。
- 新居民：城门登记处建成后出现地点「🛂 城门登记处」，2 张数据卡「星枢 / 阿眠」→ 花 1 醒登记（序章对白、送记得 +1、开专属小铺）；小铺可调班 / 升级（2→3 级需城望与记得）/ 强制休息，产出并入 `calcProduction`，夜市「找人聊聊」同步加入；`newDef` / `ava` / `setPortrait` / `lineHtml` 均支持新居民（SVG 风格 emoji 头像）。
- 验证：`test_city21.js` 45/45、`test_ui21.js` 9/9（含结局页变体按钮、城图点击建造、截图目检第二章城图与后日谈面板）。

**三、变体开局 E1 / E2 / E4 / E5（`town.js` + `city.js`）**
- E1 / E2 / E4 / E5 结局页在无进行中城市时显示「走进变体「…」→」按钮 → `City.open({variant, who})` 用 `freshCity(variant, who)` 建城并播变体序章；顶栏显示「变体 · 名称」，目标 / 进度来自 `goalSummary`。
- 规则差异：E1 初始资源少、目标市库 40 + 全员记得 4；E2 初始资源少、只开放 1 块第二环地、城望获取 ×2、目标城望 80；E4 零资源、无周审计、16 政令全解锁（一天可换一次）、目标城望 60；E5 只保留所选街坊一家店（其余为「门那边还有 9 位」），午醒「写信接一位街坊」花纸 2 + 核币 2 接人（每人专属重逢台词），接出 ≥3 位达线。
- 变体达成 → 播放达成章末 → `variantDone + sandbox`，城市转入「第 1 天」外观并开放四季 / 节日，仍可继续接人（E5）。
- 验证：`test_city21.js` T11–T14 12 项、`test_ui21.js` E1 / E4 / E5 按钮与进入流程。

**四、对账续作 & 二周目（`town.js` + `duel.js`）**
- `Duel.open` 新增 `note`（自定义对账的摘要区说明）；`每日小对账` 一天一条、压力随天数（5–8）、第 3 夜后可带收尾行动，驳回首次口粮 +1；`账塔 100 层` 目标下一层、压力 5+floor/3（上限 18）、每 5 层装订票 +1、偶数层口粮 +1、失败不掉层；账本显示「账塔 X/100 · 小对账累计 Y 次」并新增两按钮与「🗂 旧案重读」。
- 二周目：`resetAll` 保留结局图鉴并 `round+1`，账本 / 结局页显示「第 N 轮」，重新命名时显示轮回提示文案；`dailyWins / dailyDay / tower` 存在 `st.duel` 内。
- 验证：`test_tower.js` 6/6（小对账首胜口粮 +1、同日不重复、账塔记录最好成绩与尝试、账本按钮渲染）。

**诚实边界（0.21）**
- 2.5D 是 CSS 3D 倾斜 + 分层视差的「纸片 2.5D」，不是 3D 建模 / Live2D；低端设备上 10 张卡同时浮动光扫可能略增耗电。
- 章节推进要求真实走满 100 天（第二章章末在 day ≥ 100）；调试可用 `City._debug.goto(100,0)` + 补资源验证，正常游玩节奏较慢。
- 新居民仅有 emoji 头像与文字数据卡（无独立立绘）；后日谈 / 新居民 / 访客文本均为本次新写，未做语音。
- 夜巡档案（0.7）仍是原来 4 条街 / 4 桩案子的完整设计，未扩成 10 条街；E3 的「十心愿」仍沿用失物 ≥8 + 十人记得 ≥2 + 旗标的等效条件；E1/E2/E4/E5 变体只共享公共建筑 / 沙盒骨架，没有各自专属三章剧情。
- 合成同时段仅用无头 Edge 验证，未在桌面端 Electron 实机点完三章全流程（同一套前端代码，Electron 冒烟未重跑）。

---
