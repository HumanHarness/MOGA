// Keep the library open while a second project takes focus during capture or cloning.
import { keymap, mount, Text, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { errorNotice } from '../error-notice';
import { AssetsPane } from '../features/assets';
import { codePath, linking } from '../features/assets-import';
import { focusScope, newScope, ScopeContext } from '../scope';
import { notice } from '../store';

setLocale('en');
const origin = newScope('author');
const other = newScope('other');
origin.run(() => {
  projectId.set('author');
  linking.set(true);
});
other.run(() => {
  projectId.set('other');
  linking.set(true);
  codePath.set('/other/draft');
});
focusScope(origin);
keymap.bind({ f6: () => focusScope(other) }, { when: 'always' });
mount(() => (
  <ScopeContext.Provider value={origin}>
    <View class="flex-1">
      <AssetsPane />
      <Text>{notice()?.text}</Text>
      <Text>{errorNotice()?.ref}</Text>
      <Text>{`other: ${codePath.of(other)()} ${linking.of(other)()} ${notice.of(other)()?.text ?? 'quiet'} ${errorNotice.of(other)()?.ref ?? 'clear'}`}</Text>
    </View>
  </ScopeContext.Provider>
));
