import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { ToRoom, FromRoom } from '../core/sync-patch.ts';
import { memoryRoom, project, F } from './live-room.ts';
import { until } from './live-ask-devices.ts';

function start(t: TestContext, dir: string) {
  const p = fork(path.join(import.meta.dirname, 'live-twin.ts'), [dir]);
  const queue: (ToRoom | { t: 'busy' | 'heard' | 'edited' })[] = [];
  p.on('message', (m: (typeof queue)[number]) => queue.push(m));
  async function kill() {
    if (p.exitCode !== null || p.signalCode !== null) return;
    const exited = once(p, 'exit');
    p.kill('SIGKILL');
    await exited;
  }
  t.after(kill);
  async function get<K extends (typeof queue)[number]['t']>(...types: K[]) {
    const match = (m: (typeof queue)[number]) => types.some((k) => k === m.t);
    await until(() => queue.some(match), 'waiting for ' + types.join('/') + ' got ' + queue.map((m) => m.t), 1600);
    return queue.splice(queue.findIndex(match), 1)[0]!;
  }
  return {
    get,
    kill,
    send: (m: object) => p.send(m),
    hear: async (m: FromRoom) => {
      p.send(m);
      await get('heard');
    },
  };
}
const by = 'copy-xxxxxxxx';
const files = { 'moga.json': { name: 'P' }, [F]: { meta: { x: 0, y: 0 }, scenes: [] } };
const folder = () => project({ ...files, record: { id: by, seq: 0 } });
for (const mode of ['online', 'catchup', 'state'])
  test('two processes sharing a copy keep both edits: ' + mode, async (t) => {
    const r = memoryRoom();
    const dir = folder();
    const who = { id: 'u1', admin: false };
    const answer = async (id: string, m: ToRoom) => (await r.core.receive(id, who, m))[0]!.msg;
    await answer('seed', { t: 'hello', token: 'good' });
    await answer('seed', { t: 'change', seq: 1, changes: Object.entries(files).map(([file, value]) => ({ file, value, path: [] })) });
    async function join(p: ReturnType<typeof start>) {
      const m = await p.get('hello', 'busy');
      if (m.t !== 'hello') return false;
      await p.hear(await answer('join', m));
      return true;
    }
    const a = start(t, dir);
    assert.ok(await join(a));
    const b = start(t, dir);
    const twin = await join(b);
    a.send({ t: 'edit', key: 'x' });
    const x = await a.get('change');
    assert.ok(x.t === 'change');
    b.send({ t: 'edit', key: 'y' });
    const y = await b.get('change', 'edited');
    const applied = await answer(by, x);
    if (y.t === 'change') assert.equal((await answer(by, y)).t, 'ignored');
    const owner = twin ? b : a;
    if (mode === 'online') {
      await owner.hear(applied);
      if (twin) await b.hear({ t: 'ignored', seq: x.seq, fence: x.seq });
    } else {
      owner.send({ t: 'cut' });
      const hello = await owner.get('hello');
      assert.ok(hello.t === 'hello');
      const back = await answer('back', mode === 'state' ? { ...hello, rev: undefined } : hello);
      assert.equal(back.t, mode);
      await owner.hear(back);
    }
    if (twin) await a.hear(applied);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, F), 'utf8')).meta, { x: 1, y: 1 });
    const retry = await owner.get('change');
    assert.ok(retry.t === 'change' && retry.seq > x.seq);
    await owner.hear(await answer(by, retry));
    assert.deepEqual(r.saved.files[F], { ...files[F], meta: { x: 1, y: 1 } });
    assert.equal(twin, false);
  });
test('one contender owns a copy even after SIGKILL and an old lock file', async (t) => {
  const dir = folder();
  async function race() {
    const pair = [start(t, dir), start(t, dir)];
    const first = await Promise.all(pair.map((p) => p.get('busy', 'hello')));
    assert.deepEqual(first.map((m) => m.t).sort(), ['busy', 'hello']);
    await pair[first.findIndex((m) => m.t === 'hello')]!.kill();
  }
  await race();
  fs.utimesSync(path.join(dir, '.moga', 'sync.lock'), 1, 1);
  await race();
});
