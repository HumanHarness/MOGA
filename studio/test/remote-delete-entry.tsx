// A test-only entry: the app, plus F6, which writes two small compositions and opens each in a tab after the teaser's
// (the second in front); and F7, which changes the project the way a change from another device lands (live sync): the
// second composition removed and the project's settings written in the same moment, so remote-delete.test.tsx sees its
// tab close (#600); and F8, which renames it in the same way, so its tab stays under the new name.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { info, loadProject } from '../store';
import { openComposition } from '../features/open-composition';
import '../App';

const film = (id: string, text: string) => `export const meta = {"title":"删除演示"};
export default (
  <Composition id="${id}" background="{md.sys.color.surface}" duration={3} fps={30} height={1080} width={1920}>
    <Text id="gone-title" color="{md.sys.color.on-surface}" size={96} text="${text}" x={960} y={480} />
  </Composition>
);
`;

async function seed() {
  await rpc('delete_composition', { name: 'renamed-b' }).catch(() => {});
  await rpc('put_composition', { name: 'gone-a', tsx: film('gone-a', '甲') });
  await rpc('put_composition', { name: 'gone-b', tsx: film('gone-b', '乙') });
  await loadProject();
  openComposition('teaser');
  openComposition('gone-a');
  openComposition('gone-b');
}

async function remote() {
  const id = info()!.id;
  // a few milliseconds apart, as live sync writes one revision's files: the delete first, the settings after it
  const gone = rpc('delete_composition', { name: 'gone-b' });
  await new Promise((r) => setTimeout(r, 5));
  await Promise.all([gone, rpc('rename_project', { id, name: '另一台设备改了' })]);
}

async function renamed() {
  const id = info()!.id;
  const moved = rpc('rename', { kind: 'composition', from: 'gone-b', to: 'renamed-b' });
  await new Promise((r) => setTimeout(r, 5));
  await Promise.all([moved, rpc('rename_project', { id, name: '另一台设备改了' })]);
}

keymap.bind({ f6: () => void seed(), f7: () => void remote(), f8: () => void renamed() }, { when: 'always' });
