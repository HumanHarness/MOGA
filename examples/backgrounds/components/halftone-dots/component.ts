// <halftone-dots>: printed-looking halftone, a screen of ink dots on a slant whose sizes follow a tone that moves:
// soft clouds drifting, a gradient rolling across, or rings from a point. Dark where the dots grow and touch, light where
// they shrink to specks, in one ink of the scheme. Keyframe `level` to flood it with ink or empty it.
import { Shader, clamp, colorOf, fadeOf, set, type Ctx } from './bg.ts';

type Props = {
  field: 'clouds' | 'gradient' | 'ripple';
  cell: number;
  angle: number;
  speed: number;
  level: number;
  ink: string;
  clear: number;
  fade: number;
};

const FRAG = `
uniform float uCell;
uniform float uAngle;
uniform float uSpeed;
uniform float uMode;
uniform float uLevel;
uniform vec3 uInk;
uniform float uClear;
// keep the middle clear for a title: marks shrink inside a wide ellipse round the centre (clear 0: none)
float clearAt(vec2 c) {
  vec2 q = (c / uRes - 0.5) * vec2(1.0, 2.2);
  return mix(1.0, smoothstep(0.12, 0.42, length(q)), uClear);
}
float tone(vec2 c) {
  vec2 q = c / uRes.y;
  float t = uT * uSpeed;
  float v;
  if (uMode < 0.5) v = smoothstep(0.25, 0.78, fbm(q * 2.2 + vec2(t * 0.12, t * 0.05)));
  else if (uMode < 1.5) v = clamp(q.x / (uRes.x / uRes.y) * 0.9 + 0.25 * sin(q.y * 3.0 + t * 0.8) - 0.1 + 0.15 * sin(t * 0.4), 0.0, 1.0);
  else v = 0.5 + 0.5 * sin(length(q - vec2(0.5 * uRes.x / uRes.y, 0.5)) * 12.0 - t * 1.6);
  return clamp(v + (uLevel - 0.5) * 0.8, 0.0, 1.0);
}
void main() {
  // the screen on a slant: rotate into the grid, find this cell, rotate its centre back
  mat2 r = mat2(cos(uAngle), -sin(uAngle), sin(uAngle), cos(uAngle));
  vec2 g = r * gl_FragCoord.xy;
  vec2 cell = floor(g / uCell);
  float a = 0.0;
  // the dot of this cell and its neighbours: a big dot reaches past its own cell, as real halftone does. A dot's
  // radius is at most 0.72 of a cell, so only the three neighbours on this pixel's side of the cell can reach it
  vec2 side = step(0.5, fract(g / uCell)) * 2.0 - 1.0;
  // the tone is smooth over many cells, so one sample here serves the four dots (an fbm per dot cost 4x)
  float tv = tone(gl_FragCoord.xy);
  for (int i = 0; i <= 1; i++) {
    for (int j = 0; j <= 1; j++) {
      vec2 cc = (cell + vec2(float(i), float(j)) * side + 0.5) * uCell;
      vec2 world = cc * r;
      float v = tv * clearAt(world);
      // area follows tone: the radius grows with its square root, reaching the corners at full tone
      float rad = sqrt(v) * uCell * 0.72;
      float d = length(g - cc);
      a = max(a, 1.0 - smoothstep(rad - 0.75, rad + 0.75, d));
    }
  }
  gl_FragColor = vec4(uInk * a, a);
}
`;

const MODE = { clouds: 0, gradient: 1, ripple: 2 } as const;

export default class HalftoneDots extends HTMLElement {
  private sh?: Shader;

  renderAt(t: number, p: Props, ctx: Ctx) {
    this.sh ??= new Shader(this, FRAG);
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = H / 1080;
    this.sh.draw(W, H, 1, t, (k) => ({
      uCell: Math.max(6, (p.cell || 22) * u) * k,
      uAngle: ((p.angle ?? 15) * Math.PI) / 180,
      uSpeed: Math.max(0, p.speed),
      uMode: MODE[p.field] ?? 0,
      uLevel: clamp(p.level),
      uClear: clamp(p.clear),
      uInk: colorOf(ctx, p.ink || 'primary'),
    }));
    set(this, 'opacity', fadeOf(t, ctx, p.fade).toFixed(3));
  }
}
