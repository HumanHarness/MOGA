// A test-only entry for tsx-kinds.test.tsx: the app, plus F6, which opens compositions/kinds.tsx in its tab, and F8, which
// holds the time the app reads, or lets it go on, so two presses are a double press however slow the machine.
import { keymap } from 'nsh';
import { hide } from '../panels';
import { openTab } from '../store';
import '../App';

const now = Date.now;
let held = false;
keymap.bind(
  {
    f2: () => hide('chat'),
    f6: () => openTab({ kind: 'tsx', name: 'compositions/kinds.tsx' }),
    f8: () => {
      const at = now();
      held = !held;
      Date.now = held ? () => at : now;
    },
  },
  { when: 'always' },
);
