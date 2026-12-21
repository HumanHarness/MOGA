// A track composition's tracks themselves (docs/decisions/timeline.md §5, §7.12): their switches and names, and adding,
// moving and deleting them. Part of the operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import { mutateComposition } from './editing.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { freeTrackId, isTrackComposition, trackLocked } from '../../core/tracks.ts';
import { checkBase } from './timeline-edit.ts';
import { coded } from '../../core/error-code.ts';
import type { Doc } from '../../core/types.ts';

/** The composition, refused unless it is a track composition. */
function trackDoc(ctx: Context, composition: string, op: string): Doc {
  const raw = ctx.project.get('compositions', composition) as Doc;
  if (!isTrackComposition(raw)) throw new Error(`${op} is for track compositions: a layer composition has a row per element`);
  return raw;
}

/** The track by id, or a refusal that lists them. */
function trackOf(raw: Doc, id: string) {
  const t = (raw.tracks ?? []).find((x) => x.id === id);
  if (!t) throw coded('timeline/track_missing', { track: id }, `no track "${id}" (tracks: ${(raw.tracks ?? []).map((x) => x.id).join(', ')})`);
  return t;
}

const ids = (d: Doc) => (d.tracks ?? []).map((t) => t.id);

export const TIMELINE_TRACK_OPERATIONS: Operation[] = [
  rpcOperation('set_track', {
    fr: 'FR1',
    description:
      "Set a track composition's track switches, as its track header does: off (nothing on it drawn or heard), solo (while any track is solo, only what is on the solo tracks is drawn and heard), muted (nothing on it heard), locked (the timeline operations refuse to change what is on it), sync (false: ripples and inserts leave it alone), a TSX track's volume (its fader, 1 as its clips have it), and one track's name. Renders and exports keep them as the preview shows them. A switch set to its default is taken out. base: the version it was worked out on.",
    mutates: true,
    run(ctx, i) {
      const SWITCHES = ['off', 'solo', 'muted', 'locked'] as const;
      if (i.label !== undefined) throw new Error("label is for a TSX track composition's tracks: this one is in JSON");
      if (i.volume !== undefined) throw new Error("volume is for a TSX track composition's tracks: this one is in JSON");
      if (!SWITCHES.some((k) => i[k] !== undefined) && i.sync === undefined && i.name === undefined)
        throw new Error('give a switch (off, solo, muted, locked, sync) or name to set');
      const raw = trackDoc(ctx, i.composition, 'set_track');
      const ids = [...new Set(i.tracks)];
      for (const id of ids) trackOf(raw, id);
      if (i.name !== undefined && ids.length !== 1) throw new Error('name is for one track at a time');
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, (doc) => ids.map((id) => (doc.tracks ?? []).find((t) => t.id === id) ?? null));
        for (const t of (d.tracks ?? []).filter((x) => ids.includes(x.id))) {
          for (const k of SWITCHES) {
            if (i[k] === undefined) continue;
            if (i[k]) t[k] = true;
            else delete t[k];
          }
          if (i.sync === false) t.sync = false;
          else if (i.sync === true) delete t.sync;
          const name = i.name?.replace(/\s+/g, ' ').trim();
          if (name) t.name = name;
          else if (name === '') delete t.name;
        }
      });
      return { tracks: ids };
    },
  }),
  rpcOperation('add_track', {
    fr: 'FR1',
    description:
      "Add an empty track to a track composition, at a place counted from the bottom (default: on top), as its track header's menu does. Tracks are numbered from the bottom, so those above it go up by one. base: the version it was worked out on.",
    mutates: true,
    run(ctx, i) {
      const raw = trackDoc(ctx, i.composition, 'add_track');
      const n = (raw.tracks ?? []).length;
      const at = i.at ?? n;
      if (at > n) throw new Error(`at ${at} is past the top: the composition has ${n} tracks (0 to ${n})`);
      const id = freeTrackId(raw);
      const name = i.name?.replace(/\s+/g, ' ').trim();
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, ids);
        (d.tracks ??= []).splice(at, 0, { id, ...(name ? { name } : {}) });
      });
      return { track: id, tracks: ids(ctx.project.get('compositions', i.composition) as Doc) };
    },
  }),
  rpcOperation('move_track', {
    fr: 'FR1',
    description:
      'Move a track of a track composition to another place, counted from the bottom, with everything on it: a higher track draws on top. base: the version it was worked out on.',
    mutates: true,
    run(ctx, i) {
      const raw = trackDoc(ctx, i.composition, 'move_track');
      trackOf(raw, i.track);
      const n = (raw.tracks ?? []).length;
      if (i.to >= n) throw new Error(`to ${i.to} is past the top: the composition has ${n} tracks (0 to ${n - 1})`);
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, ids);
        const list = d.tracks ?? [];
        const [t] = list.splice(
          list.findIndex((x) => x.id === i.track),
          1,
        );
        list.splice(i.to, 0, t!);
      });
      return { tracks: ids(ctx.project.get('compositions', i.composition) as Doc) };
    },
  }),
  rpcOperation('delete_track', {
    fr: 'FR1',
    description:
      'Delete a track of a track composition and everything on it (the Studio asks first when it holds anything). Refuses a locked track and the last track. base: the version it was worked out on.',
    mutates: true,
    run(ctx, i) {
      const raw = trackDoc(ctx, i.composition, 'delete_track');
      const t = trackOf(raw, i.track);
      if ((raw.tracks ?? []).length === 1) throw coded('timeline/track_last', {}, 'a track composition keeps at least one track: this is its last');
      if (t.locked) throw trackLocked(raw.tracks ?? [], i.track, ': unlock it first');
      const removed = (raw.elements ?? []).filter((l) => l.track === i.track).map((l) => l.id);
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, (doc) => [ids(doc), (doc.elements ?? []).filter((l) => l.track === i.track)]);
        d.tracks = (d.tracks ?? []).filter((x) => x.id !== i.track);
        d.elements = (d.elements ?? []).filter((l) => l.track !== i.track);
      });
      return { tracks: ids(ctx.project.get('compositions', i.composition) as Doc), removed };
    },
  }),
  rpcOperation('close_gaps', {
    fr: 'FR1',
    description:
      "Close a gap on a track of a track composition, or every gap on it, as picking a gap on the timeline and pressing Delete does: what comes after the gap moves earlier by its length, on that track and every track that syncs (a ripple), in one change. A gap is a stretch from the composition's start or a clip's end to the next clip. Refused when the ripple would move something locked or run a clip into another (move that clip out of the gap, or turn off its track's sync). For a composition in TSX. base: the version it was worked out on. Answers the clips it moved.",
    mutates: true,
    run(ctx, i) {
      trackDoc(ctx, i.composition, 'close_gaps');
      throw new Error('close_gaps is for a track composition in TSX: convert this one to TSX first');
    },
  }),
  rpcOperation('insert_gap', {
    fr: 'FR1',
    description:
      'Open a gap in a track composition at a time, as Insert gap on the timeline does: on the track (the bottom one when none is named) and every track that syncs, what is at or after `at` moves later by `length`, a clip it falls inside cut there and its second part moved (a ripple), in one change. Tracks that do not sync stay. Refused when it would move something locked. For a composition in TSX. base: the version it was worked out on. Answers the clips it moved.',
    mutates: true,
    run(ctx, i) {
      trackDoc(ctx, i.composition, 'insert_gap');
      throw new Error('insert_gap is for a track composition in TSX: convert this one to TSX first');
    },
  }),
];
