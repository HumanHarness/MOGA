// A 0.3.0 copy cannot put a 1.0 composition on disk. Its next restart after a conversion
// used to delete the file for all copies (#1508).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { Room, type FromRoom, type ToRoom } from '../hub/room.ts';
import { applyFor } from '../hub/room-apply.ts';
import { LiveSync, type Agreed } from '../ops/live-sync.ts';
import { memoryRoom, project, settle, virtualClock } from './live-room.ts';

virtualClock();

const file = 'compositions/main.tsx';
const old = 'compositions/main.json';
const text = 'export default <Composition id="main" width={640} height={480} duration={2} fps={30} />;';
const who = { id: 'u1', admin: false };
const projectFiles = true;
const update = /Update MOGA/;

// Exercise the actual socket attachments, including hibernation and a copy already editing when the room changes.
test('conversion stops older clients before the JSON removal, including sockets surviving a restart', async () => {
  const store = new Map<string, unknown>([['meta', { id: 'pjsynccompat0000000001', owner: 'u1', name: 'p', latest: null, updated: '', life: 'live' }]]);
  const storage = {
    get: async (k: string) => store.get(k),
    list: async ({ prefix }: { prefix: string }) => new Map([...store].filter(([key]) => key.startsWith(prefix))),
    put: async (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) store.set(k, v);
    },
    delete: async (keys: string[]) => keys.filter((key) => store.delete(key)).length,
  };
  const socket = (id: string) => {
    let att: unknown = { id, who: null, device: null };
    const messages: FromRoom[] = [];
    return {
      messages,
      send: (data: string) => messages.push(JSON.parse(data) as FromRoom),
      close() {},
      serializeAttachment: (v: unknown) => {
        att = structuredClone(v);
      },
      deserializeAttachment: () => structuredClone(att),
    };
  };
  const a = socket('a'),
    b = socket('b');
  const wake = () => new Room({ acceptWebSocket() {}, getWebSockets: () => [a, b], storage } as never, { HUB_ADMIN_TOKEN: 'secret' } as never);
  let hub = wake();
  const say = async (ws: typeof a, m: ToRoom) => {
    await hub.webSocketMessage(ws, JSON.stringify(m));
    return ws.messages.at(-1);
  };
  const legacy = { t: 'hello', token: 'secret', keys: true, born: true, copy: 'copy-json', seq: 0 } as const;
  assert.equal((await say(b, legacy))?.t, 'state');
  assert.equal((await say(b, { t: 'change', seq: 1, changes: [{ file: old, path: [], value: {} }] }))?.t, 'applied');
  assert.equal((await say(a, { ...legacy, copy: 'copy-newer', projectFiles }))?.t, 'state');
  hub = wake();
  const before = b.messages.length;
  assert.equal(
    (
      await say(a, {
        t: 'change',
        projectFiles,
        seq: 1,
        changes: [
          { file: old, path: [], del: true },
          { file, path: [], value: text },
        ],
      })
    )?.t,
    'applied',
  );
  assert.equal(b.messages.length, before + 1);
  assert.match(JSON.stringify(b.messages.at(-1)), update);
  assert.equal((await say(b, { t: 'change', seq: 2, changes: [{ file, path: [], del: true }] }))?.t, 'error');
  hub = wake();
  assert.match(JSON.stringify(await say(b, { ...legacy, rev: 1, seq: 2 })), update);
  const fresh = await say(a, { t: 'resync', projectFiles });
  assert.equal(fresh?.t, 'state');
  assert.deepEqual(fresh.files, { [file]: text });
  assert.equal(fresh.rev, 2);
});

test('an incompatible write cannot cross a conversion, even with no socket history or in a mixed batch', async () => {
  const room = memoryRoom();
  const legacy = () => room.core.receive('old', who, { t: 'hello', rev: 0 });
  assert.equal((await legacy())[0]?.msg.t, 'catchup');
  const del = { file, path: [], del: true as const };
  const write = () => room.core.receive('old', who, { t: 'change', seq: 2, changes: [del, { file: old, path: [], value: {} }] });
  const hub = await applyFor(room.core, { who, changes: [{ file, path: [], value: text }] });
  assert.deepEqual(hub.said, { rev: 1, dropped: 0 });
  room.restart();
  assert.match(JSON.stringify((await write())[0]?.msg), update);
  assert.match(JSON.stringify((await room.core.receive('old', who, { t: 'resync' }))[0]?.msg), update);
  assert.match(JSON.stringify((await legacy())[0]?.msg), update);
  assert.equal(room.saved.rev, 1);
  assert.deepEqual(room.saved.files, { [file]: text });
  await room.core.receive('modern', who, { t: 'change', projectFiles, seq: 2, changes: [del] });
  assert.deepEqual(room.saved.files, {});
  assert.equal((await legacy())[0]?.msg.t, 'state', 'an incompatible intermediate revision must not be replayed');
});

test('1.0 sources other than compositions require support, too', async () => {
  const hash = createHash('sha256').update(text).digest('hex');
  for (const rel of [
    'packages/@moga/launch/title.tsx',
    'presets/style.layer.tsx',
    'components/title.tsx',
    'brand.tokens.json',
    `.branches/objects/${hash}.txt`,
  ]) {
    const room = memoryRoom();
    await applyFor(room.core, { who, changes: [{ file: rel, path: [], value: text }] });
    const [hello] = await room.core.receive('old', who, { t: 'hello' });
    assert.match(JSON.stringify(hello?.msg), update, rel);
  }
});

test('upgrade recovers files a legacy copy never materialized, keeps other offline work and permits later deliberate offline removal', async (t) => {
  const room = memoryRoom();
  const src = project({ 'moga.json': { name: 'P' }, [file]: text });
  const connect = () => room.connect('good');
  const opts = { connect, token: () => 'good', gather: 0 };
  const a = new LiveSync(src, 'room', opts).start();
  t.after(() => a.stop());
  await settle();
  assert.ok(room.saved.files[file]);
  const legacy: Agreed = { rev: room.saved.rev, files: structuredClone(room.saved.files) };
  const dir = project({ 'moga.json': { name: 'edited offline' } });
  const target = path.join(dir, file);
  let saved: Agreed | undefined;
  const b = new LiveSync(dir, 'room', {
    ...opts,
    agreed: legacy,
    onAgreed: (x) => {
      saved = structuredClone(x);
    },
  }).start();
  t.after(() => b.stop());
  await settle();
  assert.equal(b.state, 'live');
  assert.equal(fs.readFileSync(target, 'utf8'), fs.readFileSync(path.join(src, file), 'utf8'));
  assert.deepEqual(room.saved.files['moga.json'], { name: 'edited offline' });
  b.stop();
  assert.ok(saved?.projectFiles);
  fs.unlinkSync(target);
  const upgraded = new LiveSync(dir, 'room', { ...opts, agreed: saved }).start();
  t.after(() => upgraded.stop());
  await settle();
  assert.equal(upgraded.state, 'live');
  assert.equal(fs.existsSync(path.join(src, file)), false);
  assert.equal(room.saved.files[file], undefined);
});
