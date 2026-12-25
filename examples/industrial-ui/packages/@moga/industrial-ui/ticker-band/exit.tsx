import TickerBandBox from './box.tsx';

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
    <TickerBandBox
      id="box"
      bar={bar}
      barText={barText}
      boxH={boxH}
      boxW={boxW}
      copies={copies}
      exit={exit}
      pace={pace}
      run={run}
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
    />
  </Group>
);
