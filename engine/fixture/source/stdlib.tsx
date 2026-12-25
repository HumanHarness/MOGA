export default (
  // Standard library paths: each element builds a path from its parameters, cached by those values.
  <Composition id="stdlib" background="#f8f6fc" duration={3} fps={30} height={720} width={1280}>
    <Rect id="panel" fill="#e6e9fb" h={560} radius={40} stroke="#4d5d8f" strokeWidth={4} w={1120} x={640} y={360} />
    <Ellipse
      id="halo"
      h={270}
      stroke="#c98a2b"
      strokeWidth={6}
      trimEnd={(t) => ((t * 0.5) % 1) + 0.3}
      trimStart={(t) => (t * 0.5) % 1}
      w={270}
      x={300}
      y={300}
    />
    <Ellipse id="sun" fill="#f5c26b" h={220} scale={(t) => 1 + 0.06 * sin(t * PI * 2)} w={220} x={300} y={300} />
    <Polygon id="hex" fill="#b0bff4" radius={110} rotate={(t) => t * 30} sides={6} x={640} y={300} />
    <Star
      id="star"
      fill="#6b4f8a"
      inner={[
        { at: 0, value: 0.38 },
        { at: 1.5, value: 0.6, spring: { bounce: 0.4, duration: 0.8 } },
      ]}
      points={5}
      radius={120}
      x={980}
      y={300}
    />
    <Layer id="row" x={640} y={540}>
      <Star id="s1" fill="#4d5d8f" inner={0.4} points={4} radius={40} x={-300} />
      <Star
        id="s2"
        inner={0.5}
        points={6}
        radius={40}
        stroke="#4d5d8f"
        strokeWidth={6}
        trimEnd={[
          { at: 0, value: 0 },
          { at: 2, value: 1, ease: 'inOut' },
        ]}
        x={-100}
      />
      <Polygon id="tri" fill="#4d5d8f" radius={46} sides={3} x={100} />
      <Rect id="pill" fill="#4d5d8f" h={60} radius={30} w={160} x={300} />
      <Draw id="draw" in={[ref('s1'), ref('s2'), ref('tri'), ref('pill')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
