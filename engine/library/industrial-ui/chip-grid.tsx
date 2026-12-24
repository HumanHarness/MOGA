// <chip-grid> (examples/industrial-ui/components/chip-grid): cut-corner tiles in a grid, each a number tag and a
// name, stepping in one after another; the current one (`active`, keyable: between two tiles it slides from one to
// the next) fills with the accent and gets an ink bar. Fills its box (`boxW` × `boxH`, which the converter passes,
// with `tiles`' rows as `numbers` and `labels`).
import ChipGridExit from './chip-grid/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2.5}};

export const params = {
  numbers: { type: 'list', default: ['No.021', 'No.022', 'No.023', 'No.024', 'No.025', 'No.026'], group: 'Text' },
  labels: { type: 'list', default: ['仓储', '布线', '巡检', '清单', '夜班', '替换'], group: 'Text', translate: true },
  columns: { type: 'number', default: 3, min: 1, max: 8, group: 'Look' },
  active: { type: 'number', default: 5, group: 'Look' },
  activeAt: { type: 'number', default: 0.6, min: 0, group: 'Timing' },
  gap: { type: 'number', default: 14, min: 0, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 600, group: 'Box' },
  boxH: { type: 'number', default: 360, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  chip: { type: 'color', default: 'light-dark(#E4E4E0, #2E2E2E)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <ChipGridExit
      id="exit"
      active={active}
      activeAt={activeAt}
      boxH={boxH}
      boxW={boxW}
      chip={chip}
      clip={true}
      columns={columns}
      exit={exit}
      gap={gap}
      h={(t) => 3 * boxH}
      ink={ink}
      labels={labels}
      numbers={numbers}
      onSignal={onSignal}
      signal={signal}
      tagBg={tagBg}
      tagFg={tagFg}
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
