// #1618. Exercise the real room with a space that can remove a member during an awaited operation.
import fs from 'node:fs';
import { LiveSync, type Socket } from '../ops/live-copy.ts';
import { project } from './live-room.ts';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { gate } from './live-ask-devices.ts';
import { schedules } from './collaboration-seeds.ts';
import type { Env } from '../hub/base.ts';
import { Room, type FromRoom, type ToRoom } from '../hub/room.ts';
import { memoryStore } from '../hub/room-share.ts';
import type { Attachment } from '../hub/room-access.ts';

const owner = 'user_A',
  editor = 'user_B',
  org = 'org_studio';
const hash = 'sha256-' + 'a'.repeat(64);
const ask = { id: 'request', chat: 'title', home: { id: 'home', name: 'Studio' }, input: { text: 'change the title' }, at: 'now' };
const media: ToRoom = { t: 'change', seq: 1, changes: [{ file: 'media/clip.mp4', path: [], value: { $bytes: { size: 3, sha256: hash, chunks: [hash] } } }] };

function socket(id: string) {
  let a: Attachment = { id, who: null, device: null };
  const messages: FromRoom[] = [];
  return {
    messages,
    closed: 0,
    send(s: string) {
      messages.push(JSON.parse(s) as FromRoom);
    },
    close(code = 0) {
      this.closed = code;
    },
    serializeAttachment(x: unknown) {
      a = structuredClone(x) as Attachment;
    },
    deserializeAttachment() {
      return structuredClone(a);
    },
  };
}

async function fixture() {
  let member = true,
    outage = false;
  let interrupt: string | undefined;
  let pause: (() => Promise<void>) | undefined;
  const linked = new Set<string>();
  const storage = memoryStore();
  await storage.put({ meta: { id: 'project', owner: org, name: 'Film', life: 'live', latest: null, updated: '' } });
  const invalidate = (during: string) => {
    if (interrupt === during) {
      member = false;
      interrupt = undefined;
    }
  };
  const env = {
    DB: {},
    LEDGERS: { idFromName: (s: string) => s, get: () => ({ fetch: async () => Response.json({ sizes: { [hash]: 3 } }) }) },
    SPACES: {
      idFromName: (s: string) => s,
      get: (id: string) => ({
        fetch: async (req: Request) => {
          const a = (await req.json()) as { op: string; user?: string; items?: { hash: string }[]; hashes?: string[] };
          const active = (id: string) => id === owner || member;
          switch (a.op) {
            case 'org':
              await pause?.();
              invalidate('limit');
              return Response.json({ org: { state: 'active', owner, plan: 'team', seats: 2 } });
            case 'member':
              if (outage && a.user === editor) throw Error('unavailable');
              return Response.json({ ok: active(a.user!) });
            case 'orgs':
            case 'session':
              return Response.json({ ok: true, orgs: active(id) ? { [org]: 'member' } : {} });
            case 'link':
              for (const item of a.items!) linked.add(item.hash);
              invalidate('media');
              break;
            case 'unlink':
              for (const h of a.hashes!) linked.delete(h);
              break;
            case 'settle':
              break;
            default:
              throw Error(a.op);
          }
          return Response.json({ ok: true });
        },
      }),
    },
  } as unknown as Env;
  const list = storage.list.bind(storage);
  storage.list = async <T>(opts: { prefix: string }) => {
    const entries = await list<T>(opts);
    if (opts.prefix === 'l:') invalidate('history');
    return entries;
  };
  const put = storage.put.bind(storage);
  storage.put = async (entries) => {
    await put(entries);
    if ('a:request' in entries) {
      invalidate('ask');
      if (interrupt === 'ask-outage') {
        outage = true;
        interrupt = undefined;
      }
    }
    if (Object.keys(entries).some((k) => k.startsWith('l:'))) invalidate('saved');
  };
  const sockets: ReturnType<typeof socket>[] = [];
  const pings = new Map<ReturnType<typeof socket>, Date>();
  const wake = () =>
    new Room({ storage, getWebSockets: () => sockets, getWebSocketAutoResponseTimestamp: (s: ReturnType<typeof socket>) => pings.get(s) } as never, env);
  let room = wake();
  const say = (s: ReturnType<typeof socket>, m: ToRoom) => room.webSocketMessage(s, JSON.stringify(m));
  const join = async (user = editor, device?: string) => {
    const s = socket('tab' + sockets.length);
    sockets.push(s);
    await say(s, { t: 'hello', token: 'mh_' + user + '.' + 'a'.repeat(64), keys: true, ...(device ? { device: { id: device, name: 'Studio' } } : {}) });
    return s;
  };
  const a = await join(owner);
  assert.equal(a.messages.at(-1)?.t, 'state');
  return {
    a,
    sockets,
    pings,
    close: (s: ReturnType<typeof socket>) => room.webSocketClose(s),
    attach() {
      const s = socket('tab' + crypto.randomUUID());
      sockets.push(s);
      return s;
    },
    drop(s: ReturnType<typeof socket>) {
      sockets.splice(sockets.indexOf(s), 1);
    },
    say,
    join,
    storage,
    linked,
    wake() {
      room = wake();
    },
    pausePlan() {
      const entered = gate();
      const resume = gate();
      pause = () => {
        pause = undefined;
        entered.resolve();
        return resume.promise;
      };
      return { entered: entered.promise, resume: resume.resolve };
    },
    interrupt(at: string) {
      interrupt = at;
    },
    outage(value: boolean) {
      outage = value;
    },
    member(value: boolean) {
      member = value;
    },
    notice() {
      return room.fetch(new Request('https://room/member-left', { method: 'POST', body: JSON.stringify({ user: editor, org }) }));
    },
  };
}

test('membership ends during media accounting, before the room commits a write', async () => {
  const x = await fixture();
  const b = await x.join();
  x.interrupt('media');
  await x.say(b, media);
  assert.equal(x.storage.all.has('f:media/clip.mp4'), false);
  assert.equal(x.linked.size, 0);
  assert.equal(b.closed, 4403);
  assert.equal(x.a.messages.at(-1)?.t, 'state');
  x.member(true);
  const joined = await x.join();
  await x.notice();
  assert.equal(joined.closed, 0);
  await x.say(joined, media);
  assert.equal(x.linked.size, 1);
  assert.equal(x.storage.all.get('rev'), 1);
  assert.equal(x.a.messages.at(-1)?.t, 'applied');
});

test('a removed author cannot commit a pending reversal after the history read', async () => {
  const x = await fixture();
  const b = await x.join();
  await x.say(x.a, { t: 'change', seq: 1, changes: [{ file: 'a.json', path: [], value: 1 }] });
  x.interrupt('history');
  await x.say(b, { t: 'change', seq: 1, undo: { rev: 0, indexes: [0] }, changes: [{ file: 'b.json', path: [], value: 2 }] });
  assert.equal(b.closed, 4403);
  assert.equal(x.storage.all.has('f:b.json'), false);
  assert.equal(x.storage.all.get('rev'), 1);
  const ownerCopy = await x.join(owner);
  const state = ownerCopy.messages.find((m) => m.t === 'state');
  assert.equal(state?.files['b.json'], undefined);
});

test('removal during a hello keeps both the project and queued requests private', async () => {
  const x = await fixture();
  await x.say(x.a, { t: 'ask', ask });
  x.interrupt('limit');
  const b = await x.join();
  assert.deepEqual(
    b.messages.map((m) => m.t),
    ['error'],
  );
  assert.equal(b.closed, 4403);
});

test('a pending Agent request is not relayed after its author leaves, even across sleep', async () => {
  const x = await fixture();
  const b = await x.join();
  await x.say(b, { t: 'ask', ask });
  assert.equal(x.a.messages.at(-1)?.t, 'ask');
  x.member(false);
  x.wake();
  const home = await x.join(owner);
  assert.ok(home.messages.some((m) => m.t === 'state'));
  assert.ok(!home.messages.some((m) => m.t === 'ask'));
  assert.equal(x.storage.all.has('a:request'), false);
});

test('membership ends during persistence of a new Agent request', async () => {
  const x = await fixture();
  const b = await x.join();
  x.interrupt('ask');
  await x.say(b, { t: 'ask', ask });
  assert.equal(x.a.messages.at(-1)?.t, 'state');
  assert.equal(x.storage.all.has('a:request'), false);
  assert.equal(b.closed, 4403);
});

test('a committed revision remains visible to peers but no longer to a removed author', async () => {
  const x = await fixture();
  const b = await x.join();
  x.interrupt('saved');
  await x.say(b, { t: 'change', seq: 1, changes: [{ file: 'a.json', path: [], value: 1 }] });
  assert.equal(b.closed, 4403);
  assert.equal(x.a.messages.at(-1)?.t, 'applied');
  assert.equal(x.storage.all.get('rev'), 1);
});

test('a legacy pending request has no verified organization author', async () => {
  const x = await fixture();
  await x.storage.put({ 'a:request': ask });
  x.wake();
  const home = await x.join(owner);
  assert.ok(home.messages.some((m) => m.t === 'state'));
  assert.ok(!home.messages.some((m) => m.t === 'ask'));
  assert.equal(x.storage.all.has('a:request'), false);
});

schedules('removal, delayed notices, rejoin and waiting requests', async (_seed, random) => {
  const x = await fixture();
  for (let n = 0; n < 6; n++) {
    const author = await x.join();
    assert.equal(author.messages.at(-1)?.t, 'state');
    await x.say(author, { t: 'ask', ask });
    x.member(false);
    if (random() < 0.5) x.wake();
    const prompt = random() < 0.5;
    if (prompt) await x.notice();
    const late = random() < 0.5;
    if (late) x.member(true);
    const home = await x.join(owner);
    const replay = home.messages.find((m) => m.t === 'ask');
    if (late && !prompt) assert.deepEqual(replay?.ask, ask);
    else assert.equal(replay, undefined);
    x.member(true);
    if (!prompt) await x.notice();
    await x.say(home, { t: 'done', id: ask.id });
    assert.equal(home.closed, 0);
  }
});

test('a removal notice cancels only that author’s request on a connected home, once', async () => {
  const x = await fixture();
  const b = await x.join();
  await x.say(x.a, { t: 'ask', ask: { ...ask, id: 'running' } });
  await x.say(b, { t: 'ask', ask });
  x.member(false);
  x.wake();
  await x.notice();
  await x.notice();
  assert.deepEqual(
    x.a.messages.filter((m) => m.t === 'done'),
    [{ t: 'done', id: ask.id }],
  );
  assert.equal(x.storage.all.has('a:request'), false);
  assert.equal(x.storage.all.has('a:running'), true);
  assert.equal(b.messages.at(-1)?.t, 'error');
});

test('an unavailable membership record withholds the request until a verified join', async () => {
  const x = await fixture();
  const b = await x.join();
  await x.say(b, { t: 'ask', ask });
  x.outage(true);
  const home = await x.join(owner, 'home');
  assert.deepEqual(
    home.messages.map((m) => (m.t === 'error' ? m.code : m.t)),
    ['retry'],
  );
  assert.ok(!home.messages.some((m) => m.t === 'ask'));
  assert.equal(x.storage.all.has('a:request'), true);
  x.outage(false);
  const next = await x.join(owner, 'home');
  assert.deepEqual(next.messages.find((m) => m.t === 'ask')?.ask, ask);
});

test('a dropped cancellation receipt can be confirmed again without notifying other copies twice', async () => {
  const x = await fixture();
  const b = await x.join();
  await x.say(b, { t: 'ask', ask });
  const done = { t: 'done', id: ask.id } as const;
  await x.say(b, done);
  x.wake();
  const again = await x.join();
  await x.say(again, done);
  assert.deepEqual(again.messages.at(-1), done);
  assert.deepEqual(
    x.a.messages.filter((m) => m.t === 'done'),
    [done],
  );
});

test('an ask saved during an outage reaches the already connected home when its author rejoins', async () => {
  const x = await fixture();
  const home = await x.join(owner, 'home');
  const b = await x.join();
  x.interrupt('ask-outage');
  await x.say(b, { t: 'ask', ask });
  assert.equal(b.closed, 1011);
  assert.ok(!home.messages.some((m) => m.t === 'ask'));
  x.wake();
  x.outage(false);
  await x.join();
  x.wake();
  await x.join();
  assert.deepEqual(
    home.messages.filter((m) => m.t === 'ask').map((m) => m.ask),
    [ask],
  );
});

test('a rejected hello still cancels the waiting request on the other connected copies', async () => {
  const x = await fixture();
  const b = await x.join();
  await x.say(b, { t: 'ask', ask });
  x.interrupt('limit');
  const refused = await x.join();
  assert.equal(refused.closed, 4403);
  assert.deepEqual(x.a.messages.at(-1), { t: 'done', id: ask.id });
  assert.equal(x.storage.all.has('a:request'), false);
});

// Both a63c5a22f and the locked host send proc, copy and seq. Only the latter takes the local lock.
for (const first of ['legacy', 'locked'])
  test('one sender for a shared copy across reconnects, first ' + first, async () => {
    const x = await fixture();
    const hello = (proc: string, seq = 0): ToRoom => ({
      t: 'hello',
      token: 'mh_' + editor + '.' + 'a'.repeat(64),
      copy: 'copy-xxxxxxxx',
      proc,
      seq,
      keys: true,
    });
    const second = first === 'legacy' ? 'locked' : 'legacy';
    const join = async (proc: string, seq = 0) => {
      const s = x.attach();
      await x.say(s, hello(proc, seq));
      return s;
    };
    const a = await join(first);
    assert.equal(a.messages.at(-1)?.t, 'state');
    x.wake();
    const b = await join(second);
    const change = (key: string, seq: number): ToRoom => ({
      t: 'change',
      seq,
      changes: [{ file: 'compositions/main.json', path: [], value: { meta: key === 'x' ? { x: 1, y: 0 } : { x: 1, y: 1 } } }],
    });
    await x.say(a, change('x', 1));
    assert.equal(b.messages.at(-1)?.t, 'error', 'no applied echo can acknowledge a different process');
    assert.partialDeepStrictEqual(b.messages.at(-1), { t: 'error', code: 'busy' });
    await x.say(b, change('y', 1));
    assert.ok(!b.messages.some((m) => m.t === 'applied' || m.t === 'ignored'));
    const back = await join(first, 1);
    assert.partialDeepStrictEqual(back.messages.at(-1), { t: 'state', last: 1 });
    x.drop(a);
    assert.equal((await join(second, 1)).messages.at(-1)?.t, 'error');
    x.drop(back);
    const next = await join(second, 1);
    assert.equal(next.messages.at(-1)?.t, 'state');
    const previous = await join(first, 1);
    assert.equal(previous.messages.at(-1)?.t, 'error', 'the disconnected process cannot reclaim a live copy');
    await x.say(next, change('y', 2));
    assert.ok(!previous.messages.some((m) => m.t === 'applied'));
    assert.partialDeepStrictEqual(next.messages.at(-1), { t: 'applied', seq: 2 });
  });

for (const delay of [false, true]) test('stop cancels retry across restart, delayed reply=' + delay, (t) => restart(t, () => (delay ? 0 : 1), 1));

schedules('stop, reconnect, deliver late answers and take over', async (_, random, t) => restart(t, random, 20));

test('a busy copy waits for manual reconnect and releases every refused socket', (t) => restart(t, () => 0, 0));

async function restart(t: TestContext, random: () => number, rounds: number) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const x = await fixture();
  const dir = project({});
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const live = new Set<Socket>();
  const token = 'mh_' + editor + '.' + 'a'.repeat(64);
  const copy = 'copy-xxxxxxxx';
  const join = () => {
    const remote = x.attach();
    const sent: ToRoom[] = [];
    const s: Socket = {
      onopen: null,
      onclose: null,
      onmessage: null,
      onerror: null,
      send(text) {
        sent.push(JSON.parse(text));
      },
      close() {
        assert.ok(live.delete(s));
        x.drop(remote);
        s.onclose?.();
      },
    };

    live.add(s);
    return { remote, s, sent };
  };
  const connections: ReturnType<typeof join>[] = [];
  const lifetimes: AbortSignal[] = [];
  const sync = new LiveSync(dir, 'room-test', {
    token: () => token,
    copy: { id: copy, seq: 0 },
    connect(lifetime) {
      lifetimes.push(lifetime);
      const connection = join();
      connections.push(connection);
      return connection.s;
    },
  });
  t.after(() => sync.stop());
  async function start() {
    sync.start();
    if (rounds > 1) sync.start();
    await new Promise<void>((resolve) => setImmediate(resolve));
    const { remote, s, sent } = connections.at(-1)!;
    s.onopen!();
    await x.say(remote, sent.shift()!);
    assert.ok(remote.messages.some((m) => m.t === 'state' || m.t === 'catchup'));
    const hear = s.onmessage!;
    return async () => {
      for (const m of remote.messages) hear({ data: JSON.stringify(m) });
      await sync.idle();
    };
  }
  if (!rounds) {
    const owner = x.attach();
    await x.say(owner, { t: 'hello', token, copy, proc: 'owner', seq: 0, keys: true });
    sync.start();
    for (let i = 0; i <= 20; i++) {
      if (i === 20) x.drop(owner);
      if (i) {
        sync.rejoin();
        sync.rejoin();
      }
      await new Promise<void>((resolve) => setImmediate(resolve));
      const { remote, s, sent } = connections.at(-1)!;
      s.onopen!();
      await x.say(remote, sent.shift()!);
      for (const message of remote.messages) {
        if (!i && message.t === 'error') delete message.code; // old room
        s.onmessage!({ data: JSON.stringify(message) });
      }
      await sync.idle();
      if (i === 20) {
        assert.equal(sync.state, 'live');
        assert.equal(sync.status().code, undefined);
        break;
      }
      assert.equal(sync.status().code, 'sync/copy_busy');
      t.mock.timers.tick(600_000);
      await sync.idle();
      assert.equal(connections.length, i + 1);
      assert.equal(live.size, 0);
    }
    sync.stop();
  } else await (await start())();
  for (let i = 0; i < rounds; i++) {
    const first = connections.at(-1)!.s;
    first.close();
    t.mock.timers.tick(Math.floor(random() * 900));
    sync.stop();
    if (rounds > 1 && random() < 0.5) sync.start().stop();
    const reply = await start();
    const delay = random() < 0.5;
    if (!delay) await reply();
    t.mock.timers.tick(1200);
    if (rounds > 1) {
      const rival = x.attach();
      await x.say(rival, { t: 'hello', token, copy, proc: 'replacement', seq: 0, keys: true });
      assert.equal(rival.messages.at(-1)?.t, 'error');
      x.drop(rival);
    }
    sync.stop();
    sync.stop();
    assert.equal(sync.state, 'offline');
    if (i + 1 < rounds) {
      const fresh = await start();
      if (delay) await reply();
      assert.equal(sync.state, 'connecting');
      await fresh();
      assert.equal(sync.state, 'live');
    } else if (delay) await reply();
  }
  t.mock.timers.tick(60000);
  const replacement = x.attach();
  await x.say(replacement, { t: 'hello', token, copy, proc: 'replacement', seq: 0, keys: true });
  assert.equal(replacement.messages.at(-1)?.t, 'state');
  assert.equal(sync.state, 'offline');
  assert.equal(connections.length, rounds ? 2 * rounds : 21);
  assert.equal(live.size, 0);
  assert.ok(lifetimes.every((signal) => signal.aborted));
  for (const { s } of connections) assert.deepEqual([s.onopen, s.onclose, s.onmessage, s.onerror], [null, null, null, null]);
}

for (const [first, second] of [
  [undefined, undefined],
  [undefined, 'new'],
  ['new', undefined],
  ['new', ''],
  ['a'.repeat(64) + '1', 'a'.repeat(64) + '2'],
]) {
  test('a live copy cannot prove a reconnect without both process ids ' + JSON.stringify([first, second]), async () => {
    const x = await fixture();
    const join = (s: ReturnType<typeof socket>, proc?: string, seq = 0) =>
      x.say(s, { t: 'hello', token: 'mh_' + editor + '.' + 'a'.repeat(64), copy: 'copy-legacy', seq, proc, keys: true });
    const a = x.attach(),
      b = x.attach();
    await Promise.all([join(a, first), join(b, second, 99)]);
    assert.equal(a.messages.at(-1)?.t, 'state');
    assert.equal(b.messages.at(-1)?.t, 'error');
    await x.say(a, { t: 'change', seq: 1, changes: [{ file: 'moga.json', path: [], value: { name: 'kept' } }] });
    assert.partialDeepStrictEqual(a.messages.at(-1), { t: 'applied', seq: 1 });
    assert.ok(!b.messages.some((m) => m.t === 'applied'));
    x.drop(a);
    x.wake();
    const next = x.attach();
    await join(next, second, 1);
    assert.partialDeepStrictEqual(next.messages.at(-1), { t: 'state', last: 1 });
  });
}

test('manual reconnect while restarting a refused copy opens only one socket', async (t) => {
  const sockets: Socket[] = [];
  const dir = project({});
  const sync = new LiveSync(dir, 'room-test', {
    token: () => 'good',
    connect() {
      const s: Socket = { send() {}, close() {}, onopen: null, onclose: null, onmessage: null, onerror: null };
      sockets.push(s);
      return s;
    },
  });
  t.after(() => {
    sync.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  sync.start();
  await new Promise<void>((resolve) => setImmediate(resolve));
  sockets[0]!.onmessage!({ data: JSON.stringify({ t: 'error', error: 'refused', code: 'access' }) });
  await sync.idle();
  assert.equal(sync.state, 'error');
  sync.stop();
  sync.start().rejoin();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(sockets.length, 2);
  sync.stop();
  assert.ok(sockets.every((s) => !s.onmessage));
});

const shared = 'copy-xxxxxxxx';
const greet = (proc?: string, seq = 0, copy = shared, user = editor): ToRoom => ({
  t: 'hello',
  token: 'mh_' + user + '.' + 'a'.repeat(64),
  copy,
  proc,
  seq,
  keys: true,
  rev: 0,
});
const write = (name: string, seq = 1): ToRoom => ({
  t: 'change',
  seq,
  changes: [{ file: 'moga.json', path: [], value: { name } }],
});

// Obtain two real admissions, then restore the proc fields as written by the
// old Worker, which allowed both hellos. Nothing else in storage is mocked.
async function inherited(landed = false, procs: (string | undefined)[] = ['old', 'new']) {
  const x = await fixture();
  const twins = procs.map(() => x.attach());
  for (const s of twins) await x.say(s, greet('old'));
  if (landed) await x.say(twins[0]!, write('old'));
  for (const [i, s] of twins.entries()) {
    s.serializeAttachment({ ...s.deserializeAttachment(), proc: procs[i], fullProc: undefined });
    s.messages.length = 0;
  }
  x.wake();
  return { ...x, twins };
}

for (const procs of [
  ['old', 'new'],
  [undefined, undefined],
  ['old', undefined],
  ['old', 'old', 'new'],
  ['x'.repeat(64), 'x'.repeat(64)],
])
  test('wake refuses every ambiguous sender before its first message ' + JSON.stringify(procs), async () => {
    const x = await inherited(false, procs);
    await Promise.all(x.twins.map((s, i) => x.say(s, write('edit' + i))));
    x.wake();
    for (const s of x.twins) {
      await x.say(s, greet('again', 99));
      await x.say(s, { t: 'resync' });
      assert.equal(s.closed, 4409);
      assert.equal(s.deserializeAttachment().who, null);
      assert.equal(s.messages.length, 1);
      assert.partialDeepStrictEqual(s.messages[0], { t: 'error', code: 'busy' });
    }
    const next = x.attach();
    await x.say(next, greet('next', 1));
    assert.partialDeepStrictEqual(next.messages.at(-1), { t: 'state', last: 0, rev: 0 });
    await x.say(next, write('recovered', 2));
    assert.partialDeepStrictEqual(next.messages.at(-1), { t: 'applied', seq: 2, rev: 1 });
  });

test('first broadcast, replays and repeated wake cannot settle another process’s edit', async () => {
  const x = await inherited(true);
  await x.say(x.a, write('independent'));
  assert.partialDeepStrictEqual(x.a.messages.at(-1), { t: 'applied', rev: 2 });
  for (const s of x.twins) {
    assert.equal(s.messages.length, 1);
    assert.partialDeepStrictEqual(s.messages[0], { t: 'error', code: 'busy' });
    await x.close(s);
  }
  const seen = x.storage.all.get('s:' + shared);
  assert.ok(seen && typeof seen === 'object');
  await x.storage.put({ ['s:' + shared]: { ...seen, at: 1 } });
  for (const proc of ['new', 'old']) {
    x.wake();
    const s = x.attach();
    await x.say(s, greet(proc, 1));
    assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'state', last: 0, forgot: true, files: { 'moga.json': { name: 'independent' } } });
    if (proc === 'old') await x.say(s, write('later', 3));
    await x.close(s);
    x.drop(s);
  }
  x.wake();
  const back = x.attach();
  await x.say(back, greet('new', 1));
  assert.partialDeepStrictEqual(back.messages.at(-1), { t: 'state', last: 0, forgot: true, fence: 3 });
});

test('wake keeps a proven reconnect, independent copies, other members and automatic heartbeats', async () => {
  const x = await inherited(false, ['same', 'same']);
  for (const s of x.twins) {
    s.serializeAttachment({ ...s.deserializeAttachment(), seen: 1 });
    x.pings.set(s, new Date());
  }
  const other = x.attach(),
    member = x.attach(),
    rival = x.attach();
  await x.say(other, greet('other', 0, 'copy-independent'));
  await x.say(member, greet('other', 0, shared, owner));
  assert.notEqual(member.deserializeAttachment().copy, shared);
  await x.say(rival, greet('rival', 99));
  assert.partialDeepStrictEqual(rival.messages.at(-1), { t: 'error', code: 'busy' });
  await x.say(x.twins[0]!, write('ok'));
  for (const s of [...x.twins, other, member]) assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'applied', seq: 1 });
});

schedules('wake, race admission and close, replay, ping and release', async (_, random) => {
  const x = await inherited(random() < 0.5);
  const live = new Set(x.twins);
  const retired = new Set<ReturnType<typeof socket>>();
  const pick = () => [...live][Math.floor(random() * live.size)]!;
  const close = async (s: ReturnType<typeof socket>) => {
    await x.close(s);
    live.delete(s);
    retired.add(s);
    x.drop(s);
  };
  for (let i = 0; i < 36; i++) {
    const s = pick();
    const op = live.size ? Math.floor(random() * 7) : 0;
    if (op === 0 || op === 1) {
      const next = x.attach();
      live.add(next);
      const admission = x.say(next, greet(random() < 0.5 ? 'A' : 'B', 1));
      if (op === 1) await Promise.all([admission, close(next)]);
      else await admission;
    } else if (op === 2) x.wake();
    else if (op === 3) await close(s);
    else if (op === 4) await x.say(s, { t: 'resync' });
    else if (op === 5) await x.say(s, write('edit' + i, i + 3));
    else {
      x.pings.set(s, new Date());
      await x.say(x.a, write('broadcast' + i, i + 1));
    }
    if (op === 2) continue;
    const active = [...live].map((s) => s.deserializeAttachment()).filter((a) => a.who);
    assert.ok(new Set(active.map((a) => a.proc)).size <= 1);
    for (const old of retired) assert.equal(old.deserializeAttachment().who, null);
    for (const old of x.twins) assert.ok(!old.messages.some((m) => m.t === 'applied' || m.t === 'ignored' || m.t === 'catchup' || m.t === 'state'));
  }
  for (const s of live) await close(s);
  assert.deepEqual(x.sockets, [x.a]);
  const final = x.attach();
  await x.say(final, greet('final', 1));
  assert.equal(final.messages.at(-1)?.t, 'state');
  await close(final);
  assert.deepEqual(x.sockets, [x.a]);
});

for (const prior of ['empty', 'twin', 'independent'])
  test('LiveSync preserves an unsure first upload through a legacy collision, room=' + prior, async (t) => {
    const x = await inherited(prior === 'twin');
    if (prior === 'independent') await x.say(x.a, write('different initial project'));
    const remote = x.attach();
    const file = 'moga.json';
    const value = { name: 'my local edit' };
    const dir = project({ [file]: value });
    const sent: ToRoom[] = [];
    const s: Socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send(text) {
        sent.push(JSON.parse(text));
      },
      close() {},
    };
    const sync = new LiveSync(dir, 'room-test', {
      token: () => 'mh_' + editor + '.' + 'a'.repeat(64),
      connect: () => s,
      copy: { id: shared, seq: 1, unsure: { seq: 1, changes: [{ file, path: [], value }] } },
      agreed: { rev: 0, files: {} },
    });
    t.after(() => {
      sync.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    sync.start();
    await new Promise<void>((resolve) => setImmediate(resolve));
    s.onopen!();
    await x.say(remote, sent.shift()!);
    for (const m of remote.messages.splice(0)) s.onmessage!({ data: JSON.stringify(m) });
    await sync.idle();
    if (prior !== 'empty') {
      assert.equal(sync.status().dropped, 1);
      assert.deepEqual(JSON.parse(fs.readFileSync(dir + '/.moga/dropped/1/' + file, 'utf8')), value);
      assert.equal(
        sent.some((m) => m.t === 'change'),
        false,
      );
    } else {
      const retry = sent.find((m) => m.t === 'change');
      assert.ok(retry);
      assert.equal(retry.seq, 2);
      await x.say(remote, retry);
      assert.partialDeepStrictEqual(remote.messages.at(-1), { t: 'applied', seq: 2, changes: [{ file, value }] });
    }
  });

test('a close during the plan check cannot revive the socket or fence a queued sender', async () => {
  const x = await inherited(false);
  const a = x.attach(),
    b = x.attach();
  const plan = x.pausePlan();
  const admitting = x.say(a, greet('A', 99));
  await plan.entered;
  const close = x.close(a);
  const second = x.say(b, greet('B', 1));
  const delayed = x.say(a, write('stale', 2));
  plan.resume();
  await Promise.all([admitting, close, second, delayed]);
  assert.equal(a.deserializeAttachment().who, null);
  assert.deepEqual(a.messages, []);
  await x.say(b, write('fresh', 2));
  assert.partialDeepStrictEqual(b.messages.at(-1), { t: 'applied', seq: 2, rev: 1 });
  assert.deepEqual(a.messages, []);
});

test('failure to persist the collision blocks the first broadcast and retries before admission', async () => {
  const x = await inherited();
  const put = x.storage.put;
  x.storage.put = async (entries) => {
    if ('s:' + shared in entries) throw Error('storage offline');
    await put(entries);
  };
  await assert.rejects(x.say(x.a, write('blocked')), /storage offline/);
  assert.ok(x.twins.every((s) => !s.messages.length));
  x.storage.put = put;
  const s = x.attach();
  await x.say(s, greet('single', 1));
  assert.partialDeepStrictEqual(s.messages.at(-1), { t: 'state', rev: 0, last: 0 });
  for (const old of x.twins) assert.partialDeepStrictEqual(old.messages.at(-1), { t: 'error', code: 'busy' });
});

test('a detached sender cannot write after the replacement has joined, even before the close callback', async () => {
  const x = await fixture();
  const old = x.attach(),
    next = x.attach();
  await x.say(old, greet('old'));
  x.drop(old);
  await x.say(next, greet('next'));
  await x.say(old, write('stale'));
  assert.equal(next.messages.at(-1)?.t, 'catchup');
  await x.close(old);
  await x.say(next, write('fresh'));
  assert.partialDeepStrictEqual(next.messages.at(-1), { t: 'applied', rev: 1, seq: 1, changes: [{ value: { name: 'fresh' } }] });
});

test('failed uploads can skip numbers beyond the fence before wake', async () => {
  const x = await inherited();
  const a = x.attach();
  await x.say(a, greet('writer', 1));
  await x.say(a, write('new edit', 4));
  await x.close(a);
  x.wake();
  const b = x.attach();
  await x.say(b, greet('old', 4));
  assert.partialDeepStrictEqual(b.messages.at(-1), { t: 'state', last: 0, forgot: true });
  await x.close(b);
  const back = x.attach();
  await x.say(back, greet('writer', 4));
  assert.partialDeepStrictEqual(back.messages.at(-1), { t: 'catchup', last: 4 });
});

test('a close waking the room frees the seat and starts the lease holder’s time away once', async () => {
  const x = await inherited();
  const [holder, rival] = x.twins;
  holder.serializeAttachment({ ...holder.deserializeAttachment(), device: 'home' });
  x.a.serializeAttachment({ ...x.a.deserializeAttachment(), read: true });
  const taken = { copy: shared, device: 'home', proc: 'old', epoch: 1, at: Date.now() };
  await x.storage.put({ 'a:request': { ...ask, state: 'taken', epoch: 1, taken } });
  await x.close(holder);
  assert.equal(x.a.deserializeAttachment().read, false);
  assert.partialDeepStrictEqual(rival.messages.at(-1), { t: 'error', code: 'busy' });
  const kept = await x.storage.get<{ taken: { away?: number } }>('a:request');
  assert.ok(kept?.taken.away);
  await x.close(rival);
  await x.close(holder);
  assert.equal(x.a.messages.filter((m) => m.t === 'ask' && !m.online).length, 1);
  assert.deepEqual(x.storage.all.get('a:request'), kept);
});
