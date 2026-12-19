// A Camera that follows a layer, through move_camera { follow } and camera_rig (docs/decisions/camera.md §4c; issue
// 627): what the Studio's transform group writes and what agents and MCP read and call, so no camera path is baked into
// keys. A switch is one change and one undo: following a layer parks the place the camera had (x, y, z or position, keys
// and expressions too) in a comment above it and starts centred on the layer at life size (or at the offset given);
// stopping brings the place back as written, or, with nothing parked, writes where the spring has carried it at `at`, so
// the frame there does not change. The plan is core/camera-follow.ts; where the eye is is the engine's own
// (engine/format/src/format/follow.rs). Modelled in formal/camera-follow. Part of the operation registry (DP6).
import { followable, followOf, followPlan, springOf, withParked, SPRING, type Follow, type FollowTo, type Spring } from '../../core/camera-follow.ts';
import { focusable } from '../../core/camera-focus.ts';
import { swapAt } from '../../core/tsx-attr.ts';
import { focusRefusal } from './tsx-camera-focus.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { printTree, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { coded, refused } from '../../core/error-code.ts';
import type { CameraPlan, Vec } from '../../core/parent-space.ts';
import type { Context } from '../context.ts';
import { compileTsx, tsxCameras } from '../tsx-compile.ts';
import { writeTsxTree } from '../tsx-nodes.ts';
import { fpsOf } from './tsx-timeline.ts';
import { setAt } from './tsx-transform.ts';

/** What a camera's follow is at a frame, as camera_rig answers it: the layer followed (null: none), the spring by feel
 * (or its token), how the offset is written and its value, whether a place is parked, where the spring has carried the
 * layer's centre (`point`) and the eye (`eye` = point + offset), and whether it films then. */
export type FollowRead = Omit<Follow, 'spring'> & {
  camera: string;
  spring: Spring | string;
  offsetNow: Vec;
  point: Vec | null;
  eye: Vec;
  filming: boolean;
};

const FOLLOW_CODES = new Set(['unknown-ref', 'measure-cycle', 'camera-follow-conflict']);
type Diagnostic = { code: string; element?: string; param?: string; message: string };
const tidy = (n: number) => +n.toFixed(4);

/** The compiler's refusal of a follow as an error saying what to do: follow another layer, or stop. */
export function followRefusal(diagnostics: Diagnostic[], beside: (camera: string) => string[], any = false): Error | null {
  // a loop is named at whichever measure closes it; a switch that added it is the follow's
  const d = diagnostics.find((x) => FOLLOW_CODES.has(x.code) && (any || x.param === 'follow' || x.code === 'camera-follow-conflict'));
  if (!d) return null;
  const camera = d.element ?? '?';
  return coded(
    'camera/follow_target',
    { camera },
    `Camera "${camera}" follow: ${d.message} (${d.code}). To fix it, follow another layer (move_camera { camera: "${camera}", follow: "<id>" }, one of ${
      beside(camera).join(', ') || 'none'
    }) or stop following (follow: null).`,
  );
}

const besideIn = (tree: TsxTree) => (camera: string) => followable(tree.root[0]?.children ?? [], camera);

/** The composition's cameras at a frame; a follow the compiler refuses comes back as what to do. */
export async function followCameras(ctx: Context, rel: string, tree: TsxTree, frame: number): Promise<CameraPlan> {
  try {
    return await tsxCameras(ctx.project.dir, rel, frame);
  } catch (e) {
    let diagnostics: unknown = null;
    try {
      diagnostics = JSON.parse((e as Error).message);
    } catch {
      throw e;
    }
    const list = Array.isArray(diagnostics) ? (diagnostics as Diagnostic[]) : [];
    // a camera's focus target is refused as its own (tsx-camera-focus.ts)
    throw followRefusal(list, besideIn(tree)) ?? focusRefusal(list, (camera) => focusable(tree.root[0]?.children ?? [], camera)) ?? e;
  }
}

/** Each camera's follow at the plan's frame. */
export function followReads(tree: TsxTree, plan: CameraPlan): FollowRead[] {
  const root = tree.root[0]?.children ?? [];
  return plan.cameras.map((c) => {
    const el = root.find((e) => e.id === c.id);
    const follow = el ? followOf(el) : { on: null, spring: null, offset: 'none' as const, parked: false };
    const offsetNow = c.local.position.map(tidy) as Vec;
    const eye = c.world.eye.map(tidy) as Vec;
    return {
      camera: c.id,
      ...follow,
      spring: follow.spring ?? SPRING,
      offsetNow,
      point: follow.on ? (eye.map((v, k) => tidy(v - offsetNow[k]!)) as Vec) : null,
      eye,
      filming: c.effective.some(([a, b]) => a <= plan.frame && plan.frame < b),
    };
  });
}

/** Where the spring has carried a root camera's layer at `at` (the eye less its own offset), for the camera tools to
 * move it from: null when it follows nothing. */
export async function followPoint(ctx: Context, rel: string, tree: TsxTree, camera: TsxEl, at: number): Promise<Vec | null> {
  if (followOf(camera).on === null) return null;
  const plan = await followCameras(ctx, rel, tree, Math.max(0, Math.round(at * fpsOf(tree))));
  const read = followReads(tree, plan).find((r) => r.camera === camera.id);
  return read?.point ?? null;
}

type Found = { tree: TsxTree; el: TsxEl; path: string[]; siblings: TsxEl[] };

/** move_camera { follow }: follow a layer (its id, or { on, bounce, duration, offset }), or stop (null). */
export async function setFollow(ctx: Context, rel: string, f: Found, to: FollowTo, at: number) {
  const tree = f.tree;
  if (f.path.length !== 2) throw new Error(`Camera "${f.el.id}" is inside a group: follow a layer with a camera of the composition itself`);
  const beside = followable(f.siblings, f.el.id);
  const frame = Math.max(0, Math.round(at * fpsOf(tree)));
  // where it stands now, kept when it stops following with nothing parked
  let eye: Vec | null = null;
  if (to === null && followOf(f.el).on !== null) {
    const plan = await followCameras(ctx, rel, tree, frame).catch(() => null);
    eye = plan?.cameras.find((c) => c.id === f.el.id)?.world.eye ?? null;
  }
  const plan = followPlan(f.el, to, beside, eye);
  if ('why' in plan) throw refused({ why: plan.why, code: plan.code, args: { camera: f.el.id } });
  const answer = (el: TsxEl) => {
    const follow = followOf(el);
    return {
      camera: f.path.slice(1).join('/'),
      follow: follow.on,
      spring: springOf(el.attrs.followSpring) ?? SPRING,
      parked: follow.parked,
      changed: plan.changed,
    };
  };
  if (!plan.changed) return answer(f.el);
  let next: TsxTree = {
    ...tree,
    root: swapAt(tree.root, f.path, (e) => {
      const attrs = { ...e.attrs };
      for (const [k, v] of Object.entries(plan.attrs)) {
        if (v === null) delete attrs[k];
        else attrs[k] = v;
      }
      const out: TsxEl = { ...e, attrs };
      const lead = plan.parked === undefined ? e.lead : withParked(e.lead, plan.parked);
      if (lead) out.lead = lead;
      else delete out.lead;
      return out;
    }),
  };
  if (plan.offset) {
    const w = windowOf(next, f.path);
    if ('why' in w) throw refused(w);
    // a zero x or y is the default: leave it unwritten unless it is written already
    const el = swapFind(next, f.path);
    (['x', 'y', 'z'] as const).forEach((a, k) => {
      const v = tidy(plan.offset![k]!);
      if (el.attrs[a] === undefined && a !== 'z' && v === 0) return;
      next = setAt(next, f.path.join('/'), a, v, at - w.start);
    });
  }
  // checked before it is written, so a layer that would go round says what to do and the file is never left invalid
  const summary = await compileTsx(ctx.project.dir, rel, printTree(next));
  const before = new Set(((await compileTsx(ctx.project.dir, rel)).diagnostics ?? []).map((d) => d.code + d.message));
  const added = (summary.diagnostics ?? []).filter((d) => d.severity === 'error' && !before.has(d.code + d.message));
  const why = followRefusal(added as Diagnostic[], () => beside, true);
  if (why) throw why;
  writeTsxTree(ctx.project.dir, rel, next);
  return answer(swapFind(next, f.path));
}

function swapFind(tree: TsxTree, path: string[]): TsxEl {
  let found = tree.root;
  let el: TsxEl | undefined;
  for (const id of path) {
    el = found.find((e) => e.id === id);
    found = el?.children ?? [];
  }
  return el!;
}

export const FOLLOW_INPUT = {
  type: ['string', 'null', 'object'],
  properties: {
    on: { type: 'string', minLength: 1, description: 'The layer to follow, by id' },
    bounce: { type: 'number', minimum: 0, exclusiveMaximum: 1, description: 'The spring: 0 settles without passing, higher swings past (default 0)' },
    duration: { type: 'number', exclusiveMinimum: 0, maximum: 60, description: 'The spring: seconds it takes to feel settled (default 0.5)' },
    offset: {
      type: 'array',
      items: { type: 'number' },
      minItems: 3,
      maxItems: 3,
      description: 'Px [x, y, z] from the layer’s centre (default [0, 0, lens]: centred, life size)',
    },
  },
  required: ['on'],
  description:
    'Instead of a move: the camera’s eye follows a layer beside it through a spring the engine works out every frame, so no path is baked into keys. A layer id, or { on, bounce, duration, offset }, follows it (the place it had is kept, never lost, and it starts centred on the layer at life size unless offset is given; its x, y, z are then the offset); null stops following and brings back the place it had, or keeps where it stands at `at`.',
};
