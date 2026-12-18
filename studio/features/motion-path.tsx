import { previewFormat } from './preview-format';
// The motion path on the frame (docs/decisions/timeline.md §7.20, TB36), as After Effects draws it: for the one picked
// element whose x or y has keyframes, the line its anchor travels between its first and last keyframe, a dot at every
// frame (close together where it moves slowly, apart where fast) and a square at each keyframe. A square dragged moves
// that keyframe's place, held (held-path.ts): while dragged the path bends and the stage draws the element along it; on
// release one transform_elements at that keyframe's time writes x and y there (one undo). The path is worked out from the values (held-key.ts valueAt) mapped
// into the frame by the renderer's box at the playhead (core/preview-boxes.ts): its parent space and where its anchor
// is drawn, so it follows a camera or a moved parent only as they are at the playhead. Curved paths with their own
// handles come with the wgpu position model (docs/decisions/timeline.md §7.18).
import { Canvas, token, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { apply, type PreviewBox, type Pt } from '../../core/preview-boxes.ts';
import { rpc } from '../api';
import { here, scoped, scopedComputed } from '../scope';
import { playhead, selection, timelineComposition } from '../store';
import type { Point } from '../ui/spot';
import { DRAG_SLOP } from './double-press';
import { cancelPath, dropPath, holdPath, type AxisKey, type MotionPath, type PathDrag } from './held-path';
import { picksOf } from './feedback';
import { valueAt } from './held-key';
import { params } from './params';
import { paramsVersion } from '../timeline-read';
import type { ElementParams } from '../../core/params.ts';
import { followed } from './stage-follow';
import { rows } from './timeline-rows';

/** A keyframe's square (screen points). */
const KEY = 9;
/** How far around a square a press takes it (screen points). */
const REACH = 8;
/** At most this many dots along the path (a long move draws every few frames). */
const DOTS = 600;

/** The one picked element's box at the playhead, as the stage draws it. */
function pickedBox(): PreviewBox | null {
  const picks = picksOf(selection()).map((p) => p.layer);
  if (picks.length !== 1) return null;
  return (followed()?.boxes ?? []).find((b) => b.frame && b.layer === picks[0])?.frame ?? null;
}

/** The picked element's values read for its path, by composition, element and version (the values panel's own read
 * when that element is unfolded there). */
const read = scoped<{ key: string; p: ElementParams } | null>(null);
const asked = scoped<string | null>(null);
function valuesOf(c: string, id: string): ElementParams | null {
  const own = params();
  if (own?.element === id) return own;
  const key = JSON.stringify([c, id, paramsVersion()]);
  const r = read();
  if (r?.key !== key && untracked(asked) !== key) {
    asked.set(key);
    const w = here();
    void rpc('element_params', { composition: c, element: id }, w).then(
      (p) => w.run(() => read.set({ key, p: p as ElementParams })),
      () => {},
    );
  }
  // the last read of this element meanwhile, so the path does not blink while it is read again
  return r?.p.element === id ? r.p : null;
}

/** The path of the picked element, or none (not one element, no keyframes on x or y, not flat on the frame). */
function pathNow(): MotionPath | null {
  const box = pickedBox();
  const c = timelineComposition();
  const p = box && c ? valuesOf(c, box.id) : null;
  if (!p || !box || !box.flat || box.id !== p.element) return null;
  const px = p.params.find((q) => q.name === 'x');
  const py = p.params.find((q) => q.name === 'y');
  const xs = px?.stops ?? [];
  const ys = py?.stops ?? [];
  const axis = (prop: string | undefined, stops: typeof xs, f: number): AxisKey | undefined => {
    const s = stops.find((q) => Math.round(q.t * p.fps) === f);
    if (!prop) return undefined;
    const value = s?.v ?? valueAt(p, prop, p.start + f / p.fps);
    return typeof value === 'number' ? { prop, at: s?.t ?? f / p.fps, value, insert: !s, stops } : undefined;
  };
  const times = [...new Set([...xs, ...ys].map((s) => Math.round(s.t * p.fps)))].sort((a, b) => a - b);
  if (times.length < 2) return null;
  const xy = (t: number): Pt => [Number(valueAt(p, 'x', t) ?? 0), Number(valueAt(p, 'y', t) ?? 0)];
  // the anchor on the frame is the parent's map of (x, y) plus what the box adds; that offset is read at the playhead
  const now = apply(box.parent, xy(playhead()));
  const anchor = apply(box.matrix, [box.anchorX, box.anchorY]);
  const off: Pt = [anchor[0] - now[0], anchor[1] - now[1]];
  const at = (t: number): Pt => {
    const q = apply(box.parent, xy(t));
    return [q[0] + off[0], q[1] + off[1]];
  };
  const first = times[0]!;
  const last = times[times.length - 1]!;
  const step = Math.max(1, Math.ceil((last - first) / DOTS));
  const points: Pt[] = [];
  for (let f = first; f <= last; f += step) points.push(at(p.start + f / p.fps));
  if ((last - first) % step) points.push(at(p.start + last / p.fps));
  return {
    id: p.element,
    start: p.start,
    tokens: p.tokens,
    theme: p.theme,
    parent: box.parent,
    points,
    keys: times.map((f) => ({ t: p.start + f / p.fps, at: at(p.start + f / p.fps), x: axis(px?.prop, xs, f), y: axis(py?.prop, ys, f) })),
  };
}

/** Worked out once per change of the pick, its values or the playhead's box, for the drawing and the press alike. */
export const motionPath = scopedComputed(pathNow);

type Drag = { path: MotionPath; key: number; from: Pt; by: Pt; moved: boolean; held: PathDrag | null };
const dragging = scoped<Drag | null>(null);

/** A press on the frame (k: screen points per frame pixel; the transform box asks first, transform-box.tsx): whether a
 * keyframe's square takes it. */
export function pathPress(e: Point, k: number): boolean {
  const path = untracked(motionPath);
  if (!path) return false;
  const p: Pt = [e.locationX / k, e.locationY / k];
  let best = -1;
  let near = REACH / k;
  path.keys.forEach((q, i) => {
    const d = Math.hypot(q.at[0] - p[0], q.at[1] - p[1]);
    if (d <= near) [best, near] = [i, d];
  });
  if (best < 0) return false;
  const composition = untracked(timelineComposition);
  const held = composition ? { path, key: best, composition, version: untracked(rows)?.version ?? null } : null;
  dragging.set({ path, key: best, from: p, by: [0, 0], moved: false, held });
  return true;
}

/** The pointer moved: the square follows it once past the slop. Whether the drag is the path's. */
export function pathMove(e: Point, k: number): boolean {
  const d = untracked(dragging);
  if (!d) return false;
  const by: Pt = [e.locationX / k - d.from[0], e.locationY / k - d.from[1]];
  if (!d.moved && Math.hypot(by[0], by[1]) * k < DRAG_SLOP) return true;
  dragging.set({ ...d, moved: true });
  // held (held-path.ts): the path bends and the stage draws the element along it, nothing written
  if (d.held) holdPath(d.held, by, show);
  else show(by);
  return true;
}

/** The square drawn moved by `by` while it is dragged. */
function show(by: Pt) {
  const d = untracked(dragging);
  if (d) dragging.set({ ...d, by });
}

export function pathCancel() {
  const d = untracked(dragging);
  dragging.set(null);
  if (d?.moved && d.held) void cancelPath(d.held, show);
}

/** Let go: the keyframe's new place written once (held-path.ts). Whether the press was the path's. */
export function pathRelease(): boolean {
  const d = untracked(dragging);
  if (!d) return false;
  if (d.moved && d.held) void dropPath(d.held, show);
  dragging.set(null);
  return true;
}

/** The path over the frame (width: the frame's on screen). While a square is dragged, the stretches either side of it
 * bend to its new place. */
export function MotionPathView(props: { width: number; area?: { x: number; y: number; w: number; h: number } }) {
  const k = () => props.width / (previewFormat()?.width ?? 1920);
  // each keyframe's square also as a view, named for tests (the frame's press finds it: pathPress)
  // (not moved while dragged: a view drawn anew would lose the pointer; the canvas draws the square where it goes)
  const squares = () => (motionPath()?.keys ?? []).map((key, i) => ({ i, x: key.at[0] * k(), y: key.at[1] * k() }));
  // nothing mounted without a path: a canvas over the whole frame costs every frame drawn
  return (
    <If when={motionPath()}>
      {squares().map((q) => (
        <View
          class="absolute"
          style={{ left: q.x - REACH, top: q.y - REACH, width: REACH * 2, height: REACH * 2, pointerEvents: 'none' }}
          testID={`motion-key-${q.i}`}
        />
      ))}
      {/* over the canvas around the frame too (`area`, in the frame's points): a path that leaves the frame is drawn there */}
      <Canvas
        class="absolute"
        style={
          props.area
            ? { left: props.area.x, top: props.area.y, width: props.area.w, height: props.area.h, pointerEvents: 'none' }
            : { left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' }
        }
        testID="motion-path"
        accessibilityLabel={tr('preview.motion_path')}
        draw={(cx, size) => {
          cx.clearRect(0, 0, size.width, size.height);
          const path = motionPath();
          if (!path) return;
          cx.save();
          cx.translate(-(props.area?.x ?? 0), -(props.area?.y ?? 0));
          const s = k();
          const d = dragging();
          const moved = (q: Pt, t: number): Pt => {
            if (!d?.moved) return q;
            // a point between the dragged keyframe and its neighbours moves with it, the more the nearer
            const keys = d.path.keys;
            const i = d.key;
            const t0 = keys[i - 1]?.t ?? keys[i]!.t;
            const t1 = keys[i + 1]?.t ?? keys[i]!.t;
            const tk = keys[i]!.t;
            const u = t === tk ? 1 : t < tk && t > t0 ? (t - t0) / (tk - t0) : t > tk && t < t1 ? (t1 - t) / (t1 - tk) : 0;
            return [q[0] + d.by[0] * u, q[1] + d.by[1] * u];
          };
          const first = path.keys[0]!.t;
          const last = path.keys[path.keys.length - 1]!.t;
          const tOf = (i: number) => first + ((last - first) * i) / Math.max(1, path.points.length - 1);
          const pts = path.points.map((q, i) => moved(q, tOf(i))).map(([x, y]): Pt => [x * s, y * s]);
          const ink = token('primary') as string;
          cx.strokeStyle = ink;
          cx.lineWidth = 1.5;
          cx.beginPath();
          pts.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y)));
          cx.stroke();
          // a dot at every frame: close where it moves slowly, apart where fast
          cx.fillStyle = ink;
          for (const [x, y] of pts) {
            cx.beginPath();
            cx.arc(x, y, 1.6, 0, Math.PI * 2);
            cx.fill();
          }
          // each keyframe a square, filled where the playhead is
          const now = playhead();
          for (const key of path.keys) {
            const [x, y] = moved(key.at, key.t).map((v) => v * s) as Pt;
            const on = Math.abs(key.t - now) < 0.5 / (params()?.fps ?? 30);
            cx.fillStyle = on ? ink : (token('background') as string);
            cx.fillRect(x - KEY / 2, y - KEY / 2, KEY, KEY);
            cx.lineWidth = 1.5;
            cx.strokeRect(x - KEY / 2, y - KEY / 2, KEY, KEY);
          }
          cx.restore();
        }}
      />
    </If>
  );
}
