// Standard library paths: each element builds a path from its parameters, cached by those values.
export default (
  <Composition id="stdlib" width={1280} height={720} fps={30} duration={3} background="#f8f6fc">
    <Rect id="panel" x={640} y={360} w={1120} h={560} radius={40} fill="#e6e9fb" stroke="#4d5d8f" strokeWidth={4} />
    <Ellipse
      id="halo"
      x={300}
      y={300}
      w={270}
      h={270}
      stroke="#c98a2b"
      strokeWidth={6}
      trimStart={(t) => (t * 0.5) % 1}
      trimEnd={(t) => ((t * 0.5) % 1) + 0.3}
    />
    <Ellipse id="sun" x={300} y={300} w={220} h={220} fill="#f5c26b" scale={(t) => 1 + 0.06 * sin(t * PI * 2)} />
    <Polygon id="hex" x={640} y={300} sides={6} radius={110} fill="#b0bff4" rotate={(t) => t * 30} />
    <Star
      id="star"
      x={980}
      y={300}
      points={5}
      radius={120}
      inner={[
        { at: 0, value: 0.38 },
        { at: 1.5, value: 0.6, spring: { bounce: 0.4, duration: 0.8 } },
      ]}
      fill="#6b4f8a"
    />
    <Group id="row" x={640} y={540}>
      <Star id="s1" x={-300} points={4} radius={40} inner={0.4} fill="#4d5d8f" />
      <Star
        id="s2"
        x={-100}
        points={6}
        radius={40}
        inner={0.5}
        stroke="#4d5d8f"
        strokeWidth={6}
        trimEnd={[
          { at: 0, value: 0 },
          { at: 2, value: 1, ease: 'inOut' },
        ]}
      />
      <Polygon id="tri" x={100} sides={3} radius={46} fill="#4d5d8f" />
      <Rect id="pill" x={300} w={160} h={60} radius={30} fill="#4d5d8f" />
    </Group>
  </Composition>
);
