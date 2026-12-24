// <line-chart> (examples/data-motion/components/line-chart): a line that draws itself across a soft grid, its area
// filling behind the tip and a marker riding the tip with the value under it, landing on the last value. Keyframe
// `focus` to push it back. It fills a `width` × `height` box centred where it is placed (the stage's element
// box), its type scaled with the box (designed at 1600 × 900).
//
// The stage takes its data as one string ("Jan: 12, Feb: 15"); the converter splits it into `items` and `values`,
// and works out the axis (`lo`, `peak`, the highest value `high` and the `ticks` as written), each point's
// tangent for the stage's monotone curve (`tans`), `places` and `valueText` (`lineAxis` and `chartRows` in
// engine/convert.ts). Each segment of the curve is drawn by `values.map`, as much of it as the line has reached (cut
// at the tip, so the area below it is cut there too); the marker is drawn by the segment the tip is on. The line's
// length is its chords' (the stage measures the curve). Grid lines are dashes of 2 in 12. The area's colour is at 0.4,
// as light in linear light as the stage's 0.28. The stage's start is `delay`: the grid fades up from it, the line
// draws 0.35 s later over `draw` seconds; it holds 1.5 s at least (or `hold` seconds) and leaves so it is gone at
// the element's end.
import LineChartStage from './line-chart/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4.5}};

export const params = {
  items: { type: 'list', default: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], group: 'Data', translate: true },
  values: { type: 'list', default: ['12', '15', '14', '21', '26', '34'], group: 'Data' },
  tans: { type: 'list', default: ['3', '1', '0', '6', '6.5', '8'], group: 'Data' },
  ticks: { type: 'list', default: ['0', '10', '20', '30', '40'], group: 'Data' },
  lo: { type: 'number', default: 0, group: 'Data' },
  peak: { type: 'number', default: 40, group: 'Data' },
  high: { type: 'number', default: 34, group: 'Data' },
  places: { type: 'number', default: 0, min: 0, max: 6, group: 'Data' },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  valueText: { type: 'string', default: '{}', group: 'Text' },
  draw: { type: 'number', default: 1.8, min: 0.4, group: 'Timing' },
  area: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default function LineChart() {
  const sc = max(0.25, min(width / 1600, height / 900));
  const n = values.length;
  const left = size('ticks-m').w + 24 * sc;
  const bubbleW = size('final-m').w + 0.84 * 50 * sc;
  const right = bubbleW / 2 + 8 * sc;
  const top = (empty(title) ? 0 : (64 * 1.1 + 48) * sc) + 50 * sc * 1.9;
  const bottom = height - (40 * sc * 1.2 + 20 * sc);
  const dxp = (width - left - right) / max(1, n - 1);
  const sy = (bottom - top) / max(0.000000001, peak);
  const total = max(
    0.000001,
    sum(values, (v, j) => (j < n - 1 ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0)),
  );
  const s0 = delay + 0.35;
  const drawLen = max(0.4, draw);
  const landed = s0 + drawLen + 0.5;
  const leave = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
  const l = exit > 0 && t > leave ? clamp(ease('in(3)', t - leave, 0.4), 0, 1) : 0;
  const drift = clamp((t - landed) / max(1, leave - landed + 1), 0, 1);
  const k = clamp(ease('inOut(2)', t - s0, drawLen), 0, 1);
  const pop = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - s0, 0));
  const pulse = clamp(ease('out(3)', t - s0 - drawLen, 0.6), 0, 1);
  return (
    <Group id="root">
      <LineChartStage
        id="stage"
        area={area}
        blur={(1 - clamp(focus, 0, 1)) * 10 * sc}
        delay={delay}
        draw={draw}
        exit={exit}
        focus={focus}
        height={height}
        high={high}
        hold={hold}
        items={items}
        lo={lo}
        peak={peak}
        places={places}
        scale={(1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1))}
        tans={tans}
        ticks={ticks}
        title={title}
        valueText={valueText}
        values={values}
        width={width}
        y={height * 0.05 + l * 40 * sc}
      />
    </Group>
  );
}
