// set_param fit: a run of one number's keyframes smoothed into fewer (core/fit-keys.ts), written as one change.
import { elementOf, mutateComposition } from './editing.ts';
import { MG } from '../project.ts';
import type { Doc, Value } from '../../core/types.ts';
import { canFitProp, elementParams, paramSegments, type Stop } from '../../core/params.ts';
import { fitStops } from '../../core/fit-keys.ts';
import { paramLayerOf } from '../../core/compiled-layers.ts';
import { keyedReader } from '../../core/sampler.ts';
import type { In, Operation } from '../operation.ts';

/** set_param's fit argument. */
export const FIT_INPUT = {
  type: 'object',
  description: "Smooth a run of a number's keyframes into fewer: count (or tolerance) of them kept, each curve a fitted speed curve",
  properties: {
    from: { type: 'number', minimum: 0, description: "The run's first keyframe (seconds from the element's start); default the first" },
    to: { type: 'number', minimum: 0, description: "The run's last keyframe; default the last" },
    count: { type: 'integer', minimum: 2, description: 'How many keyframes the run keeps, its first and last included (default 3)' },
    tolerance: { type: 'number', exclusiveMinimum: 0, description: "Instead of count: as few as keep within this much of the old motion (the value's unit)" },
    smooth: { type: 'boolean', description: 'false: the speed may change at a kept keyframe (a closer fit, a kink there). Default true' },
  },
};

/** Fits the named value's run and writes it: answers the composition, with fitted (keyframes kept in the run) and
 * missed_by (the most the new motion misses the old one by, on any frame of the run). */
export function fitParam(ctx: Parameters<Operation['run']>[0], i: In) {
  if (typeof i.name !== 'string') throw new Error('fit takes name: the value whose keyframes it smooths');
  const raw = ctx.project.get('compositions', i.composition) as Doc;
  const id = MG.elementNames(raw).get(i.element) ?? i.element;
  const c = ctx.project.compiled({ composition: i.composition });
  const l = paramLayerOf(c, id);
  if (!l) throw new Error(`element "${i.element}" not found (elements: ${MG.elementIds(raw).slice(0, 30).join(', ')})`);
  const tag = l.type === 'component' && typeof l.props.tag === 'string' ? l.props.tag : undefined;
  const fps = c.meta.fps;
  const own = elementOf(raw, id).anim ?? [];
  const { params } = elementParams(l, tag ? ctx.project.components()[tag] : undefined, fps, c.tokens, undefined, own);
  const p = params.find((x) => x.name === i.name);
  if (!p) throw new Error(`"${id}" has no value "${i.name}" (it has ${params.map((x) => x.name).join(', ') || 'none'})`);
  if (p.type !== 'number' || !canFitProp(p.prop)) throw new Error(`"${i.name}": only a number's continuous keyframes can be fitted`);
  const track = l.anim.filter((g) => g.prop === p.prop);
  const authored = own.filter((g) => g.prop === p.prop);
  if (track.length !== authored.length) throw new Error(`"${i.name}" has inherited or preset motion; fit its explicit keyframes separately`);
  const stops = 'stops' in p ? (p.stops as Stop[]) : [];
  const f = i.fit as { from?: number; to?: number; count?: number; tolerance?: number; smooth?: boolean };
  const indexAt = (t: number | undefined, dflt: number) => {
    if (t === undefined) return dflt;
    const k = stops.findIndex((s) => Math.round(s.t * fps) === Math.round(t * fps));
    if (k < 0) throw new Error(`"${i.name}" has no keyframe at ${t}s (its keyframes: ${stops.map((s) => s.t).join(', ')})`);
    return k;
  };
  const i0 = indexAt(f.from, 0),
    i1 = indexAt(f.to, stops.length - 1);
  if (i1 - i0 < 2) throw new Error(`fit takes a run of at least three keyframes ("${i.name}" has ${Math.max(0, i1 - i0 + 1)} there)`);
  const from = stops[i0]!.t;
  const to = stops[i1]!.t;
  const rest = l.props[p.prop] as Value;
  const reader = keyedReader(track, rest, c.tokens, c.meta.theme);
  const read = (t: number) => Number(reader(t));
  // The stop model cannot represent two values on the same frame. Do not turn an intentional cut into a move.
  for (const seg of track) {
    const spec = MG.easeSpec(seg, c.tokens);
    if (spec?.kind === 'curve' && /^steps\s*\(/.test(spec.name) && seg.at < to && seg.at + spec.d > from)
      throw new Error(`"${i.name}" uses a stepped ease at ${seg.at}s; fit a continuous run without steps`);
    if (seg.at <= from || seg.at > to) continue;
    const before = read(seg.at - 1e-8);
    const after = read(seg.at);
    if (!Number.isFinite(before) || !Number.isFinite(after) || Math.abs(after - before) > 1e-4 * Math.max(1, Math.abs(before), Math.abs(after)))
      throw new Error(`"${i.name}" jumps at ${seg.at}s; fit a continuous run on one side of the jump`);
  }
  const r = fitStops(stops, i0, i1, read, fps, { count: f.count, tolerance: f.tolerance, smooth: f.smooth });
  const kept = r.stops.slice(i0, i0 + r.kept.length);
  const fitted = paramSegments(p.prop, kept).map((s, k) => ({ ...s, at: kept[k]!.t, dur: kept[k + 1]!.t - kept[k]!.t }));
  const replaced = (at: number) => at >= from && at < to;
  const candidate = keyedReader([...track.filter((s) => !replaced(s.at)), ...fitted], rest, c.tokens, c.meta.theme);
  // Verify the error on the values drawn by the actual segments, including the exact frames at the boundaries.
  let missed = 0;
  for (let frame = Math.round(from * fps); frame <= Math.round(to * fps); frame++) {
    const t = frame / fps;
    missed = Math.max(missed, Math.abs(read(t) - Number(candidate(t))));
  }
  if (!Number.isFinite(missed) || (f.tolerance !== undefined && missed > f.tolerance))
    throw new Error(`Cannot fit "${i.name}" within tolerance; the track was not changed`);
  const doc = mutateComposition(ctx, i.composition, (d) => {
    const el = elementOf(d, id);
    let k = 0;
    el.anim = [...(el.anim ?? []).filter((g) => g.prop !== p.prop || !replaced(track[k++]!.at)), ...fitted];
  });
  return { ...doc, fitted: r.kept.length, missed_by: +missed.toPrecision(3) };
}
