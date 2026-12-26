import { keymap, mount, signal, Storage, View } from 'nsh';
import { tabs, timeline } from '../store';
import { TabSide } from '../features/tab-column';
import { HeightGrip } from '../features/curve-tools';
import { curveHeight } from '../features/params';
import { previewZoom } from '../features/preview-zoom';
import { PreviewQuality } from '../features/preview-quality-menu';
import { st } from '../features/preview-stage';
import { layoutDragging } from '../ui/collapse';

tabs.set([{ kind: 'tsx', name: 'compositions/film.tsx' }]);
timeline.set({ composition: 'film', asset: null, duration: 5, fps: 30, width: 1600, height: 900, scenes: [], tracks: [], notes: [], examples: [] });
const room = signal({ width: 0, height: 0 });
let watching = false;
let samples = 0;
keymap.bind(
  {
    f6: () => {
      watching = true;
      samples = 0;
      void Storage.setItem('test.before', String(st().loadSeq));
    },
    f7: () => void Storage.setItem('test.after', JSON.stringify({ loads: st().loadSeq, samples })),
  },
  { when: 'always' },
);
mount(() => {
  previewZoom(room, () => false);
  return (
    <TabSide>
      <View class="flex-1">
        <View
          class="flex-1"
          testID="room"
          onLayout={(e) => {
            room.set(e.bounds.size);
            if (watching && layoutDragging()) samples++;
          }}
        >
          <View class="absolute right-0 top-0">
            <PreviewQuality compact={room().width < 500} />
          </View>
        </View>
        <HeightGrip />
        <View style={{ height: curveHeight() }} />
      </View>
    </TabSide>
  );
});
