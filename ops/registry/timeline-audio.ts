// A video's own sound on the timeline (docs/decisions/timeline.md#own-sound): muted with its clip (set_layers muted, as
// the clip's menu does), or separated into an element of its own (separate_audio). Part of the operation registry
// (DP6); inputs in core/timeline-edit-rpc.ts.
import { mutateComposition } from './editing.ts';
import { MG } from '../project.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { isTrackComposition, trackLabels, trackNumber } from '../../core/tracks.ts';
import { checkBase, find, partId, placeAll } from './timeline-edit.ts';
import type { Doc, Layer, Props, Time, Track } from '../../core/types.ts';
import { coded } from '../../core/error-code.ts';

/** The first track below `of` (bottom first) free over [from, to), else a new track put right under it. */
function trackBelow(d: Doc, of: string, free: (track: string) => boolean): { id: string; added: boolean } {
  const list = (d.tracks ??= []);
  const at = list.findIndex((t) => t.id === of);
  for (let k = at - 1; k >= 0; k--) if (!list[k]!.locked && free(list[k]!.id)) return { id: list[k]!.id, added: false };
  const ids = new Set(list.map((t) => t.id));
  let n = list.length + 1;
  while (ids.has(`a${n}`)) n++;
  const t: Track = { id: `a${n}` };
  list.splice(at, 0, t);
  return { id: t.id, added: true };
}

export const TIMELINE_AUDIO_OPERATIONS: Operation[] = [
  rpcOperation('separate_audio', {
    fr: 'FR1',
    description:
      "Separate a video's own sound into an audio element of its own (<id>-audio), at the same times and in, with its volume and fades, and mute the video: from then on they move apart. Track compositions: the sound goes on track, else the first track below the video free over its time, else a new track right under it. Layer compositions: a row right below. Refused for what plays no sound of its own (a video at a rate other than 1 plays none), one already muted, a keyframed in, and a locked element or track. base: the version it was worked out on.",
    mutates: true,
    run(ctx, i) {
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = raw.meta?.duration !== undefined ? fr(raw.meta.duration) : c.frames;
      const tracks = isTrackComposition(raw);
      const labels = trackLabels(raw.tracks ?? []);
      const trackOf = new Map((raw.tracks ?? []).map((t) => [t.id, t]));
      if (i.track !== undefined && !tracks) throw new Error('track is for track compositions: in a layer composition the sound goes on a row right below');
      if (i.track !== undefined && !trackOf.has(i.track)) throw new Error(`no track "${i.track}" (tracks: ${[...trackOf.keys()].join(', ')})`);
      if (i.track !== undefined && trackOf.get(i.track)!.locked)
        throw coded('track/locked', { n: trackNumber(raw.tracks ?? [], i.track) }, `${labels.get(i.track)} is locked`);
      const placed = placeAll(raw, fps, bpm, length);
      const ids = [...new Set(i.elements.map((ref) => find(placed, ref).el.id))];
      for (const id of ids) {
        const { el, list } = placed.get(id)!;
        if (el.type !== 'video') throw new Error(`"${id}" is not a video: only a video's own sound separates (a composition's sound is its own elements)`);
        if (Number(el.props?.rate ?? 1) !== 1) throw new Error(`"${id}" plays at rate ${el.props?.rate}, so it plays no sound`);
        if (el.muted) throw new Error(`"${id}" is already muted: there is no sound to separate`);
        if ((el.anim ?? []).some((s) => s.prop === 'in')) throw new Error(`"${id}" has its in keyframed, so it plays no sound`);
        if (el.locked) throw coded('element/locked', { id }, `"${id}" is locked: unlock it first (set_layers locked false)`);
        if (el.track !== undefined && trackOf.get(el.track)?.locked)
          throw coded('element/on_locked_track', { id, n: trackNumber(raw.tracks ?? [], el.track) }, `"${id}" is on ${labels.get(el.track)}, which is locked`);
        if (list !== (raw.elements ?? [])) throw new Error(`"${id}" is inside a group: separate it where it is shown, or ungroup it first`);
      }
      const added: string[] = [];
      const newTracks: string[] = [];
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, (doc) =>
          [...placeAll(doc, fps, bpm, length).values()].map((p) => [p.el.id, p.from, p.to, p.el.track ?? null, !!p.el.muted]),
        );
        const list = (d.elements ??= []);
        const taken = new Set(placeAll(d, fps, bpm, length).keys());
        for (const id of ids) {
          const ps = placeAll(d, fps, bpm, length);
          const v = ps.get(id)!;
          const el = v.el;
          let sid = `${id}-audio`;
          if (taken.has(sid)) sid = partId(sid, taken)[0];
          taken.add(sid);
          const props: Props = { src: el.props!.src! };
          for (const k of ['in', 'volume', 'fadeIn', 'fadeOut'] as const) if (el.props?.[k] !== undefined) props[k] = el.props[k];
          const sound: Layer = {
            id: sid,
            type: 'audio',
            ...(el.start !== undefined ? { start: el.start } : {}),
            ...(el.end !== undefined ? { end: el.end } : {}),
            props,
            ...((el.anim ?? []).some((s) => s.prop === 'volume') ? { anim: structuredClone(el.anim!.filter((s) => s.prop === 'volume')) } : {}),
          };
          if (tracks) {
            const free = (track: string) => [...ps.values()].every((x) => x.list !== list || x.el.track !== track || x.to <= v.from || x.from >= v.to);
            if (i.track !== undefined) {
              if (!free(i.track)) throw new Error(`${labels.get(i.track)} is not free over "${id}"'s time: give another track, or leave track out`);
              sound.track = i.track;
            } else {
              const t = trackBelow(d, el.track!, free);
              sound.track = t.id;
              if (t.added) newTracks.push(t.id);
            }
          }
          // a row right below it (a layer composition draws later elements on top); in a track composition order follows the tracks
          list.splice(list.indexOf(el), 0, sound);
          el.muted = true;
          added.push(sid);
        }
      });
      return { elements: ids, added, ...(newTracks.length ? { tracks: newTracks } : {}) };
    },
  }),
];
