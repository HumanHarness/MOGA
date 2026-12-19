// The viewpoint's controls and overlay (#1769; viewpoint.ts). The switch, in the preview's tools menu: 摄像机 (the
// camera filming, what renders) / 前 / 左 / 顶 / 自由; a chip in the preview's header while a viewpoint is on, which goes
// back to the camera. Over the frame, in a viewpoint, every camera of the composition is drawn as its frustum at the
// playhead (its eye, and what it films on the plane it draws at life size, by its lens, zoom, roll and the frame's
// size) and the path its eye travels over the composition's time, the one filming at the playhead in the primary
// colour, the others muted; nothing is drawn while the camera films (the frame is then what it sees).
//
// What is asked, and when: the paths are sampled once per load of the composition (core/viewpoint.ts pathFrames: every
// frame up to 240 of them, else evenly, with the last), so a long film costs no more than a short one, and asked again
// only when a load replaces what was drawn (an edit, an undo, an agent's write: `drawnRevision`); the frustums once per
// frame the playhead stands on, per load. Moving the viewpoint asks nothing: the overlay is projected here
// (core/viewpoint.ts project), at most a few hundred points a camera. A value held and not yet written (a drag) is
// drawn by the stage at once, and the paths follow it when it is written.
import { Canvas, Text, token, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { SEEINGS, engineView, frustumLines, frustumOf, pathFrames, project, projectLine, type CameraPoses, type Seeing } from '../../core/viewpoint.ts';
import { here, scoped } from '../scope';
import { timelineComposition } from '../store';
import { Button } from '../ui/button';
import { Segmented } from '../ui/tabs';
import { drawnRevision } from './preview-stage';
import { previewFormat } from './preview-format';
import { chooseSeeing, framesNow, posesAt, seeing, viewable, viewNow } from './viewpoint';

const LABEL = {
  camera: 'preview.viewpoint_camera',
  front: 'preview.viewpoint_front',
  left: 'preview.viewpoint_left',
  top: 'preview.viewpoint_top',
  free: 'preview.viewpoint_free',
} as const satisfies Record<Seeing, string>;

/** The switch, in the preview's tools menu (preview-tools.tsx). */
export function ViewpointSwitch() {
  return (
    <View class="gap-(--space-2)">
      <Segmented<Seeing>
        value={seeing()}
        items={SEEINGS.map((s) => ({ value: s, label: tr(LABEL[s]) }))}
        onChange={(s) => void chooseSeeing(s)}
        testID="viewpoint"
      />
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('preview.viewpoint_note')}</Text>
    </View>
  );
}

/** While a viewpoint is on: its name in the preview's header, pressed to go back to the camera. */
export function ViewpointChip() {
  return (
    <If when={viewable() && seeing() !== 'camera'}>
      <Button
        size="sm"
        variant="tonal"
        icon="scan-eye"
        label={tr(LABEL[seeing()])}
        accessibilityLabel={tr('preview.viewpoint_back', { view: tr(LABEL[seeing()]) })}
        onPress={() => void chooseSeeing('camera')}
        testID="viewpoint-chip"
      />
    </If>
  );
}

/** What the stage said of the cameras, by what was asked: the paths per composition and load, the frustums per
 * composition, load and frame. The last answer stays drawn while the next is asked. */
type Said = { key: string; poses: CameraPoses };
const paths = scoped<Said | null>(null);
const frusta = scoped<Said | null>(null);
/** What each window last asked (not a signal: asked while drawing, so nothing is written during a run). */
const asked = new WeakMap<object, { paths: string; frusta: string }>();

function askOnce(which: 'paths' | 'frusta', key: string, frames: number[], into: typeof paths) {
  const w = here();
  const mine = asked.get(w) ?? { paths: '', frusta: '' };
  asked.set(w, mine);
  if (mine[which] === key) return;
  mine[which] = key;
  // asked after the run that drew it: nothing is sent to the stage from inside a run
  queueMicrotask(() =>
    w.run(
      () =>
        void posesAt(frames).then((p) =>
          w.run(() => {
            if (p) into.set({ key, poses: p });
            // not said (a stage that cannot, an answer too late): asked again when the key next changes
            else if (mine[which] === key) mine[which] = '';
          }),
        ),
    ),
  );
}

/** The cameras' paths and frustums of the composition shown, asked once per key (above). */
function camerasNow(): { paths: CameraPoses | null; frusta: CameraPoses | null } {
  const c = timelineComposition();
  const load = drawnRevision();
  if (!c || !viewNow()) return { paths: null, frusta: null };
  const { total, at } = framesNow();
  const pk = `${c}|${load}|${total}`;
  const fk = `${pk}|${at}`;
  if (paths()?.key !== pk) askOnce('paths', pk, pathFrames(total), paths);
  if (frusta()?.key !== fk) askOnce('frusta', fk, [at], frusta);
  // the last answer for this composition, until the new one comes
  const mine = (s: Said | null) => (s && s.key.startsWith(c + '|') ? s.poses : null);
  return { paths: mine(paths()), frusta: mine(frusta()) };
}

/** Each camera's frustum and path drawn from the viewpoint, over the canvas (width: the frame's on screen; area: the
 * canvas in the frame's points). */
export function ViewpointOverlay(props: { width: number; area?: { x: number; y: number; w: number; h: number } }) {
  const k = () => props.width / (previewFormat()?.width ?? 1920);
  /** Each camera's eye on screen, named for tests and the native acceptance (viewpoint-camera-<id>). */
  const eyes = () => {
    const v = viewNow();
    const f = previewFormat();
    const fr = camerasNow().frusta;
    if (!v || !f || !fr) return [];
    const e = engineView(v);
    return fr.cameras.flatMap((c) => {
      const p = c.poses[0] && project(e, f.width, f.height, c.poses[0].eye);
      return p ? [{ id: c.id, x: p[0] * k(), y: p[1] * k(), on: fr.active[0] === c.id }] : [];
    });
  };
  return (
    <If when={viewNow()}>
      {eyes().map((q) => (
        <View
          class="absolute"
          style={{ left: q.x - 6, top: q.y - 6, width: 12, height: 12, pointerEvents: 'none' }}
          testID={`viewpoint-eye-${q.id}${q.on ? '-filming' : ''}`}
        />
      ))}
      <Canvas
        class="absolute"
        style={
          props.area
            ? { left: props.area.x, top: props.area.y, width: props.area.w, height: props.area.h, pointerEvents: 'none' }
            : { left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' }
        }
        testID="viewpoint-overlay"
        accessibilityLabel={tr('preview.viewpoint')}
        draw={(cx, size) => {
          cx.clearRect(0, 0, size.width, size.height);
          const v = viewNow();
          const f = previewFormat();
          const { paths: p, frusta: fr } = camerasNow();
          if (!v || !f) return;
          const e = engineView(v);
          const s = k();
          cx.save();
          cx.translate(-(props.area?.x ?? 0), -(props.area?.y ?? 0));
          const on = token('primary') as string;
          const off = token('muted-foreground') as string;
          const stroke = (runs: [number, number][][], ink: string, width: number) => {
            cx.strokeStyle = ink;
            cx.lineWidth = width;
            for (const run of runs) {
              cx.beginPath();
              run.forEach(([x, y], i) => (i ? cx.lineTo(x * s, y * s) : cx.moveTo(x * s, y * s)));
              cx.stroke();
            }
          };
          const filming = fr?.active[0] ?? null;
          // the paths first, under the frustums: a dot at each frame sampled, close where the camera moves slowly
          for (const c of p?.cameras ?? []) {
            const ink = c.id === filming ? on : off;
            const eyes = c.poses.map((q) => q.eye);
            stroke(projectLine(e, f.width, f.height, eyes), ink, c.id === filming ? 1.5 : 1);
            cx.fillStyle = ink;
            for (const q of eyes) {
              const at = project(e, f.width, f.height, q);
              if (!at) continue;
              cx.beginPath();
              cx.arc(at[0] * s, at[1] * s, 1.4, 0, Math.PI * 2);
              cx.fill();
            }
          }
          for (const c of fr?.cameras ?? []) {
            const pose = c.poses[0];
            if (!pose) continue;
            const ink = c.id === filming ? on : off;
            stroke(frustumLines(e, f.width, f.height, frustumOf(pose, f.width, f.height)), ink, c.id === filming ? 2 : 1.25);
            const at = project(e, f.width, f.height, pose.eye);
            if (!at) continue;
            cx.fillStyle = ink;
            cx.beginPath();
            cx.arc(at[0] * s, at[1] * s, 4, 0, Math.PI * 2);
            cx.fill();
            cx.font = '12px sans-serif';
            cx.fillText(c.id, at[0] * s + 8, at[1] * s - 8);
          }
          cx.restore();
        }}
      />
    </If>
  );
}
