// New elements on the timeline (docs/decisions/timeline.md §7.3): the ＋ adds a text, a shape, an adjustment element or
// an empty composition at the playhead, and the library's videos, pictures, sounds and compositions are dropped in at the
// drop time; on a track (up to the nearest free one, as a paste goes) or above a row; one change, one undo. Part of the
// operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import fs from 'node:fs';
import path from 'node:path';
import { mutateComposition } from './editing.ts';
import { MG } from '../project.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { freeTrackId, isTrackComposition, newTrackFor, trackIssues, trackLocked } from '../../core/tracks.ts';
import { checkBase, find, partId, placeAll, timeOf } from './timeline-edit.ts';
import { liftFree } from './timeline-paste.ts';
import { measureMedia } from '../media-info.ts';
import { mediaTypeOf } from '../media-meta.ts';
import { mediaTable } from '../media-ids.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import type { Doc, Layer, Props, Time } from '../../core/types.ts';
import { coded } from '../../core/error-code.ts';

/** How long a new element, a picture or a component lasts unless told (docs/decisions/timeline.md §7.3: 3 s). */
export const LASTS = 3;

type Item = { kind?: string; media?: string; composition?: string; package?: string };

/** A media file of the project: its element (fitted in the frame, centred) and how long it plays (seconds, null: 3 s). */
export async function mediaElement(dir: string, id: string, w: number, h: number): Promise<{ el: Omit<Layer, 'id'>; seconds: number | null }> {
  const entry = mediaTable(dir)[id];
  if (!entry) throw coded('media/missing', { name: id }, `no media "${id}" in the project (the library lists them)`);
  const file = path.isAbsolute(entry.path) ? entry.path : path.join(dir, entry.path);
  const type = mediaTypeOf(file);
  if (!type) throw new Error(`media "${id}" is not a picture, video or sound`);
  let info: { width?: number; height?: number; duration?: number } = {};
  try {
    if (fs.existsSync(file)) info = await measureMedia(file);
  } catch {
    // unreadable: its kind's defaults (the whole frame, 3 s)
  }
  const src = `media:${id}`;
  if (type === 'audio') return { el: { type: 'audio', props: { src, in: 0 } }, seconds: info.duration ?? null };
  const k = info.width && info.height ? Math.min(w / info.width, h / info.height) : 1;
  const box = info.width && info.height ? { w: Math.round(info.width * k), h: Math.round(info.height * k) } : { w, h };
  const props = { src, x: Math.round(w / 2), y: Math.round(h / 2), ...box, ...(type === 'video' ? { in: 0 } : {}) } as Props;
  return { el: { type, props }, seconds: type === 'video' ? (info.duration ?? null) : null };
}

/** A new element of a kind, sized to the frame it is drawn in. */
function made(kind: string, id: string, w: number, h: number, text: string | undefined, shows: string | undefined): Layer {
  const centre = { x: Math.round(w / 2), y: Math.round(h / 2) };
  if (kind === 'text')
    return { id, type: 'text', props: { ...centre, text: text ?? 'Text', fontSize: Math.round(h / 12), color: '{md.sys.color.on-surface}' } };
  if (kind === 'shape') return { id, type: 'shape', props: { ...centre, w: Math.round(w / 4), h: Math.round(h / 4), fill: '{md.sys.color.primary}' } as Props };
  if (kind === 'adjustment') return { id, type: 'adjustment', props: {} };
  return { id, type: 'composition', props: { composition: shows!, in: 0 } };
}

export const TIMELINE_ADD_OPERATIONS: Operation[] = [
  rpcOperation('add_elements', {
    fr: 'FR1',
    description:
      "Add elements as the timeline's ＋ and a drop from the library do, in one change. Each item is a package (a shared layer from an imported layer package, \"@scope/name\": it plays for its own length with its keyframes; TSX compositions), a kind (a text, centred, or on a track after another text in that text's look, its words and time its own; a shape, a rectangle a quarter of the frame; an adjustment element, grading what is drawn under it; or an empty composition, made at this one's size and frame rate and nested), a media id (a video or a picture fitted in the frame and centred, or a sound; a video or sound plays its whole file, a picture lasts 3 s) or a composition to nest (its own length). They start at start (seconds): layout after (default) puts each where the one before ends, stack all at start. A kind lasts to end, default 3 s. Track compositions: on track (default the top track); one that lands on another goes up to the nearest track free over its time, onto a new track on top when none is, covering nothing. Layer compositions: just above row (an element id; default on top), each above the one before. base: the version it was worked out on. Answers each new element's window (and the compositions made, the tracks added).",
    mutates: true,
    async run(ctx, i) {
      if (i.overwrite || i.insert) throw new Error('overwrite and insert are for a TSX track composition: this one is in JSON');
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm, width, height } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = raw.meta?.duration !== undefined ? fr(raw.meta.duration) : c.frames;
      const tracks = isTrackComposition(raw);
      const trackOf = new Map((raw.tracks ?? []).map((t) => [t.id, t]));
      const placed = placeAll(raw, fps, bpm, length);
      if (i.track !== undefined && !tracks) throw new Error('track is for track compositions: in a layer composition give row');
      if (i.row !== undefined && tracks) throw new Error('row is for layer compositions: in a track composition give track');
      newTrackFor(raw, i);
      if (i.track !== undefined && !trackOf.has(i.track)) throw new Error(`no track "${i.track}" (tracks: ${[...trackOf.keys()].join(', ')})`);
      const row = i.row === undefined ? null : find(placed, i.row);
      if (row && row.list !== raw.elements) throw new Error(`"${row.el.id}" is inside a group: add above the group`);
      const from = Math.round(i.start * fps);
      const kindLength = (i.end !== undefined ? Math.round(i.end * fps) : from + LASTS * fps) - from;
      if (kindLength <= 0) throw new Error('end must come after start');
      // a track new elements go on: the given one, else the top one, never a locked one
      const top = [...(raw.tracks ?? [])].reverse().find((t) => !t.locked)?.id;
      const onto = i.track ?? top;
      if (tracks && onto !== undefined && trackOf.get(onto)?.locked) throw trackLocked(raw.tracks ?? [], onto);
      const names = new Set(ctx.project.list('compositions'));
      const made_: string[] = [];
      // each item: its element (no id yet), the id it would like, and how many frames it lasts
      const items = await Promise.all(
        (i.items as Item[]).map(async (it) => {
          const given = [it.kind, it.media, it.composition, it.package].filter((x) => x !== undefined).length;
          if (given !== 1) throw new Error('an item is one of kind, media, composition or package');
          if (it.package !== undefined) throw new Error('a shared layer goes into a TSX composition: this one is in JSON (convert_project)');
          if (it.media !== undefined) {
            const m = await mediaElement(ctx.project.dir, it.media, width, height);
            return { el: m.el, want: it.media, frames: m.seconds ? Math.max(1, Math.round(m.seconds * fps)) : LASTS * fps };
          }
          if (it.composition !== undefined) {
            if (!names.has(it.composition)) throw coded('composition/missing', { name: it.composition }, `no composition "${it.composition}"`);
            if (it.composition === i.composition) throw new Error(`a composition cannot show itself`);
            const nested = ctx.project.compiled({ composition: it.composition });
            const frames = Math.max(1, Math.round((nested.frames / nested.meta.fps) * fps));
            return { el: { type: 'composition', props: { composition: it.composition, in: 0 } } as Omit<Layer, 'id'>, want: it.composition, frames };
          }
          let shows: string | undefined;
          if (it.kind === 'composition') {
            const all = new Set([...names, ...made_]);
            shows = all.has(`${i.composition}-part`) ? partId(`${i.composition}-part`, all)[0] : `${i.composition}-part`;
            made_.push(shows);
          }
          const { id: _, ...el } = made(it.kind!, it.kind!, width, height, i.text, shows);
          return { el, want: it.kind!, frames: kindLength };
        }),
      );
      // refused on a stale base before an empty composition is made for it
      checkBase(ctx.project, i.composition, i.base, (doc) =>
        tracks ? [...placeAll(doc, fps, bpm, length).values()].map((p) => [p.el.id, p.from, p.to, p.el.track ?? null]) : (doc.elements ?? []).map((e) => e.id),
      );
      for (const name of made_)
        mutateComposition(
          ctx,
          name,
          () => ({
            version: MG.DOC_VERSION,
            meta: { width, height, fps, duration: kindLength / fps, background: 'transparent' },
            elements: [],
          }),
          true,
        );
      const answer: TimedElement[] = [];
      const newTracks: string[] = [];
      mutateComposition(ctx, i.composition, (d) => {
        const list = (d.elements ??= []);
        if (tracks && onto === undefined && i.new_track === undefined) {
          d.tracks = [{ id: 'v1' }];
          newTracks.push('v1');
        }
        // new_track: a new track at that place, or with layout stack one each, the first lowest
        const own: string[] = [];
        if (i.new_track !== undefined)
          for (let k = 0; k < (i.layout === 'stack' ? items.length : 1); k++) {
            const id = freeTrackId(d);
            (d.tracks ??= []).splice(i.new_track + k, 0, { id });
            own.push(id);
            newTracks.push(id);
          }
        const taken = new Set(placeAll(d, fps, bpm, length).keys());
        let at = row ? list.findIndex((x) => x.id === row.el.id) + 1 : list.length;
        let next = from;
        for (const [k, it] of items.entries()) {
          const want = it.want.replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'element';
          const id = taken.has(want) ? partId(want, taken)[0] : want;
          taken.add(id);
          const begin = i.layout === 'stack' ? from : next;
          const el = { id, ...structuredClone(it.el), start: timeOf(begin, fps), end: timeOf(begin + it.frames, fps) } as Layer;
          if (tracks) el.track = own[own.length > 1 ? k : 0] ?? onto ?? 'v1';
          list.splice(at++, 0, el);
          if (tracks) {
            const t = liftFree(d, el, fps, bpm, length);
            if (t) newTracks.push(t);
          }
          next = begin + it.frames;
          answer.push({ element: id, start: begin / fps, end: (begin + it.frames) / fps });
        }
        if (tracks) {
          const overlap = trackIssues(d, fr).find((x) => x.rule === 'track/overlap');
          if (overlap) throw new Error(overlap.message);
        }
      });
      return { elements: answer, ...(made_.length ? { compositions: made_ } : {}), ...(newTracks.length ? { tracks: newTracks } : {}) };
    },
  }),
];
