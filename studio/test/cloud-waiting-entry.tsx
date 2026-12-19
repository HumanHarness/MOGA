// A test-only entry: the rail's cloud for a live-synced project whose changes the room has not confirmed yet (#2051),
// as cloud_sync_status says it; the test's network answers the window's asks with the state it shows. The snack bar
// says what the window tells of it (an undo the room skipped).
import { mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { RailCloud } from '../features/cloud-panel';
import { Snackbar } from '../features/snackbar';
import { newScope, ScopeContext } from '../scope';
import { launching } from '../store';

setLocale('zh-CN');
const editor = newScope('editor');
editor.run(() => {
  projectId.set('editor');
  // a project is open (not the start screen): the window asks about its cloud, answered by the test's network
  launching.set(false);
});
mount(() => (
  <View class="flex-1 flex-row bg-background">
    <ScopeContext.Provider value={editor}>
      <View class="w-(--rail-width) items-center bg-surface-container pt-(--space-12)">
        <RailCloud />
      </View>
      <Snackbar />
    </ScopeContext.Provider>
  </View>
));
