---
name: industrial-ui
kind: guide
description: Films with a clean industrial sci-fi look, as an operating screen or a development manual (paper and ink, one acid accent, cut corners, wide upper-case English over bold Chinese, real numbers as ornament, hairlines, short mechanical motion). Read before making a promo, a feature film or a title sequence in that look; place the industrial-ui components (hud-chrome, section-head, wide-title, boot-readout, record-list, ledger-table, chip-grid, cut-button, curve-plot, big-word, screen-card, spec-table, swatch-row, terminal-card, outline-word, ticker-band, shutter-wipe) instead of drawing these from shapes.
---

Seventeen components that make a film look like a machine's operating screen and read like a project's development manual. They carry the look's rules inside them, so your job is the words, the real numbers, the layout of each shot and its timing.

## The rules the components keep (keep them in what you add)

1. **One accent, as a fill.** `accent` (yellow, lime, ice, amber or a hex) only marks where we are, what can be pressed, or what to look at. Never a line or text on light paper, never a large field.
2. **A cut corner means "press me".** Pressable things lose a corner; text, pictures and display panels stay square.
3. **Wide English over bold Chinese.** A `//` eyebrow and a wide upper-case English line above a bold Chinese title (`// RECORDS` / `记录`). The English is a straight translation, not a style word.
4. **Numbers are the ornament.** Numbers, dates, counts and timecodes, all real: `hud-chrome` counts the film's own clock and bars, `record-list` counts to the figures you give. No fake technical text, barcodes or coordinates.
5. **Hairlines, not boxes.** 1 px rules divide space; no soft shadows, glows, gradients or rounded corners. A hatched shadow is allowed.
6. **Short, hard motion.** Things arrive fast and settle (`snap`), shutters and wipes start slow and stop hard (`mech`), exits are about two thirds of the entrance; no bounce, no decorative loops.

## Pick the component

| You want                                                            | Component       | Set                                                              |
| ------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------- |
| The screen every shot sits in: border, timecode, bars, contours     | `hud-chrome`    | `section`, `chapter`, `phase`, `clock`, `bpm`, `ground`          |
| A section or rule name: big number, eyebrow, English, Chinese, body | `section-head`  | `layout` (stack, side, text), `number`, `cn`, `mark`, `entrance` |
| A wordmark: solid line, hollow line, Chinese on the accent          | `wide-title`    | `line1`, `line2`, `sub`, `frame`, `meta`, `url`, `credits`       |
| A start-up readout of label / value rows decoding in                | `boot-readout`  | `rows` (`NAME\|名称\|value`), `step`                             |
| Numbered records, a counter and totals                              | `record-list`   | `rows`, `current`, `from`/`to`, `totals`                         |
| A table divided by hairlines only                                   | `ledger-table`  | `cells` (first row names the columns, first column the rows)     |
| Tiles with a current one that moves                                 | `chip-grid`     | `tiles`, `columns`; key `active`                                 |
| A square card beside a cut-corner card being pressed                | `cut-button`    | `pressAt`, the two cards' words                                  |
| Motion curves drawing out                                           | `curve-plot`    | `curves` (`LABEL\|中文\|snap`)                                   |
| One word as large as the frame                                      | `big-word`      | `word`, `hollow`, `cn`, `index`                                  |
| A screenshot as a figure (window or phone)                          | `screen-card`   | `src`, `look`, `label`, `shadow`; key `scroll`                   |
| Numbered specification rows                                         | `spec-table`    | `rows`, `columns`; key `active`                                  |
| Colour swatches                                                     | `swatch-row`    | `swatches`, `active`                                             |
| A command typed and answered, then what to tell the agent           | `terminal-card` | `command`, `output`, `quote`                                     |
| A huge hollow word or number behind a shot                          | `outline-word`  | `word`, `size`, `align`                                          |
| A dark status ticker                                                | `ticker-band`   | `items`, `speed`                                                 |
| A transition across a cut                                           | `shutter-wipe`  | `style` (bars, blinds, panel, sweep, iris), `label`, `palette`   |

Every component takes `accent`, `paper` (neutral, warm, cool) and `theme` (auto, light, dark: a dark section inside a light film sets it), and `exit` (none, the default: it stays whole until its shot ends; wipe; fade). Four looks that go together: standard (yellow, neutral, contours), coldstore (ice, cool, grid), site (amber, warm, hatch), nightshift (lime, dark, plain). Set the same `accent` and `paper` on every component of a film.

## Build a film

- **One composition per section**, nested, each with its own `hud-chrome` over the whole frame (960, 540, 1920 × 1080, first, `enter: false` after the first section) and `clock` set to the section's start, so the timecode and bar counter run on across cuts. Give the section a `background` of its paper (`#F4F4F2` light, `#191919` dark).
- **Lay a shot out on the left margin**: the inner border is 48 px from the edge; start words at about 160 px. A rule shot is `section-head` (`layout: stack`) on the left and one figure component on the right; a chapter opener is `section-head` (`layout: side`) alone.
- **Cut with `shutter-wipe`** over the whole frame, centred on the cut (0.9–1 s), on top of everything, `allow.overlap` set, and give it the `style` the cut means:
  - `bars` (ink) between shots of a run, such as one rule to the next, with `label` the next shot's name (`RULE 02   //   CUT CORNER = CLICKABLE`); `palette: accent` with the next look's `accent` when the colour itself changes.
  - `blinds` into a new part of the film, its `label` the part's number and name.
  - `panel` (`palette: accent`) into a chapter opener, its `label` the chapter's number; set the opener's `section-head` `entrance: fill` so the number fills in as the panel leaves.
  - `sweep` out of the opening readout and into the end card.
  - `iris` into a screen that changes theme (light to dark), or into a phone.
    Hard cuts are fine between shots of one section.
- **Never let words vanish on their own.** Leave `exit` at none: a shot's words stay until a transition covers them or the shot cuts. Use wipe or fade only for something that leaves while its shot goes on.
- **Time it like a machine**: one entrance group per shot, everything in within a second; staggers of 38, 45 or 100 ms (the components do theirs); hold a shot 3–5 s so its words can be read.
- **Text**: every eyebrow, label and button is the product's own words; every number is real. Nothing in the film names this guide's terms (accent, trace, shutter…) unless the film is about the look itself.

## Type

Every size comes from one scale (px at 1080p, times a component's `scale`): micro 20 (the screen frame's counters), label 24 (eyebrows, tags), caption 28, body 32, lead 44, title 76 (a rule's Chinese title), headline 120 (a page or chapter title), display 190 (a rule's number), hero 340 (a chapter's number). Small steps never go under 20 px however far a component is scaled down. To retune a film, set a step for every component at once with a MOGA dimension token in the project's tokens file, `iu.type.<step>` (`{ "iu": { "type": { "body": { "$type": "dimension", "$value": "36px" } } } }`), rather than scaling components one by one. Keep `scale` at 1 for a full-size shot; scale down only for a small card or a row of six.

Weights are one scale too: regular 400 (body), medium 500, semibold 600 (eyebrows, labels), bold 700 (values, names, button words), heavy 800 (wide English, big numbers), black 900 (bold Chinese, the largest words). Retune one with a number token `iu.weight.<step>` (`{ "iu": { "weight": { "heavy": { "$type": "number", "$value": 900 } } } }`); every component follows it. Importing `@moga/industrial-ui` adds these 15 tokens to the project's own tokens, filed in the `industrial-ui` folder; change one there.

## Lint

The screen frame's counters (20 px) sit on `text/too-small`'s floor and the labels at 24 px just over it; a component scaled down into a small demo card will go under it, so keep such cards to looking, not reading. `token/raw-color` flags the section backgrounds: the look's paper is its own colour, not an M3 role.
