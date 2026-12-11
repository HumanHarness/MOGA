// A point set drawn from one shared path: 3,520 stars, one flattening, each copy reading its index as `i`.
export default (
  <Composition id="field" width={1920} height={1080} fps={30} duration={4} background="#11142a">
    <Repeat id="field" x={960} y={540} count={3520} columns={80} gap={24}>
      <Star
        id="spark"
        points={5}
        radius={9}
        inner={0.45}
        fill="#f5c26b"
        rotate={(t, i) => i * 7 + t * 120}
        y={(t, i) => 6 * sin(t * 3 + i * 0.11)}
        opacity={(t, i) => 0.25 + 0.75 * abs(sin(t * 2 + rand(i) * 6.28))}
      />
    </Repeat>
    <Text id="label" text="3,520 copies, one path" x={960} y={1010} size={40} color="#e6e9fb" />
  </Composition>
);
