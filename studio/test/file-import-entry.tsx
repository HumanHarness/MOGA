import { keymap, mount, signal, Text, View } from 'nsh';
import { projectId } from '../api';
import { importPaths, importPicked, jobs, onImported, type Imported } from '../features/imports';
import { focusScope, newScope } from '../scope';

const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) projectId.of(w).set(w.win);
focusScope(editor);
const result = signal('waiting');
const announcements = signal('');
onImported((files) => announcements.set(projectId() + '/' + files.map((f) => f.name).join(',')));
function finish(batch: Promise<Imported[]>) {
  void batch.then((got) => result.set('done/' + got.map((x) => x.name).join(',')));
}
keymap.bind(
  {
    f4: () => editor.run(() => finish(importPicked())),
    f5: () => {
      editor.run(() => finish(importPicked()));
      focusScope(other);
    },
    f6: () => {
      editor.run(() => finish(importPicked()));
      projectId.of(editor).set('replacement');
    },
    f7: () => projectId.of(editor).set('replacement'),
    f8: () => {
      editor.run(() => finish(importPaths(['file:///tmp/first%20sound.wav', 'file:///tmp/next.wav'])));
      focusScope(other);
    },
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text class="tabular-nums">{result() + ' jobs/' + jobs.of(editor)().length}</Text>
    <Text>{'announced/' + announcements()}</Text>
  </View>
));
