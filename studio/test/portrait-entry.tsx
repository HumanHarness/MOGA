// A test-only entry: the app, plus F6, which writes a portrait (9:16) composition and opens it in a tab, and F7, which
// deletes it again (the seeded project has only landscape ones; preview-top.test.tsx looks at where its frame stands).
import { keymap } from 'nsh';
import { op, rpc } from '../api';
import { closeTab, loadProject, openTab, tabs } from '../store';
import '../App';

const TALL = {
  version: 2,
  meta: { title: '竖屏演示', width: 1080, height: 1920, fps: 30, duration: 3, background: '{md.sys.color.primary-container}' },
  elements: [{ id: 'tall-title', use: 'title', start: 0, end: 3, props: { text: '竖屏', y: 700 } }],
};

keymap.bind(
  {
    f6: () =>
      void op('put_composition', { name: 'tall-demo', composition: TALL })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'composition', name: 'tall-demo' })),
    // its tab closes first, so nothing asks for it once it is gone
    f7: () => {
      closeTab(tabs().findIndex((t) => t.kind === 'composition' && t.name === 'tall-demo'));
      void rpc('delete_composition', { name: 'tall-demo' }).then(() => loadProject());
    },
  },
  { when: 'always' },
);
