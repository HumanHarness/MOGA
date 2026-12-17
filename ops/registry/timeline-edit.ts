// The timeline's operations (docs/decisions/timeline.md §5), each one commit keeping §3; inputs: core/timeline-edit-rpc.ts.
import { videoPath } from '../media-ids.ts';
import { elementOf, mutateComposition, paramTarget } from './editing.ts';
import { elementParams, paramSegments, splitStop, type ElementParams, type Stop } from '../../core/params.ts';
import { mixValue } from '../../core/core.ts';
import { MG, type Project } from '../project.ts';
import * as history from '../history.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { isTrackComposition, trackIssues, trackLabels, trackNumber } from '../../core/tracks.ts';
import { sourceOf, type TimedElement, type TimelineRow } from '../../core/timeline-edit-rpc.ts';
import type { Doc, Layer, Time } from '../../core/types.ts';
import { coded } from '../../core/error-code.ts';

/** An element found in a document, with its window on the composition's clock in frames. */
export type Placed = {
  el: Layer;
  list: Layer[];
  offset: number;
  from: number;
  to: number;
  inSequence: boolean;
};

/** Every element of a document (groups too), each with where it starts and ends on the composition's clock (frames). */
export function placeAll(doc: Doc, fps: number, bpm: number | undefined, length: number): Map<string, Placed> {
  const out = new Map<string, Placed>();
  const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
  const walk = (list: Layer[], offset: number, end: number, inSequence: boolean) => {
    for (const el of list) {
      const from = offset + fr(el.start ?? 0);
      const to = el.end !== undefined ? offset + fr(el.end) : end;
      out.set(el.id, { el, list, offset, from, to, inSequence });
      if (el.elements) walk(el.elements, from, to, !!el.sequence);
    }
  };
  walk(doc.elements ?? [], 0, length, !!doc.sequence);
  return out;
}

/** A time in frames as the document writes it: seconds when that is exact to the millisecond, else "<n>f". */
export const timeOf = (frames: number, fps: number): Time => {
  const s = frames / fps;
  return Math.abs(s * 1000 - Math.round(s * 1000)) < 1e-6 ? Math.round(s * 1000) / 1000 : `${frames}f`;
};

const SOURCE_KINDS = new Set(['video', 'audio', 'composition']);
/** An element's keyframes from its anim, as the keyframe chip counts them: a value per prop, a keyframe per frame a
 * stop sits on (one segment alone is its one stop; each segment of a run ends on the next). */
function keyCount(el: Layer, frame: (t: Time) => number): { values: number; frames: number } | null {
  const by = new Map<string, Set<number>>();
  for (const s of el.anim ?? []) {
    const at = frame(s.at ?? 0);
    const set = by.get(s.prop) ?? by.set(s.prop, new Set()).get(s.prop)!;
    set.add(at);
    if (s.dur !== undefined && s.from !== undefined) set.add(at + frame(s.dur));
  }
  let frames = 0;
  for (const set of by.values()) frames += set.size;
  return by.size ? { values: by.size, frames } : null;
}
const heard = (el: Layer): boolean => (MG.isGroup(el) ? (el.elements ?? []).some(heard) : SOURCE_KINDS.has(el.type ?? ''));

/** Shows an element from `delta` frames later in its own time, as a head trim does (its caller sets where it starts):
 * what a video, sound or nested composition plays from (in) moves on by as much, and its moments move back, so every
 * frame it still shows is what it was. */
function showFromLater(el: Layer, delta: number, fps: number, fr: (t: Time) => number) {
  if (SOURCE_KINDS.has(el.type ?? '')) {
    const rate = Number(el.props?.rate ?? 1);
    const now = Math.round((Number(el.props?.in ?? 0) + (delta / fps) * rate) * 1000) / 1000;
    if (now < 0) throw new Error(`"${el.id}" would show its source from before its start (in ${now})`);
    el.props = { ...el.props, in: now };
  }
  const shiftAt = (at: Time | undefined) => timeOf(fr(at ?? 0) - delta, fps);
  for (const s of el.anim ?? []) s.at = shiftAt(s.at);
  for (const m of el.motion ?? []) m.at = shiftAt(m.at);
  if (el.typing) el.typing.at = shiftAt(el.typing.at);
  for (const s of el.path ?? []) s.at = shiftAt(s.at);
}

/** The next free id for a part of `id` (a part of a part counts on from the first: a-2 gives a-3), and its number. */
export function partId(id: string, taken: { has(id: string): boolean }): [string, number] {
  const stem = id.replace(/-\d+$/, '');
  let n = 2;
  while (taken.has(`${stem}-${n}`)) n++;
  return [`${stem}-${n}`, n];
}

/** The part of a placed element from frame `at` on, as a new element after it (id partId), the element itself ending
 * there: what split does, without keyframes at the cut (the part's keyframes stay on the clock, so no frame changes). */
function partFrom(x: Placed, at: number, taken: Set<string>, fps: number, fr: (t: Time) => number): Layer {
  const [id, n] = partId(x.el.id, taken);
  taken.add(id);
  const r = structuredClone(x.el) as Layer;
  r.id = id;
  if (x.el.name) r.name = `${x.el.name.replace(/ \d+$/, '')} ${n}`;
  showFromLater(r, at - x.from, fps, fr);
  r.start = timeOf(at - x.offset, fps);
  r.end = timeOf(x.to - x.offset, fps);
  x.el.end = timeOf(at - x.offset, fps);
  x.list.splice(x.list.indexOf(x.el) + 1, 0, r);
  return r;
}

/** What an overwrite takes out under `me`, on its track: what it covers whole goes, what it covers in part is trimmed,
 * what it covers in the middle is cut in two (the part after it a new element). `touch` refuses what may not change. */
export function overwriteUnder(
  d: Doc,
  me: Placed,
  others: Placed[],
  o: {
    fps: number;
    bpm: number | undefined;
    length: number;
    fr: (t: Time) => number;
    taken: Set<string>;
    touch: (x: Placed) => void;
    removed: string[];
    moved: Map<string, TimedElement>;
  },
) {
  const { fps, bpm, length, fr, taken, touch, removed, moved } = o;
  for (const x of others.filter((y) => y.el.track === me.el.track && y.from < me.to && y.to > me.from)) {
    touch(x);
    if (x.from >= me.from && x.to <= me.to) {
      x.list.splice(x.list.indexOf(x.el), 1);
      removed.push(x.el.id);
      continue;
    }
    if (x.from >= me.from && MG.isGroup(x.el)) throw new Error(`"${x.el.id}" is a composition nested inline: the overwrite would cover its head`);
    // covered in the middle: the part after it goes on as its own element
    if (x.from < me.from && x.to > me.to) {
      const r = partFrom(x, me.to, taken, fps, fr);
      moved.set(r.id, { element: r.id, start: me.to / fps, end: x.to / fps });
    }
    if (x.from < me.from) x.el.end = timeOf(me.from - x.offset, fps);
    else {
      showFromLater(x.el, me.to - x.from, fps, fr);
      x.el.start = timeOf(me.to - x.offset, fps);
    }
    const p = placeAll(d, fps, bpm, length).get(x.el.id)!;
    moved.set(x.el.id, { element: x.el.id, start: p.from / fps, end: p.to / fps });
  }
}

/** The element named by id or name. */
export function find(placed: Map<string, Placed>, ref: string): Placed {
  const p = placed.get(ref) ?? [...placed.values()].find((x) => x.el.name === ref);
  if (!p) throw coded('element/missing', { id: ref }, `no element "${ref}" in the composition (elements: ${[...placed.keys()].slice(0, 30).join(', ')})`);
  return p;
}

/** Refuses when a value this change reads differs between the composition at `base` and now. */
export function checkBase(p: Project, composition: string, base: string | undefined, read: (d: Doc) => unknown) {
  if (base === undefined || base === history.head(p)?.id) return;
  let then: Doc;
  try {
    then = history.show(p, base, `compositions/${composition}.json`) as Doc;
  } catch (e) {
    throw new Error(`cannot read ${composition} at ${base}: ${(e as Error).message}`);
  }
  const now = p.get('compositions', composition) as Doc;
  if (JSON.stringify(read(then)) !== JSON.stringify(read(now)))
    throw coded(
      'timeline/changed',
      { composition },
      `what this changes in ${composition} was changed since ${base} (by another device or an agent): read it again and redo the change`,
    );
}

export const TIMELINE_EDIT_OPERATIONS: Operation[] = [
  rpcOperation('timeline_rows', {
    fr: 'FR1',
    description:
      "The Studio's timeline panel: a composition's rows, top first, each with its clips (element, type, its label colour and the composition it shows if any, start and end in seconds of the composition). A track composition gives its tracks (numbered from the bottom, with name, off, muted, locked, sync and keyframe counts per clip); a layer composition one row per element, in draw order. version: the history commit it was read at, the base of the edits the panel sends.",
    run(ctx, i) {
      const c = ctx.project.compiled({ composition: i.composition });
      const d = ctx.project.get('compositions', i.composition) as Doc;
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = d.meta?.duration !== undefined ? fr(d.meta.duration) : c.frames;
      const placed = placeAll(d, fps, bpm, length);
      const tracks = isTrackComposition(d);
      const clip = (el: Layer) => {
        const p = placed.get(el.id)!;
        const shows = el.props?.composition;
        return {
          element: el.id,
          ...(tracks && el.anim?.length ? { keys: keyCount(el, fr) ?? undefined } : {}),
          ...(el.name ? { name: el.name } : {}),
          type: el.type ?? (el.use ? 'asset' : 'shape'),
          ...(el.label ? { label: el.label } : {}),
          ...(typeof shows === 'string' && !MG.isGroup(el) ? { composition: shows } : {}),
          ...(el.type === 'video' && typeof el.props?.src === 'string' ? { src: videoPath(ctx.project.dir, el.props.src) } : {}),
          ...(heard(el) ? { sound: true } : {}),
          ...(el.muted ? { muted: true } : {}),
          start: p.from / fps,
          end: p.to / fps,
          ...sourceOf(el, p.from / fps, c.nested),
        };
      };
      const rows: TimelineRow[] = tracks
        ? (d.tracks ?? [])
            .map((t, k) => ({
              id: t.id,
              label: String(k + 1),
              ...(t.name ? { name: t.name } : {}),
              ...(t.off ? { off: true } : {}),
              ...(t.solo ? { solo: true } : {}),
              ...(t.muted ? { muted: true } : {}),
              ...(t.locked ? { locked: true } : {}),
              ...(t.sync === false ? { sync: false } : {}),
              clips: (d.elements ?? [])
                .filter((el) => el.track === t.id)
                .map(clip)
                .sort((a, b) => a.start - b.start),
            }))
            .reverse()
        : (d.elements ?? [])
            .map((el) => {
              const type = clip(el).type;
              const shows = el.props?.composition;
              const keys = keyCount(el, fr);
              const layer = {
                type,
                ...(el.off ? { off: true } : {}),
                ...(el.solo ? { solo: true } : {}),
                ...(el.muted ? { muted: true } : {}),
                ...(el.locked ? { locked: true } : {}),
                ...(el.label ? { label: el.label } : {}),
                ...(typeof shows === 'string' && !MG.isGroup(el) ? { composition: shows } : {}),
                ...(MG.isGroup(el) ? { inline: true } : {}),
                ...(heard(el) ? { sound: true } : {}),
                ...(keys ? { keys } : {}),
                ...(el.layer_group !== undefined ? { group: el.layer_group } : {}),
              };
              return { id: el.id, label: el.name ?? el.id, layer, clips: [clip(el)] };
            })
            .reverse();
      return {
        version: history.head(ctx.project)?.id ?? null,
        layout: tracks ? 'tracks' : 'layers',
        fps,
        duration: length / fps,
        rows,
        ...(!tracks && d.layer_groups?.length ? { groups: d.layer_groups } : {}),
      };
    },
  }),
  rpcOperation('trim_elements', {
    fr: 'FR1',
    description:
      'Trim elements as on a timeline: move where they start (edge head) or end (edge tail), by an amount (by, signed: seconds, "12f") or to a composition time (to). A head trim keeps everything at its time: what a video, sound or nested composition shows from (in) moves by as much, and keyframes stay where they were on the clock (those outside the element are kept, not played). In a track composition an element may not run into the next one on its track, unless ripple: then (one element) everything after it on the tracks that sync moves by as much, closing or opening the gap, and a head trim keeps where it starts. Refused past the end of what a nested composition can show (unless it loops or holds), onto a locked track, or past the other edge. base: the version it was worked out on, as every timeline operation takes. Answers each element\'s new window (and with ripple the ones it moved).',
    mutates: true,
    run(ctx, i) {
      if ((i.by === undefined) === (i.to === undefined)) throw new Error('give by (how far) or to (where the edge goes), one of them');
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const edgeOf = (x: { from: number; to: number }) => (i.edge === 'head' ? x.from : x.to);
      let answer: { elements: TimedElement[]; moved?: TimedElement[] } = {
        elements: [],
      };
      mutateComposition(ctx, i.composition, (d) => {
        const length = d.meta?.duration !== undefined ? fr(d.meta.duration) : c.frames;
        const placed = placeAll(d, fps, bpm, length);
        const targets = [...new Map(i.elements.map((ref) => [find(placed, ref).el.id, find(placed, ref)])).values()];
        const tracks = isTrackComposition(d);
        const trackOf = new Map((d.tracks ?? []).map((t) => [t.id, t]));
        const labels = trackLabels(d.tracks ?? []);
        if (i.ripple && !tracks) throw new Error('ripple is for track compositions: in a layer composition each element keeps its own time');
        if (i.ripple && targets.length > 1) throw new Error('a ripple trim moves one element at a time');
        const locked = (el: Layer) => (el.track !== undefined ? trackOf.get(el.track)?.locked : false);
        // what it reads: each element's window and source start; with ripple, every element after it on the tracks that move
        const rippled = (doc: Doc, at: number, own: Layer): Placed[] => {
          const ps = placeAll(doc, fps, bpm, length);
          return [...ps.values()].filter(
            (x) =>
              x.el.id !== own.id &&
              x.list === (doc.elements ?? []) &&
              x.from >= at &&
              (x.el.track === own.track || (x.el.track !== undefined && trackOf.get(x.el.track)?.sync !== false)),
          );
        };
        // the edit point: what starts at or after it moves (a head ripple keeps the start, so what is after it moves too)
        const point = (t: { from: number; to: number }) => (i.edge === 'head' ? t.from : t.to);
        checkBase(ctx.project, i.composition, i.base, (doc) => {
          const ps = placeAll(doc, fps, bpm, length);
          return targets.map((t) => {
            const p = ps.get(t.el.id);
            if (!p) return null;
            const read = {
              from: p.from,
              to: p.to,
              in: p.el.props?.in ?? null,
              track: p.el.track ?? null,
            };
            return i.ripple
              ? {
                  ...read,
                  after: rippled(doc, point(p), p.el).map((x) => [x.el.id, x.from, x.to, x.el.track]),
                }
              : read;
          });
        });
        const moved: TimedElement[] = [];
        for (const t of targets) {
          const { el } = t;
          if (tracks && t.list !== (d.elements ?? [])) throw new Error(`"${el.id}" is inside a group: trim the group on its track`);
          if (t.inSequence) throw new Error(`"${el.id}" is a part of a sequence: change its dur (edit_elements)`);
          if (locked(el))
            throw coded(
              'element/on_locked_track',
              { id: el.id, n: trackNumber(d.tracks ?? [], el.track!) },
              `"${el.id}" is on ${labels.get(el.track!)}, which is locked`,
            );
          if (el.locked) throw coded('element/locked', { id: el.id }, `"${el.id}" is locked: unlock it first (set_layers locked false)`);
          const old = edgeOf(t);
          const next = i.to !== undefined ? fr(i.to) : old + fr(i.by!);
          const delta = next - old;
          if (delta === 0) continue;
          const after = i.ripple ? rippled(d, point(t), el) : [];
          let from = t.from,
            to = t.to;
          if (i.edge === 'tail') to += delta;
          else if (i.ripple) to -= delta;
          else from += delta;
          if (from < 0) throw new Error(`"${el.id}" would start before the composition (${timeOf(from, fps)})`);
          if (to - from < 1) throw new Error(`"${el.id}" would last ${to - from} frames: a trim keeps at least one`);
          // a head trim shows the source from later (or earlier) by as much, and keeps the keyframes at their time
          if (i.edge === 'head') {
            if (MG.isGroup(el))
              throw new Error(`"${el.id}" is a composition nested inline: trim its tail, or nest it as a composition of its own to trim its head`);
            showFromLater(el, delta, fps, fr);
          }
          // a nested composition shows no more than it has, unless it loops or holds its last frame
          if (el.type === 'composition' && !MG.isGroup(el) && !el.props?.loop && !el.props?.hold) {
            const n = c.nested?.[String(el.props?.composition)];
            if (n && edgeOf({ from: t.from, to: t.to }) !== edgeOf({ from, to })) {
              const shows = Number(el.props?.in ?? 0) + ((to - from) / fps) * Number(el.props?.rate ?? 1);
              const has = n.frames / n.meta.fps;
              const grew = (i.edge === 'tail' && delta > 0) || (i.edge === 'head' && delta < 0);
              if (grew && shows > has + 1e-6)
                throw new Error(`"${el.id}" would show ${shows.toFixed(3)} s of "${el.props?.composition}", which lasts ${has} s`);
            }
          }
          if (from !== t.from) el.start = timeOf(from - t.offset, fps);
          if (to !== t.to) el.end = timeOf(to - t.offset, fps);
          for (const x of after) {
            if (locked(x.el))
              throw coded(
                'element/on_locked_track',
                { id: x.el.id, n: trackNumber(d.tracks ?? [], x.el.track!) },
                `the ripple would move "${x.el.id}" on ${labels.get(x.el.track!)}, which is locked`,
              );
            const shift = i.edge === 'tail' ? delta : -delta;
            if (x.from + shift < 0) throw new Error(`the ripple would move "${x.el.id}" before the composition`);
            x.el.start = timeOf(x.from + shift, fps);
            if (x.el.end !== undefined) x.el.end = timeOf(x.to + shift, fps);
            moved.push({
              element: x.el.id,
              start: (x.from + shift) / fps,
              end: (x.to + shift) / fps,
            });
          }
          answer.elements.push({
            element: el.id,
            start: from / fps,
            end: to / fps,
            ...(el.props?.in !== undefined && SOURCE_KINDS.has(el.type ?? '') ? { in: Number(el.props.in) } : {}),
          });
        }
        if (tracks) {
          const overlap = trackIssues(d, fr).find((x) => x.rule === 'track/overlap');
          if (overlap) throw new Error(`${overlap.message}${i.ripple ? '' : ': trim with ripple to move what comes after, or trim it less'}`);
        }
        if (moved.length) answer = { ...answer, moved };
      });
      return answer;
    },
  }),
  rpcOperation('move_elements', {
    fr: 'FR1',
    description:
      "Move elements along the timeline as a drag does: all by the same number of frames (by, signed), their keyframes with them; track (track compositions): onto that track too; row (layer compositions, one element): into the row of that element, above it when moved up, below when moved down (draw order), and into its group layer or out of its own. One change. Where one element lands on others of its track (track compositions): overwrite takes out what it covers (trimming what it covers in part, cutting in two what it covers in the middle); insert pushes what is at or after where it lands, on its track and the tracks that sync, later by its length (cutting in two what it lands inside). Refused before the composition's start, on or onto a locked track, on a locked element (or one overwrite or insert would change), for a part of a sequence, or when it would run an element into another on its track. base: the version it was worked out on. Answers each element's new window (and what overwrite or insert changed: taken out, moved).",
    mutates: true,
    run(ctx, i) {
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = raw.meta?.duration !== undefined ? fr(raw.meta.duration) : c.frames;
      const tracks = isTrackComposition(raw);
      const trackOf = new Map((raw.tracks ?? []).map((t) => [t.id, t]));
      const labels = trackLabels(raw.tracks ?? []);
      if (i.track !== undefined && !tracks) throw new Error('track is for track compositions: a layer composition has a row per element');
      if (i.track !== undefined && !trackOf.has(i.track)) throw new Error(`no track "${i.track}" (tracks: ${[...trackOf.keys()].join(', ')})`);
      if (i.track !== undefined && trackOf.get(i.track)!.locked)
        throw coded('track/locked', { n: trackNumber(raw.tracks ?? [], i.track) }, `${labels.get(i.track)} is locked`);
      const land = i.overwrite ? 'overwrite' : i.insert ? 'insert' : null;
      if (i.overwrite && i.insert) throw new Error('overwrite or insert, one of them');
      if (land && !tracks) throw new Error(`${land} is for track compositions: in a layer composition elements may overlap`);
      const placed = placeAll(raw, fps, bpm, length);
      const ids = [...new Set(i.elements.map((ref) => find(placed, ref).el.id))];
      if (land && ids.length !== 1) throw new Error(`${land} moves one element at a time`);
      const row = i.row === undefined ? null : find(placed, i.row).el.id;
      if (row !== null && (tracks || ids.length !== 1 || placed.get(row)!.list !== raw.elements || placed.get(ids[0]!)!.list !== raw.elements))
        throw new Error('row moves one element of a layer composition into the row of another, neither inside a nested composition');
      for (const id of ids) {
        const t = placed.get(id)!;
        if (t.inSequence) throw new Error(`"${id}" is a part of a sequence: change its dur (edit_elements)`);
        if (tracks && t.list !== (raw.elements ?? [])) throw new Error(`"${id}" is inside a group: move the group on its track`);
        if (t.el.track !== undefined && trackOf.get(t.el.track)?.locked)
          throw coded(
            'element/on_locked_track',
            { id, n: trackNumber(raw.tracks ?? [], t.el.track) },
            `"${id}" is on ${labels.get(t.el.track)}, which is locked`,
          );
        if (t.el.locked) throw coded('element/locked', { id }, `"${id}" is locked: unlock it first (set_layers locked false)`);
        if (t.from + i.by < 0) throw new Error(`"${id}" would start before the composition (${timeOf(t.from + i.by, fps)})`);
      }
      const answer: TimedElement[] = [];
      const removed: string[] = [];
      const moved = new Map<string, TimedElement>();
      mutateComposition(ctx, i.composition, (d) => {
        // landing reads every element where it lands, so it reads them all
        checkBase(ctx.project, i.composition, i.base, (doc) => {
          const ps = placeAll(doc, fps, bpm, length);
          return (land ? [...ps.keys()] : ids).map((id) => {
            const p = ps.get(id);
            return p ? [p.from, p.to, p.el.track ?? null, !!p.el.locked] : null;
          });
        });
        const ps = placeAll(d, fps, bpm, length);
        for (const id of ids) {
          const t = ps.get(id)!;
          if (i.by) {
            t.el.start = timeOf(t.from + i.by - t.offset, fps);
            if (t.el.end !== undefined) t.el.end = timeOf(t.to + i.by - t.offset, fps);
          }
          if (i.track !== undefined) t.el.track = i.track;
          // the row it takes: where that element is in draw order, which moves one over (removing this one first does that)
          if (row !== null) {
            const at = d.elements!.findIndex((x) => x.id === row);
            d.elements!.splice(d.elements!.indexOf(t.el), 1);
            d.elements!.splice(at, 0, t.el);
            // into that row's group layer, or out of its own (I9)
            t.el.layer_group = d.elements!.find((x) => x.id === row)!.layer_group;
            if (t.el.layer_group === undefined) delete t.el.layer_group;
          }
          answer.push({ element: id, start: (t.from + i.by) / fps, end: (t.to + i.by) / fps });
        }
        if (land) {
          const now = placeAll(d, fps, bpm, length);
          const me = now.get(ids[0]!)!;
          const touch = (x: Placed) => {
            if (x.el.locked) throw coded('element/locked', { id: x.el.id }, `"${x.el.id}" is locked, and the ${land} would change it`);
            if (x.el.track !== undefined && trackOf.get(x.el.track)?.locked)
              throw coded(
                'element/on_locked_track',
                { id: x.el.id, n: trackNumber(raw.tracks ?? [], x.el.track) },
                `"${x.el.id}" is on ${labels.get(x.el.track)}, which is locked, and the ${land} would change it`,
              );
          };
          const taken = new Set(now.keys());
          const others = [...now.values()].filter((x) => x.list === (d.elements ?? []) && x.el.id !== me.el.id);
          if (land === 'overwrite') overwriteUnder(d, me, others, { fps, bpm, length, fr, taken, touch, removed, moved });
          else {
            const len = me.to - me.from;
            const pushed = others.filter(
              (o) => o.to > me.from && (o.el.track === me.el.track || (o.el.track !== undefined && trackOf.get(o.el.track)?.sync !== false)),
            );
            for (const x of pushed) {
              touch(x);
              if (x.from < me.from) {
                if (MG.isGroup(x.el)) throw new Error(`"${x.el.id}" is a composition nested inline: the insert would cut it in two`);
                const r = partFrom(x, me.from, taken, fps, fr);
                r.start = timeOf(me.from + len - x.offset, fps);
                r.end = timeOf(x.to + len - x.offset, fps);
                moved.set(x.el.id, { element: x.el.id, start: x.from / fps, end: me.from / fps });
                moved.set(r.id, { element: r.id, start: (me.from + len) / fps, end: (x.to + len) / fps });
              } else {
                x.el.start = timeOf(x.from + len - x.offset, fps);
                x.el.end = timeOf(x.to + len - x.offset, fps);
                moved.set(x.el.id, { element: x.el.id, start: (x.from + len) / fps, end: (x.to + len) / fps });
              }
            }
          }
        }
        if (tracks) {
          const overlap = trackIssues(d, fr).find((x) => x.rule === 'track/overlap');
          if (overlap) throw new Error(`${overlap.message}: move them less, onto a free stretch, or overwrite or insert`);
        }
      });
      return { elements: answer, ...(removed.length ? { removed } : {}), ...(moved.size ? { moved: [...moved.values()] } : {}) };
    },
  }),
  rpcOperation('delete_elements', {
    fr: 'FR1',
    description:
      "Delete elements as the timeline's Delete does, in one change (one undo brings them all back). ripple (Shift+Delete, track compositions only): what comes after each on every track that syncs (and its own) moves earlier by its length, closing the gap. Refused on a locked track or element (or, with ripple, when it would move a locked one or run an element into another), and for a part of a sequence. base: the version it was worked out on. Answers the elements deleted (and with ripple the ones it moved).",
    mutates: true,
    run(ctx, i) {
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = raw.meta?.duration !== undefined ? fr(raw.meta.duration) : c.frames;
      const tracks = isTrackComposition(raw);
      if (i.ripple && !tracks) throw new Error('ripple is for track compositions: in a layer composition each element keeps its own time');
      const trackOf = new Map((raw.tracks ?? []).map((t) => [t.id, t]));
      const labels = trackLabels(raw.tracks ?? []);
      const placed = placeAll(raw, fps, bpm, length);
      const ids = [...new Set(i.elements.map((ref) => find(placed, ref).el.id))];
      const lockedTrack = (el: Layer) => (el.track !== undefined ? trackOf.get(el.track)?.locked : false);
      for (const id of ids) {
        const t = placed.get(id)!;
        if (t.inSequence) throw new Error(`"${id}" is a part of a sequence: remove it from the sequence (edit_elements)`);
        if (lockedTrack(t.el))
          throw coded(
            'element/on_locked_track',
            { id, n: trackNumber(raw.tracks ?? [], t.el.track!) },
            `"${id}" is on ${labels.get(t.el.track!)}, which is locked`,
          );
        if (t.el.locked) throw coded('element/locked', { id }, `"${id}" is locked: unlock it first (set_layers locked false)`);
        if (i.ripple && t.list !== (raw.elements ?? [])) throw new Error(`"${id}" is inside a group: a ripple delete takes elements on a track`);
      }
      // with ripple, what moves: every element on the tracks that sync (and its own) starting at or after a deleted one's end
      const after = (doc: Doc, gone: Placed) =>
        [...placeAll(doc, fps, bpm, length).values()].filter(
          (x) =>
            !ids.includes(x.el.id) &&
            x.list === (doc.elements ?? []) &&
            x.from >= gone.to &&
            (x.el.track === gone.el.track || (x.el.track !== undefined && trackOf.get(x.el.track)?.sync !== false)),
        );
      const moved = new Map<string, TimedElement>();
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, (doc) => {
          const ps = placeAll(doc, fps, bpm, length);
          return ids.map((id) => {
            const p = ps.get(id);
            if (!p) return null;
            const read = [p.from, p.to, p.el.track ?? null, !!p.el.locked];
            return i.ripple ? [...read, after(doc, p).map((x) => [x.el.id, x.from, x.to, x.el.track])] : read;
          });
        });
        const ps = placeAll(d, fps, bpm, length);
        const gone = ids.map((id) => ps.get(id)!);
        // latest first, so each shift is worked out on where the later ones already are
        if (i.ripple)
          for (const g of [...gone].sort((a, b) => b.from - a.from)) {
            const by = g.to - g.from;
            for (const x of after(d, placeAll(d, fps, bpm, length).get(g.el.id)!)) {
              if (lockedTrack(x.el) || x.el.locked) throw coded('element/locked', { id: x.el.id }, `the ripple would move "${x.el.id}", which is locked`);
              x.el.start = timeOf(x.from - by, fps);
              if (x.el.end !== undefined) x.el.end = timeOf(x.to - by, fps);
              moved.set(x.el.id, { element: x.el.id, start: (x.from - by) / fps, end: (x.to - by) / fps });
            }
          }
        for (const g of gone) g.list.splice(g.list.indexOf(g.el), 1);
        if (tracks) {
          const overlap = trackIssues(d, fr).find((x) => x.rule === 'track/overlap');
          if (overlap) throw new Error(`${overlap.message}: the ripple would run them into each other`);
        }
      });
      return { elements: ids, ...(moved.size ? { moved: [...moved.values()] } : {}) };
    },
  }),
  rpcOperation('split_element', {
    fr: 'FR1',
    description:
      "Split an element in two at a composition time (at, strictly inside it), as B does on the timeline: the element ends there and a copy of it (id <id>-2, or the next free number) starts there, on the same track (track composition) or as the row right above it (layer composition), showing on from where the first stopped (a video's, sound's or nested composition's in moves on by as much). Every keyframed value gets a keyframe at the cut on both sides, holding the value there, and the motion each side keeps is what played, so no frame changes. Refused at or outside its edges, on a locked track or element, inside a sequence, or on a composition nested inline. base: the version it was worked out on. Answers both elements' windows and the new id (added).",
    mutates: true,
    run(ctx, i) {
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = raw.meta?.duration !== undefined ? fr(raw.meta.duration) : c.frames;
      const t = find(placeAll(raw, fps, bpm, length), i.element);
      const el = t.el;
      const id = el.id;
      const cut = fr(i.at);
      const tracks = isTrackComposition(raw);
      const track = el.track !== undefined ? (raw.tracks ?? []).find((x) => x.id === el.track) : undefined;
      if (cut <= t.from || cut >= t.to) throw new Error(`"${id}" runs ${timeOf(t.from, fps)}–${timeOf(t.to, fps)}: cut strictly inside it`);
      if (tracks && t.list !== (raw.elements ?? [])) throw new Error(`"${id}" is inside a group: split the group on its track`);
      if (t.inSequence) throw new Error(`"${id}" is a part of a sequence: change its dur (edit_elements)`);
      if (track?.locked)
        throw coded(
          'element/on_locked_track',
          { id, n: trackNumber(raw.tracks ?? [], track.id) },
          `"${id}" is on ${trackLabels(raw.tracks ?? []).get(track.id)}, which is locked`,
        );
      if (el.locked) throw coded('element/locked', { id }, `"${id}" is locked: unlock it first (set_layers locked false)`);
      if (MG.isGroup(el)) throw new Error(`"${id}" is a composition nested inline: nest it as a composition of its own to split it`);
      const rel = cut - t.from;
      const relS = rel / fps;
      // each keyframed value cut in two at the cut, with the value and motion there (as set_param split)
      const l = paramTarget(c, id, raw);
      const tag = l.type === 'component' && typeof l.props.tag === 'string' ? l.props.tag : undefined;
      const { params } = elementParams(l, tag ? ctx.project.components()[tag] : undefined, fps, c.tokens, [], el.anim);
      const mix = (a: unknown, b: unknown, k: number) => mixValue(a as never, b as never, k, c.tokens, c.meta.theme);
      const at = MG.layerProps(l, relS, c);
      const cuts = params.flatMap((p) => {
        const stops = ('stops' in p ? (p.stops as Stop[]) : undefined) ?? [];
        if (!p.keyable || !stops.length) return [];
        const both = splitStop(stops, relS, fps, mix, at[p.prop] ?? p.value);
        const f = (s: Stop) => Math.round(s.t * fps);
        return [
          {
            prop: p.prop,
            left: both.filter((s) => f(s) <= rel),
            right: both.filter((s) => f(s) >= rel).map((s, k) => ({ ...s, t: (f(s) - rel) / fps, ...(k === 0 ? { ease: undefined } : {}) })),
          },
        ];
      });
      let added = '';
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, (doc) => {
          const p = placeAll(doc, fps, bpm, length).get(id);
          return p ? [p.from, p.to, p.el.props?.in ?? null, p.el.track ?? null, p.el.anim ?? null] : null;
        });
        const placed = placeAll(d, fps, bpm, length);
        const here = placed.get(id)!;
        const mine = here.el;
        const taken = new Set(placed.keys());
        const [part, n] = partId(id, taken);
        added = part;
        const right = structuredClone(mine) as Layer;
        right.id = added;
        if (mine.name) right.name = `${mine.name.replace(/ \d+$/, '')} ${n}`;
        mine.end = timeOf(cut - here.offset, fps);
        right.start = timeOf(cut - here.offset, fps);
        if (SOURCE_KINDS.has(mine.type ?? '')) {
          const rate = Number(mine.props?.rate ?? 1);
          right.props = { ...right.props, in: Math.round((Number(mine.props?.in ?? 0) + relS * rate) * 1000) / 1000 };
        }
        // the right part's moments are from its own start: everything moves back by the cut
        const shiftAt = (a: Time | undefined) => timeOf(fr(a ?? 0) - rel, fps);
        const keyed = new Set(cuts.map((x) => x.prop));
        right.anim = (right.anim ?? []).filter((s) => !keyed.has(s.prop)).map((s) => ({ ...s, at: shiftAt(s.at) }));
        mine.anim = (mine.anim ?? []).filter((s) => !keyed.has(s.prop));
        for (const x of cuts) {
          mine.anim.push(...paramSegments(x.prop, x.left));
          right.anim.push(...paramSegments(x.prop, x.right));
        }
        if (!mine.anim.length) delete mine.anim;
        if (!right.anim.length) delete right.anim;
        for (const m of right.motion ?? []) m.at = shiftAt(m.at);
        if (right.typing) right.typing.at = shiftAt(right.typing.at);
        for (const s of right.path ?? []) s.at = shiftAt(s.at);
        // the same track; in a layer composition the row right above (drawn over it, later in the list)
        here.list.splice(here.list.indexOf(mine) + 1, 0, right);
      });
      return {
        elements: [
          { element: id, start: t.from / fps, end: cut / fps },
          { element: added, start: cut / fps, end: t.to / fps },
        ],
        added,
      };
    },
  }),
  rpcOperation('set_layers', {
    fr: 'FR1',
    description:
      "Set the timeline's layer row switches and layer label colour of elements: off (neither drawn nor heard), solo (while any element of the same list is solo, only the solo ones are drawn and heard), muted (its sound not heard), locked (the timeline operations refuse to change it; no frame changes) and label (one of the eight labels; null: its kind's own). They are in the composition, so renders and exports keep them as the preview shows them. A switch set to false is taken out. base: the version it was worked out on.",
    mutates: true,
    run(ctx, i) {
      const SWITCHES = ['off', 'solo', 'muted', 'locked'] as const;
      if (!SWITCHES.some((k) => i[k] !== undefined) && i.label === undefined) throw new Error('give a switch (off, solo, muted, locked) or label to set');
      const done: string[] = [];
      mutateComposition(ctx, i.composition, (d) => {
        const c = ctx.project.compiled({ composition: i.composition });
        const length = d.meta?.duration !== undefined ? Math.round(MG.toFrames(d.meta.duration, c.meta.fps, c.meta.bpm)) : c.frames;
        const placed = placeAll(d, c.meta.fps, c.meta.bpm, length);
        const targets = [...new Map(i.elements.map((ref) => [find(placed, ref).el.id, find(placed, ref).el])).values()];
        checkBase(ctx.project, i.composition, i.base, (doc) => {
          const ps = placeAll(doc, c.meta.fps, c.meta.bpm, length);
          return targets.map((t) => {
            const el = ps.get(t.id)?.el;
            return el ? [el.off, el.solo, el.muted, el.locked, el.label] : null;
          });
        });
        for (const el of targets) {
          for (const k of SWITCHES) {
            const v = i[k];
            if (v === undefined) continue;
            if (v) el[k] = true;
            else delete el[k];
          }
          if (i.label === null) delete el.label;
          else if (i.label !== undefined) el.label = i.label;
          done.push(el.id);
        }
      });
      return { elements: done };
    },
  }),
  rpcOperation('move_keyframes', {
    fr: 'FR1',
    description:
      "Move keyframes as picked on the timeline: each named by its element, value (element_params' name) and moment t (seconds from the element's start), all by the same number of frames (by, signed); copy: true copies them there instead, leaving them where they were too. Several values and elements in one change. Refused onto a keyframe of the same value that does not move (copying: onto any), earlier to before the element's start, or on a locked element. base: the version it was worked out on.",
    mutates: true,
    run: (ctx, i) =>
      keyframesEdit(ctx, i.composition, i.keys, i.base, (stops, ts, fps, where) => {
        const f = (t: number) => Math.round(t * fps);
        const moving = new Set(ts.map(f));
        const stay = i.copy ? stops : stops.filter((s) => !moving.has(f(s.t)));
        const moved = stops.filter((s) => moving.has(f(s.t))).map((s) => ({ ...s, t: (f(s.t) + i.by) / fps }));
        for (const m of moved) {
          if (m.t < 0 && i.by < 0) throw new Error(`${where}: a keyframe would move before the element's start`);
          if (stay.some((s) => f(s.t) === f(m.t))) throw new Error(`${where}: a keyframe would land on another at ${m.t.toFixed(3)} s`);
        }
        return [...stay, ...moved].sort((a, b) => a.t - b.t);
      }),
  }),
  rpcOperation('paste_keyframes', {
    fr: 'FR1',
    description:
      "Paste keyframes copied on the timeline: each named by its element, value (element_params' name), the moment t it was copied from (seconds on the composition's clock), its value v and ease as element_params gives a stop. The earliest goes at at (seconds on the composition's clock, the playhead), the rest as far after as they were; onto elements when given (each taking every value copied), else each onto the element it came from. A keyframe already on that frame of the value is replaced. One change. Refused before an element's start, onto an element without that value, with a value the value cannot take, or on a locked element. base: the version it was worked out on.",
    mutates: true,
    run: (ctx, i) => {
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const ids = MG.elementNames(raw);
      const first = Math.min(...i.keys.map((k) => k.t));
      const placed = (i.elements ?? [null]).flatMap((target) =>
        i.keys.map((k) => {
          const element = target ?? k.element;
          const start = paramTarget(c, ids.get(element) ?? element, raw).start;
          return { ...k, element, t: i.at + (k.t - first) - start };
        }),
      );
      return keyframesEdit(
        ctx,
        i.composition,
        placed,
        i.base,
        (stops, _ts, fps, where, ks, p) => {
          const f = (t: number) => Math.round(t * fps);
          const pasted = ks.map((k) => {
            if (f(k.t) < 0) throw new Error(`${where}: a keyframe would go before the element's start`);
            if (p.type === 'number' && !(typeof k.v === 'number' && Number.isFinite(k.v))) throw new Error(`${where} takes a finite number`);
            if (p.type === 'choice' && !p.options?.includes(String(k.v))) throw new Error(`${where} is one of ${p.options?.join(', ')}`);
            return { t: f(k.t) / fps, v: k.v, ...(k.ease !== undefined ? { ease: k.ease } : {}) };
          });
          const at = new Set(pasted.map((s) => f(s.t)));
          return [...stops.filter((s) => !at.has(f(s.t))), ...pasted].sort((a, b) => a.t - b.t);
        },
        false,
      );
    },
  }),
  rpcOperation('delete_keyframes', {
    fr: 'FR1',
    description:
      "Delete keyframes as picked on the timeline: each named by its element, value (element_params' name) and moment t (seconds from the element's start). Several values and elements in one change; a value left with none rests where it was set. Refused on a locked element. base: the version it was worked out on.",
    mutates: true,
    run: (ctx, i) =>
      keyframesEdit(ctx, i.composition, i.keys, i.base, (stops, ts, fps) => {
        const gone = new Set(ts.map((t) => Math.round(t * fps)));
        return stops.filter((s) => !gone.has(Math.round(s.t * fps)));
      }),
  }),
  rpcOperation('ease_keyframes', {
    fr: 'FR1',
    description:
      "Set the ease into keyframes as picked on the timeline: each named by its element, value (element_params' name) and moment t (seconds from the element's start); ease shapes the move into each from the keyframe before it (a value's first keyframe has none to ease from, and keeps it for when one goes in before). Several values and elements in one change. Refused on a locked element. base: the version it was worked out on.",
    mutates: true,
    run: (ctx, i) =>
      keyframesEdit(ctx, i.composition, i.keys, i.base, (stops, ts, fps) => {
        const at = new Set(ts.map((t) => Math.round(t * fps)));
        return stops.map((s) => (at.has(Math.round(s.t * fps)) ? { ...s, ease: i.ease } : s));
      }),
  }),
];

/** Rewrites the keyframes of the values `keys` name, each value's at once (`next` from its stops and its picked
 * moments), in one change. Every named keyframe must be there, unless `there` is false (a paste). */
function keyframesEdit<K extends { element: string; value: string; t: number }>(
  ctx: Context,
  composition: string,
  keys: K[],
  base: string | undefined,
  next: (stops: Stop[], ts: number[], fps: number, where: string, ks: K[], p: ElementParams['params'][number]) => Stop[],
  there = true,
) {
  const raw = ctx.project.get('compositions', composition) as Doc;
  const c = ctx.project.compiled({ composition });
  const fps = c.meta.fps;
  const ids = MG.elementNames(raw);
  const by = new Map<string, Map<string, K[]>>();
  for (const k of keys) {
    const id = ids.get(k.element) ?? k.element;
    const vs = by.get(id) ?? by.set(id, new Map()).get(id)!;
    vs.set(k.value, [...(vs.get(k.value) ?? []), k]);
  }
  checkBase(ctx.project, composition, base, (doc) => [...by.keys()].map((id) => MG.findElement(doc, id)?.el.anim ?? null));
  const plans = [...by].map(([id, values]) => {
    const el = elementOf(raw, id);
    if (el.locked) throw coded('element/locked', { id }, `"${id}" is locked: unlock it first (set_layers locked false)`);
    const l = paramTarget(c, id, raw);
    const tag = l.type === 'component' && typeof l.props.tag === 'string' ? l.props.tag : undefined;
    const { params } = elementParams(l, tag ? ctx.project.components()[tag] : undefined, fps, c.tokens, [], el.anim);
    return {
      id,
      changes: [...values].map(([name, ks]) => {
        const p = params.find((x) => x.name === name);
        if (!p?.keyable) throw new Error(`"${id}" has no keyframed value "${name}"`);
        const stops = ('stops' in p ? (p.stops as Stop[]) : []) ?? [];
        const ts = ks.map((k) => k.t);
        if (there)
          for (const t of ts)
            if (!stops.some((s) => Math.round(s.t * fps) === Math.round(t * fps))) throw new Error(`"${id}" ${name} has no keyframe at ${t} s`);
        return { prop: p.prop, stops: next(stops, ts, fps, `"${id}" ${name}`, ks, p) };
      }),
    };
  });
  mutateComposition(ctx, composition, (d) => {
    for (const plan of plans) {
      const el = elementOf(d, plan.id);
      for (const ch of plan.changes) el.anim = [...(el.anim ?? []).filter((g) => g.prop !== ch.prop), ...paramSegments(ch.prop, ch.stops)];
      if (!el.anim?.length) delete el.anim;
    }
  });
  return { keys: keys.length };
}
