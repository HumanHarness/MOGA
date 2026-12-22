import { keymap } from 'nsh';
import { server } from '../api';
import { openTab, playhead } from '../store';
import { open } from '../panels';
import { pickTsx } from '../features/tsx-picked';
import '../App';

// The test's own process has no network, so the app asks for its steps (scripts/test-extension-panel.ts), which checks the
// files and fails the run when one is not as it should be.
const step = (name: string) => () => void fetch(`${server()}/test/${name}`, { method: 'POST' });

keymap.bind(
  {
    f1: step('undo'),
    f2: step('unchanged'),
    f3: step('written'),
    f4: step('break'),
    f5: step('fix'),
    f10: step('reset'),
    f6: () => openTab({ kind: 'tsx', name: 'compositions/gust.tsx' }),
    f7: () => {
      pickTsx({ kind: 'node', layer: 'snow', node: 'gust' });
      open('extension:@local/wind/wind');
    },
    f8: () => pickTsx({ kind: 'layer', layer: 'snow' }),
    f9: () => playhead.set(1.2),
  },
  { when: 'always' },
);
