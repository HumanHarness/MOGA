import LineChart from '@moga/data-motion/line-chart.tsx';

export default () => (
  <Group id="root">
    <LineChart
      id="line-el"
      duration={5.5}
      height={780}
      tans={['3', '0', '0', '6', '6.5', '8']}
      title="Weekly active teams"
      valueText="{}k"
      width={1440}
      x={960}
      y={540}
    />
  </Group>
);
