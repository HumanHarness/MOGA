// What makes compositions and components, or brings them from elsewhere, beyond the rows of the audit
// (docs/decisions/render-graph.md): elements moved into a composition of their own (nest_elements), inline groups made
// files (separate_compositions), an empty composition (new_composition), a project component started
// (new_component) or brought from a package (import_package, hub_import), a keyframe segment (set_keyframe), and another project's
// tokens and compositions: copied (import_tokens, import_item), changed there, and written back (update_original).
// A sound under a composition and the feedback clips' height change no frame: they are silent.
import type { Layer } from '../../core/types.ts';
import { flat, freeId, pick, UPSTREAM, type Operation, type Scope } from './catalogue.ts';

/** A composition copied from the other project (import_item records where from in its meta). */
const copies = (s: Scope) =>
  Object.keys(s.docs).filter((n) => (s.docs[n]!.meta as { from?: { project?: string } } | undefined)?.from?.project === s.elsewhere.upstream);
/** Top-level elements a composition can move into one of their own: not parts of a sequence, not cards. */
const movable = (s: Scope) => ((s.doc.elements ?? []) as Layer[]).filter((e) => !(s.doc as { sequence?: unknown }).sequence && !e.card);
/** A name no composition has, nor any element (the element put in their place takes it as its id). */
const free = (s: Scope, base: string) => {
  const ids = new Set(Object.values(s.docs).flatMap((d) => flat((d.elements ?? []) as Layer[]).map((e) => e.id)));
  for (let n = 1; ; n++) if (!s.docs[`${base}${n}`] && !ids.has(`${base}${n}`)) return `${base}${n}`;
};
const COLOURS = ['#123456', '#a1887f', '#00838f'];

export const BUILD: Operation[] = [
  {
    category: 'build',
    name: 'nest',
    enabled: (s) => movable(s).length > 0 && Object.keys(s.docs).length < 7,
    // one or two elements moved into a composition of their own, shown where they were (Pre-compose)
    make: (s, _, r) => {
      const els = movable(s);
      const one = pick(r, els);
      const two = r() < 0.4 ? pick(r, els) : one;
      return { op: 'nest_elements', input: { composition: s.name, elements: [...new Set([one.id, two.id])], name: free(s, 'pre') } };
    },
    // an element that cannot leave (one pinned to another or another pinned to it, one fixed on the frame of a moving camera)
    refused: /cannot|can't|attached|pinned to|stays on the frame|not a|no element|in a sequence/,
  },
  {
    category: 'build',
    name: 'separate',
    // late in a run, so the steps on inline groups have their share first
    enabled: (s) => s.step >= 200 && Object.values(s.docs).some((d) => flat((d.elements ?? []) as Layer[]).some((e) => Array.isArray(e.elements))),
    // every inline group made a composition file, placed by name
    make: () => ({ op: 'separate_compositions', input: {} }),
  },
  {
    category: 'build',
    name: 'new-composition',
    enabled: (s) => Object.keys(s.docs).length < 7,
    // an empty one, of its own size and length, that a composition element can then show
    make: (s, _, r) => ({
      op: 'new_composition',
      input: {
        name: free(s, 'blank'),
        width: pick(r, [48, 96]),
        height: pick(r, [32, 64]),
        fps: pick(r, [4, 8]),
        duration: pick(r, [1, 2.5]),
        ...(r() < 0.5 ? { background: '#ffe0b2' } : {}),
      },
    }),
  },
  {
    category: 'build',
    name: 'new-component',
    enabled: (s) => !s.library.components.includes('mk-new'),
    make: () => ({ op: 'new_component', input: { tag: 'mk-new' } }),
    // a folder that holds only its schema (its code taken back alone, review_change): put_component finishes it
    refused: /exists already/,
  },
  {
    category: 'build',
    name: 'package',
    enabled: () => true,
    // the chip, packed when the project was made, brought in under another tag or over the project's own
    make: (s, _, r) =>
      r() < 0.5
        ? { op: 'import_package', input: { path: s.elsewhere.package, as: 'mk-pkg', replace: true } }
        : { op: 'import_package', input: { path: s.elsewhere.package, replace: true } },
  },
  {
    category: 'build',
    name: 'hub',
    enabled: (s) => s.elsewhere.hub.length > 0,
    // the chip from MOGA Hub at one of its versions, under another tag or over the project's own
    make: (s, _, r) => ({ op: 'hub_import', input: { name: pick(r, s.elsewhere.hub), replace: true, ...(r() < 0.5 ? { as: 'mk-hub' } : {}) } }),
  },
  {
    category: 'build',
    name: 'keyframe',
    on: ['shape', 'text', 'image'],
    enabled: (_, e) => !!e,
    // a segment of a prop's keyframes, added or updated (from the element's start, snapped to a whole frame)
    make: (s, e, r) => ({
      op: 'set_keyframe',
      input: {
        composition: s.name,
        element: e!.id,
        prop: pick(r, ['x', 'y', 'opacity']),
        to: pick(r, [0.4, 12, 30]),
        at: pick(r, [0, '2f', 0.5]),
        ...(r() < 0.5 ? { ease: '{md.sys.motion.spring.fast.spatial}' } : {}),
      },
    }),
    // a prop it does not take on this kind, or a value out of its range
    refused: /not|cannot|must/,
  },
  {
    category: 'build',
    name: 'tokens-in',
    enabled: () => true,
    // the other project's own tokens copied in: over this project's of the same name, or beside them
    make: (s, _, r) => ({ op: 'import_tokens', input: { project: s.elsewhere.upstream, conflicts: pick(r, ['replace', 'copy']) } }),
  },
  {
    category: 'build',
    name: 'copy-in',
    enabled: (s) => Object.keys(s.docs).length < 7,
    // the other project's card copied in, with what it names
    make: (s) => ({ op: 'import_item', input: { project: s.elsewhere.upstream, kind: 'composition', name: 'logo-card', as: free(s, 'card-') } }),
  },
  {
    category: 'build',
    name: 'upstream',
    enabled: () => true,
    // the other project changes its card or its tokens (the card written back from a copy may have lost its mark)
    refused: /not found/,
    make: (_, __, r) =>
      r() < 0.5
        ? { op: UPSTREAM, input: { op: 'put_token', input: { ref: '{brand.a}', value: pick(r, COLOURS), type: 'color' } } }
        : {
            op: UPSTREAM,
            input: { op: 'edit_elements', input: { composition: 'logo-card', elements: [{ element: 'mark', props: { w: pick(r, [14, 20, 28]) } }] } },
          },
  },
  {
    // among the build steps, not the many quiet ones: it waits for a copy, and would seldom run once one is here
    category: 'build',
    name: 'original',
    silent: true,
    enabled: (s) => copies(s).length > 0,
    // a copy written back over its original, in the other project: nothing here draws differently
    make: (s, _, r) => ({ op: 'update_original', input: { kind: 'composition', name: pick(r, copies(s)) } }),
  },
  {
    category: 'quiet',
    name: 'sound',
    silent: true,
    enabled: (s) => s.files.some((f) => f.endsWith('.mp4')),
    // a sound under a composition: heard, not drawn
    make: (s, _, r) => ({
      op: 'add_sound',
      input: {
        composition: s.name,
        src:
          '/' +
          pick(
            r,
            s.files.filter((f) => f.endsWith('.mp4')),
          ),
        at: pick(r, [0, 0.5]),
        id: freeId(s.doc, ['snd', 'snd2', 'snd3']),
        // under a composition that is a sequence, it lasts a while
        ...((s.doc as { sequence?: unknown }).sequence ? { dur: 1 } : {}),
      },
    }),
  },
  {
    category: 'quiet',
    name: 'clip-height',
    silent: true,
    enabled: () => true,
    make: (_, __, r) => ({ op: 'clip_height', input: { height: pick(r, [480, 720, 1080]) } }),
  },
];
