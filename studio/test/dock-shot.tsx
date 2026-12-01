// A test-only entry: the Studio, plus a key (F9) that holds a panel drag mid-way over the right edge, so the web target
// (which cannot hold a drag) can take a picture of the drop indicator. The headless dock test drives the real drag.
import { keymap } from 'nsh';
import { dragAt, draggingPanel, dropDock } from '../panels';
import '../App';

keymap.bind(
  {
    f9: () => {
      draggingPanel.set('library');
      dropDock.set('right');
      dragAt.set({ x: 1180, y: 320 });
    },
  },
  { when: 'always' },
);
