// A test-only entry: the Studio, plus keys that hold a panel drag mid-way (F9 over the right edge, F10 over the conversation's header), so the web target
// (which cannot hold a drag) can take a picture of the drop indicator. The headless dock test drives the real drag.
import { keymap } from 'nsh';
import { dragAt, draggingPanel, dropDock, dropOnto, dropSplit } from '../panels';
import '../App';

keymap.bind(
  {
    f9: () => {
      draggingPanel.set('library');
      dropDock.set('right');
      dragAt.set({ x: 1180, y: 320 });
    },
    // over the conversation's header: dropped there, the two would share its place as tabs
    // over the top half of the conversation's body: dropped there, it would be stacked above it
    f11: () => {
      draggingPanel.set('library');
      dropSplit.set({ id: 'chat', side: 'above', x: 88, y: 8, w: 400, h: 442 });
      dragAt.set({ x: 300, y: 240 });
    },
    f10: () => {
      draggingPanel.set('library');
      dropOnto.set('chat');
      dragAt.set({ x: 300, y: 36 });
    },
  },
  { when: 'always' },
);
