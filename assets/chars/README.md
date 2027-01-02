# assets/chars —— AI 卡册立绘底图

- 10 张 3:4 卡面底图，600×800 PNG：
  `deepseek.png` `claude.png` `gpt.png` `grok.png` `gemini.png` `glm.png` `qwen.png` `kimi.png` `wenxin.png` `doubao.png`
- 来源：从用户提供的一张网友整理的「AI 娘形象对照图」中裁切（DeepSeek 大肥鱼 / Claude 橙发大小姐 / GPT 银发龙娘 / Grok 夜市摊主 / Gemini 猫系偶像 / GLM 黑猫书虫 / Qwen 执扇才女 / Kimi 月读少女 / 文心一言先生 / 豆包团子），裁掉原标题与边框后放大至 600×800 并轻锐化。
- 版权：对照图属二创 / 合集性质，版权归属不明；**仅作本地演示与个人学习使用**。公开开源前请替换为自制或已获授权的立绘。
- 替换方式：保持 3:4 竖幅（建议 600×800 或更高），同名放入本目录即可，代码无需修改；角色对应的脸部坐标（腮红位置）在 `js/characters.js` 的 `cx/cy` 中调整。
- 开源仓库：这 10 张 PNG 已被 `.gitignore` 排除，不进版本库、不随开源包分发。没有放 PNG 时，前端自动回退到 `_placeholder/` 里的原创几何占位图（MIT，见 `_placeholder/README.md`），不会破图。
