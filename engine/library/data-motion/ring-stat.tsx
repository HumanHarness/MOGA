// <ring-stat> (examples/data-motion/components/ring-stat): a ring that fills to a share while the number in its middle
// counts with it, and its label under it. Keyframe `amount` to move it from one share to another after it lands (the
// ring and the number follow), and `focus` to push it back. It fills a `width` × `height` box centred where it is
// placed (the stage's element box), its type scaled with the box (designed at 640 wide).
//
// The stage calls the share `value` and the start `start`: here they are `amount` and `delay` (`renamed` in
// engine/convert.ts). Each expression repeats the timeline: the track springs open `delay` seconds in, the arc sweeps
// and the number counts 0.5 s later over 1.5 s, the label fades up 0.4 s after the number; it holds 1.5 s at least (or
// `hold` seconds) and leaves so it is gone at the element's end.
// prettier-ignore
export const meta = {"preview":{"duration":3.5}};
export const params = {
  amount: { type: 'number', default: 72, min: 0, group: 'Data' },
  total: { type: 'number', default: 100, min: 0, group: 'Data' },
  suffix: { type: 'string', default: '%', group: 'Text' },
  label: { type: 'string', default: 'of teams ship weekly', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 640, min: 1, group: 'Box' },
  height: { type: 'number', default: 760, min: 1, group: 'Box' },
};

export default () => (
  <Group
    id="stage"
    y={height * 0.05}
    scale={(t) => {
      const s0 = delay + 0.2;
      const landed = s0 + 1.8;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
    }}
    opacity={(t) => {
      const s0 = delay + 0.2;
      const landed = s0 + 1.8;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
    }}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10 * max(0.25, min(width, height) / 640)}
  >
    <Group
      id="body"
      y={(t) => {
        const s0 = delay + 0.2;
        const landed = s0 + 1.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return l * 40 * max(0.25, min(width, height) / 640) - height * 0.05;
      }}
    >
      {/* the track springs open first, then the arc sweeps from 12 o'clock */}
      <Group
        id="ring"
        y={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          return cy;
        }}
        scale={(t) => 0.6 + 0.4 * max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0))}
        rotate={(t) => (1 - max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0))) * -40}
        opacity={(t) => clamp(ease('out(2)', t - delay, 0.45), 0, 1)}
      >
        <Ellipse
          id="track"
          w={(t) => {
            const sc = max(0.25, min(width, height) / 640);
            const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
            const d = min(width, height - labelH) * 0.98;
            const r = (d - d * 0.085) / 2;
            const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
            return 2 * r;
          }}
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
        />
        <Ellipse
          id="arc"
          w={(t) => {
            const sc = max(0.25, min(width, height) / 640);
            const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
            const d = min(width, height - labelH) * 0.98;
            const r = (d - d * 0.085) / 2;
            const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
            return 2 * r;
          }}
          h={(t) => {
            const sc = max(0.25, min(width, height) / 640);
            const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
            const d = min(width, height - labelH) * 0.98;
            const r = (d - d * 0.085) / 2;
            const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
            return 2 * r;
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
          opacity={(t) => {
            const s0 = delay + 0.2;
            const landed = s0 + 1.8;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            const k = clamp(ease('out(4)', t - s0 - 0.3, 1.5), 0, 1) * (1 - l * 0.4);
            return clamp(amount / (total > 0 ? total : 100), 0, 1) * k > 0.001 ? 1 : 0;
          }}
        />
      </Group>
      {/* the number counts with the arc, sized to sit inside the ring with room to spare */}
      <Row
        id="number"
        y={(t) => {
          const sc = max(0.25, min(width, height) / 640);
          const labelH = empty(label) ? 0 : 52 * sc * 1.25 * 2 + 28 * sc;
          const d = min(width, height - labelH) * 0.98;
          const r = (d - d * 0.085) / 2;
          const cy = d / 2 + (height - labelH - d) / 2 - height / 2;
          return cy;
        }}
        opacity={(t) => {
          const s0 = delay + 0.2;
          const landed = s0 + 1.8;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          return clamp(ease('out(2)', t - s0, 0.45), 0, 1);
        }}
      >
        <Text
          id="count"
          text="{}"
          value={(t) => {
            const s0 = delay + 0.2;
            const landed = s0 + 1.8;
            const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
            const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
            const k = clamp(ease('out(4)', t - s0 - 0.3, 1.5), 0, 1) * (1 - l * 0.4);
            return amount * k;
          }}
          digits={0}
          font="flex"
          tabular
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
          weight={700}
          lineHeight={1}
          letterSpacing={-0.02}
          color="{md.sys.color.on-surface}"
        />
        <Text
          id="suffix"
          when={!empty(suffix)}
          text={suffix}
          font="flex"
          tabular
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
          weight={700}
          lineHeight={1}
          letterSpacing={-0.02}
          color="{md.sys.color.on-surface}"
        />
      </Row>
      <Text
        id="label"
        when={!empty(label)}
        text={label}
        font="flex"
        tabular
        size={52 * max(0.25, min(width, height) / 640)}
        weight={400}
        lineHeight={1.2}
        w={width}
        wrap
        balance
        align="center"
        color="{md.sys.color.on-surface-variant}"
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
        opacity={(t) => {
          const s0 = delay + 0.2;
          const landed = s0 + 1.8;
          const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
          const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
          return clamp(ease('out(2)', t - s0 - 0.4, 0.45), 0, 1);
        }}
      />
    </Group>
  </Group>
);
