// A pre-upgrade room allowed two processes to share copy and seq. Neither socket needs to survive deployment.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editor, fixture } from './room-fixture.ts';
import fs from 'node:fs';
import { LiveSync, type Socket } from '../ops/live-copy.ts';
import { project, virtualClock } from './live-room.ts';
import type { ToRoom } from '../hub/room.ts';
import { schedules } from './collaboration-seeds.ts';
import path from 'node:path';
import { Dropped } from '../ops/live-dropped.ts';

virtualClock();

const copy = 'copy-xxxxxxxx';
const key = 's:' + copy;
// a client that keeps its copy id on disk, so two processes may have shared it; it names its process
const hello = { t: 'hello', token: 'mh_' + editor + '.' + 'a'.repeat(64), copy, seq: 1, rev: 0, proc: 'kept-on-disk' } as const;
const write = (seq: number) => ({ t: 'change' as const, seq, changes: [{ file: 'moga.json', path: [], value: { name: 'edit' + seq } }] });

async function legacy() {
  const x = await fixture();
  const a = x.attach();
  await x.say(a, { ...hello, seq: 0 });
  await x.say(a, write(1));
  assert.equal(a.messages.at(-1)?.t, 'applied');
  // Exact persisted fields from the old Worker. No process attribution.
  await x.storage.put({ [key]: { who: editor, seq: 1, done: 1, at: Date.now() } });
  return { x, a };
}

for (const mode of ['history', 'snapshot', 'expired', 'expired with log']) {
  test('a lost legacy answer cannot settle the other sender through ' + mode, async () => {
    const { x, a } = await legacy();
    x.drop(a);
    if (mode.startsWith('expired')) x.storage.all.delete(key);
    if (mode === 'expired') x.storage.all.delete('l:000000000001');
    const request = mode === 'snapshot' ? { ...hello, rev: undefined } : hello;
    for (const keepUncertain of [undefined, true, undefined, true] as const) {
      x.wake();
      const s = x.attach();
      await x.say(s, { ...request, keepUncertain });
      if (keepUncertain) {
        assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'state', last: 0, forgot: true, files: { 'moga.json': { name: 'edit1' } } });
      } else {
        assert.equal(s.messages.length, 1);
        assert.partialDeepStrictEqual(s.messages[0], { t: 'error', code: 'upgrade' });
        assert.equal(s.deserializeAttachment().who, null);
      }
      x.drop(s);
    }
    assert.equal(x.storage.all.get('rev'), 1);
  });
}

test('a lone inherited socket cannot resync into a legacy receipt before hello', async () => {
  const { x, a } = await legacy();
  a.serializeAttachment({ ...a.deserializeAttachment(), fullProc: undefined });
  a.messages.length = 0;
  x.wake();
  await x.say(a, { t: 'resync' });
  assert.partialDeepStrictEqual(a.messages, [{ t: 'error', code: 'upgrade' }]);
  assert.equal(a.deserializeAttachment().who, null);
});

test('an up-to-date legacy writer resumes without a positive receipt and can send the next edit', async () => {
  const { x, a } = await legacy();
  x.drop(a);
  x.wake();
  const s = x.attach();
  await x.say(s, { ...hello, rev: 1 });
  assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'catchup', last: 0, applied: [] });
  await x.say(s, write(2));
  assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'applied', rev: 2, seq: 2 });
});

for (const name of ['different', 'edit1'])
  test('simulated process crash after snapshot replacement, before settling the copy record: ' + name, async (t) => {
    const { x, a } = await legacy();
    x.drop(a);
    const file = 'moga.json';
    const dir = project({ [file]: { name } });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const backup = dir + '/.moga/dropped/1/' + file;
    for (let attempt = 0; attempt < 3; attempt++) {
      x.wake();
      const remote = x.attach();
      const sent: ToRoom[] = [];
      const socket: Socket = {
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send(text) {
          sent.push(JSON.parse(text));
        },
        close() {},
      };
      // Restore the last durable checkpoint after a crash at each of the first two settlements.
      const sync = new LiveSync(dir, 'room-test', {
        token: () => hello.token,
        connect: () => socket,
        copy: { id: copy, seq: 1, unsure: { seq: 1, changes: [{ file, path: [], value: { name } }] } },
        agreed: { rev: 0, files: {} },
      });
      try {
        sync.start();
        await new Promise<void>((r) => setImmediate(r));
        socket.onopen!();
        await x.say(remote, sent.shift()!);
        for (const m of remote.messages) socket.onmessage!({ data: JSON.stringify(m) });
        await sync.idle();
        assert.deepEqual(JSON.parse(fs.readFileSync(dir + '/' + file, 'utf8')), { name: 'edit1' });
        if (name !== 'edit1') assert.deepEqual(JSON.parse(fs.readFileSync(backup, 'utf8')), { name });
        else assert.equal(fs.existsSync(backup), false);
        assert.equal(
          sent.some((m) => m.t === 'change'),
          false,
        );
        assert.equal(x.storage.all.get('rev'), 1);
      } finally {
        sync.stop();
        x.drop(remote);
      }
    }
  });

schedules('legacy recovery interleaves refusal, a lost answer, sleep and reconnect', async (_seed, random) => {
  const { x, a } = await legacy();
  x.drop(a);
  for (let i = 0; i < 12; i++) {
    if (random() < 0.6 || !i) x.wake();
    const old = x.attach(),
      fresh = x.attach();
    const first = random() < 0.5;
    const request = { ...hello, rev: random() < 0.5 ? 0 : undefined };
    const reject = () => x.say(old, request);
    const recover = () => x.say(fresh, { ...request, keepUncertain: true, proc: 'recover' });
    await Promise.all(first ? [reject(), recover()] : [recover(), reject()]);
    assert.equal(old.deserializeAttachment().who, null);
    assert.equal(old.messages.length, 1);
    assert.partialDeepStrictEqual(old.messages[0], { t: 'error', code: first ? 'upgrade' : 'busy' });
    assert.partialDeepStrictEqual(fresh.messages.at(-1), { t: 'state', forgot: true, last: 0 });
    if (random() < 0.5) await x.close(fresh);
    x.drop(fresh);
    x.drop(old);
  }
  const s = x.attach();
  await x.say(s, { ...hello, keepUncertain: true });
  await x.say(s, write(2));
  assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'applied', seq: 2, rev: 2 });
});

test('each recovery directory keeps the original paths and scans back after restart', (t) => {
  const files = ['assets/a/page.json', 'assets/b/page.json'];
  const dir = project(Object.fromEntries(files.map((f, i) => [f, { i }])));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dropped = new Dropped(() => dir);
  const root = path.join(dir, '.moga/dropped');
  fs.mkdirSync(root + '/.writing-interrupted/assets/a', { recursive: true });
  fs.writeFileSync(root + '/.writing-interrupted/' + files[0]!, '{');
  for (const version of [1, 2, 2]) {
    for (const [i, f] of files.entries()) fs.writeFileSync(path.join(dir, f), JSON.stringify({ i, version }));
    dropped.count(2, files, 7);
  }
  const listed = dropped.status().aside!;
  assert.equal(listed.length, 2);
  assert.deepEqual(new Dropped(() => dir).status().aside, listed);
  for (const [index, a] of listed.entries()) {
    assert.equal(a.rev, 7);
    assert.deepEqual(a.files, files);
    for (const [i, f] of files.entries()) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, a.dir, f), 'utf8')), { i, version: index + 1 });
  }
});

for (const fault of ['short', 'ENOSPC', 'EACCES', 'second'])
  test('unfinished recovery leaves every original and the pending record intact: ' + fault, async (t) => {
    const files = ['moga.json', 'assets/a.json'];
    const mine = { name: 'mine' },
      other = { name: 'other' };
    const dir = project(Object.fromEntries(files.map((f) => [f, mine])));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const copyFile = fs.copyFileSync;
    let calls = 0;
    const mock = t.mock.method(fs, 'copyFileSync', (from: fs.PathLike, to: fs.PathLike, flags?: number) => {
      if (String(to).includes(path.join('.moga', 'dropped')) && ++calls === (fault === 'second' ? 2 : 1)) {
        fs.writeFileSync(to, '{');
        if (fault === 'short') return;
        throw Object.assign(Error('injected'), { code: fault === 'second' ? 'ENOSPC' : fault });
      }
      copyFile(from, to, flags);
    });
    let saved = 0;
    for (const failed of [true, false]) {
      const socket: Socket = { onopen: null, onmessage: null, onclose: null, onerror: null, send() {}, close() {} };
      const sync = new LiveSync(dir, 'room-test', {
        token: () => hello.token,
        connect: () => socket,
        keep: async () => {
          saved++;
        },
        copy: { id: copy, seq: 1, unsure: { seq: 1, changes: files.map((file) => ({ file, path: [], value: mine })) } },
        agreed: { rev: 0, files: {} },
      });
      try {
        sync.start();
        await new Promise<void>((r) => setImmediate(r));
        socket.onopen!();
        socket.onmessage!({
          data: JSON.stringify({ t: 'state', you: copy, last: 0, forgot: true, rev: 1, files: Object.fromEntries(files.map((f) => [f, other])) }),
        });
        await sync.idle();
        for (const f of files) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), failed ? mine : other);
        if (failed) {
          assert.equal(saved, 0);
          assert.equal(sync.status().aside, undefined);
          assert.equal(sync.status().state, 'error');
          mock.mock.restore();
        } else {
          assert.equal(saved, 1);
          for (const f of files) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '.moga/dropped/1', f), 'utf8')), mine);
        }
      } finally {
        sync.stop();
      }
    }
  });

test('a 0.3.0 copy that wrote before the deploy and is behind another device goes on syncing after it', async () => {
  const { x, a } = await legacy();
  x.drop(a);
  const b = x.attach();
  await x.say(b, { ...hello, copy: 'copy-another1', proc: undefined, seq: 0, rev: undefined });
  await x.say(b, { ...write(1), changes: [{ file: 'moga.json', path: ['other'], value: 'edit' }] });
  assert.equal(b.messages.at(-1)?.t, 'applied');
  x.wake();
  // 0.3.0 has no newer version to update to while only the Hub is new (#2642); its id was never on a disk
  const back = x.attach();
  await x.say(back, { ...hello, proc: undefined, rev: 1 });
  const said = back.messages.at(-1);
  assert.partialDeepStrictEqual(said, { rev: 2, last: 1 });
  await x.say(back, { t: 'change', seq: 2, changes: [{ file: 'moga.json', path: ['name'], value: 'after' }] });
  assert.partialDeepStrictEqual(back.messages.at(-1), { t: 'applied', seq: 2 });
  assert.deepEqual(x.storage.all.get('f:moga.json'), { name: 'after', other: 'edit' });
});

test('fresh legacy copy and admitted writer with no pending edit survive the upgrade', async () => {
  const x = await fixture();
  const a = x.attach();
  await x.say(a, { ...hello, seq: 0 });
  assert.partialDeepStrictEqual(a.messages.at(-1), { t: 'catchup', last: 0, applied: [] });
  await x.say(a, write(1));
  x.drop(a);
  x.wake();
  const back = x.attach();
  await x.say(back, { ...hello, rev: 1 });
  assert.partialDeepStrictEqual(back.messages.at(-1), { t: 'catchup', last: 1, applied: [] });
  await x.say(back, write(2));
  assert.partialDeepStrictEqual(back.messages.at(-1), { t: 'applied', rev: 2, seq: 2 });
});

test('rejecting an uncertain legacy writer frees the seat even without a socket close', async () => {
  const { x, a } = await legacy();
  x.drop(a);
  x.wake();
  const rejected = x.attach();
  await x.say(rejected, hello);
  const next = x.attach();
  await x.say(next, { ...hello, keepUncertain: true });
  await x.say(next, write(2));
  assert.equal(rejected.messages.length, 1);
  assert.equal(rejected.deserializeAttachment().who, null);
  assert.partialDeepStrictEqual(next.messages.at(-1), { t: 'applied', seq: 2, rev: 2 });
});
