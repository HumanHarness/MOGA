// What a panel shows as a held edit hands over to what was written: at no moment the old value, nor the edit drawn over
// rows that have it already. The real adapters, holder and row reader run here; the window (nsh), the server and the stage
// are stood in for, and every paint between two batches is looked at.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { after, test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { holder, pictures, type PictureEdit } from '../studio/features/held-value.ts';
import { handDraft } from '../studio/features/hand-draft.ts';
import { latestRead } from '../studio/features/latest-read.ts';
import { eventQueue } from '../studio/features/panel-events.ts';
import { answeredDraft } from '../studio/features/param-draft.ts';
import { sharedNow, type Shared } from '../studio/features/tsx-layers.ts';

type Call = { name: string; input: Record<string, unknown>; answer: (v: unknown) => void };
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
const signal = <T>(v: T) => {
  const f = () => v;
  const set = (next: T) => batch(() => void (v = next));
  return Object.assign(f, { set, update: (g: (v: T) => T) => set(g(v)), of: () => f });
};
const win = { closed: false, run: <T>(f: () => T) => f() };
const perScope = <T>(make: (w: typeof win) => T) => {
  let made: { v: T } | undefined;
  return () => (made ??= { v: make(win) }).v;
};
const rpc = (name: string, input: Record<string, unknown>) => new Promise((answer) => calls.push({ name, input, answer }));
/** The stage sends the load with the write: until then a released tune stays. */
let loadSent = () => {};
const stage = pictures({ run: (f) => f(), show: () => {}, release: () => new Promise<void>((done) => (loadSent = done)) });
const hand = holder();
let refresh: () => Promise<unknown> = async () => {};
let edited: (ok: boolean) => void = () => {};

const stubs: Record<string, Record<string, unknown>> = {
  nsh: { signal, batch, untracked: <T>(f: () => T) => f() },
  'nsh/i18n': { t: (k: string) => k },
  scope: { here: () => win, retainForSave: () => () => {}, perScope, scoped: signal, scopedComputed: (f: () => unknown) => perScope(f) },
  api: {
    rpc,
    rpcAt: (_: string, name: string, input: Record<string, unknown>) => rpc(name, input),
    base: signal(''),
    server: () => '',
    stillInProject: () => () => true,
  },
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
const { dropMove, holdMove, moveDraft } = await load('held-timing');
const { dropPicked, holdPicked, keyPicked, keyShift } = await load('held-picked');
const { keyAdapter, keyDraft } = await load('held-key');
const { addLayers, holdLayers, layersDrafts } = await load('held-layers');
const { drafts, putToken } = await load('held-token');
const { tokenList } = await load('choices');
const { keyId } = await load('key-pick');

const answer = async (name: string, v: unknown) => {
  const i = calls.findIndex((c) => c.name === name);
  assert.ok(i >= 0, `${name} was asked for (waiting: ${calls.map((c) => c.name).join(', ')})`);
  calls.splice(i, 1)[0]!.answer(v);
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
