// A test-only entry: the app, plus F6, which writes the compositions nested-ends.test.tsx works in, a film of 10 s that
// places one of 4 s, trimmed at both ends, and opens the film. The demo the interface tests share stays as it is.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { openComposition } from '../features/open-composition';
import { loadProject } from '../store';
import '../App';

const TITLE = `export default (
  <Composition id="opening" width={1920} height={1080} fps={30} duration={4}>
    <Rect id="card" x={960} y={540} w={800} h={400} fill="{md.sys.color.surface-container-highest}" />
    <Text id="words" x={960} y={540} text="Opening" size={120} color="{md.sys.color.on-surface}" />
  </Composition>
);
`;
const FILM = `import Opening from './opening.tsx';

export default (
  <Composition id="film" width={1920} height={1080} fps={30} duration={10}>
    <Rect id="ground" x={960} y={540} w={1920} h={1080} fill="{md.sys.color.surface}" />
    <Opening id="nest" start={3} duration={2} offset={1} />
  </Composition>
);
`;

async function seed() {
  await rpc('put_composition', { name: 'opening', tsx: TITLE });
  await rpc('put_composition', { name: 'film', tsx: FILM });
  await loadProject();
  openComposition('film');
}

keymap.bind({ f6: () => void seed() }, { when: 'always' });
