// A test-only entry: the app, plus F6, which opens compositions/layers.tsx (engine/fixture/source/layers.tsx, copied
// into the project the server serves) in a TSX tab, F8, which gives its badge's bar radius two keyframes (30 at 0 s,
// 90 at 0.6 s, eased out), and F7, which writes the radius back to 30, so the project shared with other runs ends as
// it began. tsx-keys.test.tsx looks at the play bar's keyframe row on it.
import { keymap } from 'nsh';
import { openTab } from '../store';
import { editTsx } from '../features/tsx-open';
import '../App';

const at = (value: string) =>
  void editTsx({
    layer: 'badge',
    edit: { edit: 'value', node: 'bar', attr: 'radius', value },
  });

keymap.bind(
  {
    f6: () => openTab({ kind: 'tsx', name: 'compositions/layers.tsx' }),
    f8: () => at("{[{ at: 0, value: 30 }, { at: 0.6, value: 90, ease: 'out' }]}"),
    f7: () => at('{30}'),
  },
  { when: 'always' },
);
