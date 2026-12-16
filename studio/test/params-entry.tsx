// A test-only entry: the app, plus F6, which writes a small composition with a code element that declares the values a
// person tunes (an angle with a range, a colour, a size, a switch, a choice) and keyframes its angle at three moments
// (0, 1.5, 3 s), its size at two (0, 2.5 s) and its opacity at two (0, 1.5 s),
// then opens that element in its own tab, where the tab column lists its values (params.test.tsx). F7 deletes it again.
// F8 writes into storage what a test checks without looking at pixels (key-edit.test.tsx): `test.history`, how many
// entries the history holds, and `test.stage-size`, the size the stage is told to draw the element with at 2.5 s: the
// value last tuned on it (the `tune` the Studio sent the stage last, on its own or with a load; runtime/props.ts draws
// it, test/value-tune.test.ts), else the document's keyframe there; then `test.probe`, counted up once both are written.
// F10 writes the same element with a baked angle of 600 keyframes, one every 4 frames (params-sync.test.tsx), and F11
// deletes that. F12 zooms the play bar in to its second quarter (time-zoom.test.tsx), Shift+F12 to its first half (curve-zoom.test.tsx). F9 writes a dense one: a minute of an angle keyframed every second frame and a size keyframed on
// the frames between (a baked path's density, 1799 moments), opened in its tab (dense-keys.test.tsx); F7 deletes it too.
// Shift+F6 writes it under an adjustment element and opens it (params.test.tsx: the note under its colour), Shift+F3
// then opens the adjustment element's own tab (its grade as values); F7 deletes it.
// Shift+F2 opens the source video so a placement can be chosen in the tab column.
// Shift+F10 writes a video element and opens its tab: its own sound's volume and mute as values; F7 deletes it.
// Shift+F9 writes a star shape and opens its tab: its kind, points, inner radius, rounding and paint as values (params.test.tsx);
// F7 deletes it.
// F3 writes it with its angle hand-keyed at 20 moments a little off a smooth swing (key-smooth.test.tsx); F7 deletes it.
import { keymap, Storage } from 'nsh';
import { rpc } from '../api';
import { st } from '../features/preview-stage';
import { loadProject, openTab, playhead } from '../store';
import { timeZoom, viewRange } from '../features/preview-time';
import { keep } from '../features/time-view';
import '../App';

const PAGE = `<canvas id="c"></canvas>
<script>
  const { width, height } = window.MOGA_CODE;
  const c = document.getElementById('c');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  window.seek = (t, p) => {
    g.clearRect(0, 0, width, height);
    g.save();
    g.translate(width / 2, height / 2);
    g.rotate((p.angle * Math.PI) / 180);
    g.globalAlpha = p.fade ?? 1;
    if (p.glow) {
      g.shadowColor = p.tint;
      g.shadowBlur = 60;
    }
    g.fillStyle = p.tint;
    const s = p.size;
    g.beginPath();
    if (p.shape === 'circle') g.arc(0, 0, s / 2, 0, Math.PI * 2);
    else g.roundRect(-s / 2, -s / 2, s, s, p.shape === 'soft' ? s / 5 : 0);
    g.fill();
    g.restore();
  };
</script>`;

const DEMO = {
  version: 2,
  meta: { title: '参数演示', width: 1920, height: 1080, fps: 30, duration: 4, background: '{md.sys.color.surface}' },
  elements: [
    {
      id: 'spinner',
      type: 'code',
      start: 0,
      end: 4,
      props: {
        html: PAGE,
        x: 960,
        y: 540,
        w: 1920,
        h: 1080,
        params: {
          angle: { type: 'number', label: '旋转角度', min: 0, max: 360, step: 1, unit: '°', default: 0 },
          size: { type: 'number', label: '大小', min: 80, max: 800, step: 10, unit: 'px', default: 420 },
          tint: { type: 'color', label: '颜色', default: '{md.sys.color.primary}' },
          fade: { type: 'number', label: '不透明度', min: 0, max: 1, step: 0.01, default: 1 },
          glow: { type: 'boolean', label: '发光', default: true },
          shape: { type: 'choice', label: '形状', options: ['soft', 'square', 'circle'], default: 'soft' },
        },
        'param:size': 420,
        'param:tint': '{md.sys.color.primary}',
        'param:fade': 1,
        'param:glow': true,
        'param:shape': 'soft',
      },
      anim: [
        { prop: 'param:angle', from: 0, to: 90, at: 0, dur: 1.5, ease: { bezier: [0.2, 0, 0, 1] } },
        { prop: 'param:angle', from: 90, to: 225, at: 1.5, dur: 1.5, ease: { bezier: [0.2, 0, 0, 1] } },
        { prop: 'param:size', from: 420, to: 600, at: 0, dur: 2.5, ease: { bezier: [0.2, 0, 0, 1] } },
        { prop: 'param:fade', from: 0.4, to: 1, at: 0, dur: 1.5, ease: 'linear' },
      ],
    },
  ],
};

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
  const tuned = told?.spinner?.['param:size'];
  if (tuned !== undefined) return tuned;
  const p = await rpc('element_params', {
    composition: 'params-demo',
    element: 'spinner',
  });
  return p.params.find((x) => x.name === 'size')?.stops?.find((s) => Math.abs(s.t - 2.5) < 1e-3)?.v;
}

/** The same element with its angle baked: a keyframe every 4 frames, 600 of them over 80 s. */
const BAKED = {
  ...DEMO,
  meta: { ...DEMO.meta, duration: 80 },
  elements: [
    {
      ...DEMO.elements[0]!,
      end: 80,
      anim: Array.from({ length: 599 }, (_, i) => ({
        prop: 'param:angle',
        from: (i * 7) % 360,
        to: ((i + 1) * 7) % 360,
        at: +((i * 4) / 30).toFixed(4),
        dur: +(4 / 30).toFixed(4),
        ease: 'linear',
      })),
    },
  ],
};

/** The angle hand-keyed along a swing: 20 keyframes 6 frames apart, each a little off the line (key-smooth.test.tsx). */
const JITTER = {
  ...DEMO,
  meta: { ...DEMO.meta, title: '手动关键帧' },
  elements: [
    {
      ...DEMO.elements[0]!,
      anim: Array.from({ length: 19 }, (_, i) => {
        const v = (k: number) => Math.round(180 + 140 * Math.sin(k * 0.16 - 0.4) + ((k * 37) % 7) - 3);
        return { prop: 'param:angle', from: v(i), to: v(i + 1), at: +(i * 0.2).toFixed(3), dur: 0.2, ease: 'linear' };
      }),
    },
  ],
};

/** A minute at 30 fps: the angle keyframed on every even frame, the size on every odd one. */
const dense = (name: string, every: number, from: number, v: (k: number) => number) =>
  Array.from({ length: Math.floor((1800 - from) / every) - 1 }, (_, k) => ({
    prop: `param:${name}`,
    from: v(k),
    to: v(k + 1),
    at: (from + k * every) / 30,
    dur: every / 30,
    ease: { bezier: [0.33, 0, 0.67, 1] },
  }));
// More animated properties than fit in the play bar. Stagger their keys so
// moving the playhead changes the shortlist. The last entry is a colour.
const extras = Array.from({ length: 12 }, (_, i) => 'channel' + i);
const spinner = DEMO.elements[0]!;
const MANY = {
  ...DEMO,
  elements: [
    {
      ...spinner,
      props: {
        ...spinner.props,
        params: { ...spinner.props.params, ...Object.fromEntries(extras.map((name, i) => [name, { type: 'number', label: 'Channel ' + i, default: 0 }])) },
      },
      anim: [
        ...spinner.anim,
        ...extras.map((name, i) => ({ prop: 'param:' + name, at: (i + 1) / 4, dur: 0.1, from: 0, to: 100, ease: 'linear' })),
        { prop: 'param:tint', at: 3, dur: 0.5, from: '{md.sys.color.primary}', to: '{md.sys.color.tertiary}', ease: 'linear' },
      ],
    },
  ],
};
const DENSE = {
  ...DEMO,
  meta: { ...DEMO.meta, title: '密集的关键帧', duration: 60 },
  elements: [
    {
      ...DEMO.elements[0]!,
      end: 60,
      anim: [...dense('angle', 2, 0, (k) => 180 + 150 * Math.sin(k / 40)), ...dense('size', 2, 1, (k) => 420 + 200 * Math.cos(k / 70))],
    },
  ],
};

/** The same element under an adjustment element that grades it cool and grey (params.test.tsx: the note under its colour). */
const GRADED = {
  ...DEMO,
  meta: { ...DEMO.meta, title: '调色下的参数' },
  elements: [
    { id: 'card', type: 'shape', start: 0, end: 4, props: { x: 960, y: 540, w: 1200, h: 640, radius: 48, fill: '{md.sys.color.tertiary}' } },
    ...DEMO.elements,
    { id: 'grade', name: 'cool-grade', type: 'adjustment', props: { saturation: 0.3, temperature: -0.6 } },
  ],
};

/** A rounded star over a hexagon, both shape kinds the stage draws from their values (params.test.tsx). */
const SHAPES = {
  ...DEMO,
  meta: { ...DEMO.meta, title: '形状预设' },
  elements: [
    {
      id: 'hexagon',
      type: 'shape',
      start: 0,
      end: 4,
      props: { kind: 'polygon', sides: 6, radius: 40, x: 960, y: 540, w: 900, h: 900, fill: '{md.sys.color.tertiary-container}' },
    },
    {
      id: 'star',
      type: 'shape',
      start: 0,
      end: 4,
      props: { kind: 'star', sides: 5, inner: 0.45, radius: 24, x: 960, y: 560, w: 640, h: 640, fill: '{md.sys.color.primary}' },
      anim: [{ prop: 'sides', from: 5, to: 8, at: 0, dur: 3, ease: 'linear' }],
    },
  ],
};

// a video element: its own sound as values, volume and mute (video-sound-shots.test.tsx; media/talk.mp4 in the project)
const VIDEO = {
  version: 2,
  meta: { title: '原声', width: 1920, height: 1080, fps: 30, duration: 4, background: '{md.sys.color.surface}' },
  elements: [{ id: 'talk', type: 'video', start: 0, end: 4, props: { src: '/media/talk.mp4', x: 960, y: 540, w: 1920, h: 1080, volume: 0.8 } }],
};

const VIDEO_TRACK = {
  ...VIDEO,
  meta: { ...VIDEO.meta, title: '视频位置曲线' },
  elements: [
    {
      ...VIDEO.elements[0]!,
      props: { ...VIDEO.elements[0]!.props, w: 1100, h: 800, muted: true },
      anim: JITTER.elements[0]!.anim.map((seg) => ({ ...seg, prop: 'x', from: seg.from + 750, to: seg.to + 750 })),
    },
  ],
};

keymap.bind(
  {
    'shift+f2': () =>
      void rpc('put_composition', { name: 'params-video', composition: VIDEO })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'reference', name: 'media/talk.mp4' })),
    'shift+f5': () =>
      void rpc('put_composition', { name: 'params-video-track', composition: VIDEO_TRACK })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-video-track##talk' })),
    'shift+f8': () =>
      void rpc('put_composition', {
        name: 'params-audio',
        composition: {
          ...VIDEO,
          elements: [{ id: 'music', type: 'audio', start: 1, end: 3, props: { src: '/media/music.mp3', volume: 0.8 } }],
        },
      })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-audio##music' })),
    'shift+f10': () =>
      void rpc('put_composition', { name: 'params-video', composition: VIDEO })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-video##talk' })),
    'shift+f6': () =>
      void rpc('put_composition', { name: 'params-graded', composition: GRADED })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-graded##spinner' })),
    // the adjustment element's own tab: its grade as values (params.test.tsx)
    'shift+f3': () => void openTab({ kind: 'doc', name: 'layer:params-graded##grade' }),
    'shift+f9': () =>
      void rpc('put_composition', { name: 'params-shapes', composition: SHAPES })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-shapes##star' })),
    f10: () =>
      void rpc('put_composition', { name: 'params-baked', composition: BAKED })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-baked##spinner' })),
    f11: () => void rpc('delete_composition', { name: 'params-baked' }).then(() => loadProject()),
    'shift+f4': () =>
      void rpc('put_composition', { name: 'params-demo', composition: MANY })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-demo##spinner' })),
    f9: () =>
      void rpc('put_composition', { name: 'params-dense', composition: DENSE })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-dense##spinner' })),
    f3: () =>
      void rpc('put_composition', { name: 'params-jitter', composition: JITTER })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-jitter##spinner' })),
    f6: () =>
      void rpc('put_composition', { name: 'params-demo', composition: DEMO })
        .then(() => loadProject())
        .then(() => openTab({ kind: 'doc', name: 'layer:params-demo##spinner' }))
        .then(watchStage),
    // the project is shared with the other tests: the composition goes when the test is done
    f7: () =>
      void Promise.all(
        ['params-demo', 'params-dense', 'params-jitter', 'params-graded', 'params-shapes', 'params-video', 'params-video-track', 'params-audio'].map((name) =>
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
