// Camera and null layers of a TSX composition (docs/decisions/camera.md, task 7; issue 1637): add_camera, add_null and
// set_parent, what the timeline's 新建 › 摄像机 and 空对象 and its parent picker write, and agents call the same. A camera
// is added framing the composition exactly as it is drawn now (its eye at the frame's centre, `lens` ahead of the plane
// drawn at life size), so adding one changes nothing until it moves; on top of the other cameras, so it is the one
// filming where its time holds. Linking a layer to a parent keeps it where it is, as After Effects' parent pick whip
// does: its own values are worked out again in the parent's space. Each one change, one undo. Part of the operation
// registry (DP6).
import { editTree } from '../../core/tsx-edits.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { freeId, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { sourceOf, valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { tsxOf } from './tsx-read.ts';
import { checked } from './tsx-ops.ts';
import { S } from './inputs.ts';

const tidy = (n: number) => +n.toFixed(4);

/** The composition's TSX file, or why there is none. */
export function fileOf(ctx: Context, composition: string): string {
  const rel = tsxOf(ctx, { composition });
  if (!rel) throw new Error(`no TSX composition "${composition}": cameras and nulls are layers of a composition written in TSX`);
  return rel;
}

/** A number the root writes as a literal, else `or`. */
function rootNumber(root: TsxEl, attr: string, or: number) {
  const v = root.attrs[attr] === undefined ? null : valueOf(root.attrs[attr]);
  return v?.kind === 'number' ? v.n : or;
}

type Timed = { at?: number; dur?: number };

/** A layer added on top of the composition's root, with its time when given (start, duration in seconds). */
function addLayer(ctx: Context, rel: string, tag: string, want: string, id: string | undefined, attrs: Record<string, unknown>, time: Timed) {
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  const root = tree.root[0]!;
  const taken = new Set(root.children.map((c) => c.id));
  if (id !== undefined && taken.has(id)) throw new Error(`there is already an element "${id}"`);
  const length = rootNumber(root, 'duration', 0);
  if (time.at !== undefined && length && time.at >= length) throw new Error(`at ${time.at} s is past the end of the composition (${length} s)`);
  if (time.dur !== undefined && time.dur <= 0) throw new Error('dur must be above 0');
  const own = { ...attrs, ...(time.at ? { start: tidy(time.at) } : {}), ...(time.dur !== undefined ? { duration: tidy(time.dur) } : {}) };
  const made = id ?? freeId(want, taken);
  const written = Object.fromEntries(Object.entries(own).map(([k, v]) => [k, attrSource(v)]));
  tree = ok(editTree(tree, { edit: 'add', parent: root.id, element: { tag, id: made, attrs: written }, at: root.children.length }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { element: made };
}

export function addCamera(ctx: Context, i: { composition: string; id?: string; lens?: number } & Timed) {
  const rel = fileOf(ctx, i.composition);
  const root = readTsx(ctx.project.dir, rel).tree.root[0]!;
  const [w, h] = [rootNumber(root, 'width', 1920), rootNumber(root, 'height', 1080)];
  const mm = i.lens ?? 50;
  if (!(mm > 0 && mm <= 2000)) throw new Error('lens is a focal length in mm, above 0 to 2000');
  // its eye over the frame's centre, `lens` in front of the plane drawn at life size (z defaults to lens): the frame
  // as it is drawn now
  return addLayer(ctx, rel, 'Camera', 'camera', i.id, { x: tidy(w / 2), y: tidy(h / 2), lens: `${mm}mm` }, i);
}

export function addNull(ctx: Context, i: { composition: string; id?: string; x?: number; y?: number; z?: number } & Timed) {
  const rel = fileOf(ctx, i.composition);
  const root = readTsx(ctx.project.dir, rel).tree.root[0]!;
  const at = { x: i.x ?? tidy(rootNumber(root, 'width', 1920) / 2), y: i.y ?? tidy(rootNumber(root, 'height', 1080) / 2), ...(i.z ? { z: i.z } : {}) };
  return addLayer(ctx, rel, 'Null', 'null', i.id, at, i);
}

/** A layer's place as its parent carries it (the engine's Node::carry): x, y, z, its turn and its scale. */
export type Place = { x: number; y: number; z: number; rotate: number; scale: number };
const PLACED = ['x', 'y', 'z', 'rotate', 'scale'] as const;
const DEFAULT: Place = { x: 0, y: 0, z: 0, rotate: 0, scale: 1 };

/** Its place as plain numbers, or which value moves (keyframes, an expression) so it has no one place to keep. */
function placeOf(el: TsxEl): Place | { moves: string } {
  if (el.attrs.position !== undefined) return { moves: 'position' };
  const out = { ...DEFAULT };
  for (const a of PLACED) {
    if (el.attrs[a] === undefined) continue;
    const v = valueOf(el.attrs[a]);
    if (v.kind !== 'number') return { moves: a };
    out[a] = v.n;
  }
  return out;
}

/** A place in `p`'s space carried into its container's (one step of Node::carry). */
export function carry(p: Place, q: Place): Place {
  const [s, c] = [Math.sin((p.rotate * Math.PI) / 180), Math.cos((p.rotate * Math.PI) / 180)];
  const [x, y] = [q.x * p.scale, q.y * p.scale];
  return { x: p.x + x * c - y * s, y: p.y + x * s + y * c, z: p.z + q.z * p.scale, rotate: q.rotate + p.rotate, scale: q.scale * p.scale };
}

/** A place in the container's space taken into `p`'s: the inverse of carry. */
export function uncarry(p: Place, q: Place): Place {
  if (p.scale === 0) throw new Error('the parent is scaled to 0, so nothing can be kept in its space');
  const [s, c] = [Math.sin((p.rotate * Math.PI) / 180), Math.cos((p.rotate * Math.PI) / 180)];
  const [dx, dy] = [q.x - p.x, q.y - p.y];
  return { x: (dx * c + dy * s) / p.scale, y: (-dx * s + dy * c) / p.scale, z: (q.z - p.z) / p.scale, rotate: q.rotate - p.rotate, scale: q.scale / p.scale };
}

/** The parent chain of `id` among `siblings`, nearest first; refused when it loops. */
export function chainOf(siblings: TsxEl[], first: string | undefined, child: string): TsxEl[] {
  const out: TsxEl[] = [];
  for (let id = first; id !== undefined;) {
    if (id === child || out.some((e) => e.id === id))
      throw new Error(`"${child}" cannot follow "${first}": ${[child, ...out.map((e) => e.id), id].join(' → ')} would go round`);
    const el = siblings.find((e) => e.id === id);
    if (!el) throw new Error(`"${id}" is not a layer beside "${child}": a parent is a layer of the same container`);
    out.push(el);
    const up = el.attrs.parent === undefined ? null : valueOf(el.attrs.parent);
    id = up?.kind === 'text' ? up.text : undefined;
  }
  return out;
}

const worldThrough = (chain: TsxEl[], own: Place, who: string): Place =>
  chain.reduce((q, p) => {
    const place = placeOf(p);
    if ('moves' in place) throw new Error(`"${p.id}" moves (its ${place.moves} is not one number), so "${who}" has no one place to keep: give keep false`);
    return carry(place, q);
  }, own);

export function setParent(ctx: Context, i: { composition: string; element: string; parent: string | null; keep?: boolean }) {
  const rel = fileOf(ctx, i.composition);
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  const found = findElement(tree, i.element);
  if ('why' in found) throw new Error(found.why);
  const el = found.el;
  // the container it is in, whose layers it may follow
  let siblings = tree.root;
  for (const id of found.path.slice(0, -1)) siblings = siblings.find((e) => e.id === id)!.children;
  const name = found.path.slice(1).join('/');
  const was = el.attrs.parent === undefined ? null : valueOf(el.attrs.parent);
  const before = was?.kind === 'text' ? was.text : null;
  if (before === i.parent) return { element: name, parent: i.parent, kept: [] as string[] };
  const next = chainOf(siblings, i.parent ?? undefined, el.id);
  const kept: string[] = [];
  if (i.keep !== false) {
    const own = placeOf(el);
    if ('moves' in own) throw new Error(`"${el.id}"'s ${own.moves} is not one number, so it has no one place to keep: give keep false`);
    const world = worldThrough(chainOf(siblings, before ?? undefined, el.id), own, el.id);
    // into the new chain's space, from its top down
    const local = [...next].reverse().reduce((q, p) => {
      const place = placeOf(p);
      if ('moves' in place) throw new Error(`"${p.id}" moves (its ${place.moves} is not one number), so "${el.id}" has no one place to keep: give keep false`);
      return uncarry(place, q);
    }, world);
    for (const a of PLACED) {
      const n = tidy(local[a]);
      if (tidy(own[a]) === n) continue;
      // back at its default it is taken away, as the file would write it
      const src = n === DEFAULT[a] ? null : sourceOf({ kind: 'number', n });
      tree = ok(editTree(tree, { edit: 'attr', element: found.path.join('/'), attr: a, value: src }));
      kept.push(a);
    }
  }
  tree = ok(editTree(tree, { edit: 'attr', element: found.path.join('/'), attr: 'parent', value: i.parent === null ? null : attrSource(i.parent) }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { element: name, parent: i.parent, kept };
}

const TIME = {
  at: { type: 'number', minimum: 0, description: 'When it starts, seconds of the composition (default 0)' },
  dur: { type: 'number', exclusiveMinimum: 0, description: 'How long it lasts, seconds (default: to the end of the composition)' },
};

export const CAMERA_OPERATIONS: Operation[] = [
  {
    name: 'add_camera',
    fr: 'FR1',
    description:
      "Add a camera layer (<Camera>) to a TSX composition, as After Effects' New › Camera: a one-node camera whose eye is over the frame's centre, `lens` mm on a 36 mm film (default 50) ahead of the plane drawn at life size, so it frames the composition exactly as drawn now and changes nothing until it moves. It goes on top of the other cameras, so it is the one filming while its time (at, dur) holds; with it every layer not `fixed` is in depth: placed by its z, turned in depth by rotateX and rotateY. Move it with set_props/edit_elements (x, y, z, rotateX, rotateY, roll, target, focusDistance, aperture) or follow a null with set_parent (docs/decisions/camera.md). Answers its id.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        id: { type: 'string', description: 'Its id (default: "camera", or the next free one)' },
        lens: { type: 'number', exclusiveMinimum: 0, maximum: 2000, description: 'Focal length in mm on a 36 mm film (default 50)' },
        ...TIME,
      },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      const rel = fileOf(ctx, i.composition);
      return checked(ctx, rel, () => addCamera(ctx, i as Parameters<typeof addCamera>[1]));
    },
  },
  {
    name: 'add_null',
    fr: 'FR1',
    description:
      "Add a null layer (<Null>) to a TSX composition, as After Effects' null object: never drawn, a place other layers follow through set_parent (a camera parented to a null turned on rotate orbits with it), and where a rig keeps its controls. At the frame's centre unless x, y, z are given. Answers its id.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        id: { type: 'string', description: 'Its id (default: "null", or the next free one)' },
        x: { type: 'number' },
        y: { type: 'number' },
        z: { type: 'number' },
        ...TIME,
      },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      const rel = fileOf(ctx, i.composition);
      return checked(ctx, rel, () => addNull(ctx, i as Parameters<typeof addNull>[1]));
    },
  },
  {
    name: 'set_parent',
    fr: 'FR1',
    description:
      "Link a layer of a TSX composition to a parent, or unlink it (parent null), as After Effects' parent pick whip: it then moves, turns and scales with that layer of the same container (never its opacity or time). By default it stays where it is: its x, y, z, rotate and scale are worked out again in the parent's space (kept lists those written); that needs them, and the parents', as plain numbers, else give keep false to link it as written. A link that would go round is refused with its chain.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'element', 'parent'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: 'The layer: its id, or where ids repeat its path of ids (shot/card)' },
        parent: { type: ['string', 'null'], description: 'The id of a layer beside it to follow; null to follow none' },
        keep: { type: 'boolean', description: 'Keep it where it is (default true); false links it as written' },
      },
    },
    positional: ['composition', 'element', 'parent'],
    run: (ctx, i) => {
      const rel = fileOf(ctx, i.composition);
      return checked(ctx, rel, () => setParent(ctx, i as Parameters<typeof setParent>[1]));
    },
  },
];
