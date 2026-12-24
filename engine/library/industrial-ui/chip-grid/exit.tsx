import ChipGridBox from './box.tsx';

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
    <ChipGridBox
      id="box"
      active={active}
      activeAt={activeAt}
      boxH={boxH}
      boxW={boxW}
      chip={chip}
      columns={columns}
      gap={gap}
      ink={ink}
      labels={labels}
      numbers={numbers}
      onSignal={onSignal}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      signal={signal}
      tagBg={tagBg}
      tagFg={tagFg}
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
