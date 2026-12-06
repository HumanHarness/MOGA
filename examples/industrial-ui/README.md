# Industrial UI

Seventeen components for films with a clean industrial sci-fi look: paper and ink, one acid accent used only as a fill, a corner cut off whatever can be pressed, wide upper-case English over bold Chinese, real numbers as ornament, hairlines instead of boxes, and short mechanical motion. Filed in the library folder `industrial-ui` with the `industrial-ui` guide; they travel as one bundle, `@moga/industrial-ui`, with the film's 15 type and weight tokens (`iu.type.*`, `iu.weight.*`), which an import adds to the project's own tokens so a project retunes the whole look in one place.

| Tag             | What it draws                                                                                                         | Keyable    |
| --------------- | --------------------------------------------------------------------------------------------------------------------- | ---------- |
| `hud-chrome`    | the screen a film sits in: hairline border, title, date and tempo, a running timecode, phase, beat ruler, bar counter | –          |
| `section-head`  | a big number rolling in, a `//` eyebrow, wide English over bold Chinese, body text, the accent behind a few words     | –          |
| `wide-title`    | a wordmark: solid wide line, hollow line, Chinese on the accent, a cut-corner frame with a hatched shadow             | –          |
| `boot-readout`  | numbered label / value rows decoding from scrambled glyphs                                                            | –          |
| `record-list`   | numbered records stepping in, a counter, totals counting up                                                           | –          |
| `ledger-table`  | a table divided by hairlines only, rules drawing out                                                                  | –          |
| `chip-grid`     | cut-corner tiles, the current one in the accent                                                                       | `active`   |
| `cut-button`    | a square state card beside a cut-corner action card a pointer presses                                                 | –          |
| `curve-plot`    | the motion curves drawing out, three bars slamming in                                                                 | –          |
| `big-word`      | one word as large as the frame, its letters slamming in                                                               | `progress` |
| `screen-card`   | a screenshot as a figure: a window with a recording clock, or a phone                                                 | `scroll`   |
| `spec-table`    | numbered specification rows                                                                                           | `active`   |
| `swatch-row`    | colour swatches filling up                                                                                            | `active`   |
| `terminal-card` | a command typed and answered, then a line for the agent                                                               | –          |
| `outline-word`  | a huge hollow word behind a shot                                                                                      | –          |
| `ticker-band`   | a dark status ticker                                                                                                  | –          |
| `shutter-wipe`  | a transition across a cut: bars, blinds, an accent panel, a slanted sweep or a cut-corner iris                        | `progress` |

Every component takes `accent` (yellow, lime, ice, amber or a hex), `paper` (neutral, warm, cool), `theme` (auto, light, dark) and `exit` (none, wipe, fade). Every type size and every font weight is a step of one scale that a film can retune with `iu.type.<step>` and `iu.weight.<step>` tokens (see the guide and `tokens.json`). `compositions/pv.json` is a 3 min 27 s promo film at 60 fps for the pack made from them alone, section by section: boot, title, principles, six rules, three page types, motion, mobile, four looks, the parts, install, end.

```
node scripts/official-package.ts industrial-ui [project…]     # pack out/packages/moga-industrial-ui-<v>.mogapkg, import it into each project
node scripts/official-package.ts industrial-ui --publish      # and publish it to MOGA Hub as MOGA (staff signed in)
node cli/moga.ts render pv --project examples/industrial-ui
```

Each folder keeps its own copy of `kit.ts` (palette, curves, helpers) and `font.ts` (the bundled face), so it builds alone; keep the copies the same.

## Sources and licences

| File                        | Source                                                                                                                                                                                   | Licence     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| the look's rules and tokens | adapted from hhikr's open UI design skill, [github.com/hhikr/endfield-ui-skill](https://github.com/hhikr/endfield-ui-skill) ("all code, templates, tokens and rules may be used freely") | free to use |
| `components/*/font.ts`      | Saira (Copyright 2020 The Saira Project Authors), cut to Latin and figures with its width and weight axes, as WOFF2; `SAIRA-OFL.txt` beside it                                           | SIL OFL 1.1 |
| `media/screens/*.jpg`       | that skill's own example screenshots (made-up products and numbers), used as the film's figures                                                                                          | free to use |

No game's or studio's names, logos, characters, art, fonts or sound are used; the look is described, not copied, and every name, number and line in the film is made up for it.
