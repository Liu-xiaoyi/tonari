# 贡献指南（Contributing to Tonari）

谢谢你愿意帮 Tonari 一把！不论是报 Bug、补翻译、改进玩法，还是画一套自己的立绘，都欢迎。

## 你可以帮什么

- **报 Bug / 兼容性问题**：Windows 版本、浏览器（Edge / Chrome）、桌面端与网页端的差异。
- **翻译**：界面文案在 `js/i18n-en.js`、`js/i18n-ja.js`；目前游戏内容、部分设置页还是中文。
- **玩法 / 剧情 / 插件 / 小游戏**：用 `window.WBParty` 写联机小游戏、用插件 API 写插件、补《千核市》的支线。
- **素材**：自绘立绘（3:4、600×800 或更高）、表情差分、场景图、音效。只接受自己原创或 CC0 / CC-BY / MIT 等可再分发素材，并在 PR 里注明来源与授权。
- **文档**：安装教程、使用技巧、英文 / 日文 README 校对。

## 开发环境

- **Node.js 20+**（已验证环境：Windows 11；macOS / Linux 未完整测试，欢迎反馈）。
- **网页版**（无需构建）：在仓库根目录跑一个静态服务，例如 `npx serve .`，或直接用 Edge / Chrome 打开 `index.html`。网页版没有本地桥接、局域网开房、桌宠。
- **桌面端**：
  ```bash
  cd desktop
  npm ci
  npm start
  ```
  中国大陆网络若 Electron 下载慢，先设置镜像：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。
- **打包**：`cd desktop && npm run build:win`（NSIS 安装版 + 免安装版，产物在 `desktop/dist/`，已被 `.gitignore` 忽略，不要提交）。
- **桌宠动作视频（可选，自备）**：把 640×360 透明 WebM 按 `desktop/clips/README.md` 里的文件名放进 `desktop/clips/`（仓库不带视频；不放时桌宠显示静态占位图 `desktop/pet-fallback.svg`）。
- **占位立绘**：`node scripts/make-placeholders.mjs`（根据 `js/characters.js` 的配色生成 `assets/chars/_placeholder/*.svg`；一般不需要手动跑）。
- **自检**：`node scripts/check.mjs`（语法、JSON、大文件 / 密钥 / 受限素材是否被误加进暂存区）。
- **自动化测试**：`node --test tests/*.test.mjs`（路径校验 / CRLF 编辑 / 桥接回退策略 / Node 桥接 HTTP 集成；无需安装依赖，Node 20+）。

## 目录一眼

| 路径 | 作用 |
|---|---|
| `index.html`、`js/*.js`、`css/*.css` | 网页版 / 工作台前端；原生 JS，无构建步骤 |
| `js/agent.js` | Agent 工具循环（工具调用、权限、插话 steer、续写） |
| `js/llm.js` | OpenAI 兼容 / Anthropic / Gemini 三协议适配 |
| `js/workbench.js` | 对话、输入区、发送 / 排队 / 插话、侧栏预览联动 |
| `js/party*.js`、`desktop/party-server.js` | 局域网伙伴区（聊天 / 传文件 / 联机游戏 / 存档） |
| `js/town*.js`、`js/city*.js`、`js/duel*.js` | 《千核市：明天见》与「第 1 天之后」玩法 |
| `desktop/main.js`、`node-bridge.js` | Electron 主进程、内置静态服务、本地桥接（文件 / 终端 / 浏览器检查） |
| `bridge/agent_bridge.py` | 可选的 Python 桥（网页版用） |
| `assets/chars/` | 卡册立绘目录；正式 PNG 不上仓库，缺省自动回退 `_placeholder/*.svg` |
| `scripts/` | 维护脚本（生成占位立绘、自检） |

## 代码约定

- **前端不引入构建步骤和框架**：`js/*.js` 用 IIFE + `window.XXX` 暴露，`index.html` 直接 `<script>` 引入；不要改成 ES module 或加打包器。
- **不引外链**：不加载 CDN、在线字体、远程图片；第三方库要么内联，要么放 `js/` 并在 `THIRD_PARTY_NOTICES.md` 登记许可证。新增依赖前先确认许可证兼容 MIT。
- **界面文案**：默认简体中文；改了通用 UI 文案尽量同步补 `js/i18n-en.js` / `js/i18n-ja.js`（缺翻译会回退中文）。
- **桌面端**：`desktop/` 是 CommonJS（`require`），不要混入浏览器全局；主进程新增 IPC 时同步改 `preload.js` 并在 `preload.js` 里做好白名单。
- **不要把密钥 / 聊天记录写进代码或测试**：`.env`、`*.local` 已被忽略；API Key 只存在用户本机。

## 不要提交的东西

`.gitignore` 已覆盖，但提 PR 前请再确认：

- `desktop/node_modules/`、`desktop/dist/`、任何 `*.exe` / `*.blockmap`；
- `assets/chars/*.png`（版权不明的原立绘）、`desktop/clips/*.webm`（自备桌宠动作视频，不入库）；
- API Key、`.env`、用户数据、本机绝对路径（`C:\Users\...`、`D:\...`）；
- `_p0*/` 之类的临时测试目录。

## 提交 PR

1. 从 `main` 切一个分支（如 `fix/xxx`、`feat/xxx`）。
2. 改动尽量聚焦；UI 改动请附截图或 10 秒录屏。
3. 跑 `node scripts/check.mjs` 和 `node --test tests/*.test.mjs`；涉及前端逻辑的，至少手动过一遍：发送 / 排队（Alt+Enter）/ 插话（Enter）、工具调用、刷新后存档恢复。
4. 按 `.github/PULL_REQUEST_TEMPLATE.md` 说明：改了什么、怎么验证、是否涉及新素材 / 新依赖（附授权）。
5. 行为准则见 `CODE_OF_CONDUCT.md`；安全问题请走私密渠道，见 `SECURITY.md`。

## 版本与发版（维护者）

版本号有 **5 处**需要同时改：

1. `js/settings.js` 的 `VERSION`
2. `desktop/main.js` 的 `APP_VERSION`
3. `desktop/node-bridge.js` 的 `VERSION`
4. `desktop/package.json` 的 `version`
5. `bridge/agent_bridge.py` 的 `VERSION`

发版流程：

1. 更新 `CHANGELOG.md`、`RELEASE_NOTES_vX.Y.Z.md`（可复制上一版改写）与 `README.md` 顶部说明。
2. 提交后打 tag 并推送：`git tag vX.Y.Z && git push origin vX.Y.Z`。
3. GitHub Actions（`.github/workflows/release.yml`）会在 `windows-latest` 上 `npm ci` → `npm run build:win` → 生成 `SHA256SUMS.txt` → 创建 Release 并上传 `Tonari-Setup-*.exe`、`Tonari-Portable-*.exe`、`*.blockmap`、`SHA256SUMS.txt`。
4. 打开 Actions 日志确认构建成功，再到 Release 页面检查附件与说明。首次失败最常见的原因是 Electron 二进制或 electron-builder 下载超时，重跑一次即可。

发版前自查：

- [ ] `node scripts/check.mjs` 通过
- [ ] `node --test tests/*.test.mjs` 通过
- [ ] 干净 clone 能跑：`cd desktop && npm ci && npm start`（缺立绘时显示占位图；桌宠缺视频时显示静态占位图）
- [ ] `git ls-files` 里没有 `*.exe`、`node_modules`、`assets/chars/*.png`、`desktop/clips/*.webm`、密钥、个人路径
- [ ] 安装包实机启动，关于页版本号正确
