// A test-only entry: the app, plus F6, which writes a small composition with its own elements (a title, a card), a
// nested composition naming another composition, and an inline nested composition, then opens it in a tab. The tab
// column's element list (tab-elements.test.tsx) is looked at on it: the seeded compositions hold only nested ones. F7
// deletes it again.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { loadProject } from '../store';
import { openComposition } from '../features/open-composition';
import '../App';
// the demo's own colours, which element-peek.test.tsx expects as dots (a document's colours, not the Studio's)
import C from './fixtures/peek-colors.json';

const DEMO = `import TeaserSlash from "./teaser-slash.tsx";
export const meta = {"title":"元素列表演示"};
export default (
  <Composition id="list-demo" background="{md.sys.color.surface}" duration={4} fps={30} height={1080} width={1920}>
    <Text id="demo-title" align="center" color="{md.sys.color.on-surface}" size={96} text="元素列表" weight={700} x={960} y={260} />
    <Rect id="demo-card" duration={3.733333} fill="{md.sys.color.primary-container}" h={260} radius={32} start={0.266667} w={640} x={960} y={560} />
    <Group id="demo-shot" scale={0.25} x={1320} y={725}>
      <TeaserSlash id="c" />
    </Group>
    <Layer id="demo-inner" duration={2} start={1}>
      <Rect id="demo-inner-card" fill="{md.sys.color.tertiary-container}" h={200} radius={24} w={360} x={960} y={540} />
      <Draw id="demo-inner-draw" in={[ref("demo-inner-card")]} />
      <Output id="demo-inner-out" in={ref("demo-inner-draw")} />
    </Layer>
    {/* what the element list's colour dots are looked at on (element-peek.test.tsx): a raw fill, a text's own colour, a
      shape of three colours (a gradient's two stops and its stroke), and a picture, which has none */}
    <Rect id="demo-swatch" fill="${C.swatch}" h={160} radius={24} w={160} x={300} y={560} />
    <Text id="demo-caption" align="center" color="${C.caption}" size={48} text="说明" x={960} y={780} />
    <Rect id="demo-band" fill="linear-gradient(90deg, ${C.bandFrom}, ${C.bandTo})" h={54} radius={27} stroke="${C.bandStroke}" strokeWidth={6} w={894} x={960} y={960} />
    <Image id="demo-pic" h={160} src="media/coffee.webp" w={240} x={1560} y={300} />
  </Composition>
);
`;

keymap.bind(
  {
    f6: () =>
      void rpc('put_composition', { name: 'list-demo', tsx: DEMO })
        .then(() => loadProject())
        .then(() => openComposition('list-demo')),
    // the project is shared with the other tests: the composition goes when the test is done
    f7: () => void rpc('delete_composition', { name: 'list-demo' }).then(() => loadProject()),
  },
  { when: 'always' },
);
