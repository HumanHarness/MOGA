import { keymap, mount, signal, View } from 'nsh';
import { holdWhile } from '../background';
import { projectId } from '../api';
import { composition, playhead, timeline } from '../store';
import { bakeAsShown } from '../features/bake-preview';
import { baked, bakeView } from '../features/bake-status';
import { PlayBar, setTimeView, timeFull } from '../features/preview-time';
import { previewZoom } from '../features/preview-zoom';
import { pickFrame, setSpan } from '../features/feedback';

projectId.set('test-zoom');
composition.set('film');
// At 800 × 500, adding the zoom row used to take this frame across the half-resolution boundary.
timeline.set({ composition: 'film', asset: null, duration: 20, fps: 30, width: 800, height: 900, tracks: [], scenes: [], examples: [], notes: [] });
// Keep the scheduler active but prevent another bake from concealing a reset of the completed seconds.
holdWhile(() => true);
keymap.bind(
  {
    f1: () => pickFrame(playhead()),
    f2: () => setSpan(0, 1 / 30, 0),
    f3: () => setSpan(5, 20, 20),
    f4: bakeAsShown,
    f5: () => {
      const key = bakeView().key;
      for (let second = 0; second < 10; second++) baked(key, second);
    },
    f6: () => setTimeView({ from: 3, to: 5 }),
    f7: () => setTimeView({ from: 9, to: 11 }),
    f8: () => setTimeView({ from: 13, to: 15 }),
    f9: () => playhead.set(1),
    f10: () => setTimeView(timeFull()),
    f11: () => setSpan(5, 15, 10),
    f12: () => {
      timeline.set({ ...timeline()!, fps: 60 });
      setTimeView({ from: 14, to: 16 });
    },
  },
  { when: 'always' },
);

mount(() => {
  const room = signal({ width: 0, height: 0 });
  previewZoom(room, () => false);
  return (
    <View class="flex-1">
      <View class="flex-1" onLayout={(e) => room.set(e.bounds.size)} testID="frame-room" />
      <View class="flex-row">
        <PlayBar d={20} badge />
      </View>
    </View>
  );
});
