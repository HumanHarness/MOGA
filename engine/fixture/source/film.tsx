// The engine's own source format: what an agent writes, compiled by the engine itself (engine/format/src/format.rs).
import Cookie6 from '../../library/m3e/cookie-6.tsx';
import SoftBurst from '../../library/m3e/soft-burst.tsx';

export default (
  <Composition id="film" width={1920} height={1080} fps={30} duration={4} background="#f8f6fc">
    <Rect
      id="card"
      x={960}
      y={540}
      w={1280}
      h={640}
      radius={36}
      fill="#b0bff4"
      opacity={[
        { at: 0, value: 0 },
        { at: 0.6, value: 1, ease: 'out' },
      ]}
      scale={[
        { at: 0, value: 0.9 },
        { at: 0.9, value: 1, spring: { bounce: 0.25, duration: 0.7 } },
      ]}
    />
    <Morph
      id="star"
      x={520}
      y={540}
      fill="#6b4f8a"
      progress={[
        { at: 0.4, value: 0 },
        { at: 1.6, value: 1, spring: { bounce: 0.35, duration: 0.9 } },
      ]}
      rotate={[
        { at: 0, value: -90 },
        { at: 2, value: 0, ease: 'out' },
      ]}
    >
      <Cookie6 id="cookie" size={220} />
      <SoftBurst id="burst" size={220} />
    </Morph>
    <Ellipse id="ring" x={520} y={540} w={300} h={300} scale={(t) => 1 + 0.04 * sin(t * PI * 2)} stroke="#4d5d8f" strokeWidth={10} />
    <Group
      id="titles"
      x={1180}
      y={540}
      opacity={[
        { at: 0.5, value: 0 },
        { at: 1.1, value: 1 },
      ]}
    >
      <Text id="title" text="让每一帧都在 GPU 上画" y={-60} size={72} color="#1f2a4f" />
      <Text id="sub" text="No JSON between the source and the GPU" y={40} size={36} weight={500} color="#4d5d8f" />
    </Group>
  </Composition>
);
