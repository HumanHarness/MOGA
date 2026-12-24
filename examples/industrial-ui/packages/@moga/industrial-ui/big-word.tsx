// <big-word> (examples/industrial-ui/components/big-word): one word as large as the frame allows, in the widest,
// heaviest cut: its letters slam in from the right one after another and stop hard, the last `hollow` of them drawn
// hollow. A short Chinese line under it, an index at its top right and a row of segments filling one by one under
// everything (key `progress`, or leave it at -1 to fill over the element's time). Fills its box (`boxW` × `boxH`,
// which the converter passes, with the word as its `letters`, one item a character).
import BigWordExit from './big-word/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3}};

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
    <BigWordExit
      id="exit"
      boxH={boxH}
      boxW={boxW}
      clip={true}
      cn={cn}
      exit={exit}
      h={(t) => 3 * boxH}
      hollow={hollow}
      index={index}
      ink={ink}
      letters={letters}
      progress={progress}
      rate={rate}
      segments={segments}
      size={size}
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
