import UrlRevealLock from './lock.tsx';
import UrlRevealRippleMask from './ripple-mask.tsx';

export const params = {
  url: { type: 'string', default: 'lumen.app', group: 'Text', translate: true },
  kicker: { type: 'string', default: 'Available now', group: 'Text', translate: true },
  click: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Text id="measure" font="flex" letterSpacing={-0.01} opacity={0} size={120} text={url} weight={600} />
    <Layer
      id="kmask"
      clip={true}
      h={(t) => max(30, 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.5) * 1.27}
      w={(t) => size('kick').w}
      when={!empty(kicker)}
      x={(t) => -size('kick').w / 2}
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
    >
      <Text
        id="kick"
        color="{md.sys.color.primary}"
        font="flex"
        letterSpacing={0.08}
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
        size={(t) => max(30, 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.5)}
        text={kicker}
        upper={true}
        weight={700}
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
      />
      <Draw id="draw" in={[ref('kick')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Row
      id="bar"
      align="center"
      clip={true}
      fill="{md.sys.color.surface-container-high}"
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
      justify="start"
      opacity={(t) => (t > delay ? 1 : 0)}
      paddingLeft={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 1.9 * 0.42}
      radius={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.95}
      stroke="{md.sys.color.outline-variant}"
      strokeWidth={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.03}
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
      y={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.5}
    >
      <UrlRevealLock
        id="lock"
        h={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.8}
        measureW={(t) => size('measure').w}
        opacity={(t) => clamp(ease('out(2)', t - delay - 0.85 + 0.3, 0.4), 0, 1)}
        w={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.8}
      />
      <Rect id="lock-gap" h={0} w={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.35} />
      <Text
        id="url"
        color="{md.sys.color.on-surface}"
        font="flex"
        letterSpacing={-0.01}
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
        size={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w))}
        text={url}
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
        weight={600}
      />
      <Rect id="caret-gap" h={0} w={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.04} />
      <Rect
        id="caret"
        fill="{md.sys.color.primary}"
        h={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 1.05}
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
        radius={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.03}
        w={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.06}
      />
    </Row>
    <UrlRevealRippleMask
      id="ripple-mask"
      click={click}
      delay={delay}
      measureW={(t) => size('measure').w}
      url={url}
      y={(t) => 120 * min(1, 1190.4 / max(1, size('measure').w)) * 0.5}
    />
    <Layer
      id="pointer"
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
    >
      <Path
        id="arrow"
        d="M5 3 L5 19 L9.5 15 L12.5 21.5 L15 20.3 L12 14 L18 14 Z"
        fill="{md.sys.color.on-surface}"
        stroke="{md.sys.color.surface}"
        strokeWidth={1.4}
        x={-12}
        y={-12}
      />
      <Draw id="draw" in={[ref('arrow')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
