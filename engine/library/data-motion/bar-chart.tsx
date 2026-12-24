// <bar-chart> (examples/data-motion/components/bar-chart): bars that grow one after another, each value counting up as
// it rides the end of its bar. Rows (labels on the left, bars growing right) or columns (bars growing up, labels under
// them); `highlight` names one bar drawn in the primary colour while the rest step back. Keyframe `focus` to push the
// chart back. It fills a `width` × `height` box centred where it is placed (the stage's element box), its type scaled
// with the box (designed at 1600 × 900).
//
// The stage takes its data as one string ("Search: 42, Social: 31"); the converter splits it into `items` (the labels)
// and `values`, and works out `peak` (the largest), `places` (the decimals the values are written with), `hi` (the
// highlighted bar's index, -1 for none) and `valueText` (`{}` and the unit) from it (`listed` and `implied` in
// engine/convert.ts). Values count without thousands separators. A dimmed bar is the primary colour at 0.38 over
// surface-container-highest (as dark in linear light as the stage's 26 % sRGB mix). Each expression repeats the timeline: the axis fades in
// `delay` seconds in, the bars grow from 0.25 s later, a little apart; it holds 1.5 s at least (or `hold` seconds) and
// leaves so it is gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  items: { type: 'list', default: ['Search', 'Social', 'Email', 'Direct'], group: 'Data', translate: true },
  values: { type: 'list', default: ['42', '31', '18', '9'], group: 'Data' },
  peak: { type: 'number', default: 42, group: 'Data' },
  places: { type: 'number', default: 0, min: 0, max: 6, group: 'Data' },
  hi: { type: 'number', default: -1, group: 'Data' },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  valueText: { type: 'string', default: '{}%', group: 'Text' },
  orient: { type: 'string', default: 'rows', group: 'Look' },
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
      const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
      const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const sc = max(0.25, min(width / 1600, height / 900));
      return height * 0.05 + l * 40 * sc;
    }}
    scale={(t) => {
      const n = items.length;
      const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
      const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
    opacity={(t) => {
      const n = items.length;
      const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
      const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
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
      {/* the widest label and final value, measured as the stage measures them (on a canvas: not tabular) */}
      <Column id="labels" opacity={0}>
        {items.map((item, i) => (
          <Text id="label-size" text={item} font="flex" size={(t) => 40 * max(0.25, min(width / 1600, height / 900))} weight={400} lineHeight={1.2} />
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
          const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
          return (64 * 1.1 * sc) / 2 + (1 - clamp(ease('out(3)', t - delay + 0.1, 0.6), 0, 1)) * 24 * sc;
        }}
        opacity={(t) => {
          const n = items.length;
          const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
          const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          return clamp(ease('out(2)', t - delay + 0.1, 0.45), 0, 1) * (1 - l);
        }}
      />
      {/* the axis the bars grow from */}
      <Rect
        id="base"
        x={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
          const n = items.length;
          const labelW = min(width * 0.32, size('labels').w);
          const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
          const rowH = (height - top) / max(1, n);
          const y0 = height - (40 * sc * 1.2 + 18 * sc);
          const colW = width / max(1, n);
          const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
          const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
          return orient !== 'columns' ? x0 - sc : width / 2;
        }}
        y={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
          const n = items.length;
          const labelW = min(width * 0.32, size('labels').w);
          const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
          const rowH = (height - top) / max(1, n);
          const y0 = height - (40 * sc * 1.2 + 18 * sc);
          const colW = width / max(1, n);
          const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
          const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
          return orient !== 'columns' ? top + (height - top) / 2 : y0 + sc;
        }}
        w={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
          const n = items.length;
          const labelW = min(width * 0.32, size('labels').w);
          const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
          const rowH = (height - top) / max(1, n);
          const y0 = height - (40 * sc * 1.2 + 18 * sc);
          const colW = width / max(1, n);
          const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
          const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
          return orient !== 'columns' ? 2 * sc : width;
        }}
        h={(t) => {
          const sc = max(0.25, min(width / 1600, height / 900));
          const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
          return orient !== 'columns' ? height - top : 2 * sc;
        }}
        fill="{md.sys.color.outline-variant}"
        opacity={(t) => clamp(ease('out(2)', t - delay, 0.45), 0, 1)}
      />
      {items.map((item, i) => (
        <Group id="bar">
          {/* a dimmed bar: the primary colour faint over the highest surface */}
          <Rect
            id="track"
            when={hi >= 0 && i !== hi}
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? x0 + (len * g) / 2 : cx;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? cy : y0 - (len * g) / 2;
            }}
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? len * g : thick;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? thick : len * g;
            }}
            radiusTopLeft={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              return orient !== 'columns' ? 0 : min(thick / 2, 16 * sc);
            }}
            radiusTopRight={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? min(thick / 2, 14 * sc) : min(thick / 2, 16 * sc);
            }}
            radiusBottomRight={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              return orient !== 'columns' ? min(thick / 2, 14 * sc) : 0;
            }}
            fill="{md.sys.color.surface-container-highest}"
          />
          <Rect
            id="fill"
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? x0 + (len * g) / 2 : cx;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? cy : y0 - (len * g) / 2;
            }}
            w={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? len * g : thick;
            }}
            h={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? thick : len * g;
            }}
            radiusTopLeft={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              return orient !== 'columns' ? 0 : min(thick / 2, 16 * sc);
            }}
            radiusTopRight={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? min(thick / 2, 14 * sc) : min(thick / 2, 16 * sc);
            }}
            radiusBottomRight={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              return orient !== 'columns' ? min(thick / 2, 14 * sc) : 0;
            }}
            fill="{md.sys.color.primary}"
            opacity={(t) => (hi >= 0 && i !== hi ? 0.38 : 1)}
          />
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
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? labelW - size('label').w / 2 : cx;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              return orient !== 'columns' ? top + rowH * (i + 0.5) : y0 + 18 * sc + 24 * sc;
            }}
            opacity={(t) => {
              const n = items.length;
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              return clamp(ease('out(2)', t - (delay + 0.25) - i * each + 0.15, 0.45), 0, 1);
            }}
          />
          <Text
            id="value"
            when={hi < 0 || i !== hi}
            text={valueText}
            value={(t) => {
              const n = items.length;
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              return num(values[i]) * clamp(ease('out(4)', t - (delay + 0.25) - i * each, 1.5), 0, 1);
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
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? x0 + len * g + 16 * sc + size('value').w / 2 : cx;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? cy : y0 - len * g - (50 * sc + 16 * sc) + 25 * sc;
            }}
            opacity={(t) => {
              const n = items.length;
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              return clamp(ease('out(2)', t - (delay + 0.25) - i * each - 0.1, 0.45), 0, 1);
            }}
          />
          <Text
            id="value-hi"
            when={hi >= 0 && i === hi}
            text={valueText}
            value={(t) => {
              const n = items.length;
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              return num(values[i]) * clamp(ease('out(4)', t - (delay + 0.25) - i * each, 1.5), 0, 1);
            }}
            digits={places}
            font="flex"
            tabular
            size={(t) => 50 * max(0.25, min(width / 1600, height / 900))}
            weight={700}
            lineHeight={1}
            color="{md.sys.color.primary}"
            x={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? x0 + len * g + 16 * sc + size('value-hi').w / 2 : cx;
            }}
            y={(t) => {
              const sc = max(0.25, min(width / 1600, height / 900));
              const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
              const n = items.length;
              const labelW = min(width * 0.32, size('labels').w);
              const x0 = labelW + (labelW > 0 ? 28 * sc : 0);
              const rowH = (height - top) / max(1, n);
              const y0 = height - (40 * sc * 1.2 + 18 * sc);
              const colW = width / max(1, n);
              const room = orient !== 'columns' ? max(10, width - x0 - size('finals').w - 20 * sc) : max(10, y0 - top - (50 * sc + 16 * sc));
              const thick = orient !== 'columns' ? min(rowH * 0.58, 76 * sc) : min(colW * 0.62, 170 * sc);
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              const s = t - (delay + 0.25) - i * each;
              const g = max(0, ease('out(4)', s, 1.1)) * (1 - l * 0.5);
              const len = (max(0, num(values[i])) / max(0.000000001, peak)) * room;
              const cy = top + rowH * (i + 0.5);
              const cx = colW * (i + 0.5);
              return orient !== 'columns' ? cy : y0 - len * g - (50 * sc + 16 * sc) + 25 * sc;
            }}
            opacity={(t) => {
              const n = items.length;
              const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
              const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
              const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
              const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
              return clamp(ease('out(2)', t - (delay + 0.25) - i * each - 0.1, 0.45), 0, 1);
            }}
          />
        </Group>
      ))}
    </Group>
  </Group>
);
