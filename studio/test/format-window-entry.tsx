import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { FormatDialog, openFormat } from '../features/format';
import { focusScope, newScope, ScopeContext } from '../scope';
import { info, notice, tabs, timeline } from '../store';

const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) {
  projectId.of(w).set(w.win);
  info.of(w).set({ id: w.win, dir: w.win, name: w.win, compositions: [], langs: [], tokens: 0 });
  tabs.of(w).set([{ kind: 'tsx', name: `compositions/${w.win}-comp.tsx` }]);
}
timeline.of(editor).set({ width: 1920, height: 1080, fps: 30 } as ReturnType<typeof timeline>);
focusScope(editor);
keymap.bind(
  {
    f5: () => editor.run(() => openFormat('edit')),
    // the focus moves to the other window while the dialog's save is in flight
    f6: () => focusScope(other),
  },
  { when: 'always' },
);
mount(() => (
  <View class="flex-1">
    <ScopeContext.Provider value={editor}>
      <FormatDialog />
    </ScopeContext.Provider>
    <Text>{'editor/' + (notice.of(editor)()?.text ?? '')}</Text>
    <Text>{'other/' + (notice.of(other)()?.text ?? '')}</Text>
  </View>
));
