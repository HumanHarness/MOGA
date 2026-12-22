// What a panel shows as a held edit hands over to what was written: at no moment the old value, nor the edit drawn over
// rows that have it already. The real adapters, holder and row reader run here; the window (nsh), the server and the stage
// are stood in for, and every paint between two batches is looked at.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { after, mock, test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { holder, pictures, type PictureEdit } from '../studio/features/held-value.ts';
import { handDraft } from '../studio/features/hand-draft.ts';
import { latestRead } from '../studio/features/latest-read.ts';
import { eventQueue } from '../studio/features/panel-events.ts';
import { answeredDraft } from '../studio/features/param-draft.ts';
import { sharedNow, type Shared } from '../studio/features/tsx-layers.ts';

type Call = { name: string; input: Record<string, unknown>; answer: (v: unknown) => void; refuse: (e: Error) => void };
const calls: Call[] = [];
let paint = () => {};
let depth = 0;
const batch = <T>(f: () => T): T => {
  depth++;
  try {
    return f();
  } finally {
    if (!--depth) paint();
  }
};
/** What the computed being worked out has read so far. */
let reading: [() => unknown, unknown][] | undefined;
const signal = <T>(v: T) => {
  const f = () => (reading?.push([f, v]), v);
  const set = (next: T) => batch(() => void (v = next));
  return Object.assign(f, { set, update: (g: (v: T) => T) => set(g(v)), of: () => f });
};
const win = { closed: false, run: <T>(f: () => T) => f() };
const perScope = <T>(make: (w: typeof win) => T) => {
  let made: { v: T } | undefined;
  return () => (made ??= { v: make(win) }).v;
};
/** Worked out anew once something it read has changed. */
const computed = <T>(work: () => T) => {
  let made: { v: T; from: [() => unknown, unknown][] } | undefined;
  const f = (): T => {
    const outer = reading;
    reading = undefined;
    try {
      if (!made || made.from.some(([read, was]) => read() !== was)) {
        const from: [() => unknown, unknown][] = (reading = []);
        made = { v: work(), from };
      }
    } finally {
      reading = outer;
    }
    outer?.push([f, made.v]);
    return made.v;
  };
  return f;
};
const untracked = <T>(f: () => T): T => {
  const outer = reading;
  reading = undefined;
  try {
    return f();
  } finally {
    reading = outer;
  }
};
const rpc = (name: string, input: Record<string, unknown>) => new Promise((answer, refuse) => calls.push({ name, input, answer, refuse }));
/** The stage sends the load with the write: until then a released tune stays. */
const loads: (() => void)[] = [];
const loadSent = () => loads.splice(0).forEach((done) => done());
const stage = pictures({ run: (f) => f(), show: () => {}, release: () => new Promise<void>((done) => void loads.push(done)) });
const hand = holder();
let refresh: () => Promise<unknown> = async () => {};
let edited: (ok: boolean) => void = () => {};

const stubs: Record<string, Record<string, unknown>> = {
  nsh: { signal, batch, untracked },
  'nsh/i18n': { t: (k: string) => k },
  scope: { here: () => win, perScope, scoped: signal, scopedComputed: computed },
  api: { rpc, base: () => '', server: () => '', stillInProject: () => () => true },
  store: { refresh: () => refresh(), tell: () => {}, timelineComposition: () => 'main', playhead: signal(0) },
  'held-stage': { held: () => hand, picture: (e: PictureEdit) => stage.picture(e) },
  'timeline-edge-follow': { edgePreview: () => ({ draw() {}, end() {} }) },
  'error-words': { errorWords: String },
  'tsx-open': { editTsx: () => new Promise((done) => (edited = done)) },
  'tsx-sample': { tsxParamAt: () => undefined },
};
Object.assign(globalThis, { panelStubs: stubs });
const hooks = registerHooks({
  resolve(name, context, next) {
    const id = name.replace(/^\.\.?\//, '');
    if (context.parentURL?.includes('/studio/') && Object.hasOwn(stubs, id)) {
      const src = Object.keys(stubs[id]!).map((k) => `export const ${k} = globalThis.panelStubs[${JSON.stringify(id)}][${JSON.stringify(k)}];`);
      return { url: 'data:text/javascript,' + encodeURIComponent(src.join('\n')), shortCircuit: true };
    }
    if (name.startsWith('.') && context.parentURL?.includes('/studio/')) {
      const url = new URL(name + '.ts', context.parentURL);
      if (fs.existsSync(fileURLToPath(url))) return next(url.href, context);
    }
    return next(name, context);
  },
});
after(() => hooks.deregister());

// by a path worked out here: these are typed with the window's own project (studio/tsconfig.json), not the tests'
const load = (name: string) => import(new URL(`../studio/features/${name}.ts`, import.meta.url).href);
const { loadRows, rows, keyParams, opened } = await load('timeline-rows');
const { cancelMove, dropMove, holdMove, moveDraft } = await load('held-timing');
const { dropPicked, holdPicked, keyPicked, keyShift } = await load('held-picked');
const { keyAdapter, keyDraft } = await load('held-key');
const { addLayers, holdLayers, layersDrafts } = await load('held-layers');
const { drafts, putToken } = await load('held-token');
const { tokenList } = await load('choices');
const { keyId } = await load('key-pick');

const asked = (name: string) => {
  const i = calls.findIndex((c) => c.name === name);
  assert.ok(i >= 0, `${name} was asked for (waiting: ${calls.map((c) => c.name).join(', ')})`);
  return calls.splice(i, 1)[0]!;
};
const answer = async (name: string, v: unknown) => {
  asked(name).answer(v);
  await turn();
};
const refuse = async (name: string) => {
  asked(name).refuse(new Error('refused'));
  await turn();
};
const rowsAt = (start: number) => ({
  layout: 'layers',
  fps: 30,
  duration: 10,
  version: 'v' + start,
  rows: [{ id: 'card', layer: {}, clips: [{ element: 'card', start, end: start + 1 }] }],
});
const paramsAt = (start: number, t = 0, v = 1) => ({
  element: 'card',
  start,
  fps: 30,
  params: [{ name: 'x', prop: 'x', value: v, stops: [{ t, v }] }],
});
/** The composition open with the card's row open, as `start` and its keyframe at `t` have it. */
async function open(start: number, t = 0, v = 1) {
  paint = () => {};
  calls.length = 0;
  opened.set({ card: 'all' });
  refresh = () => loadRows('main', () => true);
  const read = refresh();
  await answer('timeline_rows', rowsAt(start));
  await answer('element_params', paramsAt(start, t, v));
  await read;
}
/** Every distinct value `read` had at a paint from here on. */
function watch<T>(read: () => T): T[] {
  const seen: T[] = [];
  paint = () => {
    const v = read();
    if (seen.at(-1) !== v) seen.push(v);
  };
  paint();
  return seen;
}
const near = (n: number) => Math.round(n * 1000) / 1000;

const clipAt = () => near(rows()!.rows[0]!.clips[0]!.start + (moveDraft()?.by ?? 0));
const drag = { composition: 'main', element: 'card', start: 1, fps: 30, version: 'v1', tracks: false };

test('a clip let go stays where it was dropped, its keyframes with it, as the rows read the move back', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const clip = watch(() => `${clipAt()} ${near(keyParams().card!.start + (moveDraft()?.by ?? 0))}`);
  const done = dropMove(drag);
  await answer('move_elements', {});
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  loadSent();
  await done;
  assert.deepEqual(clip, ['3 3']);
  assert.equal(moveDraft(), null);
});

test('a read of the rows overtaken by another does not let the clip go back before the newer one is in', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const clip = watch(clipAt);
  const done = dropMove(drag);
  await answer('move_elements', {});
  // the change heard from the server reads them again while the drop's own read is on its way
  void refresh();
  loadSent();
  await answer('timeline_rows', rowsAt(3));
  await turn();
  assert.notEqual(moveDraft(), null);
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  await done;
  assert.deepEqual(clip, [3]);
});

/** Where the clip and its keyframes are drawn. */
const clipAndKeys = () => `${clipAt()} ${near(keyParams().card!.start + (moveDraft()?.by ?? 0))}`;

test('rows that have the move before its write is answered show it once, with its keyframes', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const seen = watch(clipAndKeys);
  const done = dropMove(drag);
  // another's change is heard first: these rows do not have the move, so it stays drawn over them
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'other' });
  await answer('element_params', paramsAt(1));
  assert.notEqual(moveDraft(), null);
  // then the move itself, heard before its answer
  void refresh();
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  assert.equal(moveDraft(), null);
  await answer('move_elements', {});
  loadSent();
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  await done;
  assert.deepEqual(seen, ['3 3']);
});

// the panel says more of a move than how far: put back, it still does (timeline-panel.tsx)
const stay = { by: 0, track: null, dy: 0, insert: false, overwrite: true, ripple: false };
for (const ok of [true, false])
  test(`a clip taken again and put back ends its first move's drawing when that write is ${ok ? 'answered' : 'refused'}`, async () => {
    await open(1);
    holdMove(drag, { by: 2, track: null, dy: 0 });
    void dropMove(drag);
    holdMove(drag, { by: 1, track: null, dy: 0 });
    holdMove(drag, stay);
    void dropMove(drag);
    // put back writes nothing: the first move is still on its way
    assert.equal(clipAndKeys(), '3 3');
    if (ok) {
      await answer('move_elements', {});
      await answer('timeline_rows', rowsAt(3));
    } else await refuse('move_elements');
    loadSent();
    await turn();
    assert.equal(moveDraft(), null);
    assert.equal(clipAndKeys(), ok ? '3 3' : '1 1');
  });

/** The card with no duration written, as a shape just drawn is: its row runs to the film's end wherever it starts. */
const openEnded = (start: number) => {
  const r = rowsAt(start);
  r.rows[0]!.clips[0]!.end = r.duration;
  return r;
};
for (const order of ['answer first', 'rows first', 'values refused'])
  test(`a clip with no duration keeps its keyframes with it as its move lands (${order})`, async () => {
    await open(1);
    rows.set(openEnded(1));
    holdMove(drag, { by: 2, track: null, dy: 0, insert: false, overwrite: false, ripple: false });
    const seen = watch(clipAndKeys);
    const done = dropMove(drag);
    if (order === 'rows first') {
      void refresh();
      await answer('timeline_rows', openEnded(3));
    }
    await answer('move_elements', {});
    await answer('timeline_rows', openEnded(3));
    // a number typed before the values are read goes on the keyframe under the playhead
    const a = keyAdapter('main', 'card', 'x', () => 4);
    hand.hold(a as never, 9);
    void hand.commit(a.key);
    assert.equal(asked('set_param').input.t, 1);
    if (order === 'values refused') await refuse('element_params');
    assert.deepEqual(seen, ['3 3']);
    while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(3));
    loadSent();
    await done;
    assert.deepEqual(seen, ['3 3']);
  });

test('what a moved group holds takes its keyframes along, though it has no duration; what another trims does not', async () => {
  await open(1);
  const group = (at: number, version: string) => ({
    ...rowsAt(1),
    version,
    rows: ['box', 'box/in', 'box/in/deep', 'far'].map((id) => ({
      id,
      layer: id === 'far' ? {} : { group: id.split('/').slice(0, -1).join('/') || undefined },
      clips: [{ element: id, start: at, end: 10 }],
    })),
  });
  rows.set(group(1, 'v1'));
  keyParams.set(Object.fromEntries(['box', 'box/in', 'box/in/deep', 'far'].map((id) => [id, paramsAt(1)])));
  holdMove({ ...drag, element: 'box' }, { by: 2, track: null, dy: 0 });
  void dropMove({ ...drag, element: 'box' });
  void refresh();
  await answer('timeline_rows', group(3, 'v3'));
  assert.deepEqual(
    ['box', 'box/in', 'box/in/deep', 'far'].map((id) => keyParams()[id]!.start),
    [3, 3, 3, 1],
  );
  await refuse('move_elements');
  // the move is over: what others do with an open end again leaves the keyframes on the clock
  void refresh();
  await answer('timeline_rows', group(4, 'v4'));
  assert.equal(keyParams().box!.start, 3);
});

test('a clip put on another track shows its keyframes there at once', async () => {
  await open(1);
  const tracks = (on: string, start: number) => ({
    ...rowsAt(1),
    layout: 'tracks',
    version: on + start,
    rows: ['v2', 'v1'].map((id) => ({
      id,
      clips: id === on ? [{ element: `${id}/card`, start, end: start + 1, nodes: [{ id: `${id}/card/in`, tag: 'Rect', keyed: true }] }] : [],
    })),
  });
  rows.set(tracks('v1', 1));
  // it was on that track before, somewhere else
  keyParams.set({ 'v1/card': paramsAt(1), 'v1/card/in': paramsAt(1), 'v2/card': paramsAt(7) });
  const d = { ...drag, element: 'v1/card', tracks: true };
  holdMove(d, { by: 2, track: 'v2', dy: -24, insert: false, overwrite: false, ripple: false });
  void dropMove(d);
  await answer('move_elements', {});
  loadSent();
  await answer('timeline_rows', tracks('v2', 3));
  assert.equal(moveDraft(), null);
  assert.deepEqual([keyParams()['v2/card']?.start, keyParams()['v2/card/in']?.start], [3, 3]);
});

type Windows = Record<string, [start: number, end: number]>;
/** Two tracks with these clips on them. */
const lanes = (clips: Windows, version: string) => ({
  layout: 'tracks',
  fps: 30,
  duration: 10,
  version,
  rows: ['v2', 'v1'].map((id) => ({
    id,
    clips: Object.entries(clips)
      .filter(([c]) => c.startsWith(id + '/'))
      .map(([element, [start, end]]) => ({ element, start, end })),
  })),
});
const titleAt = (start: number) => ({ ...paramsAt(start), element: 'v1/title' });
const onto = (by: number, how: { insert?: boolean; overwrite?: boolean; ripple?: boolean }) => ({
  by,
  track: 'v1',
  dy: 24,
  insert: false,
  overwrite: false,
  ripple: false,
  ...how,
});
const landings: { name: string; before: Windows; after: Windows; to: ReturnType<typeof onto>; title: number; t: number }[] = [
  {
    name: 'an insert that brings it forward and cuts it',
    before: { 'v2/card': [0, 1], 'v1/title': [4, 8] },
    after: { 'v1/title': [3, 5], 'v1/card': [5, 6], 'v1/title-2': [6, 8] },
    to: onto(6, { insert: true, ripple: true }),
    title: 3,
    t: 3,
  },
  {
    name: 'an insert that pushes it, with no duration',
    before: { 'v2/card': [0, 1], 'v1/title': [2, 10] },
    after: { 'v1/card': [2, 3], 'v1/title': [3, 10] },
    to: onto(2, { insert: true }),
    title: 3,
    t: 3,
  },
  {
    name: 'an overwrite that brings it forward and takes its head',
    before: { 'v2/card': [0, 1], 'v1/title': [4, 8] },
    after: { 'v1/card': [2.5, 3.5], 'v1/title': [3.5, 7] },
    to: onto(3.5, { overwrite: true, ripple: true }),
    title: 3.5,
    t: 2.5,
  },
  {
    name: 'an insert that pushes it whole',
    before: { 'v2/card': [0, 1], 'v1/title': [2, 5] },
    after: { 'v1/card': [2, 3], 'v1/title': [3, 6] },
    to: onto(2, { insert: true }),
    title: 3,
    t: 3,
  },
];
const onTracks = { composition: 'main', element: 'v2/card', start: 0, fps: 30, version: 'a', tracks: true };
/** The two tracks with the title picked on its open track, its keyframes read. */
async function openLanes(before: Windows) {
  await open(1);
  opened.set({ v1: 'all' });
  keyParams.set({});
  void loadRows('main', () => true, undefined, { layer: 'v1/title' });
  await answer('timeline_rows', lanes(before, 'a'));
  await answer('element_params', titleAt(before['v1/title']![0]));
}
/** The time a value of the title typed at 6 s is written at. */
const typedAt = async () => {
  const a = keyAdapter('main', 'v1/title', 'x', () => 6);
  hand.hold(a as never, 9);
  void hand.commit(a.key);
  const sent = asked('set_param');
  // refused, so nothing of it is left for the next test
  sent.refuse(new Error('enough'));
  await turn();
  return sent.input.t;
};
for (const c of landings)
  for (const order of ['answer first', 'rows first'])
    test(`the keyframes of a clip another's landing changes are never drawn or written at a time it has not: ${c.name} (${order})`, async () => {
      await openLanes(c.before);
      holdMove(onTracks, c.to);
      void dropMove(onTracks);
      const seen = watch(() => {
        const row = rows()!.rows.flatMap((r: { clips: { element: string; start: number }[] }) => r.clips);
        return `${row.find((x: { element: string }) => x.element === 'v1/title')!.start} ${keyParams()['v1/title']!.start}`;
      });
      if (order === 'rows first') void refresh();
      else await answer('move_elements', {});
      await answer('timeline_rows', lanes(c.after, 'b'));
      // the rows wait for the values, the clip drawn where it was let go
      assert.equal(moveDraft()?.by, c.to.by);
      await answer('element_params', titleAt(c.title));
      assert.equal(moveDraft(), null);
      assert.deepEqual(seen, [`${c.before['v1/title'][0]} ${c.before['v1/title'][0]}`, `${c.after['v1/title'][0]} ${c.title}`]);
      assert.equal(await typedAt(), c.t);
      if (order === 'rows first') await answer('move_elements', {});
      loadSent();
    });

for (const c of landings)
  for (const how of ['more than two seconds late', 'refused'])
    test(`a value set before a changed clip's values are read is never written at a time it has not: ${c.name} (values ${how})`, async () => {
      await openLanes(c.before);
      const id = keyId({ element: 'v1/title', name: 'x', frame: 0 });
      const own = keyId({ element: 'v1/card', name: 'x', frame: 0 });
      keyPicked.set(new Set([id, own]));
      keyParams.set({ ...keyParams(), 'v2/card': { ...paramsAt(0), element: 'v2/card' } });
      mock.timers.enable({ apis: ['setTimeout', 'Date'] });
      try {
        holdMove(onTracks, c.to);
        void dropMove(onTracks);
        await answer('move_elements', {});
        await answer('timeline_rows', lanes(c.after, 'b'));
        const late = asked('element_params');
        if (how === 'refused') late.refuse(new Error('refused'));
        else mock.timers.tick(2000);
        await turn();
        assert.equal(rows()!.version, 'b');
        assert.equal(moveDraft(), null);
        // the moved clip's keyframes went with it, the title's are not known
        assert.deepEqual([keyParams()['v1/card']?.start, keyParams()['v1/title']], [c.after['v1/card'][0], undefined]);
        // nothing takes its picked keyframes to where they were
        assert.deepEqual([...keyPicked()], [own]);
        calls.length = 0;

        const type = () => {
          const a = keyAdapter('main', 'v1/title', 'x', () => 6);
          hand.hold(a as never, 9);
          return hand.commit(a.key);
        };
        // its values cannot be read: not written
        void type();
        await turn();
        assert.deepEqual(
          calls.map((x) => x.name),
          ['element_params'],
        );
        await refuse('element_params');
        assert.deepEqual(calls, []);
        assert.equal(keyDraft()['v1/title:x'], undefined);
        // read first, then written at the time they give
        void type();
        await turn();
        await answer('element_params', titleAt(c.title));
        const sent = asked('set_param');
        assert.equal(sent.input.t, c.t);
        sent.refuse(new Error('enough'));
        await turn();

        // the values come late, or with the next read
        if (how === 'refused') {
          void refresh();
          await answer('timeline_rows', lanes(c.after, 'c'));
          await answer('element_params', titleAt(c.title));
        } else {
          late.answer(titleAt(c.title));
          await turn();
        }
        assert.equal(keyParams()['v1/title']?.start, c.title);
        assert.equal(await typedAt(), c.t);
      } finally {
        mock.timers.reset();
        keyPicked.set(new Set());
        loadSent();
      }
    });

test('a landing shown without its values leaves none read before it, and asks again for what the open rows lack', async () => {
  const c = landings[1]!;
  await openLanes(c.before);
  holdMove(onTracks, c.to);
  void dropMove(onTracks);
  await answer('move_elements', {});
  await answer('timeline_rows', lanes(c.after, 'b'));
  const title = asked('element_params');
  // another element's values, read meanwhile, before the rows they belong with
  opened.set({ v1: 'all', v2: 'all' });
  keyParams.set({ ...keyParams(), 'v1/other': { ...paramsAt(1), element: 'v1/other' } });
  title.refuse(new Error('refused'));
  await turn();
  assert.equal(keyParams()['v1/other'], undefined);
  // what the open rows show and lack is asked for again
  await answer('element_params', titleAt(c.title));
  assert.equal(keyParams()['v1/title']?.start, c.title);
  assert.equal(await typedAt(), c.t);
  loadSent();
});

test('a value set while a move that may change its clip is not answered yet waits for it, then for the times it left', async () => {
  const c = landings[2]!;
  await openLanes(c.before);
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    holdMove(onTracks, c.to);
    void dropMove(onTracks);
    // read before the server has made the move, and shown without the values
    void refresh();
    await answer('timeline_rows', lanes(c.before, 'a'));
    mock.timers.tick(2000);
    await turn();
    calls.splice(
      calls.findIndex((x) => x.name === 'element_params'),
      1,
    );
    assert.equal(keyParams()['v1/title'], undefined);
    const a = keyAdapter('main', 'v1/title', 'x', () => 6);
    hand.hold(a as never, 9);
    void hand.commit(a.key);
    await turn();
    assert.deepEqual(
      calls.map((x) => x.name),
      ['move_elements'],
    );
    await answer('move_elements', {});
    await answer('timeline_rows', lanes(c.after, 'b'));
    await answer('element_params', titleAt(c.title));
    await turn();
    const sent = asked('set_param');
    assert.equal(sent.input.t, c.t);
    sent.refuse(new Error('enough'));
    await turn();
  } finally {
    mock.timers.reset();
    loadSent();
  }
});

test('a value of a keyframe that is no longer there is not written', async () => {
  await open(0);
  const a = keyAdapter('main', 'card', 'x', () => undefined);
  hand.hold(a as never, 9);
  void hand.commit(a.key);
  await turn();
  assert.deepEqual(calls, []);
  assert.deepEqual(keyDraft(), {});
  loadSent();
});

test('a landing whose values cannot be read shows its rows all the same', async () => {
  const c = landings[1]!;
  await openLanes(c.before);
  holdMove(onTracks, c.to);
  void dropMove(onTracks);
  await answer('move_elements', {});
  await answer('timeline_rows', lanes(c.after, 'b'));
  await refuse('element_params');
  assert.equal(moveDraft(), null);
  assert.equal(rows()!.version, 'b');
  loadSent();
});

test('a landing waits for its values only so long, whether they never come or newer reads keep coming, and takes them late', async () => {
  const c = landings[1]!;
  await openLanes(c.before);
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    holdMove(onTracks, c.to);
    void dropMove(onTracks);
    await answer('move_elements', {});
    await answer('timeline_rows', lanes(c.after, 'b'));
    for (let i = 0; i < 3; i++) {
      mock.timers.tick(500);
      void refresh();
      await answer('timeline_rows', lanes(c.after, 'b' + i));
      assert.equal(moveDraft()?.by, 2);
    }
    mock.timers.tick(500);
    await turn();
    assert.equal(moveDraft(), null);
    assert.equal(rows()!.version, 'b2');
    // the last read's values, after all
    calls.splice(0, calls.length - 1);
    await answer('element_params', titleAt(3));
    assert.equal(await typedAt(), 3);
  } finally {
    mock.timers.reset();
    loadSent();
  }
});

const other = (id: string) => ({ id, layer: {}, clips: [{ element: id, start: 0, end: 5 }] });
test('a row added above by another leaves a released clip where it was dropped', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  void dropMove(drag);
  const at = () => near(rows()!.rows.find((r: { id: string }) => r.id === 'card').clips[0].start + (moveDraft()?.by ?? 0));
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'other', rows: [other('new'), ...rowsAt(1).rows] });
  assert.equal(at(), 3);
  await answer('move_elements', {});
  loadSent();
  await answer('timeline_rows', { ...rowsAt(3), rows: [other('new'), ...rowsAt(3).rows] });
  assert.equal(at(), 3);
  assert.equal(moveDraft(), null);
});

test('a layer put in another row ends with rows that have it past that row, not with one added above', async () => {
  await open(1);
  const card = rowsAt(1).rows[0]!;
  rows.set({ ...rowsAt(1), rows: [card, other('low')] });
  holdMove(drag, { by: 0, track: 'low', dy: 24 });
  void dropMove(drag);
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'other', rows: [other('new'), card, other('low')] });
  assert.equal(moveDraft()?.dy, 24);
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'moved', rows: [other('new'), other('low'), card] });
  assert.equal(moveDraft(), null);
  await answer('move_elements', {});
  loadSent();
  await answer('timeline_rows', { ...rowsAt(1), version: 'moved', rows: [other('new'), other('low'), card] });
});

test("another's moves show as they are read, keyframes with them, however often and whatever becomes of the values", async () => {
  await open(1);
  for (let start = 2; start <= 6; start++) {
    void refresh();
    await answer('timeline_rows', rowsAt(start));
    assert.equal(clipAndKeys(), `${start} ${start}`);
    // the values are asked for each time: one read fails, the others are never answered
    if (start === 3) await refuse('element_params');
    assert.equal(clipAndKeys(), `${start} ${start}`);
  }
});

test("a move of one's own lands though its keyframes' values are never answered, with others' changes coming in", async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const seen = watch(clipAndKeys);
  const done = dropMove(drag);
  await answer('move_elements', {});
  await answer('timeline_rows', rowsAt(3));
  for (let i = 0; i < 5; i++) {
    void refresh();
    await answer('timeline_rows', rowsAt(3));
    assert.equal(moveDraft(), null);
  }
  loadSent();
  void done;
  assert.deepEqual(seen, ['3 3']);
});

test('keyframes read ahead of their rows, or of a clip whose rows start elsewhere, are not moved twice', async () => {
  await open(1);
  keyParams.set({ card: paramsAt(3) });
  void refresh();
  await answer('timeline_rows', rowsAt(3));
  assert.equal(keyParams().card!.start, 3);
  // a group with no time of its own: its row starts with what it holds, its values at 0
  await open(1);
  keyParams.set({ card: paramsAt(0) });
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'other' });
  assert.equal(rows()!.version, 'other');
  assert.equal(keyParams().card!.start, 0);
});

test('a head trimmed by another leaves the keyframes where they are on the clock', async () => {
  await open(1);
  void refresh();
  const trimmed = rowsAt(1.5);
  trimmed.rows[0]!.clips[0]!.end = 2;
  await answer('timeline_rows', trimmed);
  assert.equal(keyParams().card!.start, 1);
});

for (const answered of [false, true])
  test(`a clip taken again and let go with Escape is drawn moved once (${answered ? 'write answered, rows not read' : 'rows read, write not answered'})`, async () => {
    await open(1);
    holdMove(drag, { by: 2, track: null, dy: 0 });
    void dropMove(drag);
    if (answered) await answer('move_elements', {});
    else {
      void refresh();
      await answer('timeline_rows', rowsAt(3));
    }
    holdMove(drag, { by: 1, track: null, dy: 0 });
    cancelMove(drag);
    assert.equal(clipAndKeys(), '3 3');
    if (!answered) await answer('move_elements', {});
    loadSent();
    await turn();
    // each of the two settles with a read of its own
    while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(3));
    assert.equal(clipAndKeys(), '3 3');
    assert.equal(moveDraft(), null);
  });

test('a written move undone before the rows are read again ends with them, though they have the clip where it was', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const seen = watch(clipAndKeys);
  const done = dropMove(drag);
  await answer('move_elements', {});
  await answer('timeline_rows', { ...rowsAt(1), version: 'undone' });
  await answer('element_params', paramsAt(1));
  assert.deepEqual(seen, ['3 3', '1 1']);
  loadSent();
  await done;
});

test('a clip taken again as its last move lands keeps the new drag, though it is as far', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const done = dropMove(drag);
  await answer('move_elements', {});
  const again = { ...drag, version: 'v3' };
  holdMove(again, { by: 2, track: null, dy: 0 });
  const held = watch(() => moveDraft()?.by ?? 0);
  loadSent();
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  await done;
  // the first move is in the rows, the second still under the hand
  assert.equal(rows()!.rows[0]!.clips[0]!.start, 3);
  assert.deepEqual(held, [2]);
  cancelMove(again);
  loadSent();
  await turn();
  assert.equal(clipAndKeys(), '3 3');
});

test('keyframes let go stay where they were dropped, picked, until the values with them are read', async () => {
  await open(0, 1);
  const picked = new Set([keyId({ element: 'card', name: 'x', frame: 30 })]);
  keyPicked.set(picked);
  const d = { composition: 'main', picked, fps: 30, version: 'v0' };
  holdPicked(d, 15);
  const shown = () => {
    const t = keyParams().card!.params[0]!.stops![0]!.t;
    const on = keyPicked().has(keyId({ element: 'card', name: 'x', frame: Math.round(t * 30) }));
    return `${near(on ? t + keyShift() / 30 : t)} ${on}`;
  };
  const seen = watch(shown);
  const done = dropPicked(d);
  await answer('move_keyframes', {});
  await answer('timeline_rows', rowsAt(0));
  await answer('element_params', paramsAt(0, 1.5));
  loadSent();
  await done;
  assert.deepEqual(seen, ['1.5 true']);
  assert.equal(keyShift(), 0);
});

test("a keyframe row's number stays as it was set until the row has read it back, though the stage loads first", async () => {
  await open(0, 0, 1);
  const a = keyAdapter('main', 'card', 'x', () => 0);
  hand.hold(a as never, 9);
  const seen = watch(() => keyDraft()['card:x'] ?? keyParams().card!.params[0]!.value);
  const done = hand.commit(a.key);
  await answer('set_param', {});
  loadSent();
  await turn();
  await answer('timeline_rows', rowsAt(0));
  await answer('element_params', paramsAt(0, 0, 9));
  await done;
  assert.deepEqual(seen, [9]);
  assert.deepEqual(keyDraft(), {});
});

test('an amount dragged onto several layers is not added again once the file has it', async () => {
  let s: Shared = { attr: 'x', values: ['a', 'b'].map((layer) => ({ layer, n: 100 })), same: true };
  holdLayers(() => s, 20);
  const seen = watch(() => sharedNow(s, layersDrafts().x));
  const done = addLayers(() => s, 20);
  // the write's answer brings the tree, and the stage loads it after
  s = { ...s, values: s.values.map((v) => ({ ...v, n: 120 })) };
  paint();
  edited(true);
  await turn();
  loadSent();
  await done;
  assert.deepEqual(seen, [120]);
  assert.deepEqual(layersDrafts(), {});
});

test('a token let go keeps its value until the list has read it back', async () => {
  paint = () => {};
  calls.length = 0;
  const token = (value: number) => ({ ref: '{gap}', value, type: 'number' });
  tokenList();
  await answer('list_tokens', [token(4)]);
  const t = tokenList()![0]!;
  const seen = watch(() => drafts()['{gap}']?.value ?? tokenList()![0]!.value);
  const done = putToken(t, { value: 8 });
  await answer('put_token', {});
  loadSent();
  await turn();
  await answer('list_tokens', [token(8)]);
  await done;
  assert.deepEqual(seen, [4, 8]);
});

test('the answer to a change that set no value leaves what is held on it since', () => {
  const held = { x: 7, y: 1 };
  assert.equal(answeredDraft(held, 'x', undefined), held);
  assert.equal(answeredDraft(held, 'x', 5), held);
  assert.deepEqual(answeredDraft(held, 'x', 7), { y: 1 });
});

test("an extension's slider stays where it was let go until the panel has answered it", async () => {
  let at: number | null = null;
  let value = 0;
  const answers: (() => void)[] = [];
  const q = eventQueue((e) => new Promise<void>((done) => answers.push(() => ((value = e.kind === 'input' ? e.value! : value), done()))));
  const slider = handDraft<number>((v) => (at = v));
  const slide = (v: number) => void q.push({ kind: 'input', control: 's', first: slider.move(v), value: v, ms: v });
  slide(1);
  await turn();
  slide(5);
  slide(9);
  slider.release(q.push({ kind: 'end', control: 's' }));
  for (let sent = 0; sent < 3; sent++) {
    assert.equal(at ?? value, 9);
    answers.shift()!();
    await turn();
  }
  assert.deepEqual([at, value], [null, 9]);
  // held again before the answer: the newer hold keeps its place
  slide(2);
  slider.release(q.push({ kind: 'end', control: 's' }));
  slide(3);
  await turn();
  answers.shift()!();
  await turn();
  answers.shift()!();
  await turn();
  assert.equal(at, 3);
  q.stop();
});

test('a read overtaken by another is done when the newest is', async () => {
  const order = latestRead();
  const ends: (() => void)[] = [];
  const read = () => order.read(() => new Promise<void>((done) => ends.push(done)));
  let done = false;
  void read().then(() => (done = true));
  const second = read();
  ends[0]!();
  await turn();
  assert.equal(done, false);
  ends[1]!();
  await second;
  await turn();
  assert.equal(done, true);
});
