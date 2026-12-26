// A test-only entry: the app, plus F6, which writes a small composition with a code element that declares the values a
// person tunes (an angle with a range, a colour, a size, a shape's name) and keyframes its angle at three moments
// (0, 1.5, 3 s), its size at two (0, 2.5 s) and its opacity at two (0, 1.5 s),
// then opens that element in its own tab, where the tab column lists its values (params.test.tsx). F7 deletes it again.
// F8 writes into storage what a test checks without looking at pixels (key-edit.test.tsx): `test.history`, how many
// entries the history holds, and `test.stage-size`, the size the stage is told to draw the element with at 2.5 s: the
// value last tuned on it (the `tune` the Studio sent the stage last, on its own or with a load), else the document's keyframe there; then `test.probe`, counted up once both are written.
// F10 writes the same element with a baked angle of 600 keyframes, one every 4 frames (params-sync.test.tsx), and F11
// deletes that. F12 zooms the play bar in to its second quarter (time-zoom.test.tsx), Shift+F12 to its first half (curve-zoom.test.tsx). F9 writes a dense one: a minute of an angle keyframed every second frame and a size keyframed on
// the frames between (a baked path's density, 1799 moments), opened in its tab (dense-keys.test.tsx); F7 deletes it too.
// Shift+F6 writes it under a grade and opens it (params.test.tsx: the note under its colour), Shift+F3
// then opens the grade's own tab; F7 deletes it.
// Shift+F2 opens the source video so a placement can be chosen in the tab column.
// Shift+F10 writes a video element and opens its tab: its own sound's volume and mute as values; F7 deletes it.
// Shift+F9 writes a star and opens its tab: its points, inner radius and paint as values (params.test.tsx); F7 deletes it.
// F3 writes it with its angle hand-keyed at 20 moments a little off a smooth swing (key-smooth.test.tsx); F7 deletes it.
import { keymap, Storage } from 'nsh';
import { rpc } from '../api';
import { openAlone } from '../features/alone';
import { tsxOpen } from '../features/tsx-open';
import { st } from '../features/preview-stage';
import { loadProject, openTab, playhead } from '../store';
import { timeZoom, viewRange } from '../features/preview-time';
import { keep } from '../features/time-view';
import '../App';

type Key = { at: number; value: number | string; ease?: string | number[] };
const keys = (list: Key[]) =>
  `{[${list.map((k) => `{ at: ${k.at}, value: ${JSON.stringify(k.value)}${k.ease ? `, ease: ${JSON.stringify(k.ease)}` : ''} }`).join(', ')}]}`;
/** A composition of 1920 × 1080 at 30 fps around `body`. */
const film = (id: string, title: string, duration: number, body: string) => `export const meta = { title: '${title}' };
export default (
  <Composition id="${id}" width={1920} height={1080} fps={30} duration={${duration}} background="{md.sys.color.surface}">
    ${body}
  </Composition>
);`;
const EMPHASIZED = [0.2, 0, 0, 1];
const ANGLE = keys([
  { at: 0, value: 0 },
  { at: 1.5, value: 90, ease: EMPHASIZED },
  { at: 3, value: 225, ease: EMPHASIZED },
]);
const SIZE = keys([
  { at: 0, value: 420 },
  { at: 2.5, value: 600, ease: EMPHASIZED },
]);
const FADE = keys([
  { at: 0, value: 0.4 },
  { at: 1.5, value: 1 },
]);
/** The page that draws from its values, which the seed puts in the project (test/fixtures/studio-demo/pages). */
const spinner = (attrs: string, page = 'spinner') =>
  `<Html id="spinner" src="pages/${page}.html" x={960} y={540} w={1920} h={1080} param:tint="{md.sys.color.primary}" param:shape="soft" ${attrs} />`;
const TUNED = `param:angle=${ANGLE} param:size=${SIZE} param:fade=${FADE}`;
const DEMO = film('params-demo', '参数演示', 4, spinner(TUNED));

let probes = 0;
type Tune = Record<string, Record<string, unknown>> | null;
/** The values last tuned on the stage, as the Studio sent them; `watched`: the stage's page its sends are read from. */
let told: Tune = null;
let watched: unknown = null;
/** Reads what the Studio sends the stage from now on (each new page once). */
function watchStage() {
  const web = st().web;
  if (!web || web === watched) return;
  watched = web;
  const send = web.postMessage.bind(web);
  web.postMessage = (data: string) => {
    const m = JSON.parse(data) as { type: string; tune?: Tune };
    if ((m.type === 'tune' || m.type === 'load') && m.tune !== undefined) told = m.tune;
    send(data);
  };
}
/** The size the stage is told to draw at 2.5 s: tuned, or the document's keyframe there. */
async function stageSize(): Promise<unknown> {
  // a keyframe's value held is sent as the keyframe changed, with the value to hold meanwhile (held-keys.ts)
  const tuned = told?.spinner?.['param:size'] as { still?: number } | number | undefined;
  if (tuned !== undefined) return typeof tuned === 'object' ? tuned.still : tuned;
  const p = await rpc('element_params', {
    composition: 'params-demo',
    element: 'spinner',
  });
  return p.params.find((x) => x.name === 'param:size')?.stops?.find((s) => Math.abs(s.t - 2.5) < 1e-3)?.v;
}

/** The same element with its angle baked: a keyframe every 4 frames, 600 of them over 80 s. */
const BAKED = film(
  'params-baked',
  '参数演示',
  80,
  spinner(`param:size={420} param:angle=${keys(Array.from({ length: 600 }, (_, i) => ({ at: +((i * 4) / 30).toFixed(4), value: (i * 7) % 360 })))}`),
);

/** The angle hand-keyed along a swing: 20 keyframes 6 frames apart, each a little off the line (key-smooth.test.tsx). */
const swing = (from = 0) =>
  keys(
    Array.from({ length: 20 }, (_, k) => ({ at: +(k * 0.2).toFixed(3), value: from + Math.round(180 + 140 * Math.sin(k * 0.16 - 0.4) + ((k * 37) % 7) - 3) })),
  );
const JITTER = film('params-jitter', '手动关键帧', 4, spinner(`param:size={420} param:angle=${swing()}`));

// More animated properties than fit in the play bar. Stagger their keys so
// moving the playhead changes the shortlist. The last entry is a colour.
const CHANNELS = Array.from(
  { length: 12 },
  (_, i) =>
    `param:channel${i}=${keys([
      { at: (i + 1) / 4, value: 0 },
      { at: +((i + 1) / 4 + 0.1).toFixed(2), value: 100 },
    ])}`,
).join(' ');
const MANY = film(
  'params-demo',
  '参数演示',
  4,
  `<Html id="spinner" src="pages/channels.html" x={960} y={540} w={1920} h={1080} param:shape="soft" ${TUNED} ${CHANNELS} param:tint=${keys([
    { at: 3, value: '{md.sys.color.primary}' },
    { at: 3.5, value: '{md.sys.color.tertiary}' },
  ])} />`,
);

/** A minute at 30 fps: the angle keyframed on every even frame, the size on every odd one. */
const dense = (from: number, v: (k: number) => number) =>
  keys(
    Array.from({ length: Math.floor((1800 - from) / 2) }, (_, k) => ({
      at: +((from + k * 2) / 30).toFixed(6),
      value: +v(k).toFixed(3),
      ease: [0.33, 0, 0.67, 1],
    })),
  );
const DENSE = film(
  'params-dense',
  '密集的关键帧',
  60,
  spinner(`param:angle=${dense(0, (k) => 180 + 150 * Math.sin(k / 40))} param:size=${dense(1, (k) => 420 + 200 * Math.cos(k / 70))}`),
);

/** The same element under a grade that cools and greys it (params.test.tsx: the note under its colour). */
const GRADED = film(
  'params-graded',
  '调色下的参数',
  4,
  `<Rect id="card" x={960} y={540} w={1200} h={640} radius={48} fill="{md.sys.color.tertiary}" />
    ${spinner(TUNED)}
    <Grade id="grade" displayName="cool-grade" saturation={0.3} temperature={-0.6} />`,
);

/** A star over a hexagon, both drawn from their values (params.test.tsx). */
const SHAPES = film(
  'params-shapes',
  '形状预设',
  4,
  `<Polygon id="hexagon" x={960} y={540} sides={6} radius={450} fill="{md.sys.color.tertiary-container}" />
    <Star id="star" x={960} y={560} points={5} radius={320} inner=${keys([
      { at: 0, value: 0.45 },
      { at: 3, value: 0.8 },
    ])} fill="{md.sys.color.primary}" />`,
);

// a video element: its own sound as values, volume and mute (video-sound-shots.test.tsx; media/talk.mp4 in the project)
const VIDEO = film('params-video', '原声', 4, '<Video id="talk" src="media/talk.mp4" x={960} y={540} w={1920} h={1080} volume={0.8} />');
const VIDEO_TRACK = film(
  'params-video-track',
  '视频位置曲线',
  4,
  `<Video id="talk" src="media/talk.mp4" x=${swing(750)} y={540} w={1100} h={800} muted={true} volume={0.8} />`,
);

/** Opens an element of a composition in a tab of its own, its values unfolded: once the composition's file is read. */
async function alone(composition: string, element: string) {
  const name = `compositions/${composition}.tsx`;
  openTab({ kind: 'tsx', name });
  while (tsxOpen()?.path !== name) await new Promise((done) => setTimeout(done, 50));
  openAlone(element);
}
/** Writes a composition, then opens `element` of it alone. */
const show = (name: string, tsx: string, element: string) =>
  rpc('put_composition', { name, tsx })
    .then(() => loadProject())
    .then(() => alone(name, element));

keymap.bind(
  {
    'shift+f2': () =>
      void rpc('put_composition', { name: 'params-video', tsx: VIDEO })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'reference', name: 'media/talk.mp4' })),
    'shift+f5': () => void show('params-video-track', VIDEO_TRACK, 'talk'),
    'shift+f10': () => void show('params-video', VIDEO, 'talk'),
    'shift+f6': () => void show('params-graded', GRADED, 'spinner'),
    // the grade's own tab: what it does as values (params.test.tsx)
    'shift+f3': () => void alone('params-graded', 'grade'),
    'shift+f9': () => void show('params-shapes', SHAPES, 'star'),
    f10: () => void show('params-baked', BAKED, 'spinner'),
    f11: () => void rpc('delete_composition', { name: 'params-baked' }).then(() => loadProject()),
    'shift+f4': () => void show('params-demo', MANY, 'spinner'),
    f9: () => void show('params-dense', DENSE, 'spinner'),
    f3: () => void show('params-jitter', JITTER, 'spinner'),
    f6: () => void show('params-demo', DEMO, 'spinner').then(watchStage),
    // the project is shared with the other tests: the composition goes when the test is done
    f7: () =>
      void Promise.all(
        ['params-demo', 'params-dense', 'params-jitter', 'params-graded', 'params-shapes', 'params-video', 'params-video-track'].map((name) =>
          rpc('delete_composition', { name }).catch(() => undefined),
        ),
      ).then(() => loadProject()),
    // the play bar zoomed in to its second quarter and a half, as a wheel over it would (time-zoom.test.tsx)
    f12: () => {
      const full = viewRange();
      const d = full.to - full.from;
      timeZoom.set(keep({ from: full.from + d * 0.25, to: full.from + d * 0.5 }, full, playhead()));
    },
    // its first half (curve-zoom.test.tsx)
    'shift+f12': () => {
      const full = viewRange();
      timeZoom.set(keep({ from: full.from, to: full.from + (full.to - full.from) / 2 }, full, playhead()));
    },
    f8: () => {
      watchStage();
      void Promise.all([
        rpc('history', { limit: 500 }).then((h) => Storage.setItem('test.history', String(h.length))),
        stageSize().then((v) => Storage.setItem('test.stage-size', JSON.stringify(v ?? null))),
      ]).then(() => Storage.setItem('test.probe', String(++probes)));
    },
  },
  { when: 'always' },
);
