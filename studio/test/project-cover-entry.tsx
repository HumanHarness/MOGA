import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { errorNotice } from '../error-notice';
import { coverUrl } from '../features/home-cards';
import { frameCoverEntry } from '../features/project-cover';
import { focusScope, newScope } from '../scope';
import { clearProject, info, media, notice } from '../store';

const editor = newScope('editor');
const other = newScope('other');
for (const w of [editor, other]) {
  projectId.of(w).set(w.win);
  info.of(w).set({ id: w.win, dir: w.win, name: w.win, compositions: [], assets: [], langs: [], tokens: 0 });
}
keymap.bind(
  {
    f5: () => {
      editor.run(() => {
        const entry = frameCoverEntry('main', 'Main', 1.25);
        if ('onSelect' in entry) entry.onSelect?.();
      });
      focusScope(other);
    },
    f7: () =>
      editor.run(() => {
        clearProject('replacement');
        media.set([{ path: 'media/replacement.png', name: 'replacement.png', kind: 'image', bytes: 8 }]);
      }),
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text>{'notice/' + (notice.of(editor)()?.text ?? '')}</Text>
    <Text>{'error/' + (errorNotice.of(editor)()?.ref ?? '')}</Text>
    <Text>
      {'media/' +
        media
          .of(editor)()
          .map((m) => m.name)
          .join(',')}
    </Text>
    <Text>{'other error/' + (errorNotice.of(other)()?.ref ?? '')}</Text>
    <Text>{'other/' + (notice.of(other)()?.text ?? '')}</Text>
    <Text>{'card/' + (coverUrl({ id: 'editor' }) ? 'updated' : 'unchanged')}</Text>
    <Text>{'replacement/' + (coverUrl({ id: 'replacement' }) ? 'updated' : 'unchanged')}</Text>
  </View>
));
