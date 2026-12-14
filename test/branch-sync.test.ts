// Independent projects on disk, a local snapshot Hub and live copies talking to the same RoomCore as production.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test, type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { branchHash } from '../core/branch-file.ts';
import { parseFile, type Change } from '../core/sync-patch.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { seedPerson, seedSession } from '../hub/people.ts';
import type { Env } from '../hub/worker.ts';
import { manifestOf, scan, writeInto } from '../ops/cloud.ts';
import { createContext } from '../ops/context.ts';
import { LiveSync, setLiveSync, writes, type Agreed } from '../ops/live-sync.ts';
import { registry } from '../ops/registry.ts';
import { REPO } from './helpers.ts';
import { memoryRoom, project, settle } from './live-room.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
process.env.MOGA_HOME = home;
process.env.MOGA_HUB_URL = 'http://127.0.0.1:1';
process.env.MOGA_HUB_TOKEN = 'mh_user_ana.' + '0'.repeat(64);
after(() => fs.rmSync(home, { recursive: true, force: true }));

const entry = 'compositions/main.tsx';
const source = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');
const hash = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const fixture = () => project({ 'moga.json': { name: 'Sync branches' }, [entry]: source });
const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
const snapshot = async (dir: string) => (await run(dir, 'snapshot', { name: 'Start' })).id as string;
const edit = async (dir: string, branch: string, expected: string, radius: number) => {
  const r = await run(dir, 'set_branch_attr', { branch, expected, path: entry, element: 'bar', attr: 'radius', value: '{' + radius + '}' });
  return r.head as string;
};
const fork = async (dir: string, branch: string, base: string, radius: number) => {
  await run(dir, 'fork_branch', { branch, base });
  return edit(dir, branch, base, radius);
};
const read = async (dir: string, branch: string, version: string) => (await run(dir, 'read_branch', { branch, version, path: entry })).files[entry] as string;

async function legacy(dir: string) {
  const base = await snapshot(dir);
  const branch = 'Original';
  const folder = path.join(dir, 'history/branches');
  fs.mkdirSync(path.join(folder, 'objects'), { recursive: true });
  const text = source.replace('radius={30}', 'radius={14}');
  fs.writeFileSync(path.join(folder, 'objects', hash(text)), text);
  fs.writeFileSync(path.join(folder, hash(branch) + '.json'), JSON.stringify({ branch, base, edits: [{ path: entry, hash: hash(text) }] }));
  return { base, branch, text, version: hash(JSON.stringify([base, entry, hash(text)])) };
}

function connect(t: TestContext, room: ReturnType<typeof memoryRoom>, dir: string) {
  let agreed: Agreed | undefined;
  const start = () =>
    new LiveSync(dir, 'test-room', {
      token: () => 'good',
      connect: () => room.connect('good'),
      gather: 0,
      agreed,
      onAgreed: (s) => {
        agreed = structuredClone(s);
      },
    }).start();
  let copy = start();
  const unwatch = writes.watch(dir, (file) => copy.noteWrite(file));
  t.after(() => {
    unwatch();
    copy.stop();
  });
  return {
    stop: () => copy.stop(),
    restart: () => {
      copy = start();
    },
    status: () => copy.status(),
    note: (file: string) => copy.noteWrite(file),
  };
}

test('cloud_save migrates local branches and cloud_open restores them. Offline edits are united on pull and auto save', async (t) => {
  const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
  const { server, url } = await serve(env);
  t.after(() => {
    server.close();
  });
  process.env.MOGA_HUB_URL = url;
  await seedPerson(env, 'user_ana', 'Ana', null);
  await seedSession(env, 'user_ana', process.env.MOGA_HUB_TOKEN!);
  const a = fixture();
  const old = await legacy(a);
  const saved = await run(a, 'cloud_save');
  const id = (await run(a, 'cloud_sync_status')).project;
  const b = (await run(a, 'cloud_open', { id, name: 'Laptop' })).dir;
  assert.ok(saved.snapshot);
  assert.ok(!fs.existsSync(path.join(b, 'history/branches')));
  assert.equal(await read(b, old.branch, old.version), old.text);
  const x = await edit(a, old.branch, old.version, 15);
  const y = await edit(b, old.branch, old.version, 16);
  await run(a, 'cloud_save');
  assert.equal((await run(b, 'cloud_sync')).state, 'pulled');
  const missing = `.branches/objects/${hash(old.text)}.txt`;
  fs.unlinkSync(path.join(a, missing));
  await assert.rejects(run(a, 'cloud_save'), /Missing branch dependency/);
  const pulled = await run(a, 'cloud_pull');
  assert.ok(pulled.updated.includes(missing));
  assert.deepEqual(pulled.removed, []);
  for (const dir of [a, b]) {
    assert.match(await read(dir, old.branch, x), /radius=\{15\}/);
    assert.match(await read(dir, old.branch, y), /radius=\{16\}/);
    assert.equal(await read(dir, old.branch, old.version), old.text);
  }
});

test('a live room carries exact branch sources, never local history. Pre-existing, connected and offline forks all survive', async (t) => {
  const room = memoryRoom();
  const a = fixture();
  const old = await legacy(a);
  const host = connect(t, room, a);
  await settle();
  assert.equal(room.saved.files[`.branches/objects/${hash(old.text)}.txt`], old.text);
  const b = fixture();
  const b1 = await fork(b, 'B', await snapshot(b), 22);
  const guest = connect(t, room, b);
  await settle();
  assert.match(await read(a, 'B', b1), /radius=\{22\}/);
  assert.equal(await read(b, old.branch, old.version), old.text);
  const c1 = await fork(a, 'C', old.base, 33);
  await settle();
  assert.match(await read(b, 'C', c1), /radius=\{33\}/);
  guest.stop();
  const b2 = await edit(b, 'B', b1, 23);
  const d1 = await fork(a, 'D + 蓝', old.base, 44);
  await settle();
  guest.restart();
  await settle();
  assert.match(await read(a, 'B', b2), /radius=\{23\}/);
  assert.match(await read(b, 'D + 蓝', d1), /radius=\{44\}/);
  assert.equal(host.status().rev, guest.status().rev);
  const fresh = project({});
  connect(t, room, fresh);
  await settle();
  assert.equal(fs.existsSync(path.join(fresh, 'history/commits.jsonl')), false);
  const compare = [
    [old.branch, old.version],
    ['B', b1],
    ['C', c1],
    ['D + 蓝', d1],
  ].map(([branch, version]) => ({ composition: 'main', branch, version }));
  await run(fresh, 'show_in_studio', { compare, t: 1.5 });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fresh, 'out/show.json'), 'utf8')).compare, compare);
  for (const [rel, v] of Object.entries(room.saved.files)) {
    assert.ok(!rel.startsWith('history/'));
    if (!rel.startsWith('.branches/')) continue;
    assert.equal(typeof v, 'string');
    assert.equal(hash(v as string), branchHash(rel));
    for (const dir of [a, b, fresh]) assert.equal(fs.readFileSync(path.join(dir, rel), 'utf8'), v);
  }
});

test('removing a local file cannot delete it in another copy and the room rejects a forged record or partial update', async (t) => {
  const room = memoryRoom();
  const a = fixture();
  const base = await snapshot(a);
  await fork(a, 'A', base, 40);
  const host = connect(t, room, a);
  await settle();
  const file = Object.keys(room.saved.files).find((rel) => rel.startsWith('.branches/records/'))!;
  const text = room.saved.files[file];
  const rev = room.saved.rev;
  fs.unlinkSync(path.join(a, file));
  host.note(path.join(a, file));
  await settle();
  assert.equal(fs.readFileSync(path.join(a, file), 'utf8'), text);
  const invalid: Change[] = [
    { file, path: [], del: true },
    { file, path: [], value: 'other bytes' },
    { file, path: ['branch'], value: 'renamed' },
    { file, path: [], value: { $bytes: { size: 0 } } },
  ];
  for (const change of invalid) {
    const [reply] = await room.core.receive('writer', { id: 'u1', admin: false }, { t: 'change', seq: 1, changes: [change] });
    assert.equal(reply?.msg.t, 'error');
  }
  assert.equal(room.saved.rev, rev);
  assert.equal(room.saved.files[file], text);
});

test('private branch files stay private on a room switch. An empty project may join normally', async () => {
  const a = fixture();
  await legacy(a);
  await assert.rejects(setLiveSync(a, true, 'other-room'), /cloud_open/);
  assert.equal((await setLiveSync(fixture(), true, 'other-room')).state, 'on');
});

test('snapshots omit temporary files, reject damaged content and preserve the exact JSON bytes', () => {
  const text = '{"branch":"B"}';
  const file = `.branches/records/${hash(text)}.json`;
  const dir = project({ 'moga.json': {}, [file]: text, [file + '.tmp']: 'writing', '.branches/private': 'local only' });
  assert.equal(parseFile(file, text), text);
  assert.equal(parseFile('/storage/projects/film/' + file, text), text);
  assert.deepEqual(
    scan(dir)
      .entries.map((e) => e.rel)
      .filter((rel) => rel.startsWith('.branches/')),
    [file],
  );
  assert.throws(() => writeInto(dir, file, new TextEncoder().encode('wrong')), /Invalid branch/);
  fs.writeFileSync(path.join(dir, file), 'wrong');
  assert.throws(() => manifestOf(dir, 'Broken'), /hash mismatch/);
});

test('a separate MCP process can fork and edit in the watched folder while the second copy is connected', async (t) => {
  const room = memoryRoom();
  const a = fixture();
  const base = await snapshot(a);
  connect(t, room, a);
  await settle();
  const b = project({});
  connect(t, room, b);
  await settle();
  const client = new Client({ name: 'branch-sync-test', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', a],
      env: { MOGA_HOME: process.env.MOGA_HOME!, MOGA_KEY_STORE: 'file', MOGA_ANALYTICS: '0', MOGA_MCP_TOOLS: 'all' },
    }),
  );
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0]!.text;
    assert.ok(!result.isError, text);
    return JSON.parse(text) as { head: string };
  };
  const branch = 'MCP';
  await call('fork_branch', { branch, base });
  const { head } = await call('set_branch_attr', { branch, expected: base, path: entry, element: 'bar', attr: 'radius', value: '{19}' });
  await t.waitFor(async () => assert.match(await read(b, branch, head), /radius=\{19\}/), { timeout: 10_000, interval: 100 });
});

test('a broken legacy dependency is reported without stopping unrelated live edits', async (t) => {
  const room = memoryRoom();
  const dir = fixture();
  const old = await legacy(dir);
  fs.unlinkSync(path.join(dir, 'history/branches/objects', hash(old.text)));
  const copy = connect(t, room, dir);
  await settle();
  assert.equal(copy.status().state, 'live');
  assert.match(copy.status().error ?? '', /branches/);
  const file = path.join(dir, 'README.md');
  fs.writeFileSync(file, 'still connected');
  copy.note(file);
  await settle();
  assert.equal(room.saved.files['README.md'], 'still connected');
  assert.throws(() => manifestOf(dir, 'Broken'), /branch object/);
});
