// A test-only entry: the app, plus F6, which opens compositions/layers.tsx (engine/fixture/source/layers.tsx, copied
// into the project the server serves) in a TSX tab, and F7, which writes its badge's bar radius back to 30, so the
// project shared with other runs ends as it began. tsx-nodes.test.tsx looks at the tab column on it.
import { hide } from '../panels';
import { keymap } from 'nsh';
import { openTab } from '../store';
import { editTsx } from '../features/tsx-open';
import '../App';

keymap.bind(
  {
    f1: () => hide('properties'),
    f2: () => hide('chat'),
    f6: () => openTab({ kind: 'tsx', name: 'compositions/layers.tsx' }),
    f7: () => void editTsx({ layer: 'badge', edit: { edit: 'value', node: 'bar', attr: 'radius', value: '{30}' } }),
  },
  { when: 'always' },
);
