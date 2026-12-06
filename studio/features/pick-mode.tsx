// How a press on the preview picks (docs/decisions/studio.md#selection-model): 点击追加 (the default) adds what is
// pressed to the pick, or takes it out; 点击只选一个 picks it alone, as a click does in Finder or Explorer, and Shift or
// ⌘/Ctrl held adds or takes out one at a time. The switch sits by the play bar, kept across launches.
import { signal, Storage } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { togglesOne, type Held } from '../ui/held';
import { Segmented } from '../ui/tabs';

export type PickModeName = 'add' | 'one';
export const pickMode = signal<PickModeName>('add');
void Storage.getItem('moga.pickMode').then((v) => (v === 'add' || v === 'one') && pickMode.set(v));
export const setPickMode = (v: PickModeName) => {
  pickMode.set(v);
  void Storage.setItem('moga.pickMode', v);
};

/** Whether a click on the frame picks its element alone: in 点击只选一个 with neither Shift nor ⌘/Ctrl held (Shift adds
 * one too, since a range means nothing on a frame). The element list and the 附近 chips, a list of named elements,
 * add and take out in either mode. */
export const picksAlone = (m: Held) => pickMode() === 'one' && !m?.shift && !togglesOne(m);

/** The switch, by the play bar beside the box and lasso tools. */
export function PickMode() {
  return (
    <Segmented
      value={pickMode()}
      items={[
        { value: 'add', label: tr('preview.pick_add'), icon: 'copy-plus' },
        { value: 'one', label: tr('preview.pick_one'), icon: 'mouse-pointer-click' },
      ]}
      onChange={setPickMode}
      // as tall as the play button and the clock beside it
      size="md"
      testID="pick-mode"
    />
  );
}
