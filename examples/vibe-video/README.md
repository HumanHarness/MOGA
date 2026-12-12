# Vibe video · MOGA 宣传片

A 58-second MOGA promo, made in MOGA. Its shape follows flowith's "Vibe video" film (a wall of finished films, four
chapters of what people make, the community, "edit once, render only that", an end card). None of that film's
footage, pictures or wording is used: the pictures are MOGA's own example projects, Hub covers and Unsplash photos,
and the copy is MOGA's.

```sh
moga look promo --project examples/vibe-video --input '{"t":[1,3.5,9,15,21,29,35,40,45,50,55]}'
moga render promo --project examples/vibe-video
```

## Shots

| Time      | Left (text elements)                                                       | Right (code panel, `media/vv.js`)                                                                                                                     |
| --------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–6.5     | **Vibe video** · 说清楚要什么，Agent 写代码，MOGA 出片                     | A wall of films rendered from MOGA's example projects and photos; one is circled and gets a note (卡片弹得太厉害), then the wall dims under the title |
| 6.5–13    | 01 / 04 发布片 · 产品发布、App 上线、倒计时 · 改完文案就出片               | Three portrait cards: a launch opener, an app on a phone with a notification, a countdown                                                             |
| 13–19.5   | 02 / 04 数据动效 · 周报、增长、排行 · 数字一改，图跟着动                   | A split-flap board counting up, then a bar chart growing where it was                                                                                 |
| 19.5–26   | 03 / 04 实拍与 3D · three.js、着色器、实拍素材 · 放在同一条时间线上        | `footage-shot` chrome rings (MOGA's shader footage), then a photo graded with a before / after wipe                                                   |
| 26–32.5   | 04 / 04 讲解课 · 原理、教程、论文 · 一步一步讲给人看                       | A spring curve drawn as a card moves along it, the toy-like spring beside it                                                                          |
| 32.5–36.7 | 素材市场 · 工程、组件、音效 · 每一个都带完整工程                           | The Marketplace with real Hub projects; the pointer opens 云窗 Kumomado                                                                               |
| 36.7–41.5 | 看中哪支，点「打开工程」· 整套工程进 Studio · Agent 按你的话直接改         | The Studio: the ask typed in chat, the agent's operations, the preview retitled                                                                       |
| 41.5–47.5 | 哪里不对，圈出来 · 说一次，记成规则 · 之后每支都按它 lint                  | Circle → a bad note → `enter.overshoot ≤ 0.055` in TASTE.md → five later films linted, one fails                                                      |
| 47.5–52.6 | 改一处，只重渲那一处 · 帧缓存：没变的帧直接复用                            | Ten edits: full re-runs against MOGA's changed frames only; a filmstrip with the changed frames lit                                                   |
| 52.6–58   | MOGA · 你的审美，AI 记得住。· Claude Code · Codex · DeepSeek · trymoga.app | The mark morphs through M3E's shapes and settles on the soft-burst                                                                                    |

The motif is the MOGA mark's own shape: the chapter number sits in an M3E shape that morphs to the next one at each
chapter (soft-burst → cookie-9 → pentagon → sunny), and the end card morphs back to the soft-burst.

## Parts

- `compositions/promo.json`: the timeline. Copy is text elements (so `lint` checks reading time and `locales/` can
  translate it); each panel is a code element mounting one part of `media/vv.js`.
- `media/vv.js`: every panel, drawn on a canvas from time alone, coloured by the composition's tokens (`meta.seed`,
  `meta.theme`).
- `components/footage-shot`: copied from `examples/footage`.
- `media/stills/`: frames rendered from MOGA's example projects. `media/hub/`: covers of two Hub projects.
- `media/photos/`: Unsplash photos (Unsplash License), credited with `set_media_info`; `moga media_credits` lists them.
- `media/sfx/`: MOGA Hub's CC0 sound packs (`@moga/sfx-*`).

## Music

The bed is not in the project yet. Generate it in Suno at 111 BPM (one bar is 2.17 s, so each chapter is three bars),
put it at `media/bgm.mp3` and add it under the film:

```sh
moga add_sound --project examples/vibe-video --input '{"composition":"promo","src":"media/bgm.mp3","volume":0.8,"fadeOut":2}'
```

Then set `meta.bpm` to the track's tempo and move the cuts onto its downbeats.

## Placeholders to check before publishing

- The numbers in the data chapter (128,460 videos, +18.5%) are sample data, marked 示例数据.
- The cache chapter's bars are illustrative; measure a real edit (`render` twice, one element changed) for exact figures.
