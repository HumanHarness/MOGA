// A test-only entry: the app, plus F6, which opens compositions/clip.tsx (one <Video id="clip"> in its clock group) in a
// TSX tab, and F7, which puts the playhead at 3 s. clip-freeze.test.tsx holds the frame there from the clip's menu.
import { keymap } from 'nsh';
import { openTab, playhead } from '../store';
import '../App';

keymap.bind({ f6: () => openTab({ kind: 'tsx', name: 'compositions/clip.tsx' }), f7: () => playhead.set(3) }, { when: 'always' });
