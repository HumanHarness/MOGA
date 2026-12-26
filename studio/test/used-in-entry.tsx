// Two project windows with the first window's preview header visible while the other takes focus.
import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { subject } from '../features/feedback';
import { UsedIn, uses } from '../features/used-in';
import { focusScope, newScope, ScopeContext, type Win } from '../scope';
import { playhead, selection, shownComposition, tabs } from '../store';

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
const state = (w: Win) => [w.win, w.run(shownComposition), playhead.of(w)(), uses.of(w)().length, selection.of(w)()?.label, subject.of(w)()?.label].join('/');
focusScope(preview);
keymap.bind(
  {
    f5: () => preview.run(() => tabs.set([{ kind: 'tsx', name: 'compositions/badge.tsx' }])),
    f6: () => focusScope(other),
    f7: () => focusScope(preview),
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
