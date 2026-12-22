// A test-only entry: the rail's cloud for a project in a browser tab whose storage refused its writes (#2046), as
// cloud_sync_status says it: 未保存到本机 on the rail, why on hover, and the panel's head when pressed.
import { mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { projectId } from '../api';
import { RailCloud } from '../features/cloud-panel';
import { status } from '../features/project-access';
import { newScope, ScopeContext } from '../scope';
import { launching } from '../store';

setLocale('zh-CN');
const editor = newScope('editor');
editor.run(() => {
  projectId.set('editor');
  // a project is open (not the start screen): the window asks about its cloud, answered by the test's network
  launching.set(false);
  status.set({
    auto: false,
    signedIn: false,
    project: null,
    snapshot: null,
    last: null,
    syncing: false,
    liveSync: { state: 'off' },
    local: { state: 'unsaved', files: ['compositions/intro.tsx', 'moga.json'], elsewhere: 0 },
  });
});
mount(() => (
  <View class="flex-1 flex-row bg-background">
    <ScopeContext.Provider value={editor}>
      <View class="w-(--rail-width) items-center bg-surface-container pt-(--space-12)">
        <RailCloud />
      </View>
    </ScopeContext.Provider>
  </View>
));
