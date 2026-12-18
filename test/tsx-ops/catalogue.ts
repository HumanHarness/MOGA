// The operations the TSX operation monkey (test/tsx-ops-monkey.test.ts) walks, as a finite catalogue (issue 1805): each
// kind with its precondition (`ready`; when it does not hold, `setup` makes it hold first, as a person adds a text
// before animating it), its domain of values, and what a taken step must have done (`check`: its hit). Inputs are
// picked from the project as it is now (`Look`), as an agent or the Studio sends them. A kind whose step must be refused
// says how (`refuse`); every other step may be refused (its inputs named something since moved), and then nothing may
// change. The runner deals the kinds from a shuffled deck, so a long enough walk takes every one of them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sourceOf, valueOf, keyAt, type Stop } from '../../core/tsx-values.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import type { CameraPlan } from '../../core/parent-space.ts';
import { textAt, type TextAt } from '../../core/tsx-text.ts';
import {
  addUnitValue,
  isAnimatorAttr,
  isUnitValue,
  PRESETS,
  presetSets,
  removeAnimator,
  SPLITS,
  STAGGER_EASES,
  STAGGER_FROM,
  UNIT_VALUES,
} from '../../core/text-animator.ts';

export type Rand = () => number;
export const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

/** The composition every walk starts from: a group with a plate and a text, a dot, a layer drawing a text node, and a
 * text whose words are keyframed (each a different way a double click edits words where they are drawn, #1743). */
export const SOURCE = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
    <Group id="card" start={1} duration={4}>
      <Rect id="plate" w={200} h={100} x={[{ at: 0, value: 200 }, { at: 2, value: 1000 }]} y={200} fill="#6b4f8a" />
      <Text id="label" text="Hello" x={300} y={200} size={48} color="#ffffff" />
    </Group>
    <Ellipse id="dot" w={40} h={40} x={[{ at: 0, value: 100 }, { at: 1, value: 400 }]} y={500} fill="#ffcc00" start={2} duration={3} />
    <Layer id="badge" x={900} y={520}>
      <Text id="tag" text="Layer words" size={32} color="#ffffff" />
      <Draw id="draw" in={[ref("tag")]} />
      <Output id="out" in={ref("draw")} />
    </Layer>
    <Text id="ticker" text={[{ at: 0, value: "One" }, { at: 1, value: "Two" }]} x={200} y={620} size={40} color="#ffffff" />
  </Composition>
);
`;
export const FILE = 'compositions/film.tsx';
/** The library folder the Studio files what a person adds to a note or a message in (#1781). */
export const FEEDBACK = '反馈';

/** The project as the next step sees it. */
export type Look = {
  text: string;
  tree: TsxTree;
  /** list_media */
  media: { id: string; kind: string; path: string; size?: number }[];
  /** media paths filed in the 反馈 folder (library/folders.json) */
  feedback: string[];
  /** list_notes on the film */
  notes: { id: string; mentions?: string[]; frames?: string[]; t?: number }[];
  /** camera_rig { cuts } at 0, when the film has a Camera */
  plan: CameraPlan | null;
  /** linked codebases (moga.json) */
  codebases: string[];
};

/** What a taken step's check is given. `run` runs another operation (a read) on the same project. */
export type Hit = {
  dir: string;
  before: Look;
  after: Look;
  answer: any;
  run: (op: string, input: Record<string, unknown>) => Promise<any>;
  /** resolves once the clips and frames kept after an answer are written (ops/registry/background.ts) */
  settled: () => Promise<void>;
  /** how many of those are running now */
  jobs: () => number;
  /** what the step's `pre` read before it ran */
  pre?: any;
};

export type Step = {
  kind: string;
  op: string;
  input: Record<string, unknown>;
  /** what it is named by: the film by name (default), the file's path, or neither (the input names it) */
  where?: 'composition' | 'path' | 'none';
  /** words a person typed: never refused */
  typed?: boolean;
  /** it must be refused, with this */
  refuse?: RegExp;
  /** files made outside the project before it runs (a folder dropped on the library), by its name */
  outside?: { name: string; files: Record<string, string> };
  /** read before it runs, for its check */
  pre?: (run: Hit['run']) => Promise<unknown>;
  /** after it was taken: that it did what it says */
  check?: (h: Hit) => Promise<void> | void;
};

export type Kind = {
  name: string;
  /** the issue it is for, as the coverage table groups them */
  group: string;
  ready?: (l: Look) => boolean;
  setup?: (r: Rand, l: Look) => Step;
  make: (r: Rand, l: Look) => Step;
};

type Found = { path: string; el: TsxEl; keys: { attr: string; at: number[] }[]; layer?: string };
/** Every element with its path of ids (the composition's first) and its keyed attributes; a layer's nodes name it. */
export function elements(tree: TsxTree): Found[] {
  const root = tree.root[0]!;
  const out: Found[] = [];
  const walk = (list: TsxEl[], up: string[], layer?: string) => {
    for (const el of list) {
      const p = [...up, el.id];
      const keys = Object.entries(el.attrs).flatMap(([attr, src]) => {
        const v = valueOf(src);
        return v.kind === 'keys' ? [{ attr, at: v.stops.map((s) => s.at) }] : [];
      });
      out.push({ path: [root.id, ...p].join('/'), el, keys, ...(layer ? { layer } : {}) });
      walk(el.children, p, el.tag === 'Layer' ? el.id : undefined);
    }
  };
  walk(root.children, []);
  return out;
}
const elementOf = (e: Found | undefined) => e?.path.split('/').slice(1).join('/') ?? 'ground';
const written = (e: Found | undefined) => new Set(Object.keys(e?.el.attrs ?? {}));
/** Texts of the composition itself (not a layer's nodes): what the 逐字动画 group animates. */
const texts = (l: Look) => elements(l.tree).filter((e) => e.el.tag === 'Text' && !e.layer);
const animated = (l: Look) => texts(l).filter((e) => [...written(e)].some(isAnimatorAttr));
const withUnits = (l: Look) => texts(l).filter((e) => [...written(e)].some(isUnitValue));
/** A text put back when there is none, as a person adds one before animating it. */
const aText = (kind: string): Step => ({ kind, op: 'add_elements', input: { start: 0, items: [{ kind: 'text' }] } });

/** What the source of each set reads as now: equal values, whatever the printer did with spaces. */
function assertSets(after: Look, element: string, sets: { attr: string; value: string | null }[]) {
  const el = elements(after.tree).find((e) => elementOf(e) === element)?.el;
  assert.ok(el, `${element} is gone after its attributes were set`);
  const last = new Map(sets.map((s) => [s.attr, s.value]));
  for (const [attr, value] of last) {
    if (value === null) assert.equal(el.attrs[attr], undefined, `${element}.${attr} is still written`);
    else assert.deepEqual(valueOf(el.attrs[attr] ?? ''), valueOf(value), `${element}.${attr} reads back otherwise`);
  }
}
/** set_tsx_attrs on one text, checked as written. */
function textSets(kind: string, e: Found, sets: { attr: string; value: string | null }[], extra?: (h: Hit) => Promise<void>): Step {
  const element = elementOf(e);
  return {
    kind,
    op: 'set_tsx_attrs',
    where: 'path',
    input: { sets: sets.map((x) => ({ element, ...x })) },
    check: async (h) => {
      assertSets(h.after, element, sets);
      await extra?.(h);
    },
  };
}
/** The unit values element_params lists in the text's 逐字动画 group (#1779): what the Studio's rows show. */
async function unitRows(h: Hit, element: string): Promise<string[]> {
  const p = await h.run('element_params', { composition: 'film', element });
  return (p.params as { name: string; group?: string }[]).filter((x) => x.group === 'units').map((x) => x.name);
}

/** The words a text shows at local time t: keyframed text holds each stop's words. */
const wordsAt = (stops: readonly Stop[], t: number) => {
  let v = stops[0]?.value ?? '';
  for (const s of stops) if (s.at <= t + 1e-6) v = s.value;
  return String(v);
};
/** Every text a double click on the frame edits in place, as core/tsx-text.ts addresses it. */
function editable(tree: TsxTree): { target: string; at: TextAt }[] {
  return elements(tree)
    .filter((e) => e.el.tag === 'Text')
    .flatMap((e) => {
      const ids = e.layer ? [e.el.id, e.layer] : [e.el.id];
      const got = textAt(tree, ids, e.layer ?? e.el.id);
      return got && !('why' in got) ? [{ target: e.layer ?? e.el.id, at: got }] : [];
    });
}

/** What a person may type into a text on the frame. */
export const WORDS = ['', 'Hi', '让它动起来', 'a "quoted" word', 'braces {x} </Text>', 'two\nlines', "it's 100%", '🎬 emoji', 'C:\\new', 'R&amp;D & co'];
/** Pictures a person adds to a note: two 1 × 1 PNGs (red, blue). */
export const PICTURES = [
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==',
];
/** Files MOGA does not read itself, which a code layer loads (#1782): a model and the like, kept as kind file. */
const ANY_FILES = ['robot.glb', 'scene.fbx', 'miku.pmx', 'dance.vmd', 'points.bin'];
const bytes = (r: Rand, n: number) => Buffer.from(Array.from({ length: n }, () => Math.floor(r() * 256))).toString('base64');

/** The cameras of a plan with the frames each films, and a frame where another films or none does. */
function inactive(r: Rand, plan: CameraPlan): { id: string; frame: number } | null {
  const films = (c: CameraPlan['cameras'][number], n: number) => c.effective.some(([a, b]) => a <= n && n < b);
  const choices = plan.cameras.flatMap((c) => {
    const idle = Array.from({ length: plan.frames }, (_, n) => n).filter((n) => !films(c, n));
    // a frame another camera films, else a gap
    const other = idle.filter((n) => plan.cameras.some((d) => d !== c && films(d, n)));
    const at = other.length ? other : idle;
    return at.length ? [{ id: c.id, frame: pick(r, at) }] : [];
  });
  return choices.length ? pick(r, choices) : null;
}
/** The ids a layer follows, nearest first (its parent attribute, then its parent's). */
function ancestors(tree: TsxTree, id: string): string[] {
  const all = elements(tree);
  const out: string[] = [];
  let at = all.find((e) => e.el.id === id && !e.layer);
  while (at) {
    const p = /["']([^"']+)["']/.exec(at.el.attrs.parent ?? '')?.[1];
    if (!p || out.includes(p)) break;
    out.push(p);
    at = all.find((e) => e.el.id === p && !e.layer);
  }
  return out;
}
export const KINDS: Kind[] = [
  // ------------------------------------------------------------------ the timeline's and the element edits
  ...(
    [
      ['move_elements', (r, l, name) => ({ op: 'move_elements', input: { elements: [name], by: Math.round(r() * 40 - 20) } })],
      ['trim_elements', (r, l, name) => ({ op: 'trim_elements', input: { elements: [name], edge: pick(r, ['head', 'tail']), by: Math.round(r() * 30 - 15) } })],
      ['split_element', (r, l, name) => ({ op: 'split_element', input: { element: name, at: +(r() * 8).toFixed(2) } })],
      ['delete_elements', (r, l, name, top) => ({ op: 'delete_elements', input: { elements: [pick(r, top)?.path ?? name] } })],
    ] as [string, (r: Rand, l: Look, name: string, top: Found[]) => Omit<Step, 'kind'>][]
  ).map(([name, make]): Kind => ({
    name,
    group: 'timeline',
    make: (r, l) => {
      const all = elements(l.tree);
      const top = all.filter((e) => e.path.split('/').length === 2);
      return { kind: name, ...make(r, l, pick(r, all.length ? all : top)?.path ?? 'film/ground', top) };
    },
  })),
  ...(['move_keyframes', 'ease_keyframes', 'delete_keyframes'] as const).map((op): Kind => ({
    name: op,
    group: 'timeline',
    make: (r, l) => {
      const all = elements(l.tree);
      const keyed = all.filter((e) => e.keys.length);
      const e = pick(r, keyed.length ? keyed : all);
      const k = e?.keys[0];
      const element = e?.path ?? 'film/ground';
      const value = k?.attr ?? 'x';
      if (op === 'move_keyframes') return { kind: op, op, input: { keys: [{ element, value, t: k?.at.at(-1) ?? 0 }], by: Math.round(r() * 20 - 10) } };
      if (op === 'ease_keyframes') return { kind: op, op, input: { keys: [{ element, value, t: k?.at[0] ?? 0 }], ease: pick(r, ['linear', 'smooth', 'out']) } };
      return { kind: op, op, input: { keys: [{ element, value, t: k?.at[0] ?? 0 }] } };
    },
  })),
  ...(
    [
      [
        'set_param',
        (r, any, drawn) => ({
          op: 'set_param',
          input: { element: drawn, name: pick(r, ['x', 'y', 'opacity']), value: Math.round(r() * 600), ...(r() < 0.5 ? { t: +(r() * 2).toFixed(2) } : {}) },
        }),
      ],
      ['set_props:opacity', (r, any, drawn) => ({ op: 'set_props', input: { element: drawn, props: { opacity: +r().toFixed(2) } } })],
      [
        'edit_elements:timing',
        (r, any) => ({ op: 'edit_elements', input: { elements: [{ element: any, start: +(r() * 3).toFixed(2), end: +(3 + r() * 4).toFixed(2) }] } }),
      ],
      [
        'edit_elements:order',
        (r, any) => ({ op: 'edit_elements', input: { elements: [{ element: any, order: pick(r, ['front', 'back', 'forward', 'backward']) }] } }),
      ],
      ['move_element', (r, any) => ({ op: 'move_element', input: { element: any, into: '' } })],
      ['group_elements', (r, any, drawn, top) => ({ op: 'group_elements', input: { elements: [pick(r, top)?.path ?? any] } })],
      [
        'ungroup_elements',
        (r, any, drawn, top, all) => ({
          op: 'ungroup_elements',
          input: {
            group:
              pick(
                r,
                all.filter((e) => e.el.tag === 'Group'),
              )?.path ?? any,
          },
        }),
      ],
      [
        'set_keyframe',
        (r, any, drawn) => ({ op: 'set_keyframe', input: { element: drawn, prop: 'scale', to: +(0.5 + r()).toFixed(2), at: +(r() * 2).toFixed(2) } }),
      ],
      ['add_elements', (r) => ({ op: 'add_elements', input: { start: +(r() * 5).toFixed(2), items: [{ kind: pick(r, ['text', 'shape']) }] } })],
      ['paste_elements', (r, any, drawn, top) => ({ op: 'paste_elements', input: { elements: [pick(r, top)?.path ?? any], at: +(r() * 4).toFixed(2) } })],
      [
        'paste_keyframes',
        (r, any, drawn) => ({
          op: 'paste_keyframes',
          input: { at: +(r() * 4).toFixed(2), keys: [{ element: drawn, value: 'opacity', t: 0, v: +r().toFixed(2) }] },
        }),
      ],
      [
        'transform_elements',
        (r, any, drawn) => ({
          op: 'transform_elements',
          input: { elements: [drawn], at: +(r() * 6).toFixed(2), move: { x: Math.round(r() * 40 - 20), y: 0 } },
        }),
      ],
      ['set_format', (r) => ({ op: 'set_format', input: { width: pick(r, [1280, 1080, 1920]), height: pick(r, [720, 1080, 1920]) } })],
      ['revert', () => ({ op: 'revert', where: 'none', input: { commit: '$HEAD' } })],
      ['new_composition', (r) => ({ op: 'new_composition', input: { name: `part-${Math.floor(r() * 4)}`, tsx: true, duration: pick(r, [1, 2]) } })],
    ] as [string, (r: Rand, any: string, drawn: string, top: Found[], all: Found[]) => Omit<Step, 'kind'>][]
  ).map(([name, make]): Kind => ({
    name,
    group: 'element',
    make: (r, l) => {
      const all = elements(l.tree);
      const top = all.filter((e) => e.path.split('/').length === 2);
      const drawn = all.filter((e) => e.el.tag !== 'Group' && !e.layer);
      const any = pick(r, all.length ? all : top)?.path ?? 'film/ground';
      return { kind: name, ...make(r, any, pick(r, drawn.length ? drawn : all)?.path ?? any, top, all) };
    },
  })),
  {
    // the whole file written back (an agent's put_composition): its length changed; named by name, not by composition
    name: 'put_composition',
    group: 'element',
    make: (r, l) => {
      const to = pick(r, [4, 6, 8, 10]);
      return {
        kind: 'put_composition',
        op: 'put_composition',
        where: 'none',
        input: { name: 'film', tsx: l.text.replace(/duration=\{[\d.]+\}/, `duration={${to}}`) },
        check: (h) => assert.match(h.after.text, new RegExp(`<Composition[^>]*duration=\\{${to}\\}`)),
      };
    },
  },
  {
    // an attribute the element's tag does not take (words on a group, a mask on a shape): refused, never written
    name: 'attr:unknown',
    group: '1743',
    make: (r, l) => {
      const all = elements(l.tree).filter((e) => !e.layer && e.el.tag !== 'Text');
      const e = pick(r, all.length ? all : elements(l.tree));
      const [attr, value] = pick(r, [
        ['text', '"words"'],
        ['unitMask', '{true}'],
        ['stagger', '{0.1}'],
      ] as const);
      const set = { element: elementOf(e), attr, value };
      return r() < 0.5
        ? { kind: 'attr:unknown', op: 'set_tsx_attr', where: 'path', refuse: /has no/, input: set }
        : { kind: 'attr:unknown', op: 'set_tsx_attrs', where: 'path', refuse: /has no/, input: { sets: [set] } };
    },
  },
  // ------------------------------------------------------------------ notes (#1777): a plain note, and one keeping its frame
  {
    name: 'note:plain',
    group: '1777',
    make: (r, l) => {
      const e = pick(
        r,
        elements(l.tree).filter((x) => !x.layer),
      );
      const t = +(r() * 6).toFixed(2);
      return {
        kind: 'note:plain',
        op: 'add_note',
        input: { t, text: 'monkey', ...(e && r() < 0.5 ? { element: elementOf(e) } : {}) },
        // a plain note keeps no frame: nothing is rendered after it, and it never says it has one
        check: async (h) => {
          assert.equal(h.jobs(), 0, 'a plain note started keeping a frame');
          assert.equal(h.answer.frames, undefined);
          const n = h.after.notes.find((x) => x.id === h.answer.id);
          assert.ok(n, 'the note is not listed');
          assert.equal(n.frames, undefined, 'a plain note has frames');
          assert.equal(n.t, t);
        },
      };
    },
  },
  {
    name: 'note:frame',
    group: '1777',
    make: (r) => {
      const t = +(r() * 6).toFixed(2);
      const to = r() < 0.4 ? +(t + 0.5 + r()).toFixed(2) : undefined;
      return {
        kind: 'note:frame',
        op: 'add_note',
        input: { t, ...(to !== undefined ? { to } : {}), text: 'see this frame', frame: true, region: { x: 100, y: 100, w: 200, h: 120 } },
        // the answer does not wait for the frame; once kept, the note lists it (a stretch its first and last), each a
        // picture under library/examples; with no engine to draw it, the note stays without one and nothing half-made is left
        check: async (h) => {
          assert.equal(h.answer.frames, undefined, 'saving a note waited for its frame');
          await h.settled();
          assert.equal(h.jobs(), 0, 'a kept frame is still being made');
          const n = (await h.run('list_notes', { composition: 'film' })).find((x: { id: string }) => x.id === h.answer.id);
          assert.ok(n, 'the note is not listed');
          const made = fs.readdirSync(path.join(h.dir, 'library', 'examples')).filter((f) => f.startsWith(h.answer.id) && f.endsWith('.webp'));
          if (n.frames) {
            assert.deepEqual(n.frames, [`library/examples/${h.answer.id}.webp`, ...(to !== undefined ? [`library/examples/${h.answer.id}-end.webp`] : [])]);
            for (const f of n.frames) assert.ok(fs.statSync(path.join(h.dir, f)).size > 0, f);
          } else assert.deepEqual(made, [], 'frames were written that the note does not list');
          FRAMES[n.frames ? 'kept' : 'none']++;
        },
      };
    },
  },
  // ------------------------------------------------------------------ what a person adds to a note (#1781) and any file (#1782)
  {
    name: 'import:feedback',
    group: '1781',
    make: (r) => {
      const k = Math.floor(r() * PICTURES.length);
      return {
        kind: 'import:feedback',
        op: 'import_file',
        where: 'none',
        input: { name: `ref-${k}.png`, data: PICTURES[k], folder: FEEDBACK },
        // filed in 反馈 when new to the library; a file it already had stays where it was filed
        check: (h) => {
          const m = h.after.media.find((x) => x.id === h.answer.id);
          assert.ok(m, 'the picture is not listed by its id');
          assert.equal(m.path, h.answer.path);
          const isNew = !h.before.media.some((x) => x.id === h.answer.id);
          if (isNew) assert.ok(h.after.feedback.includes(h.answer.path), `${h.answer.path} is not filed in ${FEEDBACK}`);
          else assert.equal(h.after.feedback.includes(h.answer.path), h.before.feedback.includes(h.answer.path), 'a file the library had was filed again');
          assert.equal(fs.readFileSync(path.join(h.dir, h.answer.path)).toString('base64'), PICTURES[k]);
        },
      };
    },
  },
  {
    name: 'import:folder-refused',
    group: '1781',
    make: (r) => ({
      kind: 'import:folder-refused',
      op: 'import_file',
      where: 'none',
      refuse: /invalid folder name/,
      input: { name: 'bad.png', data: pick(r, PICTURES), folder: pick(r, ['..', '反馈/../x', './.']) },
    }),
  },
  {
    // a note naming a file added to it by its id, which holds when the file moves
    name: 'note:attachment',
    group: '1781',
    ready: (l) => l.feedback.length > 0,
    setup: (r) => ({ ...KINDS.find((k) => k.name === 'import:feedback')!.make(r, {} as Look), kind: 'note:attachment/setup' }),
    make: (r, l) => {
      const file = pick(r, l.feedback);
      const id = l.media.find((m) => m.path === file)?.id;
      return {
        kind: 'note:attachment',
        op: 'add_note',
        input: { t: +(r() * 6).toFixed(2), text: 'like this', mentions: [`media:${id}`] },
        check: (h) => {
          const n = h.after.notes.find((x) => x.id === h.answer.id);
          assert.ok(n?.mentions?.includes(`media:${id}`), `the note does not name media:${id}`);
          assert.ok(
            h.after.media.some((m) => m.id === id && m.path === file),
            `media:${id} no longer names ${file}`,
          );
        },
      };
    },
  },
  {
    name: 'import:any-file',
    group: '1782',
    make: (r) => {
      const name = pick(r, ANY_FILES);
      const data = bytes(r, 16 + Math.floor(r() * 64));
      const replace = r() < 0.3;
      return {
        kind: 'import:any-file',
        op: 'import_file',
        where: 'none',
        input: { name, data, ...(replace ? { replace: true } : {}) },
        check: (h) => {
          assert.equal(h.answer.kind, 'file', `${name} came in as ${h.answer.kind}`);
          const m = h.after.media.find((x) => x.id === h.answer.id);
          assert.ok(m && m.kind === 'file', `${name} is not listed as a file by its id`);
          // the bytes as sent, or (not replaced) the file of that name already there
          const now = fs.readFileSync(path.join(h.dir, h.answer.path)).toString('base64');
          const was = h.before.media.find((x) => x.path === h.answer.path);
          if (!replace && was) assert.equal(h.answer.id, was.id, 'a file of that name kept took another id');
          else assert.equal(now, data, `${name}: the bytes are not those sent`);
        },
      };
    },
  },
  {
    // a folder dropped on the library: a model with its textures copied whole, its layout kept; a folder of code linked
    name: 'import:folder',
    group: '1782',
    make: (r) => {
      const n = Math.floor(r() * 3);
      const code = r() < 0.25;
      const files: Record<string, string> = code
        ? { 'package.json': '{"name":"ui"}', 'src/index.ts': 'export {};\n' }
        : {
            'scene.gltf': `{"asset":{"version":"2.0"},"n":${n}}`,
            'textures/base.png': PICTURES[n % 2]!,
            ...(n === 2 ? { 'textures/normal.png': PICTURES[0]! } : {}),
          };
      const name = code ? `ui-${n}` : `model-${n}`;
      return {
        kind: 'import:folder',
        op: 'import_file',
        where: 'none',
        outside: { name, files },
        input: { path: `$OUTSIDE/${name}`, ...(r() < 0.3 ? { replace: true } : {}) },
        check: (h) => {
          if (code) {
            assert.equal(h.answer.kind, 'codebase');
            assert.ok(h.after.codebases.length >= 1, 'the folder of code is not linked');
            assert.ok(!fs.existsSync(path.join(h.dir, 'media', name)), 'a folder of code was copied');
            return;
          }
          assert.equal(h.answer.kind, 'file');
          assert.equal(h.answer.files, Object.keys(files).length);
          assert.equal(h.answer.name, 'scene.gltf');
          const into = path.join(h.dir, 'media', h.answer.folder.replace(/^media\//, ''));
          for (const [f, body] of Object.entries(files))
            assert.equal(fs.readFileSync(path.join(into, f), f.endsWith('.png') ? 'base64' : 'utf8'), body, `${f} is not copied as it was`);
          assert.ok(
            h.after.media.some((m) => m.id === h.answer.id),
            'the main file is not listed by its id',
          );
          // no half-copy is left beside it
          assert.deepEqual(
            fs.readdirSync(path.join(h.dir, 'media')).filter((f) => /\.(part|old)-\d+$/.test(f)),
            [],
          );
        },
      };
    },
  },
  {
    name: 'import:refused',
    group: '1782',
    make: (r) =>
      pick(r, [
        { kind: 'import:refused', op: 'import_file', where: 'none', refuse: /give the bytes/, input: { name: 'x.glb' } },
        { kind: 'import:refused', op: 'import_file', where: 'none', refuse: /must be absolute/, input: { path: 'relative/model' } },
      ] satisfies Step[]),
  },
  // ------------------------------------------------------------------ camera and null layers (issue 1637, #1639)
  {
    name: 'add_camera',
    group: 'camera',
    make: (r) => ({ kind: 'add_camera', op: 'add_camera', input: { lens: pick(r, [24, 50, 85]), at: +(r() * 4).toFixed(2) } }),
  },
  { name: 'add_null', group: 'camera', make: (r) => ({ kind: 'add_null', op: 'add_null', input: { x: Math.round(r() * 1280), y: Math.round(r() * 720) } }) },
  {
    name: 'set_parent',
    group: 'camera',
    make: (r, l) => {
      const top = elements(l.tree).filter((e) => e.path.split('/').length === 2);
      const e = pick(r, top);
      const beside = top.filter((x) => x !== e);
      return {
        kind: 'set_parent',
        op: 'set_parent',
        input: { element: e?.path ?? 'film/ground', parent: pick(r, [...beside.map((x) => x.el.id), null]) ?? null, keep: r() < 0.7 },
      };
    },
  },
  {
    name: 'move_camera',
    group: 'camera',
    ready: (l) => !!l.plan?.cameras.length,
    setup: (r) => ({ kind: 'move_camera/setup', op: 'add_camera', input: { lens: 50, at: +(r() * 4).toFixed(2) } }),
    make: (r) => ({
      kind: 'move_camera',
      op: 'move_camera',
      input: {
        ...pick(r, [
          { orbit: { x: Math.round(r() * 60 - 30), y: Math.round(r() * 30 - 15) } },
          { pan: { x: Math.round(r() * 200 - 100), y: Math.round(r() * 200 - 100) } },
          { dolly: Math.round(r() * 400 - 200) },
        ]),
        at: +(r() * 4).toFixed(2),
      },
    }),
  },
  {
    name: 'look_at',
    group: 'camera',
    ready: (l) => !!l.plan?.cameras.length,
    setup: (r) => ({ kind: 'look_at/setup', op: 'add_camera', input: { lens: 50, at: +(r() * 4).toFixed(2) } }),
    make: (r, l) => {
      const top = elements(l.tree).filter((e) => e.path.split('/').length === 2 && e.el.tag !== 'Camera');
      return { kind: 'look_at', op: 'look_at', input: { elements: [pick(r, top)?.el.id ?? 'ground'], at: +(r() * 4).toFixed(2) } };
    },
  },
  {
    name: 'set_props:3d',
    group: 'camera',
    make: (r, l) => {
      const top = elements(l.tree).filter((e) => e.path.split('/').length === 2);
      return {
        kind: 'set_props:3d',
        op: 'set_props',
        input: {
          element: pick(r, top)?.path ?? 'film/ground',
          props: { z: Math.round(r() * 400 - 200), rotateY: Math.round(r() * 120 - 60), rotateX: Math.round(r() * 60 - 30) },
        },
      };
    },
  },
  {
    // a camera not filming the frame in front, edited by its id (#1766): its lens as the tab column sets it, or moved
    // with the camera tools named by id. That frame stays as it was; where it films, it films with the change.
    name: 'camera:inactive',
    group: '1766',
    ready: (l) => (l.plan?.cameras.length ?? 0) >= 2 && !!inactive(() => 0, l.plan!),
    setup: (r) => ({ kind: 'camera:inactive/setup', op: 'add_camera', input: { lens: pick(r, [35, 85]), at: +(r() * 6).toFixed(2) } }),
    make: (r, l) => {
      const { id, frame } = inactive(r, l.plan!)!;
      // a camera moved carries every camera following it: move only one no filming camera follows
      const followed = l.plan!.cameras.some((c) => c.id !== id && ancestors(l.tree, c.id).includes(id));
      const lens = pick(r, [300, 600, 900, 1400]);
      const byLens = followed || r() < 0.6;
      const step: Step = byLens
        ? { kind: 'camera:inactive', op: 'edit_elements', input: { elements: [{ element: id, props: { lens } }] } }
        : { kind: 'camera:inactive', op: 'move_camera', input: { camera: id, at: frame / 30, dolly: pick(r, [-150, 120]) } };
      const first = l.plan!.cameras.find((c) => c.id === id)!.effective[0]?.[0];
      step.pre = async (run) => ({ was: await planAt(run, frame), there: first === undefined ? null : await planAt(run, first) });
      step.check = async (h) => {
        const { was, there } = h.pre as { was: CameraPlan; there: CameraPlan | null };
        const now = await planAt(h.run, frame);
        assert.equal(now.active, was.active, `frame ${frame}: another camera films it after ${id} was edited`);
        assert.deepEqual(now.gaps, was.gaps, 'the gaps moved');
        for (const c of now.cameras.filter((x) => x.id !== id))
          assert.deepEqual(
            c,
            was.cameras.find((x) => x.id === c.id),
            `frame ${frame}: ${c.id} changed when ${id} was edited`,
          );
        const me = now.cameras.find((c) => c.id === id)!;
        assert.deepEqual(me.effective, was.cameras.find((c) => c.id === id)!.effective, `${id} films other frames`);
        if (byLens) assert.equal(me.local.lens, lens, `${id} reads back another lens`);
        // where it films, the change shows
        if (first !== undefined && there) {
          const later = await planAt(h.run, first);
          assert.equal(later.active, id, `${id} does not film frame ${first}`);
          const cam = later.cameras.find((c) => c.id === id)!;
          if (byLens) assert.equal(cam.local.lens, lens);
          else assert.notDeepEqual(cam.world.eye, there.cameras.find((c) => c.id === id)!.world.eye, `${id} did not move where it films`);
        }
      };
      return step;
    },
  },
  {
    // a camera's orientation said two ways at once (a path and a target): refused, the file as it was
    name: 'camera:conflict',
    group: '1766',
    ready: (l) => !!l.plan?.cameras.length,
    setup: (r) => ({ kind: 'camera:conflict/setup', op: 'add_camera', input: { lens: 50, at: +(r() * 4).toFixed(2) } }),
    make: (r, l) => ({
      kind: 'camera:conflict',
      op: 'edit_elements',
      refuse: /target|orient/i,
      input: { elements: [{ element: pick(r, l.plan!.cameras).id, props: { orient: 'path', target: [0, 0, 0] } }] },
    }),
  },
  // ------------------------------------------------------------------ the 逐字动画 group (#1779), as the Studio writes it
  {
    // a unit value added from +: its entrance, with a split and a stagger when the text has none
    name: 'animator:unit-add',
    group: '1779',
    ready: (l) => texts(l).length > 0,
    setup: () => aText('animator:unit-add/setup'),
    make: (r, l) => {
      const t = pick(r, texts(l));
      const u = pick(r, UNIT_VALUES);
      return textSets('animator:unit-add', t, addUnitValue(written(t), u.attr, +(r() * 2).toFixed(2)), async (h) => {
        assert.ok((await unitRows(h, elementOf(t))).includes(u.attr), `${u.attr} is not a row of the 逐字动画 group`);
      });
    },
  },
  {
    // one unit value taken away (its row's menu)
    name: 'animator:unit-remove',
    group: '1779',
    ready: (l) => withUnits(l).length > 0,
    setup: (r, l) => {
      const t = texts(l);
      if (!t.length) return aText('animator:unit-remove/setup');
      const e = pick(r, t);
      return { ...textSets('animator:unit-remove/setup', e, addUnitValue(written(e), pick(r, UNIT_VALUES).attr, 0)), check: undefined };
    },
    make: (r, l) => {
      const t = pick(r, withUnits(l));
      const attr = pick(r, [...written(t)].filter(isUnitValue));
      return textSets('animator:unit-remove', t, [{ attr, value: null }], async (h) => {
        assert.ok(!(await unitRows(h, elementOf(t))).includes(attr), `${attr} is still a row`);
      });
    },
  },
  {
    // the header's split choice and the stagger bar dragged
    name: 'animator:split-stagger',
    group: '1779',
    ready: (l) => texts(l).length > 0,
    setup: () => aText('animator:split-stagger/setup'),
    make: (r, l) =>
      textSets('animator:split-stagger', pick(r, texts(l)), [
        { attr: 'split', value: JSON.stringify(pick(r, SPLITS)) },
        { attr: 'stagger', value: `{${pick(r, [0, 0.02, 0.06, 0.3, -0.04])}}` },
      ]),
  },
  {
    // which unit goes first (taken away at its default, start), a shuffle's seed, and how the delays spread
    name: 'animator:order',
    group: '1779',
    ready: (l) => animated(l).length > 0,
    setup: (r, l) =>
      texts(l).length
        ? { ...textSets('animator:order/setup', pick(r, texts(l)), [{ attr: 'split', value: '"chars"' }]), check: undefined }
        : aText('animator:order/setup'),
    make: (r, l) => {
      const t = pick(r, animated(l));
      const from = pick(r, STAGGER_FROM);
      const ease = pick(r, STAGGER_EASES);
      // a default is written by taking the attribute away, as the header's menu does; one not written stays so
      const has = written(t);
      return textSets('animator:order', t, [
        ...(from !== 'start' ? [{ attr: 'staggerFrom', value: JSON.stringify(from) }] : has.has('staggerFrom') ? [{ attr: 'staggerFrom', value: null }] : []),
        ...(from === 'random' ? [{ attr: 'staggerSeed', value: `{${1 + Math.floor(r() * 5)}}` }] : []),
        ...(ease !== 'linear'
          ? [{ attr: 'staggerEase', value: JSON.stringify(ease) }]
          : has.has('staggerEase')
            ? [{ attr: 'staggerEase', value: null }]
            : [{ attr: 'staggerEase', value: '"out"' }]),
      ]);
    },
  },
  {
    // the mask (遮罩): each unit lifts out of its own line
    name: 'animator:mask',
    group: '1779',
    ready: (l) => animated(l).length > 0,
    setup: (r, l) =>
      texts(l).length
        ? { ...textSets('animator:mask/setup', pick(r, texts(l)), [{ attr: 'split', value: '"auto"' }]), check: undefined }
        : aText('animator:mask/setup'),
    make: (r, l) => {
      const t = pick(r, animated(l));
      return textSets('animator:mask', t, [{ attr: 'unitMask', value: t.el.attrs.unitMask ? null : '{true}' }]);
    },
  },
  {
    // a turn about a line through each unit (unitOriginY), set or taken away
    name: 'animator:origin',
    group: '1779',
    ready: (l) => animated(l).length > 0,
    setup: (r, l) =>
      texts(l).length
        ? { ...textSets('animator:origin/setup', pick(r, texts(l)), [{ attr: 'split', value: '"words"' }]), check: undefined }
        : aText('animator:origin/setup'),
    make: (r, l) => textSets('animator:origin', pick(r, animated(l)), [{ attr: 'unitOriginY', value: pick(r, ['{0}', '{0.5}', '{1}', null]) }]),
  },
  {
    // a named animator from +: what was written is taken away but for what it writes again
    name: 'animator:preset',
    group: '1779',
    ready: (l) => texts(l).length > 0,
    setup: () => aText('animator:preset/setup'),
    make: (r, l) => {
      const t = pick(r, texts(l));
      const p = pick(r, PRESETS);
      const sets = presetSets(written(t), p.id, +(r() * 2).toFixed(2));
      return textSets('animator:preset', t, sets, async (h) => {
        const rows = await unitRows(h, elementOf(t));
        for (const k of p.keys) assert.ok(rows.includes(k.attr), `${p.id}: ${k.attr} is not a row`);
      });
    },
  },
  {
    // the animator taken away from the header's menu: nothing of it is left
    name: 'animator:remove',
    group: '1779',
    ready: (l) => animated(l).length > 0,
    setup: (r, l) =>
      texts(l).length
        ? { ...textSets('animator:remove/setup', pick(r, texts(l)), [{ attr: 'split', value: '"auto"' }]), check: undefined }
        : aText('animator:remove/setup'),
    make: (r, l) => {
      const t = pick(r, animated(l));
      return textSets('animator:remove', t, removeAnimator(written(t)), (h) => {
        const el = elements(h.after.tree).find((e) => elementOf(e) === elementOf(t))!.el;
        assert.deepEqual(Object.keys(el.attrs).filter(isAnimatorAttr), [], 'some of the animator is left');
        return Promise.resolve();
      });
    },
  },
  // ------------------------------------------------------------------ words typed where they are drawn (#1743)
  {
    // a <Text>'s text, a layer's text node, keyframed words (the keyframe at the playhead), written as the preview's
    // field writes them; any words, quotes, braces and new lines among them
    name: 'text:typed',
    group: '1743',
    ready: (l) => editable(l.tree).length > 0,
    setup: () => aText('text:typed/setup'),
    make: (r, l) => {
      const { at } = pick(r, editable(l.tree));
      const words = pick(r, WORDS);
      const local = at.stops ? +(r() * 2).toFixed(2) : 0;
      const value = at.stops ? sourceOf({ kind: 'keys', stops: keyAt(at.stops, local, words), numeric: false }) : sourceOf({ kind: 'text', text: words });
      const step: Step = at.layer
        ? {
            kind: 'text:typed',
            op: 'write_tsx_nodes',
            where: 'path',
            typed: true,
            input: { layer: at.layer, edit: { edit: 'value', node: at.node, attr: at.attr, value } },
          }
        : { kind: 'text:typed', op: 'set_tsx_attr', where: 'path', typed: true, input: { element: at.node, attr: at.attr, value } };
      step.check = (h) => {
        const now = editable(h.after.tree).find((x) => x.at.node === at.node && x.at.layer === at.layer)?.at;
        assert.ok(now, `${at.node} cannot be edited in place after its words were typed`);
        assert.equal(now.stops ? wordsAt(now.stops, local) : now.text, words, `${at.node} shows other words`);
      };
      return step;
    },
  },
];

/** How note:frame steps ended: frames kept (an engine drew them) or none (no engine here). */
export const FRAMES = { kept: 0, none: 0 };
/** The camera plan at frame n. */
const planAt = (run: Hit['run'], frame: number): Promise<CameraPlan> => run('camera_rig', { composition: 'film', cuts: true, at: frame / 30 });
