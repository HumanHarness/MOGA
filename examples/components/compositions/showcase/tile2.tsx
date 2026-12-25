import StatTile from '@moga/components/stat-tile.tsx';

export default () => (
  <Group id="root">
    <StatTile id="tile2" boxH={560} boxW={620} delay={0.65} duration={4} label="Frames exact" target={100} unit="%" x={1400} y={610} />
  </Group>
);
