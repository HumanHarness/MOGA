import { keymap, mount, View } from 'nsh';
import { composition, playhead, timeline } from '../store';
import { checked, baked, startView, bakeView, decodedSecond, baking, heardBake } from '../features/bake-status';
import { bakeThenPlay } from '../features/bake-buffer';
import { BakeCount, BakePlayButton } from '../features/bake-play';
import { PlayBar } from '../features/preview-time';

composition.set('film');
timeline.set({ composition: 'film', asset: null, duration: 16, fps: 30, width: 320, height: 180, tracks: [], scenes: [], examples: [], notes: [] });
let complete = 0;
function frameReady() {
  complete++;
  heardBake({
    composition: 'film',
    second: 4,
    request: 'frames',
    share: complete / 30,
    framePart: {
      second: 4,
      segment: 'second-four',
      fps: 30,
      width: 320,
      height: 180,
      files: Array.from({ length: 30 }, (_, i) => (i < complete ? String(i) : null)),
    },
  });
}
keymap.bind(
  {
    f8: () => {
      playhead.set(8);
      startView('film|frames', 'film');
      checked('film|frames', []);
      baking('film|frames', 4, 'frames');
      complete = 0;
      frameReady();
    },
    f9: frameReady,
    f1: () => {
      startView('film|1', 'film');
      checked('film|1', [4, 5, 6, 7], false, { 4: 'quarter-four' });
      for (let s = 8; s < 16; s++) baked(bakeView().key, s, true);
      bakeThenPlay('film');
    },
    f2: () => playhead.set(1 / 30),
    f3: () => playhead.set(0),
    f4: () => decodedSecond(4, 'old-four', false),
    f5: () => decodedSecond(4, 'quarter-four', false),
    f6: () => decodedSecond(4, 'quarter-four', true),
    f7: () => {
      playhead.set(4.5);
      // Leave one segment unresolved so the count remains visible.
      checked('film|1', [4, 5, 6]);
      bakeThenPlay('film');
    },
  },
  { when: 'always' },
);
mount(() => (
  <View class="flex-1 justify-center bg-background p-(--space-5)">
    <View class="flex-row">
      <PlayBar d={16} />
    </View>
    <View class="flex-row">
      <BakePlayButton />
      <View class="w-40">
        <BakeCount room />
      </View>
    </View>
  </View>
));
