// A displacement: <Displace> moves its layer's picture by a map, another node of the layer that Draw does not list (here a shader's waves): the map's red moves it across, its green down, mid grey not at all.
export default (
  <Composition id="displace" width={960} height={540} fps={30} duration={2} background="#f8f6fc">
    <Layer id="sign" x={480} y={270}>
      <Shader
        id="waves"
        w={640}
        h={260}
        frag={`precision mediump float;
void main() {
  vec2 p = gl_FragCoord.xy;
  float r = 0.5 + 0.5 * sin(p.y * 0.09 + uT * 5.0);
  float g = 0.5 + 0.5 * sin(p.x * 0.05 - uT * 3.0);
  gl_FragColor = vec4(r, g, 0.5, 1.0);
}`}
      />
      <Rect id="plate" w={520} h={180} radius={36} fill="#6b4f8a" />
      <Text id="words" text="Moved by a map" size={52} color="#ffffff" />
      <Draw id="sign-draw" in={[ref('plate'), ref('words')]} />
      <Displace id="wobble" in={ref('sign-draw')} map={ref('waves')} x={(t) => 2 + t * 6} y={6} />
      <Output id="sign-out" in={ref('wobble')} />
    </Layer>
  </Composition>
);
