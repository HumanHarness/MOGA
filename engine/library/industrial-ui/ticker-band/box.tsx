export const params = {
  run: { type: 'string', default: '//  STATUS  //  STATUS  //  STATUS  ', group: 'Text' },
  copies: { type: 'number', default: 3, min: 1, group: 'Text' },
  pace: { type: 'number', default: 90, min: 0, group: 'Timing' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1920, group: 'Box' },
  boxH: { type: 'number', default: 40, group: 'Box' },
  bar: { type: 'color', default: '#161616', group: 'Colour' },
  barText: { type: 'color', default: '#EDEDED', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Layer
      id="band"
      clip={true}
      h={(t) => boxH}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.42, 0, 1)) * boxW}
    >
      <Rect id="ground" fill={bar} h={(t) => boxH} w={(t) => boxW} x={(t) => boxW / 2} y={(t) => boxH / 2} />
      <Text
        id="run"
        color={barText}
        font="IU Saira"
        letterSpacing={0.14}
        size={(t) => max(20, boxH * 0.4)}
        stretch={125}
        text={run}
        upper={true}
        weight={600}
        x={(t) => size('run').w / 2 - ((pace * t) % max(1, size('run').w / copies))}
        y={(t) => boxH / 2}
      />
      <Draw id="draw" in={[ref('ground'), ref('run')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
