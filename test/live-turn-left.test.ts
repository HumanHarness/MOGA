// Another copy's running turn is shown while that copy is heard, and no longer (#2715, ops/live-turn.ts beats,
// ops/live-asks.ts left): it closes, loses its network without a word, or is let go of the project.
import { test, mock, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, writes, type Socket } from '../ops/live-sync.ts';
import { TURN_BACK_MS, TURN_SILENT_MS } from '../ops/live-asks.ts';
import { TURN_BEAT_MS } from '../ops/live-turn.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, project, settle, virtualClock } from './live-room.ts';

virtualClock();

const chat = 'chats/c1.json';
const first = [
  { id: 'u0', role: 'user', text: 'hi' },
  { id: 'a0', role: 'agent', text: 'hello', status: 'done' },
];
/** ms on the test's clock, a second at a time, with what each second brings done. */
const pass = async (ms: number, each: () => void = () => {}) => {
  for (let at = 0; at < ms; at += 1000) {
    mock.timers.tick(1000);
    await settle();
    each();
  }
};

async function stage(t: TestContext) {
  const room = memoryRoom('owner', undefined, 'org_team');
  let turn = false;
  let net = true;
  let wire: Socket | undefined;
  // a's network: cut, nothing it says arrives, nor anything said to it, and nobody is told
  const connect = () => {
    const inner = room.connect('person:a');
    wire = inner;
    const outer: Socket = { onopen: null, onmessage: null, onclose: null, onerror: null, close: () => inner.close(), send: (x) => void (net && inner.send(x)) };
    inner.onopen = () => net && outer.onopen?.();
    inner.onmessage = (e) => net && outer.onmessage?.(e);
    inner.onclose = () => outer.onclose?.();
    return outer;
  };
  const heard: string[] = [];
  const sync = (dir: string, o: object) =>
    new LiveSync(dir, 'room-turn-left', { token: () => 'person:b', connect: () => room.connect('person:b'), gather: 0, ...o });
  const a = sync(project({ 'moga.json': { name: 'P' }, [chat]: { id: 'c1', messages: first } }), {
    token: () => 'person:a',
    connect,
    holds: (rel: string) => rel === chat && turn,
  }).start();
  await settle();
  const b = sync(project({}), { onChat: (c: string) => heard.push(c) }).start();
  await settle();
  const stop = writes.watch(a.dir, (abs) => a.noteWrite(abs));
  t.after(() => {
    stop();
    for (const c of [a, b]) {
      c.stop();
      fs.rmSync(c.dir, { recursive: true, force: true });
    }
  });
  const save = (text: string, status: string) => {
    fs.writeFileSync(
      path.join(a.dir, chat),
      JSON.stringify({ id: 'c1', messages: [...first, { id: 'u1', role: 'user', text: 'go' }, { id: 'a1', role: 'agent', text, status }] }),
    );
    a.noteWrite(path.join(a.dir, chat));
  };
  return {
    room,
    a,
    b,
    heard,
    say: (text: string) => ((turn = true), save(text, 'running')),
    end: (text: string) => ((turn = false), save(text, 'done')),
    net: (on: boolean) => (net = on),
    /** the network says it is gone: the socket closes on both ends */
    reset: () => wire!.close(),
    /** b's screen: the reply being written, or done, or nothing of it */
    shown: () => {
      const m = b.asks.show(JSON.parse(fs.readFileSync(path.join(b.dir, chat), 'utf8'))).messages.find((x: { id: string }) => x.id === 'a1');
      return m && `${m.status}: ${m.text}`;
    },
  };
}

test('a turn that writes nothing for minutes stays shown while its copy is there', async (t) => {
  const s = await stage(t);
  s.say('a long render');
  await pass(2000);
  await pass(4 * TURN_SILENT_MS, () => assert.equal(s.shown(), 'running: a long render'));
  s.end('ready');
  await pass(3000);
  assert.equal(s.shown(), 'done: ready');
});

for (const way of ['closed', 'its network gone without a word', 'let go of the project'])
  test(`a turn is not shown as running once its copy left (${way})`, async (t) => {
    const s = await stage(t);
    s.say('half');
    await pass(2000);
    assert.equal(s.shown(), 'running: half');
    s.heard.length = 0;
    if (way === 'closed') s.a.stop();
    else if (way === 'let go of the project') s.room.remove('a');
    else s.net(false);
    await pass(way.includes('network') ? TURN_SILENT_MS + 1000 : TURN_BACK_MS + 1000);
    assert.equal(s.shown(), undefined);
    assert.ok(s.heard.includes('c1'), 'the Studio is told to read the chat again');
  });

test('a copy back after a long absence shows its turn again, and then its end', async (t) => {
  const s = await stage(t);
  s.say('half');
  await pass(2000);
  s.net(false);
  await pass(TURN_SILENT_MS + 1000);
  assert.equal(s.shown(), undefined);
  s.net(true);
  await pass(TURN_BEAT_MS + 1000);
  assert.equal(s.shown(), 'running: half');
  s.end('whole');
  await pass(3000);
  assert.equal(s.shown(), 'done: whole');
});

schedules('short drops of either copy never take a running turn off the screen', async (_seed, random, t) => {
  const s = await stage(t);
  s.say('0');
  await pass(2000);
  for (let n = 1; n <= 8; n++) {
    const both = random() < 0.4;
    if (both) s.room.drop();
    else s.reset();
    if (random() < 0.5) s.say(String(n));
    await pass(1000 * (6 + Math.floor(random() * 25)), () => assert.ok(s.shown()?.startsWith('running: '), `drop ${n}, ${both ? 'both' : 'one'}`));
  }
  s.end('whole');
  await pass(5000);
  assert.equal(s.shown(), 'done: whole');
});
