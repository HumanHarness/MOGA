import LineChartArea from './area.tsx';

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
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => {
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
  const k = clamp(ease('inOut(2)', t - s0, drawLen), 0, 1);
  const pop = max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - s0, 0));
  const pulse = clamp(ease('out(3)', t - s0 - drawLen, 0.6), 0, 1);
  return (
    <Group id="root">
      {/* the widest tick and the last value, measured as the stage measures them (on a canvas: not tabular) */}
      <Column id="ticks-m" opacity={0}>
        {ticks.map((tick, i) => (
          <Text id="tick-m" font="flex" lineHeight={1.2} size={32 * sc} text={tick} weight={400} />
        ))}
      </Column>
      <Text
        id="final-m"
        digits={places}
        font="flex"
        lineHeight={1}
        opacity={0}
        size={50 * sc}
        text={valueText}
        value={sum(values, (v, j) => (j === n - 1 ? num(v) : 0))}
        weight={700}
      />
      <Text
        id="title"
        color="{md.sys.color.on-surface}"
        font="flex"
        letterSpacing={-0.015}
        lineHeight={1.1}
        opacity={clamp(ease('out(2)', t - delay + 0.1, 0.45), 0, 1) * (1 - l)}
        size={64 * sc}
        tabular={true}
        text={title}
        weight={700}
        when={!empty(title)}
        x={size('title').w / 2}
        y={(64 * 1.1 * sc) / 2 + (1 - clamp(ease('out(3)', t - delay + 0.1, 0.6), 0, 1)) * 24 * sc}
      />
      {/* the grid fades up from the bottom, its values with it: the axis solid, the rest dashed */}
      {ticks.map((tick, i) => (
        <Layer id="grid" opacity={clamp(ease('out(2)', t - delay - i * 0.05, 0.45), 0, 1)}>
          <Rect
            id="axis"
            fill="{md.sys.color.outline-variant}"
            h={2 * sc}
            w={width - 16 * sc - left}
            when={i === 0}
            x={(left + width - 16 * sc) / 2}
            y={bottom}
          />
          <Repeat
            id="dashes"
            columns={floor((width - 16 * sc - left - 2) / 12) + 1}
            count={floor((width - 16 * sc - left - 2) / 12) + 1}
            gap={12}
            when={i > 0}
            x={left + 1 + (floor((width - 16 * sc - left - 2) / 12) * 12) / 2}
            y={bottom - (i * (bottom - top)) / 4}
          >
            <Rect id="dash" fill="{md.sys.color.outline-variant}" h={2 * sc} w={2} />
          </Repeat>
          <Text
            id="tick"
            color="{md.sys.color.on-surface-variant}"
            font="flex"
            lineHeight={1.2}
            size={32 * sc}
            tabular={true}
            text={tick}
            weight={400}
            x={left - 24 * sc - size('tick').w / 2}
            y={bottom - (i * (bottom - top)) / 4}
          />
          <Draw id="draw" in={[ref('axis'), ref('dashes'), ref('tick')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
      ))}
      {/* the area under the line, its colour fading down, cut at the tip */}
      <LineChartArea
        id="area"
        area={area}
        delay={delay}
        draw={draw}
        finalMW={(t) => size('final-m').w}
        height={height}
        high={high}
        lo={lo}
        peak={peak}
        tans={tans}
        ticks={ticks}
        ticksMW={(t) => size('ticks-m').w}
        title={title}
        values={values}
        when={area > 0}
        width={width}
      />
      {values.map((value, i) => (
        <Layer id="segment" when={i < n - 1}>
          <Path
            id="line"
            d={`M${left + i * dxp},${bottom - (num(values[i]) - lo) * sy} C${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)} ${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)} ${left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + (i + 1) * dxp - dxp / 3 + (left + (i + 1) * dxp - (left + (i + 1) * dxp - dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (left + i * dxp + dxp / 3 + (left + (i + 1) * dxp - dxp / 3 - (left + i * dxp + dxp / 3)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (left + i * dxp + (left + i * dxp + dxp / 3 - (left + i * dxp)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)},${bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - lo) * sy - (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy + (bottom - (num(values[i + 1]) - num(tans[i + 1]) / 3 - lo) * sy - (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1) - (bottom - (num(values[i]) - lo) * sy + (bottom - (num(values[i]) + num(tans[i]) / 3 - lo) * sy - (bottom - (num(values[i]) - lo) * sy)) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1))) * clamp((k * total - sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) / max(0.000001, hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy)), 0, 1)}`}
            opacity={t >= s0 ? 1 : 0}
            stroke="{md.sys.color.primary}"
            strokeWidth={7 * sc}
          />
          <Draw id="draw" in={[ref('line')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
      ))}
      {/* each period's label arrives as the tip reaches it (about seven at most, always the first and last) */}
      {items.map((item, i) => (
        <Text
          id="period"
          color="{md.sys.color.on-surface-variant}"
          font="flex"
          lineHeight={1.2}
          opacity={clamp(ease('out(2)', t - (s0 + (n > 1 ? i / (n - 1) : 0) * drawLen * 0.85) + 0.15, 0.45), 0, 1)}
          size={40 * sc}
          tabular={true}
          text={item}
          weight={400}
          when={i % ceil(n / 7) === 0 || i === n - 1}
          x={left + i * dxp}
          y={bottom + 20 * sc + 24 * sc}
        />
      ))}
      {/* the marker rides the tip, drawn by the segment the tip is on */}
      <Group id="markers">
        {values.map((value, i) => (
          <Layer
            id="marker"
            opacity={
              (i === 0 || k * total >= sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0))) &&
              (i === n - 2 ||
                k * total <
                  sum(values, (v, j) => (j < i ? hypot(dxp, (num(values[j + 1]) - num(v)) * sy) : 0)) + hypot(dxp, (num(values[i + 1]) - num(values[i])) * sy))
                ? 1
                : 0
            }
            when={i < n - 1}
          >
            <Ellipse
              id="halo"
              fill="{md.sys.color.primary}"
              h={22 * sc * (1 + 1.6 * pulse) * pop}
              opacity={0.27 * (1 - pulse * 0.4)}
              w={22 * sc * (1 + 1.6 * pulse) * pop}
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
            />
            <Ellipse
              id="dot"
              fill="{md.sys.color.primary}"
              h={22 * sc}
              scale={pop}
              stroke="{md.sys.color.surface}"
              strokeWidth={5 * sc}
              w={22 * sc}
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
            />
            <Row
              id="bubble"
              fill="{md.sys.color.primary}"
              justify="center"
              opacity={clamp(pop * 1.5, 0, 1)}
              originY={1}
              paddingY={10 * sc}
              radius={18 * sc}
              scale={pop}
              w={bubbleW}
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
            >
              <Text
                id="reading"
                color="{md.sys.color.on-primary}"
                digits={places}
                font="flex"
                lineHeight={1}
                size={50 * sc}
                tabular={true}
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
                weight={700}
              />
            </Row>
            <Draw id="draw" in={[ref('halo'), ref('dot'), ref('bubble')]} />
            <Output id="out" in={ref('draw')} />
          </Layer>
        ))}
      </Group>
    </Group>
  );
};
