import { keymap } from 'nsh';
import { server } from '../api';
import { openTab } from '../store';
import { open } from '../panels';
import { pickTsx } from '../features/tsx-picked';
import '../App';

// The test's own process has no network, so the app asks for its steps (scripts/test-extension-view.ts).
const step = (name: string) => () => void fetch(`${server()}/test/${name}`, { method: 'POST' });

keymap.bind(
  {
    f1: step('drew'),
    f2: step('typed'),
    f3: step('start_fails'),
    f4: step('second'),
    f5: step('alive'),
    f6: () => openTab({ kind: 'tsx', name: 'compositions/gust.tsx' }),
    f7: () => {
      pickTsx({ kind: 'node', layer: 'snow', node: 'gust' });
      open('extension:@local/tester/view');
    },
    f8: step('reset'),
  },
  { when: 'always' },
);
