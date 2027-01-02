# Tonari · 桌面端（Electron）

不满足于「浏览器里能跑」：桌面端把纯网页做不到 / 不好做的能力都补上了，同时保留双击 `index.html` 的纯网页版。

## 启动

- 双击项目根目录的 **`启动桌面端.bat`**（推荐；缺少 Electron 时会自动 `npm install` 并从 npmmirror 下载二进制）。
- 或者在 `desktop/` 里执行：
  ```
  node_modules\electron\dist\electron.exe .
  ```
  （需要 Node.js 22+；`desktop/node_modules` 已安装 Electron 45.8.2，约 373 MB。）
- 便携包：换电脑时把整个 `像素教室工作台` 文件夹（含 `desktop/node_modules`）拷走即可，离线可跑。

> 纯网页版与桌面版的 localStorage 是两套（`file://`、`http://127.0.0.1`、桌面端内置端口各存各的），可用「设置 → 数据与安全 → 导出 / 导入备份」搬运。
> 桌面端页面由内置服务 `http://127.0.0.1:<随机端口>/index.html` 提供，接真实 API 没有 CSP 限制。

## 桌面端独有

| 能力 | 说明 |
|---|---|
| 内置本地桥接 | 启动即在 `127.0.0.1:8766` 起一个 Node 版桥接（`node-bridge.js`，与 `bridge/agent_bridge.py` 同接口），不用装 Python。AI 直接读写真实文件夹、跑 shell（Git Bash 优先）、抓网页、搜索 |
| 工作区文件夹可换 | 「设置 → 桌面与桌宠」「🗂 工作区」弹窗、托盘右键都能选文件夹（默认 `文档\像素教室工作区`） |
| 桌宠 | 独立透明置顶窗口（`pet.html` + `pet.js`），**0.16 起是「大肥鱼」**：`clips/` 里的透明 WebM 动作视频（自备；缺省显示 `pet-fallback.svg` 静态占位）双视频交叉淡入；状态机跟工作台走（思考托腮 / 写码 / 敲笔记 / 回复开心 + 气泡念回复摘要 / 出错惊起 / 90 秒打盹 / 待机随机小动作）；单击互动、拖动换位、双击打开工作台、右键菜单（AI 想句话 / 大小 / 透明度 / 置顶 / 穿透 / 待机说话 / 隐藏 / 退出）；透明区穿透；可让已配置模型现说一句话 |
| 系统托盘 | 显示/隐藏工作台、显示/隐藏桌宠、更换工作区文件夹、在资源管理器打开、开机自启、关闭到托盘、重新加载界面、退出 |
| 全局快捷键 | 默认 `Ctrl+Alt+W` 显示/隐藏工作台；若被其他程序占用，启动时自动尝试 `Ctrl+Shift+W` / `Ctrl+Alt+K` / `Alt+Shift+W` / `F9`，也可在设置里换 |
| 关闭到托盘 | 点 × 只收进托盘，AI 回复与桌宠继续运行；托盘右键「退出」才真正退出 |
| 开机自启 | 设置 → 桌面与桌宠 / 托盘菜单勾选（调用系统登录项 API） |
| 系统通知 | 回复完成且窗口在后台时弹 Windows 原生通知，点击唤回窗口（桌面端走 `Notification`，不依赖浏览器通知权限） |
| 窗口记忆 | 主窗口大小 / 位置 / 最大化状态、桌宠位置 / 形象 / 大小 / 透明度都存 `desktop-config.json`（数据目录：`%APPDATA%\pixel-classroom-desktop\`） |
| 桌面菜单 | 文件 / 编辑（复制粘贴等）/ 视图（刷新、强制刷新、缩放、全屏、开发者工具）/ 帮助（打开项目文件夹 / 数据文件夹 / 关于） |

## 桌宠操作（0.16 · 大肥鱼）

- **单击**：随机点击动作（挥手 / 跳 / 害羞 / 鼓嘴 / 转圈…）+ 台词 + 爱心粒子。
- **按住拖动**（移动超过 9px 才算拖动，避免长按手抖误拖）：换位置；拖动中播「被拎起来」动作，松手回基础动作；位置自动夹在当前屏幕可用区域内并记住。
- **双击**：打开 / 唤回工作台。
- **右键**：打开工作台 / 让大肥鱼用 AI 想句话…（调用一次已配置模型）/ 随便说一句 / 大小（小 0.85× · 中 1× · 大 1.25× · 特大 1.5×）/ 透明度 / 始终置顶 / 鼠标穿透（锁定）/ 待机时偶尔说话 / 隐藏桌宠 / 退出。
- **状态联动**：AI 思考 → 托腮沉思；调用写码 / 改文件 → 敲电脑；其它工具 → 写笔记；回复好了 → 开心动作 + 气泡显示回复摘要（≤60 字）；出错 → 吓一跳；90 秒无交互 → 趴下打盹（冒 z）；待机每 15–30 秒随机小动作（转头 / 伸懒腰 / 转圈 / 整理裙摆 / 泡泡 / 甩尾 / 吃米饭 / 吃 token / 摇摆）。
- 设置 → 「桌面与桌宠」：同样的开关 + 滑杆（大小 0.8–1.6×、不透明度 40–100%）+ 「让大肥鱼想句话（AI）」+ 全局快捷键 + 关闭到托盘 + 开机自启 + 内置桥接与工作区文件夹。

## 桌宠动作视频（自备，不进仓库）

`desktop/clips/` 不随仓库附带任何视频：`.gitignore` 排除 `*.webm`，目录里只有说明 `README.md`；没有视频时桌宠显示原创静态占位图 `pet-fallback.svg`。想让它动起来，把自备的 640×360 透明 WebM 按 `clips/README.md` 里的文件名放进去即可；请只使用自己原创或已获授权可再分发的素材。

## 文件

```
desktop/
├─ package.json        electron 45.8.2
├─ main.js             主进程：单实例 / 静态服务 / 内置桥接 / 主窗口 / 托盘 / 菜单 / 快捷键 / 通知 / 开机自启 / 桌宠窗口 / 全部 IPC
├─ preload.js          window.WBDESKTOP（pet / workspace / desktop / app / notify / win / onConfig）
├─ pet-preload.js      桌宠窗口 window.PETDESK
├─ pet.html / pet.js   桌宠渲染（0.16）：双 <video> 交叉淡入播放 clips/ 里的透明 WebM；缺视频时显示原创静态占位 pet-fallback.svg；状态机、气泡、粒子、拖拽（阈值 9px）、打盹、自动续播
├─ clips/              桌宠动作视频目录（不入库；只有 README.md 说明文件名约定）
├─ node-bridge.js      Node 版本地桥接（/health /fs/* /exec /fetch /search /snap/* /mcp/*，Origin 白名单，路径锁 root）
├─ mcp-demo-server.js  0.18 内置示例 MCP 服务器（stdio JSON-RPC：echo / add / reverse_text / now）
├─ package.json        0.19 增加 electron-builder 构建配置（win nsis+portable / mac dmg+zip / linux AppImage+deb）
└─ png.js              运行期生成像素图标（zlib 手写 PNG，托盘 / 窗口 / 通知图标）
```

## 已知限制

- 未做 NSIS / MSI 安装包（直接跑 Electron 目录 + bat）；`node_modules` 373 MB，介意体积可在发布时换 electron-builder 打包。
- 桌宠未做多屏不同 DPI 的逐屏适配（移到副屏会按当前屏幕 workArea 夹取）；动作素材非商用；桌宠 AI 说话复用当前角色的接口，没有独立人格记忆。
- 开机自启在开发模式下注册的是 `electron.exe` + 桌面端目录参数；打包成 exe 后 `app.isPackaged` 会自动只注册 exe。
- 系统托盘 / 全局快捷键 / 系统通知 / 透明穿透在无头或远程会话里无法完全目检，只用接口与配置断言验证过；正常桌面 Windows 会话可用。
- 千核市街道画面保留自己的暗色美术配色；浅色主题覆盖卡册 / 工作台 / 侧栏 / 全部弹窗 / 设置。


## 0.17 安全与审计

- 内置桥接（`node-bridge.js`）启动时传入 `auditFile: <userData>/bridge-audit.log`：所有 `/exec`、`/fs/*`、`/fetch`、`/search` 调用都会记 JSONL（时间、操作、路径 / 命令、成功与否、耗时），超过 2 MB 轮转 `.1`；`GET /audit?limit=100` 可取最近记录；`/health` 返回 `execGuard: true`。
- 命令执行前 `checkCommand` 会拦截常见危险命令（格式化 / 关机 / 注册表 / 任务杀进程 / 下载即执行 / PowerShell 编码参数 / fork 炸弹）与工作区外路径；`rm -rf` 只允许工作区内相对普通路径；超时仍 `taskkill /T /F` 杀进程树。注意这是启发式防护，不是 OS 级沙箱。
- 插件侧：`js/plugin-host.js` 在编译插件前做敏感访问扫描并屏蔽危险全局（`localStorage` / `window` / `LLM` 等），但插件仍在渲染进程页面作用域运行——只装信得过的插件。
- 设置 →「数据与安全」可查看最近工具审计、导出合并 JSON、清空前端记录；桌面端「打开数据文件夹」里能看到完整的 `bridge-audit.log`。

## 0.18 MCP 连接器 / 文件快照 / 插件沙箱

- **MCP 连接器**：桌面端内置桥接（`node-bridge.js`）新增 `/mcp/start /mcp/rpc /mcp/call /mcp/stop /mcp/status`，以 stdio 子进程启动外部 MCP 服务器并完成 `initialize → notifications/initialized → tools/list` 握手；设置 →「🔌 MCP」里添加服务器、连接后其工具自动变成 Agent 的 `mcp__服务器__工具`。不用装 Node：`node` 命令会自动改用桌面端自带的 Electron（`process.execPath` + `ELECTRON_RUN_AS_NODE=1`）；`__demo__` 启动内置示例 `desktop/mcp-demo-server.js`（零依赖，工具 `echo / add / reverse_text / now`），点「一键添加示例服务器」即可试。
- **文件快照 / 回滚**：桥接端在 `~/.pixel-classroom/snapshots/<id>/` 存快照（`manifest.json` + `blobs/*`，最多 40 份 / 80MB）；AI 写 / 改 / 删 / 移文件及执行命令前自动存快照，`/exec` 前是全量快照；「设置 → 桌面与桌宠」的「打开数据文件夹」可顺带查看 `bridge-audit.log`；「🗂 工作区」弹窗底部有「文件快照」面板（立即快照 / 回滚 / 删除）。
- **插件沙箱**：插件改在 `<iframe sandbox="allow-scripts">`（不透明源 + CSP）内运行，通过 postMessage RPC 与宿主通信；内置便签等面板插件用「传送门」嵌回侧边抽屉，交互不受影响。
- 桌面端与网页端同一套前端代码：`index.html` 引用了 `js/mcp.js`，`desktop/` 目录多一个示例服务器文件，其余照旧。

## 0.19 档案 / 定时任务 / 子 Agent / 桌宠缩放 / 跨平台

- **桌宠大小修复**：之前 `pet.html` 里视频固定 640×360，窗口调小只是把视频裁小（腿被切掉），只有「特大」才能看全；0.19 改为按窗口百分比布局（整帧等比缩放到窗口高度），小 / 中 / 大 / 特大 都是整只比例缩放、全身完整。
- **桌宠更小档位**：右键桌宠 → 大小：迷你 0.55× / 小 0.7× / 中 1× / 大 1.25× / 特大 1.5×（设置滑杆 0.55–1.6×）。**托盘图标看不到**时：Windows 11 默认把新图标收进任务栏右侧 `^`，点开把猫头拖到任务栏即可，或 设置 → 个性化 → 任务栏 → 其他系统托盘图标 里打开「像素教室工作台」；另外新增全局快捷键 **Ctrl+Alt+U** 直接切换桌宠鼠标穿透，不依赖托盘。
- **桌宠锁定（鼠标穿透）的解药**：0.19 修复「右键把桌宠设为鼠标穿透后就再也点不到它、只能进工作台解除」——托盘右键菜单新增「桌宠鼠标穿透（锁定，取消勾选即解除）」，锁定时会弹系统通知说明解除路径，托盘悬停提示也会显示「桌宠：鼠标穿透（已锁定）」。
- **多档案 / 定时任务**：桌宠同款前端页面，桌面端自动拥有；定时任务在「关闭窗口时最小化到托盘」开启时，窗口隐藏但页面仍在后台，所以到点能跑；完全退出（托盘 → 退出）则不跑、错过不补。
- **跨平台适配**：`main.js` 补了 macOS 托盘 / 退出快捷键 / 登录项与 Linux 下鼠标穿透的退化处理；打包后前端从 `resources/app` 读取（`APP_ROOT`）。Windows 为实测平台；macOS / Linux 未实机验证。
- **打包**（需要网络，项目当前未装 electron-builder）：
  ```bat
  cd desktop
  npm i -D electron-builder
  npm run build:win        :: 产出 nsis 安装包 + 便携版到 desktop/dist/
  npm run build:mac        :: 需在 macOS 上运行；正式分发需 Apple 开发者签名 / 公证
  npm run build:linux      :: 建议在 Linux 上运行
  ```
  构建配置见 `package.json → build`：`asar:false`，桌面端文件与前端（`index.html / js / css / assets / bridge / LICENSE`）合并进 `resources/app`。

## 0.20 大容量存储 / 封面联动 / 2.5D 演出 / 总对账

- 网页端与桌面端同一套页面：`index.html` 先加载 `js/store.js` 等 IndexedDB 就绪再按序注入脚本，桌面端直接受益；内置静态服务与打包资源已包含 `stage25d.html`（`package.json → build.extraResources`）。
- 数据目录：对话 / 附件 / 虚拟工作区 / 快照仍在浏览器 profile 的 IndexedDB（`%APPDATA%/pixel-classroom-desktop` 内的 Chromium 存储）；桥接快照目录 `~/.pixel-classroom/snapshots/` 不变。
- 桌宠 / 2.5D：卡册左下「✦ 2.5D 演出」为网页内全屏层，不打开新窗口；桌宠保持独立透明窗。

## 0.32 全应用操控 / 拖动 PDF / 费用估算 / 数据目录 / 右键菜单（2026-12-29）

- 版本：`main.js` / `node-bridge.js` / `package.json` / `settings.js` / `agent_bridge.py` = 0.32.1；安装包 `dist/Tonari-Setup-0.32.1.exe`（NSIS，137MB）、`dist/Tonari-Portable-0.32.1.exe`（126MB）。
- **主进程新增**：`data-dir.js`（userData 指针 `data-location.json`，启动 ready 前 `app.setPath('userData')`；`copyDir` 跳过缓存 / 指针；`dirStats`）、`context-menu.js`（`web-contents-created` → 右键菜单：输入框撤销/重做/剪切/复制/粘贴/粘贴为纯文本/全选；选中文字复制/搜索）；IPC `app:getConfig` / `app:setConfig` / `app:dataInfo` / `app:pickDataDir` / `app:setDataDir` / `app:relaunch`；`workspace:setRoot` / `workspace:pickFolder` 支持 `{copy:true}` 把旧工作区文件复制到新目录；`package.json` `files` 增加 `context-menu.js` / `data-dir.js`，`extraResources` 排除 `__pycache__` / `*.pyc`。
- **内置桥接**：`createBridge` 接受 `extraRoots`（桌面端传 userData，路径守卫放行）与 `runtimeDir`（便携运行时）；`run_command` / `job` / session 的 PATH 前置 `runtime/shim`（`node.cmd` 指向 Electron 内置 Node + `ELECTRON_RUN_AS_NODE=1`）及便携 Node/Python 目录；PowerShell 改 `-ExecutionPolicy Bypass -EncodedCommand`；`/runtime/install` 下载并解压便携 Python（华为云 / npmmirror / python.org，约 11MB）或 Node（npmmirror / nodejs.org，约 33MB 含 npm）到 `userData/runtimes`，`/runtime` 返回 `runtimeDir` / `portable` / `extraRoots`。
- **前端**：`js/cost.js`（价目表 + 估算 + 格式化）；`llm.js` 解析 OpenAI / Anthropic / Gemini `usage`；`agent.js` 累计 token（无 usage 按字符粗估）、接入 `install_runtime` 与 AppTools 工具表；`workbench.js` 任意文件附件存 `附件/` + 可点 chip、费用徽标、卡包条滚轮；`apptools.js`（`ui` / `app_settings` / `app_config` / `app_game` / `app_control`）；`mcp.js` 桥接晚就绪自动补连（每 3s / 失败 15s 重试）+ `importJson`；`settings.js` 数据目录区块 / 工作区复制 / MCP JSON 导入 / 全部当前档案键备份；`party-server.js` 手机页微信选文件按钮与引导。
- **隐私审计**：打包产物无 API Key / 聊天记录 / 本地路径 / 工作区文件；`bridge/__pycache__` 已排除；`LICENSE` 版权署名为「Tonari contributors」（开源许可保留，可自行改署名）；`README.md` 等文档不打进安装包。
- **验证**：无头 Edge 35/35、面板开关 16/16、手机页 6/6、Electron 桥接 14/14 + 便携 Node 6/6、MCP 真实桥接 4/4、单元 8/8、真实桌面端 15/15、打包版 8/8。

## 0.30 伙伴区进工作台 / 手机扫码 / 文件拖给 AI / 安装包重打（2026-12-28 晚）

- 版本：`main.js` / `node-bridge.js` / `package.json` 0.31.0，`agent_bridge.py` 0.31.0（0.31：productName = Tonari；安装包 `Tonari-Setup-*.exe` / `Tonari-Portable-*.exe`；`name` 仍是 `pixel-classroom-desktop` 以保留 %APPDATA% 旧数据与升级）。
- **主进程**：新增 `ipcMain.on('party:ping')`（preload 同步探测，用于识别「页面已刷新但主进程还是旧版」并提示完全退出重开）；`party:hostStart` 返回值新增 `phone: room.phoneInfo()`；`party:status` 新增 `phone`；`party-server.js` 新增手机扫码页与上传 / 发言 / 查码 / 换码接口（见根目录 README 0.30）。`files` 未新增文件（`party-server.js` 已在列表；前端 `js/qrcode.js` 随 `extraResources` 的 `js/**/*` 一起打包）。
- **桌面端实测**：真实 Electron 主进程 10/10（`WBDESKTOP.party.available === true`、工作台顶栏打开停靠栏、真实开房返回手机上传码与 WLAN 地址、手机页与 LAN URL 可达、手机上传经 SSE 出现且可拖、UI 换码、关房、无页面异常）。
- **安装包**：0.31.0 起改用 Tonari 品牌：`dist/Tonari-Setup-0.31.0.exe`（NSIS，137MB）、`dist/Tonari-Portable-0.31.0.exe`（免安装，126MB）、`win-unpacked/Tonari.exe`；未签名；mac / linux 未实产。`name` 仍是 `pixel-classroom-desktop`、`appId` 不变，`%APPDATA%/pixel-classroom-desktop` 旧数据继续沿用。

## 0.29 伙伴区（局域网房间）/ 联机游戏工坊 / 新图标 / 安装包（2026-12-28）

- 版本：`main.js` / `node-bridge.js` / `package.json` 0.29.0、`agent_bridge.py` 0.29.0。
- 新增 `party-server.js`（`PartyRoom` / `discover` / `lanAddrs`；HTTP + SSE + UDP 发现，仅私网、scrypt 密码、令牌、上传 ≤48MB，关房清理）；`main.js` 增 IPC `party:hostStart / hostStop / status / discover / lanAddrs`；`preload.js` 暴露 `WBDESKTOP.party`。
- 图标：`assets/icon-256.png` / `icon-32.png` 用作窗口 / 通知 / 托盘（找不到回退旧图标）；`build/icon.ico`（安装包与 exe 图标）、`build/icon.png`。
- 打包：`npm install` 后 `npm run build:win`（或 `node node_modules/electron-builder/cli.js --win --x64`；国内网络把 `ELECTRON_BUILDER_BINARIES_MIRROR` 设为 `https://npmmirror.com/mirrors/electron-builder-binaries/`）。产物在 `dist/`：`像素教室工作台-安装包-<版本>.exe`（NSIS 可选目录 + 快捷方式 + 卸载）、`像素教室工作台-免安装-<版本>.exe`、`win-unpacked/`。
- 验证：真实 Electron 18/18（IPC 开房、UDP 发现、成员 / 桌广播、停房）+ `win-unpacked` 冒烟 9/9。安装包**未签名**（SmartScreen 提示未知发布者），NSIS 安装向导未在本机实跑；`electron-builder` 开启了 `electronDist: node_modules/electron/dist` 复用本地 Electron。

## 0.28 真实浏览器 / Node / Python / 后台任务 / 持久终端 / 产物直达（2026-12-28 上午）

- 版本：`main.js` / `node-bridge.js` / `package.json` 0.28.0、`agent_bridge.py` 0.28.0。
- **桌面端独有**（0.28 新增）：`/browser/check`（隐藏 BrowserWindow 真实加载工作区页面，console 日志带来源 / 异常 / 失败请求 / canvas·WebGL / eval / 截图存 `_wb_shots/`，配套 `/site/` 静态服务）、`/clipboard` 读写剪贴板、`/screen/shot` 整屏截图（`desktopCapturer`）存 `_wb_shots/`；Python 桥对这三项返回「请用桌面端」。
- **两端都有**：`/runtime`、`/run/node`、`/run/python`、`/exec` 的 `cwd` 与 `session`（持久终端）、`/job/start|poll|wait|stop|list`、`/snap/diff`、`/fs/write` base64、`/pdf/read`。
- **命令护栏修正**：黑名单只在命令位置匹配（`Get-Date -Format o` / `Format-Table` 不再误杀）；工作区外路径按管道分段检查，只读探测命令放行；越界写删 / `format` / `shutdown` 等仍拦。
- **验证**：Electron 主进程内 43/43（含文件读写，未打开主窗口）；网页端 27/27 + 工具层 25/25 + Python 桥 21/21。未重跑 0.22–0.27 Electron 全流程；`browser` 与 `/screen/shot` 的截图落盘在工作区 `_wb_shots/`。

## 0.27 上下文用量（8K–1M）/ 图片大图 / 预览内联 / check_page（2026-12-27 上午）

- 版本：`main.js` / `package.json` / `node-bridge.js` 0.27.0、`agent_bridge.py` 0.27.0。改动在共用渲染层（新增 `js/ctxwin.js`；改 `js/preview.js`、`js/workspace.js`、`js/agent.js`、`js/settings.js`、`js/workbench.js`、`css/workbench.css`、`css/theme.css`、`css/agent.css`、`css/settings.css`、`index.html`），桌面端重启即生效；无新增 IPC / 依赖。
- 与桌面端相关的两处：`js/workspace.js` `fileBlob` 检测桥接错误 JSON（Python 桥与 `node-bridge.js` 对不存在文件都返回 HTTP 200 + JSON `{ok:false,error}`，以前被当文件内容读）；`Preview` 组装的 HTML 给 `↗ 在新标签页打开` 用（桌面端 `preview:open-tab` 写出的临时 HTML 已内联 JS / CSS / 图片 data URL，可在默认浏览器离线跑）。
- 未重跑 Electron 全流程（仅无头 Edge 32/32 + 真实「果冻 3D 魔方」预览 / check_page 通过）。若桌面端预览外部 CDN 很慢，8 秒后预览右下角会出现提示条；同工作区相对路径资源由 VFS 接管，不再依赖外网。

## 0.26 等待条常驻 / 截断修复 / 本地分享（2026-12-27 上午）

- 版本：`main.js` / `package.json` / `node-bridge.js` 0.26.0、`agent_bridge.py` 0.26.0。本版改动全在共用渲染层（`js/workbench.js`、`js/llm.js`、`js/agent.js`、`js/gameshop.js`、`css/workbench.css`、`css/gameshop.css`、`index.html`），桌面端重启即生效。
- 未重跑 Electron 全流程（仅无头 Edge 回归 20/20 + 计时器验证）。

## 0.25 玩法工坊 / 预览新标签页（2026-12-27 上午）

- 版本：`main.js` / `package.json` / `node-bridge.js` 0.25.0、`agent_bridge.py` 0.25.0。玩法工坊与完成提醒都在共用渲染层（`js/gameshop.js`、`css/gameshop.css`、`js/workbench.js`、`js/mind.js`、`js/town.js`、`js/preview.js`），桌面端自动包含。
- 桌面端新增 `preview:open-tab`（`main.js`）+ `WBDESKTOP.app.openPreviewTab`（`preload.js`）：预览右上角「↗ 在新标签页打开」在桌面端之前被 `setWindowOpenHandler` 拦掉没反应；现在把文档写入 `userData/preview-open/<ts>-<文件名>.html`（保留最近 20 份），再 `shell.openPath` 交给系统默认浏览器。测试时设 `WB_NO_OPEN_PREVIEW=1` 可只写文件不拉起浏览器。
- 实测：真实主程序（临时 userData）`openPreviewTab({name:'snake.html',html:'…EL-MARK-025…'})` → `{ok:true, path, bytes:56}`，文件内容正确；`preview-open/` 在退出后保留。未重跑 Electron 全流程。

## 0.24 主窗口改 file:// + 旧数据迁移 / 自动续段 / 权限（2026-12-26 傍晚）

- **数据丢失根因**：`startStatic()` 用 `srv.listen(0)` 每次随机端口，主窗口 `loadURL('http://127.0.0.1:<port>/index.html')` → 每次重启都是新来源，localStorage / IndexedDB 按来源隔离 = 全新存档。0.24 起 `createMainWindow` 直接 `loadFile(path.join(APP_ROOT,'index.html'))`（固定 `file://` 来源，与网页版双击 index.html 同为 file:// 类型），不再起静态 http 服务（`startStatic` 函数保留未调用）；`will-navigate` 允许 APP_ROOT 下的 file: 导航。
- **`migrate.js`**（新增，`package.json` `files` 已加）：启动时 `await migrateLegacyData({ userData, log })` 再 `createMainWindow()`。扫描 `IndexedDB/http_127.0.0.1_<port>.indexeddb.leveldb` 与 `Local Storage/leveldb` 里的旧端口；每个旧端口临时起 http server + 隐藏窗口读该 origin 的 `localStorage` / `pixel-classroom-store/kv`；按 mtime 旧→新合并（`ai-wb-chat-v1` 按会话 id 合并且同 id 取更长；其它键新覆盖旧，file:// 已有数据时只补缺）；file:// 临时页原子写回 kv + 同步 localStorage；`legacy-migration.json` 记已迁移端口，之后启动 2ms 跳过。总预算 8s / 并发 3。
- `booting` 标志：迁移期间隐藏窗口关闭触发的 `window-all-closed` 不退出应用。
- 实测（真实 `%APPDATA%` 存储副本，临时 userData）：17 个旧来源 → 13 个键（3 段真实对话、`ai-wb-api-v2`、`ai-town-v1`、卡册/插件等），幂等跳过；真实主程序启动：URL=file://、WBDESKTOP 注入、WBStore=idb、桥接 on、重启后写入键仍在。
- 其他：0.24 的自动续段 / 权限四选项在前端共用渲染层（`js/agent.js` / `js/workbench.js` / `js/settings.js` / `css/workbench.css`）。版本 `main.js` / `node-bridge.js` / `package.json` 0.24.0，`agent_bridge.py` 0.24.0。

## 0.23.1 桌宠显示不全修复（2026-12-26 下午）

- 版本：`main.js` / `package.json` / `node-bridge.js` 0.23.1，`agent_bridge.py` 0.23.1。
- `PET_W` 240 → 480（`PET_H` 330 不变）：桌宠窗口显示源视频整帧 640×360 的 x 9.1%–90.9%，思考气泡 / 鲸鱼特效等宽动作不再被裁；`loadCfg` 加 `pet.geoV2` 一次迁移，旧 `x` 左移 `(480-240)*scale/2` 保持角色屏幕位置。
- `pet.html` `.vid{left:-11.111%;width:122.222%}`、`#petHit{left:20%;right:20%;top:8%;bottom:3%}`、`#bubble{left:16%;right:16%;top:1.2%}`；`pet.js` `--k = max(0.68, innerWidth/480)`。
- Electron 独立窗口实测（0.55 档 264×184、1 档 482×332）：`shownFrameX` 9.09%–90.91%、视频正常播放。**需重启桌面端生效**。

## 0.23 流式性能 / 权限确认（2026-12-26 下午）

- 版本：`main.js` / `package.json` / `node-bridge.js` 0.23.0，`bridge/agent_bridge.py` 0.23。改动全部在共用渲染层（`js/workbench.js` / `js/agent.js` / `js/settings.js` / `js/cron.js` / `css/workbench.css`）与两个桥接的命令超时清理。
- `node-bridge.js` `opExec`：`stdio` 显式忽略 stdin；超时 `taskkill /pid /T /F` 后 1.8s 若还没 close 就强制返回，避免子进程树（无头浏览器等）把 Agent 卡死；`agent_bridge.py` 同步改为 `Popen + communicate(timeout)` + 杀进程树。
- 未重跑 Electron 启动回归（仅 `node --check` 与无头 Edge 网页版验证）。

## 0.22 界面精简与 2.5D 全屏（2026-12-26）

- 版本：`main.js` / `package.json` / `node-bridge.js` 0.22.0，`bridge/agent_bridge.py` 0.22；桌面端只改了版本号，渲染层与网页版共用（`index.html` / `js` / `css` 自动包含）。
- 卡册顶栏精简为「▸ 工作台 / 🌇 千核市」+ 图标（✦ 2.5D / 🎴 卡包 / 🧩 插件 / 👤 档案）+ `⋯` 更多菜单（异档、音效、自动轮播、玩法）；侧边卡牌不再堆按钮。
- 2.5D 选角演出在桌面端内置页面里同样铺满整个窗口（修复 body 类名冲突 + 舞台铺满视口 + 右上角镜头推近）。
- 未重跑 Electron 启动回归（仅静态与无头 Edge 验证）；启动即生效。

## 0.21 卡牌 2.5D 动态 / 完整三章与变体 / 对账续作

- 网页端与桌面端同一套前端：`index.html` 加载列表新增 `js/city-data2.js`（在 `js/city.js` 之前）；`css/style.css` / `css/city.css` 同步更新，桌面端直接受益。
- 版本：`main.js` / `package.json` / `node-bridge.js` 0.21.0，`bridge/agent_bridge.py` 0.21；打包 `extraResources` 的 `js/**/*` 自动包含 `city-data2.js`。
- 本版无新增 Electron 主进程能力；桌宠、桥接、MCP、快照保持 0.20 行为。
