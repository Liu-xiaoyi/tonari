# 第三方组件与素材声明（Third-Party Notices）

本项目主体代码以 **MIT** 许可证发布（见 `LICENSE`，版权人：Tonari contributors）。下列第三方组件、素材与授权各自独立，不因项目 MIT 而改变。

## 随仓库分发的组件

| 组件 | 位置 | 许可证 / 说明 |
|---|---|---|
| **qrcode-generator 1.4.4**（Kazuhiko Arase） | `js/qrcode.js` | MIT，原版权头保留在文件顶部；用于伙伴区「手机扫码传文件」二维码 |
| **Electron**（开发 / 运行时） | `desktop/node_modules`（不入库，由 `npm ci` 安装） | MIT；打包后的应用内含 Electron 及其 Chromium / Node 组件，遵循其各自的开源许可（安装包内可见 `LICENSES.chromium.html`） |
| **electron-builder**（仅构建） | `desktop/node_modules`（不入库） | MIT；只在构建安装包时使用，不随应用分发 |

除上表外，前端**没有**引入其他第三方 JS / CSS 库、字体或 CDN 资源；界面图标与装饰由 CSS / 内联 SVG 绘制。

## 随仓库分发的内容（项目原创）

- **代码**：`js/`、`css/`、`desktop/`、`bridge/`、`scripts/`、`index.html` 等 —— MIT。
- **场景背景** `assets/bg/*.jpg`：本项目用 AI 生成的 5 张场景图，随项目以 MIT 发布。
- **占位立绘** `assets/chars/_placeholder/*.svg`：本项目原创的几何风占位图（由 `scripts/make-placeholders.mjs` 生成），随项目以 MIT 发布。
- **桌宠静态占位图** `desktop/pet-fallback.svg`：本项目原创的简单几何风小鲸鱼占位图，随项目以 MIT 发布。
- **应用图标** `assets/icon*.png`、`assets/favicon.ico`、`desktop/build/icon.*`：为本项目专门绘制 / 生成，随项目以 MIT 发布。
- **音效**：由 `js/audio.js` 在浏览器内实时合成，不含外部音频文件。
- **剧情 / 文本**：《千核市：明天见》与「第 1 天之后」的剧情、角色台词、设计文档 —— 项目原创，随项目以 MIT 发布。

## 不随仓库分发的素材（已 `.gitignore`）

### 1. AI 卡册立绘 `assets/chars/*.png`

- 10 张 600×800 PNG 裁切自一张网友整理的「AI 娘形象对照图」，属二创 / 合集性质，**版权归属不明**，仅作作者本地演示与个人学习使用。
- **不在本仓库、不在 Release 安装包中**（.gitignore 排除；Clone 后由 `_placeholder/*.svg` 自动兜底）。
- 如需正式立绘：请使用自己绘制或已获授权 / CC0 的素材，按 3:4 放到 `assets/chars/<id>.png`，无需改代码（详见 `assets/chars/README.md`）。

### 2. 桌宠动作视频 `desktop/clips/*.webm`

- **本仓库与官方 Release 安装包均不包含任何桌宠动作视频**；`desktop/clips/` 只随仓库带一份说明（`README.md`）。
- 缺省时桌面端桌宠显示本项目原创的静态占位图 `desktop/pet-fallback.svg`（MIT），气泡、点击、拖动、打盹、右键菜单照常可用。
- 如需动作视频，请自备（自行绘制 / 拍摄或已获授权、允许再分发的 640×360 透明 WebM，按 `desktop/clips/README.md` 里的文件名放入）。
- 请勿把来源不明或仅限非商业使用的素材提交进本仓库（`.gitignore` 已排除 `desktop/clips/*.webm`）。

## 使用提醒

- 本项目与 OpenAI、Anthropic、Google、DeepSeek、智谱、阿里通义、月之暗面、百度、字节跳动、xAI、Grok 等模型厂商无隶属或背书关系；卡册中的名称与角色是社区二创 / 拟人化称呼，相关商标归各自权利人所有。
- 你在应用里调用的模型 API 产生的费用、数据与合规责任由你与对应服务商承担。
