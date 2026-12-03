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

| You want                                                            | Component       | Set                                                           |
| ------------------------------------------------------------------- | --------------- | ------------------------------------------------------------- |
| The screen every shot sits in: border, timecode, bars, contours     | `hud-chrome`    | `section`, `chapter`, `phase`, `clock`, `bpm`, `ground`       |
| A section or rule name: big number, eyebrow, English, Chinese, body | `section-head`  | `layout` (stack, side, text), `number`, `cn`, `mark`, `scale` |
| A wordmark: solid line, hollow line, Chinese on the accent          | `wide-title`    | `line1`, `line2`, `sub`, `frame`, `meta`, `url`, `credits`    |
| A start-up readout of label / value rows decoding in                | `boot-readout`  | `rows` (`NAME\|名称\|value`), `step`                          |
| Numbered records, a counter and totals                              | `record-list`   | `rows`, `current`, `from`/`to`, `totals`                      |
| A table divided by hairlines only                                   | `ledger-table`  | `cells` (first row the header)                                |
| Tiles with a current one that moves                                 | `chip-grid`     | `tiles`, `columns`; key `active`                              |
| A square card beside a cut-corner card being pressed                | `cut-button`    | `pressAt`, the two cards' words                               |
| Motion curves drawing out                                           | `curve-plot`    | `curves` (`LABEL\|中文\|snap`)                                |
| One word as large as the frame                                      | `big-word`      | `word`, `hollow`, `cn`, `index`                               |
| A screenshot as a figure (window or phone)                          | `screen-card`   | `src`, `look`, `label`, `shadow`; key `scroll`                |
| Numbered specification rows                                         | `spec-table`    | `rows`, `columns`; key `active`                               |
| Colour swatches                                                     | `swatch-row`    | `swatches`, `active`                                          |
| A command typed and answered, then what to tell the agent           | `terminal-card` | `command`, `output`, `quote`                                  |
| A huge hollow word or number behind a shot                          | `outline-word`  | `word`, `size`, `align`                                       |
| A dark status ticker                                                | `ticker-band`   | `items`, `speed`                                              |
| A transition: bars slamming across the cut                          | `shutter-wipe`  | `palette` (ink, accent, mix), `seed`, `direction`             |

Every component takes `accent`, `paper` (neutral, warm, cool) and `theme` (auto, light, dark: a dark section inside a light film sets it), and `exit` (wipe, fade, none). Four looks that go together: standard (yellow, neutral, contours), coldstore (ice, cool, grid), site (amber, warm, hatch), nightshift (lime, dark, plain). Set the same `accent` and `paper` on every component of a film.

## Build a film

- **One composition per section**, nested, each with its own `hud-chrome` over the whole frame (960, 540, 1920 × 1080, first, `enter: false` after the first section) and `clock` set to the section's start, so the timecode and bar counter run on across cuts. Give the section a `background` of its paper (`#F4F4F2` light, `#191919` dark).
- **Lay a shot out on the left margin**: the inner border is 48 px from the edge; start words at about 160 px. A rule shot is `section-head` (`layout: stack`) on the left and one figure component on the right; a chapter opener is `section-head` (`layout: side`) alone.
- **Cut with `shutter-wipe`** over the whole frame, centred on the cut (0.8–0.9 s), on top of everything, `allow.overlap` set. Use ink for most cuts and `accent` or `mix` once or twice a film. Hard cuts are fine between shots of one section.
- **Time it like a machine**: one entrance group per shot, everything in within a second; staggers of 38, 45 or 100 ms (the components do theirs); hold a shot 3–5 s so its words can be read.
- **Text**: every eyebrow, label and button is the product's own words; every number is real. Nothing in the film names this guide's terms (accent, trace, shutter…) unless the film is about the look itself.

## Lint

The look's small labels (eyebrows, the screen frame's counters, 14–18 px at 1080p) are under `text/too-small`'s floor on purpose: keep them to labels, never to what must be read. `token/raw-color` flags the section backgrounds: the look's paper is its own colour, not an M3 role.
