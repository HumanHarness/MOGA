export const params = {
  measureW: { type: 'number', default: 0 },
  url: { type: 'string', default: 'lumen.app', group: 'Text', translate: true },
  click: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Rect
      id="ripple-box"
      fill="#fff"
      h={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, measureW));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (measureW * px) / 120 + px * 0.2 + pad;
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
      off={true}
      radius={(t) => 120 * min(1, 1190.4 / max(1, measureW)) * 0.95}
      w={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, measureW));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (measureW * px) / 120 + px * 0.2 + pad;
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
    />
    <Ellipse
      id="ripple"
      fill="{md.sys.color.primary}"
      h={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, measureW));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (measureW * px) / 120 + px * 0.2 + pad;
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
      matte={ref('ripple-box')}
      opacity={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, measureW));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (measureW * px) / 120 + px * 0.2 + pad;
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
      w={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, measureW));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (measureW * px) / 120 + px * 0.2 + pad;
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
      x={(t) => {
        const px = 120 * min(1, 1190.4 / max(1, measureW));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (measureW * px) / 120 + px * 0.2 + pad;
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
        const px = 120 * min(1, 1190.4 / max(1, measureW));
        const barH = px * 1.9;
        const pad = barH * 0.42;
        const barW = pad + px * 1.35 + (measureW * px) / 120 + px * 0.2 + pad;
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
    />
  </Group>
);
