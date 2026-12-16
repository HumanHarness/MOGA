// move_camera and look_at on a TSX composition (docs/decisions/camera.md §10; issue 1639): After Effects' camera tools
// as operations, what the preview's camera tool writes when a drag is let go and what agents call. Each is one change
// and one undo at the moment `at`: a value with keyframes gets one there, one without changes where it rests, as the
// transform box writes (tsx-transform.ts). The camera is the one named, or the one filming at `at`. Its eye is worked out
// in its container's space through the layers it follows (parent), then written back in its own; its target is in its
// container's space, as the engine reads it. The geometry is core/camera-moves.ts. Part of the operation registry
// (DP6).
import { ahead, dolly, lookAt, orbit, pan, type Pose, type Vec } from '../../core/camera-moves.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { windowOf } from '../../core/tsx-time.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import { tsxProps } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { carry, chainOf, fileOf, uncarry, type Place } from './tsx-camera.ts';
import { ok } from './tsx-elements.ts';
import { checked } from './tsx-ops.ts';
import { setAt } from './tsx-transform.ts';
import { S } from './inputs.ts';

const tidy = (n: number) => +n.toFixed(4);
const TRIPLE = /^\{\s*\[\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*,\s*(-?[\d.]+(?:e-?\d+)?)\s*\]\s*\}$/i;

/** A point written as `{[x, y, z]}`, null when not written, or why it cannot be moved here. */
function tripleOf(el: TsxEl, attr: string): Vec | null {
  const src = el.attrs[attr];
  if (src === undefined) return null;
  const m = TRIPLE.exec(src.trim());
  if (!m) throw new Error(`"${el.id}"'s ${attr} moves (keyframes, a path or an expression): change it in the file or on its keys`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

type Found = { tree: TsxTree; el: TsxEl; path: string[]; siblings: TsxEl[] };

/** The camera named, or the one filming the composition at `at`: the last whose time holds it. */
function cameraOf(tree: TsxTree, name: string | undefined, at: number): Found {
  if (name !== undefined) {
    const f = findElement(tree, name);
    if ('why' in f) throw new Error(f.why);
    if (f.el.tag !== 'Camera') throw new Error(`"${f.el.id}" is a ${f.el.tag}, not a camera`);
    let siblings = tree.root;
    for (const id of f.path.slice(0, -1)) siblings = siblings.find((e) => e.id === id)!.children;
    return { tree, el: f.el, path: f.path, siblings };
  }
  const root = tree.root[0]!;
  const filming = [...root.children].reverse().find((c) => {
    if (c.tag !== 'Camera') return false;
    const w = windowOf(tree, [root.id, c.id]);
    return !('why' in w) && at >= w.start && at < w.end;
  });
  if (!filming) throw new Error(`no camera films the composition at ${at} s: add one with add_camera, or name one`);
  return { tree, el: filming, path: [root.id, filming.id], siblings: root.children };
}

/** Its values at `at` as the engine works them out. */
async function propsAt(ctx: Context, rel: string, id: string, at: number) {
  const props = await tsxProps(ctx.project.dir, rel, id, at);
  if (!props || 'diagnostics' in props) throw new Error(`${rel} does not compile, or has no element ${id}`);
  return (n: string, d: number) => {
    const v = props.find((p) => p.name === n)?.value;
    return typeof v === 'number' ? v : d;
  };
}

/** The layers `el` follows, nearest first, each at its place at `at`. */
async function chainAt(ctx: Context, rel: string, f: { el: TsxEl; siblings: TsxEl[] }, at: number): Promise<Place[]> {
  const up = f.el.attrs.parent === undefined ? null : valueOf(f.el.attrs.parent);
  const chain = chainOf(f.siblings, up?.kind === 'text' ? up.text : undefined, f.el.id);
  return Promise.all(
    chain.map(async (p) => {
      const num = await propsAt(ctx, rel, p.id, at);
      return { x: num('x', 0), y: num('y', 0), z: num('z', 0), rotate: num('rotate', 0), scale: num('scale', 1) };
    }),
  );
}

const PLAIN = { rotate: 0, scale: 1 };
const toWorld = (chain: Place[], p: Vec): Vec => {
  const w = chain.reduce((q, up) => carry(up, q), { x: p[0], y: p[1], z: p[2], ...PLAIN });
  return [w.x, w.y, w.z];
};
const toOwn = (chain: Place[], p: Vec): Vec => {
  const o = [...chain].reverse().reduce((q, up) => uncarry(up, q), { x: p[0], y: p[1], z: p[2], ...PLAIN });
  return [o.x, o.y, o.z];
};

/** The camera's pose at `at` in its container, and how to write a new one back. */
async function poseOf(ctx: Context, rel: string, f: Found, at: number) {
  const num = await propsAt(ctx, rel, f.el.id, at);
  const lens = num('lens', 0);
  const chain = await chainAt(ctx, rel, f, at);
  const position = tripleOf(f.el, 'position');
  const own: Vec = position ?? [num('x', 0), num('y', 0), num('z', lens)];
  // turned as the frame shows it: its roll and every turn of what it follows (the engine's carry of roll)
  const roll = chain.reduce((sum, up) => sum + up.rotate, num('roll', 0));
  const pose: Pose = { eye: toWorld(chain, own), rotateY: num('rotateY', 0), rotateX: num('rotateX', 0), target: tripleOf(f.el, 'target') };
  const w = windowOf(f.tree, f.path);
  if ('why' in w) throw new Error(w.why);
  const local = at - w.start;
  const path = f.path.join('/');
  const write = (next: Pose): TsxTree => {
    let tree = f.tree;
    const eye = toOwn(chain, next.eye).map(tidy) as Vec;
    if (position) {
      if (eye.some((v, k) => v !== tidy(own[k]!))) tree = ok(editTree(tree, { edit: 'attr', element: path, attr: 'position', value: `{[${eye.join(', ')}]}` }));
    } else
      (['x', 'y', 'z'] as const).forEach((a, k) => {
        if (eye[k] !== tidy(own[k]!)) tree = setAt(tree, path, a, eye[k]!, local);
      });
    if (tidy(next.rotateY) !== tidy(pose.rotateY)) tree = setAt(tree, path, 'rotateY', next.rotateY, local);
    if (tidy(next.rotateX) !== tidy(pose.rotateX)) tree = setAt(tree, path, 'rotateX', next.rotateX, local);
    if (next.target && pose.target && next.target.some((v, k) => tidy(v) !== tidy(pose.target![k]!)))
      tree = ok(editTree(tree, { edit: 'attr', element: path, attr: 'target', value: `{[${next.target.map(tidy).join(', ')}]}` }));
    return tree;
  };
  return { pose, lens, roll, write };
}

type Move = {
  composition: string;
  camera?: string;
  at?: number;
  orbit?: { x: number; y: number };
  about?: number[];
  pan?: { x: number; y: number };
  dolly?: number;
};

export async function moveCamera(ctx: Context, rel: string, i: Move) {
  const at = i.at ?? 0;
  const moves = [i.orbit, i.pan, i.dolly].filter((m) => m !== undefined).length;
  if (moves !== 1) throw new Error('give one of orbit, pan or dolly');
  if (i.about && !i.orbit) throw new Error('about is the point an orbit turns about: give it with orbit');
  if (i.about && i.about.length !== 3) throw new Error('about is a point [x, y, z]');
  const f = cameraOf(readTsx(ctx.project.dir, rel).tree, i.camera, at);
  const { pose, lens, roll, write } = await poseOf(ctx, rel, f, at);
  const next = i.orbit
    ? orbit(pose, { yaw: i.orbit.x, pitch: i.orbit.y }, (i.about as Vec | undefined) ?? ahead(pose, lens))
    : i.pan
      ? pan(pose, i.pan.x, i.pan.y, roll)
      : dolly(pose, i.dolly!);
  writeTsxTree(ctx.project.dir, rel, write(next));
  return {
    camera: f.path.slice(1).join('/'),
    eye: next.eye.map(tidy),
    rotateX: tidy(next.rotateX),
    rotateY: tidy(next.rotateY),
    ...(next.target ? { target: next.target.map(tidy) } : {}),
  };
}

export async function lookAtElements(ctx: Context, rel: string, i: { composition: string; camera?: string; at?: number; elements: string[] }) {
  const at = i.at ?? 0;
  if (!i.elements.length) throw new Error('give the elements to look at');
  const f = cameraOf(readTsx(ctx.project.dir, rel).tree, i.camera, at);
  const points = await Promise.all(
    i.elements.map(async (name) => {
      const el = f.siblings.find((e) => e.id === name);
      if (!el) throw new Error(`"${name}" is not a layer beside the camera "${f.el.id}": a camera looks at layers of its own container`);
      const num = await propsAt(ctx, rel, el.id, at);
      return toWorld(await chainAt(ctx, rel, { el, siblings: f.siblings }, at), [num('x', 0), num('y', 0), num('z', 0)]);
    }),
  );
  const centre = points.reduce((s, p) => [s[0] + p[0] / points.length, s[1] + p[1] / points.length, s[2] + p[2] / points.length] as Vec, [0, 0, 0] as Vec);
  const { pose, write } = await poseOf(ctx, rel, f, at);
  const next = lookAt(pose, centre);
  writeTsxTree(ctx.project.dir, rel, write(next));
  return {
    camera: f.path.slice(1).join('/'),
    at: centre.map(tidy),
    rotateX: tidy(next.rotateX),
    rotateY: tidy(next.rotateY),
    ...(next.target ? { target: next.target.map(tidy) } : {}),
  };
}

const COMMON = {
  composition: S.composition,
  camera: { type: 'string', description: 'The camera: its id (default: the one filming at `at`)' },
  at: { type: 'number', minimum: 0, description: 'The moment, composition seconds (default 0): a value with keyframes gets one there' },
};

export const CAMERA_MOVE_OPERATIONS: Operation[] = [
  {
    name: 'move_camera',
    fr: 'FR1',
    description:
      "Move a camera as After Effects' camera tools do, in one change: orbit {x, y} turns it by degrees (x right, y up) about a point and keeps looking at it as it did, the point `about` [x, y, z] (default: on its view axis, `lens` ahead, the plane drawn at life size), or its target when it has one; pan {x, y} moves it right and down by px as the frame shows them (its own axes, rolled), its target with it; dolly moves it forward along where it looks by px (back when below 0), short of its target. Its eye is worked out through the layers it follows and written in its own space (x, y, z, or position when written so); rotateX and rotateY change for a one-node orbit. A value with keyframes gets one at `at`, one without changes where it rests. A position or target with keyframes or an expression is refused. Answers its new eye, turn and target.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        ...COMMON,
        orbit: {
          type: 'object',
          required: ['x', 'y'],
          properties: { x: { type: 'number' }, y: { type: 'number' } },
          description: 'Degrees: x turns right, y up',
        },
        about: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3, description: 'With orbit: the point [x, y, z] it turns about' },
        pan: {
          type: 'object',
          required: ['x', 'y'],
          properties: { x: { type: 'number' }, y: { type: 'number' } },
          description: 'Px along its own right and down',
        },
        dolly: { type: 'number', description: 'Px forward along where it looks (back when below 0)' },
      },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      const rel = fileOf(ctx, i.composition as string);
      return checked(ctx, rel, () => moveCamera(ctx, rel, i as Move));
    },
  },
  {
    name: 'look_at',
    fr: 'FR1',
    description:
      "Aim a camera at elements, as After Effects' Look at Selected Layers, in one change: at the centre of their places (worked out through the layers they follow) at `at`, a two-node camera's target moves there, a one-node camera turns (rotateY, rotateX) to face it; its eye stays. The elements are layers of the camera's own container. Answers the point and its new turn or target.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'elements'],
      properties: { ...COMMON, elements: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'The layers to look at, by id' } },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      const rel = fileOf(ctx, i.composition as string);
      return checked(ctx, rel, () => lookAtElements(ctx, rel, i as Parameters<typeof lookAtElements>[2]));
    },
  },
];
