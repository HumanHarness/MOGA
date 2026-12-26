---
name: industrial-ui
kind: guide
description: Films with a clean industrial sci-fi look, as an operating screen or a development manual (paper and ink, one acid accent, cut corners, wide upper-case English over bold Chinese, real numbers as ornament, hairlines, short mechanical motion). Read before making a promo, a feature film or a title sequence in that look; place the industrial-ui components (hud-chrome, section-head, wide-title, boot-readout, record-list, ledger-table, chip-grid, cut-button, curve-plot, big-word, screen-card, spec-table, swatch-row, terminal-card, outline-word, ticker-band, shutter-wipe) instead of drawing these from shapes.
---

Seventeen components that make a film look like a machine's operating screen and read like a project's development manual. They carry the look's rules inside them, so your job is the words, the real numbers, the layout of each shot and its timing.

## The rules the components keep (keep them in what you add)

1. **One accent, as a fill.** The accent only marks where we are, what can be pressed, or what to look at. Never a line or text on light paper, never a large field.
2. **A cut corner means "press me".** Pressable things lose a corner; text, pictures and display panels stay square.
3. **Wide English over bold Chinese.** A `//` eyebrow and a wide upper-case English line above a bold Chinese title (`// RECORDS` / `记录`). The English is a straight translation, not a style word.
4. **Numbers are the ornament.** Numbers, dates, counts and timecodes, all real: `hud-chrome` counts the film's own clock and bars, `record-list` counts to the figures you give. No fake technical text, barcodes or coordinates.
5. **Hairlines, not boxes.** 1 px rules divide space; no soft shadows, glows, gradients or rounded corners. A hatched shadow is allowed.
6. **Short, hard motion.** Things arrive fast and settle (`snap`), shutters and wipes start slow and stop hard (`mech`), exits are about two thirds of the entrance; no bounce, no decorative loops.

## Pick the component

| You want                                                            | Component       | Set                                                                                                         |
| ------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------- |
| The screen every shot sits in: border, timecode, bars, contours     | `hud-chrome`    | `title`, `section`, `chapter`, `phase`, `clock`, `bpm`, `ground`                                            |
| A section or rule name: big number, eyebrow, English, Chinese, body | `section-head`  | `layout` (stack, side, text), `number`, `title`, `cn`, `mark`, `entrance`                                   |
| A wordmark: solid line, hollow line, Chinese on the accent          | `wide-title`    | `line1`, `line2`, `sub`, `frame`, `metaLabels`, `metaValues`, `url`, `credits`                              |
| A start-up readout of label and value rows decoding in              | `boot-readout`  | `tags`, `labels`, `vals`, `cjkVals`, one entry a row; `pace`                                                |
| Numbered records, a counter and totals                              | `record-list`   | `tags`, `dates`, `names`, `counts`, `current`, `from`, `to`, `tlabels`, `tfinal`                            |
| A table divided by hairlines only                                   | `ledger-table`  | `heads`, `ncols`, and the cells row by row in `words` or, for numbers, `figs`                               |
| Tiles with a current one that moves                                 | `chip-grid`     | `numbers`, `labels`, `columns`; key `active`                                                                |
| A square card beside a cut-corner card being pressed                | `cut-button`    | `pressAt`, the two cards' words                                                                             |
| Motion curves drawing out                                           | `curve-plot`    | `labels`, `cns`, `kinds` (snap, mech, ease)                                                                 |
| One word as large as the frame                                      | `big-word`      | `letters`, one entry a letter, `hollow`, `cn`, `index`                                                      |
| A screenshot as a figure (window or phone)                          | `screen-card`   | `src`, `imageW`, `imageH`, `look`, `label`, `shadow`; key `scroll`                                          |
| Numbered specification rows                                         | `spec-table`    | `cn`, `en`, `v`, the cells row by row, `ncols`, `x0` and `w0` (each column's place and width); key `active` |
| Colour swatches                                                     | `swatch-row`    | `labels`, `colours`, `active`                                                                               |
| A command typed and answered, then what to tell the agent           | `terminal-card` | `command`, `line`, `outs`, `quote`                                                                          |
| A huge hollow word or number behind a shot                          | `outline-word`  | `word`, `size`, `align`                                                                                     |
| A dark status ticker                                                | `ticker-band`   | `run` (the words once through), `copies`, `pace`                                                            |
| A transition across a cut                                           | `shutter-wipe`  | `style` (bars, blinds, panel, sweep, iris), `label`, `palette`                                              |

```tsx
import SectionHead from '@moga/industrial-ui/section-head.tsx';

<SectionHead
  id="rule"
  x={660}
  y={540}
  boxW={1000}
  boxH={300}
  duration={4}
  number="02"
  eyebrow="// RULE 02"
  title="CUT CORNER"
  cn="切角表示可以按"
  signal="#7DE6FF"
/>;
```

`boxW` and `boxH` are the component's box, and `x`, `y` its centre. The accent is `signal`, with `onSignal` for the words on it; `ink`, `ink2` and the other colours follow the film's theme (`light-dark(<light>, <dark>)`). `exit` is `none` (it stays whole until its shot ends), `wipe` or `fade`. Accents that go with the look: yellow `#FFFA00`, ice `#7DE6FF`, amber `#FFB31F`, lime `#B8FF3D`. Set the same accent on every component of a film. `element_params` lists everything a component takes.

## Build a film

- **One composition per section**, nested, each with its own `hud-chrome` over the whole frame (first in the section, `enter={0}` after the first one) and `clock` set to the section's start, so the timecode and bar counter run on across cuts. Give the section a `background` of its paper (`#F4F4F2` light, `#191919` dark).
- **Lay a shot out on the left margin**: the inner border is 48 px from the edge; start words at about 160 px. A rule shot is `section-head` (`layout="stack"`) on the left and one figure component on the right; a chapter opener is `section-head` (`layout="side"`) alone.
- **Cut with `shutter-wipe`** over the whole frame, centred on the cut (0.9–1 s), on top of everything, and give it the `style` the cut means:
  - `bars` (ink) between shots of a run, such as one rule to the next, with `label` the next shot's name (`RULE 02   //   CUT CORNER = CLICKABLE`); `palette="accent"` with the next look's `signal` when the colour itself changes.
  - `blinds` into a new part of the film, its `label` the part's number and name.
  - `panel` (`palette="accent"`) into a chapter opener, its `label` the chapter's number; set the opener's `section-head` `entrance="fill"` so the number fills in as the panel leaves.
  - `sweep` out of the opening readout and into the end card.
  - `iris` into a screen that changes theme (light to dark), or into a phone.
    Hard cuts are fine between shots of one section.
- **Never let words vanish on their own.** Leave `exit` at none: a shot's words stay until a transition covers them or the shot cuts. Use wipe or fade only for something that leaves while its shot goes on.
- **Time it like a machine**: one entrance group per shot, everything in within a second; staggers of 38, 45 or 100 ms (the components do theirs); hold a shot 3–5 s so its words can be read.
- **Text**: every eyebrow, label and button is the product's own words; every number is real. Nothing in the film names this guide's terms (accent, trace, shutter…) unless the film is about the look itself.

## Type

Every size comes from one scale (px at 1080p, times a component's `zoom`): micro 20 (the screen frame's counters), label 24 (eyebrows, tags), caption 28, body 32, lead 44, title 76 (a rule's Chinese title), headline 120 (a page or chapter title), display 190 (a rule's number), hero 340 (a chapter's number). Keep `zoom` at 1 for a full-size shot; go lower only for a small card or a row of six.
