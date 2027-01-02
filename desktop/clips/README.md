# desktop/clips · 桌宠动作视频（不带进仓库）

本仓库**不附带**任何桌宠动作视频，`desktop/clips/` 里只有这份说明。

- 没有视频文件时，桌面端桌宠显示 `desktop/pet-fallback.svg` 的静态占位图：气泡、点击、拖动、打盹、右键菜单都照常，只是不会动。
- 想让它动起来：把**你自己的** 640×360 透明 WebM（VP9 + alpha）按下面的文件名放进这个目录即可（文件名对应 `desktop/pet.js` 顶部的 `CLIP` 映射）：

| 文件名 | 用途 |
|---|---|
| `idle_breathing.webm` | 待机（循环） |
| `drag_dragged_in_midair.webm` | 被拖动时 |
| `daily_quick_nap.webm` | 打盹 |
| `work_deep_thought.webm` | 思考中 |
| `work_coding.webm` | 写代码 / 跑命令 |
| `work_taking_notes.webm` | 翻文件 / 记笔记 |
| `clicks_arrival_wave.webm`、`clicks_cheerful_wave.webm`、`clicks_happy_hop.webm` | 点击 / 回复开心的反应 |
| `daily_startled_awake.webm` | 出错 |

- 某个动作文件缺失时只会跳过那一段，不影响其他功能；`*.webm` 已被 `.gitignore` 排除，不会被误提交。
- 请只放**自己绘制 / 拍摄**或**授权允许再分发**的素材；来源不明或仅限非商用的视频不要提交进仓库。
