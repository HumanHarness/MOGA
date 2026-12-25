export const params = {
  amount: { type: 'number', default: 72, min: 0, group: 'Data' },
  total: { type: 'number', default: 100, min: 0, group: 'Data' },
  suffix: { type: 'string', default: '%', group: 'Text' },
  label: { type: 'string', default: 'of teams ship weekly', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  width: { type: 'number', default: 640, min: 1, group: 'Box' },
  height: { type: 'number', default: 760, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    {/* the track springs open first, then the arc sweeps from 12 o'clock */}
    <Layer
      id="ring"
      opacity={(t) => clamp(ease('out(2)', t - delay, 0.45), 0, 1)}
      rotate={(t) => (1 - max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0))) * -40}
      scale={(t) => 0.6 + 0.4 * max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0))}
      y={(t) => {
        const sc = max(0.25, min(width, height) / 640);
        const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
        const d = min(width, height - labelH) * 0.98;
        const r = (d - d * 0.085) / 2;
        const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
        return cy;
      }}
    >
      <Ellipse
        id="track"
        h={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          return 2 * r;
        }}
        stroke="{md.sys.color.surface-container-highest}"
        strokeWidth={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          return d * 0.085;
        }}
        w={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          return 2 * r;
        }}
      />
      <Ellipse
        id="arc"
        h={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          return 2 * r;
        }}
        opacity={(t) => {
          const s0 = delay + 0.2;
          const landed = s0 + 1.8;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          const k = clamp(ease('out(4)', t - s0 - 0.3, 1.5), 0, 1) * (1 - l * 0.4);
          return clamp(amount / (total > 0 ? total : 100), 0, 1) * k > 0.001 ? 1 : 0;
        }}
        rotate={-90}
        stroke="{md.sys.color.primary}"
        strokeWidth={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          return d * 0.085;
        }}
        trimEnd={(t) => {
          const s0 = delay + 0.2;
          const landed = s0 + 1.8;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          const k = clamp(ease('out(4)', t - s0 - 0.3, 1.5), 0, 1) * (1 - l * 0.4);
          return clamp(amount / (total > 0 ? total : 100), 0, 1) * k;
        }}
        w={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          return 2 * r;
        }}
      />
      <Draw id="draw" in={[ref('track'), ref('arc')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    {/* the number counts with the arc, sized to sit inside the ring with room to spare */}
    <Row
      id="number"
      opacity={(t) => {
        const s0 = delay + 0.2;
        const landed = s0 + 1.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return clamp(ease('out(2)', t - s0, 0.45), 0, 1);
      }}
      y={(t) => {
        const sc = max(0.25, min(width, height) / 640);
        const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
        const d = min(width, height - labelH) * 0.98;
        const r = (d - d * 0.085) / 2;
        const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
        return cy;
      }}
    >
      <Text
        id="count"
        color="{md.sys.color.on-surface}"
        digits={0}
        font="flex"
        letterSpacing={-0.02}
        lineHeight={1}
        size={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          const places = 0;
          const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + (places > 0 ? places + 1 : 0) + len(suffix);
          const numPx = min(r * 0.62, ((r * 1.35) / max(3, chars)) * 1.7);
          return numPx;
        }}
        tabular={true}
        text="{}"
        value={(t) => {
          const s0 = delay + 0.2;
          const landed = s0 + 1.8;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          const k = clamp(ease('out(4)', t - s0 - 0.3, 1.5), 0, 1) * (1 - l * 0.4);
          return amount * k;
        }}
        weight={700}
      />
      <Text
        id="suffix"
        color="{md.sys.color.on-surface}"
        font="flex"
        letterSpacing={-0.02}
        lineHeight={1}
        size={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          const places = 0;
          const chars = (amount >= 10 ? 2 : 1) + (amount >= 100 ? 1 : 0) + (amount >= 1000 ? 2 : 0) + (places > 0 ? places + 1 : 0) + len(suffix);
          const numPx = min(r * 0.62, ((r * 1.35) / max(3, chars)) * 1.7);
          return numPx;
        }}
        tabular={true}
        text={suffix}
        weight={700}
        when={!empty(suffix)}
      />
    </Row>
    <Text
      id="label"
      align="center"
      balance={true}
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      lineHeight={1.2}
      opacity={(t) => {
        const s0 = delay + 0.2;
        const landed = s0 + 1.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return clamp(ease('out(2)', t - s0 - 0.4, 0.45), 0, 1);
      }}
      size={52 * max(0.25, min(width, height) / 640)}
      tabular={true}
      text={label}
      w={width}
      weight={400}
      when={!empty(label)}
      wrap={true}
      y={(t) => {
        const s0 = delay + 0.2;
        const landed = s0 + 1.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const sc = max(0.25, min(width, height) / 640);
        const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
        const d = min(width, height - labelH) * 0.98;
        const r = (d - d * 0.085) / 2;
        const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
        const la = clamp(ease('out(2)', t - s0 - 0.4, 0.45), 0, 1);
        return cy + d / 2 + 28 * sc + size('label').h / 2 + (1 - la) * 16 * sc;
      }}
    />
  </Group>
);
