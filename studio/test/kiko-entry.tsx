import { keymap } from 'nsh';
import { openTab, playhead } from '../store';
import '../App';

keymap.bind(
  {
    f6: () => openTab({ kind: 'tsx', name: 'compositions/acceptance.tsx' }),
    f7: () => playhead.set(1),
    f8: () => playhead.set(0),
  },
  { when: 'always' },
);
