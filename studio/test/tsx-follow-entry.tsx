import { keymap, Storage } from 'nsh';
import { rpc } from '../api';
import { active, closeTab, tabs } from '../store';
import { columnRefs, pins } from '../features/pins';
import { tsxState, tsxLines } from '../features/tsx-open';
import { spots } from '../ui/spot';
import '../App';

keymap.bind(
  {
    f6: () => void rpc('rename', { kind: 'composition', from: 'main', to: 'intro' }),
    f7: () => void rpc('delete_composition', { name: 'intro' }),
    f8: () => closeTab(active()),
    f9: () =>
      void Storage.setItem(
        'test.remaining',
        JSON.stringify([
          tabs().length,
          pins().length,
          columnRefs().tabs.size,
          columnRefs().cells.size,
          [...spots().keys()].filter((k) => /^(tab|pin)-tsx-/.test(k)).length,
          tsxState().path,
          !!tsxLines(),
        ]),
      ),
  },
  { when: 'always' },
);
