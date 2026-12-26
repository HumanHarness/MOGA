// A test-only entry: the app, plus F6, which writes a composition of a layer with effects, one without and a plain
// text, and opens it. save-preset.test.tsx saves and exports the layers' presets on it. F7 has the file read again, as
// a change of it does, and says what the dot's menu offers in that moment. F8 edits the dot twice and, before either
// edit is answered, picks 导出图层… in the menu it has then. F9 edits the
// dot with the write kept from the server, so the edit stays unanswered; F10 goes to another project.
import { keymap } from 'nsh';
import { op } from '../api';
import { layerMenu } from '../features/layer-menu';
import { editTsx, tsxEvent, tsxOpen, tsxState } from '../features/tsx-open';
import { openTab, switchProject, tell } from '../store';
import '../App';

const SOURCE = `export default (
  <Composition id="preset-shot" width={1280} height={720} fps={30} duration={3} background="{md.sys.color.surface}">
    <Layer id="badge" x={640} y={260}>
      <Rect id="plate" w={420} h={140} radius={28} fill="{md.sys.color.primary}" />
      <Text id="words" text="Neon" size={64} color="{md.sys.color.on-primary}" />
      <Draw id="badge-draw" in={[ref('plate'), ref('words')]} />
      <Shadow id="badge-shadow" in={ref('badge-draw')} blur={16} y={10} color="{md.sys.color.shadow}" opacity={0.45} />
      <Glow id="badge-glow" in={ref('badge-shadow')} radius={8} color="{md.sys.color.tertiary}" opacity={0.6} />
      <Output id="badge-out" in={ref('badge-glow')} />
    </Layer>
    <Layer id="dot" x={640} y={520}>
      <Ellipse id="round" w={80} h={80} fill="{md.sys.color.secondary}" />
      <Draw id="dot-draw" in={[ref('round')]} />
      <Output id="dot-out" in={ref('dot-draw')} />
    </Layer>
    <Text id="note" x={640} y={640} text="A text" size={32} color="{md.sys.color.secondary}" />
  </Composition>
);`;

function editThenExport() {
  for (const w of ['{90}', '{100}']) void editTsx({ layer: 'dot', edit: { edit: 'value', node: 'round', attr: 'w', value: w } });
  const dot = tsxOpen()!.tree.root[0]!.children.find((l) => l.id === 'dot')!;
  const item = layerMenu(dot).find((i) => i && 'testID' in i && i.testID === 'export-layer');
  if (!item || !('onSelect' in item) || !item.onSelect) throw new Error('no 导出图层… in the menu of a layer with an edit on its way');
  item.onSelect();
}

function editUnanswered() {
  const send = globalThis.fetch;
  globalThis.fetch = ((input, init) => (String(input).endsWith('/write_tsx_nodes') ? new Promise(() => {}) : send(input, init))) as typeof fetch;
  void editTsx({ layer: 'dot', edit: { edit: 'value', node: 'round', attr: 'w', value: '{90}' } });
}

keymap.bind(
  {
    f6: () => void op('put_composition', { name: 'preset-shot', tsx: SOURCE }).then(() => openTab({ kind: 'tsx', name: 'compositions/preset-shot.tsx' })),
    f7: () => {
      tsxEvent({ type: 'reread' });
      const { flight, tree } = tsxState();
      const dot = tree!.root[0]!.children.find((x) => x.id === 'dot')!;
      tell(
        `read ${!!flight?.read}: ${layerMenu(dot)
          .flatMap((x) => (x && 'testID' in x ? [x.testID] : []))
          .join(' ')}`,
      );
    },
    f8: editThenExport,
    f9: editUnanswered,
    f10: () => void switchProject('another'),
  },
  { when: 'always' },
);
