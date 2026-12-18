// A video brought in that looks like camera Log (media-colour.tsx hintLog): F6 imports it, F8 presses its notice's
// action, which opens the curve menu beside a stage-sized area, as the Studio's preview and snackbar show them.
import { keymap, mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { ColourPicker } from '../features/media-colour';
import { importPaths } from '../features/imports';
import '../features/assets-import';
import { Snackbar } from '../features/snackbar';
import { newScope, ScopeContext } from '../scope';
import { notice } from '../store';

setLocale('zh-CN');
const editor = newScope('editor');
editor.run(() => projectId.set('editor'));
keymap.bind(
  {
    f6: () => editor.run(() => void importPaths(['file:///Volumes/A001/A005C004_220408_R08Y.mp4'])),
    f8: () => editor.run(() => notice()?.action?.run()),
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
