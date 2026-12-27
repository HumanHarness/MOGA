// A test-only entry: the app, plus F6, which writes compositions/review-cut (tracks) twice and compares the two, and F7,
// the same with compositions/review (layers). compare-timeline.test.tsx reads what the timeline says about each.
// F8 keeps back every answer about what a change did.
import { keymap } from 'nsh';
import { rpc } from '../api';
import { openCompare } from '../features/review';
import { openTab, refresh } from '../store';
import '../App';

const film = (name: string, attrs: string, body: string) =>
  `export default (\n  <Composition id="${name}" width={1920} height={1080} fps={30} seed="classic-blue" variant="tonal-spot" background="{md.sys.color.surface}" ${attrs}>\n${body}\n  </Composition>\n);\n`;
const el = (tag: string, id: string, rest: string) => `<${tag} id="${id}" ${rest}/>`;
const rect = (id: string, start: number, duration: number, tone: string, more = 'x={960} y={540} w={1920} h={1080}') =>
  el('Rect', id, `start={${start}} duration={${duration}} ${more} fill="{md.sys.color.${tone}}"`);
const text = (id: string, words: string, start: number, duration: number, size: number, y: number, more = '') =>
  el(
    'Text',
    id,
    `text="${words}" start={${start}} duration={${duration}} size={${size}} weight={700} align="center" x={960} y={${y}} color="{md.sys.color.on-primary-container}" ${more}`,
  );
const track = (id: string, name: string, ...clips: string[]) => `<Track id="${id}" displayName="${name}">${clips.join('')}</Track>`;

const CUT = [
  film(
    'review-cut',
    'duration={10} timeline="tracks"',
    [
      track('shots', '画面', rect('open', 0, 3, 'primary-container'), rect('city', 3, 3, 'tertiary-container'), rect('end', 6, 4, 'secondary-container')),
      track(
        'words',
        '文字',
        text('headline', '城市清晨', 0.5, 2, 120, 460),
        text('caption', '六点半的街道', 3.4, 2, 72, 860),
        text('slogan', '慢一点', 6.6, 3, 96, 540),
      ),
      track('marks', '标识', rect('sticker', 1, 1.5, 'error-container', 'x={1600} y={240} w={260} h={260}')),
    ].join('\n'),
  ),
  // 1.2 s put in at 3 s; the headline larger and in sooner; the slogan on another track; the sticker taken out
  film(
    'review-cut',
    'duration={11.2} timeline="tracks"',
    [
      track(
        'shots',
        '画面',
        rect('open', 0, 3, 'primary-container'),
        rect('street', 3, 1.2, 'primary-fixed'),
        rect('city', 4.2, 3, 'tertiary-container'),
        rect('end', 7.2, 4, 'secondary-container'),
      ),
      track('words', '文字', text('headline', '城市清晨', 0.2, 2.3, 168, 460), text('caption', '六点半的街道', 4.6, 2, 72, 860)),
      track('marks', '标识', text('slogan', '慢一点', 7.8, 3, 96, 540)),
    ].join('\n'),
  ),
];
const fade = (to: number) => `opacity={[{at: 0, value: 0}, {at: ${to}, value: 1}]} `;
// placed by the layer composition below, and changed inside it
const inner = (words: string) => film('review-inner', 'duration={3}', text('words', words, 0, 3, 64, 160));
const PLACED = `import Inner from './review-inner.tsx';\n\n`;
const INNER = '<Inner id="inset" start={4} duration={3} />';
const LAYERS = [
  PLACED +
    film(
      'review',
      'duration={8}',
      [
        rect('ground', 0, 8, 'surface-container'),
        `<Group id="card">${rect('plate', 1, 6, 'secondary-container', 'x={960} y={560} w={900} h={420}')}${rect('line', 1, 6, 'primary', 'x={960} y={760} w={600} h={8}')}</Group>`,
        text('title', '新品发布', 1.6, 5, 120, 300, fade(0.8)),
        rect('sticker', 2, 3, 'error-container', 'x={1600} y={240} w={260} h={260}'),
        text('footer', '即将上线', 3, 5, 48, 980),
        INNER,
      ].join('\n'),
    ),
  PLACED +
    film(
      'review',
      'duration={8}',
      [
        rect('ground', 0, 8, 'surface-container'),
        `<Group id="card">${rect('plate', 1, 6, 'secondary-container', 'x={960} y={560} w={1200} h={420}')}${rect('line', 1, 6, 'primary', 'x={960} y={760} w={600} h={8}')}</Group>`,
        text('title', '新品发布', 1, 5.6, 168, 300, fade(0.4)),
        rect('badge', 4, 2, 'tertiary', 'x={1600} y={820} w={200} h={80}'),
        text('footer', '即将上线', 3, 5, 48, 980),
        INNER,
      ].join('\n'),
    ),
];
async function compare(name: string, [was, is]: string[], placed?: { name: string; was: string; is: string }) {
  if (placed) await rpc('put_composition', { name: placed.name, tsx: placed.was });
  await rpc('put_composition', { name, tsx: was! });
  const [first] = await rpc('history', {});
  if (placed) await rpc('put_composition', { name: placed.name, tsx: placed.is });
  await rpc('put_composition', { name, tsx: is! });
  const [second] = await rpc('history', {});
  await refresh();
  openTab({ kind: 'tsx', name: `compositions/${name}.tsx` });
  openCompare({ from: first!.id, to: second!.id, title: name, composition: name });
}
function changesLate() {
  const send = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    const answer = await send(input, init);
    if (String(input).endsWith('/changes')) await new Promise((ok) => setTimeout(ok, 3000));
    return answer;
  }) as typeof fetch;
}
keymap.bind(
  {
    f8: changesLate,
    f6: () => void compare('review-cut', CUT),
    f7: () => void compare('review', LAYERS, { name: 'review-inner', was: inner('预告'), is: inner('抢先看') }),
  },
  { when: 'always' },
);
