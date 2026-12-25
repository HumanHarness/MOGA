// A test-only entry: the rail's cloud in a window that follows its project's event stream (studio/features/live.ts).
import { mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { RailCloud } from '../features/cloud-panel';
import { followProject } from '../features/live';
import { focusScope, newScope, ScopeContext } from '../scope';
import { launching } from '../store';

setLocale('zh-CN');
const editor = newScope('editor');
editor.run(() => {
  projectId.set('editor');
  launching.set(false);
});
focusScope(editor);
mount(() => (
  <View class="flex-1 flex-row bg-background">
    <ScopeContext.Provider value={editor}>
      <View class="w-(--rail-width) items-center bg-surface-container pt-(--space-12)">
        <RailCloud />
      </View>
    </ScopeContext.Provider>
  </View>
));
editor.run(followProject);
