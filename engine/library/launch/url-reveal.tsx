// <url-reveal> (examples/launch/components/url-reveal): where to get it, the last thing a launch says: an address bar
// grows out of a dot, the address types itself in with a blinking caret, a pointer glides in and clicks, and the bar
// answers the click with a ripple of the primary colour; the kicker ("Available now") rises above it. Holds with a slow
// push and leaves together. Sizes are at 1080p (the address 120 px, smaller when it would pass 62 % of the width),
// centred where it is placed.
//
// Each expression repeats the reveal's timeline: the bar springs open `delay` in, the address types from 0.85 s later a
// character every 70 ms (the whole address within 1.4 s), the pointer clicks 0.55 s after the last one. The address
// is measured whole by an unseen copy (`measure`), so the bar knows its final width from the first frame.
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  url: { type: 'string', default: 'lumen.app', group: 'Text', translate: true },
  kicker: { type: 'string', default: 'Available now', group: 'Text', translate: true },
  click: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group
    id="stage"
    scale={(t) => {
      const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
      const barH = px * 1.9;
      const pad = barH * 0.42;
      const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
      const ea = min(0.07, 1.4 / max(1, len(url)));
      const typeFrom = delay + 0.85;
      const typedAt = typeFrom + ea * len(url);
      const clickAt = typedAt + 0.55;
      const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
      const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
      const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
      const bh = barH * clamp(g, 0, 1.2);
      const landed = click > 0 ? clickAt + 0.7 : typedAt + 0.3;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
      return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1)) * (1 - l * 0.05);
    }}
    opacity={(t) => {
      const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
      const barH = px * 1.9;
      const pad = barH * 0.42;
      const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
      const ea = min(0.07, 1.4 / max(1, len(url)));
      const typeFrom = delay + 0.85;
      const typedAt = typeFrom + ea * len(url);
      const clickAt = typedAt + 0.55;
      const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
      const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
      const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
      const bh = barH * clamp(g, 0, 1.2);
      const landed = click > 0 ? clickAt + 0.7 : typedAt + 0.3;
      const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
      const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
      return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
    }}
    blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
  >
    <Text id="measure" text={url} font="flex" size={120} weight={600} letterSpacing={-0.01} opacity={0} />
    <Group
      id="kmask"
      when={!empty(kicker)}
      y={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        const kpx = max(30, px * 0.5);
        return px * 0.5 - barH / 2 - kpx * 2.1;
      }}
      x={(t) => -size('kick').w / 2}
      w={(t) => size('kick').w}
      h={(t) => max(30, 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.5) * 1.27}
      clip
    >
      <Text
        id="kick"
        text={kicker}
        x={(t) => size('kick').w / 2}
        y={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          const kpx = max(30, px * 0.5);
          const k = clamp(ease('out(3)', t - typedAt + 0.2, 0.7), 0, 1);
          return kpx * 0.635 + (1 - k) * 1.1 * kpx * 1.27;
        }}
        font="flex"
        size={(t) => max(30, 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.5)}
        weight={700}
        letterSpacing={0.08}
        upper
        color="{md.sys.color.primary}"
        opacity={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return clamp(ease('out(2)', t - typedAt + 0.2, 0.4), 0, 1);
        }}
      />
    </Group>
    <Row
      id="bar"
      y={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.5}
      w={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        return bw;
      }}
      h={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        return bh;
      }}
      radius={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.95}
      fill="{md.sys.color.surface-container-high}"
      stroke="{md.sys.color.outline-variant}"
      strokeWidth={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.03}
      paddingLeft={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 1.9 * 0.42}
      justify="start"
      align="center"
      clip
      opacity={(t) => (t > delay ? 1 : 0)}
    >
      <Group
        id="lock"
        w={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.8}
        h={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.8}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.85 + 0.3, 0.4), 0, 1)}
      >
        <Group id="lock-art" scale={(t) => (120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.8) / 24}>
          <Path id="shackle" d="M7 11V8a5 5 0 0 1 10 0v3" stroke="{md.sys.color.on-surface-variant}" strokeWidth={2.2} />
          <Rect
            id="body"
            x={12}
            y={16}
            w={14}
            h={10}
            radius={2.5}
            fill="{md.sys.color.on-surface-variant}"
            stroke="{md.sys.color.on-surface-variant}"
            strokeWidth={2.2}
          />
        </Group>
      </Group>
      <Rect id="lock-gap" w={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.35} h={0} />
      <Text
        id="url"
        text={url}
        font="flex"
        size={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w))}
        weight={600}
        letterSpacing={-0.01}
        color="{md.sys.color.on-surface}"
        typed={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return t >= typeFrom ? clamp(floor((t - typeFrom) / ea) + 1, 0, len(url)) : 0;
        }}
        opacity={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return open > 0.6 ? 1 : 0;
        }}
      />
      <Rect id="caret-gap" w={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.04} h={0} />
      <Rect
        id="caret"
        w={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.06}
        h={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 1.05}
        radius={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.03}
        fill="{md.sys.color.primary}"
        opacity={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          const since = t - typedAt;
          const blink = t < typedAt + 0.1 || since - floor(since / 1.06) * 1.06 < 0.53;
          return t >= typeFrom - 0.2 && blink ? 1 : 0;
        }}
      />
    </Row>
    <Group id="ripple-mask" y={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.5} mask="alpha">
      <Rect
        id="ripple-box"
        w={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return bw;
        }}
        h={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return bh;
        }}
        radius={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.95}
        fill="#fff"
      />
      <Ellipse
        id="ripple"
        x={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return -bw / 2 + barW * 0.28 + barW / 2;
        }}
        y={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return -bh / 2 + barH * 0.85;
        }}
        w={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return 2 * clamp(ease('out(3)', t - clickAt, 0.7), 0, 1) * barW * 1.2;
        }}
        h={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          return 2 * clamp(ease('out(3)', t - clickAt, 0.7), 0, 1) * barW * 1.2;
        }}
        fill="{md.sys.color.primary}"
        opacity={(t) => {
          const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
          const barH = px * 1.9;
          const pad = barH * 0.42;
          const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
          const ea = min(0.07, 1.4 / max(1, len(url)));
          const typeFrom = delay + 0.85;
          const typedAt = typeFrom + ea * len(url);
          const clickAt = typedAt + 0.55;
          const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
          const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
          const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
          const bh = barH * clamp(g, 0, 1.2);
          const rip = click > 0 && t > clickAt ? clamp(ease('out(3)', t - clickAt, 0.7), 0, 1) : 0;
          return rip > 0 && rip < 1 ? 0.28 * (1 - rip) : 0;
        }}
      />
    </Group>
    <Group
      id="pointer"
      x={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        const glide = clamp(ease('inOut(3)', t - clickAt + 0.6, 0.6), 0, 1);
        return 691.2 + (barW * 0.28 - 691.2) * glide + 48;
      }}
      y={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        const glide = clamp(ease('inOut(3)', t - clickAt + 0.6, 0.6), 0, 1);
        const ty = px * 0.5 + barH * 0.35;
        return 453.6 + (ty - 453.6) * glide + 48;
      }}
      scale={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        const press = t > clickAt ? max(0, 1 - abs(t - clickAt - 0.06) / 0.08) : 0;
        return 4 * (1 - press * 0.15);
      }}
      opacity={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, size('measure').w));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (size('measure').w * px) / 120 + px * 0.2 + pad;
        const ea = min(0.07, 1.4 / max(1, len(url)));
        const typeFrom = delay + 0.85;
        const typedAt = typeFrom + ea * len(url);
        const clickAt = typedAt + 0.55;
        const g = t > delay ? ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 1) : 0;
        const open = clamp(ease('out(3)', t - delay - 0.25, 0.7), 0, 1);
        const bw = (barH + (barW - barH) * open) * clamp(g, 0, 1.2);
        const bh = barH * clamp(g, 0, 1.2);
        return click > 0 && t > clickAt - 0.6 ? clamp((t - clickAt + 0.6) / 0.15, 0, 1) : 0;
      }}
    >
      <Path
        id="arrow"
        x={-12}
        y={-12}
        d="M5 3 L5 19 L9.5 15 L12.5 21.5 L15 20.3 L12 14 L18 14 Z"
        fill="{md.sys.color.on-surface}"
        stroke="{md.sys.color.surface}"
        strokeWidth={1.4}
      />
    </Group>
  </Group>
);
