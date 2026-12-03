// <mesh-gradient>: a soft field of colour that flows slowly, as if lit from several sides at once. Four pools of the
// scheme's colours drift on their own slow orbits over the surface, and a gentle warp folds them into each other.
// A ground for titles, quotes and end cards; keyframe `energy` to make it swell under a beat.
import { Shader, clamp, colorOf, colorsOf, fadeOf, set, type Ctx } from './bg.ts';

type Props = {
  colors: string;
  tone: 'soft' | 'vivid';
  speed: number;
  warp: number;
  energy: number;
  fade: number;
};

const FRAG = `
uniform vec3 uBase;
uniform vec3 uC[4];
uniform float uSpeed;
uniform float uWarp;
uniform float uEnergy;
uniform float uCover;
uniform float uMaxL;
void main() {
  float aspect = uRes.x / uRes.y;
  vec2 p = gl_FragCoord.xy / uRes.y;
  float t = uT * uSpeed * 0.16;
  // a slow, smooth warp: long waves that fold the pools into each other
  vec2 w = p + uWarp * 0.12 * vec2(sin(p.y * 2.3 + t * 1.3) + 0.6 * sin(p.y * 4.1 - t), cos(p.x * 1.9 - t * 1.1) + 0.6 * cos(p.x * 3.7 + t * 0.8));
  w += uWarp * 0.12 * (vec2(noise(p * 1.1 + t * 0.5), noise(p * 1.1 + 7.3 - t * 0.5)) - 0.5);
  vec3 col = vec3(0.0);
  float sum = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    // each pool on its own orbit, at its own pace, so they pass each other
    vec2 c = vec2(0.5 * aspect, 0.5) + vec2(cos(t * (0.9 + 0.23 * fi) + fi * 1.7), sin(t * (0.7 + 0.19 * fi) + fi * 2.4)) * vec2(0.38 * aspect, 0.34);
    float d = length(w - c);
    float k = exp(-d * d * mix(4.5, 3.6, uEnergy));
    col += uC[i] * k;
    sum += k;
  }
  col = mix(uBase, col / max(sum, 1e-4), clamp(sum * uCover * mix(1.0, 1.2, uEnergy), 0.0, 1.0));
  // energy lifts it: richer colour, a touch brighter
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(l), col, 1.0 + 0.45 * uEnergy) * (1.0 + 0.05 * uEnergy), 0.0, 1.0);
  // in dark, no pool brighter than a dim glow, so light text over it always reads
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float cap = min(1.0, uMaxL / max(lum, 1e-4));
  col *= cap;
  // dimmed colour turns grey: give back the richness it lost
  float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(l2), col, 1.0 + 0.6 * (1.0 - cap)), 0.0, 1.0);
  // a fine dither, so the long gradients never band in an 8-bit video
  col += (hash(gl_FragCoord.xy + fract(uT * 7.0) * 91.0) - 0.5) / 128.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export default class MeshGradient extends HTMLElement {
  private sh?: Shader;

  renderAt(t: number, p: Props, ctx: Ctx) {
    this.sh ??= new Shader(this, FRAG);
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const fallback =
      p.tone === 'vivid'
        ? // in dark the accents are pale, so the deep containers carry it and one accent glows through
          ctx.theme === 'dark'
          ? ['primary-container', 'tertiary-container', 'primary', 'secondary-container']
          : ['primary', 'tertiary', 'secondary-container', 'primary-container']
        : ['primary-container', 'tertiary-container', 'secondary-container', 'surface-container-high'];
    const cs = colorsOf(ctx, p.colors, fallback);
    // four pools from however many colours were named: they repeat in order
    const pools = [0, 1, 2, 3].flatMap((i) => cs[i % cs.length]!);
    this.sh.draw(W, H, 0.5, t, {
      uBase: colorOf(ctx, 'surface'),
      'uC[0]': pools,
      uSpeed: Math.max(0, p.speed),
      uWarp: clamp(p.warp, 0, 2),
      uEnergy: clamp(p.energy),
      // vivid pools cover the surface; soft ones leave it showing between them
      uMaxL: ctx.theme === 'dark' ? 0.36 : 1,
      uCover: p.tone === 'vivid' && !p.colors ? 1.6 : 1.1,
    });
    set(this, 'opacity', fadeOf(t, ctx, p.fade).toFixed(3));
  }
}
