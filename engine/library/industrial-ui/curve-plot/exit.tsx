import CurvePlotBox from './box.tsx';

export const params = {
  labels: { type: 'list', default: ['APPEAR', 'IN / OUT', 'COLOUR'], group: 'Text', translate: true },
  cns: { type: 'list', default: ['出现时用', '进入和退出', '颜色变化'], group: 'Text', translate: true },
  kinds: { type: 'list', default: ['snap', 'mech', 'ease'], group: 'Curves' },
  paths: { type: 'list', default: ['M0 0', 'M0 0', 'M0 0'], group: 'Curves' },
  sz: { type: 'number', default: 210.67, group: 'Curves' },
  bars: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  pace: { type: 'number', default: 0.3, min: 0.038, max: 2, group: 'Timing' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 800, group: 'Box' },
  boxH: { type: 'number', default: 460, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <CurvePlotBox
      id="box"
      bars={bars}
      boxH={boxH}
      boxW={boxW}
      cns={cns}
      ink={ink}
      ink2={ink2}
      kinds={kinds}
      labels={labels}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      pace={pace}
      paths={paths}
      rate={rate}
      signal={signal}
      sz={sz}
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
