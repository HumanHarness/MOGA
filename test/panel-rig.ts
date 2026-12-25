// The timeline panel's real adapters, holder and row reader with the window (nsh), the server and the stage stood in for:
// each request is answered by the test, and every paint between two batches can be looked at.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { after } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { holder, pictures, type PictureEdit } from '../studio/features/held-value.ts';

type Call = { name: string; input: Record<string, unknown>; answer: (v: unknown) => void; refuse: (e: Error) => void };
export const calls: Call[] = [];
let paint = () => {};
/** Looks at every paint from here on. */
export const onPaint = (look: () => void) => void (paint = look);
export const paintNow = () => paint();
let depth = 0;
export const batch = <T>(f: () => T): T => {
  depth++;
  try {
    return f();
  } finally {
    if (!--depth) paint();
  }
};
/** What the computed being worked out has read so far. */
let reading: [() => unknown, unknown][] | undefined;
export const signal = <T>(v: T) => {
  const f = () => (reading?.push([f, v]), v);
  const set = (next: T) => batch(() => void (v = next));
  return Object.assign(f, { set, update: (g: (v: T) => T) => set(g(v)), of: () => f });
};
export const win = { closed: false, run: <T>(f: () => T) => f() };
export const perScope = <T>(make: (w: typeof win) => T) => {
  let made: { v: T } | undefined;
  return () => (made ??= { v: make(win) }).v;
};
/** Worked out anew once something it read has changed. */
export const computed = <T>(work: () => T) => {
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
export const untracked = <T>(f: () => T): T => {
  const outer = reading;
  reading = undefined;
  try {
    return f();
  } finally {
    reading = outer;
  }
};
export const rpc = (name: string, input: Record<string, unknown>) => new Promise((answer, refuse) => calls.push({ name, input, answer, refuse }));
/** The stage sends the load with the write: until then a released tune stays. */
let project = 0;
/** The window opens another project. */
export const switchProject = () => void project++;
export const loads: (() => void)[] = [];
export const loadSent = () => loads.splice(0).forEach((done) => done());
export const stage = pictures({ run: (f) => f(), show: () => {}, release: () => new Promise<void>((done) => void loads.push(done)) });
export const hand = holder();
let reread: () => Promise<unknown> = async () => {};
export const refresh = () => reread();
let edited: (ok: boolean) => void = () => {};
/** Answers the last write of the open TSX. */
export const tsxWritten = (ok: boolean) => edited(ok);

/** What the person was told, and what runs as the views made so far are taken away. */
export const told: string[] = [];
/** The keys bound now (keymap.bind), by name. */
export const keys = new Map<string, () => void>();
export const pressKey = (key: string) => keys.get(key)?.();
export const unmounts: (() => void)[] = [];

export const stubs: Record<string, Record<string, unknown>> = {
  nsh: {
    signal,
    batch,
    untracked,
    cleanup: (f: () => void) => void unmounts.push(f),
    keymap: { bind: (key: string, run: () => void) => (keys.set(key, run), () => void (keys.get(key) === run && keys.delete(key))) },
  },
  'nsh/i18n': { t: (k: string) => k },
  scope: { here: () => win, retainForSave: () => () => {}, bind: <F>(f: F) => f, perScope, scoped: signal, scopedComputed: computed },
  api: {
    rpc,
    rpcAt: (_: string, name: string, input: Record<string, unknown>) => rpc(name, input),
    base: signal(''),
    server: () => '',
    stillInProject: () =>
      (
        (at) => () =>
          at === project
      )(project),
  },
  store: { refresh: () => refresh(), tell: (text: string) => void told.push(text), timelineComposition: () => 'main', playhead: signal(0) },
  'held-stage': {
    held: () => hand,
    picture: (e: PictureEdit) => stage.picture(e),
    removeHeld: () => {},
    heldField: (_key: string, _read: unknown, _show: unknown, _over: unknown, save: (v: unknown) => Promise<boolean>) => {
      let v: unknown = null;
      return { move: (to: unknown) => void (v = to), commit: () => save(v), cancel: () => void (v = null) };
    },
  },
  params: {
    ...Object.fromEntries(['momentOf', 'draft', 'frameOf', 'moveStop', 'params', 'removeStop', 'setStop', 'undraft'].map((k) => [k, () => undefined])),
    easeStops: (name: string, ts: number[]) => rpc('set_param', { name, ts }),
  },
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
export const load = (name: string) => import(new URL(`../studio/features/${name}.ts`, import.meta.url).href);
export const { loadPicked, loadRows, movesClips, rows, keyParams, opened, valuesMoving } = await load('timeline-rows');
export const { aheadOf, cancelMove, dropMove, holdMove, moveDraft } = await load('held-timing');
export const { clipPress } = await load('timeline-clip-press');
export const { dropPicked, holdPicked, keyPicked, keyShift } = await load('held-picked');
export const { keyAdapter, keyDraft } = await load('held-key');
export const { addLayers, holdLayers, layersDrafts } = await load('held-layers');
export const { drafts, putToken } = await load('held-token');
export const { tokenList } = await load('choices');
export const { keyId } = await load('key-pick');
export const { laneCurves } = await load('lane-curves');
export const { holdCurve, letGoCurve } = await load('held-keys');

export const asked = (name: string) => {
  const i = calls.findIndex((c) => c.name === name);
  assert.ok(i >= 0, `${name} was asked for (waiting: ${calls.map((c) => c.name).join(', ')})`);
  return calls.splice(i, 1)[0]!;
};
export const answer = async (name: string, v: unknown) => {
  asked(name).answer(v);
  await turn();
};
export const refuse = async (name: string) => {
  asked(name).refuse(new Error('refused'));
  await turn();
};
export const rowsAt = (start: number) => ({
  layout: 'layers',
  fps: 30,
  duration: 10,
  version: 'v' + start,
  rows: [{ id: 'card', layer: {}, clips: [{ element: 'card', start, end: start + 1 }] }],
});
export const paramsAt = (start: number, t = 0, v = 1) => ({
  element: 'card',
  start,
  fps: 30,
  params: [{ name: 'x', prop: 'x', value: v, stops: [{ t, v }] }],
});
/** The composition open with the card's row open, as `start` and its keyframe at `t` have it. */
export async function open(start: number, t = 0, v = 1) {
  paint = () => {};
  calls.length = 0;
  opened.set({ card: 'all' });
  reread = () => loadRows('main', () => true);
  const read = refresh();
  await answer('timeline_rows', rowsAt(start));
  await answer('element_params', paramsAt(start, t, v));
  await read;
}
/** Every distinct value `read` had at a paint from here on. */
export function watch<T>(read: () => T): T[] {
  const seen: T[] = [];
  paint = () => {
    const v = read();
    if (seen.at(-1) !== v) seen.push(v);
  };
  paint();
  return seen;
}
export const near = (n: number) => Math.round(n * 1000) / 1000;
