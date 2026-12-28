// A test-only entry: the Exports panel of a project whose requests the test answers (export-unfinished.test.tsx).
import { mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { ExportsPane } from '../features/export-pane';
import { focusScope, newScope, ScopeContext } from '../scope';
import { AskFirst } from '../ui/ask';

setLocale('zh-CN');
const editor = newScope('editor');
projectId.of(editor).set('editor');
focusScope(editor);
mount(() => (
  <View class="flex-1 bg-background p-(--space-3)">
    <ScopeContext.Provider value={editor}>
      <ExportsPane />
      <AskFirst />
    </ScopeContext.Provider>
  </View>
));
