// A test-only entry: the app, plus F6, which opens compositions/layers.tsx in a TSX tab (with a picture, `photo`, and a sound,
// `music`, added at its end in the test's project), and F8, which picks the layer `badge` and the sound together, as a marquee in the
// composition's graph does. palette-effects.test.tsx adds effects from the palette on it.
import { keymap } from 'nsh';
import { openTab } from '../store';
import { pickTsx } from '../features/tsx-picked';
import '../App';

keymap.bind(
  {
    f6: () => openTab({ kind: 'tsx', name: 'compositions/layers.tsx' }),
    f8: () => pickTsx({ kind: 'layers', layers: ['badge', 'music'] }),
  },
  { when: 'always' },
);
