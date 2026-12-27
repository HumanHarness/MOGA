// A test-only entry: the exports panel with a video that failed, whose reason is longer than its row.
import { mount, View } from 'nsh';
import { projectId } from '../api';
import { ExportsPane } from '../features/export-pane';
import { showDemoExports } from '../features/export';
import { info } from '../store';

projectId.set('film');
info.set({ id: 'film', dir: 'film', name: 'film', compositions: [], langs: [], tokens: 0 });
showDemoExports([
  {
    title: 'Title card',
    part: 'Whole composition',
    status: 'failed',
    done: 0,
    total: 90,
    encoding: 'H.264',
    error: "moga-gpu could not encode: pages/card.html: loading a script failed: SyntaxError: Unexpected token '<' (lib/three.js:2)",
  },
]);
mount(() => (
  <View class="flex-1 bg-surface-container">
    <View class="w-[380px] flex-1">
      <ExportsPane />
    </View>
  </View>
));
