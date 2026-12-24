export const params = {
  word: { type: 'string', default: 'BOOT', group: 'Text', translate: true },
  size: { type: 'number', default: 360, min: 40, max: 1200, group: 'Look' },
  stroke: { type: 'number', default: 2.5, min: 0.5, max: 12, group: 'Look' },
  align: { type: 'string', default: 'left', group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 1380, group: 'Box' },
  boxH: { type: 'number', default: 420, group: 'Box' },
  line: { type: 'color', default: 'light-dark(rgba(22,22,22,0.16), rgba(237,237,237,0.16))', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Layer
      id="box"
      opacity={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return exit === 'fade' ? 1 - k : 1;
      }}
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
        color="transparent"
        font="IU Saira"
        lineHeight={0.78}
        opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.6, 0, 1))}
        size={(t) => size}
        stretch={125}
        stroke={line}
        strokeWidth={(t) => stroke}
        text={word}
        weight={800}
        x={(t) => (align === 'right' ? boxW - size('word').w / 2 : size('word').w / 2)}
        y={(t) => boxH - size('word').h / 2 + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.6, 0, 1))) * size * 0.08}
      />
      <Draw id="draw" in={[ref('word')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
