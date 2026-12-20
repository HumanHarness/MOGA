// #1618. Exercise the real room with a space that can remove a member during an awaited operation.
import assert from 'node:assert/strict';
import { test } from 'node:test';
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
  const wake = () => new Room({ storage, getWebSockets: () => sockets } as never, env);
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
