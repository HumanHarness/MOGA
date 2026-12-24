// A test-only entry: the app, plus F6, which writes a portrait (9:16) composition and opens it in a tab, and F7, which
// deletes it again (the seeded project has only landscape ones; preview-top.test.tsx looks at where its frame stands).
import { keymap } from 'nsh';
import { rpc } from '../api';
import { closeTab, loadProject, tabs } from '../store';
import { openComposition } from '../features/open-composition';
import '../App';

const TALL = `export const meta = {"title":"竖屏演示"};
export default (
  <Composition id="tall-demo" background="{md.sys.color.primary-container}" duration={3} fps={30} height={1920} width={1080}>
    <Text id="tall-title" color="{md.sys.color.on-surface}" size={96} text="竖屏" x={540} y={700} />
  </Composition>
);
`;

keymap.bind(
  {
    f6: () =>
      void rpc('put_composition', { name: 'tall-demo', tsx: TALL })
        .then(() => loadProject())
        .then(() => openComposition('tall-demo')),
    // its tab closes first, so nothing asks for it once it is gone
    f7: () => {
      closeTab(tabs().findIndex((t) => t.name === 'compositions/tall-demo.tsx'));
      void rpc('delete_composition', { name: 'tall-demo' }).then(() => loadProject());
    },
  },
  { when: 'always' },
);
