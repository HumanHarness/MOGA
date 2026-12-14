// The four versions are already in the temporary project made by studio-seed --version-grid.
import { keymap } from 'nsh';
import { openTab, playhead } from '../store';
import '../App';

keymap.bind(
  {
    f6: () => {
      openTab({ kind: 'composition', name: 'version-grid-demo' });
      playhead.set(0);
    },
  },
  { when: 'always' },
);
