// A test-only entry: the Studio, plus F6, which circles a region of the seeded film holding two of its elements, as a
// marquee does: one drawn by hand takes a frame that is drawn, which a test with no window has not.
import { keymap } from 'nsh';
import { selection } from '../store';
import '../App';

const REGION = { x: 480, y: 270, w: 480, h: 270 };
const circle = () => selection.set({ scope: 'frame', t: 1, scene: 'teaser', region: REGION, layers: ['intro', 'team'], label: '' });

keymap.bind({ f6: circle }, { when: 'always' });
