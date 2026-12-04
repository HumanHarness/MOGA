// A test-only entry: the app, plus F6, which writes a small composition with its own elements (a title, a card), a
// nested composition naming another composition, and an inline nested composition, then opens it in a tab. The tab
// column's element list (tab-elements.test.tsx) is looked at on it: the seeded compositions hold only nested ones. F7
// deletes it again.
import { keymap } from 'nsh';
import { op } from '../api';
import { loadProject, openTab } from '../store';
import '../App';

const DEMO = {
  version: 2,
  meta: { title: '元素列表演示', width: 1920, height: 1080, fps: 30, duration: 4, background: '{md.sys.color.surface}' },
  elements: [
    { id: 'demo-title', use: 'title', start: 0, end: 4, props: { text: '元素列表', y: 260 } },
    { id: 'demo-card', type: 'shape', start: 0.25, end: 4, props: { x: 960, y: 560, w: 640, h: 260, fill: '{md.sys.color.primary-container}', radius: 32 } },
    { id: 'demo-shot', type: 'composition', start: 0.5, end: 4, props: { composition: 'teaser-slash', x: 1560, y: 860, w: 480, h: 270 } },
    {
      id: 'demo-inner',
      type: 'composition',
      start: 1,
      end: 3,
      elements: [{ id: 'demo-inner-card', type: 'shape', props: { x: 360, y: 860, w: 360, h: 200, fill: '{md.sys.color.tertiary-container}', radius: 24 } }],
    },
  ],
};

keymap.bind(
  {
    f6: () =>
      void op('put_composition', { name: 'list-demo', composition: DEMO })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'composition', name: 'list-demo' })),
    // the project is shared with the other tests: the composition goes when the test is done
    f7: () => void op('delete_composition', { name: 'list-demo' }).then(() => loadProject()),
  },
  { when: 'always' },
);
