import BigWordBox from './box.tsx';

export const params = {
  letters: { type: 'list', default: ['M', 'O', 'T', 'I', 'O', 'N'], group: 'Text' },
  hollow: { type: 'number', default: 1, min: 0, group: 'Look' },
  cn: { type: 'string', default: '', group: 'Text', translate: true },
  index: { type: 'string', default: '', group: 'Text' },
  segments: { type: 'number', default: 8, min: 1, max: 24, group: 'Look' },
  progress: { type: 'number', default: -1, min: -1, max: 1, group: 'Timing' },
  size: { type: 'number', default: 260, min: 40, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 1600, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <BigWordBox
      id="box"
      boxH={boxH}
      boxW={boxW}
      cn={cn}
      hollow={hollow}
      index={index}
      ink={ink}
      letters={letters}
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
      progress={progress}
      rate={rate}
      segments={segments}
      size={size}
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
