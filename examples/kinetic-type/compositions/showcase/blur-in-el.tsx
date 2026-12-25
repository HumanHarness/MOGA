import KineticLine from '@moga/kinetic-type/kinetic-line.tsx';

export default () => (
  <Group id="root">
    <KineticLine id="blur-in-el" duration={3.2} effect="blur-in" text="Into focus" x={960} y={540} />
  </Group>
);
