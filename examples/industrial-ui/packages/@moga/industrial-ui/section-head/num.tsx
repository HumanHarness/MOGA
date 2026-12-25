export const params = {
  numMeasureW: { type: 'number', default: 0 },
  numMeasureH: { type: 'number', default: 0 },
  number: { type: 'string', default: '01', group: 'Text' },
  layout: { type: 'string', default: 'stack', group: 'Look' },
  entrance: { type: 'string', default: 'roll', group: 'Look' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Text
      id="num-roll"
      color={ink}
      font="IU Saira"
      lineHeight={0.8}
      size={layout === 'side' ? 340 : 190}
      split="chars"
      stretch={125}
      tabular={true}
      text={number}
      unitMask={true}
      unitY={(t, u, units) => (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - u * 0.045) / 0.42, 0, 1))) * 0.84 * (layout === 'side' ? 340 : 190)}
      weight={800}
      when={entrance !== 'fill'}
    />
    <Layer
      id="num-hollow"
      clip={true}
      h={(t) => 2 * numMeasureH}
      w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.3, 0, 1)) * numMeasureW}
      when={entrance === 'fill'}
      x={(t) => -numMeasureW / 2}
      y={(t) => -numMeasureH}
    >
      <Text
        id="num-hollow-text"
        color={ink}
        font="IU Saira"
        lineHeight={0.8}
        opacity={0.35}
        size={layout === 'side' ? 340 : 190}
        stretch={125}
        tabular={true}
        text={number}
        weight={800}
        x={(t) => numMeasureW / 2}
        y={(t) => numMeasureH}
      />
      <Draw id="draw" in={[ref('num-hollow-text')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer
      id="num-fill"
      clip={true}
      h={(t) => 2 * numMeasureH}
      w={(t) => 2 * numMeasureW}
      when={entrance === 'fill'}
      x={(t) => -numMeasureW}
      y={(t) =>
        -numMeasureH / 2 -
        (layout === 'side' ? 340 : 190) * 0.04 +
        (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.35) / 0.5, 0, 1))) * (numMeasureH + (layout === 'side' ? 340 : 190) * 0.08)
      }
    >
      <Text
        id="num-fill-text"
        color={ink}
        font="IU Saira"
        lineHeight={0.8}
        size={layout === 'side' ? 340 : 190}
        stretch={125}
        tabular={true}
        text={number}
        weight={800}
        x={(t) => numMeasureW}
        y={(t) =>
          numMeasureH / 2 +
          (layout === 'side' ? 340 : 190) * 0.04 -
          (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.35) / 0.5, 0, 1))) * (numMeasureH + (layout === 'side' ? 340 : 190) * 0.08)
        }
      />
      <Draw id="draw" in={[ref('num-fill-text')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
