import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { stageTune } from '../studio/features/stage-tune.ts';

// Run both Studio modules in one window. Supply the imported host bindings below and drive just the page effect.
// The tab is in front before read_tsx returns, so tsxOpen stays empty throughout.
function studio(name: string) {
  const file = new URL('../studio/features/' + name + '.ts', import.meta.url);
  return stripTypeScriptTypes(readFileSync(file, 'utf8'))
    .replace(/^import\s+[^;]+;/gm, '')
    .replace(/^export /gm, '');
}
const source = studio('stage-page') + '\n' + studio('preview-stage');
function scoped<T>(value: T) {
  return Object.assign(() => value, {
    set: (next: T) => {
      value = next;
    },
  });
}
function windowStage(native = false) {
  const address = scoped('one');
  const base = Object.assign(address, { of: () => address });
  const activeTab = scoped({ kind: 'ordinary', name: 'poster' });
  const previewRevision = scoped(0);
  const tasks: (() => void)[] = [];
  const requests: { url: string; finish: (body: string) => void; fail: () => void }[] = [];
  const noop = () => undefined;
  let time = 1;
  let tick: (() => void) | undefined;
  let held!: () => boolean;
  const win = { run: (fn: () => void) => fn() };
  type Effect = () => void | (() => void);
  const effects = new Map<string, Effect>();
  const stage = runInNewContext(source + '\n;({stageHtml,attachStage,releaseStage,retry,onMessage,st,ready,trace,HELLO_MS,stageLoads})', {
    scoped,
    scopedComputed: (fn: unknown) => fn,
    perScope: (init: () => unknown) => scoped(init()),
    scopeEffect: (fn: Effect) => effects.set(fn.name, fn),
    untracked: (fn: () => unknown) => fn(),
    here: () => win,
    base,
    activeTab,
    previewRevision,
    WEB: !native,
    supportsNativePreview: native,
    handsDoc: noop,
    enginePreview: noop,
    inAppStage: noop,
    stageTune,
    geometryQueries: () => ({ reset: noop }),
    comparing: noop,
    holdWhile: (check: () => boolean) => {
      held = check;
    },
    setInterval: (fn: () => void) => {
      tick = fn;
    },
    clearInterval: () => {
      tick = undefined;
    },
    note: noop,
    noteError: noop,
    tellError: noop,
    tr: noop,
    noteStageFormat: noop,
    proxyFeedback: noop,
    stopStageSound: noop,
    composition: noop,
    asset: noop,
    reference: noop,
    playing: noop,
    playhead: noop,
    hoverAgain: noop,
    lang: noop,
    tsxOpen: noop,
    clearTimeout,
    performance: { now: () => time },
    queueMicrotask: (fn: () => void) => tasks.push(fn),
    fetch: (url: string) =>
      new Promise((resolve, reject) => requests.push({ url, finish: (body) => resolve({ text: () => body }), fail: () => reject(Error('late')) })),
  }) as {
    trace: { set: (value: object) => void };
    HELLO_MS: number;
    stageHtml: () => string;
    attachStage: (view: object) => void;
    releaseStage: (view: object) => void;
    retry: () => void;
    stageLoads: () => { afterWrite: (done: () => void) => void };
    onMessage: (data: string) => void;
    st: () => { web: object | null; helloAt: number; loadSeq: number };
    ready: ReturnType<typeof scoped<boolean>>;
  };
  let cleanup: ReturnType<Effect> = undefined;
  function show(kind: string, project = 'one') {
    cleanup?.();
    activeTab.set({ kind, name: 'poster' });
    base.set(project);
    cleanup = effects.get('fetchStage')!();
    const request = requests.at(-1)!;
    assert.equal(request.url, project + '/runtime/' + (kind === 'tsx' ? 'engine-stage' : 'stage') + '.html');
    return request;
  }
  /** A desktop's stage: there is no page to ask for. */
  const open = () => void (cleanup = effects.get('fetchStage')!());
  function silence() {
    const stop = effects.get('watchStage')!();
    time += stage.HELLO_MS;
    tick?.();
    stop?.();
    assert.equal(tick, undefined);
  }
  return { ...stage, open, show, tasks, requests, held, silence, previewRevision };
}

test('only a frame containing the write removes its overlay, including when two writes share a redraw', () => {
  const s = windowStage();
  const removed: string[] = [];
  const loaded = (seq: number) => s.onMessage(JSON.stringify({ type: 'loaded', seq }));
  s.attachStage({ postMessage() {} });
  s.retry();
  const old = s.st().loadSeq;
  s.previewRevision.set(1);
  s.stageLoads().afterWrite(() => removed.push('first'));
  loaded(old);
  assert.equal(removed.length, 0);
  s.retry();
  const first = s.st().loadSeq;
  s.previewRevision.set(2);
  s.retry();
  s.stageLoads().afterWrite(() => removed.push('second'));
  loaded(first);
  assert.equal(removed.length, 0, 'ignore a superseded frame');
  loaded(s.st().loadSeq);
  assert.deepEqual(removed, ['first', 'second']);
  s.stageLoads().afterWrite(() => removed.push('already drawn'));
  assert.deepEqual(removed, ['first', 'second', 'already drawn']);
});

test('a failed refresh clears its overlays without waiting for a retry', () => {
  const s = windowStage();
  s.retry();
  const seq = s.st().loadSeq;
  s.trace.set({ seq, steps: [] });
  let removed = 0;
  s.stageLoads().afterWrite(() => removed++);
  assert.equal(removed, 0);
  s.onMessage(JSON.stringify({ type: 'error', seq, message: 'fixture failure' }));
  assert.equal(removed, 1);
  s.stageLoads().afterWrite(() => removed++);
  assert.equal(removed, 2);
});

test('the first TSX frame waits for engine HTML and switching back waits for DOM HTML', async () => {
  const s = windowStage();
  s.show('ordinary').finish('dom');
  await setImmediate();
  assert.equal(s.stageHtml(), 'dom');
  const engine = s.show('tsx');
  assert.equal(s.stageHtml(), '');
  s.onMessage('{"type":"hello"}');
  assert.equal(s.st().helloAt, 0);
  engine.finish('engine');
  await setImmediate();
  assert.equal(s.stageHtml(), 'engine');
  const dom = s.show('ordinary');
  assert.equal(s.stageHtml(), '');
  dom.finish('dom');
  await setImmediate();
  assert.equal(s.stageHtml(), 'dom');
});

test('A to B to A ignores the first A failure after the second A succeeded', async () => {
  const s = windowStage();
  const old = s.show('tsx');
  const other = s.show('ordinary');
  s.show('tsx').finish('current');
  await setImmediate();
  other.finish('dom');
  old.fail();
  await setImmediate();
  assert.equal(s.stageHtml(), 'current');
});

test('same name in another project needs its own page and hello', async () => {
  const s = windowStage();
  s.show('tsx').finish('one');
  await setImmediate();
  s.attachStage({});
  s.onMessage('{"type":"hello","engine":true}');
  assert.ok(s.st().helloAt);
  const next = s.show('tsx', 'two');
  assert.equal(s.stageHtml(), '');
  assert.equal(s.st().helloAt, 0);
  next.finish('two');
  await setImmediate();
  assert.equal(s.stageHtml(), 'two');
});

test('silent restart yields to a newer answer and releasing a view never releases its successor', async () => {
  const s = windowStage();
  s.show('ordinary').finish('dom');
  await setImmediate();
  const old = {},
    next = {};
  s.attachStage(old);
  s.trace.set({ seq: 1 });
  assert.equal(s.held(), true);
  s.silence();
  assert.equal(s.stageHtml(), '');
  s.releaseStage(old);
  s.tasks.shift()!();
  assert.equal(s.stageHtml(), 'dom');
  assert.equal(s.st().web, null);
  s.attachStage(old);
  s.retry();
  const engine = s.show('tsx');
  engine.finish('engine');
  await setImmediate();
  s.attachStage(next);
  s.releaseStage(old);
  s.tasks.shift()!();
  assert.equal(s.stageHtml(), 'engine');
  assert.equal(s.st().web, next);
  s.ready.set(true);
  s.trace.set({ seq: 2 });
  s.releaseStage(next);
  assert.equal(s.held(), false);
  s.silence();
  assert.equal(s.ready(), false);
  assert.equal(s.st().web, null);
  assert.equal(s.tasks.length, 0);
});

test("a desktop's preview, drawn in the Studio's own process, is never started again however long it takes", () => {
  const s = windowStage(true);
  s.open();
  const view = {};
  s.attachStage(view);
  s.trace.set({ seq: 1 });
  for (let i = 0; i < 20; i++) s.silence();
  assert.equal(s.stageHtml(), 'native');
  assert.equal(s.tasks.length, 0, 'no restart is under way');
  assert.equal(s.st().web, view);
  assert.equal(s.held(), true, 'the covers still wait for it');
});

test('seeded tab, project, response, restart and release interleavings', async () => {
  const s = windowStage();
  let seed = 2293;
  function pick(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  }
  let current = s.show('tsx');
  let view: object | null = null;
  let latest = '';
  async function answer() {
    const [request] = s.requests.splice(pick(s.requests.length), 1);
    const body = request.url + '#' + seed;
    request.finish(body);
    await setImmediate();
    if (request === current) latest = body;
  }
  for (let step = 0; step < 500; step++) {
    switch (pick(6)) {
      case 0: {
        const kind = pick(2) ? 'tsx' : 'ordinary';
        const project = pick(2) ? 'one' : 'two';
        if (current.url === project + '/runtime/' + (kind === 'tsx' ? 'engine-stage' : 'stage') + '.html') break;
        current = s.show(kind, project);
        latest = '';
        break;
      }
      case 1:
        if (s.requests.length) await answer();
        break;
      case 2:
        if (view && s.stageHtml()) s.retry();
        break;
      case 3:
        s.tasks.shift()?.();
        break;
      case 4: {
        const old = view;
        view = {};
        s.attachStage(view);
        if (old) s.releaseStage(old);
        break;
      }
      case 5:
        if (view) s.releaseStage(view);
        view = null;
    }
    assert.equal(s.st().web, view, 'step ' + step);
    const html = s.stageHtml();
    if (html) assert.ok(html.startsWith(current.url + '#'), 'step ' + step);
    if (latest && !s.tasks.length) assert.equal(html, latest, 'step ' + step);
  }
  if (view) s.releaseStage(view);
  while (s.requests.length) await answer();
  while (s.tasks.length) s.tasks.shift()!();
  assert.ok(latest);
  assert.equal(s.stageHtml(), latest);
  assert.equal(s.st().web, null);
  assert.equal(s.st().helloAt, 0);
  assert.equal(s.ready(), false);
});
