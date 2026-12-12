// New elements from the timeline (docs/decisions/timeline.md §7.3): the ＋ adds a text, a shape, an adjustment element
// or an empty composition at the playhead, on the picked track (up to the nearest free one, as a paste goes) or above
// the picked row; one change, one undo. Part of the operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import { mutateComposition } from './editing.ts';
import { MG } from '../project.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { isTrackComposition, trackIssues, trackLabels } from '../../core/tracks.ts';
import { checkBase, find, partId, placeAll, timeOf } from './timeline-edit.ts';
import { liftFree } from './timeline-paste.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import type { Doc, Layer, Props, Time } from '../../core/types.ts';

/** How long a new element lasts unless told (docs/decisions/timeline.md §7.3: 3 s). */
const LASTS = 3;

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
      "Add new elements as the timeline's ＋ does, in one change: each a text (text, centred), a shape (a rectangle a quarter of the frame), an adjustment element (grades what is drawn under it) or an empty composition (a new composition of this one's size and frame rate, as long as the element, nested here), from start (seconds) to end (default 3 s on). Track compositions: on track (default the top track); one that lands on another goes up to the nearest track free over its time, onto a new track on top when none is, covering nothing. Layer compositions: just above row (an element id; default on top). base: the version it was worked out on. Answers each new element's window (and the composition made, for an empty one).",
    mutates: true,
    run(ctx, i) {
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm, width, height } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = raw.meta?.duration !== undefined ? fr(raw.meta.duration) : c.frames;
      const tracks = isTrackComposition(raw);
      const trackOf = new Map((raw.tracks ?? []).map((t) => [t.id, t]));
      const labels = trackLabels(raw.tracks ?? []);
      const placed = placeAll(raw, fps, bpm, length);
      if (i.track !== undefined && !tracks) throw new Error('track is for track compositions: in a layer composition give row');
      if (i.row !== undefined && tracks) throw new Error('row is for layer compositions: in a track composition give track');
      if (i.track !== undefined && !trackOf.has(i.track)) throw new Error(`no track "${i.track}" (tracks: ${[...trackOf.keys()].join(', ')})`);
      const row = i.row === undefined ? null : find(placed, i.row);
      if (row && row.list !== raw.elements) throw new Error(`"${row.el.id}" is inside a group: add above the group`);
      const from = Math.round(i.start * fps);
      const to = i.end !== undefined ? Math.round(i.end * fps) : from + LASTS * fps;
      if (to <= from) throw new Error('end must come after start');
      const kinds: string[] = i.items.map((x: { kind: string }) => x.kind);
      // a track a new element goes on: the given one, else the top one, never a locked one
      const top = [...(raw.tracks ?? [])].reverse().find((t) => !t.locked)?.id;
      const onto = i.track ?? top;
      if (tracks && onto !== undefined && trackOf.get(onto)?.locked) throw new Error(`${labels.get(onto)} is locked`);
      const made_: string[] = [];
      const answer: TimedElement[] = [];
      const newTracks: string[] = [];
      const names = new Set(ctx.project.list('compositions'));
      const nests = kinds.map((k) => {
        if (k !== 'composition') return undefined;
        const all = new Set([...names, ...made_]);
        const name = all.has(`${i.composition}-part`) ? partId(`${i.composition}-part`, all)[0] : `${i.composition}-part`;
        made_.push(name);
        return name;
      });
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
            meta: { width, height, fps, duration: (to - from) / fps, background: 'transparent' },
            elements: [],
          }),
          true,
        );
      mutateComposition(ctx, i.composition, (d) => {
        const list = (d.elements ??= []);
        if (tracks && onto === undefined) {
          d.tracks = [{ id: 'v1' }];
          newTracks.push('v1');
        }
        const taken = new Set(placeAll(d, fps, bpm, length).keys());
        let at = row ? list.findIndex((x) => x.id === row.el.id) + 1 : list.length;
        kinds.forEach((kind, n) => {
          const id = taken.has(kind) ? partId(kind, taken)[0] : kind;
          taken.add(id);
          const el = made(kind, id, width, height, i.text, nests[n]);
          el.start = timeOf(from, fps);
          el.end = timeOf(to, fps);
          if (tracks) el.track = onto ?? 'v1';
          list.splice(at++, 0, el);
          if (tracks) {
            const t = liftFree(d, el, fps, bpm, length);
            if (t) newTracks.push(t);
          }
          answer.push({ element: id, start: from / fps, end: to / fps });
        });
        if (tracks) {
          const overlap = trackIssues(d, fr).find((x) => x.rule === 'track/overlap');
          if (overlap) throw new Error(overlap.message);
        }
      });
      return { elements: answer, ...(made_.length ? { compositions: made_ } : {}), ...(newTracks.length ? { tracks: newTracks } : {}) };
    },
  }),
];
