// A test-only entry: the rail's cloud for a live-synced project with files held on this copy (cut short, or left
// empty by a full disk or a power cut, #2046), as cloud_sync_status says it. Hovered, its tooltip says why.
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
    auto: true,
    signedIn: true,
    project: 'pj-held',
    snapshot: null,
    last: null,
    syncing: false,
    liveSync: {
      room: 'pj-held',
      state: 'live',
      rev: 42,
      held: ['compositions/intro.tsx', 'assets/card.json', 'TASTE.md'],
      heldWhy: { 'compositions/intro.tsx': 'parse', 'assets/card.json': 'parse', 'TASTE.md': 'empty' },
    } as never,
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
