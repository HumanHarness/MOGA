// Duotone: the picture in two colours, `dark` where it is dark and `light` where it is light, as a brand's two
// colours bind footage together. `amount` mixes it with the picture's own colours (1 duotone only).
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Duotone from '<path to>/library/shaders/duotone.tsx';
//   <Duotone id="duotone" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  dark: { type: 'color', default: '#1b1464', group: 'Look' },
  light: { type: 'color', default: '#ffb000', group: 'Look' },
  amount: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Shader
    id="duotone"
    uDark={dark}
    uLight={light}
    uAmount={amount}
    frag={`uniform sampler2D uIn;
uniform vec3 uDark;
uniform vec3 uLight;
uniform float uAmount;
void main() {
  vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes);
  if (c.a <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec3 s = c.rgb / c.a;
  vec3 two = mix(uDark, uLight, dot(s, vec3(0.2126, 0.7152, 0.0722)));
  gl_FragColor = vec4(mix(s, two, clamp(uAmount, 0.0, 1.0)) * c.a, c.a);
}
`}
  />
);
