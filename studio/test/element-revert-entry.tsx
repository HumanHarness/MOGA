// A test-only entry: the app, plus F6, which writes compositions/taken-back three times (its mark drawn smaller, then
// larger) and compares the first change, which the second one changed again, and F7, which compares the second.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { openCompare } from '../features/review';
import { openTab, refresh } from '../store';
import '../App';

const NAME = 'taken-back';
const film = (size: number, words: string) => `export default (
  <Composition id="${NAME}" width={1920} height={1080} fps={30} duration={4} seed="classic-blue" variant="tonal-spot" background="{md.sys.color.surface}">
    <Group id="card">
      <Rect id="mark" x={960} y={400} w={${size}} h={200} fill="{md.sys.color.primary}" />
      <Text id="words" text="${words}" x={960} y={760} size={96} weight={700} align="center" color="{md.sys.color.on-surface}" />
    </Group>
  </Composition>
);
`;
let made: Promise<string[]> | undefined;
/** The three versions, oldest first. */
async function write() {
  const ids: string[] = [];
  for (const tsx of [film(260, '城市'), film(220, '清晨'), film(280, '清晨')]) {
    await rpc('put_composition', { name: NAME, tsx });
    ids.push((await rpc('history', {}))[0]!.id);
  }
  await refresh();
  return ids;
}
async function compare(k: number) {
  const ids = await (made ??= write());
  openTab({ kind: 'tsx', name: `compositions/${NAME}.tsx` });
  openCompare({ from: ids[k]!, to: ids[k + 1]!, title: NAME, composition: NAME });
}
keymap.bind({ f6: () => void compare(0), f7: () => void compare(1) }, { when: 'always' });
