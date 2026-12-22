// The transform box on the frame (docs/decisions/timeline.md §7.19, TB35): elements moved, scaled and turned on the frame, or
// their anchor moved, in one change and one undo. A value with keyframes gets one at the moment shown; one without
// changes where it rests. Part of the operation registry (DP6); inputs in core/timeline-edit-rpc.ts.
import { elementOf, mutateComposition, paramTarget } from './editing.ts';
import { MG } from '../project.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { checkBase, find, placeAll } from './timeline-edit.ts';
import { elementParams, paramSegments, withStop, type Stop } from '../../core/params.ts';
import { anchorValue } from '../../core/placement.ts';
import { apply, invert, type Mat, type Pt } from '../../core/preview-boxes.ts';
import type { Doc, Props, Time } from '../../core/types.ts';

type Write = { prop: string; value: number; stops?: Stop[] };

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;

export const TIMELINE_TRANSFORM_OPERATIONS: Operation[] = [
  rpcOperation('transform_elements', {
    fr: 'FR1',
    description:
      "Move, scale or turn elements on the frame as the transform box does, in one change: at (composition seconds) is the moment shown. Each element's position moves by move (frame pixels); scale (a factor), stretch (a TSX composition's: factors along each element's own x and y, its scaleX and scaleY) and rotate (degrees, clockwise) go around pivot (frame pixels; default each element's own anchor), so its position swings around it too; spaces: each element's map from the space its x and y are in to the frame (a camera's at its depth), which move and pivot are worked out in. Or, for one element, anchor puts its anchor at a new place in its own pixels and moves its position to match, so nothing moves on the frame (size: a text's drawn size, as its anchor follows its centre). A value with keyframes gets one at that moment (the one there takes it); one without changes where it rests. Elements inside a group, or not drawn at that moment, or moved by a motion preset or a path, are refused. Or shift (a TSX composition's element in depth, as the preview's axis handles drag it): px added to each element's own x, y and z where they are written, a value with keyframes keyed at that moment, one worked out in the file refused; it goes alone. Or rotate as { x, y, z } (the same, as its rotation rings turn it): degrees added to its own rotateX, rotateY and rotate; it goes alone. Or each: by element, its own move, scale, stretch, rotate and pivot in place of the shared ones (the Studio fits each picked element to the frame by its own size). base: the version it was worked out on (an element changed since is refused, nothing written).",
    mutates: true,
    run(ctx, i) {
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const c = ctx.project.compiled({ composition: i.composition });
      const { fps, bpm } = c.meta;
      const fr = (t: Time) => Math.round(MG.toFrames(t, fps, bpm) + 1e-9);
      const length = raw.meta?.duration !== undefined ? fr(raw.meta.duration) : c.frames;
      const placed = placeAll(raw, fps, bpm, length);
      // JSON has no scaleX or scaleY: it is converted to TSX when opened
      type Own = { move?: { x: number; y: number }; scale?: number; stretch?: unknown; rotate?: number; pivot?: { x: number; y: number } };
      const each = i.each as Record<string, Own> | undefined;
      if (i.stretch || Object.values(each ?? {}).some((c) => c.stretch)) throw new Error('stretch is for a TSX composition');
      if (i.shift) throw new Error('shift is for an element in depth of a TSX composition');
      if (typeof i.rotate === 'object') throw new Error('rotate by x, y and z is for an element in depth of a TSX composition');
      if (each && (i.anchor || i.shift)) throw new Error('each is a change on the frame: anchor goes alone');
      if (i.anchor && i.elements.length !== 1) throw new Error('anchor moves one element’s anchor: give one element');
      if (i.anchor && (i.move || i.scale !== undefined || i.rotate !== undefined))
        throw new Error('anchor goes alone: move, scale and rotate are a change of their own');
      if (!i.anchor && !each && !i.move && i.scale === undefined && !i.rotate) throw new Error('transform_elements takes move, scale, rotate or anchor');
      const at = Math.round(i.at * fps);
      const plans = i.elements.map((ref) => {
        // its own change when `each` gives one (fitting each element to the frame), else the shared one
        const mine: Own = each?.[ref] ?? { move: i.move, scale: i.scale, rotate: typeof i.rotate === 'number' ? i.rotate : undefined, pivot: i.pivot };
        const by = mine.rotate;
        const s = mine.scale ?? 1;
        const turn = ((by ?? 0) * Math.PI) / 180;
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
        const p = find(placed, ref);
        const id = p.el.id;
        if (p.list !== raw.elements) throw new Error(`"${id}" is inside a group: open the group to transform it`);
        // its last moment counts too: a keyframe at its end (the motion path's last square) is moved there
        if (at < p.from || at > p.to) throw new Error(`"${id}" is not drawn at ${i.at}s`);
        const l = paramTarget(c, id, raw);
        const lt = (at - p.from) / fps;
        const { params } = elementParams(l, undefined, fps, c.tokens, [], p.el.anim);
        const now = MG.layerProps(l, lt, c) as Record<string, unknown>;
        const param = (prop: string) => {
          const q = params.find((x) => x.prop === prop);
          if (!q) throw new Error(`"${id}"'s ${prop} is moved by a motion preset or a path: change it there`);
          return q;
        };
        const value = (prop: string, rest: number) => {
          const v = now[prop] ?? param(prop).value;
          return typeof v === 'number' && Number.isFinite(v) ? v : rest;
        };
        const write = (prop: string, v: number, places: number): Write => {
          const q = param(prop) as { stops?: Stop[] };
          return { prop, value: round(v, places), ...(q.stops?.length ? { stops: q.stops } : {}) };
        };
        const x = value('x', 0),
          y = value('y', 0),
          scale = value('scale', 1),
          rotate = value('rotate', 0);
        const writes: Write[] = [];
        if (i.anchor) {
          const size = i.size as { w: number; h: number } | undefined;
          const sized = { ...now, ...(size ? { w: now.w ?? size.w, h: now.h ?? size.h } : {}) };
          const ax = anchorValue('anchorX', sized),
            ay = anchorValue('anchorY', sized);
          if (ax === null || ay === null) throw new Error(`"${id}" sizes itself: give size, its size as drawn`);
          const r = (rotate * Math.PI) / 180;
          const dx = (i.anchor.x - ax) * scale,
            dy = (i.anchor.y - ay) * scale;
          writes.push(
            write('anchorX', i.anchor.x, 2),
            write('anchorY', i.anchor.y, 2),
            write('x', x + Math.cos(r) * dx - Math.sin(r) * dy, 2),
            write('y', y + Math.sin(r) * dx + Math.cos(r) * dy, 2),
          );
        } else {
          // move and pivot on the frame, in the space its x and y are in (a camera's at its depth)
          const space = (i.spaces as Record<string, number[]> | undefined)?.[id] as Mat | undefined;
          const back = space ? invert(space) : null;
          if (space && !back) throw new Error(`"${id}"'s space does not reach the frame (it is flattened to a line)`);
          const pivot: Pt | null = mine.pivot ? (back ? apply(back, [mine.pivot.x, mine.pivot.y]) : [mine.pivot.x, mine.pivot.y]) : null;
          const move: Pt = mine.move
            ? back
              ? [back[0] * mine.move.x + back[2] * mine.move.y, back[1] * mine.move.x + back[3] * mine.move.y]
              : [mine.move.x, mine.move.y]
            : [0, 0];
          const [px, py] = pivot ?? [x, y];
          const [ox, oy] = [x - px, y - py];
          const nx = px + s * (cos * ox - sin * oy) + move[0],
            ny = py + s * (sin * ox + cos * oy) + move[1];
          if (nx !== x) writes.push(write('x', nx, 2));
          if (ny !== y) writes.push(write('y', ny, 2));
          if (s !== 1) writes.push(write('scale', scale * s, 4));
          if (by) writes.push(write('rotate', rotate + by, 2));
        }
        return { id, lt, writes };
      });
      checkBase(ctx.project, i.composition, i.base, (d) =>
        plans.map((p) => {
          const el = MG.elementNames(d).has(p.id) ? elementOf(d, p.id) : null;
          return el && { start: el.start, end: el.end, props: el.props, anim: el.anim };
        }),
      );
      mutateComposition(ctx, i.composition, (d) => {
        for (const p of plans) {
          const el = elementOf(d, p.id);
          for (const w of p.writes) {
            if (!w.stops) {
              el.props = { ...el.props, [w.prop]: w.value } as Props;
              continue;
            }
            const next = withStop(w.stops, p.lt, w.value, fps);
            el.anim = [...(el.anim ?? []).filter((g) => g.prop !== w.prop), ...paramSegments(w.prop, next)];
          }
        }
      });
      return { elements: plans.map((p) => p.id) };
    },
  }),
];
