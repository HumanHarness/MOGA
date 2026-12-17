// A test-only entry: the app, plus F6, which opens compositions/el-outro.tsx (examples/sample's outro, converted to TSX
// with convert_project) in a TSX tab. timeline-kinds.test.tsx looks at its rows on the timeline.
import { keymap } from 'nsh';
import { openTab } from '../store';
import '../App';

keymap.bind({ f6: () => openTab({ kind: 'tsx', name: 'compositions/el-outro.tsx' }) }, { when: 'always' });
