// <bar-chart> (examples/data-motion/components/bar-chart): bars that grow one after another, each value counting up as
// it rides the end of its bar. Rows (labels on the left, bars growing right) or columns (bars growing up, labels under
// them); `highlight` names one bar drawn in the primary colour while the rest step back. Keyframe `focus` to push the
// chart back. It fills a `width` × `height` box centred where it is placed (the stage's element box), its type scaled
// with the box (designed at 1600 × 900).
//
// The stage takes its data as one string ("Search: 42, Social: 31"); the converter splits it into `items` (the labels)
// and `values`, and works out `peak` (the largest), `places` (the decimals the values are written with), `hi` (the
// highlighted bar's index, -1 for none) and `valueText` (`{}` and the unit) from it (`listed` and `implied` in
// engine/convert.ts). Values count without thousands separators. A dimmed bar is the primary colour at 0.38 over
// surface-container-highest (as dark in linear light as the stage's 26 % sRGB mix). Each expression repeats the timeline: the axis fades in
// `delay` seconds in, the bars grow from 0.25 s later, a little apart; it holds 1.5 s at least (or `hold` seconds) and
// leaves so it is gone at the element's end.
import BarChartStage from './bar-chart/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  items: { type: 'list', default: ['Search', 'Social', 'Email', 'Direct'], group: 'Data', translate: true },
  values: { type: 'list', default: ['42', '31', '18', '9'], group: 'Data' },
  peak: { type: 'number', default: 42, group: 'Data' },
  places: { type: 'number', default: 0, min: 0, max: 6, group: 'Data' },
  hi: { type: 'number', default: -1, group: 'Data' },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  valueText: { type: 'string', default: '{}%', group: 'Text' },
  orient: { type: 'string', default: 'rows', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <BarChartStage
      id="stage"
      blur={(t) => {
        const sc = max(0.25, min(width / 1600, height / 900));
        return (1 - clamp(focus, 0, 1)) * 10 * sc;
      }}
      delay={delay}
      exit={exit}
      focus={focus}
      height={height}
      hi={hi}
      hold={hold}
      items={items}
      orient={orient}
      peak={peak}
      places={places}
      scale={(t) => {
        const n = items.length;
        const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
        const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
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
        const each = n > 1 ? min(0.12, 0.9 / (n - 1)) : 0;
        const landed = delay + 0.25 + each * max(0, n - 1) + 1.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const sc = max(0.25, min(width / 1600, height / 900));
        return height * 0.05 + l * 40 * sc;
      }}
    />
  </Group>
);
