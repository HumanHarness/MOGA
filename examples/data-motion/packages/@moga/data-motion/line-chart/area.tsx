import LineChartAreaMatte from './area-matte.tsx';

export const params = {
  ticksMW: { type: 'number', default: 0 },
  finalMW: { type: 'number', default: 0 },
  values: { type: 'list', default: ['12', '15', '14', '21', '26', '34'], group: 'Data' },
  tans: { type: 'list', default: ['3', '1', '0', '6', '6.5', '8'], group: 'Data' },
  ticks: { type: 'list', default: ['0', '10', '20', '30', '40'], group: 'Data' },
  lo: { type: 'number', default: 0, group: 'Data' },
  peak: { type: 'number', default: 40, group: 'Data' },
  high: { type: 'number', default: 34, group: 'Data' },
  title: { type: 'string', default: '', group: 'Text', translate: true },
  draw: { type: 'number', default: 1.8, min: 0.4, group: 'Timing' },
  area: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => {
  const sc = max(0.25, min(width / 1600, height / 900));
  const top = (empty(title) ? 0 : (64 * 1.1 + 48) * sc) + 50 * sc * 1.9;
  const bottom = height - (40 * sc * 1.2 + 20 * sc);
  const sy = (bottom - top) / max(0.000000001, peak);
  return (
    <Group id="root">
      <LineChartAreaMatte
        id="area-matte"
        delay={delay}
        draw={draw}
        finalMW={(t) => finalMW}
        height={height}
        lo={lo}
        off={true}
        peak={peak}
        tans={tans}
        ticks={ticks}
        ticksMW={(t) => ticksMW}
        title={title}
        values={values}
        width={width}
      />
      <Rect
        id="area-fill"
        fill="linear-gradient(180deg, {md.sys.color.primary} 0%, transparent 100%)"
        h={(high - lo) * sy}
        matte={ref('area-matte')}
        opacity={0.4}
        w={width}
        x={width / 2}
        y={(bottom - (high - lo) * sy + bottom) / 2}
      />
    </Group>
  );
};
