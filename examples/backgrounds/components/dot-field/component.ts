// <dot-field>: a grid of dots that breathes. A slow wave runs through it (out from a point, across on a slant, or as
// drifting clouds) and the dots it passes swell and take the primary colour, then ease back to small quiet points.
// A ground with a pulse under a talking head, a title or a product; list `pulse` beats to send a bright ring out on each.
import { Shader, beatAt, beatsOf, clamp, colorOf, fadeOf, set, type Ctx } from './bg.ts';

type Props = {
  wave: 'ripple' | 'diagonal' | 'clouds';
  spacing: number;
  speed: number;
  x: number;
  y: number;
  pulse: string;
  clear: number;
  fade: number;
};

const FRAG = `
uniform float uCell;
uniform float uSpeed;
uniform float uMode;
uniform vec2 uOrigin;
uniform float uPulse;
uniform vec3 uQuiet;
uniform vec3 uLit;
uniform float uClear;
// keep the middle clear for a title: marks shrink inside a wide ellipse round the centre (clear 0: none)
float clearAt(vec2 c) {
  vec2 q = (c / uRes - 0.5) * vec2(1.0, 2.2);
  return mix(1.0, smoothstep(0.12, 0.42, length(q)), uClear);
}
float wave(vec2 c) {
  float t = uT * uSpeed;
  float v;
  if (uMode < 0.5) {
    // rings out from the origin
    float d = length(c - uOrigin) / uRes.y;
    v = 0.5 + 0.5 * sin(d * 14.0 - t * 2.2);
    v *= 1.0 - smoothstep(0.2, 1.4, d) * 0.5;
  } else if (uMode < 1.5) {
    float d = dot(c / uRes.y, normalize(vec2(1.0, 0.55)));
    v = 0.5 + 0.5 * sin(d * 9.0 - t * 1.8);
  } else {
    v = smoothstep(0.35, 0.75, fbm(c / uRes.y * 2.6 + vec2(t * 0.18, -t * 0.11)));
  }
  // a pulse: one ring that runs out from the origin, fading as it goes
  float pd = length(c - uOrigin) / uRes.y;
  float front = uPulse * 1.6;
  v = max(v, exp(-pow((pd - front) * 9.0, 2.0)) * (1.0 - uPulse * 0.6) * step(0.001, uPulse));
  return clamp(v, 0.0, 1.0);
}
void main() {
  vec2 cell = floor(gl_FragCoord.xy / uCell);
  vec2 c = (cell + 0.5) * uCell;
  float v = wave(c) * clearAt(c);
  float e = v * v;
  float r = uCell * mix(0.07, 0.27, e);
  float d = length(gl_FragCoord.xy - c);
  float a = 1.0 - smoothstep(r - 0.75, r + 0.75, d);
  vec3 col = mix(uQuiet, uLit, e);
  float alpha = a * mix(0.45, 1.0, e);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

const MODE = { ripple: 0, diagonal: 1, clouds: 2 } as const;

export default class DotField extends HTMLElement {
  private sh?: Shader;

  renderAt(t: number, p: Props, ctx: Ctx) {
    this.sh ??= new Shader(this, FRAG);
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = H / 1080;
    this.sh.draw(W, H, 1, t, (k) => ({
      uCell: Math.max(8, (p.spacing || 36) * u) * k,
      uSpeed: Math.max(0, p.speed),
      uMode: MODE[p.wave] ?? 0,
      // the origin in the box's pixels, from the top left (WebGL counts from the bottom)
      uOrigin: [clamp(p.x) * W * k, (1 - clamp(p.y)) * H * k],
      // each beat: a ring runs out over 2.2 s, fast at first, easing as it spreads
      uPulse: beatAt(t, beatsOf(p.pulse), 2.2, ctx, 'out(2)'),
      uClear: clamp(p.clear),
      uQuiet: colorOf(ctx, 'outline-variant'),
      uLit: colorOf(ctx, 'primary'),
    }));
    set(this, 'opacity', fadeOf(t, ctx, p.fade).toFixed(3));
  }
}
