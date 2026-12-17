// Whether the preview's pick boxes carry their name tabs. On by default; turned off it leaves the edges and the
// transform box alone, for a frame read without names over it. Kept across launches, like the other header switches.
import { signal, Storage } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { Segmented } from '../ui/tabs';

export const pickLabels = signal(true);
void Storage.getItem('moga.pickLabels').then((v) => (v === 'on' || v === 'off') && pickLabels.set(v === 'on'));
export const setPickLabels = (on: boolean) => {
  pickLabels.set(on);
  void Storage.setItem('moga.pickLabels', on ? 'on' : 'off');
};

/** The switch, in the preview's header after the pick tools (or, in a narrow one, in its tools menu, in words: `words`). */
export function PickLabels(props: { words?: boolean }) {
  return (
    <If
      when={props.words}
      else={
        <IconButton
          icon="tag"
          size="sm"
          label={tr('preview.labels')}
          selected={pickLabels()}
          onPress={() => setPickLabels(!pickLabels())}
          testID="pick-labels"
        />
      }
    >
      <Segmented
        value={pickLabels() ? 'on' : 'off'}
        items={[
          { value: 'on', label: tr('preview.labels_show') },
          { value: 'off', label: tr('preview.labels_hide') },
        ]}
        onChange={(v) => setPickLabels(v === 'on')}
        testID="pick-labels"
      />
    </If>
  );
}
