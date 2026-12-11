// A test-only entry: the app, plus F6, which writes a composition with one element of each kind (words, a star shape,
// code, a nested composition, a group with its own icon, a colour grade), opens it at 1 s and opens three of its
// elements in tabs of their own (element-icons.test.tsx); F8 puts the composition teaser in front, F9 it again. F7
// deletes it.
import { keymap } from 'nsh';
import { op, rpc } from '../api';
import { loadProject, openTab, playhead } from '../store';
import '../App';

const ALL = { start: 0, end: 4 };
const DEMO = {
  version: 2,
  meta: { title: '图标演示', width: 1920, height: 1080, fps: 30, duration: 4, background: '{md.sys.color.surface}' },
  elements: [
    { id: 'title', name: 'icondemo 标题', type: 'text', ...ALL, props: { text: '图标演示', x: 960, y: 200, fontSize: 96, color: '{md.sys.color.on-surface}' } },
    {
      id: 'star',
      name: 'icondemo 星形',
      type: 'shape',
      ...ALL,
      props: { kind: 'star', sides: 5, x: 480, y: 600, w: 360, h: 360, fill: '{md.sys.color.primary}' },
    },
    { id: 'wave', name: 'icondemo 代码', type: 'code', ...ALL, props: { html: '<canvas></canvas>', x: 960, y: 600, w: 360, h: 360 } },
    { id: 'slash', name: 'icondemo 嵌套', type: 'composition', ...ALL, props: { composition: 'teaser-slash', x: 1440, y: 600, w: 480, h: 270 } },
    {
      id: 'cluster',
      name: 'icondemo 分组',
      ...ALL,
      icon: 'sparkles',
      label: 'pink',
      elements: [{ id: 'dot', type: 'shape', ...ALL, props: { kind: 'ellipse', x: 960, y: 940, w: 120, h: 120, fill: '{md.sys.color.tertiary}' } }],
    },
    { id: 'grade', name: 'icondemo 调色', type: 'adjustment', props: { saturation: 0.6 } },
  ],
};

keymap.bind(
  {
    f6: () =>
      void op('put_composition', { name: 'icons-demo', composition: DEMO })
        .then(() => loadProject())
        .then(() => {
          for (const id of ['wave', 'grade', 'star']) openTab({ kind: 'doc', name: `layer:icons-demo##${id}` });
          openTab({ kind: 'composition', name: 'icons-demo' });
          playhead.set(1);
        }),
    // another composition in front: the element tabs keep their own icons
    f8: () => openTab({ kind: 'composition', name: 'teaser' }),
    f9: () => openTab({ kind: 'composition', name: 'icons-demo' }),
    f7: () => void rpc('delete_composition', { name: 'icons-demo' }).then(() => loadProject()),
  },
  { when: 'always' },
);
