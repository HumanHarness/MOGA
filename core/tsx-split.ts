// A layer and its nodes share a clock. Split the stretches that have an exact representation on both sides.
// A named curve, a spring or an interpolated colour needs its original endpoints to keep drawing the same motion.
import { earlier } from './tsx-retime.ts';
import { splitBezier } from './params.ts';
import { keyDomain } from './keyframe-domain.ts';
import { canonValue, type TsxEl } from './tsx-tree.ts';
import { atWritten, framesOf, literalKeys, sourceOf, valueOf, type Stop } from './tsx-values.ts';

type Halves = [Stop[], Stop[]];
const curveOf = (ease: Stop['ease']): Parameters<typeof splitBezier>[0] | undefined => {
  if (Array.isArray(ease)) return [ease[0]!, ease[1]!, ease[2]!, ease[3]!];
  if (ease === 'in' || ease === 'inCubic') return [1 / 3, 0, 2 / 3, 0];
  if (ease === 'out' || ease === 'outCubic') return [1 / 3, 1, 2 / 3, 1];
};

/** The keyframes before and after `cut`, each side drawing what the whole did there; the keyframe at the cut is in both.
 * A curve with no exact halves leaves both ends of its stretch on both sides. */
export function divide(stops: Stop[], cut: number, geometric: boolean): Halves {
  // Smooth tangents use neighbouring keys. A spring can keep moving after the last one.
  if (stops.some((s) => s.ease === 'smooth' || s.ease === 'bezier' || (typeof s.ease === 'string' && s.ease.includes('spring.')))) return [stops, stops];
  // Subtracting two frame times can put an exact key a few ulps either side of the playhead.
  const i = stops.findIndex((s) => s.at >= cut - 1e-9);
  if (i < 0) return [stops, [{ at: cut, value: stops.at(-1)!.value }]];
  const b = stops[i]!;
  if (Math.abs(b.at - cut) < 1e-9) return [stops.slice(0, i + 1), [{ ...b, at: cut }, ...stops.slice(i + 1)]];
  if (i === 0) return [[{ at: cut, value: b.value }], stops];
  const a = stops[i - 1]!;
  const keepEnds = (): Halves => [stops.slice(0, i + 1), stops.slice(i - 1)];
  let value = a.value,
    left = b.ease,
    right = b.ease;
  if (b.ease !== 'hold') {
    if (typeof a.value !== 'number' || typeof b.value !== 'number') return keepEnds();
    const u = (cut - a.at) / (b.at - a.at);
    const curve = curveOf(b.ease);
    let p = u;
    if (curve) {
      const split = splitBezier(curve, u);
      // An overshoot returning exactly to an endpoint cannot be normalised over a zero change.
      if (Math.abs(split.p) < 1e-9 || Math.abs(1 - split.p) < 1e-9) return keepEnds();
      ({ p, left, right } = split);
    } else if (b.ease !== undefined && b.ease !== 'linear') return keepEnds();
    value = geometric && a.value > 0 && b.value > 0 ? a.value * (b.value / a.value) ** p : a.value + (b.value - a.value) * p;
  }
  return [
    [...stops.slice(0, i), { at: cut, value, ease: left }],
    [{ at: cut, value }, { ...b, ease: right }, ...stops.slice(i + 1)],
  ];
}

export function shiftSource(attrs: Record<string, string>, id: string, name: string, src: string, cut: number, fps: number) {
  // Vector paths, custom handles and springs must keep their control points. Only translate their clock.
  const keys = literalKeys(src, fps);
  const frames = framesOf(src, fps);
  if (keys) attrs[name] = '{' + JSON.stringify(keys.map((k) => ({ ...k, at: atWritten(+(k.at - cut).toFixed(12), frames) }))) + '}';
  else if (src.includes('=>') || /\bkeys\s*:/.test(src)) {
    // Move reads of the layer's clock, leaving arrow parameters, repeat indices and strings alone.
    const next = earlier(src, cut, true, fps);
    if ('why' in next) return { why: `cannot split ${id}.${name}: ${next.why}` };
    attrs[name] = next.src;
  }
}

export function splitMotion(el: TsxEl, cut: number, nodes: boolean, fps: number): [TsxEl, TsxEl] | { why: string } {
  const first = { ...el, attrs: { ...el.attrs } },
    second = { ...el, attrs: { ...el.attrs } };
  for (const [name, src] of Object.entries(el.attrs)) {
    const v = valueOf(src, fps);
    if (v.kind !== 'keys') {
      if (v.kind === 'source') {
        const error = shiftSource(second.attrs, el.id, name, src, cut, fps);
        if (error) return error;
      }
      continue;
    }
    if (!keyDomain(el.tag, name).shiftsWithClock) continue;
    const [before, after] = divide(v.stops, cut, el.tag === 'Camera' && name === 'zoom');
    const write = (stops: Stop[]) => canonValue(sourceOf({ ...v, stops }));
    first.attrs[name] = write(before);
    second.attrs[name] = write(after.map((s) => ({ ...s, at: +(s.at - cut).toFixed(12) })));
  }
  if (nodes) {
    first.children = [];
    second.children = [];
    for (const child of el.children) {
      const parts = splitMotion(child, cut, true, fps);
      if ('why' in parts) return parts;
      first.children.push(parts[0]);
      second.children.push(parts[1]);
    }
  }
  return [first, second];
}
