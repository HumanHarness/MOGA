// A test-only entry: the app, plus F6, which opens compositions/layers.tsx (engine/fixture/source/layers.tsx, copied
// into the project the server serves) in a TSX tab, F8, which gives its badge's nodes long and fine values (a
// 1920 × 1080 bar with a 24.25 corner, a star of 123456.75), and F7, which puts them back as the fixture has them, so the project shared
// with other runs ends as it began. value-fields.test.tsx looks at their number fields.
import { keymap } from 'nsh';
import { openTab } from '../store';
import { editTsx } from '../features/tsx-open';
import '../App';

const set = (values: [node: string, attr: string, value: number][]) => {
  for (const [node, attr, value] of values) void editTsx({ layer: 'badge', edit: { edit: 'value', node, attr, value: `{${value}}` } });
};

keymap.bind(
  {
    f6: () => openTab({ kind: 'tsx', name: 'compositions/layers.tsx' }),
    f8: () =>
      set([
        ['bar', 'w', 1920],
        ['bar', 'h', 1080],
        ['bar', 'radius', 24.25],
        ['spark', 'radius', 123456.75],
        ['spark', 'inner', 0.856],
      ]),
    f7: () =>
      set([
        ['bar', 'w', 60],
        ['bar', 'h', 180],
        ['bar', 'radius', 30],
        ['spark', 'radius', 40],
        ['spark', 'inner', 0.5],
      ]),
  },
  { when: 'always' },
);
