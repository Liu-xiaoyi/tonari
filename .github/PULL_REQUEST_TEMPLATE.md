## 改了什么

<!-- 一两句话说明本 PR 的目标；如有相关 Issue 写 Fixes #123 -->

## 怎么验证

<!-- 你的测试步骤 / 截图 / 录屏；UI 改动请附截图 -->

- [ ] 本地跑过 `node scripts/check.mjs`
- [ ] 手动验证：发送 / Alt+Enter 排队 / Enter 插话 / 工具调用（如涉及）
- [ ] 干净 clone 下仍可用（若改了立绘 / 桌宠 / 资源加载）

## 检查清单

- [ ] 没有提交 `desktop/node_modules`、`desktop/dist`、`*.exe`
- [ ] 没有提交 `assets/chars/*.png`、`desktop/clips/*.webm` 或其它授权不明的素材
- [ ] 没有提交 API Key、本机路径、个人隐私
- [ ] 新素材为原创或 MIT / CC0 / CC-BY 等可再分发授权，并在 `THIRD_PARTY_NOTICES.md` 登记
- [ ] 新增第三方库已登记许可证；未引入外链 CDN / 在线字体
- [ ] 改了通用界面文案的，已尽量同步 `js/i18n-en.js` / `js/i18n-ja.js`
- [ ] 改了版本相关内容的，5 处版本号一致（见 `CONTRIBUTING.md`）
