// FR6.3. A channel transforms a normalized input. Only these data operators run on the input path.
import { bezier } from './core.ts';

export type Transform =
  | 'reverse'
  | 'smoothstep'
  | { power: number }
  | { threshold: number }
  | { curve: [number, number][] }
  | { bezier: [number, number, number, number] };

const unit = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;
function valid(step: unknown): step is Transform {
  if (step === 'reverse' || step === 'smoothstep') return true;
  if (!step || typeof step !== 'object' || Array.isArray(step) || Object.keys(step).length !== 1) return false;
  if ('power' in step) return typeof step.power === 'number' && step.power >= 0.05 && step.power <= 32;
  if ('threshold' in step) return unit(step.threshold);
  if ('bezier' in step) return Array.isArray(step.bezier) && step.bezier.length === 4 && step.bezier.every(unit);
  if (!('curve' in step)) return false;
  const points = step.curve;
  return (
    Array.isArray(points) &&
    points.length >= 2 &&
    points.length <= 32 &&
    points.every((p, i) => Array.isArray(p) && p.length === 2 && p.every(unit) && (!i || p[0] > points[i - 1][0])) &&
    points[0][0] === 0 &&
    points.at(-1)[0] === 1
  );
}

export function transforms(raw: unknown): Transform[] | null {
  if (raw === undefined) return [];
  const steps = Array.isArray(raw) ? raw : [raw];
  return steps.length > 0 && steps.length <= 8 && steps.every(valid) ? steps : null;
}

export function remap(u: number, steps: Transform[]) {
  for (const step of steps) {
    if (step === 'reverse') u = 1 - u;
    else if (step === 'smoothstep') u = u * u * (3 - 2 * u);
    else if ('power' in step) u = u ** step.power;
    else if ('threshold' in step) u = u >= step.threshold ? 1 : 0;
    else if ('bezier' in step) u = bezier(u, step.bezier);
    else {
      const points = step.curve;
      let i = 1;
      while (i < points.length - 1 && points[i]![0] < u) i++;
      const [x0, y0] = points[i - 1]!,
        [x1, y1] = points[i]!;
      u = u === x1 ? y1 : y0 + (y1 - y0) * ((u - x0) / (x1 - x0));
    }
    u = Math.max(0, Math.min(1, u));
  }
  return u;
}
