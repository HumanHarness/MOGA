// Where a change plays differently (FR1.9): an element's change listed in a review says what was touched, not when the
// film looks different. Both versions of its composition are sampled frame by frame on the one clock the compare tab
// plays them on, and each frame where the element shows on one side only, or shows otherwise on both, is a stretch to
// watch: added where only the new version shows it, removed where only the old one did, changed where both show it
// differently. A change that plays the same (a name, a note) has no stretch at all. The play bar draws them.
import type { Compiled, CompiledGroup, CompiledLayer } from '../core/types.ts';
import { placementKey } from '../core/placement.ts';
import { MG } from './project.ts';

export type PlayStatus = 'added' | 'removed' | 'changed';
/** A stretch of the shared clock (seconds, from inclusive, to exclusive) where the element plays differently. */
export type Play = { from: number; to: number; status: PlayStatus };

/** What one element is on screen at time t (seconds of its composition), as data: null where it is not shown. */
type Look = (t: number) => string | null;

const sig = (v: unknown) => JSON.stringify(v);
const shown = (l: { start: number; end: number }, t: number) => t >= l.start && t < l.end;

function layerLook(c: Compiled, l: CompiledLayer): Look {
  return (t) => (shown(l, t) ? sig(MG.layerProps(l, t - l.start, c)) : null);
}
/** A nested composition: its own ground, camera, how far its transitions in and out are, and the elements in it. */
function groupLook(c: Compiled, g: CompiledGroup): Look {
  return (t) => {
    const live = MG.groupsAt(c, t).find((x) => x.group.id === g.id);
    if (!live) return null;
    const cam = g.camera ? MG.layerProps(g.camera, t - g.start, c) : null;
    const layers = g.layers.filter((l) => shown(l, t)).map((l) => [l.id, MG.layerProps(l, t - l.start, c)]);
    const placement = g.transform ? placementKey(MG.layerProps(g.transform, live.lt, c), c.meta.width, c.meta.height) : [];
    return sig([g.background ?? null, live.pin, live.inType, live.pout, live.outType, cam, placement, layers]);
  };
}
/** The element's look in one compiled version, and the stretch it can show in (null: not in this version). */
function lookOf(c: Compiled | undefined, id: string): { look: Look; from: number; to: number } | null {
  if (!c) return null;
  const g = MG.groupOf(c, id);
  if (g) return { look: groupLook(c, g), from: g.start, to: g.end + (g.transition?.dur ?? 0) + 2 / c.meta.fps };
  const l = MG.layerOf(c, id);
  if (l) return { look: layerLook(c, l), from: l.start, to: l.end };
  return null;
}

/** Runs of frames where `status(f)` is not null, joined into stretches of seconds. */
function runs(first: number, last: number, fps: number, status: (f: number) => PlayStatus | null): Play[] {
  const out: Play[] = [];
  const r = (x: number) => +x.toFixed(3);
  for (let f = first; f < last; f++) {
    const s = status(f);
    if (!s) continue;
    const prev = out.at(-1);
    if (prev && prev.status === s && Math.abs(prev.to - r(f / fps)) < 1e-6) prev.to = r((f + 1) / fps);
    else out.push({ from: r(f / fps), to: r((f + 1) / fps), status: s });
  }
  return out;
}

/** Where element `id` plays differently between two compiled versions of its composition, both played from 0 at the
 * same time. Frames are the newer version's (the older one's when the element is gone). */
export function playsOf(before: Compiled | undefined, after: Compiled | undefined, id: string): Play[] {
  const b = lookOf(before, id),
    a = lookOf(after, id);
  if (!a && !b) return [];
  const fps = (a ? after : before)!.meta.fps;
  const from = Math.max(0, Math.floor(Math.min(a?.from ?? Infinity, b?.from ?? Infinity) * fps));
  const end = Math.max(a?.to ?? 0, b?.to ?? 0);
  const total = Math.max(after ? MG.duration(after) : 0, before ? MG.duration(before) : 0);
  const to = Math.ceil(Math.min(end, total) * fps);
  return runs(from, to, fps, (f) => {
    const t = f / fps;
    const x = b?.look(t) ?? null,
      y = a?.look(t) ?? null;
    if (x === y) return null;
    return x === null ? 'added' : y === null ? 'removed' : 'changed';
  });
}

/** A whole composition added, removed or changed in its own settings: the whole of it, in the version that has it. */
export function wholeOf(before: Compiled | undefined, after: Compiled | undefined, status: PlayStatus): Play[] {
  const c = status === 'removed' ? before : after;
  if (!c) return [];
  return [{ from: 0, to: +MG.duration(c).toFixed(3), status }];
}
