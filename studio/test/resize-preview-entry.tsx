import { keymap, mount, pixelRatio, signal, Storage, View, windowSize } from 'nsh';
import { composition, timeline } from '../store';
import { closeScope, newScope } from '../scope';
import { TabSide } from '../features/tab-column';
import { HeightGrip } from '../features/curve-tools';
import { curveHeight } from '../features/params';
import { previewZoom } from '../features/preview-zoom';
import { bakeScale } from '../features/preview-quality';
import { PreviewQuality } from '../features/preview-quality-menu';
import { st } from '../features/preview-stage';
import { layoutDragging } from '../ui/collapse';

composition.set('film');
timeline.set({ composition: 'film', asset: null, duration: 5, fps: 30, width: 1600, height: 900, scenes: [], tracks: [], notes: [], examples: [] });
const room = signal({ width: 0, height: 0 });
let heldWrongScale = false;
let initial = 0;
let samples = 0;
keymap.bind(
  {
    f6: () => {
      initial = bakeScale();
      heldWrongScale = false;
      samples = 0;
      void Storage.setItem('test.before', String(st().loadSeq));
    },
    f7: () => void Storage.setItem('test.after', JSON.stringify({ loads: st().loadSeq, initial, scale: bakeScale(), samples, heldWrongScale })),
    f8: () => timeline.set({ ...timeline()!, width: 400, height: 224 }),
    f10: () => {
      timeline.set({ ...timeline()!, width: 3840, height: 2160 });
      void Storage.setItem('test.uhd', JSON.stringify({ scale: bakeScale(), window: windowSize(), dpr: pixelRatio() }));
    },
    f9: () => {
      const film = timeline()!;
      const before = bakeScale();
      const other = newScope('other');
      const small = other.run(() => {
        timeline.set(film);
        previewZoom(
          () => ({ width: 12, height: 12 }),
          () => false,
        );
        return bakeScale();
      });
      closeScope(other);
      void Storage.setItem('test.window-scales', JSON.stringify([before, small, bakeScale()]));
    },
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
            if (initial && layoutDragging()) {
              samples++;
              if (bakeScale() !== initial) heldWrongScale = true;
            }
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
