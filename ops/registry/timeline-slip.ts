// Slipping on the timeline (docs/decisions/timeline.md §5): an element that plays a source (a video, a sound, a
// composition it shows) keeps its place and length on the timeline, and shows another stretch of its source; Alt-drag
// in the Studio. Part of the operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import fs from 'node:fs';
import path from 'node:path';
import { mutateComposition } from './editing.ts';
import { MG, type Project } from '../project.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { measureMedia } from '../media-info.ts';
import { trackLabels, trackNumber } from '../../core/tracks.ts';
import { checkBase, find, placeAll } from './timeline-edit.ts';
import type { Doc, Layer, Time } from '../../core/types.ts';
import { coded } from '../../core/error-code.ts';

const SOURCES = new Set(['video', 'audio', 'composition']);

/** How long an element's source runs (seconds), when that can be told: a media file measured, a composition's own length. */
async function sourceLength(p: Project, el: Layer): Promise<number | null> {
  if (el.type === 'composition' && typeof el.props?.composition === 'string') {
    const c = p.compiled({ composition: el.props.composition });
    return c.frames / c.meta.fps;
  }
  const src = el.props?.src;
  if (typeof src !== 'string') return null;
  const file = path.isAbsolute(src) ? src : path.join(p.dir, ...src.split('/'));
  if (!fs.existsSync(file)) return null;
  try {
    return (await measureMedia(file)).duration ?? null;
  } catch {
    return null;
  }
}

export const TIMELINE_SLIP_OPERATIONS: Operation[] = [
  rpcOperation('slip_elements', {
    fr: 'FR1',
    description:
      "Slip elements that play a source (a video, a sound, a composition it shows) as an Alt-drag does: each keeps its place and length on the timeline and shows its source from by frames later (negative: earlier), its in moving by as much (times its rate). Refused before the source starts or past its end, for an element that plays no source, a keyframed in, and a locked element or track. base: the version it was worked out on. Answers each element's new in (seconds).",
    mutates: true,
    async run(ctx, i) {
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = raw.meta?.duration !== undefined ? fr(raw.meta.duration) : c.frames;
      const placed = placeAll(raw, fps, bpm, length);
      const labels = trackLabels(raw.tracks ?? []);
      const lockedTrack = new Set((raw.tracks ?? []).filter((t) => t.locked).map((t) => t.id));
      const ids = [...new Set(i.elements.map((ref) => find(placed, ref).el.id))];
      const plan = await Promise.all(
        ids.map(async (id) => {
          const { el, from, to } = placed.get(id)!;
          if (!SOURCES.has(el.type ?? '')) throw new Error(`"${id}" plays no source (a video, a sound or a composition): there is nothing to slip`);
          if (el.locked) throw coded('element/locked', { id }, `"${id}" is locked: unlock it first (set_layers locked false)`);
          if (el.track !== undefined && lockedTrack.has(el.track))
            throw coded(
              'element/on_locked_track',
              { id, n: trackNumber(raw.tracks ?? [], el.track) },
              `"${id}" is on ${labels.get(el.track)}, which is locked`,
            );
          if ((el.anim ?? []).some((s) => s.prop === 'in')) throw new Error(`"${id}" has its in keyframed: change those keyframes instead`);
          const rate = Number(el.props?.rate ?? 1);
          const was = Number(el.props?.in ?? 0);
          const now = Math.round((was + (i.by / fps) * rate) * 1000) / 1000;
          if (now < 0)
            throw new Error(
              `"${id}" would show its source from before its start (in ${now} s; it can slip ${Math.floor((was / rate) * fps)} frames earlier at most)`,
            );
          const len = await sourceLength(ctx.project, el);
          const needs = ((to - from) / fps) * rate;
          if (len !== null && now + needs > len + 1e-6)
            throw new Error(
              `"${id}" would run past the end of its source (${len} s long; it can slip ${Math.max(0, Math.floor(((len - needs - was) / rate) * fps))} frames later at most)`,
            );
          return { id, now };
        }),
      );
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, (doc) => ids.map((id) => placeAll(doc, fps, bpm, length).get(id)?.el.props?.in ?? null));
        const ps = placeAll(d, fps, bpm, length);
        for (const { id, now } of plan) {
          const el = ps.get(id)!.el;
          el.props = { ...el.props, in: now };
        }
      });
      return { elements: plan.map(({ id, now }) => ({ element: id, in: now })) };
    },
  }),
];
