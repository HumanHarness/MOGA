# MOGA 样例工程

一条 15 秒的 MOGA 宣传片（用 MOGA 自己做的），三幕：明信片 → 素材和 App 画面 → logo。
主合成是 `compositions/promo.json`。

另一条是 94 秒的完整宣传片，主合成是 `compositions/moga-promo.json`：说不清、说十遍的痛点，四个章节（Agent 动手、圈出来、AI 也会审、真实的样子），审美变成规则，最后是实录和片尾。它全部由纯动效元素组成，每个镜头是一个嵌套合成（`el-*`），过渡是 `x-wipe`、`x-rise`。切点按配乐的拍子放（约 121 BPM），1080p 60fps。英文版在 `examples/sample-en`。

## 可以试着这样跟 Claude 说

- 把明信片这张图做成明信片一样的入场：从右下角飞进来，带一点旋转，落下时有阴影。
- 第二幕的三张照片太整齐了，像一叠照片那样错开一点。
- 字幕晚 0.3 秒出来。
- 结尾 logo 前加一个停顿，音乐在 logo 出现时稍微大声一点。
- 把配乐最后两秒淡出得更慢。

## 素材

| 文件                      | 来源                                                                                                 | 许可     |
| ------------------------- | ---------------------------------------------------------------------------------------------------- | -------- |
| media/postcard.webp       | StockSnap「Mountains Lake」                                                                          | CC0      |
| media/coffee.webp         | StockSnap「Coffee Latte」                                                                            | CC0      |
| media/desk.webp           | StockSnap「Macbook Laptop」                                                                          | CC0      |
| media/street.webp         | StockSnap「City Street」                                                                             | CC0      |
| media/music.mp3           | Freesound「Tropicorp Advertisement」by code_box, https://freesound.org/people/code_box/sounds/561190 | CC0      |
| media/app.webm            | MOGA 自己的录屏                                                                                      | 我们自有 |
| media/launch-sequence.mp3 | 配乐「Launch Sequence」，Vain 用 Suno 生成，供这个工程使用                                           | 我们自有 |
| media/studio-take.webm    | MOGA 自己的录屏（宣传片的实录镜头）                                                                  | 我们自有 |
