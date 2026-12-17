// Exercise the imported-file listener that refreshes project info and the library.
import { keymap, mount, Text, View } from 'nsh';
import { opFailed, projectId } from '../api';
import { activeSource, ColourPicker, mediaColour, showingOriginal } from '../features/media-colour';
import { HoldOriginal } from '../features/hold-original';
import { importPaths } from '../features/imports';
import '../features/assets-import';
import { listing } from '../features/assets-library';
import { newScope, ScopeContext } from '../scope';
import { clearProject, info, mediaFile, notice, reference, tell } from '../store';

const editor = newScope('editor');
editor.run(() => projectId.set('editor'));
opFailed.hear = (e, w) => {
  if (e.message === 'Original project refused the import') w.run(() => tell(e.message));
};
keymap.bind(
  {
    f5: () => editor.run(() => void importPaths(['file:///tmp/sound.wav'])),
    f6: () => editor.run(() => void importPaths(['file:///tmp/camera.mp4'])),
    f8: () => editor.run(() => notice()?.action?.run()),
    f10: () => editor.run(() => reference.set('/tmp/camera.mp4')),
    f9: () =>
      editor.run(() => {
        reference.set('');
        mediaFile.set('media/photo.png');
      }),
    f7: () => editor.run(() => clearProject('replacement')),
  },
  { when: 'always' },
);
mount(() => (
  <View>
    <ScopeContext.Provider value={editor}>
      <ColourPicker />
      <If when={!!activeSource()?.colour}>
        <HoldOriginal />
      </If>
      <Text>{showingOriginal() ? 'preview/original' : 'preview/preset'}</Text>
    </ScopeContext.Provider>
    <Text>
      {editor.run(() => 'clip/' + (mediaColour('/tmp/camera.mp4')?.id ?? 'original') + ' picture/' + (mediaColour('media/photo.png')?.id ?? 'original'))}
    </Text>
    <Text>{'info/' + (info.of(editor)()?.id ?? '')}</Text>
    <Text>{'notice/' + (notice.of(editor)()?.text ?? '')}</Text>
    <Text>{'rows/' + (listing.of(editor)()?.folder ?? '')}</Text>
  </View>
));
