// A media upload that fails waits, and the next try goes on from there (#2739). Live sync takes the project's lock to
// read what changed, and letting go of the lock tells every copy here to look: a copy that heard its own read asked a
// Hub that was turning it away again at once, for ever. And each try began with the first file, so a change with more
// files than the Hub answers in a minute never went.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as history from '../ops/history.ts';
import { hubAnswer } from '../ops/hub.ts';
import { LiveSync, type MediaMover } from '../ops/live-sync.ts';
import { upload } from '../ops/live-upload.ts';
import { writes } from '../ops/write-signal.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, project, tick, virtualClock, wait } from './live-room.ts';

virtualClock();

type Said = 'yes' | 'busy' | 'full' | 'offline';
const refusal = {
  busy: () => hubAnswer(429, 'too many requests', new Response(null, { headers: { 'retry-after': '60' } })),
  full: () => Object.assign(hubAnswer(413, 'the cloud space is full'), { full: { need: 1 } }),
  offline: () => new Error('the online library is unreachable'),
};
const open = new Set<() => void>();
after(() => open.forEach((stop) => stop()));

/** One copy as the app runs it, on the project's own lock and signals; `says` is the Hub's answer to each upload. */
async function copy(says: (file: string) => Said) {
  const room = memoryRoom();
  const asked: { file: string; said: Said; at: number }[] = [];
  const media: MediaMover = {
    upload: async (_abs, file) => {
      const said = says(file);
      asked.push({ file, said, at: Date.now() });
      if (said !== 'yes') throw refusal[said]();
    },
    fetch: async () => 'here',
  };
  const dir = project({ 'moga.json': { name: 'P', format: '3.0' } });
  const sync = new LiveSync(dir, 'room', {
    token: () => 'u1',
    connect: () => room.connect('person:u1'),
    media,
    lock: (fn, reads) => history.exclusiveAfter(dir, fn, reads),
  }).start();
  const unwatch = writes.watch(dir, (abs) => sync.noteWrite(abs));
  const stop = () => (unwatch(), sync.stop());
  open.add(stop);
  const until = async (ok: () => boolean, what: string, ms = 5000) => {
    for (let t = 0; t < ms && !ok(); t += 5) await tick();
    assert.ok(ok(), what);
  };
  await until(() => sync.status().state === 'live', 'joins');
  /** An operation that writes these files: under the lock, whose end tells the copy. */
  const write = (files: Record<string, string>) =>
    void history.exclusiveDir(dir, () => {
      for (const [f, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), text);
      }
    });
  return { room, asked, sync, write, until, stop, has: (f: string) => f in room.saved.files };
}
const pictures = (n: number, from = 0) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`media/p${from + i}.png`, `picture ${from + i}`]));

test('a change with more files than the Hub answers in a minute goes, each file put up once', async () => {
  let room = 0;
  let since = 0;
  const c = await copy(() => {
    if (Date.now() - since >= 60_000) [room, since] = [4, Date.now()];
    return room-- > 0 ? 'yes' : 'busy';
  });
  const files = pictures(10);
  c.write(files);
  await c.until(() => Object.keys(files).every(c.has), 'every picture is in the room', 400_000);
  const up = c.asked.filter((a) => a.said === 'yes').map((a) => a.file);
  assert.deepEqual(up.toSorted(), Object.keys(files).toSorted());
  assert.ok(c.asked.length - up.length <= 3, `turned away ${c.asked.length - up.length} times`);
  c.stop();
});

for (const said of ['busy', 'full', 'offline'] as const)
  test(`${said}: the copy waits before it asks again, and other edits go meanwhile`, async () => {
    let now: Said = said;
    const c = await copy(() => now);
    c.write(pictures(2));
    await c.until(() => c.asked.length > 0, 'asks');
    c.write({ 'compositions/a.tsx': 'export default (<Composition id="a" width={10} height={10} fps={30} duration={1}></Composition>);\n' });
    await c.until(() => c.has('compositions/a.tsx'), 'the edit is in the room');
    await wait(upload.retryMs / 2);
    assert.equal(c.asked.length, 1);
    now = 'yes';
    await c.until(() => c.has('media/p0.png') && c.has('media/p1.png'), 'both go once it says yes', 70_000);
    c.stop();
  });

schedules(
  'uploads under any answers: every file arrives, none twice, and the Hub is asked no more than the waits allow',
  async (_seed, random) => {
    let hard = true;
    const c = await copy(() => (!hard || random() < 0.6 ? 'yes' : (['busy', 'full', 'offline'] as const)[Math.floor(random() * 3)]!));
    const began = Date.now();
    let n = 0;
    let written = 0;
    for (let step = 0; step < 14; step++) {
      if (random() < 0.5) {
        const k = 1 + Math.floor(random() * 5);
        c.write(pictures(k, n));
        n += k;
        written++;
      } else if (random() < 0.4) c.write({ 'docs/note.md': `note ${step}\n` });
      await wait(random() * 20_000);
    }
    hard = false;
    await c.until(() => Object.keys(pictures(n)).every(c.has), 'every picture is in the room', 200_000);
    const up = c.asked.filter((a) => a.said === 'yes').map((a) => a.file);
    assert.equal(new Set(up).size, up.length, 'none put up twice');
    const refused = c.asked.length - up.length;
    assert.ok(refused <= written + (Date.now() - began) / upload.retryMs + 1, `turned away ${refused} times`);
    for (const [k, a] of c.asked.entries()) if (a.said === 'busy' && c.asked[k + 1]) assert.ok(c.asked[k + 1]!.at - a.at >= 60_000, 'Retry-After is kept to');
    c.stop();
  },
  6,
);
