// The four versions are already in the temporary project made by studio-seed --version-grid.
import { keymap } from 'nsh';
import { playhead } from '../store';
import { openComposition } from '../features/open-composition';
import '../App';

keymap.bind(
  {
    f6: () => {
      openComposition('version-grid-demo');
      playhead.set(0);
    },
  },
  { when: 'always' },
);
