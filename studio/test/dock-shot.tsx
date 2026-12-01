// A test-only entry: the app, plus keys that hold a panel drag mid-way, so the web target (which cannot hold a drag)
// can take a picture of the drop indicator. The headless tests drive the real drags.
//   F9   over the window's right edge: a column of its own there
//   F10  over the conversation's header: a tab there
//   F11  over the top of the preview: above it
//   F12  over the left of the preview: left of it, a new column between
import { keymap } from 'nsh';
import { dragAt, draggingPanel, dropAt } from '../panels';
import { holdDrag } from '../ui/panel';
import '../App';

keymap.bind(
  {
    f9: () => void holdDrag('library', { x: 1420, y: 400 }),
    f10: () => void holdDrag('library', { x: 300, y: 36 }),
    f11: () => void holdDrag('library', { x: 960, y: 160 }),
    f12: () => void holdDrag('library', { x: 560, y: 360 }),
    escape: () => {
      draggingPanel.set(null);
      dropAt.set(null);
      dragAt.set(null);
    },
  },
  { when: 'always' },
);
