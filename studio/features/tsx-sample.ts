import { bezier, easeSpec, namedEase, spring } from '../../core/core.ts';
import { sampler, type Sampler } from '../../core/sampler.ts';
import { blendOutline, readOutline, writeOutline } from '../../core/pen-edit.ts';
import type { Stop } from '../../core/tsx-values.ts';
import type { Tokens } from '../../core/types.ts';
import type { Param, Stop as ParamStop } from '../../core/params.ts';

function progress(ease: Stop['ease'], u: number, tokens: () => Tokens) {
  if (!ease || ease === 'linear') return u;
  if (ease === 'smooth') return u * u * (3 - 2 * u);
  if (ease === 'hold') return 0;
  if (Array.isArray(ease)) return bezier(u, ease as [number, number, number, number]);
  const curve = namedEase(ease);
  if (curve) return curve(u);
  const spec = easeSpec({ ease, dur: 1 }, tokens());
  return spec?.kind === 'spring' ? spring(u * spec.settle, spec.k, spec.z) : NaN;
}

export function between(stops: Stop[], t: number, tokens: () => Tokens) {
  const i = stops.findIndex((s) => s.at >= t);
  const b = stops[i] ?? stops.at(-1)!;
  if (i <= 0 || b.at === t) return { a: b, b, u: 0 };
  const a = stops[i - 1]!;
  return { a, b, u: progress(b.ease, (t - a.at) / (b.at - a.at), tokens) };
}

function rgba(css: string) {
  if (css === 'transparent' || css === 'none') return [0, 0, 0, 0];
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(css)) {
    const hex = css.length <= 5 ? css.slice(1).replace(/./g, '$&$&') : css.slice(1);
    return [0, 2, 4, 6].map((i) => parseInt(hex.slice(i, i + 2) || 'ff', 16));
  }
  const rgb = /^rgba?\((.+)\)$/i.exec(css);
  if (!rgb) return null;
  const parts = rgb[1]!.trim().split(/[,\s/]+/);
  if (parts.length !== 3 && parts.length !== 4) return null;
  const channels = parts.map((s, i) => (s.endsWith('%') ? Number(s.slice(0, -1)) * 2.55 : Number(s) * (i === 3 ? 255 : 1)));
  channels[3] ??= 255;
  return channels.every(Number.isFinite) ? channels : null;
}

// Match the engine's premultiplied interpolation. Keep the original token at a stop.
export function mixPaint(left: string, right: string, u: number, resolve: (s: string) => string) {
  if (left === right || u <= 0) return left;
  if (u >= 1) return right;
  const a = rgba(resolve(left)),
    b = rgba(resolve(right));
  if (!a || !b) return null;
  const x = a[3]! * (1 - u),
    y = b[3]! * u,
    alpha = x + y;
  const channels = [0, 1, 2].map((i) => (a[i]! * x + b[i]! * y) / (alpha || 1));
  if (alpha < 255) channels.push(alpha);
  return (
    '#' +
    channels
      .map((n) =>
        Math.max(0, Math.min(255, Math.round(n)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

// TSX has linear segments by default. The legacy sampler defaults to a spring.
// Keep keyframe times in the caller's clock (layer time or composition time).
const sorted = new WeakMap<ParamStop[], ParamStop[]>();
const smooth = new WeakMap<ParamStop[], Sampler>();
export function tsxParamAt(
  x: Pick<Param, 'type' | 'prop' | 'value'> & { stops?: ParamStop[] },
  t: number,
  fps: number,
  tokens: () => Tokens,
  resolve: (s: string) => string,
): unknown {
  if (!x.stops?.length) return x.value;
  let stops = sorted.get(x.stops);
  if (!stops) {
    stops = [...x.stops].sort((a, b) => a.t - b.t);
    sorted.set(x.stops, stops);
  }
  const frame = Math.round(t * fps);
  let lo = 0,
    hi = stops.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (Math.round(stops[m]!.t * fps) < frame) lo = m + 1;
    else hi = m;
  }
  const b = stops[lo];
  if (!b) return stops.at(-1)!.v;
  if (!lo || Math.round(b.t * fps) === frame) return b.v;
  const a = stops[lo - 1]!;
  if (x.type !== 'number' && x.type !== 'color' && x.prop !== 'd') return a.v;
  // a smooth move leaves and arrives at a speed its neighbours set
  if (typeof a.v === 'number' && typeof b.v === 'number' && (b.ease === 'smooth' || b.ease === 'bezier')) {
    let whole = smooth.get(x.stops);
    if (!whole) smooth.set(x.stops, (whole = sampler(stops, tokens())));
    return whole.numberAt(frame / fps);
  }
  const u = progress(b.ease as Stop['ease'], (frame / fps - a.t) / (b.t - a.t), tokens);
  if (!Number.isFinite(u)) return undefined;
  if (!u || a.v === b.v) return a.v;
  if (typeof a.v === 'number' && typeof b.v === 'number') return a.v + (b.v - a.v) * u;
  if (typeof a.v !== 'string' || typeof b.v !== 'string') return undefined;
  if (x.type === 'color') return mixPaint(a.v, b.v, u, resolve) ?? undefined;
  const left = readOutline(a.v),
    right = readOutline(b.v);
  const contour = left && right && blendOutline(left, right, u);
  return contour ? writeOutline(contour) : undefined;
}
