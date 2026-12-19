// A test-only entry: the app, plus F8, which picks the three subtitle clips of the seeded `subs` (the web target holds
// no Shift through a press). timeline-nest-clips.test.tsx nests them from a clip's menu.
import { keymap } from 'nsh';
import { pickMany } from '../features/feedback';
import '../App';

keymap.bind({ f8: () => pickMany(['sub1/line1', 'sub2/line2', 'sub3/line3'].map((layer) => ({ scene: '', layer }))) }, { when: 'always' });
