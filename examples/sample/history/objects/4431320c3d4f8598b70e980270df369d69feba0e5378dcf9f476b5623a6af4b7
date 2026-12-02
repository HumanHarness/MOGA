// <m3e-loading-indicator>: M3 Expressive's loader, a shape that morphs through seven shapes while it spins. `phase` is
// seconds on its own loop: keyframe it linearly with time. Each morph lands on a spring.
import { clamp, el, role, show, tokenCss } from './m3e.ts';
import { pointsPath, shapePoints } from './shapes.ts';

type Props = { phase: number; contained: boolean; size: number; color: string; shapes: string[] };

const SHAPES = ['soft-burst', 'cookie-9', 'pentagon', 'pill', 'sunny', 'cookie-4', 'oval'];
/** Seconds per morph, the morph's spring, and how far each morph and the time between turn it (degrees). */
const BEAT = 0.65;
const SPRING = { stiffness: 200, dampingRatio: 0.6 };
const SPIN = 50,
  TURN = 90;

/** A spring from 0 to 1 after t seconds (a damped harmonic oscillator). */
function spring(t: number) {
  if (t <= 0) return 0;
  const w = Math.sqrt(SPRING.stiffness),
    z = SPRING.dampingRatio;
  const wd = w * Math.sqrt(1 - z * z);
  const x = Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  return 1 - x;
}
/** Which beat it is on, and how many morphs have played (the current one's spring in the fraction). */
function at(phase: number) {
  const i = Math.floor(phase / BEAT);
  let pos = 0;
  for (let k = i; k >= 0; k--) {
    const s = phase - k * BEAT;
    if (s > 3) {
      pos += k + 1;
      break;
    }
    pos += spring(s);
  }
  return { i, pos };
}

export default class M3eLoadingIndicator extends HTMLElement {
  renderAt(_t: number, p: Props) {
    const shapes = p.shapes?.length >= 2 ? p.shapes : SHAPES;
    const phase = Math.max(0, p.phase);
    const { i, pos } = at(phase);
    const k = Math.floor(pos);
    const points = shapePoints(shapes[k % shapes.length]!, shapes[(k + 1) % shapes.length]!, clamp(pos - k));
    const turn = (140 * i + SPIN * ((phase - i * BEAT) / BEAT) + TURN * (pos - i)) % 360;
    const size = p.size,
      inner = p.contained ? size * 0.79 * 0.8 : size * 0.79;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    for (const [a, v] of Object.entries({ width: size, height: size, viewBox: `0 0 ${size} ${size}` })) svg.setAttribute(a, String(v));
    svg.style.position = 'absolute';
    svg.style.inset = '0';
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', pointsPath(points, inner, inner, turn));
    path.setAttribute('transform', `translate(${(size - inner) / 2} ${(size - inner) / 2})`);
    path.setAttribute('fill', p.contained ? role('on-primary-container') : tokenCss(p.color));
    svg.appendChild(path);
    show(
      this,
      el(
        'div',
        {
          role: 'progressbar',
          'aria-label': 'Loading',
          style: {
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            width: size,
            height: size,
            borderRadius: size / 2,
            background: p.contained ? role('primary-container') : 'transparent',
          },
        },
        svg,
      ),
    );
  }
}
