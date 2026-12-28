import { rigControls } from '../../core/tsx-inputs.ts';
// Element edits of a TSX composition (compositions/<name>.tsx), step 4 batch 2: set_param and set_props as tree edits of
// the file. A value is an attribute: set where it rests (its source written), or at a moment, where its keyframe list
// takes it (core/tsx-values.ts) and the list's keyframes move, ease or go (core/tsx-time.ts). Same inputs as on a JSON
// composition; what a JSON element alone has (a camera, an asset's props) is refused or left out. Part of the
// operation registry (DP6).
import { protectDriven } from '../../core/tsx-mapping.ts';
import { setAttr, findElement } from '../../core/tsx-attr.ts';
import { timeEdit } from '../../core/tsx-time.ts';
import { fpsOf, type TsxTree } from '../../core/tsx-tree.ts';
import { instanceAttrs, keyable, trackKind } from '../../core/tsx-inputs.ts';
import { resolveKeyAt } from '../../core/keyframe-domain.ts';
import { fitKeys, insertKey, type NoFit } from '../../core/tsx-key-motion.ts';
import { atWritten, keyAt, sourceOf, valueOf, type Stop } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { nodeAttr } from './tsx-timeline.ts';
import { coded, refused } from '../../core/error-code.ts';

/** Where a composition placed in another goes: by the middle of its frame, which it is scaled and turned about as a
 * picture or a film is, and nothing of it moved (#2727). Nothing for one whose size is not a written number. */
export function byItsMiddle({ width, height }: { width?: number; height?: number }): Record<string, number> {
  if (width === undefined || height === undefined) return {};
  const [x, y] = [width / 2, height / 2];
  return { x, y, anchorX: x, anchorY: y };
}

/** A value as the operations take it (JSON) written as an attribute's source: a text as "text", anything else as an
 * expression; a keyframe list as the file writes one, its times in frames of `frames` when it is given
 * (core/tsx-values.ts framesOf). */
export function attrSource(v: unknown, frames?: number): string {
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number' || typeof v === 'boolean') return `{${v}}`;
  if (Array.isArray(v) && v.length && v.every((s) => s && typeof s === 'object' && 'at' in s && 'value' in s)) {
    // Position and target paths carry vector stops and optional spatial handles.
    if (v.some((s) => Array.isArray(s.value)))
      return (
        '{[' +
        v
          .map(
            (s) =>
              '{ at: ' +
              JSON.stringify(atWritten(s.at, frames)) +
              ', value: ' +
              JSON.stringify(s.value) +
              (s.ease === undefined ? '' : ', ease: ' + JSON.stringify(s.ease)) +
              (s.path
                ? ', path: { ' +
                  ['in', 'out']
                    .filter((k) => s.path[k])
                    .map((k) => k + ': ' + JSON.stringify(s.path[k]))
                    .join(', ') +
                  ' }'
                : '') +
              ' }',
          )
          .join(',') +
        ']}'
      );
    const stops = v as Stop[];
    return sourceOf({ kind: 'keys', stops, numeric: stops.every((s) => typeof s.value === 'number'), frames });
  }
  return `{${JSON.stringify(v)}}`;
}

export const ok = (w: ReturnType<typeof setAttr>): TsxTree => {
  if (!w.ok) throw refused(w);
  return w.tree;
};

export type SetParamInput = {
  element: string;
  name?: string;
  names?: string[];
  value?: unknown;
  t?: number;
  ts?: number[];
  to?: number;
  ease?: unknown;
  remove?: boolean;
  split?: boolean;
  fit?: unknown;
};

/** set_param on a TSX composition: `name` is the attribute (element_params' name). Without t, where it rests; with t
 * (seconds from the element's start), its keyframe there: set, made (the first starts the list), moved (to), eased
 * (ease, or ts and ease) or taken away (remove). */
export function tsxSetParam(ctx: Context, rel: string, i: SetParamInput) {
  const names = i.names ?? (i.name !== undefined ? [i.name] : []);
  if (!names.length) throw coded('input/invalid', {}, 'set_param takes name (or names, to move several keyframes)');
  let tree = readTsx(ctx.project.dir, rel).tree;
  const f = findElement(tree, i.element);
  if ('why' in f) throw refused(f);
  if (i.fit || i.split) {
    if (names.length > 1 || i.value !== undefined || i.remove || i.to !== undefined || i.ease !== undefined || (i.fit && i.split))
      throw coded('input/invalid', {}, 'split and fit each take one name, and no value, remove, to or ease');
    const got = keepingMotion(tree, f.path.join('/'), names[0]!, i);
    const w = writeTsxTree(ctx.project.dir, rel, got.tree);
    return { path: w.path, element: f.el.id, names, ...got.answer };
  }
  // each name an attribute of the element, or `node/attr` of a node inside it
  const where = (name: string) => nodeAttr(tree, f.path.join('/'), name);
  if (i.remove || i.to !== undefined || (i.ease !== undefined && i.value === undefined)) {
    const at = i.ts ?? (typeof i.t === 'number' ? [i.t] : []);
    if (!at.length) throw coded('input/invalid', {}, 'remove, to and ease take t: the moment of the keyframe');
    if (i.ease !== undefined && typeof i.ease !== 'string' && !Array.isArray(i.ease))
      throw coded('key/invalid_ease', {}, 'on a TSX composition an ease is a name or [x1, y1, x2, y2]');
    for (const name of names) {
      const { element, attr } = where(name);
      const w = timeEdit(tree, {
        edit: 'keys',
        element,
        attr,
        at,
        ...(i.remove ? { remove: true } : i.to !== undefined ? { move: i.to - at[0]! } : { ease: i.ease as string | number[] }),
      });
      tree = ok(w);
    }
  } else {
    if (names.length > 1) throw coded('input/invalid', {}, 'names is for moving several keyframes: give t and to');
    if (i.value === undefined) throw coded('input/invalid', {}, 'set_param takes a value (or t with remove, to or ease)');
    const { element, attr, el } = where(names[0]!);
    const src = instanceAttrs(el, tree)[attr];
    const fps = fpsOf(tree);
    const now = src === undefined ? null : valueOf(src, fps);
    if ((now?.kind === 'source' && !rigControls(el)[attr]?.type.startsWith('point')) || now?.kind === 'ref')
      throw coded('key/written', { attr }, `${attr} has a formula, path or binding. Edit its source to preserve the track.`);
    if (i.t === undefined) {
      if (now?.kind === 'keys') throw coded('key/need_time', { attr }, `${attr} has keyframes: give t, the moment to set`);
      tree = ok(setAttr(tree, element, attr, attrSource(i.value)));
    } else {
      if (!['number', 'boolean', 'string'].includes(typeof i.value))
        throw coded('param/invalid_value', { name: attr }, 'a keyframe holds a number, boolean, colour or text');
      const kind = trackKind(tree, el, attr, src ?? attrSource(i.value));
      if (!kind || !keyable(el.tag, attr)) throw coded('key/not_keyable', { attr }, attr + ' cannot be keyframed');
      if (typeof i.value !== (kind === 'boolean' || kind === 'number' ? kind : 'string'))
        throw coded('param/invalid_value', { name: attr }, attr + ' requires ' + kind);
      const at = resolveKeyAt(el.tag, attr, i.t, fps);
      if (!at.ok) throw refused(at.refusal);
      const stops: Stop[] = now?.kind === 'keys' ? keyAt(now.stops, at.at, i.value as Stop['value']) : [{ at: at.at, value: i.value as Stop['value'] }];
      tree = ok(setAttr(tree, element, attr, attrSource(stops, now?.kind === 'keys' ? now.frames : undefined)));
    }
  }
  const w = writeTsxTree(ctx.project.dir, rel, tree);
  return { path: w.path, element: f.el.id, names };
}

/** set_param split and fit: a keyframe added where the value already is, or a run of keyframes made fewer. */
function keepingMotion(tree: TsxTree, path: string, name: string, i: SetParamInput): { tree: TsxTree; answer: object } {
  const { element, attr, el } = nodeAttr(tree, path, name);
  const src = instanceAttrs(el, tree)[attr];
  const fps = fpsOf(tree);
  const now = src === undefined ? null : valueOf(src, fps);
  if (now?.kind !== 'keys') throw coded('key/missing', { attr }, `${attr} has no keyframes that can be split or fitted`);
  const geometric = el.tag === 'Camera' && attr === 'zoom';
  const write = (stops: Stop[]) => ok(setAttr(tree, element, attr, attrSource(stops, now.frames)));
  if (i.fit) {
    const ask = i.fit as Parameters<typeof fitKeys>[2];
    const r = geometric ? { why: 'jump' as const } : fitKeys(now.stops, fps, ask);
    if ('why' in r) throw coded('key/no_fit', {}, `cannot fit ${attr}: ${NO_FIT[r.why]}`);
    return { tree: write(r.stops), answer: { fitted: r.fitted, missed_by: +r.missed.toPrecision(3) } };
  }
  if (i.t === undefined) throw coded('input/invalid', {}, 'split takes t: the moment of the new keyframe');
  const at = resolveKeyAt(el.tag, attr, i.t, fps);
  if (!at.ok) throw refused(at.refusal);
  const next = insertKey(now.stops, at.at, geometric);
  if (!next) throw coded('key/eased_split', {}, `the curve of ${attr} at ${i.t}s has no exact halves (a spring or a named curve): set the value at t instead`);
  return { tree: next === now.stops ? tree : write(next), answer: {} };
}
const NO_FIT: Record<NoFit, string> = {
  numbers: 'only a number has keyframes to fit',
  run: 'from and to name keyframes of it, with at least one between them',
  jump: 'its run holds, steps or jumps; fit the stretch on one side of it',
  tolerance: 'no fit stays within the tolerance',
};

/** set_props on a TSX composition: each prop an attribute written (null takes it away), in one change. */
export function tsxSetProps(
  ctx: Context,
  rel: string,
  i: { element?: string; props?: Record<string, unknown>; elements?: { element: string; props: Record<string, unknown> }[] },
) {
  const each = i.elements ?? (i.element && i.props ? [{ element: i.element, props: i.props }] : []);
  if (!each.length) throw new Error('set_props takes element and props, or elements: [{ element, props }]');
  let tree = readTsx(ctx.project.dir, rel).tree;
  for (const x of each)
    for (const [attr, v] of Object.entries(x.props)) {
      const f = findElement(tree, x.element);
      if ('why' in f) throw refused(f);
      protectDriven(f.el.attrs[attr], attr);
      if (v === null && !(attr in f.el.attrs)) continue;
      tree = ok(setAttr(tree, f.path.join('/'), attr, v === null ? null : attrSource(v)));
    }
  const w = writeTsxTree(ctx.project.dir, rel, tree);
  return { path: w.path, elements: each.map((x) => x.element) };
}
