// A copy past its plan's device limit (hub/room.ts lets it join as a reader): it sends nothing, notes included, keeps
// what changed here until the room lets it edit again, and says why (status read). Against a socket in memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import { READ_ONLY_MOVED, type FromRoom, type ToRoom } from '../core/sync-patch.ts';

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));
};

test('a reader sends nothing, notes included, and all of it once it edits again', async () => {
  const comp = { meta: { title: 'Launch' }, scenes: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-read-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'P' }));
  fs.writeFileSync(path.join(dir, 'compositions/main.json'), JSON.stringify(comp));
  const files = { 'moga.json': { name: 'P' }, 'compositions/main.json': comp };
  const sent: ToRoom[] = [];
  let sock!: Socket;
  const say = (m: FromRoom) => setTimeout(() => sock.onmessage?.({ data: JSON.stringify(m) }), 0);
  let rev = 1;
  const sync = new LiveSync(dir, 'room-read', {
    token: () => 'good',
    gather: 0,
    connect: () => {
      sock = {
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        close: () => {},
        send: (text) => {
          const m = JSON.parse(text) as ToRoom;
          sent.push(m);
          if (m.t === 'hello') {
            say({ t: 'read', limit: 1 });
            say({ t: 'state', you: 'c1', rev, files, last: 0, keys: true });
          }
          if (m.t === 'change') say({ t: 'applied', rev: ++rev, by: 'c1', seq: m.seq, changes: m.changes });
        },
      };
      setTimeout(() => sock.onopen?.(), 0);
      return sock;
    },
  });
  sync.start();
  await settle();
  assert.match(sync.status().read ?? '', /only views it and changes nothing, notes included/);

  const put = (f: string, v: unknown) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
    sync.noteWrite(path.join(dir, f));
  };
  put('compositions/main.json', { ...comp, meta: { title: 'Changed' } });
  put('library/examples/n1.json', { id: 'n1', note: 'bigger title' });
  await settle();
  const changed = () => sent.flatMap((m) => (m.t === 'change' ? m.changes.map((c) => c.file) : []));
  assert.deepEqual(changed(), [], 'nothing, the note neither');

  // its own sign-in edits from another network now: it says that, never a plan full of devices
  say({ t: 'read', limit: 5, moved: true });
  await settle();
  assert.equal(sync.status().read, READ_ONLY_MOVED);
  assert.doesNotMatch(sync.status().read ?? '', /open on \d+ device/);

  // a device closed the project: this one edits again, and what waited goes
  say({ t: 'read', limit: null });
  await settle();
  assert.equal(sync.status().read, undefined);
  assert.ok(changed().includes('compositions/main.json'));
  assert.ok(changed().includes('library/examples/n1.json'), 'the note goes too');
  sync.stop();
});
