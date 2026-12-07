// A project opened from a public link follows its room as a viewer (docs/decisions/hub.md#public-shares): it says
// hello with the link's token and no account, takes the room's project whole, writes each change the owner makes, and
// sends nothing of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import type { FromRoom } from '../hub/room.ts';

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
