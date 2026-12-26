// Camera and null layers of a TSX composition (docs/decisions/camera.md, task 7; issue 1637): add_camera, add_null and
// set_parent, what the timeline's 新建 › 摄像机 and 空对象 and its parent picker write, and agents call the same. A camera
// is added framing the composition exactly as it is drawn now (its eye at the frame's centre, `lens` ahead of the plane
// drawn at life size), so adding one changes nothing until it moves; on top of the other cameras, so it is the one
// filming where its time holds. Linking a layer to a parent keeps it where it is, as After Effects' parent pick whip
// does: its own values are worked out again in the parent's space. Each one change, one undo. Part of the operation
// registry (DP6).
import { controlSchema, linkValue } from './tsx-link.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { freeId, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { layerRef, sourceOf, valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { tsxOf } from './tsx-read.ts';
import { checked } from './tsx-run.ts';
import { reparent, type Place, type Vec } from '../../core/parent-space.ts';
import { S } from './inputs.ts';
import { coded, refused } from '../../core/error-code.ts';
import { layerOnly } from '../../core/tsx-tracks.ts';

const PLACED = ['x', 'y', 'z', 'rotate', 'scale', 'rotateX', 'rotateY', 'scaleZ'] as const;
const DEFAULT: Place = { x: 0, y: 0, z: 0, rotate: 0, scale: 1, rotateX: 0, rotateY: 0, scaleZ: 1 };

const tidy = (n: number) => +n.toFixed(4);

/** The composition's TSX file, or why there is none. */
export function fileOf(ctx: Context, composition: string): string {
  const rel = tsxOf(ctx, { composition });
  if (!rel)
    throw coded(
      'composition/missing',
      { name: composition },
      `no TSX composition "${composition}": cameras and nulls are layers of a composition written in TSX`,
    );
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
  layerOnly(tree, `a ${want}`);
  const root = tree.root[0]!;
  const taken = new Set(root.children.map((c) => c.id));
  if (id !== undefined && taken.has(id)) throw coded('element/taken', { id }, `there is already an element "${id}"`);
  const length = rootNumber(root, 'duration', 0);
  if (time.at !== undefined && length && time.at >= length) throw new Error(`at ${time.at} s is past the end of the composition (${length} s)`);
  if (time.dur !== undefined && time.dur <= 0) throw new Error('dur must be above 0');
  const own = { ...attrs, ...(time.at ? { start: tidy(time.at) } : {}), ...(time.dur !== undefined ? { duration: tidy(time.dur) } : {}) };
  const made = id ?? freeId(want, taken);
  const written = Object.fromEntries(Object.entries(own).map(([k, v]) => [k, attrSource(v)]));
  tree = ok(
    editTree(tree, {
      edit: 'add',
      parent: root.id,
      element: { tag, id: made, attrs: written },
      at: tag === 'Null' && attrs.controls ? 0 : root.children.length,
    }),
  );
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

export function addNull(ctx: Context, i: { composition: string; id?: string; controls?: Record<string, unknown>; x?: number; y?: number; z?: number } & Timed) {
  const rel = fileOf(ctx, i.composition);
  const root = readTsx(ctx.project.dir, rel).tree.root[0]!;
  const at = { x: i.x ?? tidy(rootNumber(root, 'width', 1920) / 2), y: i.y ?? tidy(rootNumber(root, 'height', 1080) / 2), ...(i.z ? { z: i.z } : {}) };
  if (i.controls && (i.at || i.dur !== undefined)) throw Error('Controls need the composition clock');
  return addLayer(ctx, rel, 'Null', 'null', i.id, i.controls ? { ...at, controls: i.controls } : at, i);
}

const TRIPLE = /^\{\s*\[\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*\]\s*\}$/i;

/** A point written as `{[x, y, z]}`, null when not written, or why it cannot be moved here. */
export function tripleOf(el: TsxEl, attr: string): Vec | null {
  const src = el.attrs[attr];
  if (src === undefined) return null;
  const m = TRIPLE.exec(src.trim());
  if (!m) throw new Error(`"${el.id}"'s ${attr} moves (keyframes, a path or an expression): change it in the file or on its keys`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function parentId(el: TsxEl) {
  const id = layerRef(el.attrs.parent);
  if (!id && el.attrs.parent !== undefined) throw Error('Expected a single parent for ' + el.id);
  return id;
}

/** Its place as plain numbers, or which value moves so it has no one place to keep. */
function placeOf(el: TsxEl, width: number): Place | { moves: string } {
  const out = { ...DEFAULT };
  const position = tripleOf(el, 'position');
  if (position) [out.x, out.y, out.z] = position;
  for (const a of PLACED) {
    if (position && (a === 'x' || a === 'y' || a === 'z')) continue;
    const attr = el.tag === 'Camera' && a === 'rotate' ? 'roll' : a;
    const src = el.attrs[attr];
    if (src === undefined) {
      if (a === 'z' && el.tag === 'Camera' && el.attrs.lens !== undefined) {
        const lens = valueOf(el.attrs.lens);
        if (lens.kind === 'number') out.z = lens.n;
        else if (lens.kind === 'text' && /^[0-9.]+mm$/.test(lens.text)) out.z = (Number(lens.text.slice(0, -2)) * width) / 36;
        else return { moves: 'lens' };
      }
      continue;
    }
    const v = valueOf(src);
    if (v.kind !== 'number') return { moves: a };
    out[a] = v.n;
  }
  return out;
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
    id = parentId(el);
  }
  return out;
}

export function setParent(ctx: Context, i: { composition: string; element: string; parent: string | null; keep?: boolean }) {
  const rel = fileOf(ctx, i.composition);
  let tree: TsxTree = readTsx(ctx.project.dir, rel).tree;
  const found = findElement(tree, i.element);
  if ('why' in found) throw refused(found);
  const el = found.el;
  // the container it is in, whose layers it may follow
  let siblings = tree.root;
  for (const id of found.path.slice(0, -1)) siblings = siblings.find((e) => e.id === id)!.children;
  const name = found.path.slice(1).join('/');
  const before = parentId(el) ?? null;
  if (before === i.parent) return { element: name, parent: i.parent, kept: [] as string[] };
  const next = chainOf(siblings, i.parent ?? undefined, el.id);
  const kept: string[] = [];
  if (i.keep !== false) {
    const width = rootNumber(tree.root[0]!, 'width', 1920);
    const read = (p: TsxEl) => {
      const place = placeOf(p, width);
      if ('moves' in place) throw new Error(`"${p.id}" moves (its ${place.moves} is not one number), so "${el.id}" has no one place to keep: give keep false`);
      return place;
    };
    const own = read(el);
    const camera = el.tag === 'Camera';
    const local = reparent(
      own,
      chainOf(siblings, before ?? undefined, el.id).map(read),
      next.map(read),
      camera,
      el.attrs.target !== undefined || el.attrs.orient !== undefined,
    );
    if (el.attrs.position !== undefined) {
      const eye = [local.x, local.y, local.z].map(tidy);
      if (eye.some((v, k) => v !== tidy([own.x, own.y, own.z][k]!))) {
        tree = ok(editTree(tree, { edit: 'attr', element: found.path.join('/'), attr: 'position', value: `{[${eye.join(', ')}]}` }));
        kept.push('position');
      }
    }
    for (const a of PLACED) {
      if (el.attrs.position !== undefined && (a === 'x' || a === 'y' || a === 'z')) continue;
      if (camera && (a === 'scaleZ' || a === 'scale')) continue;
      const attr = camera && a === 'rotate' ? 'roll' : a;
      const n = tidy(local[a]);
      if (tidy(own[a]) === n) continue;
      // A camera's missing z stands at lens, so an explicit zero must survive.
      const value = n === DEFAULT[a] && !(camera && a === 'z') ? null : sourceOf({ kind: 'number', n });
      tree = ok(editTree(tree, { edit: 'attr', element: found.path.join('/'), attr, value }));
      kept.push(attr);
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
  linkValue,
  {
    name: 'add_camera',
    fr: 'FR1',
    description:
      "Add a camera layer (<Camera>) to a TSX composition, as After Effects' New › Camera: a one-node camera whose eye is over the frame's centre, `lens` mm on a 36 mm film (default 50) ahead of the plane drawn at life size, so it frames the composition exactly as drawn now and changes nothing until it moves. It goes on top of the other cameras, so it is the one filming while its time (at, dur) holds; with it every layer not `fixed` is in depth: placed by its z, turned in depth by rotateX and rotateY. Move it with set_props/edit_elements (x, y, z, rotateX, rotateY, roll, orient or target, focusDistance, aperture) or follow a null with set_parent (docs/decisions/camera.md). Answers its id.",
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
      "Add a null layer (<Null>) to a TSX composition, as After Effects' null object: never drawn, a place other layers follow through set_parent (parent a camera first, then key rotateY or rotateX on the null to orbit), and where a rig keeps its controls. At the frame's centre unless x, y, z are given. Answers its id.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        id: { type: 'string', description: 'Its id (default: "null", or the next free one)' },
        controls: controlSchema,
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
      "Link a layer of a TSX composition to a parent, or unlink it (parent null), as After Effects' parent pick whip: it then moves, turns and scales with that layer of the same container (never its opacity or time). By default it stays where it is: its position, 3D rotation (roll for cameras) and scale are worked out again in the parent's space (kept lists those written); that needs them, and the parents', as plain numbers, else give keep false to link it as written. A link that would go round is refused with its chain.",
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
