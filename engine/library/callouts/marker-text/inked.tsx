export const params = {
  index: { type: 'number', default: 0 },
  text: { type: 'string', default: 'Edit once, ship everywhere', group: 'Text', translate: true },
  marks: { type: 'list', default: ['once', 'everywhere'], group: 'Text', translate: true },
  size: { type: 'number', default: 0, min: 0, group: 'Look' },
  align: { type: 'string', default: 'center', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
};

export default () => {
  const fs = size > 0 ? size : len(text) <= 16 ? 150 : len(text) <= 28 ? 120 : len(text) <= 44 ? 92 : 72;
  // the line rises in first; the bands ride with it
  const rise = (1 - clamp(ease('out(4)', t - delay, 0.8), 0, 1)) * 0.25 * fs;
  const top = -(align === 'left' ? size('line-left').h : size('line').h) / 2;
  return (
    <Group id="root">
      <Text
        id="line"
        align="center"
        balance={true}
        font="flex"
        letterSpacing={-0.015}
        lineHeight={1.18}
        opacity={0}
        size={fs}
        tabular={true}
        text={text}
        w={1536}
        weight={700}
        when={align !== 'left'}
        wrap={true}
      />
      <Text
        id="line-left"
        align="left"
        balance={true}
        font="flex"
        letterSpacing={-0.015}
        lineHeight={1.18}
        opacity={0}
        size={fs}
        tabular={true}
        text={text}
        w={1536}
        weight={700}
        when={align === 'left'}
        wrap={true}
      />
      <Layer id="inked-band" off={true} x={-768} y={top + rise}>
        <Path
          id="inked-shape"
          d={`M${(align === 'left' ? spanOf('line-left', marks, index).x : spanOf('line', marks, index).x) - (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.1 + (hash(index + 1, 3) - 0.5) * 2 * (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.05},${(align === 'left' ? spanOf('line-left', marks, index).y : spanOf('line', marks, index).y) + (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.18 + (hash(index + 1, 1) - 0.5) * 2 * (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.04 + (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.03} L${(align === 'left' ? spanOf('line-left', marks, index).x : spanOf('line', marks, index).x) + (align === 'left' ? spanOf('line-left', marks, index).w : spanOf('line', marks, index).w) + (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.1 + (hash(index + 1, 4) - 0.5) * 2 * (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.05},${(align === 'left' ? spanOf('line-left', marks, index).y : spanOf('line', marks, index).y) + (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.18 + (hash(index + 1, 1) - 0.5) * 2 * (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.04 - (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.02} L${(align === 'left' ? spanOf('line-left', marks, index).x : spanOf('line', marks, index).x) + (align === 'left' ? spanOf('line-left', marks, index).w : spanOf('line', marks, index).w) + (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.1 + (hash(index + 1, 5) - 0.5) * 2 * (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.06},${(align === 'left' ? spanOf('line-left', marks, index).y : spanOf('line', marks, index).y) + (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 1.02 + (hash(index + 1, 2) - 0.5) * 2 * (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.04 - (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.04} L${(align === 'left' ? spanOf('line-left', marks, index).x : spanOf('line', marks, index).x) - (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.1 + (hash(index + 1, 6) - 0.5) * 2 * (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.06},${(align === 'left' ? spanOf('line-left', marks, index).y : spanOf('line', marks, index).y) + (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 1.02 + (hash(index + 1, 2) - 0.5) * 2 * (align === 'left' ? spanOf('line-left', marks, index).h : spanOf('line', marks, index).h) * 0.04} Z`}
          fill="#fff"
        />
        <Draw id="draw" in={[ref('inked-shape')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Layer id="inked-shown" matte={ref('inked-band')}>
        <Text
          id="inked-line"
          align="center"
          balance={true}
          color="{md.sys.color.on-tertiary-container}"
          font="flex"
          letterSpacing={-0.015}
          lineHeight={1.18}
          size={fs}
          tabular={true}
          text={text}
          w={1536}
          weight={700}
          when={align !== 'left'}
          wrap={true}
          y={rise}
        />
        <Text
          id="inked-line-left"
          align="left"
          balance={true}
          color="{md.sys.color.on-tertiary-container}"
          font="flex"
          letterSpacing={-0.015}
          lineHeight={1.18}
          size={fs}
          tabular={true}
          text={text}
          w={1536}
          weight={700}
          when={align === 'left'}
          wrap={true}
          y={rise}
        />
        <Draw id="draw" in={[ref('inked-line'), ref('inked-line-left')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    </Group>
  );
};
