import { keymap } from 'nsh';
import { server } from '../api';
import { openTab } from '../store';
import { open } from '../panels';
import { pickTsx } from '../features/tsx-picked';
import '../App';

// The test's own process has no network, so the app asks for its steps (scripts/test-extension-examples.ts).
const step = (name: string) => () => void fetch(`${server()}/test/${name}`, { method: 'POST' });

keymap.bind(
  {
    f1: step('swayed'),
    f2: step('still'),
    f3: step('lit'),
    f4: step('violet'),
    f6: () => openTab({ kind: 'tsx', name: 'compositions/gust.tsx' }),
    f7: () => {
      pickTsx({ kind: 'layer', layer: 'lens' });
      open('extension:@local/handheld/handheld');
    },
    f8: () => open('extension:@local/aurora/aurora'),
    f10: step('eased'),
    f11: step('one'),
    f12: step('made'),
    'shift+f5': () => open('extension:@local/comfyui/comfyui'),
    f5: () => {
      pickTsx({ kind: 'layer', layer: 'words' });
      open('extension:@local/ease/ease');
    },
    f9: () => pickTsx({ kind: 'layer', layer: 'aurora' }),
  },
  { when: 'always' },
);
