import KineticLine from '@moga/kinetic-type/kinetic-line.tsx';

export default () => (
  <Group id="root">
    <KineticLine id="flip-el" duration={3.2} effect="flip" text="Flip the board" x={960} y={540} />
  </Group>
);
