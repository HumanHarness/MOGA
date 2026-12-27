// used_in for a TSX composition: which others place it, themselves or in one of their parts (ops/tsx-files.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { CompositionUse } from '../../core/timeline-rpc.ts';
import { numberOf } from '../../core/tsx-time.ts';
import { fpsOf, timeOf, type TsxEl } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { partsFolder, tsxCompositions } from '../tsx-files.ts';
import { parseTsx } from '../tsx-parse.ts';
import { tsxElements, tsxWhere } from '../tsx-where.ts';
import { tsxTimelineRows } from './tsx-rows.ts';

export const IMPORT = /^\s*import\s+([\w$]+)\s+from\s+["']([^"']+)["']/;

/** The time on `el`'s own clock at which what it holds is at `t`: its time remap, or its offset and speed, taken back
 * (the first pass through `t`; between two keys, as if the time ran evenly). */
function clockBack(el: TsxEl, t: number, fps: number): number {
  const time = el.attrs.time === undefined ? null : valueOf(el.attrs.time, fps);
  if (time?.kind === 'keys') {
    const stops = time.stops.flatMap((s) => (typeof s.value === 'number' ? [{ at: s.at, value: s.value }] : [])).sort((x, y) => x.at - y.at);
    for (const [k, b] of stops.entries()) {
      const a = stops[k - 1];
      if (a && a.value !== b.value && t >= Math.min(a.value, b.value) && t <= Math.max(a.value, b.value))
        return a.at + ((t - a.value) / (b.value - a.value)) * (b.at - a.at);
    }
    // never shown: the key nearest it
    return stops.reduce((n, s) => (Math.abs(s.value - t) < Math.abs(n.value - t) ? s : n), stops[0] ?? { at: t, value: t }).at;
  }
  return Math.max(0, t - (numberOf(el, 'offset') ?? 0)) / (numberOf(el, 'speed') || 1);
}

/** An element that places a composition: it and what it is in, outermost first, when each starts in the next, what the
 * frames each is written in count in, and whether a part holds it. */
type Placing = { chain: TsxEl[]; starts: number[]; rates: number[]; inPart: boolean };

/** Every element of composition `f`, or of one of its parts, that places `rel`. */
function placings(dir: string, f: string, rel: string): Placing[] {
  const found: Placing[] = [];
  const read = (file: string, up: TsxEl[], began: number[], counted: number[], opened: string[], placed: number) => {
    const tree = parseTsx(fs.readFileSync(path.join(dir, file), 'utf8'));
    const fps = tree.root[0]?.tag === 'Composition' ? fpsOf(tree) : placed;
    const places = new Map(
      tree.tops.flatMap((t) => {
        const m = IMPORT.exec(t.src);
        return m ? [[m[1]!, path.posix.join(path.posix.dirname(file), m[2]!)] as const] : [];
      }),
    );
    const walk = (els: TsxEl[], above: TsxEl[], before: number[], rated: number[]) => {
      for (const e of els) {
        const chain = [...above, e];
        const starts = [...before, timeOf(e, 'start', fps) ?? 0];
        const rates = [...rated, fps];
        const src = places.get(e.tag);
        if (src === rel) found.push({ chain, starts, rates, inPart: file !== f });
        else if (src?.startsWith(`${partsFolder(f)}/`) && !opened.includes(src) && fs.existsSync(path.join(dir, src)))
          read(src, chain, starts, rates, [...opened, src], fps);
        walk(e.children, chain, starts, rates);
      }
    };
    walk(tree.root[0]?.children ?? [], up, began, counted);
  };
  read(f, [], [], [], [f], 30);
  return found;
}

/** `used_in` for a TSX composition: each element of another TSX composition that places it (an element whose tag is
 * the name the file imports it by), by its path as timeline_rows names it, with the element it is in and its start and
 * end on that composition's clock. One that a part of the composition places is named by its path through the part.
 * With `t`, `at` is when `t` of this one plays there, on a whole frame of its stretch. */
export async function tsxUsedIn(ctx: Context, rel: string, i: { t?: number } = {}): Promise<CompositionUse[]> {
  const dir = ctx.project.dir;
  const uses: CompositionUse[] = [];
  for (const f of tsxCompositions(dir)) {
    if (f === rel) continue;
    const placed = placings(dir, f, rel);
    if (!placed.length) continue;
    const { rows, fps, duration } = await tsxTimelineRows(ctx, f);
    const clips = new Map(rows.flatMap((r) => r.clips.map((c) => [c.element, c] as const)));
    // the rows stop at a part: what is in one is read from its file
    const w = placed.some((p) => p.inPart) ? tsxWhere(ctx.project, f.slice('compositions/'.length, -'.tsx'.length)) : null;
    const inside = new Map((w ? tsxElements(w) : []).map((e) => [e.ref, e]));
    for (const { chain, starts, rates, inPart } of placed) {
      const ids = chain.map((e) => e.id);
      const element = ids.join('/');
      // on a track the row is the clip's, which may hold it deeper
      const clip = (inPart && inside.get(element)) || ids.map((_, k) => clips.get(ids.slice(0, ids.length - k).join('/'))).find(Boolean);
      const [start, end] = [clip?.start ?? 0, clip?.end ?? duration];
      const use: CompositionUse = { composition: f, element, in: inPart ? ids.slice(0, -1).join('/') : (ids.at(-2) ?? ''), start, end };
      if (i.t !== undefined) {
        const at = chain.reduceRight((t, e, k) => clockBack(e, t, rates[k]!) + starts[k]!, i.t);
        use.at = Math.max(start, Math.min(Math.round(at * fps) / fps, Math.max(start, end - 1 / fps)));
      }
      uses.push(use);
    }
  }
  return uses;
}
