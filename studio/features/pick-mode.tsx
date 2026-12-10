// The preview defaults to selecting one element. Its optional additive mode is kept across launches.
import { signal, Storage } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { togglesOne, type Held } from '../ui/held';
import { Segmented } from '../ui/tabs';

export type PickModeName = 'add' | 'one';
export const pickMode = signal<PickModeName>('one');
void Storage.getItem('moga.pickMode').then((v) => (v === 'add' || v === 'one') && pickMode.set(v));
export const setPickMode = (v: PickModeName) => {
  pickMode.set(v);
  void Storage.setItem('moga.pickMode', v);
};

/** A plain click or marquee replaces the selection in single-selection mode. */
export const picksAlone = (m: Held) => pickMode() === 'one' && !m?.shift && !togglesOne(m);

/** The switch, in the preview's header beside the box and lasso tools (or, in a narrow one, in its tools menu, in
 * words: `words`). */
export function PickMode(props: { words?: boolean }) {
  return (
    <Segmented
      value={pickMode()}
      items={[
        { value: 'add', label: tr('preview.pick_add'), icon: props.words ? undefined : 'copy-plus' },
        { value: 'one', label: props.words ? tr('preview.pick_one_short') : tr('preview.pick_one'), icon: props.words ? undefined : 'mouse-pointer-click' },
      ]}
      onChange={setPickMode}
      testID="pick-mode"
    />
  );
}
