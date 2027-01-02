# Tonari 0.35.0 · 你干活，它也干活；你等它，就来局牌

> English: [README.en.md](README.en.md) · 日本語: [README.ja.md](README.ja.md)

**把 10 位 AI 各接各的 API，装进一本二次元卡册，再配一个真能动手干活的 Agent —— 等它写代码的时候，你可以在旁边玩《千核市：明天见》，或者拉同学来一局联机五子棋。**

> 🎞 **此处有动图**（13 秒：卡册 → 工作中插话 → 千核市）。GitHub 图片加载较慢：如果这里显示空白，说明它还在后台下载，请等 1–2 分钟，下载完会自动出现。

![Tonari 演示：卡册 → 工作中插话 → 千核市](docs/screenshots/demo.gif)

![Tonari 卡册](docs/screenshots/deck.png)
![Tonari 工作台](docs/screenshots/workbench.png)
![Tonari 伙伴区](docs/screenshots/party.png)

> 动图与截图取自干净 clone（不含原立绘，卡面是本仓库自带的原创占位立绘）；换自己的 3:4 立绘只需把同名 PNG 放进 `assets/chars/`，代码不用改。

## 和「又一个 AI 聊天客户端」有什么不一样

| | 常见的 AI 聊天客户端 | Tonari |
|---|---|---|
| 角色 | 一个模型一个会话列表 | 10 位角色卡，每位各接各的 API、各有脾气；还能抽成「卡包」，让 2–4 位 AI 接力 / 交叉验证 |
| 干活 | 以聊天和问答为主 | 多步 Agent：读写工作区文件、改代码、跑命令 / Node / Python、搜网页、MCP 连接器；工具调用都是可见的卡片，敏感操作先问 |
| 干到一半 | 要么等它写完，要么整个停掉 | **直接按回车插话**：正在写的半句留着，马上按你说的改，新气泡接着写（`Alt+Enter` 才是排队） |
| 等它的时候 | 干等，或者切走 | 旁边就能玩：《千核市：明天见》28 天剧情、夜巡卡牌构筑、联机五子棋，也能把自己的网页小游戏拖进来 |
| 联机 | 基本没有 | 局域网**伙伴区**：开房聊天、传文件、手机扫码传图、联机五子棋（落子自动存档、人数不限） |
| 扩展 | 少，或者要改源码 | **插件工坊**：写一段 JS 就能加命令 / 钩子 / 面板 / 工具，保存即生效，跑在 iframe 沙箱里，出错自动回滚 |
| 数据 | 多半要账号、走云端 | 纯本地：Key、对话、存档都只在你这台电脑（Key 明文存本机，公共电脑请勿保存） |

> 也有短处：原始立绘与桌宠动作视频不含（版权原因，仓库用原创占位图）；游戏剧情目前只有中文；Windows 以外未实测。详见下方「诚实边界」。

## 组卡包 · 拖卡接力 · 伙伴区（27 秒）

> 🎞 **此处有动图**（27 秒：抽卡组包 → 拖卡跨 AI 接力 → 局域网伙伴区）。同样，显示空白时请耐心等 1–3 分钟（这条有 4MB，加载完会自动出现）。

![抽卡组包 → 拖卡让下一位 AI 接力 → 局域网伙伴区](docs/screenshots/demo-team.gif)

- **抽卡组包**：在卡册里把 2–4 位 AI 抽进一个卡包（比如 `DeepSeek × Claude × Qwen`），起个名字；之后换任何对话都能一键带上这组人。
- **拖卡跨 AI 接力**：在工作台把卡包里的卡**拖到某条回复上**，下一位立刻接着上一位的结果继续（同一段对话，上下文都在；拖到输入框则是换 TA 接话）。也可以开「群聊」，发一句让几位依次回答。
- **局域网伙伴区**：同一 Wi-Fi 下开房，把地址 + 密码发给同学就能加入——聊天、传文件、手机扫码传图，再开一桌联机五子棋（落子自动存档、人数不限）。

> 动图里的界面是中文的；英文界面在 设置 → 通用 → 界面语言 里切换。动图为脚本演示：加入的同学与落子由脚本代打，邀请地址是示例 IP。
>
> **🛟 第一次用 / 不会申请 API？看 [API_GUIDE.md](API_GUIDE.md)（新手使用指南）**：下载安装 → 各家 API Key 怎么申请（DeepSeek / 硅基流动 / 通义千问 / 智谱 / Kimi / 豆包·火山方舟 / OpenAI / Claude / Gemini / Grok / OpenRouter / Ollama）→ 常见报错对照表。
>
> **遇到问题？先在工作台里问 AI**：接上 API 后它不只是聊天——能读工作区、打开设置、查报错、改文件、跑检查，大部分使用问题直接在工作台里跟它说就能解决（比如「接口报 401 帮我看看」「怎么让同学加入伙伴区」）；它自己没接通或软件打不开，再来 GitHub 的 Issues 提问题（附截图与报错，别带 API Key）。
>
> **📥 下载**：安装包在本仓库 **Releases**（`Tonari-Setup-0.35.0.exe` / `Tonari-Portable-0.35.0.exe`），仓库只放源码、由 Actions 自动打包；也可以 `cd desktop && npm ci && npm start` 从源码运行。
>
> **⚖️ 许可边界**：源码与项目原创内容以 MIT 发布（版权人 `Tonari contributors`）；仓库与官方安装包**均不包含**版权不明的卡册立绘与第三方桌宠动作视频——缺省显示本项目原创的占位图，可自备素材替换（详见文末「素材与开源说明」与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。

## 它有什么

- **每个 AI 各接各的 API**：OpenAI 兼容 / Anthropic / Gemini 三协议，10 位角色卡（DeepSeek / Claude / GPT / Gemini / Grok / GLM / Qwen / Kimi / 文心 / 豆包），没配 Key 也能用离线人格。
- **真 Agent**：多步工具循环（读 / 写 / 改文件、跑命令、搜网页、本地桥接、MCP 连接器）、权限确认、文件快照回滚；**0.34 起可中途插话**（干活时直接回车 = 插话，`Alt+Enter` = 排队）。
- **二次元卡册与协作卡包**：3D 卡牌、2.5D 动态立绘；把 2–4 位 AI 的卡抽成「卡包」，拖进对话让它们接力。
- **玩游戏等回复**：内置《千核市：明天见》28 天剧情、夜巡卡牌构筑对局和通关后的城市经营，也可导入自己的网页小游戏。
- **局域网伙伴区**：同一 Wi-Fi 下开房聊天、传文件、联机五子棋（落子自动存档、人数不限），手机扫码传文件。
- **自由插件**：在插件工坊写一段 JS，注册命令 / 钩子 / 面板 / 工具，保存即生效，出错自动回滚；插件跑在 iframe 沙箱里。
- **桌面端（Electron）**：透明置顶桌宠、系统托盘、全局快捷键、内置本地桥接；纯网页版也能直接双击 `index.html` 运行。

## 文档导航

| 文档 | 内容 |
|---|---|
| [API_GUIDE.md](API_GUIDE.md) · [API_GUIDE.en.md](API_GUIDE.en.md) | 新手安装 + 各家 API 申请步骤 + 报错对照表（中 / 英） |
| [CHANGELOG.md](CHANGELOG.md) | 版本变更 |
| [RELEASE_NOTES_v0.35.0.md](RELEASE_NOTES_v0.35.0.md) | 本版发布说明 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 贡献指南与开发环境 |
| [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | 安全边界 · 行为准则 |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | 第三方组件与素材声明 |
| [OPEN_SOURCE_GUIDE.md](OPEN_SOURCE_GUIDE.md) | 维护者发布手册 |
| [docs/HOW_TO_PLAY.md](docs/HOW_TO_PLAY.md) | 怎么玩、画风与成本、文件结构、下一步 |
| [docs/HISTORY.md](docs/HISTORY.md) | 0.7 以来的逐版本开发记录（约 200KB，长文） |

> 完整玩法 / 文件结构 / 下一步见 [docs/HOW_TO_PLAY.md](docs/HOW_TO_PLAY.md)；0.7 以来的逐版本开发记录见 [docs/HISTORY.md](docs/HISTORY.md)。

---

## 诚实边界

- **平台**：Windows 10 / 11 x64 实测；macOS / Linux 有打包配置但未实机验证。安装包未签名，SmartScreen 会提示「未知发布者」。
- **命令防护是启发式**：规则拦截 + 权限确认，**不是 OS 级沙箱**；「完全访问」与「以后都允许」会放大风险，请按需授权。
- **数据与网络**：纯本地存储（网页版 IndexedDB / localStorage，桌面端 userData）；API Key 明文存本机；伙伴区是局域网明文 HTTP + SSE，仅适合同一 Wi-Fi 内的可信同学。
- **网页版 vs 桌面端**：`read_pdf`、`browser`、`clipboard`、`screen_shot`、内置桥接等仅桌面端；网页版可双击 `index.html` 运行，文件读写走浏览器虚拟工作区（OPFS / localStorage）。
- **游戏**：剧情目前仅中文；联机五子棋之外的网页小游戏需自行处理同步（无断线重连 / 帧同步）。
- **测试**：仓库自带最小自动化测试（`node --test tests/*.test.mjs`）与仓库自检（`node scripts/check.mjs`）；完整人工回归记录见 [docs/HISTORY.md](docs/HISTORY.md) 与 [CHANGELOG.md](CHANGELOG.md)。

---

## 素材与开源说明（0.34 起仓库不含受限素材）

- **代码**：以 **MIT** 协议开源（见 `LICENSE`）。`js/qrcode.js` 为 qrcode-generator 1.4.4（MIT，已保留版权头）。
- **不进仓库的素材**（`.gitignore` 已排除；本机照常保留，只是不推到 GitHub）：
  - `assets/chars/*.png`：裁切自网友整理的「AI 娘形象对照图」，版权归属不明，仅作本地演示与个人学习。公开仓库请换成自制 / 已授权立绘：保持 3:4、同名放入 `assets/chars/` 即可，代码不用改（说明见 `assets/chars/README.md`）。
  - `desktop/clips/*.webm`：桌宠动作视频，**仓库与 Release 都不附带**（`desktop/clips/` 只带说明 README）；缺省时桌宠显示原创静态占位图 `desktop/pet-fallback.svg`。想让它动起来，把自备的透明 WebM 按 README 里的文件名放进去即可。
- **自有的素材**：`assets/bg/*.jpg` 为本项目用 AI 生成的 5 张场景；音效全部由 `js/audio.js` 现场合成；界面元素由 CSS / 内联 SVG 绘制，无外部字体。
- **缺立绘兜底**：仓库不含 `assets/chars/*.png` 时，前端捕获 `<img>` 加载失败并自动换成 `assets/chars/_placeholder/*.svg`（本项目原创几何占位图，MIT，由 `scripts/make-placeholders.mjs` 生成），干净 clone 不破图。
- **发版方式**：仓库只放源码（不含 `desktop/dist`、`node_modules`、`*.exe`）；Windows 安装包由 `.github/workflows/release.yml` 在 `v*` tag 上自动构建（`npm run build:win` → nsis + portable），连同 `.blockmap` 与 `SHA256SUMS.txt` 一起传到该 tag 的 GitHub Release（Release 单附件上限 2 GiB、不计仓库体积）；Release 安装包与源码仓库一样，不含原立绘与桌宠动作视频。本地手动打包：`cd desktop && npm i && npm run build:win`。
- **没有密钥**：仓库不含任何 API Key / 用户数据；API Key 只存在用户本机（localStorage / Electron userData），`.env`、`*.local`、`_p0*/` 临时目录均已忽略。

---
