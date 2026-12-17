# Text animators: arranging a text's per-unit motion in the Studio

How a person sees and arranges a text's per-unit animation (each character, word or line moving in turn) on the
timeline, in an element's values and on the preview. The engine side (`split`, `stagger`, the `unit*` values, `<Units>`,
`<Outline>`, `<Trim>`) is in [nodes](nodes.md) and [tsx-expressions](tsx-expressions.md); this page is the Studio's.
Terms are in [GLOSSARY.md](../../GLOSSARY.md).

_Proposed 2026-12-16, for MOGA 1.0. Written while the requester was away and asked for the work to go on: the choices
below are the recommended ones, built in that order, and open to change at review._

## 1. What After Effects does, and what MOGA keeps

<a id="after-effects"></a>

An After Effects text layer opens to `Text › Animator N › Range Selector N › Advanced`, then the animator's own
values. An animator is a set of offsets (position, scale, opacity, blur, fill, tracking, character offset…); a range
selector says how much of the offset each unit gets (`Start`, `End`, `Offset` in percent or by index, `Based On`
characters, words or lines, `Shape` square, ramp, triangle, round or smooth, `Ease High/Low`, `Randomize Order`); a
layer may stack several animators and an animator several selectors (add, subtract, intersect…), plus wiggly and
expression selectors. A per-unit move is made by keyframing the selector's `Offset` while the values stay still, which
is powerful and hard to read: the move a person sees is never written anywhere as keyframes.

| After Effects                                           | MOGA                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Animator values (position, scale, opacity, blur…)       | The text's `unitY`, `unitScale`, `unitOpacity`, `unitBlur`, `unitWeight`, `unitRotateX`, `unitGlyph`, keyframed as **one unit moves** |
| Range selector, `Based On`                              | `split`: `chars`, `words`, `auto` (a character in Chinese, Japanese and Korean, a word elsewhere), `lines`                            |
| Range selector `Offset` keyframed (a sweep)             | `stagger`: each unit plays the same keyframes that much later than the one before                                                     |
| `Randomize Order`, shapes, ease high and low            | an order and a spread of the delays ([§4](#order), later)                                                                             |
| A layer's own mask per character ("rise out of a line") | `unitMask`                                                                                                                            |
| Expression selector                                     | an expression of the unit: `unitY={(t, p) => …}` with `p.i`, `p.n`, `p.u`                                                             |
| Several animators, per-unit fonts and fills, wiggly     | `<Units>`: nodes drawn once per unit, anything a node takes, by `p.*` ([§5](#nodes))                                                  |
| Create shapes from text                                 | `<Outline>`: the glyphs as one path, then booleans, `<Trim>`, emitters                                                                |

**Decision: one animator per text, keyframed as one unit moves.** The keyframes a person sees are the keyframes that
play: the first unit's, and every other unit's the same, `stagger` later. A person reads the whole move from the rows
alone, an agent writes it as ordinary keyframes, and every timeline tool (ease, copy, move, curves) works on it
unchanged. This is how Apple Motion's Sequence Text and most motion-design kits time text, and it is what the engine
and the shipped kinetic-type pack already use.

What it costs: two moves on one text with different timing (letters rise one by one while a colour sweeps by words)
need `<Units>` or two texts, not two stacked animators; a selector that holds a range still (words 3 to 5 red) is a
`mark` or a `<Units>` expression, not a keyframed range. Both are rarer than an entrance or exit, and the node level
does them without a second animator model to learn.

## 2. The timeline: a text opens to its 逐字动画 group

<a id="timeline"></a>

A text's row opens (its chevron, or its keyframe chip) as any layer does. Its unit values are not listed among its other
values but in a group of their own, **逐字动画**, after them:

```
▾ 标题  ───────────────────────────────────────────────
     opacity           ◆───────◆
   逐字动画  [按字 ▾] 错开 [0.04 s] [遮罩] [+]   ▕▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▏ ← one bar per text, ticks per unit
       上下位移   40 px   ◆─────◆                 (first unit's keys, last unit's end)
       不透明度   0       ◆───◆
```

- **The group's header** holds the animator's settings, which are not keyframed: how the text splits (按字, 按词, 按字
  或词 for `auto`, 按行), how far apart units start (错开, seconds, a number field dragged or typed), the mask
  (遮罩), and **+** to add a unit value. A text without an animator shows the header with only **+** while it is opened
  with all its values: the first value added also writes `split="auto"` and `stagger={0.04}`.
- **Its rows** are the unit values written on the text, each with its name in words (上下位移, 缩放, 不透明度, 模糊,
  字重, 翻转, 换字), its value at the playhead, ◇ and the keyframes of one unit, exactly as any keyframe row
  ([timeline: keyframe rows](timeline.md#keyframe-rows)). An expression of the unit (`(t, p) => …`) shows as its
  formula and cannot be keyframed, as any expression.
- **The cascade bar** on the header's lane spans from the earliest unit keyframe to the latest keyframe plus `stagger`
  × (units − 1), when the last unit lands, with a tick where each unit starts. Its right end dragged sideways sets
  `stagger` (held while dragged, written once when let go, [held values](studio.md#held-values)); its body pressed picks
  every unit keyframe, so they move or ease together.
- **+** lists the unit values the text does not have yet. One picked is written with an entrance at the playhead, the
  way it most often starts: from its own entering value (上下位移 40 px, 缩放 0.6, 不透明度 0, 模糊 12, 翻转 −90°, 字重 200)
  to where it rests, over 0.4 s, out(3). A person changes or deletes those keyframes as any.
- The group's right-click menu takes the animator away (every `unit*`, `split`, `stagger` and `unitMask`, one write).

Every write is an operation agents already have (`set_tsx_attr`, `set_tsx_attrs`, `set_param`), so nothing here is
only the Studio's ([operation first](../../AGENTS.md)). The labels and entering values are one catalogue in core
(`core/text-animator.ts`), read by the timeline, the element's values and `element_params` (`group: "units"`, so an
agent sees the same grouping).

## 3. The element's values (调整) show the same group

<a id="values"></a>

A text's values under its row in a TSX composition's tab ([nodes TB7](nodes.md)) list the same group with the same
header and rows, so a text is arranged the same way wherever its values are opened: its own values, then the header
(split, stagger, mask, +), then its animator's values a step in, unit values named in words and in the catalogue's
order. split, stagger and unitMask live in the header only, never as rows of their own. The header is one component
(`studio/features/units-header.tsx`) given the text's animator and a way to write: the timeline reads element_params and
writes with set_tsx_attrs, the tab reads the open file's tree and writes through the file's edit queue, so an edit there
is undone with the tab's other edits.

## 4. Order and spread of the delays

<a id="order"></a>

Three values of the text join `stagger`, in the engine (`engine/format` TEXT spec, `unit_delays`) and in the header:

- `staggerFrom`: `start` (default), `end`, `center`, `edges`, `random`: which unit goes first, as After Effects' range
  direction and Randomize Order. `center` and `edges` count steps from the middle, so they take half as many; an even
  count's two middle units go together.
- `staggerSeed`: which shuffle `random` takes (0 unless set); the header's 重新打乱 writes the next one.
- `staggerEase`: how the delays spread over the steps, a curve from 0 to 1 as a key's ease writes one (a named curve,
  `cubic-bezier(…)` or an easing token; linear by default; `in` bunches the early units together and spreads the late
  ones), as the range selector's ease high and low. A hold, a spring or handles are refused: they are no spread.

Unit `i` starts `stagger × steps × ease(rank(i) / steps)` after the first, so the first and the last unit stay where an
even spread puts them. The header puts both in one 顺序与分布 menu next to the stagger, offering linear, in, out and inOut
as words; any other curve written in the source is kept. The cascade bar's ticks are where the units start
(`core/text-animator.ts` unitDelays, the engine's arithmetic and shuffle, checked against the same cases), and its end
dragged sets the stagger for those steps.

## 5. The preview shows the units

<a id="preview"></a>

While a picked text's 逐字动画 group shows on the timeline (its layer open with an animator), or one of its unit
keyframes is picked, the preview edges each unit's box thinly with its order number on a chip under it
(1, 2, 3 in the order they start, so a random order reads at a glance), the units moving at the playhead in solid
primary. Edges and chips are what a picked box is drawn with: no tint over the glyphs, and they read on a light frame
in the dark theme too. The engine reports the units' boxes for the frame it drew (with the text's other boxes, in the
same answer). The boxes are an overlay of the preview canvas ([preview canvas](https://github.com/HumanHarness/MOGA/issues/1760)),
drawn outside the frame too. The engine's `PreviewBox` carries `units`: each unit's rest box (the text's own
`unit_runs`, measured by the painter) moved by its look's `unitY` and scaled by its `unitScale` about the box's middle,
mapped to the frame as the text's own box is. The Studio numbers them and finds the moving ones itself from the
animator it already reads (`unitMarks`: each unit's delay and the unit keyframes' span), so the engine answer stays
geometry. The DOM stage says no units, so nothing is drawn over it.

## 6. Presets and the node level

<a id="nodes"></a>

- **Presets.** **+** also lists named animators (上升, 弹出, 模糊聚焦, 翻转, 打字, 解码), the kinetic-type pack's moves
  written as a text's own split, stagger and unit keyframes at the playhead, so they can be changed afterwards like any
  keyframes. A preset takes the text's animator's place (`core/text-animator.ts` `PRESETS`, `presetSets`): what it does
  not write is taken away, so applying one after another never mixes them. Decode keys `unitGlyph` through the
  preset's own `glyphs`, then to -1 (the character itself). _Phase 3, done._
- **To nodes.** The group's name right-clicked offers 转为逐字节点 and 转为轮廓 (`convert_text`,
  `core/text-convert.ts`). 转为逐字节点 makes the text a `<Units>` over it: the text's place and time move onto the
  `<Units>` (it draws its units in its own place), its look stays on the text, and each unit value becomes the value of
  a unit `<Text>` with no words of its own (unitY → y, unitOpacity → opacity, unitScale → scale, unitBlur → blur,
  unitRotateX → rotateX, unitWeight → weight), keyed as `{ keys, expr: (value, t, p) => valueAt(t - delay) }`. The
  delay is the animator's order and spread written in `p` (`p.i * 0.05`, the middle out as
  `floor(abs(2 * p.i - (p.n - 1)) / 2)`, in/out/inOut as cubics of the rank); a shuffle or a curve written as a token
  has no such expression, so each unit's delay is written out, which needs the units counted (refused for lines).
  Nothing on the frame moves, and the units can then take fonts, fills or turns of their own. A mask, a turn about the
  baseline (`unitOriginY`) and a scramble have no node attribute: the conversion is refused until they are taken away.
  转为轮廓 wraps the text in an `<Outline>` filled with its colour and stroked with its stroke, taking its time, opacity
  and switches; an outline is one path, so the animator is taken away. `<Units>` and `<Outline>` show on the timeline as
  child rows of the tree and in the graph view as boxes. _Phase 3, done._

**Why no bespoke panel per effect.** After Effects gives each effect its own controls; MOGA's effects on a text are
values and nodes, each described by its spec (type, range, unit, the name a person reads). The controls are made from
that, as for any element, and only a value whose kind needs more than a number gets its own control (the glyphs a
decode draws from: a text field; a `mark`: words picked on the preview).

## 7. Phases

1. The timeline's 逐字动画 group (§2): header, rows, cascade bar with its `stagger` drag, **+**, removal; the catalogue
   in core and `group: "units"` in `element_params`.
2. The element's values (§3, done), order and spread (§4, done), units on the preview (§5).
3. Presets, to nodes, to outline (§6, done).
