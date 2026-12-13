// Halftone: the picture as a screen of round dots in its own colours, each as large as its cell is bright, as
// print makes it. `size` is the screen's spacing in pixels, `angle` its turn in degrees, `amount` how much of the
// picture is replaced (0 none, 1 dots only).
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Halftone from '<path to>/library/shaders/halftone.tsx';
//   <Halftone id="halftone" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  size: { type: 'number', default: 8, min: 2, max: 200, group: 'Look' },
  angle: { type: 'number', default: 45, group: 'Look' },
  amount: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Shader
    id="halftone"
    uSize={size}
    uAngle={angle}
    uAmount={amount}
    frag={`uniform sampler2D uIn;
uniform float uSize;
uniform float uAngle;
uniform float uAmount;
void main() {
  vec4 c0 = texture2D(uIn, gl_FragCoord.xy / uRes);
  float s = max(uSize, 2.0);
  float a = radians(uAngle);
  mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 p = turn * gl_FragCoord.xy;
  vec2 cell = (floor(p / s) + 0.5) * s;
  vec4 c = texture2D(uIn, (transpose(turn) * cell) / uRes);
  vec3 colour = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
  float value = max(max(colour.r, colour.g), colour.b);
  float radius = sqrt(value * c.a) * s * 0.70710678;
  float dot_ = 1.0 - smoothstep(radius - 0.75, radius + 0.75, length(p - cell));
  gl_FragColor = mix(c0, vec4(colour * dot_, dot_), clamp(uAmount, 0.0, 1.0));
}
`}
  />
);
