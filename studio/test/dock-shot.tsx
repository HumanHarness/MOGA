// A test-only entry: the Studio, plus keys that hold a panel drag mid-way (F9 over the right edge, F10 over the conversation's header), so the web target
// (which cannot hold a drag) can take a picture of the drop indicator. The headless dock test drives the real drag.
import { keymap } from 'nsh';
import { dragAt, draggingPanel, dropDock, dropOnto } from '../panels';
import '../App';

keymap.bind(
  {
    f9: () => {
      draggingPanel.set('library');
      dropDock.set('right');
      dragAt.set({ x: 1180, y: 320 });
    },
    // over the conversation's header: dropped there, the two would share its place as tabs
    f10: () => {
      draggingPanel.set('library');
      dropOnto.set('chat');
      dragAt.set({ x: 300, y: 36 });
    },
  },
  { when: 'always' },
);
