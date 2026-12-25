// A test-only entry: the app, plus F6, which writes two small compositions, opens each in a tab after the teaser's (the second in front)
// and pins the first; and F7, which deletes the second the way an agent would (the operation, outside the library), so
// tabs-gone.test.tsx sees both ways a deleted composition's tab closes.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { loadProject } from '../store';
import { compositionTab, openComposition } from '../features/open-composition';
import { pin } from '../features/pins';
import '../App';

const film = (id: string, text: string) => `export const meta = {"title":"删除演示"};
export default (
  <Composition id="${id}" background="{md.sys.color.surface}" duration={3} fps={30} height={1080} width={1920}>
    <Text id="gone-title" color="{md.sys.color.on-surface}" size={96} text="${text}" x={960} y={480} />
  </Composition>
);
`;

async function seed() {
  await rpc('put_composition', { name: 'gone-a', tsx: film('gone-a', '甲') });
  await rpc('put_composition', { name: 'gone-b', tsx: film('gone-b', '乙') });
  await loadProject();
  openComposition('teaser');
  openComposition('gone-a');
  pin(compositionTab('gone-a'));
  openComposition('gone-b');
}

keymap.bind({ f6: () => void seed(), f7: () => void rpc('delete_composition', { name: 'gone-b' }) }, { when: 'always' });
