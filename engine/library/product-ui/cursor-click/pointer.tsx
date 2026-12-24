export const params = {
  look: { type: 'string', default: 'arrow', group: 'Look' },
  size: { type: 'number', default: 1, min: 0.4, max: 4, group: 'Look' },
  height: { type: 'number', default: 1080, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Layer
      id="arrow"
      scale={(t) => {
        const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
        return (34 * sc) / 24;
      }}
      when={look !== 'touch'}
    >
      <Path
        id="arrow-shadow"
        blur={(t) => 1.5 / ((34 * clamp(size, 0.4, 4) * max(0.6, height / 1080)) / 24)}
        d="M0 0.04 L0 17.24 L4.5 12.94 L7.5 19.64 L10.6 18.34 L7.7 11.74 L13.9 11.74 Z"
        fill="rgba(0, 0, 0, 0.612)"
        y={(t) => 2 / ((34 * clamp(size, 0.4, 4) * max(0.6, height / 1080)) / 24)}
      />
      <Path id="arrow-shape" d="M0 0.04 L0 17.24 L4.5 12.94 L7.5 19.64 L10.6 18.34 L7.7 11.74 L13.9 11.74 Z" fill="#111" stroke="#fff" strokeWidth={1.5} />
      <Draw id="draw" in={[ref('arrow-shadow'), ref('arrow-shape')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="touch" when={look === 'touch'}>
      <Ellipse
        id="touch-shadow"
        blur={5}
        fill="rgba(0, 0, 0, 0.544)"
        h={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 46 * sc;
        }}
        w={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 46 * sc;
        }}
        y={2}
      />
      <Ellipse
        id="touch-dot"
        fill="rgba(255, 255, 255, 0.55)"
        h={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 46 * sc - 2;
        }}
        stroke="rgba(255, 255, 255, 0.9)"
        strokeWidth={2}
        w={(t) => {
          const sc = clamp(size, 0.4, 4) * max(0.6, height / 1080);
          return 46 * sc - 2;
        }}
      />
      <Draw id="draw" in={[ref('touch-shadow'), ref('touch-dot')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
