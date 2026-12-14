// A test-only entry: the app, plus F6, which opens compositions/layers.tsx (engine/fixture/source/layers.tsx, copied
// into the project the server serves) in a TSX tab, F8, which writes its badge's bar radius as 40, and F7, which writes
// it back to 30, so the project shared with other runs ends as it began. tsx-code.test.tsx looks at the code panel on it.
import { keymap } from 'nsh';
import { openTab } from '../store';
import { editTsx } from '../features/tsx-open';
import '../App';

const radius = (value: string) => void editTsx({ layer: 'badge', edit: { edit: 'value', node: 'bar', attr: 'radius', value } });

keymap.bind(
  {
    f6: () => openTab({ kind: 'tsx', name: 'compositions/layers.tsx' }),
    f8: () => radius('{40}'),
    f7: () => radius('{30}'),
  },
  { when: 'always' },
);
