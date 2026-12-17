// set_speed on a TSX composition (docs/decisions/media.md#speed; issue 1795): a clip played at another constant speed,
// what the Studio's speed control and its 0.5×–5× steps write and what agents call. One change and one undo; the tree
// edit is core/tsx-speed.ts. Part of the operation registry (DP6).
import { setSpeed, MAX_SPEED, type SpeedKeep } from '../../core/tsx-speed.ts';
import { isClock, windowOf } from '../../core/tsx-time.ts';
import { findElement } from '../../core/tsx-attr.ts';
import type { Operation } from '../operation.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { fileOf } from './tsx-camera.ts';
import { checked } from './tsx-ops.ts';

export const SPEED_OPERATIONS: Operation[] = [
  {
    name: 'set_speed',
    fr: 'FR1',
    description: `Play a video element at another constant speed (0 to ${MAX_SPEED}: 2 is twice as fast, 0.5 half, 0 one still frame), as an editor's speed control does. keep "source" (default) shows the same stretch of its file, so it ends sooner or later: its time group's duration changes and its keyframes are drawn together or apart with it (After Effects' time stretch); keep "duration" keeps its length and shows more or less of the file. A speed that changes over time is keyframes on its speed (edit_elements keyframes speed: its source time is the speed integrated over time, so a ramp eases and a stretch at 0 holds a frame), and a remapped time is its time; both are refused here. Answers its window and speed.`,
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'element', 'speed'],
      properties: {
        composition: { type: 'string', description: 'The composition (written in TSX)' },
        element: { type: 'string', description: 'The video element, by id' },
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
];
