// A test-only entry: the app, plus F6, which writes a composition with one element of each kind (words, a star,
// code, a nested composition, a group, a colour grade), opens it at 1 s and opens three of its
// elements in tabs of their own (element-icons.test.tsx); F8 puts the composition teaser in front, F9 it again. F7
// deletes it.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { loadProject, openTab, playhead } from '../store';
import { openComposition } from '../features/open-composition';
import '../App';

const DEMO = `import TeaserSlash from './teaser-slash.tsx';
export const meta = { title: '图标演示' };
export default (
  <Composition id="icons-demo" width={1920} height={1080} fps={30} duration={4} background="{md.sys.color.surface}">
    <Text id="title" displayName="icondemo 标题" text="图标演示" x={960} y={200} size={96} color="{md.sys.color.on-surface}" />
    <Star id="star" displayName="icondemo 星形" x={480} y={600} points={5} radius={180} inner={0.5} fill="{md.sys.color.primary}" />
    <Html id="wave" displayName="icondemo 代码" src="pages/spinner.html" x={960} y={600} w={360} h={360} />
    <TeaserSlash id="slash" displayName="icondemo 嵌套" x={1200} y={465} scale={0.25} />
    <Group id="cluster" displayName="icondemo 分组">
      <Ellipse id="dot" x={960} y={940} w={120} h={120} fill="{md.sys.color.tertiary}" />
    </Group>
    <Grade id="grade" displayName="icondemo 调色" saturation={0.6} />
  </Composition>
);`;

keymap.bind(
  {
    f6: () =>
      void rpc('put_composition', { name: 'icons-demo', tsx: DEMO })
        .then(() => loadProject())
        .then(() => {
          for (const id of ['wave', 'grade', 'star']) openTab({ kind: 'doc', name: `layer:icons-demo##${id}` });
          openComposition('icons-demo');
          playhead.set(1);
        }),
    // another composition in front: the element tabs keep their own icons
    f8: () => openComposition('teaser'),
    f9: () => openComposition('icons-demo'),
    f7: () => void rpc('delete_composition', { name: 'icons-demo' }).then(() => loadProject()),
  },
  { when: 'always' },
);
