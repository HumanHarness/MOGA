import { keymap, mount, signal, Storage, View, type WebViewRef } from 'nsh';
import { composition, playing, timeline } from '../store';
import { projectId } from '../api';
import { TabSide } from '../features/tab-column';
import { HeightGrip } from '../features/curve-tools';
import { curveHeight } from '../features/params';
import { previewZoom } from '../features/preview-zoom';
import { previewScale } from '../features/preview-quality';
import { PreviewQuality } from '../features/preview-quality-menu';
import { load, st } from '../features/preview-stage';
import { layoutDragging } from '../ui/collapse';
import { uiZoom } from '../ui/zoom';

projectId.set('test-resize');
composition.set('film');
timeline.set({ composition: 'film', asset: null, duration: 5, fps: 30, width: 1600, height: 900, scenes: [], tracks: [], notes: [], examples: [] });
const room = signal({ width: 0, height: 0 });
let heldWrongScale = false;
let initial = 0;
let samples = 0;
keymap.bind(
  {
    f1: () => {
      const own = st();
      const web = own.web;
      const loads: number[][] = [];
      own.web = {
        postMessage(raw: string) {
          const m = JSON.parse(raw);
          if (m.type === 'load') loads.push([m.previewScale, m.bakeScale]);
        },
      } as WebViewRef;
      try {
        load();
      } finally {
        own.web = web;
      }
      void Storage.setItem('test.load-scales', JSON.stringify(loads));
    },
    f2: () => uiZoom.set(uiZoom() === 1 ? 2 : 1),
    f3: () => playing.set(!playing()),
    f4: () => projectId.set('test-resize'),
    f6: () => {
      initial = previewScale();
      heldWrongScale = false;
      samples = 0;
      void Storage.setItem('test.before', String(st().loadSeq));
    },
    f7: () => void Storage.setItem('test.after', JSON.stringify({ loads: st().loadSeq, initial, scale: previewScale(), samples, heldWrongScale })),
    f8: () => {
      composition.set('small');
      timeline.set({ ...timeline()!, composition: 'small', width: 400, height: 224 });
    },
    f9: () => {
      room.set({ width: 0, height: 0 });
      composition.set('poster');
      timeline.set({ ...timeline()!, composition: 'poster', width: 1080, height: 1920 });
    },
    f10: () => room.set({ width: 1000, height: 500 }),
    f11: () => projectId.set('second-project'),
    f12: () => room.set({ width: 2000, height: 2000 }),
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
              if (previewScale() !== initial) heldWrongScale = true;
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
