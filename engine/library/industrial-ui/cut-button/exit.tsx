import CutButtonBox from './box.tsx';

export const params = {
  stateLabel: { type: 'string', default: 'STATUS', group: 'Text', translate: true },
  stateTitle: { type: 'string', default: '状态', group: 'Text', translate: true },
  stateNote: { type: 'string', default: '不可点击，方角', group: 'Text', translate: true },
  actLabel: { type: 'string', default: 'ACTION', group: 'Text', translate: true },
  actTitle: { type: 'string', default: '操作', group: 'Text', translate: true },
  actDone: { type: 'string', default: '✓ 已执行', group: 'Text', translate: true },
  caption: { type: 'string', default: '切掉一个角的块可以按；正文和展示栏都是直角。', group: 'Text', translate: true },
  pressAt: { type: 'number', default: 1.4, min: 0, group: 'Timing' },
  pointer: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 640, group: 'Box' },
  boxH: { type: 'number', default: 300, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#5C5C5C, #A3A3A3)', group: 'Colour' },
  panel: { type: 'color', default: 'light-dark(#FFFFFF, #222222)', group: 'Colour' },
  chip: { type: 'color', default: 'light-dark(#E4E4E0, #2E2E2E)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <CutButtonBox
      id="box"
      actDone={actDone}
      actLabel={actLabel}
      actTitle={actTitle}
      boxH={boxH}
      boxW={boxW}
      caption={caption}
      chip={chip}
      ink={ink}
      ink2={ink2}
      onSignal={onSignal}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      panel={panel}
      pointer={pointer}
      pressAt={pressAt}
      rate={rate}
      signal={signal}
      stateLabel={stateLabel}
      stateNote={stateNote}
      stateTitle={stateTitle}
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
