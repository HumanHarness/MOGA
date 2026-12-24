// A test-only entry for tsx-alone.test.tsx: tsx-nodes-entry.tsx's (F6 opens compositions/layers.tsx), plus F8, which
// holds the time the app reads, or lets it go on, so two presses are a double press however slow the machine; F9, which
// deletes the element the tab in front shows alone from the file; and F10, which undoes the last change.
import { keymap } from 'nsh';
import { here } from '../scope';
import { activeTab, refresh } from '../store';
import { stepHistory, writeOnRows } from '../features/own-writes';
import './tsx-nodes-entry';

const now = Date.now;
let held = false;
keymap.bind(
  {
    f8: () => {
      const at = now();
      held = !held;
      Date.now = held ? () => at : now;
    },
    f9: () => {
      const id = activeTab()?.only;
      if (id) void writeOnRows('delete_elements', { composition: 'layers', elements: [id] }, here()).then(() => refresh());
    },
    f10: () => void stepHistory('undo', here()).then(() => refresh()),
  },
  { when: 'always' },
);
