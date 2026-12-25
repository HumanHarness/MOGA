// A test-only entry: the app, plus F6, which reads the open project's details again as an edit from anywhere does, so
// what follows them is drawn again while settings.test.tsx holds a press on a section.
import { keymap } from 'nsh';
import { info } from '../store';
import '../App';

keymap.bind({ f6: () => info.set({ ...info()! }) }, { when: 'always' });
