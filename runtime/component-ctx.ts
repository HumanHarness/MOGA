// Pieces of what a project component's renderAt gets as ctx and props (runtime.ts), kept pure here.
import { easeAt, easeSpec, mixValue, resolve } from '../core/core.ts';
import type { StageComponent, Tokens } from '../core/types.ts';
/** A project's own component as the converter hosts it: the element to create, and each prop's type and default. */
export type Own = { name: string; props: StageComponent['props']; defaults: Record<string, unknown> };

/** ctx's motion: eases and tweens as a keyframe takes them, and tokens, in the theme shown. */
export function motionCtx(tokens: Tokens, th: string) {
  // an ease is parsed once (a spring's settle time is worked out on the way), then only evaluated
  const specs = new Map<unknown, ReturnType<typeof easeSpec>>();
  const progress = (ease: unknown, s: number, dur?: number) => {
    const key = typeof ease === 'string' && dur === undefined ? ease : JSON.stringify([ease, dur]);
    if (!specs.has(key)) specs.set(key, easeSpec({ ease: ease as never, dur }, tokens));
    return easeAt(specs.get(key)!, s);
  };
  return {
    /** progress (0 → 1, past 1 where a spring swings) of a move s seconds in, on any ease a keyframe takes */
    ease: progress,
    /** a number or colour from a to b along an ease, s seconds into the move */
    tween: (a: unknown, b: unknown, ease: unknown, s: number, dur?: number) => mixValue(a as never, b as never, progress(ease, s, dur), tokens, th),
    /** a token's value in the theme shown: token('md.sys.color.primary'), token('{md.sys.shape.corner.large}') */
    token: (name: string) => resolve(name.startsWith('{') ? name : `{${name}}`, tokens, th),
  };
}

/** What a component draws from: every prop typed as its schema says ("0.5" from attrs is a number), defaults filled
 * in, token references as their values in the theme shown, no attributes. */
export function typedProps(mine: Own, p: Record<string, any>, tokens: Tokens, th: string): Record<string, unknown> {
  const props: Record<string, unknown> = { ...mine.defaults, ...p.attrs };
  for (const k in p) if (k.startsWith('attr:')) props[k.slice(5)] = p[k];
  for (const k in props) {
    let v = props[k];
    const type = mine.props[k]?.type;
    if (typeof v === 'string' && v.startsWith('{')) v = resolve(v, tokens, th) ?? v;
    props[k] = type === 'number' ? (typeof v === 'number' ? v : Number(v)) : type === 'boolean' ? v === true || v === 'true' : v;
  }
  return props;
}

/** A number in [0, 1) from the layer's seed and i: the same every frame, every render (ctx.random). */
export const seeded = (seed: number) => (i: number) => {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul((i | 0) + 0x632be5ab, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};

/** ctx.wait: a picture or font a component loads holds the frame until it settles (a failed load does not hang it). */
export const settled = (w: Promise<unknown>): Promise<void> =>
  w.then(
    () => {},
    () => {},
  );
