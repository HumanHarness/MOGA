import LogoDrawMarkBox from './mark-box.tsx';

export const params = {
  d: { type: 'string', default: 'M50 6 C56 32 68 44 94 50 C68 56 56 68 50 94 C44 68 32 56 6 50 C32 44 44 32 50 6 Z', group: 'Look' },
  view: { type: 'string', default: '0 0 100 100', group: 'Look' },
  name: { type: 'string', default: 'Lumen', group: 'Text', translate: true },
  size: { type: 'number', default: 0, min: 0, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
};

export default () => (
  <Group id="root">
    <Row id="group" align="center" gap={(size > 0 ? size : 260) * 0.32}>
      <LogoDrawMarkBox
        id="mark-box"
        d={d}
        delay={delay}
        h={size > 0 ? size : 260}
        size={size}
        view={view}
        w={((size > 0 ? size : 260) * num(view, 2)) / num(view, 3)}
      />
      <Layer
        id="mask"
        clip={true}
        h={(empty(name) ? 0 : (size > 0 ? size : 260) * 0.62) * 1.24}
        w={(t) => size('name').w + (empty(name) ? 0 : (size > 0 ? size : 260) * 0.62) * 0.08}
        when={!empty(name)}
        x={-(empty(name) ? 0 : (size > 0 ? size : 260) * 0.62) * 0.04}
      >
        <Text
          id="name"
          color="{md.sys.color.on-surface}"
          font="flex"
          letterSpacing={-0.03}
          lineHeight={1}
          opacity={(t) => {
            const floodAt = delay + 0.88;
            const nameAt = floodAt + 0.15;
            return clamp(ease('out(2)', t - nameAt, 0.4), 0, 1);
          }}
          size={empty(name) ? 0 : (size > 0 ? size : 260) * 0.62}
          text={name}
          weight={800}
          x={(t) => size('name').w / 2 + (empty(name) ? 0 : (size > 0 ? size : 260) * 0.62) * 0.04}
          y={(t) => {
            const floodAt = delay + 0.88;
            const nameAt = floodAt + 0.15;
            const r = clamp(ease('out(3)', t - nameAt, 0.8), 0, 1);
            return (empty(name) ? 0 : (size > 0 ? size : 260) * 0.62) * (0.58 + (1 - r) * 1.1);
          }}
        />
        <Draw id="draw" in={[ref('name')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    </Row>
  </Group>
);
