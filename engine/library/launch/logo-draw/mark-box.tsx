export const params = {
  d: { type: 'string', default: 'M50 6 C56 32 68 44 94 50 C68 56 56 68 50 94 C44 68 32 56 6 50 C32 44 44 32 50 6 Z', group: 'Look' },
  view: { type: 'string', default: '0 0 100 100', group: 'Look' },
  size: { type: 'number', default: 0, min: 0, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Layer
      id="mark"
      scale={(t) => {
        const floodAt = delay + 0.88;
        const nameAt = floodAt + 0.15;
        return (
          ((t > floodAt ? 0.92 + 0.08 * ease('{md.sys.motion.spring.expressive.spatial.fast}', t - floodAt, 1) : 0.92) * (size > 0 ? size : 260)) / num(view, 3)
        );
      }}
      x={((size > 0 ? size : 260) * num(view, 2)) / num(view, 3) / 2}
      y={(size > 0 ? size : 260) / 2}
    >
      <Path
        id="fill"
        d={d}
        fill="{md.sys.color.primary}"
        opacity={(t) => {
          const floodAt = delay + 0.88;
          const nameAt = floodAt + 0.15;
          return clamp(ease('out(2)', t - floodAt, 0.4), 0, 1);
        }}
        x={-num(view, 0) - num(view, 2) / 2}
        y={-num(view, 1) - num(view, 3) / 2}
      />
      <Path
        id="line"
        d={d}
        opacity={(t) => {
          const floodAt = delay + 0.88;
          const nameAt = floodAt + 0.15;
          return t - delay > 0 ? 1 - clamp(ease('out(2)', t - floodAt, 0.4), 0, 1) * 0.9 : 0;
        }}
        stroke="{md.sys.color.primary}"
        strokeWidth={max(1.5, (min(num(view, 2), num(view, 3)) / 100) * 4)}
        trimEnd={(t) => clamp(ease('inOut(2)', t - delay, 1.1), 0, 1)}
        x={-num(view, 0) - num(view, 2) / 2}
        y={-num(view, 1) - num(view, 3) / 2}
      />
      <Draw id="draw" in={[ref('fill'), ref('line')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
