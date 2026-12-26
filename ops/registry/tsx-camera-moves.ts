// move_camera and look_at on a TSX composition (docs/decisions/camera.md §10; issue 1639): After Effects' camera tools
// as operations, what the preview's camera tool writes when a drag is let go and what agents call. Each is one change
// and one undo at the moment `at`: a value with keyframes gets one there, one without changes where it rests, as the
// transform box writes (tsx-transform.ts). The camera is the one named, or the one filming at `at`. Its eye is worked out
// in its container's space through the layers it follows (parent), then written back in its own; its target is in its
// container's space, as the engine reads it. The geometry is core/camera-moves.ts. Part of the operation registry
// (DP6).
import {
  anglesOf,
  lookAt,
  moved,
  ownOf,
  toWorld,
  worldView,
  type Move as RigMove,
  type Place,
  type Pose,
  type Rig,
  type Vec,
} from '../../core/camera-moves.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { fpsOf } from './tsx-timeline.ts';
import { windowOf } from '../../core/tsx-time.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import type { CameraPlan } from '../../core/parent-space.ts';
import type { FocusRead } from './tsx-camera-focus.ts';
import type { Operation } from '../operation.ts';
import { tsxProps, tsxCameras } from '../tsx-compile.ts';
import { layerRef } from '../../core/tsx-values.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { chainOf, fileOf, parentId, tripleOf } from './tsx-camera.ts';
import { ok } from './tsx-elements.ts';
import { checked } from './tsx-run.ts';
import { setAt } from './tsx-transform.ts';
import { S } from './inputs.ts';
import { refused } from '../../core/error-code.ts';
import { FOCUS_INPUT, focusReads, setFocus } from './tsx-camera-focus.ts';
import type { FocusTo } from '../../core/camera-focus.ts';
import { FOLLOW_INPUT, followCameras, followPoint, followReads, setFollow, type FollowRead } from './tsx-camera-follow.ts';
import type { FollowTo } from '../../core/camera-follow.ts';

const tidy = (n: number) => +n.toFixed(4);
type Found = { tree: TsxTree; el: TsxEl; path: string[]; siblings: TsxEl[] };

/** The camera named, or the one filming the composition at `at`: the last whose time holds it. */
export async function cameraOf(ctx: Context, rel: string, tree: TsxTree, name: string | undefined, at: number): Promise<Found> {
  if (name !== undefined) {
    const f = findElement(tree, name);
    if ('why' in f) throw refused(f);
    if (f.el.tag !== 'Camera') throw new Error(`"${f.el.id}" is a ${f.el.tag}, not a camera`);
    let siblings = tree.root;
    for (const id of f.path.slice(0, -1)) siblings = siblings.find((e) => e.id === id)!.children;
    return { tree, el: f.el, path: f.path, siblings };
  }
  const root = tree.root[0]!;
  const plan = await followCameras(ctx, rel, tree, Math.max(0, Math.round(at * fpsOf(tree))));
  const filming = root.children.find((el) => el.id === plan.active);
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
  const chain = chainOf(f.siblings, parentId(f.el), f.el.id);
  return Promise.all(
    chain.map(async (p) => {
      const num = await propsAt(ctx, rel, p.id, at);
      return {
        x: num('x', 0),
        y: num('y', 0),
        z: num('z', 0),
        rotate: num('rotate', 0),
        scale: num('scale', 1),
        rotateX: num('rotateX', 0),
        rotateY: num('rotateY', 0),
        scaleZ: num('scaleZ', 1),
      };
    }),
  );
}

/** The camera's rig at `at` (its pose in its container, what it follows, its roll and lens), how its eye is written,
 * and how to write a new pose back. */
async function rigOf(ctx: Context, rel: string, f: Found, at: number) {
  if (f.el.attrs.orient !== undefined)
    throw new Error('This Camera follows its path. Edit the position or rotation offsets in TSX, or clear orient before using a manual camera move.');
  const num = await propsAt(ctx, rel, f.el.id, at);
  const lens = num('lens', 0);
  // a camera that follows a layer stands at its offset from where the spring has carried the layer: a move of the eye
  // is a move of the offset, worked out as from a parent that only moves it
  const point = await followPoint(ctx, rel, f.tree, f.el, at);
  if (point && f.path.length !== 2) throw new Error('Move a camera that follows a layer from its own composition.');
  const chain: Place[] = point
    ? [{ x: point[0], y: point[1], z: point[2], rotate: 0, scale: 1, rotateX: 0, rotateY: 0, scaleZ: 1 }]
    : await chainAt(ctx, rel, f, at);
  const position = tripleOf(f.el, 'position');
  const own: Vec = position ?? [num('x', 0), num('y', 0), num('z', lens)];
  const localAngles = { rotateX: num('rotateX', 0), rotateY: num('rotateY', 0), roll: num('roll', 0) };
  const { pose, roll } = worldView(
    chain,
    { eye: own, rotateX: localAngles.rotateX, rotateY: localAngles.rotateY, target: tripleOf(f.el, 'target') },
    localAngles.roll,
  );
  const rig: Rig = { pose, chain, roll, lens, local: localAngles };
  const w = windowOf(f.tree, f.path);
  if ('why' in w) throw refused(w);
  const local = at - w.start;
  const path = f.path.join('/');
  const write = (next: Pose): TsxTree => {
    let tree = f.tree;
    const mine = ownOf(rig, next);
    const eye = mine.eye.map(tidy) as Vec;
    if (position) {
      if (eye.some((v, k) => v !== tidy(own[k]!))) tree = ok(editTree(tree, { edit: 'attr', element: path, attr: 'position', value: `{[${eye.join(', ')}]}` }));
    } else
      (['x', 'y', 'z'] as const).forEach((a, k) => {
        if (eye[k] !== tidy(own[k]!)) tree = setAt(tree, path, a, eye[k]!, local);
      });
    for (const a of ['rotateX', 'rotateY', 'roll'] as const) if (tidy(mine[a]) !== tidy(localAngles[a])) tree = setAt(tree, path, a, tidy(mine[a]), local);
    if (next.target && pose.target && next.target.some((v, k) => tidy(v) !== tidy(pose.target![k]!)))
      tree = ok(editTree(tree, { edit: 'attr', element: path, attr: 'target', value: `{[${next.target.map(tidy).join(', ')}]}` }));
    return tree;
  };
  return { rig, position: !!position, write };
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
  const f = await cameraOf(ctx, rel, readTsx(ctx.project.dir, rel).tree, i.camera, at);
  const { rig, write } = await rigOf(ctx, rel, f, at);
  const next = moved(rig, i as RigMove);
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
  const f = await cameraOf(ctx, rel, readTsx(ctx.project.dir, rel).tree, i.camera, at);
  const points = await Promise.all(
    i.elements.map(async (name) => {
      const el = f.siblings.find((e) => e.id === name);
      if (!el) throw new Error(`"${name}" is not a layer beside the camera "${f.el.id}": a camera looks at layers of its own container`);
      const num = await propsAt(ctx, rel, el.id, at);
      return toWorld(await chainAt(ctx, rel, { el, siblings: f.siblings }, at), [num('x', 0), num('y', 0), num('z', 0)]);
    }),
  );
  const centre = points.reduce((s, p) => [s[0] + p[0] / points.length, s[1] + p[1] / points.length, s[2] + p[2] / points.length] as Vec, [0, 0, 0] as Vec);
  const { rig, write } = await rigOf(ctx, rel, f, at);
  const next = lookAt(rig.pose, centre);
  writeTsxTree(ctx.project.dir, rel, write(next));
  return {
    camera: f.path.slice(1).join('/'),
    at: centre.map(tidy),
    rotateX: tidy(next.rotateX),
    rotateY: tidy(next.rotateY),
    ...(next.target ? { target: next.target.map(tidy) } : {}),
  };
}

/** The camera's rig at `at`, for the preview's camera tool to move it as move_camera will (core/camera-moves.ts). */
export async function cameraRig(ctx: Context, rel: string, i: { composition: string; camera?: string; at?: number; cuts?: boolean }) {
  const at = i.at ?? 0;
  if (i.cuts) return cameraCuts(ctx, rel, i.camera, at);
  const f = await cameraOf(ctx, rel, readTsx(ctx.project.dir, rel).tree, i.camera, at);
  if (f.el.attrs.orient !== undefined) {
    if (f.path.length !== 2) throw new Error('Inspect this path Camera in its own composition.');
    const plan = await tsxCameras(ctx.project.dir, rel, Math.round(at * fpsOf(f.tree)));
    const camera = plan.cameras.find((c) => c.id === f.el.id);
    if (!camera) throw new Error('No path Camera with id ' + f.el.id);
    const { local, world } = camera;
    const { yaw, pitch } = anglesOf(world.forward);
    return {
      camera: camera.id,
      id: camera.id,
      position: f.el.attrs.position !== undefined,
      orient: local.orient,
      pose: { eye: world.eye, target: null, rotateX: pitch, rotateY: yaw },
      chain: await chainAt(ctx, rel, f, plan.at),
      roll: world.roll,
      lens: local.lens,
      local: { rotateX: local.rotateX, rotateY: local.rotateY, roll: local.roll },
    };
  }
  const { rig, position } = await rigOf(ctx, rel, f, at);
  return { camera: f.path.slice(1).join('/'), id: f.el.id, position, ...rig, ...(await lensAndFollowAt(ctx, rel, f, at)) };
}

/** A root camera's focus at `at` (camera_rig's `focus`), as the cuts read it, and its follow when it follows a layer. */
async function lensAndFollowAt(ctx: Context, rel: string, f: Found, at: number) {
  if (f.path.length !== 2) return {};
  const plan = await followCameras(ctx, rel, f.tree, Math.round(at * fpsOf(f.tree)));
  const focus = focusReads(f.tree, plan).find((x) => x.camera === f.el.id);
  const follow = f.el.attrs.follow === undefined ? undefined : followReads(f.tree, plan).find((x) => x.camera === f.el.id);
  return { ...(focus ? { focus } : {}), ...(follow ? { follow } : {}) };
}

/** Which Camera films at `at`, the cuts and gaps, and each camera's local and world pose (one camera: even while
 * another films). */
async function cameraCuts(ctx: Context, rel: string, id: string | undefined, at: number) {
  const tree = readTsx(ctx.project.dir, rel).tree;
  const plan: CameraPlan & { focus?: FocusRead[]; follow?: FollowRead[] } = await followCameras(ctx, rel, tree, Math.round(at * fpsOf(tree)));
  const root = tree.root[0]!;
  plan.focus = focusReads(tree, plan);
  plan.follow = followReads(tree, plan);
  if (id) {
    const chosen = plan.cameras.find((c) => c.id === id || root.id + '/' + c.id === id);
    if (!chosen) throw new Error(`No Camera "${id}". Choose ${plan.cameras.map((c) => c.id).join(', ') || 'one after adding a <Camera> to the file'}.`);
    plan.cameras = [chosen];
    plan.focus = plan.focus.filter((x) => x.camera === chosen.id);
    plan.follow = plan.follow.filter((x) => x.camera === chosen.id);
  }
  for (const c of plan.cameras) {
    const parent = layerRef(root.children.find((x) => x.id === c.id)?.attrs.parent);
    if (parent) c.parent = parent;
  }
  return plan;
}

const COMMON = {
  composition: S.composition,
  camera: { type: 'string', minLength: 1, description: 'The camera: its id (default: the one filming at `at`)' },
  at: { type: 'number', minimum: 0, description: 'The moment, composition seconds (default 0): a value with keyframes gets one there' },
};

export const CAMERA_MOVE_OPERATIONS: Operation[] = [
  {
    name: 'camera_rig',
    fr: 'FR1',
    description:
      'Where a camera stands at a moment, as move_camera works it out: its pose in its container (eye [x, y, z], rotateY, rotateX, target or null), the layers it follows nearest first (each x, y, z, rotateX, rotateY, rotate, scale, scaleZ), local angles, its roll as the frame shows it and its lens (px); position is true when it writes its eye as position. For orient=path the pose follows the path. Edit its position or offsets in TSX before using manual moves. focus: the layer it follows (on, null for a distance), px (the distance in focus along its own view axis, as the engine draws it), how the distance is written, what is parked, and notes on what keeps the focus from showing (aperture 0, not filming). follow (a camera that follows a layer): on, its spring { bounce, duration } (or token), how its offset is written and offsetNow, whether a place is parked, point (where the spring has carried the layer) and eye (point + offset), as the engine draws them.',
    mutates: false,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        ...COMMON,
        cuts: {
          type: 'boolean',
          description:
            "Instead: which camera films at `at` (active), the cuts and gaps with their [start, end) frames, each camera's local and world pose (world.forward), and focus and follow per camera; with camera, that one even while another films",
        },
      },
    },
    positional: ['composition'],
    run: (ctx, i) => cameraRig(ctx, fileOf(ctx, i.composition as string), i as Parameters<typeof cameraRig>[2]),
  },
  {
    name: 'move_camera',
    checkInput(i) {
      const moves = [i.orbit, i.pan, i.dolly, i.focus, i.follow].filter((m) => m !== undefined).length;
      if (moves !== 1) throw new Error('give one of orbit, pan, dolly, focus or follow');
      if (i.about && !i.orbit) throw new Error('about is the point an orbit turns about: give it with orbit');
      if (i.about && i.about.length !== 3) throw new Error('about is a point [x, y, z]');
    },
    fr: 'FR1',
    description:
      "Move a camera as After Effects' camera tools do, in one change: orbit {x, y} turns where it looks by degrees (x right, y up) about a point and keeps looking at it as it did: the point `about` [x, y, z] (default: on its view axis, `lens` ahead, the plane drawn at life size), or its target when it has one. Its eye swings the other way: to move the camera itself to the right and higher, give x and y below 0; pan {x, y} moves it right and down by px as the frame shows them (its own axes, rolled), its target with it; dolly moves it forward along where it looks by px (back when below 0), short of its target. Its eye is worked out through the layers it follows and written in its own space (x, y, z, or position when written so); rotateX and rotateY change for a one-node orbit. A value with keyframes gets one at `at`, one without changes where it rests. A position or target with keyframes or an expression is refused. Answers its new eye, turn and target. A camera that follows a layer moves its offset. follow instead makes its eye follow a layer through a spring, worked out every frame (never baked): a layer id or { on, bounce, duration, offset }; null stops, losing nothing. focus instead changes only where it is sharp: a layer id follows it, null goes back to a distance with nothing lost, a number sets the distance.",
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
          description: 'Degrees its view turns: x right (the eye swings left), y up (the eye goes down)',
        },
        about: {
          type: 'array',
          items: { type: 'number' },
          minItems: 3,
          maxItems: 3,
          description: "With orbit: the point [x, y, z] it turns about, in the camera's container (as camera_rig's pose)",
        },
        pan: {
          type: 'object',
          required: ['x', 'y'],
          properties: { x: { type: 'number' }, y: { type: 'number' } },
          description: 'Px along its own right and down',
        },
        dolly: { type: 'number', description: 'Px forward along where it looks (back when below 0)' },
        focus: FOCUS_INPUT,
        follow: FOLLOW_INPUT,
      },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      const rel = fileOf(ctx, i.composition as string);
      if (i.focus !== undefined)
        return checked(ctx, rel, async () => {
          const at = (i.at as number | undefined) ?? 0;
          const f = await cameraOf(ctx, rel, readTsx(ctx.project.dir, rel).tree, i.camera as string | undefined, at);
          return setFocus(ctx, rel, f, i.focus as FocusTo, at);
        });
      if (i.follow !== undefined)
        return checked(ctx, rel, async () => {
          const at = (i.at as number | undefined) ?? 0;
          const f = await cameraOf(ctx, rel, readTsx(ctx.project.dir, rel).tree, i.camera as string | undefined, at);
          return setFollow(ctx, rel, f, i.follow as FollowTo, at);
        });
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
