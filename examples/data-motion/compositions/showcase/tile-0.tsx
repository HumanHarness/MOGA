import CountUp from '@moga/data-motion/count-up.tsx';

export default () => (
  <Group id="root">
    <CountUp id="tile-0" duration={4.5} height={440} label="uptime this year" look="tile" suffix="%" target={98.6} width={500} x={400} y={540} />
  </Group>
);
