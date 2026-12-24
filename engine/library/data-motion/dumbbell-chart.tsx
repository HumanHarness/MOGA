// <dumbbell-chart> (examples/data-motion/components/dumbbell-chart): before and after, row by row. Each row's earlier
// value lands as a hollow dot, then a bar stretches from it to the later value with a filled dot riding its head and the
// later value counting beside it; the change lands in a chip at the row's end. A legend names the two moments. Keyframe
// `focus` to push it back. It fills a `width` × `height` box centred where it is placed (the stage's element box), its
// type scaled with the box (designed at 1600 × 900).
//
// The stage takes its data as one string ("Render: 12 > 41, Export: 9 > 28"); the converter splits it into `items`
// (the labels), `froms` and `values`, and works out `chips` (each change as written, "+29"), `peak` (the axis' round
// top), `places` and `valueText` (`{}` and the unit) from it (`listed` and `implied` in engine/convert.ts). The
// chips are a second `map`, over `chips`, as a text is only ever its own list's item. Values count without thousands
// separators. Each expression repeats the timeline: the legend fades in `delay` seconds in, the rows from 0.3 s later a
// little apart, each bar 0.35 s after its first dot; it holds 1.5 s at least (or `hold` seconds) and leaves so it is
// gone at the element's end.
import DumbbellChartStage from './dumbbell-chart/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4.5}};

export const params = {
  items: { type: 'list', default: ['Render', 'Export', 'Review'], group: 'Data', translate: true },
  froms: { type: 'list', default: ['12', '9', '22'], group: 'Data' },
  values: { type: 'list', default: ['41', '28', '35'], group: 'Data' },
  chips: { type: 'list', default: ['+29', '+19', '+13'], group: 'Data' },
  peak: { type: 'number', default: 50, group: 'Data' },
  places: { type: 'number', default: 0, min: 0, max: 6, group: 'Data' },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  valueText: { type: 'string', default: '{}', group: 'Text' },
  before: { type: 'string', default: 'Before', group: 'Text', translate: true },
  after: { type: 'string', default: 'After', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <DumbbellChartStage
      id="stage"
      after={after}
      before={before}
      blur={(t) => {
        const sc = max(0.25, min(width / 1600, height / 900));
        return (1 - clamp(focus, 0, 1)) * 10 * sc;
      }}
      chips={chips}
      delay={delay}
      exit={exit}
      focus={focus}
      froms={froms}
      height={height}
      hold={hold}
      items={items}
      peak={peak}
      places={places}
      scale={(t) => {
        const n = items.length;
        const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
        const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
      }}
      title={title}
      valueText={valueText}
      values={values}
      width={width}
      y={(t) => {
        const n = items.length;
        const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
        const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const sc = max(0.25, min(width / 1600, height / 900));
        return height * 0.05 + l * 40 * sc;
      }}
    />
  </Group>
);
