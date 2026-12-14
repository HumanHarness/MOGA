// A test-only entry: the app, plus F6, which opens compositions/layers.tsx (engine/fixture/source/layers.tsx, copied
// into the project the server serves) in a TSX tab. timeline-tsx.test.tsx opens its layers and nodes on the timeline.
import { keymap } from 'nsh';
import { openTab } from '../store';
import '../App';

keymap.bind({ f6: () => openTab({ kind: 'tsx', name: 'compositions/layers.tsx' }) }, { when: 'always' });
