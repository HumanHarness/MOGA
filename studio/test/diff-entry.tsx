// A test-only entry: the app, plus F6, which writes a small composition and then a second version of it where one
// element changed (diff-card moves), one was added (diff-new) and one removed (diff-old), and opens that version in the
// compare tab as History's row would. diff-rows.test.tsx looks at the element list's change colours on it. F7 deletes it.
import { keymap } from 'nsh';
import { rpc, type Commit } from '../api';
import { loadProject, loadVersions, versions } from '../store';
import { openComposition } from '../features/open-composition';
import { openCompare } from '../features/review';
import '../App';

const NAME = 'diff-demo';
const box = (id: string, x: number, y: number, w: number, h: number, fill: string) =>
  `<Rect id="${id}" x={${x}} y={${y}} w={${w}} h={${h}} radius={28} fill="{md.sys.color.${fill}}" />`;
const film = (...boxes: string[]) => `export const meta = { title: '改动列表演示' };
export default (
  <Composition id="${NAME}" width={1920} height={1080} fps={30} duration={4} background="{md.sys.color.surface}">
    <Text id="diff-title" text="改动" x={960} y={200} size={96} color="{md.sys.color.on-surface}" />
    ${boxes.join('\n    ')}
  </Composition>
);`;
const card = (x: number) => box('diff-card', x, 600, 480, 240, 'primary-container');
const BEFORE = film(card(520), box('diff-old', 1400, 900, 360, 140, 'tertiary-container'));
const AFTER = film(card(820), box('diff-new', 400, 900, 360, 140, 'secondary-container'));

async function seed() {
  await rpc('put_composition', { name: NAME, tsx: BEFORE });
  await rpc('put_composition', { name: NAME, tsx: AFTER });
  await loadProject();
  await loadVersions();
  const c = versions().find((v: Commit) => v.changes.some((x) => x.path.includes(NAME)));
  openComposition(NAME);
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
