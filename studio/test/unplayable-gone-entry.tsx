// A test-only entry: the notice of what the preview leaves out (features/stage-page.ts `unplayable`), as the stage says it
// of the reference video shown. F5 says a page failed, F6 that another page is drawn after all, F7 that this one is, F8
// shows another video, F9 says something else at the bottom of the window.
import { keymap, mount, Text, View } from 'nsh';
import { Snackbar } from '../features/snackbar';
import { load, onMessage } from '../features/preview-stage';
import { notice, reference, tell } from '../store';

const say = (m: object) => onMessage(JSON.stringify(m));
let shows = 0;
reference.set('media/0.mp4');
keymap.bind(
  {
    f5: () => say({ type: 'unplayable', src: 'pages/card.html', message: 'its script threw', html: true, failed: true }),
    f6: () => say({ type: 'playable', src: 'pages/other.html' }),
    f7: () => say({ type: 'playable', src: 'pages/card.html' }),
    f8: () => reference.set(`media/${++shows}.mp4`),
    f9: () => tell('Copied', undefined, true),
    // what is shown is loaded again, as an edit does
    f10: () => load(),
  },
  { when: 'always' },
);
mount(() => (
  <View class="flex-1 bg-surface-container">
    <Text testID="up">{notice() ? 'up' : 'none'}</Text>
    <Snackbar />
  </View>
));
