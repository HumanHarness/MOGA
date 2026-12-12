// Row 8 of the audit (docs/decisions/render-graph.md): the props and element fields test/monkey/catalogue.ts left for
// later, each with values that go together (a star's sides and inner radius, a split text's stagger), and motion
// presets, laid out by stagger_layers too. Made through edit_elements, set_motion, stagger_layers and
// patch_composition (an element's own fields: path, motionBlur, fixed, idle, typing).
import type { Layer } from '../../core/types.ts';
import { EASES, edit, flat, kindOf, other, patch, pick, type Operation, type Scope } from './catalogue.ts';

/** SVG paths in a box of about 20 × 12. */
const PATHS = ['M0 0 L20 0 L10 12 Z', 'M0 6 C 5 0 15 12 20 6', 'M2 2 H18 V10 H2 Z'];
const SHAPES = [
  { kind: 'ellipse', sides: null, inner: null },
  { kind: 'polygon', sides: 5, inner: null },
  { kind: 'polygon', sides: 3, inner: null },
  { kind: 'star', sides: 5, inner: 0.45 },
  { kind: 'star', sides: 6, inner: 0.7 },
  { kind: null, sides: null, inner: null },
];
const PRESETS = ['fade', 'rise', 'pop'];
/** Elements of the composition with motion presets (what stagger_layers moves). */
const moving = (s: Scope) => flat(s.doc.elements as Layer[]).filter((e) => e.motion?.length && kindOf(e) !== 'group');
const field = (s: Scope, e: Layer, name: string, value: unknown) =>
  patch(s, [value === null ? { op: 'remove', path: `/elements/${e.id}/${name}` } : { op: 'add', path: `/elements/${e.id}/${name}`, value }]);

export const MORE: Operation[] = [
  {
    category: 'more',
    name: 'path',
    on: ['shape'],
    enabled: (_, e) => !!e && !e.props?.points,
    // Its own SVG path, or a box again.
    make: (s, e, r) => edit(s, e!, { props: { d: e!.props?.d && r() < 0.3 ? null : other(r, PATHS, e!.props?.d) } }),
  },
  {
    category: 'more',
    name: 'kind',
    on: ['shape'],
    enabled: (_, e) => !!e && !e.props?.points,
    // An ellipse, a polygon by its sides, a star by its sides and inner radius, or none; set together.
    make: (s, e, r) => edit(s, e!, { props: pick(r, SHAPES) }),
  },
  {
    category: 'more',
    name: 'points',
    on: ['shape'],
    enabled: (_, e) => !!e,
    // A line through depth (x, y, z from the element), or none.
    make: (s, e, r) =>
      edit(s, e!, {
        props: {
          points: e!.props?.points
            ? null
            : pick(r, [
                [
                  [0, 0, 0],
                  [20, 8, -40],
                  [40, 0, 20],
                ],
                [
                  [-10, -10, 30],
                  [10, 10, -30],
                ],
              ]),
          strokeWidth: 2,
          stroke: '#5d4037',
        },
      }),
  },
  {
    category: 'more',
    name: 'wrap',
    on: ['text'],
    enabled: (_, e) => !!e,
    // Wrapped in a box narrower than the text, or on one line again.
    make: (s, e, r) =>
      edit(s, e!, { props: e!.props?.wrap ? { wrap: false } : { wrap: true, w: pick(r, [10, 18]), text: pick(r, ['Hi there', 'MOGA monkey']) } }),
  },
  {
    category: 'more',
    name: 'split',
    on: ['text'],
    enabled: (_, e) => !!e,
    // Its units (characters or words) one after another, and a track every unit plays (char:), or whole again.
    make: (s, e, r) => {
      if (e!.props?.split && r() < 0.3) return edit(s, e!, { props: { split: null, stagger: null, staggerFrom: null, staggerEase: null, staggerSeed: null } });
      if (e!.props?.split && r() < 0.5)
        return edit(s, e!, {
          keyframes: {
            'char:opacity': [
              { t: 0, v: 0 },
              { t: pick(r, [0.25, 0.5]), v: 1, ease: pick(r, EASES) },
            ],
            'char:y': [
              { t: 0, v: pick(r, [4, -6]) },
              { t: 0.5, v: 0 },
            ],
          },
        });
      return edit(s, e!, {
        props: {
          text: pick(r, ['Hi there', 'MOGA']),
          split: pick(r, ['char', 'word']),
          stagger: pick(r, [0.05, 0.2]),
          staggerFrom: pick(r, ['first', 'center', 'random', 1]),
          staggerEase: pick(r, [null, 'out(2)']),
          staggerSeed: pick(r, [1, 2]),
        },
      });
    },
  },
  {
    category: 'more',
    name: 'crop',
    on: ['composition'],
    enabled: (_, e) => !!e,
    // Only a region of the nested composition, fitted into the box (its own pixels), or all of it.
    make: (s, e, r) =>
      edit(s, e!, {
        props: {
          crop: other(r, [{ x: 0, y: 0, w: 32, h: 24 }, { x: 16, y: 8, w: 40, h: 24 }, null], e!.props?.crop ?? null),
        },
      }),
  },
  {
    category: 'more',
    name: 'clip',
    on: ['shape', 'text', 'image', 'composition', 'video', 'code', 'component'],
    enabled: (_, e) => !!e && !e.props?.points,
    // A rounded box the element shows only inside (world px, about its place, all five props together), or none.
    make: (s, e, r) => {
      const p = e!.props ?? {};
      if (p.clipW !== undefined && r() < 0.3) return edit(s, e!, { props: { clipX: null, clipY: null, clipW: null, clipH: null, clipR: null } });
      const at = (v: unknown, d: number) => (typeof v === 'number' ? v : d) + pick(r, [0, 4, -6]);
      const [w, h] = pick(r, [
        [12, 8],
        [24, 16],
        [8, 20],
      ]);
      return edit(s, e!, { props: { clipX: at(p.x, 48), clipY: at(p.y, 32), clipW: w, clipH: h, clipR: pick(r, [0, 3]) } });
    },
  },
  {
    category: 'more',
    name: 'motion',
    on: ['shape', 'text', 'image', 'composition', 'video', 'component'],
    enabled: (_, e) => !!e,
    // Motion presets: one or two, from its start or a little after, by a distance or the preset's own; or none.
    make: (s, e, r) => {
      const k = r();
      const motion =
        k < 0.15
          ? []
          : k < 0.3
            ? null
            : Array.from({ length: 1 + Math.floor(r() * 2) }, (_, i) => ({
                use: pick(r, PRESETS),
                at: i ? 1 : pick(r, [0, 0.25]),
                ...(r() < 0.3 ? { by: pick(r, [10, 30]) } : {}),
              }));
      // through set_motion half the time: the same change as edit_elements makes
      return r() < 0.5 ? edit(s, e!, { motion }) : { op: 'set_motion', input: { composition: s.name, element: e!.id, motion } };
    },
  },
  {
    category: 'more',
    name: 'stagger',
    enabled: (s) => moving(s).length >= 2,
    // Starts several moving elements one after another, by their distance on the frame from where the wave starts.
    make: (s, _, r) => {
      const els = moving(s);
      const n = 2 + Math.floor(r() * (els.length - 1));
      return {
        op: 'stagger_layers',
        input: {
          composition: s.name,
          elements: els.slice(0, n).map((e) => e.id),
          each: pick(r, [0.1, 0.25]),
          from: pick(r, ['first', 'center', 'last']),
          ...(r() < 0.3 ? { ease: 'out(2)' } : {}),
        },
      };
    },
  },
  {
    category: 'more',
    name: 'stops',
    on: ['shape', 'text', 'image'],
    enabled: (_, e) => !!e,
    // A path of stops it travels through (its own field), or none.
    make: (s, e, r) =>
      field(
        s,
        e!,
        'path',
        e!.path && r() < 0.4
          ? null
          : pick(r, [
              [
                { at: 0, x: 10, y: 10 },
                { at: 1, x: 50, y: 30 },
              ],
              // the first one's start, then elsewhere: only a key that follows the path tells them apart
              [
                { at: 0, x: 10, y: 10 },
                { at: 2, x: 80, y: 50 },
              ],
              [
                { at: 0.5, x: 70, y: 40 },
                { at: 1.5, x: 20, y: 20 },
                { at: 2.5, x: 60, y: 10 },
              ],
            ]),
      ),
  },
  // An element's own switches, one operation each so that each comes up as often as a prop: motion blur (on or by
  // degrees) on an element that moves, fixed to the frame (against the camera), idle (a slow bob), typed out
  // (slowly: a frame of the film is a quarter of a second).
  ...(
    [
      ['blur', 'motionBlur', [true, 90, 360], (e: Layer) => !!(e.anim?.length || e.motion?.length || e.path?.length)],
      ['fixed', 'fixed', [true], () => true],
      ['idle', 'idle', [true], () => true],
      [
        'typing',
        'typing',
        [
          { at: 0, cps: 3 },
          { at: 0.5, cps: 6 },
        ],
        (e: Layer) => e.type === 'text',
      ],
    ] as const
  ).map(([name, key, values, fits]): Operation => ({
    category: 'more',
    name,
    on: key === 'typing' ? ['text'] : ['shape', 'text', 'image', 'composition', 'video'],
    enabled: (_, e) => !!e && fits(e),
    make: (s, e, r) => {
      const now = (e as Record<string, unknown>)[key];
      if (now !== undefined && r() < 0.4) return field(s, e!, key, null);
      return field(s, e!, key, other(r, values as readonly unknown[], now));
    },
  })),
];
