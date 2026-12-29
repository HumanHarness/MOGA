// A test-only entry: the rail with the web version's Download beside it, with no server.
import { mount, View } from 'nsh';
import { DownloadApp } from '../features/download';
import { Rail } from '../features/rail';
import { newScope, ScopeContext } from '../scope';
import { launching } from '../store';

const editor = newScope('editor');
editor.run(() => launching.set(false));
mount(() => (
  <View class="flex-1 flex-row bg-background">
    <ScopeContext.Provider value={editor}>
      <Rail />
      <View class="w-(--rail-width) items-center justify-center">
        <DownloadApp />
      </View>
    </ScopeContext.Provider>
  </View>
));
