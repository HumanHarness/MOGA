// Scan lines: dark horizontal lines across the picture, as on a monitor. `spacing` is the distance between lines in
// pixels, `strength` how dark they are (0 none, 1 black), `roll` how fast they roll, in pixels a second.
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Scanlines from '<path to>/library/shaders/scanlines.tsx';
//   <Scanlines id="scanlines" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  spacing: { type: 'number', default: 4, min: 1, max: 200, group: 'Look' },
  strength: { type: 'number', default: 0.25, min: 0, max: 1, group: 'Look' },
  roll: { type: 'number', default: 0, group: 'Motion' },
};

export default () => (
  <Shader
    id="scanlines"
    uSpacing={spacing}
    uStrength={strength}
    uRoll={roll}
    frag={`uniform sampler2D uIn;
uniform float uSpacing;
uniform float uStrength;
uniform float uRoll;
void main() {
  vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes);
  float y = gl_FragCoord.y + uT * uRoll;
  float line = 0.5 + 0.5 * cos(6.2831853 * y / max(uSpacing, 1.0));
  gl_FragColor = c * (1.0 - clamp(uStrength, 0.0, 1.0) * line);
}
`}
  />
);
