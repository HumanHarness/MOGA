// <film-grain>: the texture of film laid over everything under it: fine grain that changes every frame of a film's
// own rate (24 a second by default, not the video's), a vignette that darkens the corners, and a faint flicker of the
// exposure. Place it over the whole frame, above the footage and the titles it should touch.
import { Shader, clamp, fadeOf, set, type Ctx } from './bg.ts';

type Props = {
  amount: number;
  size: number;
  rate: number;
  vignette: number;
  flicker: number;
  fade: number;
};

const FRAG = `
uniform float uAmount;
uniform float uSize;
uniform float uFrame;
uniform float uVignette;
uniform float uFlicker;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  // grain: two layers of noise at the grain's size, reseeded every film frame, so it boils rather than slides
  vec2 g = gl_FragCoord.xy / uSize;
  vec2 seed = vec2(fract(uFrame * 0.6180339) * 311.0, fract(uFrame * 0.7548776) * 173.0);
  float n = noise(g + seed) * 0.65 + hash(floor(gl_FragCoord.xy / max(1.0, uSize * 0.5)) + seed.yx) * 0.35 - 0.5;
  // the frame's exposure breathes a little, film frame to film frame
  float flick = (hash(vec2(uFrame, 3.7)) - 0.5) * uFlicker;
  float v = n * 2.0 * uAmount + flick * 0.5;
  // light specks and dark specks, each as a veil of white or black
  vec4 col = v > 0.0 ? vec4(vec3(v), v) : vec4(0.0, 0.0, 0.0, -v);
  // the vignette: black, growing toward the corners
  vec2 c = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float vig = smoothstep(0.35, 1.05, length(c)) * uVignette;
  col = col * (1.0 - vig) + vec4(0.0, 0.0, 0.0, vig);
  gl_FragColor = col;
}
`;

export default class FilmGrain extends HTMLElement {
  private sh?: Shader;

  renderAt(t: number, p: Props, ctx: Ctx) {
    this.sh ??= new Shader(this, FRAG);
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = H / 1080;
    // the grain changes at the film's rate, whatever the video's
    const frame = Math.floor(t * Math.max(1, p.rate || 24));
    this.sh.draw(W, H, 1, t, (k) => ({
      uAmount: clamp(p.amount) * 0.22,
      uSize: Math.max(0.5, (p.size || 1.6) * u) * k,
      uFrame: frame % 997,
      uVignette: clamp(p.vignette),
      uFlicker: clamp(p.flicker) * 0.12,
    }));
    set(this, 'opacity', fadeOf(t, ctx, p.fade).toFixed(3));
    set(this, 'pointerEvents', 'none');
  }
}
