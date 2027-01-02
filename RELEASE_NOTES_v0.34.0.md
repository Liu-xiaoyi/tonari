# Tonari v0.34.0

> 你的桌边 AI 搭子 · 本地优先的 AI 工作台（Windows）
> 发布日期：2026-12-30

## 第一次用？先看这两条

- **🛟 遇到问题，先在工作台里跟 AI 说**：装上并接好 API 后，它不只是聊天——能读工作区、打开设置、跑检查、改文件、看报错，**大部分使用问题直接告诉它就能解决**（「接口报 401 帮我看看设置」「怎么让同学加入伙伴区」）。它自己没接通或软件打不开，再来 Issues。
- **🔑 不会申请 API Key？看 [API_GUIDE.md](API_GUIDE.md)**：零基础步骤，覆盖 DeepSeek / 硅基流动 / 通义千问（阿里云百炼）/ 智谱 GLM / Kimi / 豆包·火山方舟 / OpenAI / Claude / Gemini / Grok / OpenRouter / Ollama，还带「401 / 402 / 403 / 404 / 429 / 超时」报错对照表。**别再把豆包当下载器去 GitHub 下东西了**：安装包认准本页 Assets 里的 `Tonari-Setup-0.34.0.exe`（或免安装 `Tonari-Portable-0.34.0.exe`）。

## 这一版有什么

### ⚡ 干活中可插话（steer）
- AI 正在**思考 / 写回复 / 调工具**时，输入框直接按 **Enter = 插话**，不用先点停止。
- 正在流式输出时：当前请求立刻收尾（已写的半句保留，气泡标「⚡ 插话打断」），你的新话进入这一轮上下文，接着新开一条气泡写调整后的内容。
- 正在调工具时：工具照常跑完，下一步开始前你的话生效（不打断工具、不丢结果）。
- 想沿用旧行为（等这轮干完再发）：**Alt+Enter** 排队；带附件、切到别的角色 / 对话、离线人格时也会自动排队。
- 插件新增 `ctx.workbench.steer(text)`。

### 体验
- **侧栏标签栏支持滚轮横向滚动**：同时打开很多文件 / 预览时，标签不会被挤没，在标签栏上滚一下滚轮就能左右滑（两端渐隐提示）。
- **侧栏图片预览可缩放**（`js/imgzoom.js`）：滚轮以光标为中心缩放（0.2×–24×）、放大后拖动平移、双击放大 / 复位，右下角工具条有 `− / 百分比 / + / 适应 / 1:1`。

### 开源准备
- 仓库只放源码（约 5 MB）；Windows 安装包由 GitHub Actions 在本 tag 上自动构建并上传到 Releases。
- 新增 `LICENSE`（MIT）、`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、`SECURITY.md`、`THIRD_PARTY_NOTICES.md`、`API_GUIDE.md`（中文新手安装 + API 申请指南）、`API_GUIDE.en.md`（English guide）、Issue / PR 模板、`scripts/check.mjs` 自检与 CI。
- 帮助弹窗、接口设置、设置 → 关于均新增醒目提示：「遇到问题先在工作台里问 AI」「不会申请 API Key 看 API_GUIDE.md」。
- 干净 clone 没有 `assets/chars/*.png` 时，卡册自动回退到原创几何占位立绘，不破图；桌宠没有动作视频时显示原创静态占位图 `desktop/pet-fallback.svg`（把自备的透明 WebM 放进 `desktop/clips/` 即可播动作）。
- 版本号 0.34.0；新增本版说明与 `CHANGELOG.md`。

### 还包含 0.33 的改动
- **联机游戏进度自动存档**：五子棋落子即存（本机 + 房间服务端 `party-state.json`），离开 / 刷新 / 关房重开都能续；大厅显示「💾 存档 N 手」；桌主离开自动移交。
- **同时在线人数不再限制**：取消房间 24 人 / 每桌 16 人上限。

## 下载

| 文件 | 说明 |
|---|---|
| `Tonari-Setup-0.34.0.exe` | NSIS 安装版（可选安装目录、桌面 / 开始菜单快捷方式） |
| `Tonari-Portable-0.34.0.exe` | 免安装便携版（单文件，解压即用） |
| `SHA256SUMS.txt` | 上述 exe 的 SHA-256 校验值（`certutil -hashfile <文件> SHA256` 对比） |

- 系统：Windows 10 / 11 x64；约 130–140 MB。
- **未做代码签名**：首次运行 SmartScreen 可能提示「未知发布者」→ 点「更多信息 → 仍要运行」。
- 安装前请**完全退出**正在运行的旧版 Tonari（含托盘图标右键 → 退出），避免 8766 桥接端口被占用。
- 也可以从源码运行：`cd desktop && npm ci && npm start`（需要 Node 20+，首次会下载 Electron）。

## 已知限制
- macOS / Linux 有打包配置但未实机验证；联机伙伴区仍是局域网明文 HTTP / SSE，房主必须用桌面端；安装包未签名；没有内置自动更新。
- 卡册立绘不在仓库 / Release 中，默认显示占位图；想换立绘见 `assets/chars/README.md`。
- **许可边界**：源码与原创内容为 MIT（版权人 `Tonari contributors`）；仓库与官方安装包均不含版权不明的卡册立绘与第三方桌宠动作视频（见 `THIRD_PARTY_NOTICES.md`）。

## 反馈
- Bug / 功能建议：Issues（请使用模板，勿贴 API Key）。
- 安全问题：请按 `SECURITY.md` 走私密报告。

感谢试用！如果觉得有意思，欢迎 Star ⭐ 或来提一个 Issue。
