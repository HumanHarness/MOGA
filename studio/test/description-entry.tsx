// Keep the description editor visible while another project takes focus.
import { keymap, mount, Text, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { errorNotice } from '../error-notice';
import { listing } from '../features/assets-library';
import { TagButton } from '../features/assets-tags';
import { focusScope, newScope, ScopeContext } from '../scope';

setLocale('en');
const author = newScope('author');
const other = newScope('other');
for (const w of [author, other]) w.run(() => projectId.set(w.win));
focusScope(author);
keymap.bind({ f6: () => focusScope(other) }, { when: 'always' });
mount(() => (
  <ScopeContext.Provider value={author}>
    <View class="flex-1">
      <If when={listing()?.items.length}>
        <TagButton id="card" label="Tags" rows={listing()!.items} />
      </If>
      <Text>{errorNotice()?.text}</Text>
      <Text>{errorNotice()?.ref}</Text>
      <Text>{`Other window: ${errorNotice.of(other)()?.ref ?? 'clear'}`}</Text>
    </View>
  </ScopeContext.Provider>
));
