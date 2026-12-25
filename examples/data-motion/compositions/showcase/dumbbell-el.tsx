import DumbbellChart from '@moga/data-motion/dumbbell-chart.tsx';

export default () => (
  <Group id="root">
    <DumbbellChart
      id="dumbbell-el"
      after="2025"
      before="2024"
      duration={5.5}
      height={780}
      peak={80}
      title="Videos a week, per team"
      width={1440}
      x={960}
      y={540}
    />
  </Group>
);
