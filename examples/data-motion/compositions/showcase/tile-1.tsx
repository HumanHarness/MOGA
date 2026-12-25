import CountUp from '@moga/data-motion/count-up.tsx';

export default () => (
  <Group id="root">
    <CountUp
      id="tile-1"
      delay={0.35}
      duration={4.5}
      height={440}
      label="average rating"
      look="tile"
      roll={0}
      suffix="/5"
      target={4.8}
      width={500}
      x={960}
      y={540}
    />
  </Group>
);
