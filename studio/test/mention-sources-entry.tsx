// Keep the composer mounted while another project takes focus and its outstanding requests settle.
import { keymap, mount, Text, View } from 'nsh';
import { projectId } from '../api';
import { ChatPane } from '../features/chat';
import { codebases, sites } from '../features/chat-mentions';
import { focusScope, newScope, ScopeContext } from '../scope';

const origin = newScope('author');
const other = newScope('other');
origin.run(() => projectId.set('author'));
other.run(() => projectId.set('other'));
focusScope(origin);
keymap.bind({ f6: () => focusScope(other) }, { when: 'always' });
mount(() => (
  <ScopeContext.Provider value={origin}>
    <View class="flex-1">
      <ChatPane />
      <Text class="tabular-nums">{`other: ${codebases.of(other)().length} codebases, ${sites.of(other)().length} sites`}</Text>
    </View>
  </ScopeContext.Provider>
));
