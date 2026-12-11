import { keymap, mount, signal, Text, View } from 'nsh';
import { projectId } from '../api';
import { packLog } from '../features/diagnostics';
import { loadDoctor, report } from '../features/doctor';
import { exportSuccess } from '../features/export-delivery';
import { focusScope, newScope } from '../scope';
import { info } from '../store';

const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) {
  projectId.of(w).set(w.win);
  info.of(w).set({ id: w.win, dir: w.win, name: w.win, compositions: [], assets: [], langs: [], tokens: 0 });
}
const said = signal('');
keymap.bind(
  {
    // the log, packed in the editor while the focus moves to the other window
    f5: () => {
      editor.run(
        () =>
          void packLog('E-1234').then(
            (m) => said.set('saved ' + (m ?? '')),
            (e: Error) => said.set('failed ' + e.message),
          ),
      );
      focusScope(other);
    },
    f6: () => void loadDoctor(),
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text>{'said/' + said()}</Text>
    <Text>{'saved/' + (exportSuccess.of(editor)()?.path ?? '')}</Text>
    <Text>{'other saved/' + (exportSuccess.of(other)()?.path ?? '')}</Text>
    <Text>
      {'doctor/' +
        (report()
          ?.checks.map((c) => `${c.id}:${c.ok}`)
          .join(',') ?? '')}
    </Text>
  </View>
));
