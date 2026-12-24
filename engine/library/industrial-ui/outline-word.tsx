// <outline-word> (examples/industrial-ui/components/outline-word): a huge hollow word or number lying faintly behind a
// shot (BOOT, 01, R), as a plate stamped on a machine. It rises a little into place as it fades in. Anchored at the
// bottom left of its box (`align` right: the bottom right; `boxW` × `boxH`, which the converter passes). Put it under
// the shot's other layers. `line` is the ink at `strength`, which the converter works out from the palette.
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
  <Group
    id="exit"
    opacity={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return exit === 'fade' ? 1 - k : 1;
    }}
    x={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
    }}
    y={(t) => -boxH / 2 - boxH}
    w={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return 2 * boxW - left;
    }}
    h={(t) => 3 * boxH}
    clip
  >
    <Group
      id="box"
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
    >
      <Text
        id="word"
        text={word}
        font="IU Saira"
        size={(t) => size}
        weight={800}
        stretch={125}
        lineHeight={0.78}
        color="transparent"
        stroke={line}
        strokeWidth={(t) => stroke}
        x={(t) => (align === 'right' ? boxW - size('word').w / 2 : size('word').w / 2)}
        y={(t) => boxH - size('word').h / 2 + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.6, 0, 1))) * size * 0.08}
        opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.6, 0, 1))}
      />
    </Group>
  </Group>
);
