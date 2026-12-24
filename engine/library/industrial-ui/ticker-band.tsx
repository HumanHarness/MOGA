// <ticker-band> (examples/industrial-ui/components/ticker-band): a dark band (dark in both themes) running a line of
// `//`-separated items right to left at a steady pace, as a machine's status ticker. It wipes in from the left. Fills
// its box (`boxW` × `boxH`). The converter writes the line out as the stage does, `//  item  ` for each item, repeated
// `copies` times to cover the band twice over, as `run`; `pace` is the stage's `speed` (px a second).
import TickerBandExit from './ticker-band/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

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
    <TickerBandExit
      id="exit"
      bar={bar}
      barText={barText}
      boxH={boxH}
      boxW={boxW}
      clip={true}
      copies={copies}
      exit={exit}
      h={(t) => 3 * boxH}
      pace={pace}
      run={run}
      w={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return 2 * boxW - left;
      }}
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
      }}
      y={(t) => -boxH / 2 - boxH}
    />
  </Group>
);
