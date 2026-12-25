import CountUp from '@moga/data-motion/count-up.tsx';

export default () => (
  <Group id="root">
    <CountUp
      id="tile-2"
      delay={0.5}
      duration={4.5}
      height={440}
      label="saved on edits"
      look="tile"
      prefix="$"
      suffix="M"
      target={2.4}
      width={500}
      x={1520}
      y={540}
    />
  </Group>
);
