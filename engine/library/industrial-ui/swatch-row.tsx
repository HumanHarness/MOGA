// <swatch-row> (examples/industrial-ui/components/swatch-row): the accent colours as cut-corner chips rising one after
// another, a trace bar under the current one (`active`), each name under its chip. Fills its box (`boxW` × `boxH`)
// from the top left. The converter passes the colours in `colours` and their names in `labels`, and each chip's
// `side` and the `gap` between them as the stage works them out.
import SwatchRowExit from './swatch-row/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2}};

export const params = {
  labels: { type: 'list', default: ['yellow', 'ice', 'amber', 'lime'], group: 'Swatches' },
  colours: { type: 'list', default: ['#FFFA00', '#7DE6FF', '#FFB31F', '#B8FF3D'], group: 'Swatches' },
  active: { type: 'number', default: -1, group: 'Look' },
  showNames: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  side: { type: 'number', default: 140, group: 'Box' },
  gap: { type: 'number', default: 28, group: 'Box' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 640, group: 'Box' },
  boxH: { type: 'number', default: 200, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  trace: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <SwatchRowExit
      id="exit"
      active={active}
      boxH={boxH}
      boxW={boxW}
      clip={true}
      colours={colours}
      exit={exit}
      gap={gap}
      h={(t) => 3 * boxH}
      ink2={ink2}
      labels={labels}
      rate={rate}
      showNames={showNames}
      side={side}
      trace={trace}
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
