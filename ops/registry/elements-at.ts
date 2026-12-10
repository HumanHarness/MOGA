import type { FromSchema } from 'json-schema-to-ts';
import type { elementsAtInput, VisibleFrame, VisibleStretch } from '../../core/timeline-rpc.ts';
import type { Context } from '../context.ts';
import { MG } from '../project.ts';
import { Library } from '../library.ts';
import { layersAt, overStretch } from '../verify.ts';
import { needTarget, target, toFrame } from './inputs.ts';
import { nearIn } from './place.ts';

export async function elementsAt(ctx: Context, i: FromSchema<typeof elementsAtInput>): Promise<VisibleFrame | VisibleFrame[] | VisibleStretch> {
  needTarget(i);
  const c = ctx.project.compiled(target(i));
  const examples = new Library(ctx.project).examples(i.composition ? { composition: i.composition } : { asset: i.asset });
  // the renderer says layer and group; the answer says element and the composition it is in
  const judged = <L extends { layer: string; group?: string }>({ layer: element, group, ...l }: L) => {
    const asset = MG.layerOf(c, element)?.use ?? null;
    const name = MG.layerOf(c, element)?.name;
    const on = examples.filter((e) => e.layers?.includes(element) || e.layer === element || (asset && e.track === asset));
    return {
      element,
      ...(name !== undefined ? { name } : {}),
      ...(group ? { in: group } : {}),
      ...l,
      asset,
      good: on.filter((e) => e.verdict === 'good').map((e) => e.id),
      bad: on.filter((e) => e.verdict === 'bad').map((e) => e.id),
    };
  };
  const last = Math.max(0, c.frames - 1);
  const clamp = (f: number) => Math.min(last, Math.max(0, f));
  if (i.to !== undefined) {
    if (i.near) throw new Error('near is about one frame: give t without to');
    if (Array.isArray(i.t)) throw new Error('with to, t is one time: the start of the stretch');
    const [a, b] = [clamp(toFrame(ctx, i, i.t)), clamp(toFrame(ctx, i, i.to))].sort((x, y) => x - y);
    // every frame of a short stretch, at most 48 through a long one
    const step = Math.max(1, Math.ceil((b - a) / 48));
    const frames: number[] = [];
    for (let f = a; f <= b; f += step) frames.push(f);
    if (frames.at(-1) !== b) frames.push(b);
    const seen = await layersAt(
      ctx.renderer,
      target(i),
      frames.map((f) => f / c.meta.fps),
      i.region,
    );
    return {
      from: +(a / c.meta.fps).toFixed(3),
      to: +(b / c.meta.fps).toFixed(3),
      compositions: [...new Set(seen.flatMap((s) => s.groups))],
      elements: overStretch(frames, c.meta.fps, seen).map(judged),
    } satisfies VisibleStretch;
  }
  const frames = (Array.isArray(i.t) ? i.t : [i.t]).map((t: number | string) => clamp(toFrame(ctx, i, t)));
  const seen = await layersAt(
    ctx.renderer,
    target(i),
    frames.map((f) => f / c.meta.fps),
    i.region,
  );
  const one = (f: number, r: (typeof seen)[number]) =>
    ({
      t: +(f / c.meta.fps).toFixed(3),
      frame: f,
      compositions: r.groups,
      elements: i.near ? nearIn(r.layers, i.near, c.meta, i.max).map(({ l, gap }) => ({ ...judged(l), gap })) : r.layers.map(judged),
    }) satisfies VisibleFrame;
  return Array.isArray(i.t) ? frames.map((f, k) => one(f, seen[k])) : one(frames[0], seen[0]);
}
