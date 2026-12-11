// Two project windows with the first window's preview header visible while the other takes focus.
import { batch, keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { subject } from '../features/feedback';
import { UsedIn, uses } from '../features/used-in';
import { focusScope, newScope, ScopeContext, type Win } from '../scope';
import { composition, docItem, playhead, selection } from '../store';

const preview = newScope('preview');
const other = newScope('other');
for (const w of [preview, other]) {
  w.run(() => {
    projectId.set(w.win);
    playhead.set(1.5);
    selection.set({ scope: 'frame', label: 'picked' });
    subject.set({ label: 'frame', detail: '', t: 1.5 });
  });
}
const state = (w: Win) => [w.win, composition.of(w)(), playhead.of(w)(), uses.of(w)().length, selection.of(w)()?.label, subject.of(w)()?.label].join('/');
focusScope(preview);
keymap.bind(
  {
    f5: () => preview.run(() => composition.set('badge')),
    f6: () => focusScope(other),
    f7: () => focusScope(preview),
    f8: () =>
      preview.run(() =>
        batch(() => {
          composition.set('parent');
          docItem.set('layer:parent##inline');
        }),
      ),
  },
  { when: 'always' },
);
mount(() => (
  <ScopeContext.Provider value={preview}>
    <View class="flex-1">
      <UsedIn />
      <Text>{state(preview)}</Text>
      <Text>{state(other)}</Text>
    </View>
  </ScopeContext.Provider>
));
