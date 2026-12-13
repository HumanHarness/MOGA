// A shader filter: a <Shader> with `in` takes its layer's picture as `uIn` and draws it again, here split into its red, green and blue, with scan lines; the motion blur of the layer is laid down after it.
export default (
  <Composition id="filter" width={960} height={540} fps={30} duration={2} background="#101018">
    <Layer id="sign" x={480} y={270}>
      <Rect id="plate" w={520} h={180} radius={36} fill="#6b4f8a" />
      <Text id="words" text="Through a shader" size={52} color="#ffffff" />
      <Draw id="sign-draw" in={[ref('plate'), ref('words')]} />
      <Shader
        id="split"
        in={ref('sign-draw')}
        uShift={(t) => 2 + t * 6}
        frag={`precision mediump float;
uniform sampler2D uIn;
uniform float uShift;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 d = vec2(uShift / uRes.x, 0.0);
  vec4 r = texture2D(uIn, uv + d);
  vec4 g = texture2D(uIn, uv);
  vec4 b = texture2D(uIn, uv - d);
  float a = max(max(r.a, g.a), b.a);
  float line = 0.8 + 0.2 * step(0.5, fract(gl_FragCoord.y / 4.0));
  gl_FragColor = vec4(r.r, g.g, b.b, a) * line;
}`}
      />
      <Output id="sign-out" in={ref('split')} />
    </Layer>
  </Composition>
);
