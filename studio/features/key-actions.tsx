// The picked keyframes' own actions on the pick toolbar (pick-toolbar.tsx, docs/decisions/feedback.md#pick-toolbar).
// Kept apart from the keyframe rows (timeline-keys.tsx) so the toolbar, which every window draws, does not load the
// timeline's rows, curves and their popovers with it.
import { t as tr } from 'nsh/i18n';
import { here } from '../scope';
import { IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { copyPickedKeys, curvesOfPicked, deletePickedKeys, easePicked, keyPicked } from './held-picked';
import { keyOf } from './key-pick';
import { laneCurves } from './lane-curves';
import { EASES, easeName } from './param-rows';
import { keyParams, rows } from './timeline-rows';

const frameOf = (t: number, fps: number) => Math.round(t * fps);

/** The picked keyframes as they stand on the composition's clock: their element's start plus their frame. */
const pickedTimes = () => {
  const fps = rows()?.fps ?? 30;
  return [...keyPicked()].map(keyOf).flatMap((k) => {
    const p = keyParams()[k.element];
    const stops = p?.params.find((x) => x.name === k.name)?.stops ?? [];
    const at = stops.findIndex((s) => frameOf(s.t, fps) === k.frame);
    // a value's first keyframe has nothing to ease from
    return p ? [{ k, t: p.start + k.frame / fps, stop: at > 0 ? stops[at] : undefined }] : [];
  });
};

/** The picked keyframes' own actions, on the pick toolbar before 批注 (docs/decisions/feedback.md#pick-toolbar): their
 * ease (the one they share, else 自定义), the curves (the curve area under the lanes, a panel per value they are on),
 * copy (⌘V pastes them at the playhead) and delete. */
export function KeyActions(props: { size: 'sm' | 'lg' }) {
  const w = here();
  const shared = () => {
    const names = new Set(pickedTimes().flatMap((x) => (x.stop ? [easeName(x.stop.ease)] : [])));
    return names.size === 1 ? [...names][0]! : names.size ? 'custom' : null;
  };
  return (
    <>
      <Picker
        items={[...EASES.map((e) => ({ value: e.value, title: tr(`preview.ease_${e.value}`) })), { value: 'custom', title: tr('preview.ease_custom') }]}
        value={shared()}
        placeholder={tr('preview.params_ease')}
        onChange={(v) => {
          const e = EASES.find((x) => x.value === v);
          if (e) easePicked(e.ease, w);
        }}
        label={tr('preview.params_ease')}
        size={props.size}
        testID="timeline-key-ease"
      />
      <IconButton
        icon="spline"
        label={curvesOfPicked().length ? tr('timeline.keys_curve') : tr('timeline.keys_curve_off')}
        size={props.size}
        disabled={!curvesOfPicked().length}
        onPress={() => laneCurves.set(curvesOfPicked())}
        testID="timeline-key-curve"
      />
      <IconButton icon="copy" label={tr('timeline.keys_copy')} size={props.size} onPress={() => void copyPickedKeys()} testID="timeline-key-copy" />
      <IconButton icon="trash" label={tr('timeline.keys_delete')} size={props.size} onPress={() => void deletePickedKeys(w)} testID="timeline-key-delete" />
    </>
  );
}
