// What an export of a TSX composition needs to know to leave something out (issue #2786): whether the film has a
// background of its own, and the part of the frame one element is drawn in, which an export of it alone is cut to.
import fs from 'node:fs';
import path from 'node:path';
import { isClear } from '../core/ground.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import { valueOf } from '../core/tsx-values.ts';
import type { Crop } from './encode.ts';
import type { Range } from '../core/types.ts';
import { compileTsx, tsxBoxesAt, type TsxElement } from './tsx-compile.ts';

/** Whether a composition paints no background: none written, or `transparent`. */
export function noGround(dir: string, rel: string): boolean {
  const src = tsxReader().tree(fs.readFileSync(path.join(dir, rel), 'utf8')).root[0]?.attrs.background;
  if (src === undefined) return true;
  const v = valueOf(src);
  return v.kind === 'text' && isClear(v.text);
}

/** Frames whose boxes are read at once. */
const AT_ONCE = 300;

/** One element of a TSX composition as an export of it alone takes it: the id the engine draws it by, and where it is
 * drawn over the range as one box (`crop`). No box (the whole frame) for one that may paint outside its box (`spills`:
 * a shadow, a blur, a stroke, the copies of a `<Repeat>`, words), or that draws nothing with a size. `name` is its id or its path of ids (`v1/title`, as the timeline names a
 * track's clip). Throws when the composition has no such element, or several with its id. */
export async function alone(
  dir: string,
  rel: string,
  name: string,
  range: Pick<Range, 'fromFrame' | 'toFrame'>,
  lang?: string,
): Promise<{ solo: string; crop?: Crop }> {
  const { composition } = await compileTsx(dir, rel, undefined, lang);
  if (!composition) return { solo: name }; // the draw says why it does not compile
  // a shadow or a glow draws what it takes in once more: that copy is no element of its own
  const every = (els: TsxElement[]): TsxElement[] => els.flatMap((e) => (e.effectPass ? [] : [e, ...every(e.children ?? [])]));
  const all = every(composition.elements);
  // the compiler's id leaves out the track or group it is in and keeps the composition it is placed by: `v1/title` is
  // `title`, `intro/card/plate` is `intro/plate`
  const id = all.map((e) => e.id).reduce((a, b) => (named(name, b) && b.length > a.length ? b : a), '');
  const hits = all.filter((e) => id && e.id === id);
  const film = path.basename(rel, '.tsx');
  if (!hits.length) throw new Error(`element "${name}" not found in ${film}`);
  if (hits.length > 1) throw new Error(`${hits.length} elements of ${film} have the id "${id.split('/').at(-1)}": give the one to export an id of its own`);
  const el = hits[0]!;
  const crop = await boxOf(dir, rel, el, range, composition, lang);
  return crop ? { solo: id, crop } : { solo: id };
}

/** Whether a path of ids names the element the compiler calls `id`: the same last id, those before it in order. */
const named = (name: string, id: string) => {
  const ids = name.split('/');
  const parts = id.split('/');
  let k = 0;
  for (const x of ids) if (x === parts[k]) k++;
  return k === parts.length && ids.at(-1) === parts.at(-1);
};

async function boxOf(
  dir: string,
  rel: string,
  el: TsxElement,
  range: Pick<Range, 'fromFrame' | 'toFrame'>,
  film: { width: number; height: number; fps: number },
  lang?: string,
): Promise<Crop | undefined> {
  const box = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
  for (let from = range.fromFrame; from < range.toFrame; from += AT_ONCE) {
    const times = Array.from({ length: Math.min(AT_ONCE, range.toFrame - from) }, (_, k) => (from + k) / film.fps);
    const got = await tsxBoxesAt(dir, rel, times, lang);
    if (!('frames' in got)) return undefined;
    for (const b of got.frames.flat()) {
      if (b.id !== el.id && !b.within.includes(el.id)) continue;
      if (b.drawn && b.spills) return undefined;
      if (!b.visible) continue;
      for (const [x, y] of b.quad) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
    }
  }
  const [l, t, r, b] = [Math.max(0, box[0]), Math.max(0, box[1]), Math.min(film.width, box[2]), Math.min(film.height, box[3])];
  return r > l && b > t ? { x: l, y: t, w: r - l, h: b - t } : undefined;
}
