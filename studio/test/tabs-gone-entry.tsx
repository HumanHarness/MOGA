// A test-only entry: the app, plus F6, which writes two small compositions, opens each in a tab after the teaser's (the second in front)
// and pins the first; and F7, which deletes the second the way an agent would (the operation, outside the library), so
// tabs-gone.test.tsx sees both ways a deleted composition's tab closes.
import { keymap } from 'nsh';
import { op, rpc } from '../api';
import { loadProject, openTab } from '../store';
import { pin } from '../features/pins';
import '../App';

const meta = { title: '删除演示', width: 1920, height: 1080, fps: 30, duration: 3, background: '{md.sys.color.surface}' };
const doc = (text: string) => ({
  version: 2,
  meta,
  elements: [{ id: 'gone-title', use: 'title', start: 0, end: 3, props: { text, y: 480 } }],
});

async function seed() {
  await op('put_composition', { name: 'gone-a', composition: doc('甲') });
  await op('put_composition', { name: 'gone-b', composition: doc('乙') });
  await loadProject();
  openTab({ kind: 'composition', name: 'teaser' });
  openTab({ kind: 'composition', name: 'gone-a' });
  pin({ kind: 'composition', name: 'gone-a' });
  openTab({ kind: 'composition', name: 'gone-b' });
}

keymap.bind({ f6: () => void seed(), f7: () => void rpc('delete_composition', { name: 'gone-b' }) }, { when: 'always' });
