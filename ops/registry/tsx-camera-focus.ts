// A Camera's focus through move_camera { focus } and camera_rig (docs/decisions/camera.md §4b; issue 2001): what the
// Studio's lens group writes and what agents and MCP read and call. A switch is one change and one undo: following a
// subject parks a written distance (keys and expressions too) in a comment above the camera, and clearing the subject
// brings it back as written; with nothing parked, the distance it resolves to at `at` is kept, so the frame there does
// not change. Focus never moves the camera: only focusOn, focusDistance and that comment are written. The plan is
// core/camera-focus.ts; the distance read is the engine's own (engine/format/src/format/cameras.rs focus_distance).
// Modelled in formal/camera-focus. Part of the operation registry (DP6).
import { focusable, focusOf, focusPlan, withParked, type Focus, type FocusTo } from '../../core/camera-focus.ts';
import { swapAt } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { printTree, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { coded, refused } from '../../core/error-code.ts';
import type { CameraPlan } from '../../core/parent-space.ts';
import type { Context } from '../context.ts';
import { compileTsx, tsxCameras } from '../tsx-compile.ts';
import { writeTsxTree } from '../tsx-nodes.ts';
import { fpsOf } from './tsx-timeline.ts';
import { setAt } from './tsx-transform.ts';

/** What a camera's focus is at a frame, as camera_rig answers it: the subject followed (null: a distance), the
 * distance in px along its own view axis as the engine works it out, how that distance is written, what is parked,
 * whether it films then, and what keeps the focus from showing. */
export type FocusRead = Focus & { camera: string; px: number; filming: boolean; notes: string[] };

const FOCUS_CODES = new Set(['unknown-ref', 'measure-cycle', 'camera-focus-conflict']);
type Diagnostic = { code: string; element?: string; param?: string; message: string };

/** The compiler's refusal of a focus as an error saying what to do: follow another layer, or go back to a distance. */
export function focusRefusal(diagnostics: Diagnostic[], beside: (camera: string) => string[]): Error | null {
  const d = diagnostics.find((x) => FOCUS_CODES.has(x.code) && (x.param === 'focusOn' || x.code === 'camera-focus-conflict'));
  if (!d) return null;
  const camera = d.element ?? '?';
  const fix =
    d.code === 'camera-focus-conflict'
      ? `keep one: move_camera { camera: "${camera}", focus: null } keeps its distance, or focus: "<id>" follows a layer`
      : `follow another layer (move_camera { camera: "${camera}", focus: "<id>" }, one of ${beside(camera).join(', ') || 'none'}) or go back to a distance (focus: null)`;
  return coded('camera/focus_target', { camera }, `Camera "${camera}" focus: ${d.message} (${d.code}). To fix it, ${fix}.`);
}

/** The ids of the layers beside a camera of the root, which it may follow. */
const besideIn = (tree: TsxTree) => (camera: string) => focusable(tree.root[0]?.children ?? [], camera);

/** The composition's cameras at a frame; a focus the compiler refuses comes back as what to do. */
export async function camerasAt(ctx: Context, rel: string, tree: TsxTree, frame: number): Promise<CameraPlan> {
  try {
    return await tsxCameras(ctx.project.dir, rel, frame);
  } catch (e) {
    let diagnostics: Diagnostic[] | null = null;
    try {
      diagnostics = JSON.parse((e as Error).message) as Diagnostic[];
    } catch {
      throw e;
    }
    throw focusRefusal(Array.isArray(diagnostics) ? diagnostics : [], besideIn(tree)) ?? e;
  }
}

const onSwitch = (src: string | undefined) => {
  const v = src === undefined ? null : valueOf(src);
  return v?.kind === 'switch' && v.on;
};

/** Each camera's focus at the plan's frame. */
export function focusReads(tree: TsxTree, plan: CameraPlan): FocusRead[] {
  const root = tree.root[0]?.children ?? [];
  return plan.cameras.map((c) => {
    const el = root.find((e) => e.id === c.id);
    const focus = el ? focusOf(el) : { on: null, distance: 'lens' as const, parked: null };
    const notes: string[] = [];
    const filming = c.effective.some(([a, b]) => a <= plan.frame && plan.frame < b);
    if (!(c.local.aperture > 0))
      notes.push('aperture is 0: every depth is drawn sharp, so focus changes nothing on screen; give aperture (px; f-stop = lens / aperture) to see it');
    if (c.local.focusDistance <= 0) notes.push('the focus is at or behind the eye: everything in front of the camera is out of focus');
    if (!filming) notes.push(plan.active ? `"${plan.active}" films this frame: this camera's focus shows only where it films` : 'no camera films this frame');
    const subject = focus.on ? root.find((e) => e.id === focus.on) : undefined;
    if (subject && (onSwitch(subject.attrs.fixed) || subject.attrs.threeD === '{false}'))
      notes.push(`"${subject.id}" is drawn flat over the frame: it is never blurred, though its distance still sets the focus`);
    return { camera: c.id, ...focus, px: +c.local.focusDistance.toFixed(4), filming, notes };
  });
}

/** move_camera { focus }: follow a subject (its id), stop following (null), or a distance in px (keyed at `at` when
 * the distance has keys). The camera's pose is never written. */
export async function setFocus(ctx: Context, rel: string, f: { tree: TsxTree; el: TsxEl; path: string[]; siblings: TsxEl[] }, to: FocusTo, at: number) {
  const tree = f.tree;
  const beside = focusable(f.siblings, f.el.id);
  // the distance it resolves to now, for a subject cleared with nothing parked (a camera of the root only: the plan's)
  let now: number | null = null;
  if (to === null && f.path.length === 2) {
    const plan = await camerasAt(ctx, rel, tree, Math.max(0, Math.round(at * fpsOf(tree)))).catch(() => null);
    now = plan?.cameras.find((c) => c.id === f.el.id)?.local.focusDistance ?? null;
  }
  const plan = focusPlan(f.el, to, beside, now);
  if ('why' in plan) throw refused({ why: plan.why, code: plan.code, args: { camera: f.el.id } });
  const answer = (el: TsxEl) => {
    const focus = focusOf(el);
    return { camera: f.path.slice(1).join('/'), focus: focus.on, distance: focus.distance, parked: focus.parked, changed: plan.changed };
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
      const lead = withParked(e.lead, plan.parked);
      const out: TsxEl = { ...e, attrs };
      if (lead) out.lead = lead;
      else delete out.lead;
      return out;
    }),
  };
  if (plan.key !== undefined) {
    const w = windowOf(next, f.path);
    if ('why' in w) throw refused(w);
    next = setAt(next, f.path.join('/'), 'focusDistance', plan.key, at - w.start);
  }
  // checked before it is written, so a subject that would go round says what to do and the file is never left invalid
  const summary = await compileTsx(ctx.project.dir, rel, printTree(next));
  const before = new Set(((await compileTsx(ctx.project.dir, rel)).diagnostics ?? []).map((d) => d.code + d.message));
  const added = (summary.diagnostics ?? []).filter((d) => d.severity === 'error' && !before.has(d.code + d.message));
  const why = focusRefusal(added as Diagnostic[], () => beside);
  if (why) throw why;
  writeTsxTree(ctx.project.dir, rel, next);
  let found = next.root;
  let el: TsxEl | undefined;
  for (const id of f.path) {
    el = found.find((e) => e.id === id);
    found = el?.children ?? [];
  }
  return answer(el!);
}

export const FOCUS_INPUT = {
  type: ['string', 'null', 'number'],
  description:
    'Instead of a move: where it focuses, never where it stands or looks. A layer id beside it follows that layer (focusOn) at its distance along this camera’s view axis; null stops following and brings back the distance it had (or keeps the one it resolves to at `at`); a number is the distance in px (keyed at `at` when the distance has keyframes). A keyed or worked-out distance is kept, never lost, while a layer is followed.',
};
