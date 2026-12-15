import { op } from '../api';
import { keymap } from 'nsh';
import { openTab } from '../store';
import { hide, open } from '../panels';
import { TOOL_ID } from '../features/tool-panel';
import { pickTsx } from '../features/tsx-picked';
import '../App';

keymap.bind(
  {
    f2: () => {
      hide(TOOL_ID);
      openTab({ kind: 'tsx', name: 'compositions/console.tsx' });
    },
    f3: () => {
      hide(TOOL_ID);
      openTab({ kind: 'tsx', name: 'compositions/inputs.tsx' });
    },
    f4: () => {
      hide(TOOL_ID);
      openTab({ kind: 'tsx', name: 'compositions/linked.tsx' });
    },
    f5: () => {
      hide(TOOL_ID);
      openTab({ kind: 'tsx', name: 'compositions/inline.tsx' });
    },
    f9: () => openTab({ kind: 'tsx', name: 'compositions/shot.tsx' }),
    f10: () => void op('put_tool_panel', { toolSource: 'function panel(){return <GesturePad version={1} title="Orbit" mapping="orbit" />}' }),
    f8: () => void op('put_tool_panel', { toolSource: 'function panel(){return <GesturePad version={1} title="Twist" mapping="turn" />}' }),
    f6: () => openTab({ kind: 'tsx', name: 'compositions/layers.tsx' }),
    f7: () => {
      pickTsx({ kind: 'layer', layer: 'badge' });
      open(TOOL_ID);
    },
  },
  { when: 'always' },
);
