// <light-sweep>: soft beams of light lying across the surface on a slant, drifting slowly, the way light from a window
// moves across a wall. On each `sweep` beat a bright band passes across once, like light catching glass: a
// reveal for a title or a product placed over it.
import { Shader, beatAt, beatsOf, clamp, colorOf, fadeOf, set, type Ctx } from './bg.ts';

type Props = {
  angle: number;
  beams: number;
  speed: number;
  glow: number;
  sweep: string;
  ground: boolean;
  fade: number;
};

const FRAG = `
uniform vec3 uTop;
uniform vec3 uBottom;
uniform vec3 uLight;
uniform float uAngle;
uniform float uBeams;
uniform float uSpeed;
uniform float uGlow;
uniform float uSweep;
uniform float uGround;
uniform float uStrength;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * aspect, uv.y) - vec2(0.5 * aspect, 0.5);
  // across the beams (s) and along them (a): the light falls from the top, so it is strongest there
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  float s = dot(p, dir);
  float along = dot(p, vec2(-dir.y, dir.x));
  float reach = 0.55 + 0.45 * smoothstep(-0.9, 0.6, p.y);
  float t = uT * uSpeed * 0.05;
  float span = aspect * 0.5 + 0.5;
  float light = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    if (fi >= uBeams) break;
    // each beam at its own place and width, drifting its own way and back, never leaving the frame
    float centre = sin(fi * 2.399 + t * (1.0 + 0.6 * hash(vec2(fi, 1.0)))) * span * 0.8;
    float width = 0.10 + 0.16 * hash(vec2(fi, 2.0));
    // a soft core and a wide halo, its brightness breathing slowly along its length
    float d = (s - centre) / width;
    float k = exp(-d * d) * 0.7 + exp(-d * d * 0.15) * 0.3;
    k *= 0.75 + 0.25 * noise(vec2(along * 1.5 + t * 3.0, fi * 5.0));
    light += k * (0.6 + 0.4 * hash(vec2(fi, 3.0)));
  }
  light *= uGlow * reach;
  // the sweep: one bright band crossing from one side to the other, a sharp core in a soft sheen
  float sw = mix(-span - 0.3, span + 0.3, uSweep);
  float sd = s - sw;
  float sweep = (exp(-sd * sd / 0.0012) * 0.9 + exp(-sd * sd / 0.02) * 0.45) * step(0.001, uSweep) * step(uSweep, 0.999);
  float a = clamp(light * 0.85 + sweep, 0.0, 1.0) * uStrength;
  if (uGround > 0.5) {
    vec3 ground = mix(uBottom, uTop, uv.y);
    gl_FragColor = vec4(mix(ground, uLight, a) + (hash(gl_FragCoord.xy + fract(uT) * 50.0) - 0.5) / 160.0, 1.0);
  } else {
    gl_FragColor = vec4(uLight * a, a);
  }
}
`;

export default class LightSweep extends HTMLElement {
  private sh?: Shader;

  renderAt(t: number, p: Props, ctx: Ctx) {
    this.sh ??= new Shader(this, FRAG);
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const dark = ctx.theme === 'dark';
    this.sh.draw(W, H, 0.5, t, {
      // a ground that falls off toward the bottom, as a lit wall does
      uTop: colorOf(ctx, dark ? 'surface-container' : 'surface-container-low'),
      uBottom: colorOf(ctx, dark ? 'surface-container-lowest' : 'surface-container-high'),
      // the light: the pale primary on dark
      // light that reads on a pale ground is coloured: the primary itself, laid on at half strength
      uLight: colorOf(ctx, 'primary'),
      uStrength: dark ? 1 : 0.42,
      // the beams lie on the slant `angle` degrees from vertical
      uAngle: (-(p.angle ?? 20) * Math.PI) / 180,
      uBeams: Math.max(0, Math.min(6, Math.round(p.beams ?? 3))),
      uSpeed: Math.max(0, p.speed),
      uGlow: clamp(p.glow, 0, 2),
      // each beat: the band crosses in 1.2 s, slow at its ends, quick across the middle
      uSweep: beatAt(t, beatsOf(p.sweep), 1.2, ctx),
      uGround: p.ground === false ? 0 : 1,
    });
    set(this, 'opacity', fadeOf(t, ctx, p.fade).toFixed(3));
  }
}
