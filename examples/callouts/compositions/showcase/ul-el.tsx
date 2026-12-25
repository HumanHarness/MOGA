import MarkerText from '@moga/callouts/marker-text.tsx';

export default () => (
  <Group id="root">
    <MarkerText id="ul-el" duration={3.6} marks={['seconds']} style="underline" text="Renders finish in seconds, not hours" x={960} y={540} />
  </Group>
);
