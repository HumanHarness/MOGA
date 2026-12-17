// A test-only entry: the app, plus F6, which opens compositions/clip.tsx (one <Video id="clip"> in its clock group) in a TSX tab.
// clip-speed.test.tsx looks at the clip's speed in the tab column.
import { keymap } from 'nsh';
import { openTab } from '../store';
import '../App';

keymap.bind({ f6: () => openTab({ kind: 'tsx', name: 'compositions/clip.tsx' }) }, { when: 'always' });
