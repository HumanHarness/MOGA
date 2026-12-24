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
    <Group
      id="stage"
      y={height * 0.05 + l * 40 * sc}
      scale={(1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1))}
      opacity={(0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l)}
      blur={(1 - clamp(focus, 0, 1)) * 10 * sc}
    >
      <Group id="box" x={-width / 2} y={-height / 2 - height * 0.05}>
        {/* the widest tick and the last value, measured as the stage measures them (on a canvas: not tabular) */}
        <Column id="ticks-m" opacity={0}>
          {ticks.map((tick, i) => (
            <Text id="tick-m" text={tick} font="flex" size={32 * sc} weight={400} lineHeight={1.2} />
          ))}
        </Column>
        <Text
          id="final-m"
          opacity={0}
          text={valueText}
          value={sum(values, (v, j) => (j === n - 1 ? num(v) : 0))}
          digits={places}
          font="flex"
          size={50 * sc}
          weight={700}
          lineHeight={1}
        />
        <Text
          id="title"
          when={!empty(title)}
          text={title}
          font="flex"
          tabular
          size={64 * sc}
          weight={700}
          letterSpacing={-0.015}
          lineHeight={1.1}
          color="{md.sys.color.on-surface}"
          x={size('title').w / 2}
          y={(64 * 1.1 * sc) / 2 + (1 - clamp(ease('out(3)', t - delay + 0.1, 0.6), 0, 1)) * 24 * sc}
          opacity={clamp(ease('out(2)', t - delay + 0.1, 0.45), 0, 1) * (1 - l)}
        />
        {/* the grid fades up from the bottom, its values with it: the axis solid, the rest dashed */}
        {ticks.map((tick, i) => (
          <Group id="grid" opacity={clamp(ease('out(2)', t - delay - i * 0.05, 0.45), 0, 1)}>
            <Rect
              id="axis"
              when={i === 0}
              x={(left + width - 16 * sc) / 2}
              y={bottom}
              w={width - 16 * sc - left}
              h={2 * sc}
              fill="{md.sys.color.outline-variant}"
            />
            <Repeat
              id="dashes"
              when={i > 0}
              count={floor((width - 16 * sc - left - 2) / 12) + 1}
              columns={floor((width - 16 * sc - left - 2) / 12) + 1}
              gap={12}
              x={left + 1 + (floor((width - 16 * sc - left - 2) / 12) * 12) / 2}
              y={bottom - (i * (bottom - top)) / 4}
            >
              <Rect id="dash" w={2} h={2 * sc} fill="{md.sys.color.outline-variant}" />
            </Repeat>
            <Text
              id="tick"
              text={tick}
              font="flex"
              tabular
              size={32 * sc}
              weight={400}
              lineHeight={1.2}
              color="{md.sys.color.on-surface-variant}"
              x={left - 24 * sc - size('tick').w / 2}
              y={bottom - (i * (bottom - top)) / 4}
            />
          </Group>
        ))}
        {/* the area under the line, its colour fading down, cut at the tip */}
        <Group id="area" when={area > 0} mask="alpha">
          <Group id="area-shape">
            {values.map((value, i) => (
              <Path
                id="area-part"
                when={i < n - 1}
                d={`M${left + i * dxp},${bottom - (num(values[i]) - lo) * sy} C${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)} ${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)} ${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + (i + 1) * dxp - dxp / 3 + (left + (i + 1) * dxp - (left + (i + 1) * dxp - dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - lo) * sy - (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)} L${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + (i + 1) * dxp - dxp / 3 + (left + (i + 1) * dxp - (left + (i + 1) * dxp - dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom} L${left + i * dxp - 1},${bottom} L${left + i * dxp - 1},${bottom - (num(values[i]) - lo) * sy} Z`}
                fill="#fff"
                opacity={k > 0 ? 1 : 0}
              />
            ))}
          </Group>
          <Rect
            id="area-fill"
            x={width / 2}
            y={(bottom - (high - lo) * sy + bottom) / 2}
            w={width}
            h={(high - lo) * sy}
            fill="linear-gradient(180deg, {md.sys.color.primary} 0%, transparent 100%)"
            opacity={0.4}
          />
        </Group>
        {values.map((value, i) => (
          <Group id="segment" when={i < n - 1}>
            <Path
              id="line"
              d={`M${left + i * dxp},${bottom - (num(values[i]) - lo) * sy} C${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)} ${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)} ${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + (i + 1) * dxp - dxp / 3 + (left + (i + 1) * dxp - (left + (i + 1) * dxp - dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - lo) * sy - (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)}`}
              stroke="{md.sys.color.primary}"
              strokeWidth={7 * sc}
              opacity={t >= s0 ? 1 : 0}
            />
          </Group>
        ))}
        {/* each period's label arrives as the tip reaches it (about seven at most, always the first and last) */}
        {items.map((item, i) => (
          <Text
            id="period"
            when={i % ceil(n / 7) === 0 || i === n - 1}
            text={item}
            font="flex"
            tabular
            size={40 * sc}
            weight={400}
            lineHeight={1.2}
            color="{md.sys.color.on-surface-variant}"
            x={left + i * dxp}
            y={bottom + 20 * sc + 24 * sc}
            opacity={clamp(ease('out(2)', t - (s0 + (n > 1 ? i / (n - 1) : 0) * drawLen * 0.85) + 0.15, 0.45), 0, 1)}
          />
        ))}
        {/* the marker rides the tip, drawn by the segment the tip is on */}
        <Group id="markers">
          {values.map((value, i) => (
            <Group
              id="marker"
              when={i < n - 1}
              opacity={
                (i === 0 || k * total >= sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) &&
                (i === n - 2 ||
                  k * total <
                    sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0)) +
                      hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy))
                  ? 1
                  : 0
              }
            >
              <Ellipse
                id="halo"
                x={
                  left +
                  i * dxp +
                  (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (left +
                    i * dxp +
                    dxp / 3 +
                    (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (left +
                      i * dxp +
                      (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (left +
                    i * dxp +
                    dxp / 3 +
                    (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) +
                    (left +
                      (i + 1) * dxp -
                      dxp / 3 +
                      (left + (i + 1) * dxp - (left + (i + 1) * dxp - dxp / 3)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) -
                      (left +
                        i * dxp +
                        dxp / 3 +
                        (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ))) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (left +
                      i * dxp +
                      (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) +
                      (left +
                        i * dxp +
                        dxp / 3 +
                        (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ) -
                        (left +
                          i * dxp +
                          (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                            clamp(
                              (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                              0,
                              1,
                            ))) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    )
                }
                y={
                  bottom -
                  (num(values[i]) - lo) * sy +
                  (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (bottom -
                    (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                    (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (bottom -
                      (num(values[i]) - lo) * sy +
                      (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (bottom -
                    (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                    (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) +
                    (bottom -
                      (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy +
                      (bottom - (num(values[i + 1]) - lo) * sy - (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) -
                      (bottom -
                        (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                        (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ))) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (bottom -
                      (num(values[i]) - lo) * sy +
                      (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) +
                      (bottom -
                        (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                        (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ) -
                        (bottom -
                          (num(values[i]) - lo) * sy +
                          (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                            clamp(
                              (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                              0,
                              1,
                            ))) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    )
                }
                w={22 * sc * (1 + 1.6 * pulse) * pop}
                h={22 * sc * (1 + 1.6 * pulse) * pop}
                fill="{md.sys.color.primary}"
                opacity={0.27 * (1 - pulse * 0.4)}
              />
              <Ellipse
                id="dot"
                x={
                  left +
                  i * dxp +
                  (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (left +
                    i * dxp +
                    dxp / 3 +
                    (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (left +
                      i * dxp +
                      (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (left +
                    i * dxp +
                    dxp / 3 +
                    (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) +
                    (left +
                      (i + 1) * dxp -
                      dxp / 3 +
                      (left + (i + 1) * dxp - (left + (i + 1) * dxp - dxp / 3)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) -
                      (left +
                        i * dxp +
                        dxp / 3 +
                        (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ))) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (left +
                      i * dxp +
                      (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) +
                      (left +
                        i * dxp +
                        dxp / 3 +
                        (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ) -
                        (left +
                          i * dxp +
                          (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                            clamp(
                              (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                              0,
                              1,
                            ))) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    )
                }
                y={
                  bottom -
                  (num(values[i]) - lo) * sy +
                  (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (bottom -
                    (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                    (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (bottom -
                      (num(values[i]) - lo) * sy +
                      (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (bottom -
                    (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                    (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) +
                    (bottom -
                      (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy +
                      (bottom - (num(values[i + 1]) - lo) * sy - (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) -
                      (bottom -
                        (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                        (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ))) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (bottom -
                      (num(values[i]) - lo) * sy +
                      (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) +
                      (bottom -
                        (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                        (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ) -
                        (bottom -
                          (num(values[i]) - lo) * sy +
                          (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                            clamp(
                              (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                              0,
                              1,
                            ))) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    )
                }
                w={22 * sc}
                h={22 * sc}
                fill="{md.sys.color.primary}"
                stroke="{md.sys.color.surface}"
                strokeWidth={5 * sc}
                scale={pop}
              />
              <Row
                id="bubble"
                x={
                  left +
                  i * dxp +
                  (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (left +
                    i * dxp +
                    dxp / 3 +
                    (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (left +
                      i * dxp +
                      (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (left +
                    i * dxp +
                    dxp / 3 +
                    (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) +
                    (left +
                      (i + 1) * dxp -
                      dxp / 3 +
                      (left + (i + 1) * dxp - (left + (i + 1) * dxp - dxp / 3)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) -
                      (left +
                        i * dxp +
                        dxp / 3 +
                        (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ))) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (left +
                      i * dxp +
                      (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) +
                      (left +
                        i * dxp +
                        dxp / 3 +
                        (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ) -
                        (left +
                          i * dxp +
                          (left + i * dxp + dxp / 3 - (left + i * dxp)) *
                            clamp(
                              (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                              0,
                              1,
                            ))) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    )
                }
                y={
                  bottom -
                  (num(values[i]) - lo) * sy +
                  (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (bottom -
                    (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                    (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (bottom -
                      (num(values[i]) - lo) * sy +
                      (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) +
                  (bottom -
                    (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                    (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) +
                    (bottom -
                      (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy +
                      (bottom - (num(values[i + 1]) - lo) * sy - (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) -
                      (bottom -
                        (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                        (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ))) *
                      clamp(
                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                        0,
                        1,
                      ) -
                    (bottom -
                      (num(values[i]) - lo) * sy +
                      (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ) +
                      (bottom -
                        (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                        (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                          clamp(
                            (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                              max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                            0,
                            1,
                          ) -
                        (bottom -
                          (num(values[i]) - lo) * sy +
                          (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                            clamp(
                              (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                              0,
                              1,
                            ))) *
                        clamp(
                          (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                            max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                          0,
                          1,
                        ))) *
                    clamp(
                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                      0,
                      1,
                    ) -
                  50 * sc * 1.75 +
                  35 * sc
                }
                w={bubbleW}
                paddingY={10 * sc}
                justify="center"
                radius={18 * sc}
                fill="{md.sys.color.primary}"
                originY={1}
                scale={pop}
                opacity={clamp(pop * 1.5, 0, 1)}
              >
                <Text
                  id="reading"
                  text={valueText}
                  value={
                    k >= 0.999
                      ? sum(values, (v, j) => (j === n - 1 ? num(v) : 0))
                      : lo +
                        ((bottom -
                          (bottom -
                            (num(values[i]) - lo) * sy +
                            (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                              clamp(
                                (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                  max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                0,
                                1,
                              ) +
                            (bottom -
                              (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                              (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                                clamp(
                                  (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                    max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                  0,
                                  1,
                                ) -
                              (bottom -
                                (num(values[i]) - lo) * sy +
                                (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                                  clamp(
                                    (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                      max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                    0,
                                    1,
                                  ))) *
                              clamp(
                                (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                  max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                0,
                                1,
                              ) +
                            (bottom -
                              (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                              (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                                clamp(
                                  (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                    max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                  0,
                                  1,
                                ) +
                              (bottom -
                                (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy +
                                (bottom - (num(values[i + 1]) - lo) * sy - (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy)) *
                                  clamp(
                                    (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                      max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                    0,
                                    1,
                                  ) -
                                (bottom -
                                  (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                                  (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                                    clamp(
                                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                      0,
                                      1,
                                    ))) *
                                clamp(
                                  (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                    max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                  0,
                                  1,
                                ) -
                              (bottom -
                                (num(values[i]) - lo) * sy +
                                (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                                  clamp(
                                    (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                      max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                    0,
                                    1,
                                  ) +
                                (bottom -
                                  (num(values[i]) + num(tans[i]) / 3 - lo) * sy +
                                  (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) *
                                    clamp(
                                      (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                        max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                      0,
                                      1,
                                    ) -
                                  (bottom -
                                    (num(values[i]) - lo) * sy +
                                    (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) *
                                      clamp(
                                        (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                          max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                        0,
                                        1,
                                      ))) *
                                  clamp(
                                    (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                      max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                    0,
                                    1,
                                  ))) *
                              clamp(
                                (k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) /
                                  max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)),
                                0,
                                1,
                              ))) /
                          max(1, bottom - top)) *
                          peak
                  }
                  digits={places}
                  font="flex"
                  tabular
                  size={50 * sc}
                  weight={700}
                  lineHeight={1}
                  color="{md.sys.color.on-primary}"
                />
              </Row>
            </Group>
          ))}
        </Group>
      </Group>
    </Group>
  );
}
