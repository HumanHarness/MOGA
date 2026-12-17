// set_speed and freeze_frame on a TSX composition (docs/decisions/media.md#speed, #freeze; issues 1795, 1796): a clip
// played at another constant speed, what the Studio's speed control and its 0.5×–5× steps write, and a frame held inside
// a clip, what the timeline's clip menu writes; agents call both. One change and one undo each; the tree edits are
// core/tsx-speed.ts and core/tsx-freeze.ts. Part of the operation registry (DP6).
import { freezeFrame, MAX_HOLD } from '../../core/tsx-freeze.ts';
import { setSpeed, MAX_SPEED, type SpeedKeep } from '../../core/tsx-speed.ts';
import { isClock, windowOf } from '../../core/tsx-time.ts';
import { findElement } from '../../core/tsx-attr.ts';
import type { Operation } from '../operation.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { fileOf } from './tsx-camera.ts';
import { checked } from './tsx-ops.ts';
import { fpsOf, seconds } from './tsx-timeline.ts';

export const SPEED_OPERATIONS: Operation[] = [
  {
    name: 'set_speed',
    fr: 'FR1',
    description: `Play a video or audio element at another constant speed (0 to ${MAX_SPEED}: 2 is twice as fast, 0.5 half, 0 one still frame), as an editor's speed control does. keep "source" (default) shows the same stretch of its file, so it ends sooner or later: its time group's duration changes and its keyframes are drawn together or apart with it (After Effects' time stretch); keep "duration" keeps its length and shows more or less of the file. A speed that changes over time is keyframes on its speed (edit_elements keyframes speed: its source time is the speed integrated over time, so a ramp eases and a stretch at 0 holds a frame), and a remapped time is its time; both are refused here. Answers its window and speed.`,
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'element', 'speed'],
      properties: {
        composition: { type: 'string', description: 'The composition (written in TSX)' },
        element: { type: 'string', description: 'The video or audio element, by id' },
        speed: { type: 'number', minimum: 0, maximum: MAX_SPEED, description: '1 as recorded, 2 twice as fast, 0.5 half, 0 a still frame' },
        keep: { type: 'string', enum: ['source', 'duration'], description: 'What stays: the stretch of the file it shows (default), or its length' },
      },
    },
    positional: ['composition', 'element', 'speed'],
    run: (ctx, i) => {
      const rel = fileOf(ctx, i.composition as string);
      return checked(ctx, rel, () => {
        const { tree } = readTsx(ctx.project.dir, rel);
        const r = setSpeed(tree, i.element as string, Number(i.speed), (i.keep as SpeedKeep | undefined) ?? 'source');
        if (!r.ok) throw new Error(r.why);
        writeTsxTree(ctx.project.dir, rel, r.tree);
        const f = findElement(r.tree, i.element as string);
        if ('why' in f) throw new Error(f.why);
        const up = f.path.slice(0, -1);
        const holder = up.length > 1 ? findElement(r.tree, up.join('/')) : null;
        const w = windowOf(r.tree, holder && !('why' in holder) && isClock(holder.el) ? up : f.path);
        return { element: f.el.id, speed: Number(i.speed), ...('why' in w ? {} : { start: +w.start.toFixed(6), end: +w.end.toFixed(6) }) };
      });
    },
  },
  {
    name: 'freeze_frame',
    fr: 'FR1',
    description: `Hold the frame a video element shows at a time (at, on the composition's clock: seconds or "48f") for duration seconds (default 2, up to ${MAX_HOLD}), as an editor's frame hold does: a clip of the same file at speed 0 is cut in there, and what the video showed after that moment comes on that much later. At the video's first frame the whole video comes on later; at its end (at its last frame or after) its last frame is held after it and nothing moves. Only that video moves: other elements keep their times. Refused on a video whose speed is keyed or whose time is remapped (hold a frame there with a stretch of speed 0, or two keyframes of the same time). Answers the held clip's element and window, and the element that came on later.`,
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'element', 'at'],
      properties: {
        composition: { type: 'string', description: 'The composition (written in TSX)' },
        element: { type: 'string', description: 'The video element, by id' },
        at: { type: ['number', 'string'], description: 'The frame to hold: a time on the composition clock, seconds or frames ("48f")' },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: MAX_HOLD, description: 'How long it is held, in seconds (default 2)' },
      },
    },
    positional: ['composition', 'element', 'at'],
    run: (ctx, i) => {
      const rel = fileOf(ctx, i.composition as string);
      return checked(ctx, rel, () => {
        const { tree } = readTsx(ctx.project.dir, rel);
        const fps = fpsOf(tree);
        const r = freezeFrame(tree, i.element as string, seconds(i.at as number | string, fps), i.duration === undefined ? 2 : Number(i.duration));
        if ('why' in r) throw new Error(r.why);
        writeTsxTree(ctx.project.dir, rel, r.tree);
        const g = findElement(r.tree, r.group);
        const w = 'why' in g ? g : windowOf(r.tree, g.path);
        return { element: r.element, ...('why' in w ? {} : { start: +w.start.toFixed(6), end: +w.end.toFixed(6) }), later: r.later };
      });
    },
  },
];
