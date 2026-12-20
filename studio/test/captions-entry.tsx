// A test-only entry: the app, plus F6, which opens compositions/film.tsx in a TSX tab, and F7, which puts the playhead
// at 1.5 s. captions-shots.test.tsx makes its captions from a track's menu.
import { keymap } from 'nsh';
import { openTab, playhead } from '../store';
import '../App';

keymap.bind({ f6: () => openTab({ kind: 'tsx', name: 'compositions/film.tsx' }), f7: () => playhead.set(1.5) }, { when: 'always' });
