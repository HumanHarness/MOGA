// A test-only entry: the app, plus F6, which writes the composition timeline-move-row.test.tsx works in, three clips one
// after another in a row each, and opens it. The demo the interface tests share stays as it is.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { openComposition } from '../features/open-composition';
import { loadProject } from '../store';
import '../App';

const TIMED = `export default (
  <Composition id="timed" width={1920} height={1080} fps={30} duration={10}>
    <Rect id="endcard" start={7} duration={3} w={800} h={400} fill="{md.sys.color.secondary}" />
    <Rect id="team" start={3} duration={4} w={800} h={400} fill="{md.sys.color.primary}" />
    <Rect id="intro" duration={3} x={960} y={540} w={800} h={400} fill="{md.sys.color.tertiary}" />
  </Composition>
);
`;

async function seed() {
  await rpc('put_composition', { name: 'timed', tsx: TIMED });
  await loadProject();
  openComposition('timed');
}

keymap.bind({ f6: () => void seed() }, { when: 'always' });
