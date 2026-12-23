// The documents the monkey's project starts with (test/monkey/project.ts): a film with a shape, a text, a nested
// composition, a video, a picture, two inline groups (the second brought in by a transition) and a sequence, and two compositions it can nest, `child` (in it at first) and `other`, which differ in
// size, frame rate, length and background, so switching between them or changing either shows in the film. Some
// colours and sizes name tokens: {brand.a} and {size.title} the project has not made yet, and kit ones.
import type { Asset, Doc } from '../../core/types.ts';

const meta = { width: 96, height: 64, fps: 4, duration: 3, background: '#ffffff' };
export const child: Doc = {
  version: 2,
  meta: { ...meta, duration: 4, background: 'transparent' },
  elements: [
    { id: 'dot', type: 'shape', props: { x: 20, y: 20, w: 8, h: 8, fill: '#ff0000' }, anim: [{ prop: 'x', at: 0, from: 10, to: 80, ease: 'linear', dur: 4 }] },
    { id: 'word', type: 'text', start: 1, end: 3, props: { x: 40, y: 40, text: 'A', fontSize: '{size.title}', color: '{md.sys.color.on-surface}' } },
    { id: 'mark', type: 'shape', use: 'badge2', props: { x: 60, y: 20 } },
  ],
};
export const other: Doc = {
  version: 2,
  meta: { width: 64, height: 48, fps: 8, duration: 2, background: '#cce0ff' },
  elements: [
    {
      id: 'bar',
      type: 'shape',
      props: { x: 32, y: 24, w: 40, h: 6, fill: '#008040' },
      anim: [{ prop: 'rotate', at: 0, from: 0, to: 180, ease: 'linear', dur: 2 }],
    },
    { id: 'tag', type: 'text', start: 0.5, props: { x: 32, y: 40, text: 'B', fontSize: 12, color: '#202020' } },
  ],
};
/** The code element's pages: each loads /media/lib/paint.js (its colour, PAINTS) and draws by its level and time. */
export const PAGES = [
  '<script src="/media/lib/paint.js"></script><body style="margin:0"><div id="bar" style="height:100vh"></div><script>window.seek = (t, p) => { bar.style.background = window.PAINT; bar.style.width = (p.level * 100) + "%" }</script>',
  '<script src="/media/lib/paint.js"></script><body style="margin:0;display:flex;gap:2px"><i id="a" style="flex:1"></i><i id="b" style="flex:1;background:#333"></i><script>window.seek = (t, p) => { a.style.background = window.PAINT; b.style.opacity = String(Math.min(1, p.level + t / 3)) }</script>',
];
export const PAINTS = ['window.PAINT = "#00897b"', 'window.PAINT = "#f4511e";'];
/** Two project components: a chip and a dot, each drawn from its attrs (fill, size), the chip in two versions. */
const component = (body: string) => `export default class extends HTMLElement {
  renderAt(t, props) {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' }).innerHTML = '<i style="display:block;width:100%;height:100%"></i>';
    const i = this.shadowRoot.querySelector('i');
    ${body}
  }
}
`;
export const CHIPS = [
  component("i.style.background = props.fill; i.style.transform = 'scale(' + props.size + ')';"),
  component("i.style.background = props.fill; i.style.borderRadius = '50%'; i.style.transform = 'scale(' + props.size + ')';"),
];
export const DOT = component("i.style.background = props.fill; i.style.clipPath = 'circle(' + (props.size * 50) + '%)';");
export const SCHEMAS = [0.5, 0.9].map((size) => ({
  properties: { fill: { type: 'string', default: '#3949ab' }, size: { type: 'number', default: size, minimum: 0, maximum: 1, 'x-m3e-animatable': true } },
}));
/** The kept site's pieces (sites/demo/html/), each a block of colour and the site's own picture (sites/demo/img/dot.png). */
export const PIECES = [
  '<div style="width:24px"><div style="height:6px;background:#8d6e63"></div><img src="/sites/demo/img/dot.png" style="width:24px;height:8px;display:block"></div>',
  '<div style="width:24px"><img src="/sites/demo/img/dot.png" style="width:24px;height:8px;display:block"><div style="height:4px;background:#26a69a"></div></div>',
];

export const film: Doc = {
  version: 2,
  meta,
  elements: [
    { id: 'box', type: 'shape', props: { x: 32, y: 32, w: 20, h: 12, fill: '{brand.a}' } },
    // Crosses the film fast enough (7 px a frame) that motion blur streaks it.
    { id: 'puck', type: 'shape', props: { x: 8, y: 60, w: 8, h: 4, fill: '#1565c0' }, anim: [{ prop: 'x', at: 0, from: 8, to: 88, ease: 'linear', dur: 3 }] },
    { id: 'label', type: 'text', start: 0.5, end: 2.5, motion: [{ use: 'rise', at: 0 }], props: { x: 48, y: 50, text: 'Hi', fontSize: 12, color: '#000000' } },
    { id: 'inner', type: 'composition', start: 0, end: 2, props: { composition: 'child', x: 60, y: 30, w: 48, h: 32, in: 1 } },
    { id: 'clip', type: 'video', start: 1, end: 3, props: { src: '/media/clip.mp4', x: 20, y: 44, w: 32, h: 18, in: 0.5 } },
    {
      id: 'photo',
      type: 'image',
      start: 0.5,
      end: 2.5,
      motion: [{ use: 'fade', at: 0.25 }],
      props: { src: '/media/pic.png', x: 76, y: 50, w: 24, h: 16, fit: 'cover' },
    },
    // a second shot over the end of the first: the transition compositor draws the two through the cut
    {
      id: 'shot',
      type: 'composition',
      start: 1.5,
      end: 3,
      transition: { type: 'push', dur: 0.5 },
      props: { composition: 'other', x: 60, y: 30, w: 48, h: 32 },
    },
    // two inline groups, the second brought in over the first by a transition
    {
      id: 'ga',
      type: 'composition',
      start: 0,
      end: 1.75,
      background: '#e0f7fa',
      elements: [{ id: 'a1', type: 'shape', props: { x: 14, y: 12, w: 12, h: 12, fill: '#ff6d00' } }],
    },
    {
      id: 'gb',
      type: 'composition',
      start: 1.25,
      end: 3,
      transition: { type: 'fade', dur: 0.5 },
      elements: [{ id: 'b1', type: 'text', props: { x: 84, y: 12, text: 'G', fontSize: 12, color: '#000000' } }],
    },
    // a sequence: its parts play one after another by their dur, and a caption sits over the second
    {
      id: 'seq',
      type: 'composition',
      sequence: true,
      elements: [
        { id: 'p1', type: 'shape', dur: 1, props: { x: 48, y: 58, w: 30, h: 4, fill: '#6a1b9a' } },
        { id: 'p2', type: 'shape', dur: 1, props: { x: 48, y: 58, w: 60, h: 4, fill: '#2e7d32' } },
        { id: 'cap', type: 'text', dur: 0.5, attach: { to: 'p2', at: 0.25 }, props: { x: 48, y: 52, text: 'c', fontSize: 8, color: '#000000' } },
      ],
    },
    // a page of its own (a code element, its level a param), a project component, and a piece of a kept site
    {
      id: 'gl',
      type: 'code',
      props: { x: 16, y: 6, w: 28, h: 8, html: PAGES[0], 'param:level': 0.5, params: { level: { type: 'number', min: 0, max: 1, default: 0.5 } } as never },
    },
    { id: 'chip', type: 'component', props: { x: 46, y: 6, w: 10, h: 10, tag: 'mk-chip', attrs: { fill: '#e91e63', size: 0.6 } } },
    { id: 'piece', type: 'html', props: { x: 80, y: 8, w: 24, src: '/sites/demo/html/piece.html' } },
    // reusable assets placed in the film (row 9): a shape and a text, each with a prop of its own over the asset's
    { id: 'stamp', type: 'shape', use: 'badge', motion: [{ use: 'pop', at: 0.5 }], props: { x: 72, y: 50 } },
    { id: 'say', type: 'text', use: 'caption', start: 0.5, props: { x: 20, y: 24 } },
    { id: 'brand', type: 'image', use: 'logo', props: { x: 84, y: 30 } },
  ],
};

/** The project's assets (row 9), each with the versions put_asset and a hand edit switch between; the first is the
 * one the project starts with. Assets of one kind stand in for each other on an element. */
export const ASSETS: Record<string, readonly Asset[]> = {
  badge: [
    { type: 'shape', props: { w: 10, h: 10, fill: '#00897b', radius: 2 } },
    { type: 'shape', props: { w: 14, h: 8, fill: '#c62828' }, anim: [{ prop: 'rotate', at: 0, from: 0, to: 90, dur: 2, ease: 'linear' }] },
    { type: 'shape', props: { w: 12, h: 12, fill: '{brand.a}', kind: 'star', sides: 5, inner: 0.5 }, motion: [{ use: 'pop', at: 0.5 }] },
  ],
  badge2: [
    { type: 'shape', props: { w: 6, h: 12, fill: '#3949ab' } },
    { type: 'shape', props: { w: 6, h: 12, fill: '#f9a825', opacity: 0.6 } },
  ],
  // a picture the project's media holds: moved, replaced or lost by the media steps like any other
  logo: [
    { type: 'image', props: { src: '/media/pic.png', w: 16, h: 12 } },
    { type: 'image', props: { src: '/media/pic2.png', w: 12, h: 12, fit: 'cover' } },
  ],
  caption: [
    { type: 'text', props: { text: 'Ok', fontSize: 10, color: '#4e342e' } },
    { type: 'text', props: { text: 'No', fontSize: 12, color: '#1b5e20' }, anim: [{ prop: 'opacity', at: 0, from: 0.2, to: 1, dur: 1, ease: 'linear' }] },
  ],
};

/** A kept site with one design value, its ink. */
export const siteOf = (name: string, ink: string) => ({ name, url: `https://${name}.example`, title: name, style: { vars: { '--ink': ink }, colors: [] } });
/** Two kept sites (sites/<name>/site.json): {site.brand.ink} is among the colours the monkey sets, spare's are used by
 * nothing, so taking spare away changes no frame (row 13). */
export const SITES: Record<string, object> = { brand: siteOf('brand', '#c62828'), spare: siteOf('spare', '#1565c0') };

/** The other project's card (test/monkey/build-ops.ts): a mark in its own colours, which import_item copies in. */
export const UPSTREAM_CARD: Doc = {
  meta: { width: 96, height: 64, fps: 4, duration: 2 },
  elements: [
    { id: 'mark', type: 'shape', props: { x: 10, y: 10, w: 20, h: 20, fill: '{brand.a}' } },
    { id: 'line', type: 'shape', props: { x: 40, y: 30, w: 30, h: 4, fill: '{up.ink}' } },
  ],
};
