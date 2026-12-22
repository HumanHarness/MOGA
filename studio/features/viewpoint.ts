// The preview's viewpoint (#1769; docs/decisions/camera.md §10 "Viewpoints"; core/viewpoint.ts): what the preview shows a
// depth space from. One preview, one mode of it: the camera filming (the default, what renders) or the front, left,
// top or a free viewpoint of the Studio's own, chosen in the preview's tools menu. A viewpoint is the Studio's state
// alone, kept per window and per composition (each tab its own), never in a project file, never in a render; the
// camera layers stay the document's. The native stage draws from it (stage-view.tsx passes `stageViewpoint`, read in
// the markup), and measures boxes, hits and the axis handles' projection from it, so an element edited there is read
// through the view the person sees; each viewpoint has a number the stage says back with what it measured, and nothing
// measured from another is taken (axis-gizmo.tsx). With a viewpoint on, the camera tools move it, not the camera:
// nothing is written (camera-tool.tsx, viewDrag). Choosing another viewpoint ends the gesture on the frame first, as a
// tab switch does (frame-gesture.ts leave), so a drag never goes on in a view it was not pressed in
// (formal/frame-gesture/Viewpoint.tla).
import { untracked } from 'nsh';
import {
  fitted,
  moveView,
  openingOf,
  pathFrames,
  engineView,
  type CameraPoses,
  type Seeing,
  type ViewMove,
  type ViewName,
  type Viewpoint,
} from '../../core/viewpoint.ts';
import { scoped, scopedComputed } from '../scope';
import { playhead, timelineComposition } from '../store';
import { frameOwner } from './frame-owner';
import { measure } from './preview-stage';
import { previewFormat } from './preview-format';
import { rows } from './timeline-rows';
import { nativeStageShown } from './stage-page';
import type { StageViewpoint } from './native-stage';

/** Each composition's viewpoint in this window: which one is on, the ones opened (kept as they were left), and the
 * number of its last change. */
type Kept = { seeing: Seeing; views: Partial<Record<ViewName, Viewpoint>>; n: number };
const kept = scoped<Record<string, Kept>>({});
let changes = 0;

/** Whether the composition shown can be seen from elsewhere: it has a camera, on the native stage (the one that draws
 * from a viewpoint; the web version's stage draws its cameras only). */
export const viewable = () =>
  // a track composition is fixed 2D: no camera to look past (camera-tool.tsx hasCamera)
  nativeStageShown() && rows()?.layout !== 'tracks' && !!rows()?.rows.some((r) => r.tsx?.tag === 'Camera');

const keptNow = () => {
  const c = timelineComposition();
  return c && viewable() ? kept()[c] : undefined;
};
/** What the preview shows the composition from now. */
export const seeing = scopedComputed((): Seeing => keptNow()?.seeing ?? 'camera');
/** The viewpoint on now, or none (the camera films). */
export const viewNow = scopedComputed((): Viewpoint | null => {
  const k = keptNow();
  return k && k.seeing !== 'camera' ? (k.views[k.seeing] ?? null) : null;
});
/** The number of the viewpoint on now (0: never changed): what the stage says back with what it measured. */
export const viewpointN = scopedComputed(() => keptNow()?.n ?? 0);
/** What the native stage draws from (native-stage.tsx `viewpoint`), read in the markup: none, its cameras film. */
export const stageViewpoint = (): StageViewpoint => {
  const v = viewNow();
  return { n: viewpointN(), view: v ? engineView(v) : null };
};

function keep(c: string, next: Omit<Kept, 'n'>) {
  kept.set({ ...untracked(kept), [c]: { ...next, n: ++changes } });
}

/** Sets the viewpoint `name` of the composition shown to `v` (a drag of it), on now. */
export function setView(name: ViewName, v: Viewpoint) {
  const c = untracked(timelineComposition);
  const k = c && untracked(kept)[c];
  if (!c || !k) return;
  keep(c, { seeing: name, views: { ...k.views, [name]: v } });
}

/** Where every camera stands at `frames` of the composition shown, asked of its stage. */
export async function posesAt(frames: number[]): Promise<CameraPoses | null> {
  return (await measure('poses', { frames }))?.poses ?? null;
}

/** The frames of the composition shown, and the one the playhead is on (tracked: the overlay follows the playhead). */
export function framesNow() {
  const f = previewFormat();
  const fps = f && 'fps' in f && f.fps > 0 ? f.fps : 30;
  const total = Math.max(1, Math.round((f?.duration ?? 1) * fps));
  return { fps, total, at: Math.min(total - 1, Math.max(0, Math.floor(playhead() * fps + 1e-6))) };
}

/** The viewpoint chosen (the tools menu): the gesture on the frame ends first, written as drawn where it began, as
 * before a tab switch. A viewpoint opened for the first time, or chosen again while on, is framed anew from the camera
 * filming at the playhead, around every camera and its path; another one comes back as it was left. */
export async function chooseSeeing(s: Seeing) {
  const c = untracked(timelineComposition);
  if (!c || !untracked(viewable)) return;
  frameOwner().leave();
  const k: Kept = untracked(kept)[c] ?? { seeing: 'camera', views: {}, n: 0 };
  if (s === 'camera' || (k.views[s] && k.seeing !== s)) return keep(c, { seeing: s, views: k.views });
  const f = untracked(previewFormat);
  if (!f) return;
  const { total, at } = untracked(framesNow);
  const poses = await posesAt([...pathFrames(total), at]);
  // the composition switched meanwhile, or the stage could not say: nothing changes
  if (!poses || untracked(timelineComposition) !== c) return;
  const { o, points } = openingOf(poses, at, f.width, f.height);
  const now = untracked(kept)[c] ?? k;
  keep(c, { seeing: s, views: { ...now.views, [s]: fitted(s, o, points) } });
}

/** A camera tool's drag on a viewpoint (camera-tool.tsx): the view as pressed, moved by each step, never written. */
export type ViewDrag = { composition: string; name: ViewName; pressed: Viewpoint; free?: Viewpoint };
/** A viewpoint drag begins, or none when the camera films. */
export function viewDragOf(): ViewDrag | null {
  const c = untracked(timelineComposition);
  const v = untracked(viewNow);
  const free = c ? untracked(kept)[c]?.views.free : undefined;
  return c && v ? { composition: c, name: v.name, pressed: v, ...(free ? { free } : {}) } : null;
}
/** The drag moved by `m` from where it was pressed: drawn at once, the viewpoint only (a front, left or top one turned
 * becomes the free one). */
export function moveViewDrag(d: ViewDrag, m: ViewMove) {
  if (untracked(timelineComposition) !== d.composition) return;
  const next = moveView(d.pressed, m);
  setView(next.name, next);
}
/** The drag let go without keeping it (Escape): the viewpoint as pressed. */
export function cancelViewDrag(d: ViewDrag) {
  if (untracked(timelineComposition) !== d.composition) return;
  const c = d.composition;
  const k = untracked(kept)[c];
  if (!k) return;
  // a front, left or top view turned became the free one: back to the view pressed, the free one as it was before
  const views = { ...k.views, [d.name]: d.pressed };
  if (d.name !== 'free') {
    if (d.free) views.free = d.free;
    else delete views.free;
  }
  keep(c, { seeing: d.name, views });
}
