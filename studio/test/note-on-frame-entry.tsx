// A test-only entry: the Studio, plus F6, which keeps a comment on a region of the seeded film: circling one takes a
// frame that is drawn, which a test with no window has not.
import { keymap } from 'nsh';
import { addNote } from '../notes';
import '../App';

keymap.bind({ f6: () => void addNote({ t: 5, region: { x: 480, y: 270, w: 480, h: 270 } }, '这块太空', { quote: false, held: true }) }, { when: 'always' });
