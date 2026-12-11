// The documents the monkey's project starts with (test/monkey/project.ts): a film with a shape, a text, a nested
// composition, a video, a picture, two inline groups (the second brought in by a transition) and a sequence, and two compositions it can nest, `child` (in it at first) and `other`, which differ in
// size, frame rate, length and background, so switching between them or changing either shows in the film. Some
// colours and sizes name tokens: {brand.a} and {size.title} the project has not made yet, and kit ones.
import type { Doc } from '../../core/types.ts';

const meta = { width: 96, height: 64, fps: 4, duration: 3, background: '#ffffff' };
export const child: Doc = {
  version: 2,
  meta: { ...meta, duration: 4, background: 'transparent' },
  elements: [
    { id: 'dot', type: 'shape', props: { x: 20, y: 20, w: 8, h: 8, fill: '#ff0000' }, anim: [{ prop: 'x', at: 0, from: 10, to: 80, ease: 'linear', dur: 4 }] },
    { id: 'word', type: 'text', start: 1, end: 3, props: { x: 40, y: 40, text: 'A', fontSize: '{size.title}', color: '{md.sys.color.on-surface}' } },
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
export const film: Doc = {
  version: 2,
  meta,
  elements: [
    { id: 'box', type: 'shape', props: { x: 32, y: 32, w: 20, h: 12, fill: '{brand.a}' } },
    { id: 'label', type: 'text', start: 0.5, end: 2.5, props: { x: 48, y: 50, text: 'Hi', fontSize: 12, color: '#000000' } },
    { id: 'inner', type: 'composition', start: 0, end: 2, props: { composition: 'child', x: 60, y: 30, w: 48, h: 32, in: 1 } },
    { id: 'clip', type: 'video', start: 1, end: 3, props: { src: '/media/clip.mp4', x: 20, y: 44, w: 32, h: 18, in: 0.5 } },
    { id: 'photo', type: 'image', start: 0.5, end: 2.5, props: { src: '/media/pic.png', x: 76, y: 50, w: 24, h: 16, fit: 'cover' } },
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
  ],
};
