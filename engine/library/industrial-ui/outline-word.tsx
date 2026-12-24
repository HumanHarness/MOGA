// <outline-word> (examples/industrial-ui/components/outline-word): a huge hollow word or number lying faintly behind a
// shot (BOOT, 01, R), as a plate stamped on a machine. It rises a little into place as it fades in. Anchored at the
// bottom left of its box (`align` right: the bottom right; `boxW` × `boxH`, which the converter passes). Put it under
// the shot's other layers. `line` is the ink at `strength`, which the converter works out from the palette.
import OutlineWordExit from './outline-word/exit.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":2}};

export const params = {
  word: { type: 'string', default: 'BOOT', group: 'Text', translate: true },
  size: { type: 'number', default: 360, min: 40, max: 1200, group: 'Look' },
  strength: { type: 'number', default: 0.16, min: 0.02, max: 1, group: 'Look' },
  stroke: { type: 'number', default: 2.5, min: 0.5, max: 12, group: 'Look' },
  align: { type: 'string', default: 'left', group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1380, group: 'Box' },
  boxH: { type: 'number', default: 420, group: 'Box' },
  line: { type: 'color', default: 'light-dark(rgba(22,22,22,0.16), rgba(237,237,237,0.16))', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <OutlineWordExit
      id="exit"
      align={align}
      boxH={boxH}
      boxW={boxW}
      clip={true}
      exit={exit}
      h={(t) => 3 * boxH}
      line={line}
      size={size}
      stroke={stroke}
      w={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return 2 * boxW - left;
      }}
      word={word}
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
