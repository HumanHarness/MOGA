import { registerHooks } from 'node:module';
import '../../test/home.ts';
import assert from 'node:assert/strict';
import { operationBody } from '../../studio/operation-client.ts';
import { registry } from '../../ops/registry.ts';
import { createContext } from '../../ops/context.ts';
import { tmpProject } from '../../test/helpers.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
process.env.MOGA_FILE_MANAGER = process.env.MOGA_NSH_HOOK = 'off';
const root = new URL('../../', import.meta.url).href;
// Substitute only host boundaries and unrelated Studio features. Load new helper modules by default.
const boundaries = new Set(
  'api query timeline-read landed languages chat-stream assignments log features/frame-owner features/timeline-rows features/chat-keep features/hub-view notify error-notice features/pen-tool features/tsx-picked'.split(
    ' ',
  ),
);
let world;
function signal(v) {
  const get = () => v;
  get.set = (x) => {
    v = x;
  };
  get.update = (f) => get.set(f(v));
  return get;
}
const noop = () => {};
globalThis.host = {
  tellError: (...args) => world.errors.push(args),
  signal,
  context: signal,
  computed: (f) => f,
  linkedSignal: (f) => signal(f()),
  effect: (f) => f(),
  batch: (f) => f(),
  untracked: (f) => f(),
  focusedWindow: noop,
  localeSettings: () => ({ languages: [] }),
  availableLocales: () => [],
  readTimeline: () => ({ result: null, current: () => false }),
  Storage: {
    getItem: (k) => (k.startsWith('moga.pins.') ? world.get(k) : Promise.resolve(null)),
    setItem: (k, v) => world.set(k, v),
  },
  base: () => world?.id,
  projectId: () => world?.id,
  rpc: (...a) => world.rpc(...a),
  op: (...a) => world.rpc(...a),
};
const stubs =
  'UI_LANGUAGES previewRevision revision cleanup colorScheme setColorScheme setTheme setLocale t ask queries reviseProject heardVersions langTag pickLanguage projectForOpen stillInProject streamTurn assignmentsWorking lookAgain working withRef leaveFront loadRows keepMessages showChat askPermission excerpt LONG_TURN_MS notify moveDrawing renamePick'.split(
    ' ',
  );
const host =
  'data:text/javascript,' +
  encodeURIComponent('export const {' + Object.keys(globalThis.host) + '}=globalThis.host;' + stubs.map((n) => 'export const ' + n + '=()=>{};').join(''));
const studio = root + 'studio/';
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (!ctx.parentURL?.startsWith(studio)) return next(id, ctx);
    const url = new URL(id, ctx.parentURL).href;
    if (url.startsWith(root + 'core/')) return next(id, ctx);
    const name = url.slice(studio.length).replace(/\.ts$/, '');
    if (id.endsWith('.json'))
      return { shortCircuit: true, url: 'data:text/javascript,export default ' + encodeURIComponent(readFileSync(new URL(url), 'utf8')) };
    return { shortCircuit: true, url: id.startsWith('nsh') || boundaries.has(name) ? host : studio + name + '.ts' };
  },
});
const [scope, store, tsx, pin, gone] = await Promise.all(
  ['scope', 'store', 'features/tsx-open', 'features/pins', 'features/drop-gone'].map((n) => import(studio + n + '.ts')),
);
hooks.deregister();
const path = (n) => 'compositions/' + n + '.tsx';
const tab = (n) => ({ kind: 'tsx', name: path(n) });
const names = (list) => list.map((t) => t.name.split('/').pop().slice(0, -4)).join(',');

const idle = async () => {
  for (let i = 0; i < 4; i++) await tick();
};
// Drive the real registry with an acknowledgement held after the file and history are durable.
const resources = () =>
  process
    .getActiveResourcesInfo()
    .filter((x) => x !== 'PipeWrap')
    .sort();
const baseline = resources();
const timeout = setTimeout(() => {
  throw Error('Unsettled request or edit promise');
}, 20000);
for (const mode of [
  'graph',
  'missing',
  'rejoin',
  'collision',
  'window',
  'last',
  'quit',
  'timeout',
  'refused',
  'old-host',
  'cached-info',
  'mismatch',
  'blank',
  'pins',
]) {
  const dir = tmpProject();
  const ctx = { ...createContext(dir), surface: 'http' };
  const run = (name, input = {}) => registry.run(name, input, ctx);
  const gates = new Map();
  const writes = [];
  const errors = [];
  const requests = new Set();
  let disk = JSON.stringify([tab('A')]);
  let readable = mode !== 'pins';
  let writable = true;
  const service = async (name, input) => {
    if (name.startsWith('list_')) return [];
    if (name === 'write_tsx_nodes' || name === 'place_nodes') writes.push({ name, ...input });
    if (name === 'set_tsx_attr') {
      writes.push(input);
      if (mode === 'refused' && writes.length === 2) throw Error('disk full');
    }
    const result = await run(name, operationBody(name, input));
    if (name === 'read_tsx') {
      if (mode === 'cached-info') delete result.origin;
      if (mode === 'mismatch') result.origin = 'different';
      if (mode === 'blank') result.origin = '  ';
    }
    if (mode === 'old-host') {
      if (name === 'read_tsx') delete result.origin;
      if (name === 'info') delete result.tsxOrigins;
    }
    if (name === 'set_tsx_attr' && input.value === '{10}') {
      const gate = Promise.withResolvers();
      gates.set(input.path, gate);
      await gate.promise;
    }
    return result;
  };
  world = {
    id: mode,
    errors,
    async get() {
      if (!readable) throw Error('read failed');
      return disk;
    },
    async set(_key, value) {
      if (!writable) throw Error('write failed');
      disk = value;
    },
    rpc(name, input) {
      const request = service(name, input).finally(() => requests.delete(request));
      requests.add(request);
      return request;
    },
  };
  const a = scope.newScope('one');
  const open = (n) => a.run(() => store.openTab(tab(n)));
  const close = () => a.run(() => store.closeTab(store.active()));
  const edit = (x, attr = 'x') => a.run(() => tsx.editTsx({ set: { element: 'ground', attr, value: '{' + x + '}' } }));
  const release = (n) => {
    gates.get(path(n)).resolve();
    gates.delete(path(n));
  };
  const wait = async (predicate) => {
    while (!predicate()) await tick();
  };
  const ready = () => wait(() => a.run(tsx.tsxState).phase === 'ready');
  const read = (n) => readFileSync(resolve(dir, path(n)), 'utf8');
  await idle();
  if (mode === 'pins') {
    const b = scope.newScope('two');
    b.run(() => pin.pin(tab('B')));
    await idle();
    assert.equal(names(JSON.parse(disk)), 'A');
    assert.ok(errors.length);
    readable = true;
    b.run(() => pin.pin(tab('B')));
    await idle();
    assert.equal(names(JSON.parse(disk)), 'A,B');
    writable = false;
    const count = errors.length;
    a.run(() => pin.unpin(tab('A')));
    await idle();
    assert.ok(errors.length > count);
    for (const w of [a, b]) assert.equal(names(w.run(pin.pins)), 'A,B');
  } else {
    mkdirSync(resolve(dir, 'compositions'), { recursive: true });
    const add = async (n) => {
      writeFileSync(
        resolve(dir, path(n)),
        `export default (<Composition id="${n}" width={1280} height={720} fps={30} duration={4}><Rect id="ground" x={1} /></Composition>);`,
      );
      await run('snapshot', { name: 'add ' + n });
    };
    if (mode === 'missing') a.run(() => store.info.set({ compositions: [], assets: [], tsxOrigins: {} }));
    if (mode === 'graph') {
      const fixture = readFileSync(new URL('../../engine/fixture/source/layers.tsx', import.meta.url), 'utf8');
      await run('put_composition', { name: 'A', tsx: fixture.replace('id="layers"', 'id="A"') });
    } else await add('A');
    if (mode === 'collision') await add('B');
    if (mode !== 'missing') {
      const listing = await world.rpc('info', {});
      a.run(() => store.info.set(listing));
    }
    if (mode === 'collision') {
      open('B');
      await ready();
    } else open('A');
    if (mode === 'graph') {
      await ready();
      const before = await run('read_tsx', { path: path('A') });
      const at = { 'title-glow': { x: 360, y: 50 }, 'title-shadow': { x: 610, y: 50 } };
      const change = { layer: 'title', edit: { edit: 'order', node: 'title-glow', after: 'title-draw' }, at };
      assert.equal(await a.run(() => tsx.editTsx(change)), true);
      assert.deepEqual(writes, [{ name: 'write_tsx_nodes', path: path('A'), ifOrigin: before.origin, ...change }]);
      const after = await run('read_tsx', { path: path('A') });
      assert.notEqual(after.text, before.text);
      assert.deepEqual(after.places.layers.title.nodes, at);
      await run('undo');
      const restored = await run('read_tsx', { path: path('A') });
      assert.equal(restored.text, before.text);
      assert.deepEqual(restored.places, before.places);
      await run('delete_composition', { name: 'A' });
      await run('put_composition', { name: 'A', tsx: before.text });
      assert.equal(await a.run(() => tsx.editTsx(change)), false);
      assert.equal(writes[1].ifOrigin, before.origin);
      const replacement = await run('read_tsx', { path: path('A') });
      assert.notEqual(replacement.origin, before.origin);
      assert.equal(replacement.text, before.text);
      assert.deepEqual(replacement.places, before.places);
    } else if (['old-host', 'cached-info', 'mismatch', 'blank'].includes(mode)) {
      await wait(() => a.run(tsx.tsxState).phase === 'failed');
      assert.ok(errors.some(([message]) => /confirm/.test(message)));
      assert.equal(await edit(10), false);
      assert.match(a.run(tsx.tsxState).refused, /confirm/);
      assert.equal(writes.length, 0);
    } else {
      await ready();
      const exiting = ['last', 'quit', 'timeout'].includes(mode);
      const first = [edit(10), edit(11, exiting ? 'y' : 'x')];
      await wait(() => gates.size === 1);
      if (exiting) {
        const decisions = [];
        const target = mode === 'quit' ? null : a;
        if (mode === 'quit') scope.closeScope(a);
        if (mode === 'timeout') {
          scope.finishSaves(target, (r) => decisions.push(r), 5);
          await wait(() => decisions.length);
          assert.deepEqual(decisions.splice(0), ['timeout']);
          assert.equal(a.closed, false);
        }
        const decide = (r) => {
          decisions.push(r);
          if (!a.closed) scope.closeScope(a);
        };
        scope.finishSaves(target, decide);
        scope.finishSaves(target, decide);
        assert.deepEqual(decisions, []);
        assert.equal(writes.length, 1);
        release('A');
        assert.deepEqual(await Promise.all(first), [true, true]);
        assert.deepEqual(decisions, ['saved']);
        assert.deepEqual(
          writes.map((w) => w.attr),
          ['x', 'y'],
        );
        assert.match(read('A'), /x=\{10\} y=\{11\}/);
      } else if (mode === 'rejoin') {
        close();
        a.run(() => store.info.set(null));
        open('A');
        await ready();
        const last = edit(12);
        assert.equal(writes.length, 1);
        release('A');
        assert.deepEqual(await Promise.all([...first, last]), [true, true, true]);
        assert.deepEqual(
          writes.map((x) => x.value),
          ['{10}', '{11}', '{12}'],
        );
        assert.match(read('A'), /x=\{12\}/);
      } else if (mode === 'collision' || mode === 'missing') {
        let current = first;
        if (mode === 'collision') {
          close();
          open('A');
          await ready();
          current = [edit(10), edit(11)];
          await wait(() => gates.size === 2);
          await run('delete_composition', { name: 'B' });
        }
        await run('rename', { kind: 'composition', from: 'A', to: 'B' });
        if (mode === 'missing') await add('A');
        await a.run(gone.dropMissing);
        release('A');
        assert.deepEqual(await Promise.all(current), [true, true]);
        if (mode === 'collision') {
          release('B');
          assert.deepEqual(await Promise.all(first), [false, false]);
        } else assert.match(read('A'), /x=\{1\}/);
        assert.match(read('B'), /x=\{11\}/);
        assert.equal(writes.at(-1).ifOrigin, writes.at(-2).ifOrigin);
        assert.ok((await run('history', { limit: 20 })).some((c) => c.op === 'rename'));
      } else {
        close();
        const decisions = [];
        if (mode === 'window') scope.closeScope(a);
        else scope.finishSaves(a, (r) => decisions.push(r));
        release('A');
        assert.deepEqual(await Promise.all(first), [true, mode === 'window']);
        if (mode === 'window') {
          assert.match(read('A'), /x=\{11\}/);
          assert.equal(a.run(tsx.tsxState).path, null);
        } else {
          open('A');
          await ready();
          assert.deepEqual(decisions, ['failed']);
          assert.equal(a.closed, false);
          assert.equal(a.run(tsx.tsxState).refused, 'disk full');
        }
      }
    }
  }
  assert.equal(gates.size, 0);
  await wait(() => !requests.size);
  for (const w of scope.scopes()) scope.closeScope(w);
  assert.equal(scope.scopes().length, 0);
  console.log(
    mode,
    writes.map((x) => [x.path, x.ifOrigin, x.value]),
    'all settled',
  );
}
clearTimeout(timeout);
await new Promise((r) => setTimeout(r, tsx.FLASH_MS + 50));
console.log({ baseline, after: resources() });
assert.deepEqual(resources(), baseline);
