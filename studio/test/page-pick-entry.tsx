// A test-only entry: a stand-in stage whose pages say what is under a point only when a key lets them, so that hovers,
// clicks and answers come in the order a test wants (features/page-pick.ts).
import { keymap, mount, signal, Text, View } from 'nsh';
import { partName } from '../../core/page-parts.ts';
import { beginHover, hoverAt, hovered } from '../features/element-hover';
import { selectElement } from '../features/feedback';
import { clickPart } from '../features/page-pick';
import { Outlines } from '../features/preview-outlines';
import { onMessage, ready, st } from '../features/preview-stage';
import { playhead, selection } from '../store';

const box = { x: 0, y: 0, w: 1920, h: 1080 };
type Ask = { type: string; lane: string; seq: number; t: number; region: { x: number; y: number } };
/** The asks nobody answered yet, the newest of each lane last. */
let asks: Ask[] = [];
/** The moments the pages were sent to before anyone pointed at them. */
const sent = signal<number[]>([]);
// a card stands in every hundred pixels from 100 on; before it there is only the page's background
const answer = (lane: string) => {
  const ask = asks.filter((a) => a.lane === lane).pop();
  if (!ask) return;
  asks = asks.filter((a) => a !== ask);
  const n = Math.floor(ask.region.x / 100);
  const at = { x: n * 100, y: 50, w: 80, h: 40 };
  const parts = n ? [{ is: 'html', name: `div#card-${n}`, text: `card ${n}`, box: at }] : [];
  onMessage(
    JSON.stringify({
      type: 'parts',
      seq: ask.seq,
      lane,
      parts: [{ inPage: { element: 'page', page: 'pages/a.html', region: ask.region, parts }, at: n ? [at] : [] }],
    }),
  );
};
const web = {
  postMessage: (m: string) => {
    const ask = JSON.parse(m) as Ask;
    asks.push(ask);
    if (ask.lane === 'ready') sent.set([...sent(), ask.t]);
  },
} as unknown as ReturnType<typeof st>['web'];
// with no composition open the Studio takes its stage away
const stands = () => {
  st().web = web;
  ready.set(true);
};
const point = (x: number) => {
  stands();
  const seq = beginHover();
  hoverAt(x, 60);
  onMessage(JSON.stringify({ type: 'pick', hover: true, seq, scene: '', layers: [{ layer: 'page', box, page: true }] }));
};
const click = (x: number, adds = false) => {
  stands();
  void clickPart('', { layer: 'page', box, page: true }, x, 60, adds, () => true);
};
keymap.bind(
  {
    f1: () => point(110),
    f2: () => answer('hover'),
    f3: () => click(110),
    f4: () => answer('pick'),
    f5: () => click(310, true),
    f6: () => click(10),
    f7: () => selectElement('', 'title', box, { control: true }),
    f8: () => selection.set(null),
    f9: () => point(10),
    f10: () => {
      playhead.set(playhead() + 1);
      onMessage(JSON.stringify({ type: 'shown', t: playhead() }));
    },
  },
  { when: 'always' },
);
mount(() => {
  stands();
  const over = () => {
    const h = hovered();
    return h ? (h.part ? partName(h.part.inPage.parts[0]!) : h.layer) : 'nothing';
  };
  const picked = () => {
    const s = selection();
    if (!s) return 'nothing';
    const parts = (s.pageParts?.in ?? []).flatMap((p) => p.inPage.parts.map(partName));
    return parts.length ? `${parts.join(', ')} in ${s.region!.x}-${s.region!.x + s.region!.w}` : (s.layers ?? [s.layer]).join(', ');
  };
  return (
    <View>
      <Outlines width={600} />
      <Text testID="over">{`over ${over()}`}</Text>
      <Text testID="sent">{`sent ${sent().join(', ') || 'nowhere'}`}</Text>
      <Text testID="picked">{`picked ${picked()}`}</Text>
    </View>
  );
});
