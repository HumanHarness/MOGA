import { projectPoint, type Sample } from '../../core/tool-panel.ts';
import { LINE, type Wheel } from './wheel-scrub.ts';

export const HOME: Sample = { ms: 0, x: 0.5, y: 0.5 };
export const directions = { w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0] } as const;
export type Direction = keyof typeof directions;
export function cameraKey(p: Sample, k: Direction) {
  const [x, y] = directions[k];
  return projectPoint({ ...p, x: p.x + x / 24, y: p.y + y / 16 });
}
export function cameraWheel(p: Sample, e: Pick<Wheel, 'delta' | 'deltaMode'>, width: number, height: number) {
  const k = e.deltaMode === 'lines' ? LINE : 1;
  if (!(width > 0 && height > 0) || ![e.delta.x, e.delta.y].every(Number.isFinite)) return p;
  return projectPoint({ ...p, x: p.x + (e.delta.x * k) / width, y: p.y + (e.delta.y * k) / height });
}

// Exponential speed changes integrated over the elapsed time, independent of keyboard repeat.
export function steering() {
  const down = new Set<Direction>();
  let vx = 0,
    vy = 0;
  function clear() {
    down.clear();
    vx = vy = 0;
  }
  function advance(p: Sample, elapsed: number) {
    const dx = Number(down.has('d')) - Number(down.has('a')),
      dy = Number(down.has('s')) - Number(down.has('w'));
    const dt = Math.max(0, Math.min(0.08, elapsed / 1000));
    const speed = 0.32 / Math.max(1, Math.hypot(dx, dy));
    function axis(v: number, to: number) {
      const tau = to ? 0.11 : 0.085;
      const f = -Math.expm1(-dt / tau);
      const next = v + (to - v) * f;
      return { step: to * dt + (v - to) * tau * f, v: Math.abs(next) < 0.0005 ? 0 : next };
    }
    const x = axis(vx, dx * speed),
      y = axis(vy, dy * speed * 1.5);
    const next = projectPoint({ ...p, x: p.x + x.step, y: p.y + y.step });
    vx = next.x === 0 || next.x === 1 ? 0 : x.v;
    vy = next.y === 0 || next.y === 1 ? 0 : y.v;
    return next;
  }
  return { press: (k: Direction) => down.add(k), release: (k: Direction) => down.delete(k), advance, clear, active: () => !!(down.size || vx || vy) };
}
