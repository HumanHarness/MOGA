---
name: data-motion
kind: guide
description: Numbers and charts that move. Read before showing a number, a share, a ranking, a trend or a before-and-after in a video; place a data motion component (bar-chart, line-chart, ring-stat, count-up, dumbbell-chart, unit-grid) instead of drawing bars, lines or counters from shapes.
---

These six components each turn one kind of figure into a short, readable moment: the chart builds in the order the eye reads it, every number counts to its value as the mark that carries it lands, it holds still long enough to be read (with a slow push), and it leaves together. They draw in the scheme's roles (primary for the data, the surfaces for tracks), so light, dark and the project's seed all work. Your job is the numbers, the one thing to look at, and the time it needs.

## Pick the component

| The point you are making                        | Component        | Set                                                                                                   |
| ----------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------- |
| One headline number ("12,480 videos")           | `count-up`       | `target`, `prefix`, `suffix`, `label`; `look="tile"` for a card                                       |
| A share of a whole, as a percentage             | `ring-stat`      | `amount`, `total` (100), `suffix`, `label`                                                            |
| A share as people or things ("73 in every 100") | `unit-grid`      | `amount`, `total`, `columns`, `shape`, `label`                                                        |
| Which is biggest, a ranking                     | `bar-chart`      | `items`, `values`, `peak`, `orient="rows"`, `hi` the winner                                           |
| A few periods side by side                      | `bar-chart`      | `items`, `values`, `peak`, `orient="columns"`                                                         |
| A trend over time                               | `line-chart`     | `items`, `values` in order, `tans`, `ticks`, `lo`, `peak`, `high`; the marker lands on the last value |
| How much each thing changed                     | `dumbbell-chart` | `items`, `froms`, `values`, `chips`, `peak`; `before` and `after` name the two sides                  |

A chart takes lists of text: the labels in `items`, the numbers in `values`, written as they should read (`'98.6'`). Work out the rest from them:

- `peak` is the end of the axis: the largest value in `bar-chart`, a round number above it in the other two.
- `hi` is the index of the bar to light, from 0 (-1 for none).
- `places` is how many decimals a count shows, and `valueText` how a value reads (`{}%`).
- `line-chart` also takes `tans`, the slope of the curve at each point in value per step (0 at a turn, the mean of the slopes on either side elsewhere), `ticks` for the axis, `lo` for its foot and `high` for the largest value.
- `chips` in `dumbbell-chart` is each change as written (`'+29'`).

Four to six bars or points read on video; past eight nothing does. One chart, one point.

## Place it

Each takes its own box (`width`, `height`) and fills it; type is sized from the box (designed at 1600 × 900 for the charts), so a chart much smaller than about 1200 × 640 has small labels: give the figure most of the frame.

- **Charts** (`bar-chart`, `line-chart`, `dumbbell-chart`): about 1440 × 780 at the centre (960, 540). `title` goes inside the box, above the chart; leave it empty when a headline elsewhere says it.
- **`count-up`**: 1400 × 640 plain at the centre; as a `tile`, about 500 × 440, three in a row at x 400, 960, 1520.
- **`ring-stat`**: about 480 × 640 each (the label sits under the ring); three in a row at x 400, 960, 1520 compare shares.
- **`unit-grid`**: about 1440 × 680 puts the number beside the grid; a narrow box (700 × 900) stacks it under.

```tsx
import BarChart from '@moga/data-motion/bar-chart.tsx';

<BarChart
  id="visits"
  x={960}
  y={540}
  width={1440}
  height={780}
  duration={5}
  items={['Search', 'Social', 'Email', 'Direct']}
  values={['42', '31', '18', '9']}
  peak={42}
  hi={0}
  title="Where visits come from"
  valueText="{}%"
/>;
```

## Time it with the element

- `delay` (default 0.2 s) is when it begins, counted from the element's start. Several side by side: start them 0.15–0.2 s apart, left to right.
- It builds in about 2 s (bars 0.12 s apart, the line over `draw` seconds, each count 1.5 s), then holds. With `hold` 0 (the default) it **leaves so that it is gone at the element's end**: give the element the build plus at least 2 s to read the numbers (a chart with labels: 3 s). `hold` above 0 fixes the seconds it stays settled; `exit={0}` keeps it on to the end, for a cut.
- Put the beat of the voice-over on the number landing, not on the chart starting: the count ends about 1.8 s after `delay`.

## Key what it exposes

Key these like any attribute:

| Component                | Prop     | What keying it does                                                                       |
| ------------------------ | -------- | ----------------------------------------------------------------------------------------- |
| `ring-stat`, `unit-grid` | `amount` | 48 → 72 after it lands: the ring sweeps on (cells fill) and the number follows            |
| all six                  | `focus`  | 1 → 0.3 pushes it back (dimmer, softer, smaller) while a caption or speaker takes the eye |

```tsx
<RingStat
  id="share"
  x={960}
  y={540}
  duration={5}
  label="of teams ship weekly"
  amount={[
    { at: 2.6, value: 48 },
    { at: 3.5, value: 72, spring: '{md.sys.motion.spring.expressive.spatial.slow}' },
  ]}
/>
```

## One thing to look at

A chart says one thing. Make it the one coloured thing: light (`hi`, its index) the bar the voice talks about (the rest step back), put the number that matters in `count-up` rather than in a label, and keep the title to what the chart proves ("Search brings most visits"), not what it plots ("Visits by source").

## When the person asks for a change

Change the attributes, not the layout: "too slow" is `delay` or a shorter `draw`; "I can't read it" is a bigger box or fewer rows; "make the winner pop" is `hi`; "show the growth" is `dumbbell-chart` or `bar-chart` columns; "the number should land on the beat" moves `delay`. Look at the moment again with `look` after each change.
