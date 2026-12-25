import MeshGradient from '@moga/backgrounds/mesh-gradient.tsx';
import FilmGrain from '@moga/backgrounds/film-grain.tsx';

export default () => (
  <Group id="root">
    <MeshGradient id="film-mesh" duration={4.6} flow={2.5} x={960} y={540} />
    <Text
      id="film-t"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={4.6}
      opacity={[
        { at: 0.5, value: 0 },
        { at: 1, value: 1, ease: 'out(2)' },
      ]}
      size={112}
      split="words"
      stagger={0.0333}
      text="Shot on film"
      weight={700}
      x={960}
      y={[
        { at: 0.5, value: 600 },
        { at: 1.2, value: 540, ease: 'out(3)' },
      ]}
    />
    <FilmGrain id="film-grain" amount={0.7} duration={4.6} size={2} vignette={0.5} x={960} y={540} />
  </Group>
);
