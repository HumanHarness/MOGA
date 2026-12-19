// A camera clip read in a space of the project's colour configuration (media-colour.tsx): F6 imports it, as its
// metadata names ARRI LogC4 and the config has the one space that draws it; F7 opens it in the preview, whose curve
// picker then lists the config's spaces and marks the camera its metadata named.
import { keymap, mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { ColourPicker } from '../features/media-colour';
import { importPaths } from '../features/imports';
import '../features/assets-import';
import { Snackbar } from '../features/snackbar';
import { newScope, ScopeContext } from '../scope';
import { openTab, refresh } from '../store';

setLocale('zh-CN');
const editor = newScope('editor');
editor.run(() => projectId.set('editor'));
keymap.bind(
  {
    f6: () => editor.run(() => void importPaths(['file:///Volumes/A001/A005C004_220408_R08Y.mp4'])),
    f7: () =>
      editor.run(() => {
        void refresh();
        openTab({ kind: 'reference', name: '/Volumes/A001/A005C004_220408_R08Y.mp4' });
      }),
  },
  { when: 'always' },
);
mount(() => (
  <View class="flex-1 bg-surface-container">
    <ScopeContext.Provider value={editor}>
      <View class="m-(--space-6) flex-row justify-end">
        <ColourPicker />
      </View>
      <View class="mx-(--space-6) mb-(--space-6) flex-1 rounded-(--radius-lg) bg-black" />
      <Snackbar />
    </ScopeContext.Provider>
  </View>
));
