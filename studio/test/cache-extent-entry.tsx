import { mount, View } from 'nsh';
import { base } from '../api';
import { focusScope, newScope } from '../scope';
import { tabs } from '../store';
import { cacheStrip } from '../features/cache-state';
import { RangeBar } from '../features/timeline-range';
import { rows } from '../features/timeline-rows';

const w = newScope('editor');
focusScope(w);
w.run(() => {
  tabs.set([{ kind: 'tsx', name: 'compositions/cut.tsx' }]);
  rows.set({ version: null, layout: 'tracks', duration: 6, fps: 30, rows: [] });
  // Nine seconds of ruler, six of composition. Include a stale frame well past its end.
  const memory = Array.from({ length: 90 }, (_, i) => i + 120);
  cacheStrip.set({ project: base(), composition: 'cut', value: { fps: 30, memory, disk: [150, 151, 152, 180, 240] } });
});
mount(() => (
  <View class="flex-1 bg-background">
    <RangeBar length={() => 9} width={() => 900} fps={() => 30} x={(t) => t * 100} />
  </View>
));
