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
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* the widest label and final value, measured as the stage measures them (on a canvas: not tabular) */}
    <Column id="labels" opacity={0}>
      {items.map((item, i) => (
        <Text id="label-size" font="flex" lineHeight={1.2} size={(t) => 40 * max(0.25, min(width / 1600, height / 900))} text={item} weight={400} />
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
        const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
        const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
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
        const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
        return (64 * 1.1 * sc) / 2 + (1 - clamp(ease('out(3)', t - delay + 0.1, 0.6), 0, 1)) * 24 * sc;
      }}
    />
    {/* the axis the bars grow from */}
    <Rect
      id="base"
      fill="{md.sys.color.outline-variant}"
      h={(t) => {
        const sc = max(0.25, min(width / 1600, height / 900));
        const top = empty(title) ? 0 : (64 * 1.1 + 48) * sc;
        return orient !== 'columns' ? height - top : 2 * sc;
      }}
      opacity={(t) => clamp(ease('out(2)', t - delay, 0.45), 0, 1)}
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
    />
    {items.map((item, i) => (
      <Group id="bar">
        {/* a dimmed bar: the primary colour faint over the highest surface */}
        <Rect
          id="track"
          fill="{md.sys.color.surface-container-highest}"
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
        />
        <Rect
          id="fill"
          fill="{md.sys.color.primary}"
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
          opacity={(t) => (hi >= 0 && i !== hi ? 0.38 : 1)}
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
        />
        <Text
          id="label"
          color="{md.sys.color.on-surface-variant}"
          font="flex"
          lineHeight={1.2}
          opacity={(t) => {
            const n = items.length;
            const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
            const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            return clamp(ease('out(2)', t - (delay + 0.25) - i * each + 0.15, 0.45), 0, 1);
          }}
          size={(t) => 40 * max(0.25, min(width / 1600, height / 900))}
          tabular={true}
          text={item}
          weight={400}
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
        />
        <Text
          id="value"
          color="{md.sys.color.on-surface}"
          digits={places}
          font="flex"
          lineHeight={1}
          opacity={(t) => {
            const n = items.length;
            const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
            const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            return clamp(ease('out(2)', t - (delay + 0.25) - i * each - 0.1, 0.45), 0, 1);
          }}
          size={(t) => 50 * max(0.25, min(width / 1600, height / 900))}
          tabular={true}
          text={valueText}
          value={(t) => {
            const n = items.length;
            const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
            const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            return num(values[i]) * clamp(ease('out(4)', t - (delay + 0.25) - i * each, 1.5), 0, 1);
          }}
          weight={700}
          when={hi < 0 || i !== hi}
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
        />
        <Text
          id="value-hi"
          color="{md.sys.color.primary}"
          digits={places}
          font="flex"
          lineHeight={1}
          opacity={(t) => {
            const n = items.length;
            const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
            const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            return clamp(ease('out(2)', t - (delay + 0.25) - i * each - 0.1, 0.45), 0, 1);
          }}
          size={(t) => 50 * max(0.25, min(width / 1600, height / 900))}
          tabular={true}
          text={valueText}
          value={(t) => {
            const n = items.length;
            const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
            const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            return num(values[i]) * clamp(ease('out(4)', t - (delay + 0.25) - i * each, 1.5), 0, 1);
          }}
          weight={700}
          when={hi >= 0 && i === hi}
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
        />
      </Group>
    ))}
  </Group>
);
