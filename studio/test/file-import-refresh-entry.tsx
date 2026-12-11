// Exercise the imported-file listener that refreshes project info and the library.
import { keymap, mount, Text, View } from 'nsh';
import { opFailed, projectId } from '../api';
import { importPaths } from '../features/imports';
import '../features/assets-import';
import { listing } from '../features/assets-library';
import { newScope } from '../scope';
import { clearProject, info, notice, tell } from '../store';

const editor = newScope('editor');
editor.run(() => projectId.set('editor'));
opFailed.hear = (e, w) => {
  if (e.message === 'Original project refused the import') w.run(() => tell(e.message));
};
keymap.bind(
  {
    f5: () => editor.run(() => void importPaths(['file:///tmp/sound.wav'])),
    f7: () => editor.run(() => clearProject('replacement')),
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <Text>{'info/' + (info.of(editor)()?.id ?? '')}</Text>
    <Text>{'notice/' + (notice.of(editor)()?.text ?? '')}</Text>
    <Text>{'rows/' + (listing.of(editor)()?.folder ?? '')}</Text>
  </View>
));
