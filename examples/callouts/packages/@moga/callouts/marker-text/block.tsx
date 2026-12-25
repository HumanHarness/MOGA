import MarkerTextBands from './bands.tsx';
import MarkerTextInked from './inked.tsx';
import MarkerTextPens from './pens.tsx';

export const params = {
  text: { type: 'string', default: 'Edit once, ship everywhere', group: 'Text', translate: true },
  marks: { type: 'list', default: ['once', 'everywhere'], group: 'Text', translate: true },
  style: { type: 'string', default: 'highlight', group: 'Look' },
  size: { type: 'number', default: 0, min: 0, group: 'Look' },
  align: { type: 'string', default: 'center', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  gap: { type: 'number', default: 0.6, min: 0.2, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
};

export default () => {
  const fs = size > 0 ? size : len(text) <= 16 ? 150 : len(text) <= 28 ? 120 : len(text) <= 44 ? 92 : 72;
  const each = max(0.2, gap);
  // the line rises in first; the bands ride with it
  const rise = (1 - clamp(ease('out(4)', t - delay, 0.8), 0, 1)) * 0.25 * fs;
  const top = -(align === 'left' ? size('line-left').h : size('line').h) / 2;
  return (
    <Group id="root">
      {/* the highlighter bands, under the line */}
      <MarkerTextBands
        id="bands"
        align={align}
        delay={delay}
        gap={gap}
        marks={marks}
        size={size}
        text={text}
        when={style === 'highlight'}
        x={-768}
        y={top + rise}
      />
      <Text
        id="line"
        align="center"
        balance={true}
        color="{md.sys.color.on-surface}"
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
        id="line-left"
        align="left"
        balance={true}
        color="{md.sys.color.on-surface}"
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
      {/* the words under a band take its ink as it sweeps under them */}
      {marks.map((mark, i) => (
        <MarkerTextInked
          id="inked"
          align={align}
          delay={delay}
          index={i}
          marks={marks}
          opacity={clamp(
            ease(
              'inOut(2)',
              t - (delay + 0.55 + i * each),
              min(0.9, 0.35 + (align === 'left' ? spanOf('line-left', marks, i).w : spanOf('line', marks, i).w) / (fs * 8)),
            ),
            0,
            1,
          )}
          size={size}
          text={text}
          when={style === 'highlight'}
        />
      ))}
      {/* the pen strokes, over the line */}
      <MarkerTextPens
        id="pens"
        align={align}
        delay={delay}
        exit={exit}
        gap={gap}
        hold={hold}
        marks={marks}
        size={size}
        style={style}
        text={text}
        when={style !== 'highlight'}
        x={-768}
        y={top}
      />
    </Group>
  );
};
