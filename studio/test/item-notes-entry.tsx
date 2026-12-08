// A test-only entry: the app, plus keys that open the tabs whose items are not compositions: F6 the reference video,
// F7 a picture, F8 a sound (item-notes.test.tsx adds the picture and the sound to the seeded project's media/).
import { keymap } from 'nsh';
import { openTab } from '../store';
import '../App';

keymap.bind(
  {
    f6: () => openTab({ kind: 'reference', name: 'media/reference.mp4' }),
    f7: () => openTab({ kind: 'media', name: 'media/poster.png' }),
    f8: () => openTab({ kind: 'media', name: 'media/beat.mp3' }),
  },
  { when: 'always' },
);
