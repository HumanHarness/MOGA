// A view an extension draws itself (ops/panel/view.ts), as the Studio opens it: the code it is handed, a saved version
// tried before it is installed, and what its code may ask for. The sandbox itself is studio/test/extension-view.test.tsx.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import type { ViewShown } from '../core/view-rpc.ts';
import type { Context } from '../ops/context.ts';
import { runOperation, runRpcOperation } from '../ops/operation.ts';
import { onPanelChanged } from '../ops/panel/live.ts';
import { closeViews } from '../ops/panel/view.ts';
import { home } from '../ops/projects.ts';
import '../ops/registry.ts';
import { extension, FILE, manifest, move, project, source } from './extensions-fixture.ts';

const ID = '@local/wind';
const CODE = (text: string) =>
  `import { Text } from 'nsh';\nimport { call } from '@moga/extension';\nexport default () => <Text onPress={() => call('read_tsx')}>${text}</Text>;\n`;
const asks = (operations: string[], network: string[] = []) => ({
  contributes: { views: [{ id: 'sky', title: 'Sky', entry: 'panel.tsx' }] },
  grants: { operations, network },
});
const until = async (done: () => unknown) => {
  for (let k = 0; k < 200 && !done(); k++) await new Promise((ok) => setTimeout(ok, 50));
  assert.ok(done());
};
const projects: string[] = [];
// an open view follows its folder, which would keep the process
afterEach(() => projects.splice(0).forEach(closeViews));
async function opened(operations = ['read_tsx', 'set_tsx_attrs'], network: string[] = []) {
  const ctx = project();
  projects.push(ctx.project.dir);
  const folder = extension(asks(operations, network), undefined, CODE('one'));
  await runRpcOperation('install_extension', { path: folder }, ctx);
  await runRpcOperation('enable_extension', { id: ID, operations: operations as never, hosts: network }, ctx);
  const shown = await runRpcOperation('open_view', { extension: ID, view: 'sky' }, ctx);
  return { ctx, folder, shown, session: shown.session };
}
const event = (ctx: Context, session: string, n: number, kind: 'ready' | 'failed', detail?: string) =>
  runRpcOperation('view_event', { session, n, kind, ...(detail ? { detail } : {}) }, ctx);
const call = (ctx: Context, session: string, n: number, operation: string, input: object) =>
  runRpcOperation('view_call', { session, n, operation, input: input as Record<string, unknown> }, ctx);
const installed = async (ctx: Context) => (await runRpcOperation('extensions', {}, ctx)).extensions[0]!;

beforeEach(() => fs.rmSync(path.join(home(), 'extensions'), { recursive: true, force: true }));

test('the code handed over imports only NSH, and may reach only the sites accepted', async () => {
  const { ctx, folder, shown } = await opened(['read_tsx'], ['api.example.com']);
  const load = shown.load!;
  assert.deepEqual(load.capabilities, { host: ['moga'], network: { hosts: ['api.example.com'] } });
  assert.deepEqual([...new Set([...load.code.matchAll(/from "([^"]+)"/g)].map((m) => m[1]))], ['nsh']);
  assert.match(load.code, /<Text onPress/, 'its JSX is left for NSH');
  for (const [code, says] of [
    ["import fs from 'node:fs'; export default fs;", /"node:fs" is not in the extension/],
    ["import x from '../../secret.ts'; export default x;", /is not in the extension/],
    ["import { start } from '@moga/extension/start'; export default start;", /imports @moga\/extension, not/],
  ] as const) {
    extension(asks(['read_tsx']), folder, code);
    await runRpcOperation('uninstall_extension', { id: ID }, ctx);
    await runRpcOperation('install_extension', { path: folder }, ctx);
    await runRpcOperation('enable_extension', { id: ID, operations: ['read_tsx'] }, ctx);
    await assert.rejects(runRpcOperation('open_view', { extension: ID, view: 'sky' }, ctx), says);
  }
});

test('one that asks for no site has no network at all', async () => {
  assert.deepEqual((await opened(['read_tsx'])).shown.load!.capabilities, { host: ['moga'] });
});

test('its code asks nothing before it shows, then what was accepted, in the compositions only, each with its undo', async () => {
  const { ctx, session } = await opened();
  const before = source(ctx);
  await assert.rejects(call(ctx, session, 1, 'read_tsx', { path: FILE }), /no longer runs/);
  assert.equal((await event(ctx, session, 1, 'ready')).show, true);
  const { value } = await call(ctx, session, 1, 'read_tsx', { path: FILE });
  assert.equal((value as { text: string }).text, before);
  await call(ctx, session, 1, 'set_tsx_attrs', { path: FILE, sets: [{ element: 'badge', attr: 'opacity', value: '{0.25}' }] });
  assert.match(source(ctx), /opacity={0.25}/, 'a view binds nothing, so any attribute the element takes may be written');
  await runOperation('undo', {}, ctx);
  assert.equal(source(ctx), before);
  await assert.rejects(call(ctx, session, 1, 'set_tsx_attrs', { path: FILE, sets: [{ element: 'badge', attr: 'fill', value: '"#ff0000"' }] }), /has no `fill`/);
  assert.equal(source(ctx), before);
  for (const [op, input] of [
    ['performance_keys', {}],
    ['render', {}],
    ['enable_extension', { id: ID, operations: [] }],
    ['read_tsx', { path: 'moga.json' }],
    ['set_tsx_attrs', move(1, { path: '../x.tsx' })],
  ] as const)
    await assert.rejects(call(ctx, session, 1, op, input), /may not do this/, op);
  await runRpcOperation('close_view', { session }, ctx);
  await assert.rejects(call(ctx, session, 1, 'read_tsx', { path: FILE }), /closed/);
});

test('a saved version is installed once it drew itself; one that does not leaves the version before it', async () => {
  const { ctx, folder, session } = await opened();
  await event(ctx, session, 1, 'ready');
  const heard: ViewShown[] = [];
  const hear = (_: string, c: object) => void ('view' in c && heard.push(c.view as ViewShown));
  onPanelChanged.add(hear);
  const last = () => heard.at(-1);
  const save = (code: string) => fs.writeFileSync(path.join(folder, 'panel.tsx'), code);
  const kept = () =>
    fs.readdirSync(path.join(home(), 'extensions', 'files')).map((h) => fs.readFileSync(path.join(home(), 'extensions', 'files', h, 'panel.tsx'), 'utf8'));
  try {
    save('export default () => <');
    await until(() => last()?.notice?.code === 'broken');
    assert.match(last()!.notice!.detail!, /^panel\.tsx:1:/);
    await call(ctx, session, 1, 'read_tsx', { path: FILE });

    // it builds, and does not start
    save(CODE('two'));
    await until(() => last()?.load?.n === 2);
    assert.deepEqual(kept(), [CODE('one')], 'nothing is installed that did not draw itself');
    const r = await event(ctx, session, 2, 'failed', 'Error: boom');
    assert.deepEqual([r.show, r.shown.notice, r.shown.load?.n], [false, { code: 'broken', detail: 'Error: boom' }, 1]);
    await call(ctx, session, 1, 'read_tsx', { path: FILE });

    save(CODE('three'));
    await until(() => last()?.load?.n === 3);
    await assert.rejects(call(ctx, session, 3, 'read_tsx', { path: FILE }), /no longer runs/);
    const ok = await event(ctx, session, 3, 'ready');
    assert.deepEqual([ok.show, ok.shown.notice], [true, null]);
    assert.deepEqual(kept(), [CODE('three')]);
    await call(ctx, session, 3, 'read_tsx', { path: FILE });
    await assert.rejects(call(ctx, session, 1, 'read_tsx', { path: FILE }), /no longer runs/);

    // it asks for more than was accepted: what was accepted goes on
    fs.writeFileSync(path.join(folder, 'extension.json'), manifest(asks(['read_tsx', 'set_tsx_attrs', 'performance_keys'])));
    await until(() => last()?.load?.n === 4);
    const more = await event(ctx, session, 4, 'ready');
    assert.deepEqual([more.show, more.shown.notice?.code, (await installed(ctx)).state], [false, 'waiting', 'waiting']);
    await call(ctx, session, 3, 'read_tsx', { path: FILE });
    await runRpcOperation('enable_extension', { id: ID, operations: ['read_tsx', 'set_tsx_attrs', 'performance_keys'] }, ctx);
    await until(() => last()?.load?.n === 5);
    assert.equal((await event(ctx, session, 5, 'ready')).show, true);

    await runRpcOperation('disable_extension', { id: ID }, ctx);
    await until(() => last()?.state === 'stopped');
    await assert.rejects(call(ctx, session, 5, 'read_tsx', { path: FILE }), /no longer runs/);
  } finally {
    onPanelChanged.delete(hear);
  }
});
