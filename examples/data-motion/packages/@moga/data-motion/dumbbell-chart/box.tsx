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
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* the widest label, chip and final value, measured as the stage measures them (on a canvas: not tabular) */}
    <Column id="labels" opacity={0}>
      {items.map((item, i) => (
        <Text id="label-size" font="flex" lineHeight={1.2} size={(t) => 40 * max(0.25, min(width / 1600, height / 900))} text={item} weight={400} />
      ))}
    </Column>
    <Column id="chip-sizes" opacity={0}>
      {chips.map((chip, i) => (
        <Text id="chip-size" font="flex" lineHeight={1} size={(t) => 40 * max(0.25, min(width / 1600, height / 900))} text={chip} weight={700} />
      ))}
    </Column>
    <Column id="finals" opacity={0}>
      {items.map((item, i) => (
        <Text
          id="final-size"
          digits={places}
          font="flex"
          lineHeight={1}
          size={(t) => 50 * max(0.25, min(width / 1600, height / 900))}
          text={valueText}
          value={(t) => num(values[i])}
          weight={700}
        />
      ))}
    </Column>
    <Text
      id="title"
      color="{md.sys.color.on-surface}"
      font="flex"
      letterSpacing={-0.015}
      lineHeight={1.1}
      opacity={(t) => {
        const n = items.length;
        const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
        const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return clamp(ease('out(2)', t - delay + 0.1, 0.45), 0, 1) * (1 - l);
      }}
      size={(t) => 64 * max(0.25, min(width / 1600, height / 900))}
      tabular={true}
      text={title}
      weight={700}
      when={!empty(title)}
      x={(t) => size('title').w / 2}
      y={(t) => {
        const sc = max(0.25, min(width / 1600, height / 900));
        return (64 * 1.1 * sc) / 2 + (1 - clamp(ease('out(3)', t - delay + 0.1, 0.6), 0, 1)) * 24 * sc;
      }}
    />
    {/* the legend, at the right under the title: a hollow key for before, a filled one for after */}
    <Row
      id="legend"
      align="center"
      gap={(t) => {
        const sc = max(0.25, min(width / 1600, height / 900));
        return 10 * sc;
      }}
      opacity={(t) => clamp(ease('out(2)', t - delay - 0.1, 0.45), 0, 1)}
      when={!empty(before) || !empty(after)}
      x={(t) => width - size('legend').w / 2}
      y={(t) => {
        const sc = max(0.25, min(width / 1600, height / 900));
        return (empty(title) ? 0 : (64 * 1.1 + 48) * sc) + size('legend').h / 2;
      }}
    >
      <Ellipse
        id="key-before"
        h={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return 19 * sc;
        }}
        stroke="{md.sys.color.outline}"
        strokeWidth={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return 5 * sc;
        }}
        w={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return 19 * sc;
        }}
      />
      <Text
        id="before"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        lineHeight={1.2}
        size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
        tabular={true}
        text={before}
        weight={400}
      />
      <Rect
        id="legend-gap"
        h={0}
        w={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return 20 * sc;
        }}
      />
      <Ellipse
        id="key-after"
        fill="{md.sys.color.primary}"
        h={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return 24 * sc;
        }}
        w={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          return 24 * sc;
        }}
      />
      <Text
        id="after"
        color="{md.sys.color.on-surface-variant}"
        font="flex"
        lineHeight={1.2}
        size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
        tabular={true}
        text={after}
        weight={400}
      />
    </Row>
    {items.map((item, i) => (
      <Group id="row">
        <Text
          id="label"
          color="{md.sys.color.on-surface-variant}"
          font="flex"
          lineHeight={1.2}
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
          size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
          tabular={true}
          text={item}
          weight={400}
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
        />
        {/* the track, drawn out first */}
        <Rect
          id="track"
          fill="{md.sys.color.surface-container-highest}"
          h={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 6 * sc;
          }}
          radius={999}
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
        />
        {/* the bar from the earlier value to the later one's head */}
        <Rect
          id="bar"
          fill="{md.sys.color.primary}"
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
        />
        {/* the earlier value: a hollow dot */}
        <Ellipse
          id="from"
          fill="{md.sys.color.surface}"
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
        />
        {/* the later value: a filled dot riding the bar's head */}
        <Ellipse
          id="to"
          fill="{md.sys.color.primary}"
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
        />
        {/* the later value counts beside its dot, on the far side from the earlier one */}
        <Text
          id="value"
          color="{md.sys.color.on-surface}"
          digits={places}
          font="flex"
          lineHeight={1}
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
          size={(t) => 50 * max(0.25, min(width / 1600, height / 900))}
          tabular={true}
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
          weight={700}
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
        />
      </Group>
    ))}
    {/* the change lands in a chip once the bar has */}
    {chips.map((chip, i) => (
      <Layer
        id="chip"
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
      >
        <Rect
          id="chip-up"
          fill="{md.sys.color.tertiary-container}"
          h={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 64 * sc;
          }}
          radius={999}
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
          when={num(values[i]) >= num(froms[i])}
        />
        <Rect
          id="chip-down"
          fill="{md.sys.color.error-container}"
          h={(t) => {
            const sc = max(0.25, min(width / 1600, height / 900));
            return 64 * sc;
          }}
          radius={999}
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
          when={num(values[i]) < num(froms[i])}
        />
        <Text
          id="chip-up-text"
          color="{md.sys.color.on-tertiary-container}"
          font="flex"
          lineHeight={1}
          size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
          tabular={true}
          text={chip}
          weight={700}
          when={num(values[i]) >= num(froms[i])}
        />
        <Text
          id="chip-down-text"
          color="{md.sys.color.on-error-container}"
          font="flex"
          lineHeight={1}
          size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
          tabular={true}
          text={chip}
          weight={700}
          when={num(values[i]) < num(froms[i])}
        />
        <Draw id="draw" in={[ref('chip-up'), ref('chip-down'), ref('chip-up-text'), ref('chip-down-text')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    ))}
  </Group>
);
