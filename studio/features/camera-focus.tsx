// What a Camera focuses on, in its lens group (camera-values.tsx; docs/decisions/camera.md §4b, issue 2001): a layer
// beside it picked from the same list a parent is picked from, or none (a distance). Picking writes move_camera
// { focus } at the playhead, one change: following a layer parks a keyed or worked-out distance whole, and 无 brings
// it back as written. The distance it resolves to at the playhead is the engine's (camera_rig), and so are the notes
// that say why the focus may not show (aperture 0, another camera filming). The target is shown on the preview and in
// the tab as a press on it would show it. Nothing here moves the camera.
import { scopedComputed, scoped, here } from '../scope';
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { focusable, focusOf } from '../../core/camera-focus.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { op } from '../api';
import { playhead, refresh, tell } from '../store';
import { IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { errorWords } from './error-words';
import { pickLayer } from './feedback';
import { pickTsx } from './tsx-picked';
import { tsxState } from './tsx-open';

type Read = { on: string | null; px: number; filming: boolean; parked: string | null; notes: string[] };
const NONE = '';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';

/** camera_rig's focus for one camera at one time of one revision, as last answered. */
const answered = scoped<{ key: string; read: Read | null } | null>(null);
let asked = '';

const composition = scopedComputed(() => tsxState().path ?? '');

/** The focus at the playhead, asked once per camera, time and revision (null until it answers or where it cannot). */
function focusNow(camera: string): Read | null {
  const t = +Math.max(0, playhead()).toFixed(4);
  const key = `${composition()}|${camera}|${t}|${tsxState().revision}`;
  const a = answered();
  if (a?.key === key) return a.read;
  if (asked !== key) {
    asked = key;
    const w = here();
    queueMicrotask(() =>
      op<{ focus?: Read[] }>('camera_rig', { composition: composition(), cuts: true, camera, at: t }, w).then(
        (r) => w.run(() => asked === key && answered.set({ key, read: r.focus?.[0] ?? null })),
        () => w.run(() => asked === key && answered.set({ key, read: null })),
      ),
    );
  }
  return null;
}

export function CameraFocus(props: { node: TsxEl }) {
  const focus = () => focusOf(props.node);
  // a camera followed by another films nothing more; offer the layers (an agent may still name a camera)
  const beside = () => {
    const root = tsxState().tree?.root[0]?.children ?? [];
    const cameras = new Set(root.filter((e) => e.tag === 'Camera').map((e) => e.id));
    return focusable(root, props.node.id).filter((id) => !cameras.has(id));
  };
  const now = () => focusNow(props.node.id);
  const write = (to: string | null) => {
    const w = here();
    void op('move_camera', { composition: composition(), camera: props.node.id, at: +Math.max(0, playhead()).toFixed(4), focus: to }, w).then(
      () => void w.run(refresh),
      (e: unknown) => w.run(() => tell(errorWords(e))),
    );
  };
  const reveal = () => {
    const id = focus().on;
    if (!id) return;
    pickLayer('', id);
    pickTsx({ kind: 'layer', layer: id });
  };
  const note = (text: string, id: string) => (
    <Text class={SMALL + ' text-muted-foreground'} testID={id}>
      {text}
    </Text>
  );
  return (
    <View class="ml-(--space-8) gap-(--space-1) py-(--space-1)" testID={'camera-focus-' + props.node.id}>
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-foreground">{tr('timeline.camera_focus_subject')}</Text>
        <Picker
          label={tr('timeline.camera_focus_subject')}
          value={focus().on ?? NONE}
          items={[{ value: NONE, title: tr('timeline.camera_focus_none'), icon: 'unlink' }, ...beside().map((id) => ({ value: id, title: id }))]}
          onChange={(v) => write(v === NONE ? null : v)}
          testID={'camera-focus-pick-' + props.node.id}
        />
        <If when={focus().on}>
          <IconButton size="sm" icon="crosshair" label={tr('timeline.camera_focus_reveal')} onPress={reveal} testID={'camera-focus-reveal-' + props.node.id} />
          <IconButton
            size="sm"
            icon="unlink"
            label={tr('timeline.camera_focus_clear')}
            onPress={() => write(null)}
            testID={'camera-focus-clear-' + props.node.id}
          />
        </If>
      </View>
      <Text class={SMALL + ' text-foreground tabular-nums'} testID={'camera-focus-mode-' + props.node.id}>
        {focus().on ? tr('timeline.camera_focus_following', { name: focus().on! }) : tr('timeline.camera_focus_manual')}
        {now() ? ' · ' + tr('timeline.camera_focus_now', { px: now()!.px.toFixed(1) }) : ''}
      </Text>
      <If when={focus().on && focus().parked}>{note(tr('timeline.camera_focus_parked'), 'camera-focus-parked-' + props.node.id)}</If>
      <If when={now()?.notes.some((n) => n.startsWith('aperture is 0'))}>
        {note(tr('timeline.camera_focus_no_aperture'), 'camera-focus-sharp-' + props.node.id)}
      </If>
      <If when={now() && !now()!.filming}>{note(tr('timeline.camera_focus_not_filming'), 'camera-focus-idle-' + props.node.id)}</If>
    </View>
  );
}
