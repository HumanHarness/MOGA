import ChipGridTileClip from './tile-clip.tsx';

export const params = {
  label: { type: 'string', default: '' },
  index: { type: 'number', default: 0 },
  labels: { type: 'list', default: ['仓储', '布线', '巡检', '清单', '夜班', '替换'], group: 'Text', translate: true },
  columns: { type: 'number', default: 3, min: 1, max: 8, group: 'Look' },
  active: { type: 'number', default: 5, group: 'Look' },
  activeAt: { type: 'number', default: 0.6, min: 0, group: 'Timing' },
  gap: { type: 'number', default: 14, min: 0, group: 'Look' },
  boxW: { type: 'number', default: 600, group: 'Box' },
  boxH: { type: 'number', default: 360, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  chip: { type: 'color', default: 'light-dark(#E4E4E0, #2E2E2E)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <ChipGridTileClip
      id="tile-clip"
      active={active}
      activeAt={activeAt}
      boxH={boxH}
      boxW={boxW}
      chip={chip}
      clip={true}
      columns={columns}
      gap={gap}
      h={(t) =>
        (boxH - gap * (max(1, -floor(-labels.length / max(1, floor(columns + 0.5)))) - 1)) / max(1, -floor(-labels.length / max(1, floor(columns + 0.5))))
      }
      index={index}
      ink={ink}
      label={label}
      labels={labels}
      onSignal={onSignal}
      signal={signal}
      w={(t) => (boxW - gap * (max(1, floor(columns + 0.5)) - 1)) / max(1, floor(columns + 0.5))}
    />
  </Group>
);
