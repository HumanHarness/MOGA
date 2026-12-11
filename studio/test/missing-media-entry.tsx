// Focus moves after the picker opens, before the chosen file reaches the operation.
import { keymap, mount, Text, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { errorNotice } from '../error-notice';
import { MissingDialog, missingFiles, openMissing, relink } from '../features/missing';
import { focusScope, newScope, ScopeContext } from '../scope';
import { info, notice, reviseProject } from '../store';

setLocale('en');
const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) w.run(() => projectId.set(w.win));
focusScope(editor);
keymap.bind(
  {
    f5: () =>
      editor.run(() => {
        info.set({ id: 'editor', name: 'Editor', dir: '/editor', compositions: [], assets: [], tokens: 0, langs: [] });
        openMissing();
      }),
    f6: () => focusScope(other),
    f8: () => editor.run(reviseProject),
    f9: () => editor.run(() => projectId.set('new-project')),
    f7: () => {
      editor.run(() => void relink(missingFiles()[0]!));
      focusScope(other);
    },
  },
  { when: 'always' },
);
mount(() => (
  <ScopeContext.Provider value={editor}>
    <View class="flex-1">
      <MissingDialog />
      <Text>{'editor/' + (notice()?.text ?? '')}</Text>
      <Text>{errorNotice()?.text}</Text>
      <Text>{errorNotice()?.ref}</Text>
      <Text>{'other/' + (notice.of(other)()?.text ?? '') + (errorNotice.of(other)()?.ref ?? '')}</Text>
    </View>
  </ScopeContext.Provider>
));
