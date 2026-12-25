// The engine's own source format: what an agent writes, compiled by the engine itself (engine/format/src/format.rs).
import Cookie6 from '../../library/m3e/cookie-6.tsx';
import SoftBurst from '../../library/m3e/soft-burst.tsx';

export default (
  <Composition id="film" background="#f8f6fc" duration={4} fps={30} height={1080} width={1920}>
    <Rect
      id="card"
      fill="#b0bff4"
      h={640}
      opacity={[
        { at: 0, value: 0 },
        { at: 0.6, value: 1, ease: 'out' },
      ]}
      radius={36}
      scale={[
        { at: 0, value: 0.9 },
        { at: 0.9, value: 1, spring: { bounce: 0.25, duration: 0.7 } },
      ]}
      w={1280}
      x={960}
      y={540}
    />
    <Morph
      id="star"
      fill="#6b4f8a"
      progress={[
        { at: 0.4, value: 0 },
        { at: 1.6, value: 1, spring: { bounce: 0.35, duration: 0.9 } },
      ]}
      rotate={[
        { at: 0, value: -90 },
        { at: 2, value: 0, ease: 'out' },
      ]}
      x={520}
      y={540}
    >
      <Cookie6 id="cookie" size={220} />
      <SoftBurst id="burst" size={220} />
    </Morph>
    <Ellipse id="ring" h={300} scale={(t) => 1 + 0.04 * sin(t * PI * 2)} stroke="#4d5d8f" strokeWidth={10} w={300} x={520} y={540} />
    <Layer
      id="titles"
      opacity={[
        { at: 0.5, value: 0 },
        { at: 1.1, value: 1 },
      ]}
      x={1180}
      y={540}
    >
      <Text id="title" color="#1f2a4f" size={72} text="让每一帧都在 GPU 上画" y={-60} />
      <Text id="sub" color="#4d5d8f" size={36} text="No JSON between the source and the GPU" weight={500} y={40} />
      <Draw id="draw" in={[ref('title'), ref('sub')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
