// A test-only entry: the app, plus F6, which writes a small composition and then a second version of it where one
// element changed (diff-card moves), one was added (diff-new) and one removed (diff-old), and opens that version in the
// compare tab as History's row would. diff-rows.test.tsx looks at the element list's change colours on it. F7 deletes it.
import { keymap } from 'nsh';
import { op, rpc, type Commit } from '../api';
import { loadProject, loadVersions, openTab, versions } from '../store';
import { openCompare } from '../features/review';
import '../App';

const NAME = 'diff-demo';
const meta = { title: '改动列表演示', width: 1920, height: 1080, fps: 30, duration: 4, background: '{md.sys.color.surface}' };
const title = { id: 'diff-title', use: 'title', start: 0, end: 4, props: { text: '改动', y: 200 } };
const card = (x: number) => ({
  id: 'diff-card',
  type: 'shape',
  start: 0,
  end: 4,
  props: { x, y: 600, w: 480, h: 240, fill: '{md.sys.color.primary-container}', radius: 32 },
});
const box = (id: string, x: number, fill: string) => ({ id, type: 'shape', start: 0, end: 4, props: { x, y: 900, w: 360, h: 140, fill, radius: 24 } });
const BEFORE = { version: 2, meta, elements: [title, card(520), box('diff-old', 1400, '{md.sys.color.tertiary-container}')] };
const AFTER = { version: 2, meta, elements: [title, card(820), box('diff-new', 400, '{md.sys.color.secondary-container}')] };

async function seed() {
  await op('put_composition', { name: NAME, composition: BEFORE });
  await op('put_composition', { name: NAME, composition: AFTER });
  await loadProject();
  await loadVersions();
  const c = versions().find((v: Commit) => v.changes.some((x) => x.path.includes(NAME)));
  openTab({ kind: 'composition', name: NAME });
  if (c?.parent) openCompare({ from: c.parent, to: c.id, title: NAME, composition: NAME });
}

keymap.bind(
  {
    f6: () => void seed(),
    // the project is shared with the other tests: the composition goes when the test is done
    f7: () => void rpc('delete_composition', { name: NAME }).then(() => loadProject()),
  },
  { when: 'always' },
);
