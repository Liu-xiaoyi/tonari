# Tonari v0.35.0

> 你的桌边 AI 搭子 · 本地优先的 AI 工作台（Windows）
> 发布日期：2027-01-02 · 加固与整理：安全边界、文件写入更可靠、仓库瘦身、自带测试

## 第一次用？先看这两条

- **🛟 遇到问题，先在工作台里跟 AI 说**：装上并接好 API 后，它不只是聊天——能读工作区、打开设置、跑检查、改文件、看报错，**大部分使用问题直接告诉它就能解决**（「接口报 401 帮我看看设置」「怎么让同学加入伙伴区」）。它自己没接通或软件打不开，再来 Issues。
- **🔑 不会申请 API Key？看 [API_GUIDE.md](API_GUIDE.md)（中文） / [API_GUIDE.en.md](API_GUIDE.en.md)（English）**：零基础步骤，覆盖 DeepSeek / 硅基流动 / 通义千问 / 智谱 GLM / Kimi / 豆包·火山方舟 / OpenAI / Claude / Gemini / Grok / OpenRouter / Ollama，还带报错对照表。安装包认准本页 Assets 里的 `Tonari-Setup-0.35.0.exe`（或免安装 `Tonari-Portable-0.35.0.exe`）。

## 这一版有什么

### 🛠 修复：文件写入不再「静默换盘」

- 以前本地桥接请求**超时或报错**时，工作区会把这次写入悄悄落到浏览器的 OPFS 虚拟盘并回报「已写入」——工具显示成功，下一次读真磁盘却没有这个文件。现在只有确认「桥接连不上 / 未连接」才回退虚拟工作区，超时、HTTP 错误、业务错误一律把错误交还给调用方（`js/workspace.js`、`js/bridge-policy.js`）。

### 🔒 安全加固

- **路径校验拦住符号链接 / junction**：新文件的父目录是指向工作区外的链接时直接拒绝（`desktop/path-guard.js`），与 Python 桥的 `realpath` 语义对齐；失效链接也拒绝。
- **命令防护的「只读名单」收紧**：`node` / `python` / `git` / `curl` / `tar` / `ssh` / `npm` / `pip` 等能写文件或执行代码的命令不再被当成「只读」而跳过工作区外路径检查（Node 桥与 Python 桥同步修改）。纯查看命令（`cat` / `dir` / `Get-Content` 等）仍可看工作区外的路径；正常的工作区命令不受影响。
- **OPFS 移动不再静默覆盖**：目标已存在时拒绝移动（与桌面桥 / Python 桥一致），复制失败会清理写了一半的目标，不能把目录移进自己的子目录。
- **存储写入失败会提示**：IndexedDB 写入失败或回退到原生 localStorage 后配额满时，弹出提示并在控制台打印警告，不再静默丢失。

### ✏️ CRLF 文件也能编辑

- Windows 记事本 / Excel 处理过的文件是 CRLF 换行，以前用 LF 的 `old_string` 调 `edit_file` 永远找不到原文。现在三处后端（Node 桥、Python 桥、浏览器虚拟盘）都会按文件实际的换行风格匹配，写回时保持原换行。

### 📚 仓库整理 + 自带测试

- `README.md` 从约 307KB 瘦身到约 10KB：玩法 / 文件结构 / 下一步移到 `docs/HOW_TO_PLAY.md`，0.7 以来的逐版本开发记录移到 `docs/HISTORY.md`；中 / 英 / 日 README 体量基本对齐。
- 新增 `tests/`（`node --test`）：路径校验（含 junction 逃逸）、CRLF 编辑、桥接回退策略、Node 桥接 HTTP 集成（命令拦截 / CRLF 编辑 / 符号链接写入拒绝 / 目标已存在拒绝）。CI 自动运行。
- `scripts/check.mjs` 不再内置敏感词表；改为可选的外部词表（`TONARI_BANNED_FILE`）。
- 公开仓库以干净历史重新发布（单提交起步）。

## 下载

| 文件 | 说明 |
|---|---|
| `Tonari-Setup-0.35.0.exe` | NSIS 安装版（可选安装目录、桌面 / 开始菜单快捷方式） |
| `Tonari-Portable-0.35.0.exe` | 免安装便携版（单文件，解压即用） |
| `SHA256SUMS.txt` | 上述 exe 的 SHA-256 校验值（`certutil -hashfile <文件> SHA256` 对比） |

- 系统：Windows 10 / 11 x64；约 110–120 MB。
- **未做代码签名**：首次运行 SmartScreen 可能提示「未知发布者」→ 点「更多信息 → 仍要运行」。
- 安装前请**完全退出**正在运行的旧版 Tonari（含托盘图标右键 → 退出），避免 8766 桥接端口被占用。
- 也可以从源码运行：`cd desktop && npm ci && npm start`（需要 Node 20+，首次会下载 Electron）。

## 已知限制
- macOS / Linux 有打包配置但未实机验证；联机伙伴区仍是局域网明文 HTTP / SSE，房主必须用桌面端，路由器开了 AP 隔离时发现会受影响；安装包未签名。
- 仓库与官方安装包**都不含**原始卡册立绘与桌宠动作视频（版权原因）：默认显示仓库自带的原创占位图，可自备素材替换。
- 命令防护仍是**启发式规则 + 权限确认**，不是 OS 级沙箱；「完全访问」与「以后都允许」会放大风险，请按需授权。
- 演示动图是脚本录制的演示：动图里「同学 小林」的加入、聊天与落子由脚本代打，邀请地址用示例局域网 IP（192.168.1.23），界面中的文字都是程序真实渲染的。
- 本地 API Key 明文存储。

**完整说明见 [README.md](README.md)，逐版变更见 [CHANGELOG.md](CHANGELOG.md)，玩法与文件结构见 [docs/HOW_TO_PLAY.md](docs/HOW_TO_PLAY.md)。**
