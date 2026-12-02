// Every panel's own guide: how it is used, shown by the onboarding's pointer on the real panel (guide.tsx plays them).
// The ⓘ that fades in beside a panel's tab when the pointer is over it plays the panel's guide (ui/panel.tsx), and an
// agent can ask for one by the panel's id (show_in_studio { guide: 'library' }). Each task is a demo only: the pointer
// does it, the caption says how the same goes with a mouse, a touchpad or a finger, and the guide goes on.
//
// What a demo needs and the project may lack (rows in the library to search and pick) is drawn for the length of the
// guide only (`enter`/`leave`): never saved, never in the project's history. What a demo changes that the person did
// not ask for (a search typed, a zoom, the playhead, what is picked) is put back as each task ends.
import { t as tr } from 'nsh/i18n';
import { composition, duration, playhead, selection, timeline, type Selection } from '../store';
import { registerGuide, type Guide } from './guides';
import { hideDemoRows, libraryView, setView, showDemoRows } from './assets';
import { frameAll, panTo, timeLeft, zoom, zoomTo } from './timeline';
import { seek } from './feedback';

/** What the person had before a guide's demos moved it, put back when it ends. */
let before: { selection: Selection | null; playhead: number; view?: 'grid' | 'list' } = { selection: null, playhead: 0 };
const keep = () => (before = { selection: selection(), playhead: playhead(), view: libraryView() });
const putBack = () => {
  selection.set(before.selection);
  seek(before.playhead);
};
const noFilm = () => (composition() && timeline() ? null : tr('guide.panel.no_film'));
/** The testID of the timeline's n-th track row. */
const track = (n: number) => {
  const t = timeline()?.tracks;
  const k = t?.[Math.min(n, t.length - 1)]?.track;
  return k ? `track-${k}` : null;
};
const d = () => duration() || 0;

// ---- the library: rows to work on, in the language Studio shows
const DEMO = 'guide-demo';
const demoRows = () => [
  { kind: 'composition' as const, name: `${DEMO}-teaser`, title: tr('guide.library.demo.teaser'), detail: '合成 · 12.0 s · 4 个场景' },
  { kind: 'composition' as const, name: `${DEMO}-recap`, title: tr('guide.library.demo.recap'), detail: '合成 · 8.0 s · 3 个场景' },
  { kind: 'asset' as const, name: `${DEMO}-button`, title: tr('guide.library.demo.button'), detail: '素材', media: 'motion' as const },
  { kind: 'media' as const, name: `${DEMO}-music.mp3`, title: tr('guide.library.demo.music'), detail: '素材 · 音频', media: 'audio' as const },
];
const row = (n: string) => `item-composition-${DEMO}-${n}`;

const LIBRARY: Guide = {
  id: 'library',
  panel: true,
  get title() {
    return tr('guide.library.title');
  },
  enter: () => {
    keep();
    showDemoRows(demoRows());
  },
  leave: () => {
    hideDemoRows();
    if (before.view) setView(before.view);
  },
  tasks: [
    {
      id: 'find',
      get title() {
        return tr('guide.library.find.title');
      },
      get why() {
        return tr('guide.library.find.title');
      },
      demo: [
        { do: 'type', target: 'browse-search', text: () => tr('guide.library.demo.query'), say: () => tr('guide.library.find.say1') },
        { do: 'point', target: () => row('teaser'), say: () => tr('guide.library.find.say2') },
      ],
      reset: hideDemoRowsFilters,
    },
    {
      id: 'filter',
      get title() {
        return tr('guide.library.filter.title');
      },
      get why() {
        return tr('guide.library.filter.title');
      },
      demo: [
        { do: 'press', target: 'kind-composition', say: () => tr('guide.library.filter.say1') },
        { do: 'press', target: 'kind-composition', say: () => tr('guide.library.filter.say2') },
        { do: 'press', target: 'library-view-list', say: () => tr('guide.library.filter.say3') },
      ],
    },
    {
      id: 'pick',
      get title() {
        return tr('guide.library.pick.title');
      },
      get why() {
        return tr('guide.library.pick.title');
      },
      demo: [
        { do: 'press', target: 'library-view-list', say: () => tr('guide.library.filter.say3'), skip: () => libraryView() === 'list' },
        { do: 'press', target: () => row('teaser'), say: () => tr('guide.library.pick.say1') },
        { do: 'press', target: () => row('recap'), shift: true, say: () => tr('guide.library.pick.say2') },
        { do: 'point', target: 'picked-bar', say: () => tr('guide.library.pick.say3') },
        { do: 'point', target: () => row('teaser'), say: () => tr('guide.library.pick.say4') },
      ],
      reset: hideDemoRowsFilters,
    },
    {
      id: 'bring',
      get title() {
        return tr('guide.library.bring.title');
      },
      get why() {
        return tr('guide.library.bring.title');
      },
      demo: [
        { do: 'point', target: 'import', say: () => tr('guide.library.bring.say1') },
        { do: 'point', target: 'link-codebase', say: () => tr('guide.library.bring.say2') },
      ],
    },
  ],
};
/** A task's search and picks go, the demo rows stay for the next task. */
function hideDemoRowsFilters() {
  const rows = demoRows();
  hideDemoRows();
  showDemoRows(rows);
}

// ---- the timeline: the film the person has open
const TIMELINE: Guide = {
  id: 'timeline',
  panel: true,
  get title() {
    return tr('guide.timeline.title');
  },
  enter: keep,
  leave: () => {
    frameAll();
    putBack();
  },
  tasks: [
    {
      id: 'scrub',
      get title() {
        return tr('guide.timeline.scrub.title');
      },
      get why() {
        return tr('guide.timeline.scrub.title');
      },
      blocked: noFilm,
      demo: [{ do: 'drag', on: 'ruler', via: 'ruler-body', from: [0.1, 0.5], to: [0.55, 0.5], say: () => tr('guide.timeline.scrub.say1') }],
    },
    {
      id: 'zoom',
      get title() {
        return tr('guide.timeline.zoom.title');
      },
      get why() {
        return tr('guide.timeline.zoom.title');
      },
      blocked: noFilm,
      demo: [
        {
          do: 'gesture',
          gesture: 'pinch',
          target: 'timeline-lanes',
          from: [0.6, 0.5],
          to: [0.6, 0.5],
          act: () => tr('guide.act.pinch'),
          make: () => {
            const z = zoom();
            return (s) => zoomTo(z * (1 + 1.5 * s));
          },
          say: () => tr('guide.timeline.zoom.say1'),
        },
        {
          do: 'gesture',
          gesture: 'swipe',
          target: 'timeline-lanes',
          from: [0.75, 0.5],
          to: [0.4, 0.5],
          act: () => tr('guide.act.swipe'),
          make: () => {
            const l = timeLeft();
            return (s) => panTo(l + (d() / 8) * s);
          },
          say: () => tr('guide.timeline.zoom.say2'),
        },
        {
          do: 'gesture',
          gesture: 'wheel',
          target: 'ruler',
          from: [0.5, 0.5],
          to: [0.5, 0.5],
          act: () => tr('guide.act.wheel'),
          make: () => {
            const z = zoom();
            return (s) => zoomTo(z + (1 - z) * s);
          },
          say: () => tr('guide.timeline.zoom.say3'),
        },
      ],
      reset: frameAll,
    },
    {
      id: 'brush',
      get title() {
        return tr('guide.timeline.brush.title');
      },
      get why() {
        return tr('guide.timeline.brush.title');
      },
      blocked: noFilm,
      demo: [
        {
          do: 'drag',
          on: () => track(1),
          via: () => track(1) && `${track(1)}-body`,
          from: [0.25, 0.5],
          to: [0.55, 0.5],
          say: () => tr('guide.timeline.brush.say1'),
        },
        { do: 'point', target: () => track(1), say: () => tr('guide.timeline.brush.say2') },
      ],
      reset: putBack,
    },
  ],
};

// ---- the preview: the frame at the playhead, a canvas to point at
const PREVIEW: Guide = {
  id: 'preview',
  panel: true,
  get title() {
    return tr('guide.preview.title');
  },
  enter: keep,
  leave: putBack,
  tasks: [
    {
      id: 'scrub',
      get title() {
        return tr('guide.preview.scrub.title');
      },
      get why() {
        return tr('guide.preview.scrub.title');
      },
      blocked: noFilm,
      demo: [
        {
          do: 'gesture',
          gesture: 'swipe',
          target: 'stage-frame',
          from: [0.35, 0.55],
          to: [0.7, 0.55],
          act: () => tr('guide.act.swipe'),
          make: () => {
            const t = playhead();
            return (s) => seek(Math.min(d(), t + (d() / 3) * s));
          },
          say: () => tr('guide.preview.scrub.say1'),
        },
        {
          do: 'gesture',
          gesture: 'wheel',
          target: 'stage-frame',
          from: [0.7, 0.55],
          to: [0.7, 0.55],
          act: () => tr('guide.act.alt_wheel'),
          make: () => {
            const t = playhead();
            const fps = timeline()?.fps ?? 30;
            return (s) => seek(Math.round((t - (6 / fps) * s) * fps) / fps);
          },
          say: () => tr('guide.preview.scrub.say2'),
        },
      ],
      reset: () => seek(before.playhead),
    },
    {
      id: 'pick',
      get title() {
        return tr('guide.preview.pick.title');
      },
      get why() {
        return tr('guide.preview.pick.title');
      },
      blocked: noFilm,
      demo: [
        { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.5, 0.45], to: [0.5, 0.45], say: () => tr('guide.preview.pick.say1') },
        { do: 'wait', target: 'stage-frame', until: () => !!selection(), timeout: 2500, say: () => tr('guide.preview.pick.say2') },
      ],
      reset: putBack,
    },
    {
      id: 'circle',
      get title() {
        return tr('guide.preview.circle.title');
      },
      get why() {
        return tr('guide.preview.circle.title');
      },
      blocked: noFilm,
      demo: [
        { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.25, 0.25], to: [0.7, 0.7], say: () => tr('guide.preview.circle.say1') },
        { do: 'wait', target: 'feedback-card', until: () => selection()?.scope === 'frame', say: () => tr('guide.preview.circle.say2') },
      ],
      reset: putBack,
    },
  ],
};

for (const g of [LIBRARY, TIMELINE, PREVIEW]) registerGuide(g);
