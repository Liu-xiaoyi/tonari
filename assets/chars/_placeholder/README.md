# assets/chars/_placeholder —— 开源占位立绘

- 10 张 `600×800` 的 SVG 占位图（`deepseek.svg` … `doubao.svg`），用于**干净 clone 没有 `assets/chars/*.png` 时**兜底：`js/characters.js` 捕获 `<img>` 加载失败后自动把 `assets/chars/<id>.png` 换成这里的同名 `.svg`，卡册 / 工作台 / 剧情都不会破图。
- 造型、配色与文件名均为本项目原创（几何笑脸，「开源占位立绘」角标），随项目代码以 **MIT** 授权，可随意替换 / 删除。
- 由 `scripts/make-placeholders.mjs` 按 `js/characters.js` 的配色生成；改了配色重新跑 `node scripts/make-placeholders.mjs` 即可。
- 自己放回正式立绘：把 `assets/chars/<id>.png`（3:4，建议 600×800 或更高）放到上一级目录即可，同名覆盖优先，无需改代码。
