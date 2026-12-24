import DumbbellChartBox from './box.tsx';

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
    <DumbbellChartBox
      id="box"
      after={after}
      before={before}
      chips={chips}
      delay={delay}
      exit={exit}
      froms={froms}
      height={height}
      hold={hold}
      items={items}
      opacity={(t) => {
        const n = items.length;
        const each = n > 1 ? min(0.16, 1 / (n - 1)) : 0;
        const landed = delay + 0.3 + each * max(0, n - 1) + 0.35 + 1.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      peak={peak}
      places={places}
      title={title}
      valueText={valueText}
      values={values}
      width={width}
      x={(t) => -width / 2}
      y={(t) => -height / 2 - height * 0.05}
    />
  </Group>
);
