// A CRT screen: the picture bent onto a curved glass, with scan lines and the red, green and blue stripes of an
// aperture grille. `curve` is how much it bulges (0 flat), `scanlines` and `grille` how strong each is (0 none).
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import CRT from '<path to>/library/shaders/crt.tsx';
//   <CRT id="crt" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  curve: { type: 'number', default: 0.2, min: 0, max: 1, group: 'Look' },
  scanlines: { type: 'number', default: 0.3, min: 0, max: 1, group: 'Look' },
  grille: { type: 'number', default: 0.2, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Shader
    id="crt"
    uCurve={curve}
    uScanlines={scanlines}
    uGrille={grille}
    frag={`uniform sampler2D uIn;
uniform float uCurve;
uniform float uScanlines;
uniform float uGrille;
void main() {
  vec2 cc = gl_FragCoord.xy / uRes - 0.5;
  vec2 q = 0.5 + cc * (1.0 + clamp(uCurve, 0.0, 1.0) * 0.6 * dot(cc, cc));
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec4 c = texture2D(uIn, q);
  float line = 1.0 - clamp(uScanlines, 0.0, 1.0) * (0.5 + 0.5 * cos(6.2831853 * gl_FragCoord.y / 3.0));
  float k = mod(floor(gl_FragCoord.x), 3.0);
  float m = clamp(uGrille, 0.0, 1.0);
  vec3 stripe = vec3(1.0 - m);
  if (k < 0.5) {
    stripe.r = 1.0;
  } else if (k < 1.5) {
    stripe.g = 1.0;
  } else {
    stripe.b = 1.0;
  }
  // the grille takes two thirds of the light away where it is full; given back so the picture keeps its brightness
  vec3 rgb = c.rgb * stripe * line * (1.0 + m * 0.6);
  gl_FragColor = vec4(min(rgb, vec3(c.a)), c.a);
}
`}
  />
);
