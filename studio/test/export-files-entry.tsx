import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { exportFiles, files } from '../features/export-files';
import { exportSuccess } from '../features/export-delivery';
import { focusScope, newScope } from '../scope';
import { info } from '../store';

const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) {
  projectId.of(w).set(w.win);
  info.of(w).set({ id: w.win, dir: w.win, name: w.win, compositions: [], langs: [], tokens: 0 });
}
keymap.bind(
  {
    // a component, a composition and the project, asked for in the editor while the focus moves to the other window
    f5: () => {
      editor.run(
        () =>
          void exportFiles([
            { kind: 'component', name: 'price-ticker' },
            { kind: 'composition', name: 'title' },
            { kind: 'project', name: '' },
          ]),
      );
      focusScope(other);
    },
  },
  { when: 'always' },
);
const rows = (w: typeof editor) =>
  files
    .of(w)()
    .map((f) => `${f.kind}:${f.status}:${f.file}:${f.bytes ?? ''}${f.error ? ':' + f.error : ''}`)
    .join(',');
mount(() => (
  <View>
    <Text>{'editor/' + rows(editor)}</Text>
    <Text>{'other/' + rows(other)}</Text>
    <Text>{'saved/' + (exportSuccess.of(editor)()?.path ?? '')}</Text>
    <Text>{'other saved/' + (exportSuccess.of(other)()?.path ?? '')}</Text>
  </View>
));
