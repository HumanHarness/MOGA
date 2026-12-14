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
