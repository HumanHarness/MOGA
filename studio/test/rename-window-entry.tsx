import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { renameItem } from '../features/rename-item';
import { focusScope, newScope } from '../scope';
import { errorNotice } from '../error-notice';
import { info, notice } from '../store';
import { AskFirst } from '../ui/ask';

const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) {
  projectId.of(w).set(w.win);
  info.of(w).set({ id: w.win, dir: w.win, name: w.win, compositions: [], assets: [], langs: [], tokens: 0 });
}
focusScope(editor);
keymap.bind(
  {
    // the editor's menu asks for a new name; the focus moves to the other window while it is typed
    f5: () => {
      void editor.run(() => renameItem('composition', 'main', 'Main'));
      focusScope(other);
    },
  },
  { when: 'always' },
);
mount(() => (
  <View class="flex-1">
    <AskFirst />
    <Text>{'editor/' + (notice.of(editor)()?.text ?? '') + (errorNotice.of(editor)()?.message ?? '')}</Text>
    <Text>{'other/' + (notice.of(other)()?.text ?? '') + (errorNotice.of(other)()?.message ?? '')}</Text>
  </View>
));
