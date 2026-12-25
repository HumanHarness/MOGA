import LineChartBox from './box.tsx';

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

export default () => {
  const s0 = delay + 0.35;
  const drawLen = max(0.4, draw);
  const landed = s0 + drawLen + 0.5;
  const leave = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
  const l = exit > 0 && t > leave ? clamp(ease('in(3)', t - leave, 0.4), 0, 1) : 0;
  return (
    <Group id="root">
      <LineChartBox
        id="box"
        area={area}
        delay={delay}
        draw={draw}
        exit={exit}
        height={height}
        high={high}
        hold={hold}
        items={items}
        lo={lo}
        opacity={(0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l)}
        peak={peak}
        places={places}
        tans={tans}
        ticks={ticks}
        title={title}
        valueText={valueText}
        values={values}
        width={width}
        x={-width / 2}
        y={-height / 2 - height * 0.05}
      />
    </Group>
  );
};
