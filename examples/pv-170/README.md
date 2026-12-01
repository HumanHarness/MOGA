# Tobs 1.7.0 宣传片开头（复刻样例）

Tobs 1.7.0 宣传片（v5.3）前 38 秒在 MOGA 里的复刻。用来示范：一条做好的片子怎么拆成 MOGA 的预合成，再一段一段对着原片调。主合成是 `compositions/open.json`。

## 结构

五个镜头，每个是一个场景，画面由一个代码图层画（`code/` 里的 ES 模块，`draw(t)` 每帧被调用）：

| 场景     | 时间        | 模块          | 内容                                                                    |
| -------- | ----------- | ------------- | ----------------------------------------------------------------------- |
| intro    | 0–9.5 s     | `intro.js`    | 「你的 AI 正在更新」，进度条变彩虹，彩虹楔形铺满屏，100% 框             |
| cover    | 9.5–11.8 s  | `cover.js`    | 封面从黑里推出、拉远、泛光，被下一页顶上去                              |
| sessions | 11.8–17.3 s | `sessions.js` | 三个 Agent App 的窗口轮流放大，会话数往上涨，然后提问                   |
| title    | 17.3–25.1 s | `title.js`    | 「隆重介绍」，Tobs 一个字母一个字母落下，散开成 Team of Bots，logo 弹出 |
| bento    | 25.1–38.3 s | `bento.js`    | 功能卡片拼成一面墙，镜头一张张看过去                                    |

- **弹性动画用 Anime.js。** `code/lib.js` 的 `timeline()` 建一条暂停的 Anime.js 时间线，位置写成片子里的秒数，`draw(t)` 里 `seek(t)`。落字、散开、logo、100% 框、卡片入场和图标波浪都是 `spring({ bounce, duration })`。
- **Bento 的镜头是 MOGA 的场景摄像机**（`open.json` 里 `bento.camera`）：每一站用弹簧 `{ "bounce": 0.12, "dur": 0.5 }`，起步就快、略冲过头再停稳；`motionBlur` 让快速移动时画面带模糊。
- **时间点是量出来的。** 每个动作的起点和快慢都对着原片每帧的画面变化量（运动能量）调过。

## 和原片对照速度

```sh
node cli/moga.ts render --project examples/pv-170 --composition open
python3 scripts/motion-energy.py <原片.mp4> examples/pv-170/out/open.mp4 38.3 --parts 0,9.533,11.8,17.333,25.1,38.2
```

脚本按秒打印两条片子的运动能量，以及每段的相关度（1 是节奏完全一致）。当前五段都在 0.82 以上，全片 0.91。

## 可以试着这样跟 Claude 说

- Bento 的镜头停得再干脆一点，少冲过头。
- Tobs 落下来时多弹一下。
- 图标波浪从中间往两边。
- 彩虹铺屏再快 0.1 秒。

## 素材

| 文件                                               | 来源                                                        | 许可                          |
| -------------------------------------------------- | ----------------------------------------------------------- | ----------------------------- |
| media/cover.webp                                   | Tobs 1.7.0 宣传片封面                                       | 我们自有                      |
| media/tobs-logo.webp                               | DeepSeekBot `promo-pv` 技能的 Tobs 图标                     | 我们自有                      |
| media/score.mp3                                    | 1.7.0 宣传片 v5.3 的声音（前 38 秒，BGM 是 Liquid Moon v2） | 随原片                        |
| media/icons/qq, wechat, discord, apple, ubuntu.svg | simple-icons 16.0.0                                         | CC0（图标本身是各品牌的商标） |
| media/icons/slack.svg                              | simple-icons 13.21.0                                        | CC0（同上）                   |
| media/icons/windows.svg                            | simple-icons 9.21.0（片中画的是透视的四格，这个文件备用）   | CC0（同上）                   |
