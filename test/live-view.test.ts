// A project opened from a public link follows its room as a viewer (docs/decisions/hub.md#public-shares): it says
// hello with the link's token and no account, takes the room's project whole, writes each change the owner makes, and
// sends nothing of its own. A project of an older format is converted in it too, on this computer alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import type { FromRoom } from '../hub/room.ts';
import { FORMAT } from '../core/format-version.ts';
import { diffFiles, formatFile, parseFile, type Files } from '../core/sync-patch.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));
};

test('a viewer joins with the link, takes the room whole, follows its changes and sends nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-view-'));
  const view = {
    hub: 'https://hub.example',
    token: 'sh_abcdefghijklmnopqrstuv',
    project: 'pjroom0001',
    name: 'Launch',
    include: [],
    allow_copy: false,
    allow_download: false,
  };
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Old', view }));
  const config = () => JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'));
  const said: Record<string, unknown>[] = [];
  let socket: Socket | null = null;
  const tell = (m: FromRoom) => socket!.onmessage?.({ data: JSON.stringify(m) });
  const sync = new LiveSync(dir, 'pjroom0001', {
    token: () => 'an account it must not use',
    share: 'sh_abcdefghijklmnopqrstuv',
    gather: 0,
    connect: () => {
      socket = { onopen: null, onmessage: null, onclose: null, onerror: null, close: () => {}, send: (t) => said.push(JSON.parse(t)) };
      setTimeout(() => socket!.onopen?.(), 0);
      return socket;
    },
  }).start();
  await settle();
  assert.equal(said[0]!.t, 'hello');
  assert.equal(said[0]!.share, 'sh_abcdefghijklmnopqrstuv');
  assert.equal('token' in said[0]!, false);

  tell({ t: 'state', you: 'v1', rev: 3, keys: true, files: { 'moga.json': { name: 'Launch' }, 'compositions/main.json': { layers: [] } } } as FromRoom);
  await settle();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'compositions/main.json'), 'utf8')), { layers: [] });
  // the room's moga.json has no `view`: this computer's mark that the copy is a view stays, so it stays read-only
  assert.deepEqual(config(), { name: 'Launch', view });

  tell({ t: 'applied', rev: 4, by: 'owner', seq: 0, changes: [{ file: 'compositions/main.json', path: ['layers'], value: [{ id: 'a' }] }] } as FromRoom);
  await settle();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'compositions/main.json'), 'utf8')), { layers: [{ id: 'a' }] });
  tell({ t: 'applied', rev: 5, by: 'owner', seq: 1, changes: [{ file: 'moga.json', path: ['name'], value: 'Launch 2' }] } as FromRoom);
  await settle();
  assert.deepEqual(config(), { name: 'Launch 2', view });

  // a write here (it cannot happen through MOGA, which refuses changes in a view) is never sent
  fs.writeFileSync(path.join(dir, 'compositions/main.json'), JSON.stringify({ layers: [{ id: 'mine' }] }));
  sync.noteWrite(path.join(dir, 'compositions/main.json'));
  await settle();
  assert.deepEqual(
    said.map((m) => m.t),
    ['hello'],
  );
  sync.stop();
});

const film = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={8}>
    <Group id="card" start={1} duration={4} x={100}>
      <Rect id="plate" w={200} h={100} x={100} y={200} fill="#6b4f8a" />
      <Rect id="line" w={200} h={4} x={100} y={260} fill="#6b4f8a" />
    </Group>
  </Composition>
);
`;

test('a view of a project in an older format is shown in this one, follows its owner, and sends nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-view-'));
  const view = { hub: 'https://hub.example', token: 'sh_abcdefghijklmnopqrstuv', project: 'pjroom0002', name: 'Launch', include: [] };
  const rel = 'compositions/film.tsx';
  let files: Files = { 'moga.json': { name: 'Launch', format: '2.0' }, [rel]: parseFile(rel, film) };
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ ...(files['moga.json'] as object), view }));
  fs.writeFileSync(path.join(dir, rel), formatFile(rel, files[rel]!));
  const said: Record<string, unknown>[] = [];
  let socket: Socket | null = null;
  const tell = (m: FromRoom) => socket!.onmessage?.({ data: JSON.stringify(m) });
  const sync = new LiveSync(dir, 'pjroom0002', {
    token: () => undefined,
    share: view.token,
    gather: 0,
    connect: () => {
      socket = { onopen: null, onmessage: null, onclose: null, onerror: null, close: () => {}, send: (t) => said.push(JSON.parse(t)) };
      setTimeout(() => socket!.onopen?.(), 0);
      return socket;
    },
  }).start();
  await settle();
  tell({ t: 'state', you: 'v1', rev: 3, keys: true, files } as FromRoom);
  await settle();

  const ctx = createContext(dir, { opened: true });
  await registry.run('timeline', { composition: 'film' }, ctx);
  const now = () =>
    ['compositions', 'components']
      .filter((d) => fs.existsSync(path.join(dir, d)))
      .flatMap((d) => (fs.readdirSync(path.join(dir, d), { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx')).map((f) => path.join(dir, d, f)))
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('\n');
  const config = () => JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8'));
  assert.deepEqual([config().format, config().view.token], [FORMAT, view.token]);
  assert.doesNotMatch(now(), /<Group[^>]* start=/);
  await assert.rejects(registry.run('set_param', { composition: 'film', element: 'plate', name: 'x', value: 5 }, ctx), /view of a public link/);

  // the owner, on a computer that still writes the older format
  const edited = { ...files, [rel]: parseFile(rel, film.replace('fill="#6b4f8a" />\n      <Rect id="line"', 'fill="#00ff00" />\n      <Rect id="line"')) };
  tell({ t: 'applied', rev: 4, by: 'owner', seq: 0, changes: diffFiles(files, edited) } as FromRoom);
  files = edited;
  await settle();
  assert.match(now(), /id="plate"[^>]*#00ff00/);
  assert.doesNotMatch(now(), /<Group[^>]* start=/);
  assert.equal(config().format, FORMAT);
  assert.equal((await compileTsx(dir, rel)).diagnostics.filter((d) => d.severity === 'error').length, 0);
  assert.deepEqual(
    said.map((m) => m.t),
    ['hello'],
  );
  sync.stop();
});
