// A view an extension draws itself (ops/panel/view.ts), as the Studio opens it: the code it is handed, a saved version
// tried before it is installed, and what its code may ask for. The sandbox itself is studio/test/extension-view.test.tsx.
import assert from 'node:assert/strict';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import type { ViewShown } from '../core/view-rpc.ts';
import type { Context } from '../ops/context.ts';
import { openLease } from '../ops/extension-access.ts';
import { runAsExtension, runOperation, runRpcOperation } from '../ops/operation.ts';
import { onPanelChanged } from '../ops/panel/live.ts';
import { isHere, MAX_ANSWER, send } from '../ops/panel/fetch.ts';
import { closeViews } from '../ops/panel/view.ts';
import { listenFree } from '../ops/ports.ts';
import { home } from '../ops/projects.ts';
import { compileTsxSources } from '../ops/tsx-compile.ts';
import { curveOf, eased, segments, stops } from '../examples/extensions/ease/curves.ts';
import { registry } from '../ops/registry.ts';
import { FROM_EXTENSION } from '../ops/local-guard.ts';
import { listen } from '../ops/stage-server.ts';
import { createHandler } from '../server/http.ts';
import { closer, keys, read as readKeys, source as asSource, sway } from '../examples/extensions/handheld/shake.ts';
import * as comfy from '../examples/extensions/comfyui/server.ts';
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

test('the code handed over imports only NSH, and has no network of its own', async () => {
  const { ctx, folder, shown } = await opened(['read_tsx'], ['api.example.com']);
  const load = shown.load!;
  assert.deepEqual(load.capabilities, { host: ['moga'] });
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

test('a view reaches the hosts accepted through MOGA, and not MOGA’s own server, which would run any operation', async (t) => {
  const seen: { url?: string; method?: string; headers: object; body: string }[] = [];
  const other = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    seen.push({ url: req.url, method: req.method, headers: req.headers, body });
    if (req.url === '/away') return void res.writeHead(302, { location: 'http://example.com/' }).end();
    if (req.url === '/picture') return void res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from([137, 80]));
    if (req.url === '/large') return void res.writeHead(200).end(Buffer.alloc(MAX_ANSWER + 1));
    if (req.url === '/slow') return;
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"a":1}');
  });
  const port = await listenFree(other);
  const { ctx, session } = await opened(['read_tsx'], ['127.0.0.1', '*.example.com']);
  const studio = await listen(createHandler(ctx.project, { registry, ctx }));
  t.after(() => [other, studio].forEach((s) => (s.closeAllConnections(), s.close())));
  await event(ctx, session, 1, 'ready');
  const at = `http://127.0.0.1:${port}`;
  const ask = async (input: object) =>
    (await call(ctx, session, 1, 'fetch', input)).value as { status: number; text?: string; base64?: string; headers: object };

  const r = await ask({ url: `${at}/a?b=c`, method: 'POST', body: 'é', headers: { 'x-key': 'k', host: 'elsewhere', 'X-Moga-Extension': '' } });
  assert.deepEqual([r.status, r.text], [200, '{"a":1}']);
  assert.deepEqual([seen[0]!.url, seen[0]!.method, seen[0]!.body], ['/a?b=c', 'POST', 'é']);
  assert.deepEqual(
    Object.entries(seen[0]!.headers).filter(([k]) => ['x-key', 'host', FROM_EXTENSION].includes(k)),
    [
      ['x-key', 'k'],
      [FROM_EXTENSION, '1'],
      ['host', `127.0.0.1:${port}`],
    ],
    'it may not say it is someone else',
  );
  assert.equal((await ask({ url: `${at}/picture` })).base64, 'iVA=');
  assert.equal((await ask({ url: `${at}/away` })).status, 302, 'a redirect is answered, not followed');
  await assert.rejects(ask({ url: `${at}/large` }), /larger than 16 MB/);

  const own = `http://127.0.0.1:${(studio.address() as AddressInfo).port}`;
  const anyone = await fetch(`${own}/api/ops/read_tsx`, { method: 'POST', body: JSON.stringify({ path: FILE }) });
  assert.equal(anyone.status, 200, 'a native client runs any operation');
  assert.equal((await ask({ url: `${own}/api/ops/read_tsx`, method: 'POST', body: JSON.stringify({ path: FILE }) })).status, 403);

  for (const url of [
    `http://localhost:${port}/`,
    'http://example.com/',
    'http://127.0.0.1.example.org/',
    'file:///etc/hosts',
    'http://me:pw@127.0.0.1/',
    'x',
    7,
  ])
    await assert.rejects(ask({ url }), /may not reach this address/, String(url));
  assert.equal(seen.length, 4, 'nothing refused was sent');

  const waiting = assert.rejects(ask({ url: `${at}/slow` }));
  await until(() => seen.length === 5);
  await runRpcOperation('disable_extension', { id: ID }, ctx);
  await waiting;
});

test('a name that leads to this computer is refused, unless it is localhost', async () => {
  for (const a of ['127.0.0.1', '127.8.8.8', '::1', '::ffff:127.0.0.1', '0.0.0.0', '169.254.169.254', 'fe80::1']) assert.equal(isHere(a), true, a);
  for (const a of ['93.184.216.34', '192.168.1.4', '2606:2800:220:1::1']) assert.equal(isHere(a), false, a);
  const real = dns.lookup;
  (dns as { lookup: unknown }).lookup = (_: string, __: object, done: (e: null, f: object[]) => void) => done(null, [{ address: '127.0.0.1', family: 4 }]);
  try {
    await assert.rejects(send(['api.example.com'], { url: 'http://api.example.com/' }, new AbortController().signal), /another name of this computer/);
  } finally {
    dns.lookup = real;
  }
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

test('a view may add and delete elements of the compositions, each one undo; a panel may not ask to', async () => {
  const EDIT = ['read_tsx', 'edit_tsx', 'write_tsx_nodes'];
  const { ctx, session } = await opened(EDIT);
  await event(ctx, session, 1, 'ready');
  const before = source(ctx);
  const root = ((await runOperation('read_tsx', { path: FILE }, ctx)) as { tree: { root: { id: string }[] } }).tree.root[0]!.id;
  const add = { edit: 'add', parent: root, at: 0, element: { tag: 'Rect', id: 'mine', attrs: { w: '{10}' } } };
  await call(ctx, session, 1, 'edit_tsx', { path: FILE, edit: add });
  assert.match(source(ctx), /<Rect id="mine" w=\{10\} \/>/);
  await runOperation('undo', {}, ctx);
  assert.equal(source(ctx), before);
  for (const input of [
    { path: '../x.tsx', edit: add },
    { path: FILE, edit: add, message: 'hidden' },
  ])
    await assert.rejects(call(ctx, session, 1, 'edit_tsx', input), /may not do this/);
  await assert.rejects(call(ctx, session, 1, 'write_tsx_nodes', { path: 'moga.json', layer: null, edit: {} }), /may not do this/);

  const panel = extension({ grants: { operations: EDIT } });
  await assert.rejects(runRpcOperation('install_extension', { path: panel }, ctx), /is for views/);
  // one with both: its panel's lease still reaches only what the person bound
  const lease = openLease(ID, ctx.project.dir);
  await assert.rejects(runAsExtension(lease, 'edit_tsx', { path: FILE, edit: add }, ctx), /may not do this/);
});

test('the handheld example starts where the element is, and its camera never shows past the picture’s edge', () => {
  for (const [amount, speed] of [
    [0.5, 0.5],
    [1.6, 1],
    [6, 2.5],
  ] as const)
    for (let seed = 1; seed <= 5; seed++) {
      const look = { amount, speed, seed };
      const k = keys(look, { x: 480, y: 270, turn: 3 }, 960, 4);
      assert.deepEqual(
        [k.x[0], k.y[0], k.turn[0]],
        [
          { at: 0, value: 480 },
          { at: 0, value: 270 },
          { at: 0, value: 3 },
        ],
      );
      assert.equal(k.x.at(-1)!.at, 4);
      assert.deepEqual(readKeys(asSource(k.x), 0), k.x, 'what it wrote is known again');
      const tall = 540 / 960;
      const zoom = closer(look, 4, tall);
      for (let t = 0; t <= 4; t += 1 / 30) {
        const s = sway(look, t);
        const r = (s.turn * Math.PI) / 180;
        for (const [x, y] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ] as const) {
          const [cx, cy] = [(x * 0.5) / zoom, (y * 0.5 * tall) / zoom];
          assert.ok(
            Math.abs(s.x + cx * Math.cos(r) - cy * Math.sin(r)) <= 0.5 + 2e-3 && Math.abs(s.y + cx * Math.sin(r) + cy * Math.cos(r)) <= tall / 2 + 2e-3,
          );
        }
      }
    }
  assert.equal(readKeys('{[{ at: 0, value: 1, ease: "out" }]}', 0), null, 'the person’s own animation is left alone');
});

test('the ease example changes only the ease of the keyframes it may, and what it writes is a composition', async () => {
  const soft: [number, number, number, number] = [0.42, 0, 0.58, 1];
  const keys = '{[{ at: 0, value: 0 }, { at: 1, value: 9, ease: "out" }, { at: 2, value: 3, spring: { bounce: 0.3, duration: 0.8 } }]}';
  assert.equal(eased(keys, soft, 2), '{[{ at: 0, value: 0 }, { at: 1, value: 9, ease: "out" }, { at: 2, value: 3, ease: [0.42, 0, 0.58, 1] }]}');
  const all = eased(keys, soft)!;
  assert.deepEqual(curveOf(stops(all)![1]), soft, 'it reads its own back');
  const { diagnostics } = await compileTsxSources('compositions/a.tsx', {
    'compositions/a.tsx': `export default (
  <Composition id="a" width={96} height={54} fps={30} duration={3}>
    <Rect id="r" w={9} h={9} x=${all} fill=${eased('{[{ at: 0, value: "#ffffff" }, { at: 1, value: "#000000" }]}', soft)} />
  </Composition>
);
`,
  });
  assert.deepEqual(
    diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  // a held segment and one timed with handles are the person's; the one after a held one is not
  assert.deepEqual(segments(stops('{[{ at: 0, value: 0 }, { at: 1, value: 5, ease: "hold" }, { at: 2, value: 9 }]}')!), [2]);
  assert.deepEqual(segments(stops('{[{ at: 0, value: 0, out: [0.3, 0] }, { at: 1, value: 1, ease: "bezier", in: [-0.3, 0] }]}')!), []);
  for (const other of ['{320}', '{Math.sin(3)}', '{[{ at: 0, value: "a, {b" }, { at: 1, value: "b" }]}', '{[{ at: 0, value: true }, { at: 1, value: false }]}'])
    assert.equal(eased(other, soft), null, other);
});

test('bring_media brings a picture in from an accepted host, one undo, and nothing else', async (t) => {
  const picture = fs.readFileSync(path.join(import.meta.dirname, '..', 'studio', 'art', 'app-icon.png'));
  const service = http.createServer((req, res) => {
    const u = new URL(req.url!, 'http://x');
    if (u.pathname === '/view') return void res.writeHead(200, { 'content-type': 'image/png' }).end(picture);
    if (u.pathname === '/away') return void res.writeHead(302, { location: '/view' }).end();
    if (u.pathname === '/empty') return void res.writeHead(200).end();
    res.writeHead(404).end();
  });
  const at = `http://127.0.0.1:${await listenFree(service)}`;
  t.after(() => (service.closeAllConnections(), service.close()));
  const { ctx, session } = await opened(['bring_media'], ['127.0.0.1']);
  await event(ctx, session, 1, 'ready');
  const bring = async (input: object) => (await call(ctx, session, 1, 'bring_media', input)).value as { kind: string; src: string };
  const media = () => fs.readdirSync(path.join(ctx.project.dir, 'media')).filter((f) => f.startsWith('made'));

  const first = await bring({ url: `${at}/view`, name: 'made.png' });
  assert.deepEqual(first, { kind: 'image', src: 'media/made.png' });
  assert.deepEqual(fs.readFileSync(path.join(ctx.project.dir, first.src)), picture);
  assert.equal((await bring({ url: `${at}/view`, name: 'made.png' })).src, 'media/made-2.png', 'a file that is there stays');

  for (const [input, says] of [
    [{ url: 'http://example.com/a.png', name: 'made.png' }, /may not do this/],
    [{ url: `${at}/view`, name: 'made.png', folder: 'x' }, /may not do this/],
    [{ url: `${at}/view`, name: '../made.png' }, /name/],
    [{ url: `${at}/view`, name: 'made.sh' }, /not a picture, a video or a sound/],
    [{ url: `${at}/away`, name: 'made.png' }, /answered 302/],
    [{ url: `${at}/none`, name: 'made.png' }, /answered 404/],
    [{ url: `${at}/empty`, name: 'made.png' }, /empty file/],
  ] as const)
    await assert.rejects(bring(input), says, JSON.stringify(input));
  assert.deepEqual(media().sort(), ['made-2.png', 'made.png']);
  assert.deepEqual(
    fs.readdirSync(path.join(home(), 'downloads')).filter((f) => f.startsWith('x-')),
    [],
    'no part is left',
  );
  await assert.rejects(runOperation('bring_media', { url: `${at}/view`, name: 'made.png' }, ctx), /for the view of an extension/);

  const none = extension(asks(['bring_media']));
  await assert.rejects(runRpcOperation('install_extension', { path: none }, ctx), /needs the hosts/);
});

test('the ComfyUI example reads a server’s history, its texts and why it refused', () => {
  const graph = {
    3: { class_type: 'KSampler', inputs: { seed: 5, steps: 20, model: ['4', 0] } },
    6: { class_type: 'CLIPTextEncode', inputs: { text: 'a red fox', clip: ['4', 1] }, _meta: { title: 'Positive' } },
  };
  const other = { ...graph, 3: { ...graph[3], inputs: { ...graph[3].inputs, seed: 9 } } };
  const made = { filename: 'a b&c.png', subfolder: '', type: 'output' };
  const history = {
    a: { prompt: [1, 'a', graph], outputs: { 9: { images: [made, { ...made, type: 'temp' }], animated: [false] } }, status: { status_str: 'success' } },
    b: { prompt: [2, 'b', other], outputs: {}, status: { status_str: 'error', messages: [['execution_error', { exception_message: 'out of memory\n' }]] } },
  } as unknown as Parameters<typeof comfy.runs>[0];
  assert.deepEqual(
    comfy.runs(history).map((r) => [r.id, r.name]),
    [['b', 'a red fox']],
    'the same workflow with another seed is one',
  );
  assert.deepEqual(comfy.stateOf(history, 'a'), { done: true, made: [made] });
  assert.deepEqual(comfy.stateOf(history, 'b'), { done: true, made: [], error: 'out of memory' });
  assert.deepEqual(comfy.stateOf(history, 'c'), { done: false });
  assert.deepEqual(comfy.changed(graph, { '6.text': 'a blue fox' }, 77), {
    3: { class_type: 'KSampler', inputs: { seed: 77, steps: 20, model: ['4', 0] } },
    6: { ...graph[6], inputs: { text: 'a blue fox', clip: ['4', 1] } },
  });
  assert.equal(
    comfy.refused({ error: { message: 'Bad' }, node_errors: { 4: { errors: [{ message: 'Value not in list', details: 'ckpt: x' }] } } }),
    'Value not in list: ckpt: x',
  );
  assert.equal(comfy.fileUrl('http://h', made), 'http://h/view?filename=a%20b%26c.png&subfolder=&type=output');
});
