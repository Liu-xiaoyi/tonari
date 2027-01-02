# 开源发布指南（给维护者）

这份清单把「把 Tonari 推上 GitHub 并发出第一个 Release」需要的东西都准备好了。按顺序做即可；每一步都写了**预期结果**和**常见问题**。

---

## 0. 已经准备好的东西

| 文件 | 作用 |
|---|---|
| `LICENSE` | MIT（© 2026 Tonari contributors），代码与项目原创内容适用 |
| `THIRD_PARTY_NOTICES.md` | 第三方组件（qrcode-generator / Electron 等）与素材授权；说明哪些素材**不进仓库** |
| `README.md` / `README.en.md` / `README.ja.md` | 项目介绍（中文最全；英 / 日为精简版）；顶部有「🛟 遇到问题先问工作台里的 AI」「📥 下载」「🆕 新手指南」三块醒目提示 |
| `API_GUIDE.md` | **新手使用指南（中文）**：下载安装 → 各家 API Key 怎么申请（DeepSeek / 硅基流动 / 通义千问 / 智谱 / Kimi / 豆包·火山方舟 / OpenAI / Claude / Gemini / Grok / OpenRouter / Ollama）→ 常见报错对照表；开头强调「遇到问题先问工作台里的 AI」 |
| `API_GUIDE.en.md` | **新手使用指南（English）**：下载安装 → OpenRouter / DeepSeek / Gemini / OpenAI / Claude / Grok / Ollama 等海外厂商怎么申请 → 报错对照表 → 安全提醒 |
| `CHANGELOG.md` | 各版本一句话变更（0.34 → 0.1） |
| `CONTRIBUTING.md` | 贡献流程、开发环境、代码约定、发版步骤 |
| `CODE_OF_CONDUCT.md` | 行为准则 |
| `SECURITY.md` | 安全边界与私密报告方式 |
| `RELEASE_NOTES_v0.34.0.md` | 0.34.0 的 Release 说明（可粘贴到 GitHub Release） |
| `.gitignore` | 排除 `node_modules` / `dist` / `*.exe` / 受限立绘与桌宠 webm / 临时目录 |
| `.github/workflows/release.yml` | 推 `v*` tag（或手动）→ windows-latest 构建 NSIS + portable → `SHA256SUMS.txt` → 创建/上传 Release |
| `.github/workflows/ci.yml` | 每次 push / PR 跑 `node scripts/check.mjs`（语法 / JSON / 大文件 / 密钥自检）+ `node --test tests/*.test.mjs`（路径校验 / CRLF 编辑 / 桥接回退策略 / Node 桥接集成测试） |
| `.github/ISSUE_TEMPLATE/*`、`PULL_REQUEST_TEMPLATE.md` | Issue / PR 模板 |
| `scripts/check.mjs` | 本地自检脚本（提交前跑一次；第 6 节命名扫描支持外部词表 `TONARI_BANNED_FILE`，词表不进仓库） |
| `tests/` | `node --test` 测试（4 个文件 / 16 项 + 1 项在无创建文件符号链接权限的 Windows 上跳过） |
| `scripts/make-placeholders.mjs` | 生成原创占位立绘（缺立绘时自动回退） |
| `desktop/pet-fallback.svg` | 原创静态占位桌宠（缺动作视频时显示） |
| `docs/screenshots/*.png` | 中文 / 英文界面各三张截图（干净 clone 的占位立绘状态，供 README / README.en 使用） |
| `docs/screenshots/demo.gif` · `demo-team.gif` | 两条演示动图：卡册 → 插话 → 千核市；抽卡组包 → 拖卡接力 → 伙伴区 |
| `assets/chars/_placeholder/*.svg` | 10 张原创占位立绘（MIT） |
| `.editorconfig` | 编辑器基础缩进 / 换行统一 |

**仓库里不会有的东西**（刻意排除）：

- `desktop/node_modules/`、`desktop/dist/`、`*.exe`、`*.blockmap` → 装完依赖 / 打包后约 400MB，超过 GitHub 限制，只走 Releases；
- `assets/chars/*.png`（版权不明的原立绘）→ 干净 clone 自动用占位 SVG；
- `desktop/clips/*.webm`（桌宠动作视频，自备）→ 源码与 Release 安装包都不含；缺省显示 `desktop/pet-fallback.svg` 静态占位。

---

## 1. 建仓库并推源码（约 5 分钟）

1. 在 GitHub 右上角 **New repository**：
   - 名称建议：`tonari`（或 `Tonari`）；
   - 可见性：**Public**；
   - **不要**勾选 Add a README / .gitignore / license（本地已有，避免首次 push 冲突）。
2. 在本地仓库执行（把 `<你的用户名>` 换成实际 GitHub 用户名）：

   ```bash
   cd "<本仓库所在的本地目录>"
   git remote add origin https://github.com/<你的用户名>/tonari.git
   git branch -M main
   git push -u origin main
   ```

   如果已配置过 GitHub 凭据，直接会推；第一次可能弹浏览器登录 / 需要 PAT（GitHub 已不支持密码推送，用 Personal Access Token 或 Git Credential Manager）。

3. **预期结果**：仓库首页出现文件列表（约 151 个文件、13.5 MB 左右），没有 `dist`、`node_modules`、`exe`、立绘 png、clips webm。

> 验证体积：`git count-objects -vH` 应约 3–6 MiB；`git ls-files | wc -l` 约 137。
> 如果 push 被拒（GH001 / file too large）：说明历史里混进了大文件，先用 `git rev-list --objects --all` 找出来，再用 `git filter-repo --strip-blobs-bigger-than 50M` 清理后强推。

---

## 2. 填仓库信息（About / Topics）

在仓库首页右侧 **About** 点齿轮：

- **Description**（复制即用）：
  ```
  Tonari — a local-first AI workbench for Windows: agent tools, character-card deck, LAN party, and a mini-game workshop. Electron + vanilla JS.
  ```
- **Website**：可留空，或填 Release 页。
- **Topics**（回车逐个添加）：
  `electron` `ai-agent` `ai-workbench` `local-first` `desktop-app` `llm` `mcp` `javascript` `windows` `chinese`

其他建议开启的开关：

- **Issues**：开（模板已备好）。
- **Discussions**：可选，开的话适合放使用技巧 / 作品分享。
- **Security**：仓库 Settings → Code security → 确认 **Private vulnerability reporting** 可用（`SECURITY.md` 指向它）。
- **Actions**：Settings → Actions → General：保持默认 `Allow all actions`；Workflow permissions 用默认 `Read and write`（`release.yml` 自己声明了 `contents: write`，无需额外开）。

---

## 3. 发第一个 Release（Actions 自动打包）

本地已是 0.34.0 且已提交。直接打 tag 推上去：

```bash
cd "<本仓库所在的本地目录>"
git tag v0.34.0
git push origin v0.34.0
```

**接下来会发生什么**：

1. 打开仓库 **Actions** 标签 → `Release (Windows)` 运行中（约 10–20 分钟）。
2. 依次：`npm ci` →（Electron 二进制缺失时）`electron/install.js` → `npm run build:win` → 生成 `SHA256SUMS.txt` → `gh release create` / `upload`。
3. 完成后 **Releases** 页会出现 `v0.34.0`，附件含：
   - `Tonari-Setup-0.34.0.exe`
   - `Tonari-Portable-0.34.0.exe`
   - `Tonari-Setup-0.34.0.exe.blockmap`、`Tonari-Portable-0.34.0.exe.blockmap`
   - `SHA256SUMS.txt`
4. 点 Release 的 ✏️，把 `RELEASE_NOTES_v0.34.0.md` 的内容粘进说明里（Actions 自动生成的 notes 只有提交标题，不够详细），保存。

**可能踩的坑**：

- **下载 Electron 超时**：重跑 workflow（Actions 页右上 Re-run jobs）。workflow 里没写镜像，是因为 windows-latest 在海外访问 GitHub 通常很快；若你本地构建才需要设 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。
- **`gh release upload` 401/403**：确认仓库 Settings → Actions → General → Workflow permissions 不限制；`permissions: contents: write` 已在 yml 中。
- **`npm ci` 失败**：确认 `desktop/package-lock.json` 已入库（已跟踪），不要在本地改了 `package.json` 没更新 lock。
- 若 Actions 暂时不可用，可手动在本地打包后到 Release 页拖拽上传：
  ```bash
  cd desktop
  npm run build:win
  cd dist
  sha256sum *.exe > SHA256SUMS.txt
  ```
  产物约 130–140 MB，网页上传单文件上限 2 GiB，没问题。

---

## 4. 验证干净 clone（推荐）

在**另一个空目录**里：

```bash
git clone https://github.com/<你的用户名>/tonari.git tonari-test
cd tonari-test
node scripts/check.mjs               # 应全绿
node --test tests/*.test.mjs         # 14–17 项（Windows 无文件符号链接权限时 1 项 skip）
cd desktop && npm ci && npm start    # 桌面端能启动
```

打开后检查：

- 卡册 10 张卡显示的是**几何占位立绘**（「开源占位立绘」角标 + 角色名），不是破图；
- 没有设置 API Key 时自动进离线人格，能对话；
- 设置 → 关于，版本显示 `0.34.0`；
- 托盘出现桌宠窗口：仓库不带动作视频，此时显示原创静态占位图 `desktop/pet-fallback.svg`；把自备的透明 WebM 放进 `desktop/clips/` 后会播动作。

也可以直接开网页版：根目录 `npx serve .` → 打开显示的地址。

---

## 5. 开源前最后确认（已帮你核过一遍）

- [x] 无 API Key / 学号 / 邮箱 / 本机绝对路径（`C:/Users/...`、`D:/...` 已清；仅 UI 文案里出现 "OneDrive" 这个词）。
- [x] `LICENSE` 为 MIT，署名与 `README` / `THIRD_PARTY_NOTICES` 一致（均为 `Tonari contributors`，未出现个人实名）。
- [x] 提交文件里没有个人实名 / 外部产品名：`scripts/check.mjs` 不再内置词表；维护者用本机的外部词表自扫：`TONARI_BANNED_FILE=../words.txt node scripts/check.mjs`（词表文件不要提交）。
- [x] 原立绘 png、桌宠 webm 不在版本库中（`git check-ignore` 可验证）。
- [x] 第三方 `qrcode-generator` 的 MIT 版权头保留在 `js/qrcode.js`。
- [ ] **（建议你做的）软件著作权**：开源前 / 后都可以申请，但建议在推仓库前先提交申请（「已发表」状态需如实填首次发表日期，或先按「未发表」申请）。名称可用「Tonari 智能体桌面工作台 V1.0」，材料：源码前 30 页 + 后 30 页 + 说明书 + 登记表；普通流程 30–60 个工作日，加急约几天，几百元。
- [ ] **（可选）商标准备**：「Tonari」是常用日语词，显著性一般；如果以后想商业化，先做商标检索，别急着投入。
- [ ] **（可选）首个版本声明**：如果论文 / 比赛 / 大创要用，在 README 加一行版本引用信息（版本号、发布日期、仓库地址）。

---

## 6. 之后每版怎么发

1. 改代码 → 同步把版本号 5 处改成新版本（清单见 `CONTRIBUTING.md`「版本与发版」）。
2. 更新 `CHANGELOG.md`，复制 `RELEASE_NOTES_v0.34.0.md` 改成 `RELEASE_NOTES_vX.Y.Z.md`，并更新 README 顶部。
3. `node scripts/check.mjs && node --test tests/*.test.mjs` → 提交 → `git tag vX.Y.Z && git push origin main vX.Y.Z`。
4. 在 Actions 看构建完成，到 Release 粘贴 notes，补上 exe 校验值说明。

> 国内下载慢的话，可以再把 Release 的 exe 同步到 Cloudflare R2（免费额度 10GB 存储、下载不计费）或腾讯云 COS（几元 / 月），在 README 的下载区加一行镜像链接；GitHub Release 仍作为主源。

---

## 7. 许可证提醒

- 仓库代码与项目原创内容：MIT，**已经发布的 MIT 版本不可撤回**；以后想换协议只能对新版本 / 新仓库另发。
- 卡册原立绘：版权不明 → **永远不要**把它 commit 进仓库，也不要在 Release 附件里放（目前工作目录里的原立绘仍在本机，`.gitignore` 会挡住误提交；`scripts/check.mjs` 也会在暂存区检查告警）。
- 桌宠动作视频：仓库与 Release 均不含；如要放视频，请只用自己原创或已获授权、允许再分发的素材（`.gitignore` 会挡住 `*.webm`；确需入库请先确认授权）。
- 模型厂商名称与角色形象仅作社区二创称呼，不代表官方关联。
