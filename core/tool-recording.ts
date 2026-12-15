// FR6.3. A take follows playback, including stationary frames. The host owns the clock.
export type Sample = { ms: number; x: number; y: number };

export const MAX_RECORD_MS = 120_000;
export const MAX_RECORD_POINTS = 8192;

export function takeFrom(origin: Sample, limit: number) {
  const points: Sample[] = [{ ...origin, ms: 0 }];
  function sample(ms: number, p: Sample, last = false) {
    ms = Math.min(limit, Math.round(ms));
    const prev = points.at(-1)!;
    if (ms < prev.ms) return true;
    if (ms > prev.ms && (last || ms === limit || ms - prev.ms >= 15)) points.push({ ...p, ms });
    else if (last && ms > 0 && ms === prev.ms) points[points.length - 1] = { ...p, ms };
    return ms === limit;
  }
  return { points, sample };
}

// Sample a triangular kernel on a uniform clock so a burst of events has no extra weight.
// Keep the two ends exact. A sustained rest stays still, even in a long take.
export function smoothTake(points: Sample[]): Sample[] {
  const end = points.at(-1)!.ms;
  const n = Math.ceil(end / 16);
  const path = [points[0]!];
  let j = 1;
  for (let i = 1; i < n; i++) {
    const ms = Math.round((i * end) / n);
    while (points[j]!.ms < ms) j++;
    const a = points[j - 1]!,
      b = points[j]!,
      f = (ms - a.ms) / (b.ms - a.ms);
    path.push({ ms, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  path.push(points.at(-1)!);
  return path.map((p, i) => {
    const r = Math.min(4, i, n - i);
    if (!r) return p;
    let x = 0,
      y = 0;
    for (let k = -r; k <= r; k++) {
      const q = path[i + k]!,
        weight = r + 1 - Math.abs(k);
      x += (q.x - p.x) * weight;
      y += (q.y - p.y) * weight;
    }
    return { ms: p.ms, x: p.x + x / (r + 1) ** 2, y: p.y + y / (r + 1) ** 2 };
  });
}

// Drop a key only when linear playback stays close in EVERY output channel. Compare
// mapped poses, so a straight input that traces an arc keeps its curved path.
export function keyIndices(points: Sample[], poses: Record<string, number>[]) {
  const channels = Object.keys(poses[0]!).map((attr) => {
    const values = poses.map((p) => p[attr]!);
    const tolerance = Math.max(1e-7, (Math.max(...values) - Math.min(...values)) * 0.0005);
    return { values, tolerance };
  });
  const keep = [0];
  function visit(a: number, b: number, depth: number) {
    let peak = 1,
      split = -1;
    for (let i = a + 1; i < b; i++) {
      const f = (points[i]!.ms - points[a]!.ms) / (points[b]!.ms - points[a]!.ms);
      for (const { values, tolerance } of channels) {
        const d = Math.abs(values[i]! - (values[a]! + (values[b]! - values[a]!) * f)) / tolerance;
        if (d > peak) {
          peak = d;
          split = i;
        }
      }
    }
    if (split < 0) {
      keep.push(b);
      return;
    }
    if (depth >= 16) split = (a + b) >> 1;
    visit(a, split, depth + 1);
    visit(split, b, depth + 1);
  }
  visit(0, points.length - 1, 0);
  return keep;
}

// Look up a playback sample by time, including for paths clipped between two frame boundaries.
export function nearestPoint(path: Sample[], ms: number) {
  let a = 0,
    b = path.length - 1;
  while (b - a > 1) {
    const mid = (a + b) >> 1;
    if (path[mid]!.ms < ms) a = mid;
    else b = mid;
  }
  return ms - path[a]!.ms < path[b]!.ms - ms ? path[a]! : path[b]!;
}

// Map after resampling: interpolating output endpoints would lose a curve or turn a threshold into a fade.
export function framePoints(points: Sample[], start: number, fps: number) {
  const end = points.at(-1)!;
  const result = [points[0]!];
  let j = 1;
  const first = Math.floor(start * fps) + 1;
  const count = Math.ceil((end.ms / 1000) * fps);
  for (let i = 0; i < count; i++) {
    const ms = ((first + i) / fps - start) * 1000;
    if (ms <= 0.001 || ms >= end.ms - 0.001) continue;
    while (points[j]!.ms < ms) j++;
    const a = points[j - 1]!,
      b = points[j]!,
      f = (ms - a.ms) / (b.ms - a.ms);
    if (Math.abs(ms - a.ms) <= 0.5) result.push({ ...a, ms });
    else if (Math.abs(ms - b.ms) <= 0.5) result.push({ ...b, ms });
    else result.push({ ms, x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) });
  }
  result.push(end);
  return result;
}
