// <dumbbell-chart> (examples/data-motion/components/dumbbell-chart): before and after, row by row. Each row's earlier
// value lands as a hollow dot, then a bar stretches from it to the later value with a filled dot riding its head and the
// later value counting beside it; the change lands in a chip at the row's end. A legend names the two moments. Keyframe
// `focus` to push it back. It fills a `width` × `height` box centred where it is placed (the stage's element box), its
// type scaled with the box (designed at 1600 × 900).
//
// The stage takes its data as one string ("Render: 12 > 41, Export: 9 > 28"); the converter splits it into `items`
// (the labels), `froms` and `values`, and works out `chips` (each change as written, "+29"), `peak` (the axis' round
// top), `places` and `valueText` (`{}` and the unit) from it (`listed` and `implied` in engine/convert.ts). The
// chips are a second `map`, over `chips`, as a text is only ever its own list's item. Values count without thousands
// separators. Each expression repeats the timeline: the legend fades in `delay` seconds in, the rows from 0.3 s later a
// little apart, each bar 0.35 s after its first dot; it holds 1.5 s at least (or `hold` seconds) and leaves so it is
// gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":4.5}};
export const params = {
  items: { type: 'list', default: ['Render', 'Export', 'Review'], group: 'Data', translate: true },
  froms: { type: 'list', default: ['12', '9', '22'], group: 'Data' },
  values: { type: 'list', default: ['41', '28', '35'], group: 'Data' },
  chips: { type: 'list', default: ['+29', '+19', '+13'], group: 'Data' },
  peak: { type: 'number', default: 50, group: 'Data' },
  places: { type: 'number', default: 0, min: 0, max: 6, group: 'Data' },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  valueText: { type: 'string', default: '{}', group: 'Text' },
  before: { type: 'string', default: 'Before', group: 'Text', translate: true },
  after: { type: 'string', default: 'After', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group
    id="stage"
    y={(t) => {
      const n = items.length;
      const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
      const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const sc = max(0.25, min(width / 1600, height / 900));
      return height * 0.05 + l * 40 * sc;
    }}
    scale={(t) => {
      const n = items.length;
      const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
      const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
    opacity={(t) => {
      const n = items.length;
      const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
      const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
    }}
    blur={(t) => {
      const sc = max(0.25, min(width / 1600, height / 900));
      return (1 - clamp(focus, 0, 1)) * 10 * sc;
    }}
  >
    <Group id="box" x={(t) => -width / 2} y={(t) => -height / 2 - height * 0.05}>
      {/* the widest label, chip and final value, measured as the stage measures them (on a canvas: not tabular) */}
      <Column id="labels" opacity={0}>
        {items.map((item, i) => (
          <Text id="label-size" text={item} font="flex" size={(t) => 40 * max(0.25, min(width / 1600, height / 900))} weight={400} lineHeight={1.2} />
        ))}
      </Column>
      <Column id="chip-sizes" opacity={0}>
        {chips.map((chip, i) => (
          <Text id="chip-size" text={chip} font="flex" size={(t) => 40 * max(0.25, min(width / 1600, height / 900))} weight={700} lineHeight={1} />
        ))}
      </Column>
      <Column id="finals" opacity={0}>
        {items.map((item, i) => (
          <Text
            id="final-size"
            text={valueText}
            value={(t) => num(values[i])}
            digits={places}
            font="flex"
            size={(t) => 50 * max(0.25, min(width / 1600, height / 900))}
            weight={700}
            lineHeight={1}
          />
        ))}
      </Column>
      <Text
        id="title"
        when={!empty(title)}
        text={title}
        font="flex"
        tabular
        size={(t) => 64 * max(0.25, min(width / 1600, height / 900))}
        weight={700}
        letterSpacing={-0.015}
        lineHeight={1.1}
        color="{md.sys.color.on-surface}"
        x={(t) => size('title').w / 2}
        y={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return (64 * 1.1 * sc) / 2 + (1 - clamp(ease('out(3)', t - delay + 0.1, 0.6), 0, 1)) * 24 * sc;
        }}
        opacity={(t) => {
          const n = items.length;
          const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
          const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          return clamp(ease('out(2)', t - delay + 0.1, 0.45), 0, 1) * (1 - l);
        }}
      />
      {/* the legend, at the right under the title: a hollow key for before, a filled one for after */}
      <Row
        id="legend"
        when={!empty(before) || !empty(after)}
        align="center"
        gap={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return 10 * sc;
        }}
        x={(t) => width - size('legend').w / 2}
        y={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return (empty(title) ? 0 : (64 * 1.1 + 48) * sc) + size('legend').h / 2;
        }}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.1, 0.45), 0, 1)}
      >
        <Ellipse
          id="key-before"
          w={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 19 * sc;
          }}
          h={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 19 * sc;
          }}
          stroke="{md.sys.color.outline}"
          strokeWidth={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 5 * sc;
          }}
        />
        <Text
          id="before"
          text={before}
          font="flex"
          tabular
          size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
          weight={400}
          lineHeight={1.2}
          color="{md.sys.color.on-surface-variant}"
        />
        <Rect
          id="legend-gap"
          w={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 20 * sc;
          }}
          h={0}
        />
        <Ellipse
          id="key-after"
          w={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 24 * sc;
          }}
          h={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 24 * sc;
          }}
          fill="{md.sys.color.primary}"
        />
        <Text
          id="after"
          text={after}
          font="flex"
          tabular
          size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
          weight={400}
          lineHeight={1.2}
          color="{md.sys.color.on-surface-variant}"
        />
      </Row>
      {items.map((item, i) => (
        <Group id="row">
          <Text
            id="label"
            text={item}
            font="flex"
            tabular
            size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
            weight={400}
            lineHeight={1.2}
            color="{md.sys.color.on-surface-variant}"
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return labelW - size('label').w / 2;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return cy;
            }}
            opacity={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              return clamp(ease('out(2)', s + 0.2, 0.45), 0, 1);
            }}
          />
          {/* the track, drawn out first */}
          <Rect
            id="track"
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              return x0 + ((x1 - x0) * clamp(ease('out(3)', s + 0.2, 0.6), 0, 1)) / 2;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return cy;
            }}
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              return (x1 - x0) * clamp(ease('out(3)', s + 0.2, 0.6), 0, 1);
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              return 6 * sc;
            }}
            radius={999}
            fill="{md.sys.color.surface-container-highest}"
          />
          {/* the bar from the earlier value to the later one's head */}
          <Rect
            id="bar"
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              const xa = x0 + (max(0, num(froms[i])) / max(0.000000001, peak)) * (x1 - x0);
              const xb = x0 + (max(0, num(values[i])) / max(0.000000001, peak)) * (x1 - x0);
              const g = max(0, ease('out(4)', s - 0.35, 1.1)) * (1 - l * 0.6);
              const head = xa + (xb - xa) * g;
              return (xa + head) / 2;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return cy;
            }}
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              const xa = x0 + (max(0, num(froms[i])) / max(0.000000001, peak)) * (x1 - x0);
              const xb = x0 + (max(0, num(values[i])) / max(0.000000001, peak)) * (x1 - x0);
              const g = max(0, ease('out(4)', s - 0.35, 1.1)) * (1 - l * 0.6);
              const head = xa + (xb - xa) * g;
              return abs(head - xa);
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return dot * 0.36;
            }}
            radius={999}
            fill="{md.sys.color.primary}"
          />
          {/* the earlier value: a hollow dot */}
          <Ellipse
            id="from"
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return x0 + (max(0, num(froms[i])) / max(0.000000001, peak)) * (x1 - x0);
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return cy;
            }}
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return dot - max(2, dot * 0.16);
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return dot - max(2, dot * 0.16);
            }}
            fill="{md.sys.color.surface}"
            stroke="{md.sys.color.outline}"
            strokeWidth={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return max(2, dot * 0.16);
            }}
            scale={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              return max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s, 0));
            }}
          />
          {/* the later value: a filled dot riding the bar's head */}
          <Ellipse
            id="to"
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              const xa = x0 + (max(0, num(froms[i])) / max(0.000000001, peak)) * (x1 - x0);
              const xb = x0 + (max(0, num(values[i])) / max(0.000000001, peak)) * (x1 - x0);
              const g = max(0, ease('out(4)', s - 0.35, 1.1)) * (1 - l * 0.6);
              const head = xa + (xb - xa) * g;
              return head;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return cy;
            }}
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return dot - max(2, dot * 0.12);
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return dot - max(2, dot * 0.12);
            }}
            fill="{md.sys.color.primary}"
            stroke="{md.sys.color.surface}"
            strokeWidth={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return max(2, dot * 0.12);
            }}
            scale={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              return max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s - 0.3, 0));
            }}
          />
          {/* the later value counts beside its dot, on the far side from the earlier one */}
          <Text
            id="value"
            text={valueText}
            value={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              return num(froms[i]) + (num(values[i]) - num(froms[i])) * clamp(ease('out(4)', s - 0.35, 1.5), 0, 1);
            }}
            digits={places}
            font="flex"
            tabular
            size={(t) => 50 * max(0.25, min(width / 1600, height / 900))}
            weight={700}
            lineHeight={1}
            color="{md.sys.color.on-surface}"
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              const xa = x0 + (max(0, num(froms[i])) / max(0.000000001, peak)) * (x1 - x0);
              const xb = x0 + (max(0, num(values[i])) / max(0.000000001, peak)) * (x1 - x0);
              const g = max(0, ease('out(4)', s - 0.35, 1.1)) * (1 - l * 0.6);
              const head = xa + (xb - xa) * g;
              return num(values[i]) >= num(froms[i]) ? head + dot / 2 + 16 * sc + size('value').w / 2 : head - dot / 2 - 16 * sc - size('value').w / 2;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return cy;
            }}
            opacity={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
              const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.3) - i * each;
              return clamp(ease('out(2)', s - 0.4, 0.45), 0, 1);
            }}
          />
        </Group>
      ))}
      {/* the change lands in a chip once the bar has */}
      {chips.map((chip, i) => (
        <Group
          id="chip"
          x={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = items.length;
            const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
            const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
            const labelW = min(width * 0.3, size('labels').w);
            const chipW = size('chip-sizes').w + 44 * sc;
            const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
            const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
            const rowH = (height - top) / max(1, n);
            const dot = min(rowH * 0.42, 40 * sc);
            const cy = top + rowH * (i + 0.5);
            return width - chipW / 2;
          }}
          y={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = items.length;
            const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
            const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
            const labelW = min(width * 0.3, size('labels').w);
            const chipW = size('chip-sizes').w + 44 * sc;
            const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
            const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
            const rowH = (height - top) / max(1, n);
            const dot = min(rowH * 0.42, 40 * sc);
            const cy = top + rowH * (i + 0.5);
            return cy;
          }}
          scale={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = items.length;
            const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
            const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
            const labelW = min(width * 0.3, size('labels').w);
            const chipW = size('chip-sizes').w + 44 * sc;
            const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
            const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
            const rowH = (height - top) / max(1, n);
            const dot = min(rowH * 0.42, 40 * sc);
            const cy = top + rowH * (i + 0.5);
            const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
            const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            const s = t - (delay + 0.3) - i * each;
            return max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s - 0.35 - 1.5 * 0.55, 0));
          }}
          opacity={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            const n = items.length;
            const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
            const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
            const labelW = min(width * 0.3, size('labels').w);
            const chipW = size('chip-sizes').w + 44 * sc;
            const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
            const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
            const rowH = (height - top) / max(1, n);
            const dot = min(rowH * 0.42, 40 * sc);
            const cy = top + rowH * (i + 0.5);
            const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
            const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            const s = t - (delay + 0.3) - i * each;
            return clamp(max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', s - 0.35 - 1.5 * 0.55, 0)) * 2, 0, 1);
          }}
        >
          <Rect
            id="chip-up"
            when={num(values[i]) >= num(froms[i])}
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return chipW;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              return 64 * sc;
            }}
            radius={999}
            fill="{md.sys.color.tertiary-container}"
          />
          <Rect
            id="chip-down"
            when={num(values[i]) < num(froms[i])}
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const n = items.length;
              const titleH = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const top = titleH + (empty(before) && empty(after) ? 0 : 40 * sc * 1.2 + 32 * sc);
              const labelW = min(width * 0.3, size('labels').w);
              const chipW = size('chip-sizes').w + 44 * sc;
              const x0 = labelW + (labelW > 0 ? 32 * sc : 0);
              const x1 = width - chipW - 40 * sc - size('finals').w - 20 * sc;
              const rowH = (height - top) / max(1, n);
              const dot = min(rowH * 0.42, 40 * sc);
              const cy = top + rowH * (i + 0.5);
              return chipW;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              return 64 * sc;
            }}
            radius={999}
            fill="{md.sys.color.error-container}"
          />
          <Text
            id="chip-up-text"
            when={num(values[i]) >= num(froms[i])}
            text={chip}
            font="flex"
            tabular
            size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
            weight={700}
            lineHeight={1}
            color="{md.sys.color.on-tertiary-container}"
          />
          <Text
            id="chip-down-text"
            when={num(values[i]) < num(froms[i])}
            text={chip}
            font="flex"
            tabular
            size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
            weight={700}
            lineHeight={1}
            color="{md.sys.color.on-error-container}"
          />
        </Group>
      ))}
    </Group>
  </Group>
);
