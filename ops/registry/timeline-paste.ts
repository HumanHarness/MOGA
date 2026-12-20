// Copies of elements on the timeline (docs/decisions/timeline.md §5): a duplicate (⌘D), and a copy pasted at the
// playhead, also into another composition (⌘C, ⌘V). Part of the operation registry (DP6); inputs in
// core/timeline-edit-rpc.ts.
import { mutateComposition } from './editing.ts';
import { MG } from '../project.ts';
import * as history from '../history.ts';
import type { Context } from '../context.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { isTrackComposition, trackIssues, onLockedTrack, trackLocked } from '../../core/tracks.ts';
import { checkBase, find, overwriteUnder, partId, placeAll, timeOf, type Placed } from './timeline-edit.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import type { Doc, Layer, Time } from '../../core/types.ts';
import { coded } from '../../core/error-code.ts';

/** Every id in a list of elements, nested ones too. */
const idsIn = (list: Layer[], out = new Set<string>()): Set<string> => {
  for (const l of list) {
    out.add(l.id);
    if (l.elements) idsIn(l.elements, out);
  }
  return out;
};

/** A copy of an element, its nested elements too, each keeping its id where the target has none such, else a new one
 * (partId, so shot-a gives shot-a-2). */
function copyOf(el: Layer, taken: Set<string>): Layer {
  const c = structuredClone(el);
  const renew = (l: Layer) => {
    const id = taken.has(l.id) ? partId(l.id, taken)[0] : l.id;
    taken.add(id);
    l.id = id;
    for (const k of l.elements ?? []) renew(k);
  };
  renew(c);
  return c;
}

/** An element of a track composition that lands on another of its track goes up to the nearest unlocked track free
 * over its time, else onto a new track on top (paste_elements free, add_elements). Answers the new track, if any. */
export function liftFree(d: Doc, el: Layer, fps: number, bpm: number | undefined, length: number): string | undefined {
  const list = d.elements ?? [];
  const trackList = d.tracks ?? [];
  const p = placeAll(d, fps, bpm, length).get(el.id)!;
  const clear = (track: string) =>
    [...placeAll(d, fps, bpm, length).values()].every((x) => x.list !== list || x.el.id === el.id || x.el.track !== track || x.to <= p.from || x.from >= p.to);
  if (clear(el.track!)) return;
  const up = trackList.slice(trackList.findIndex((t) => t.id === el.track) + 1).find((t) => !t.locked && clear(t.id));
  if (up) {
    el.track = up.id;
    return;
  }
  const ids = new Set(trackList.map((t) => t.id));
  let k = trackList.length + 1;
  while (ids.has(`v${k}`)) k++;
  trackList.push({ id: `v${k}` });
  d.tracks = trackList;
  el.track = `v${k}`;
  return el.track;
}

/** Resolves a history version reference (a commit id, or `<commitId>^` for its parent). */
export function resolveVersion(ctx: Context, version: string): string {
  if (version.endsWith('^')) {
    const id = version.slice(0, -1);
    const c = history.get(ctx.project, id);
    if (!c.parent) throw new Error(`commit "${id}" has no parent`);
    return c.parent;
  }
  return history.get(ctx.project, version).id;
}

export const TIMELINE_PASTE_OPERATIONS: Operation[] = [
  rpcOperation('paste_elements', {
    fr: 'FR1',
    description:
      'Copy elements into a composition (the same one, as a duplicate, or another: from), as ⌘D and ⌘C ⌘V on the timeline do: new elements with new ids, their keyframes with them, keeping their times to each other, the earliest at at (seconds; default where the last of them ends). Media, assets and nested compositions they use are referenced, never copied. Track compositions: each goes on its own track (or track); one that lands on another element of its track is refused, unless free moves it up to the nearest track free for it (a new track on top when none is), as the Studio pastes, or overwrite takes out what it covers. base: the version it was worked out on. Answers each copy and what overwrite changed.',
    mutates: true,
    run(ctx, i) {
      if (i.insert) throw new Error('insert is for a TSX track composition: this one is in JSON (overwrite or free)');
      const target = ctx.project.get('compositions', i.composition) as Doc;
      const fromName = i.from ?? i.composition;
      const source = i.from_version
        ? (history.show(ctx.project, resolveVersion(ctx, i.from_version), `compositions/${fromName}.json`) as Doc)
        : fromName === i.composition
          ? target
          : (ctx.project.get('compositions', fromName) as Doc);
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = target.meta?.duration !== undefined ? fr(target.meta.duration) : c.frames;
      const srcPlaced = placeAll(source, fps, bpm, length);
      const picked = [...new Map(i.elements.map((ref) => [find(srcPlaced, ref).el.id, find(srcPlaced, ref)])).values()];
      for (const p of picked) {
        if (p.list !== (source.elements ?? [])) throw new Error(`"${p.el.id}" is inside a group: copy the group`);
        if (p.inSequence) throw new Error(`"${p.el.id}" is a part of a sequence: its time is its place in the sequence`);
      }
      const tracks = isTrackComposition(target);
      const trackOf = new Map((target.tracks ?? []).map((t) => [t.id, t]));
      if (i.overwrite && i.free) throw new Error('overwrite or free, one of them');
      if ((i.track !== undefined || i.overwrite || i.free) && !tracks)
        throw new Error('track, overwrite and free are for track compositions: in a layer composition elements may overlap');
      const onto = (el: Layer) => {
        const id = i.track ?? el.track;
        if (id === undefined || !trackOf.has(id))
          throw new Error(`"${el.id}" has no track in ${i.composition}: give track (tracks: ${[...trackOf.keys()].join(', ')})`);
        if (trackOf.get(id)!.locked) throw trackLocked(target.tracks ?? [], id);
        return id;
      };
      const earliest = Math.min(...picked.map((p) => p.from));
      const at = i.at !== undefined ? Math.round(i.at * fps) : Math.max(...picked.map((p) => p.to));
      const shift = at - earliest;
      const answer: TimedElement[] = [];
      const removed: string[] = [];
      const moved = new Map<string, TimedElement>();
      mutateComposition(ctx, i.composition, (d) => {
        // a copy lands on what is there, so with tracks it reads every element
        checkBase(ctx.project, i.composition, i.base, (doc) =>
          tracks ? [...placeAll(doc, fps, bpm, length).values()].map((p) => [p.el.id, p.from, p.to, p.el.track ?? null]) : (doc.elements ?? []).length,
        );
        const list = (d.elements ??= []);
        const taken = idsIn(list);
        const copies = picked.map((p) => {
          const el = copyOf(p.el, taken);
          el.start = timeOf(p.from + shift, fps);
          if (p.el.end !== undefined) el.end = timeOf(p.to + shift, fps);
          if (tracks) el.track = onto(p.el);
          else delete el.track;
          return el;
        });
        // a duplicate draws just above what it copies; a paste from elsewhere or after a cut lands on top
        const indices = fromName === i.composition ? picked.map((p) => list.findIndex((l) => l.id === p.el.id)).filter((k) => k >= 0) : [];
        const last = indices.length ? Math.max(...indices) : list.length - 1;
        list.splice(last + 1, 0, ...copies);
        for (const el of copies) {
          const p = placeAll(d, fps, bpm, length).get(el.id)!;
          answer.push({ element: el.id, start: p.from / fps, end: p.to / fps });
        }
        if (!tracks) return;
        if (i.overwrite) {
          const mine = new Set(copies.map((x) => x.id));
          const touch = (x: Placed) => {
            if (x.el.locked) throw coded('element/locked', { id: x.el.id }, `"${x.el.id}" is locked, and the overwrite would change it`);
            if (x.el.track !== undefined && trackOf.get(x.el.track)?.locked) throw onLockedTrack(target.tracks ?? [], x.el.id, x.el.track);
          };
          for (const el of copies) {
            const now = placeAll(d, fps, bpm, length);
            const others = [...now.values()].filter((x) => x.list === list && !mine.has(x.el.id));
            overwriteUnder(d, now.get(el.id)!, others, { fps, bpm, length, fr, taken, touch, removed, moved });
          }
        }
        if (i.free) {
          // a copy that lands on another goes up to the nearest track free for it, else onto a new track on top
          for (const el of copies) liftFree(d, el, fps, bpm, length);
        }
        const overlap = trackIssues(d, fr).find((x) => x.rule === 'track/overlap');
        if (overlap) throw new Error(`${overlap.message}: paste at another time or track, or overwrite what is there`);
      });
      return { elements: answer, ...(removed.length ? { removed } : {}), ...(moved.size ? { moved: [...moved.values()] } : {}) };
    },
  }),
];
