// #1407: an extension's manifest, where it is kept, and what the person lets it do. The calls run through
// the real registry, as the Studio, the CLI, HTTP and MCP run them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { errorCode } from '../core/error-code.ts';
import { incompatible, readManifest } from '../core/extension-manifest.ts';
import { clearLog, recent } from '../core/log.ts';
import type { Context } from '../ops/context.ts';
import { openLease } from '../ops/extension-access.ts';
import { Lease } from '../ops/extension-lease.ts';
import * as history from '../ops/history.ts';
import { runAsExtension, runInside, runOperation, runRpcOperation } from '../ops/operation.ts';
import { closeProject, home, idOf } from '../ops/projects.ts';
import { registry } from '../ops/registry.ts';
import { AGENT_OPS, OUTSIDE_OPS } from '../agent/toolset.ts';
import { asks, bound, extension, FILE, manifest, move, project, source } from './extensions-fixture.ts';
import { REPO } from './helpers.ts';

const ID = '@local/wind';
const READ = ['performance_keys', 'read_tsx'] as const;
const WRITE = ['performance_keys', 'read_tsx', 'set_tsx_attrs'] as const;
const VIEWS = { contributes: { views: [{ id: 'wind', title: 'Wind', entry: 'panel.tsx' }] } };
const install = (ctx: Context, path: string) => runRpcOperation('install_extension', { path }, ctx);
const enable = (ctx: Context, operations: readonly (typeof WRITE)[number][], id = ID) =>
  runRpcOperation('enable_extension', { id, operations: [...operations] }, ctx);
const disable = (ctx: Context) => runRpcOperation('disable_extension', { id: ID }, ctx);
const state = async (ctx: Context) => (await runRpcOperation('extensions', {}, ctx)).extensions.find((e) => e.id === ID);
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((ok) => (resolve = ok));
  return { promise, resolve };
}
const code = (want: string) => (e: unknown) => {
  assert.equal(errorCode(e)?.code, want, String(e));
  return true;
};
beforeEach(() => {
  fs.rmSync(path.join(home(), 'extensions'), { recursive: true, force: true });
  clearLog();
});

test('a malformed manifest is refused whole, saying which field', () => {
  assert.equal(readManifest(manifest()).id, ID);
  for (const [change, says] of [
    [{ manifest: 2 }, /manifest 1/],
    [{ id: 'wind' }, /id must be/],
    [{ id: '@local/../wind' }, /id must be/],
    [{ version: '1' }, /version must be/],
    [{ title: '' }, /title must be/],
    [{ title: 'a\u202eb' }, /title must be/],
    [{ title: undefined }, /needs "title"/],
    [{ moga: '*' }, /moga must be/],
    [{ moga: '>=2.0.0 <1.0.0' }, /names no version/],
    [{ sdk: '1' }, /sdk must be/],
    [{ main: 'x.js' }, /unknown field "main"/],
    [{ contributes: {} }, /adds nothing/],
    [{ contributes: { panels: [], views: [] } }, /adds nothing/],
    [{ contributes: { panels: [], operations: [] } }, /operations is not supported yet/],
    [{ grants: {} }, /needs "operations"/],
    [{ grants: { operations: [], files: ['*'] } }, /unknown field "files"/],
    ...['*', 'https://example.com', 'example.com/x', '*.*', 'a b', ''].map(
      (h) => [{ ...VIEWS, grants: { operations: [], network: [h] } }, /network\[0\] must be a host/] as const,
    ),
    [{ ...VIEWS, grants: { operations: [], network: ['a.com', 'a.com'] } }, /twice/],
    [{ grants: { operations: [], network: ['a.com'] } }, /for views/],
    [asks('render'), /no extension may have/],
    [asks('constructor'), /no extension may have/],
    [asks('read_tsx', 'read_tsx'), /twice/],
  ] as const)
    assert.throws(() => readManifest(manifest(change)), says, JSON.stringify(change));
  for (const text of ['', '{', 'null', '[]', '1']) assert.throws(() => readManifest(text), /extension\.json/);
  const panel = { id: 'wind', title: 'Wind', entry: 'panel.tsx' };
  assert.throws(() => readManifest(manifest({ contributes: { panels: [panel, panel] } })), /two panels or views are named "wind"/);
  assert.throws(() => readManifest(manifest({ contributes: { panels: [panel], views: [panel] } })), /two panels or views are named "wind"/);
  const asked = readManifest(manifest({ ...VIEWS, grants: { operations: [], network: ['*.b.com', 'localhost', 'a.com'] } }));
  assert.deepEqual(asked.grants.network, ['*.b.com', 'a.com', 'localhost']);
  for (const entry of ['../panel.tsx', '/panel.tsx', 'a//b.tsx', 'C:\\panel.tsx', '.hidden.tsx', 'node_modules/a.tsx', 'panel.js'])
    assert.throws(() => readManifest(manifest({ contributes: { panels: [{ ...panel, entry }] } })), /entry must be/, entry);
});

test('the MOGA and SDK versions it works with', () => {
  const m = { moga: '>=1.2.0 <2.0.0', sdk: 1 };
  assert.equal(incompatible(m, '1.2.0'), null);
  assert.equal(incompatible(m, '1.10.0'), null);
  for (const v of ['1.1.9', '2.0.0', '0.3.0']) assert.match(incompatible(m, v)!, /needs MOGA/);
  assert.match(incompatible({ ...m, sdk: 2 }, '1.2.0')!, /SDK 2/);
});

test('installing refuses reserved and taken names, links and missing code, and changes nothing', async () => {
  const ctx = project();
  await assert.rejects(install(ctx, extension({ id: '@moga/wind' })), /kept for what MOGA publishes/);
  await assert.rejects(install(ctx, extension({ id: '@acme/wind' })), /name it @local\/wind/);
  const missing = extension();
  fs.rmSync(path.join(missing, 'panel.tsx'));
  await assert.rejects(install(ctx, missing), /panel\.tsx, which is not in the folder/);
  if (process.platform !== 'win32') {
    const linked = extension();
    fs.symlinkSync('/etc/hosts', path.join(linked, 'hosts.txt'));
    await assert.rejects(install(ctx, linked), /hosts\.txt is a link/);
  }
  assert.equal(await state(ctx), undefined);

  const first = extension();
  await install(ctx, first);
  await assert.rejects(install(ctx, extension({ title: 'Other' })), (e: Error) => e.message.includes(fs.realpathSync(first)));
  assert.equal((await state(ctx))?.title, 'Wind controller');
});

test('installing and opening a project enable nothing, and only the person decides', async () => {
  const ctx = project();
  const dir = extension();
  for (const agent of [
    { ...ctx, surface: 'mcp' as const },
    { ...ctx, by: { chat: 'c', message: 'm' } },
  ]) {
    await assert.rejects(install(agent, dir), /only the person/);
    await assert.rejects(enable(agent, READ), /only the person/);
  }
  assert.equal((await install(ctx, dir)).state, 'off');
  assert.throws(() => openLease(ID, ctx.project.dir), code('extension/denied'));
  await assert.rejects(enable(ctx, WRITE), /accept exactly those/);
  assert.equal((await enable(ctx, READ)).state, 'on');
  for (const { name } of registry.operations.filter((o) => /extension/.test(o.name))) {
    assert.ok(!OUTSIDE_OPS.has(name), name);
    assert.ok(!AGENT_OPS.has(name), name);
  }
});

test('accepted once for every project, off in one, and taken back in all', async () => {
  const [a, b] = [project(), project()];
  await install(a, extension(asks(...WRITE)));
  await enable(a, WRITE);
  assert.equal((await state(b))?.state, 'on');
  const [inA, inB] = [bound(ID, a.project.dir), bound(ID, b.project.dir)];

  await disable(b);
  assert.deepEqual([(await state(a))?.state, (await state(b))?.state], ['on', 'off']);
  assert.ok(inB.signal.aborted);
  await assert.rejects(runAsExtension(inB, 'set_tsx_attrs', move(8), b), code('extension/stale'));
  assert.throws(() => openLease(ID, b.project.dir), code('extension/denied'));
  await runAsExtension(inA, 'set_tsx_attrs', move(8), a);
  // an update the grant covers does not turn it on where it is off, and closing the project does not either
  await install(a, extension(asks(...WRITE), (await state(a))!.source, 'export default 2;\n'));
  closeProject(idOf(b.project.dir), b.project.dir);
  assert.equal((await state(b))?.state, 'off');
  // a file that cannot be read is off
  const grants = path.join(home(), 'extensions', 'grants');
  const off = fs.readdirSync(grants, { recursive: true, encoding: 'utf8' }).find((f) => f.endsWith('.json') && !f.endsWith('all.json'))!;
  fs.writeFileSync(path.join(grants, off), '{');
  assert.equal((await state(b))?.state, 'off');

  // on again: the lease from before counts no more
  await enable(b, WRITE);
  await assert.rejects(runAsExtension(inB, 'set_tsx_attrs', move(8), b), code('extension/stale'));
  const again = [bound(ID, a.project.dir), bound(ID, b.project.dir)];
  await runRpcOperation('disable_extension', { id: ID, everywhere: true }, a);
  assert.deepEqual([(await state(a))?.state, (await state(b))?.state], ['off', 'off']);
  assert.ok(again.every((l) => l.signal.aborted));
});

test('the sites it asks for are accepted with the operations, and others wait', async () => {
  const ctx = project();
  const net = (...network: string[]) => ({ ...VIEWS, grants: { operations: [...READ], network } });
  const dir = extension(net('a.com'));
  assert.deepEqual((await install(ctx, dir)).hosts, ['a.com']);
  const accept = (...hosts: string[]) => runRpcOperation('enable_extension', { id: ID, operations: [...READ], hosts }, ctx);
  await assert.rejects(accept(), /to reach a\.com: accept exactly those/);
  await assert.rejects(accept('a.com', 'b.com'), /accept exactly those/);
  assert.equal((await accept('a.com')).state, 'on');
  await install(ctx, extension(net('a.com', 'b.com'), dir));
  const waiting = await state(ctx);
  assert.deepEqual([waiting?.state, waiting?.granted?.hosts, waiting?.hosts], ['waiting', ['a.com'], ['a.com', 'b.com']]);
});

test('two projects: a permitted read, a denied write, and neither project reaches the other', async () => {
  const [a, b] = [project(), project()];
  await install(a, extension(asks(...WRITE)));
  await enable(a, WRITE);

  const reader = '@local/reader';
  await install(b, extension({ id: reader }));
  await enable(b, READ, reader);
  const [inA, inB] = [bound(ID, a.project.dir), openLease(reader, b.project.dir)];
  const got = (await runAsExtension(inB, 'read_tsx', { path: FILE }, b)) as { text: string };
  assert.equal(got.text, source(b));
  const before = [source(a), source(b)];
  await assert.rejects(runAsExtension(inB, 'set_tsx_attrs', move(99), b), code('extension/denied'));
  await assert.rejects(runAsExtension(inA, 'set_tsx_attrs', move(99), b), code('extension/stale'));
  await assert.rejects(runAsExtension(inA, 'read_tsx', { path: FILE }, b), code('extension/stale'));
  assert.deepEqual([source(a), source(b)], before);
  await runAsExtension(inA, 'set_tsx_attrs', move(99), a);
  assert.match(source(a), /x=\{99\}/);
  assert.equal(source(b), before[1]);
});

test('every surface and every nested call is held to the grant; a person is not', async () => {
  const ctx = project();
  await install(ctx, extension());
  await enable(ctx, READ);
  const lease = bound(ID, ctx.project.dir);
  const before = source(ctx);
  for (const surface of ['cli', 'http', 'mcp', undefined] as const)
    await assert.rejects(runAsExtension(lease, 'set_tsx_attrs', move(5), { ...ctx, surface }), code('extension/denied'));
  for (const name of ['list_compositions', 'still', 'enable_extension', 'convert_project', 'constructor', 'no such operation'])
    await assert.rejects(runAsExtension(lease, name, {}, ctx), code('extension/denied'), name);

  // a granted operation that runs others: with its context, with one it made itself, and around the registry
  const read = registry.operations.find((o) => o.name === 'read_tsx')!;
  const run = read.run;
  const { extension: _, ...bare } = { ...ctx, extension: lease };
  try {
    for (const nested of [
      (c: Context) => runOperation('set_tsx_attrs', move(5), c),
      () => runOperation('set_tsx_attrs', move(5), bare),
      (c: Context) => registry.runOp('set_tsx_attrs', move(5), c),
      async (c: Context) => runInside(c, 'set_tsx_attrs', move(5)),
      async () => runInside(bare, 'info', {}),
    ]) {
      read.run = async (c) => (await Promise.resolve(), nested(c));
      await assert.rejects(runAsExtension(lease, 'read_tsx', { path: FILE }, ctx), code('extension/denied'), String(nested));
    }
  } finally {
    read.run = run;
  }
  assert.equal(source(ctx), before);
  assert.equal(history.head(ctx.project), null);
  await runOperation('set_tsx_attrs', move(5), ctx);
  assert.match(source(ctx), /x=\{5\}/);
});

test('an object that says it is a lease is not one', async () => {
  const ctx = project();
  await install(ctx, extension());
  await enable(ctx, READ);
  const lease = bound(ID, ctx.project.dir);
  const copy = { ...lease, signal: new AbortController().signal } as unknown as Lease;
  await assert.rejects(runAsExtension(copy, 'read_tsx', { path: FILE }, ctx), code('extension/denied'));
  const made = new Lease(ID, lease.project, lease.hash, lease.grant, ['set_tsx_attrs']);
  await assert.rejects(runAsExtension(made, 'set_tsx_attrs', move(5), ctx), code('extension/stale'));
});

test('a permitted operation takes only the input an extension may give, inside the compositions', async () => {
  const ctx = project();
  await install(ctx, extension(asks(...WRITE)));
  await enable(ctx, WRITE);
  const lease = bound(ID, ctx.project.dir);
  const outside = path.join(project().project.dir, FILE);
  for (const file of ['../x.tsx', 'compositions/../../x.tsx', outside, 'moga.json', './compositions/wind.tsx', 'compositions\\wind.tsx'])
    await assert.rejects(runAsExtension(lease, 'read_tsx', { path: file }, ctx), code('extension/denied'), file);
  if (process.platform !== 'win32') {
    fs.symlinkSync(outside, path.join(ctx.project.dir, 'compositions', 'linked.tsx'));
    await assert.rejects(runAsExtension(lease, 'read_tsx', { path: 'compositions/linked.tsx' }, ctx), code('extension/denied'));
  }
  await assert.rejects(runAsExtension(lease, 'set_tsx_attrs', move(5, { feedback: ['n1'] }), ctx), code('extension/denied'));
});

test('a refusal leaves one line with no input, changes no file, and is not logged again', async () => {
  const ctx = project();
  await install(ctx, extension());
  await enable(ctx, READ);
  const lease = bound(ID, ctx.project.dir);
  const files = () => fs.readdirSync(ctx.project.dir, { recursive: true }).sort();
  const before = files();
  clearLog();
  for (const [name, input] of [
    ['set_tsx_attrs', move(5, { message: 'PRIVATE' })],
    ['read_tsx', { path: '../PRIVATE.tsx' }],
    ['PRIVATE', { text: 'PRIVATE' }],
  ] as const)
    await assert.rejects(runAsExtension(lease, name, input, ctx), (e: Error & { ref?: string }) => {
      assert.ok(e.ref);
      assert.doesNotMatch(e.message, /PRIVATE/);
      return true;
    });
  const lines = recent();
  assert.deepEqual(
    lines.map((l) => [l.ev, l.data]),
    ['set_tsx_attrs', 'read_tsx', 'unknown'].map((operation) => ['extension.refused', { extension: ID, operation, code: 'extension/denied' }]),
  );
  assert.doesNotMatch(JSON.stringify(lines), /PRIVATE/);
  assert.deepEqual(files(), before);
});

test('an update: the same list goes on, another waits with the old version working, an incompatible one stops', async () => {
  const ctx = project();
  const dir = extension();
  await install(ctx, dir);
  await enable(ctx, READ);
  const first = bound(ID, ctx.project.dir);

  // saved again while working on it: the grant holds, what the old code asks no longer counts
  await install(ctx, extension({}, dir, 'export default 1;\n'));
  assert.equal((await state(ctx))?.state, 'on');
  assert.ok(first.signal.aborted);
  await assert.rejects(runAsExtension(first, 'read_tsx', { path: FILE }, ctx), code('extension/stale'));
  const second = bound(ID, ctx.project.dir);

  await install(ctx, extension({ version: '1.1.0', ...asks(...WRITE) }, dir));
  const waiting = await state(ctx);
  assert.deepEqual([waiting?.state, waiting?.version, waiting?.granted], ['waiting', '1.1.0', { operations: [...READ], hosts: [], version: '1.0.0' }]);
  await runAsExtension(second, 'read_tsx', { path: FILE }, ctx);
  await assert.rejects(runAsExtension(second, 'set_tsx_attrs', move(5), ctx), code('extension/denied'));
  assert.ok(fs.existsSync(path.join(home(), 'extensions', 'files', second.hash, 'panel.tsx')));
  await assert.rejects(enable(ctx, READ), /accept exactly those/);

  assert.equal((await enable(ctx, WRITE)).state, 'on');
  await assert.rejects(runAsExtension(second, 'read_tsx', { path: FILE }, ctx), code('extension/stale'));
  const third = bound(ID, ctx.project.dir);
  await runAsExtension(third, 'set_tsx_attrs', move(5), ctx);

  await install(ctx, extension({ version: '2.0.0', moga: '>=90.0.0 <91.0.0', ...asks(...WRITE) }, dir));
  const stopped = await state(ctx);
  assert.equal(stopped?.state, 'incompatible');
  assert.match(stopped?.why ?? '', />=90\.0\.0/);
  assert.ok(third.signal.aborted);
  await assert.rejects(runAsExtension(third, 'read_tsx', { path: FILE }, ctx), code('extension/stale'));
  assert.throws(() => openLease(ID, ctx.project.dir), code('extension/incompatible'));
  await assert.rejects(enable(ctx, WRITE), /cannot run here/);
});

test('access ends with disabling, uninstalling, closing the panel and closing the project', async () => {
  const ctx = project();
  const dir = extension(asks(...WRITE));
  const ends: [string, (l: Lease) => unknown][] = [
    ['disabled', () => disable(ctx)],
    ['uninstalled', () => runRpcOperation('uninstall_extension', { id: ID }, ctx)],
    ['closed', (l) => l.end()],
    ['project closed', () => closeProject(idOf(ctx.project.dir), ctx.project.dir)],
    // another MOGA process took it away: this one finds out at the call
    ['elsewhere', () => fs.rmSync(path.join(home(), 'extensions', 'grants'), { recursive: true })],
  ];
  for (const [name, end] of ends) {
    await install(ctx, dir);
    await enable(ctx, WRITE);
    const lease = bound(ID, ctx.project.dir);
    await runAsExtension(lease, 'set_tsx_attrs', move(7), ctx);
    const before = source(ctx);
    await end(lease);
    assert.equal(lease.signal.aborted, name !== 'elsewhere', name);
    await assert.rejects(runAsExtension(lease, 'set_tsx_attrs', move(8), ctx), code('extension/stale'), name);
    assert.equal(source(ctx), before, name);
  }
  // nothing accepted before an uninstall counts after installing again
  await install(ctx, dir);
  await enable(ctx, WRITE);
  const kept = path.join(home(), 'extensions', 'grants');
  const copy = fs.mkdtempSync(path.join(home(), 'kept-'));
  fs.cpSync(kept, copy, { recursive: true });
  await runRpcOperation('uninstall_extension', { id: ID }, ctx);
  await install(ctx, dir);
  fs.cpSync(copy, kept, { recursive: true });
  assert.equal((await state(ctx))?.state, 'off');
});

test('a read that outlives its access is not answered, and one waiting for the project does not write', async () => {
  const ctx = project();
  await install(ctx, extension(asks(...WRITE)));
  await enable(ctx, WRITE);
  const lease = bound(ID, ctx.project.dir);
  const before = source(ctx);
  const read = registry.operations.find((o) => o.name === 'read_tsx')!;
  const run = read.run;
  const [begun, held] = [deferred(), deferred()];
  try {
    read.run = async (c, i) => (begun.resolve(), await held.promise, run(c, i));
    const reading = runAsExtension(lease, 'read_tsx', { path: FILE }, ctx);
    await begun.promise;
    await disable(ctx);
    held.resolve();
    await assert.rejects(reading, code('extension/stale'));
  } finally {
    read.run = run;
  }

  await enable(ctx, WRITE);
  const free = deferred();
  const busy = history.exclusive(ctx.project, () => free.promise);
  const writing = runAsExtension(bound(ID, ctx.project.dir), 'set_tsx_attrs', move(9), ctx);
  const refused = assert.rejects(writing, code('extension/stale'));
  await new Promise((ok) => setTimeout(ok, 20));
  const disabling = disable(ctx);
  free.resolve();
  await Promise.all([busy, disabling, refused]);
  assert.equal(source(ctx), before);
});

test('disabling answers only once a write already let through has landed', async () => {
  const ctx = project();
  await install(ctx, extension(asks(...WRITE)));
  await enable(ctx, WRITE);
  const write = registry.operations.find((o) => o.name === 'set_tsx_attrs')!;
  const run = write.run;
  const [begun, held] = [deferred(), deferred()];
  try {
    write.run = async (c, i) => (begun.resolve(), await held.promise, run(c, i));
    const writing = runAsExtension(bound(ID, ctx.project.dir), 'set_tsx_attrs', move(9), ctx);
    await begun.promise;
    const disabled = disable(ctx).then(() => source(ctx));
    setTimeout(held.resolve, 30);
    assert.match(await disabled, /x=\{9\}/);
    await writing;
  } finally {
    write.run = run;
  }
});

test('set_tsx_attrs with expected refuses a file changed since it was read, and writes nothing', async () => {
  const ctx = project();
  const { fingerprint } = (await runOperation('read_tsx', { path: FILE }, ctx)) as { fingerprint: string };
  await runOperation('set_tsx_attrs', move(1, { expected: fingerprint }), ctx);
  const changed = source(ctx);
  await assert.rejects(runOperation('set_tsx_attrs', move(2, { expected: fingerprint }), ctx), /changed since it was read/);
  assert.equal(source(ctx), changed);
  await assert.rejects(runOperation('set_tsx_attrs', move(2, { expected: 'x' }), ctx), /expected/);
  // without it, as before
  await runOperation('set_tsx_attrs', move(2), ctx);
  assert.match(source(ctx), /x=\{2\}/);
});

test('no operation calls another one’s run itself', () => {
  const found: string[] = [];
  const dir = path.join(REPO, 'ops');
  for (const f of fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')))
    for (const [k, line] of fs.readFileSync(path.join(dir, f), 'utf8').split('\n').entries())
      if (/(?:OPS(?:\.\w+|\[[^\]]+\])!?|\boperation\([^)]*\))\.run\b/.test(line)) found.push(`${f}:${k + 1}`);
  assert.deepEqual(found, [], 'use runInside (ops/operation.ts), which holds an extension to its grant');
});
