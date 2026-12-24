import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test, type TestContext } from 'node:test';
import { LiveSync, type Socket } from '../ops/live-copy.ts';
import { deliver, memoryRoom, project, tick, write, virtualClock } from './live-room.ts';
import { schedules } from './collaboration-seeds.ts';

virtualClock();

const mac = { id: 'mac', name: 'Mac' };
const web = { id: 'web', name: 'Browser' };
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((release) => {
    resolve = release;
  });
  return { promise, resolve };
}

async function until(ok: () => boolean, why: string) {
  for (let i = 0; i < 300; i++) {
    if (ok()) return;
    await tick();
  }
  assert.fail(why);
}

function fixture(t: TestContext, space?: string) {
  const room = memoryRoom('u1', undefined, space);
  const clients: LiveSync[] = [];
  function copy(device: typeof mac, options: Partial<ConstructorParameters<typeof LiveSync>[2]> = {}) {
    const client = new LiveSync(project(clients.length ? {} : { 'moga.json': { name: 'asks' } }), 'agents', {
      device,
      gather: 0,
      token: () => 'good',
      connect: () => room.connect('good'),
      ...options,
    });
    clients.push(client);
    return client;
  }
  t.after(async () => {
    for (const c of clients) c.stop();
    for (const c of clients) {
      await c.idle();
      fs.rmSync(c.dir, { recursive: true, force: true });
    }
  });
  return { copy, room };
}

const shown = (c: LiveSync, chat: string) =>
  c.asks.show({ id: chat, messages: [] as { id: string; role: 'user' | 'agent'; text: string; at: string; status?: 'error' | 'running' }[] }).messages;
const queued = (c: LiveSync, chat: string) => shown(c, chat).map((m) => m.id);

test('an ask made while opening the first copy is delivered on state, and an online run is not taken back', async (t) => {
  const { copy } = fixture(t);
  const ran: string[] = [];
  const wait = gate();
  t.after(() => wait.resolve());
  const home = copy(mac, {
    run: async (_, input) => {
      ran.push(String(input.text));
      await wait.promise;
    },
  }).start();
  await until(() => home.state === 'live', 'home joins');
  const browser = copy(web).start();
  browser.ask('one', mac, { text: 'start' });
  await until(() => ran.length > 0, 'the initial state must flush waiting asks');
  assert.deepEqual(browser.asks.takeBack('one'), []);
  wait.resolve();
  await until(() => queued(browser, 'one').length === 0, 'no pending ask');
  assert.deepEqual(ran, ['start']);
});

schedules('home serializes remote asks across carry, retries, stop and lost completion', async (_seed, random, t) => {
  const { room, copy } = fixture(t);
  const choose = () => Math.floor(random() * 1024) % 2 === 1;
  const ran: string[] = [];
  const stopped: string[] = [];
  const blocker = gate();
  t.after(() => blocker.resolve());
  let caller!: Socket;
  const browser = copy(web, { connect: () => (caller = room.connect('good')) }).start();
  await until(() => browser.state === 'live', 'sender joins');
  const ask = (chat: string) => browser.ask(chat, mac, { text: chat });
  const first = ask('hold');
  const second = ask('carry');
  const last = ask('keep');
  await until(() => shown(browser, 'keep').at(-1)?.text.includes('离线') === true, 'offline echo');
  const replay = (a: typeof first) => caller.send(JSON.stringify({ t: 'ask', ask: a }));
  let dropped = false;
  let savedBeforeDone = false;
  let old!: Socket;
  let active = 0;
  let max = 0;
  const home = copy(mac, {
    connect: () => {
      const s = room.connect('good');
      old = s;
      const push = s.send;
      s.send = (text) => {
        const m = JSON.parse(text);
        if (!dropped && m.t === 'done' && m.id === last.id) {
          savedBeforeDone = !!room.saved.files['chats/keep.json'];
          dropped = true;
          return;
        }
        push(text);
      };
      return s;
    },
    stop: (chat) => stopped.push(chat),
    run: async (chat) => {
      ran.push(chat);
      max = Math.max(max, ++active);
      if (chat === 'hold') await blocker.promise;
      write(home, 'chats/' + chat + '.json', { id: chat, messages: [{ id: 'reply', role: 'agent', text: chat }] });
      active--;
    },
  }).start();
  await until(() => ran.length === 1 && queued(home, 'keep').includes(last.id), 'home queue');
  if (choose()) replay(first);
  if (choose()) replay(last);
  browser.stopTurn('hold');
  await until(() => stopped.includes('hold'), 'stop reaches home');
  // The sender takes a queued request back only while its home is away (every copy hears when it leaves).
  assert.deepEqual(browser.asks.takeBack('carry'), [], 'the home is here: it runs the request');
  home.stop();
  await until(() => shown(browser, 'carry').at(-1)?.text.includes('离线') === true, 'the sender hears the home left');
  assert.deepEqual(browser.asks.takeBack('carry'), ['carry']);
  assert.deepEqual(browser.asks.takeBack('carry'), []);
  // The room removed this request while home was away. Its old queue must not
  // restart it, even though the cancellation itself was never delivered there.
  home.start();
  await until(() => home.state === 'live' && queued(home, 'keep').includes(last.id), 'home reconciles its queue');
  await until(() => !queued(home, 'carry').includes(second.id), 'queued ask removed');
  if (choose()) replay(second);
  blocker.resolve();
  await until(() => dropped, 'first completion intentionally lost');
  const previous = old;
  home.stop();
  home.start();
  await until(() => home.state === 'live' && previous !== old, 'home returns');
  previous.onmessage?.({ data: JSON.stringify({ t: 'ask', ask: { ...first, id: 'late', chat: 'late' }, online: true }) });
  await until(() => !queued(browser, 'keep').includes(last.id), 'completion re-acknowledged');
  if (choose()) replay(last);
  const barrier = ask('barrier');
  await until(() => !queued(browser, 'barrier').includes(barrier.id), 'all earlier messages delivered');
  assert.equal(savedBeforeDone, true);
  assert.equal(max, 1);
  assert.deepEqual(ran, ['hold', 'keep', 'barrier']);
  assert(!('chats/carry.json' in room.saved.files));
  assert('chats/keep.json' in room.saved.files);
  assert.deepEqual(queued(browser, 'keep'), []);
  assert.deepEqual(queued(browser, 'carry'), []);
});

for (const lost of [false, true])
  test('a member who leaves while an ask waits cannot start that turn on the home device, notice lost=' + lost, async (t) => {
    const org = 'org_agent';
    const { copy, room } = fixture(t, org);
    const blocker = gate();
    t.after(() => blocker.resolve());
    let socket!: Socket;
    const ran: string[] = [];
    const home = copy(mac, {
      connect: () => (socket = room.connect('person:owner')),
      run: async (chat) => {
        ran.push(chat);
        if (chat === 'hold') await blocker.promise;
      },
    }).start();
    await until(() => home.state === 'live', 'home joins');
    const owner = copy(web, { connect: () => room.connect('person:owner') }).start();
    const other = copy({ id: 'other', name: 'Other' }, { connect: () => room.connect('person:other') }).start();
    await until(() => owner.state === 'live' && other.state === 'live', 'members join');
    owner.ask('hold', mac, { text: 'hold' });
    await until(() => ran.length === 1, 'first turn starts');
    const pending = other.ask('revoked', mac, { text: 'revoked' });
    await until(() => queued(home, 'revoked').includes(pending.id), 'revoked turn in queue');
    if (lost) home.stop();
    const notice = await room.core.asks.cancel(org, 'other');
    assert.deepEqual(notice, [{ to: 'all', msg: { t: 'done', id: pending.id } }]);
    if (lost) home.start();
    else for (const { msg } of notice) deliver(socket, msg);
    await until(() => queued(home, 'revoked').length === 0, 'home has seen cancellation');
    owner.ask('next', mac, { text: 'next' });
    blocker.resolve();
    await until(() => ran.includes('next'), 'owner can still send');
    assert.deepEqual(ran, ['hold', 'next']);
  });

test('a read-only home waits for edit access before starting the turn', async (t) => {
  const { room, copy } = fixture(t);
  let socket!: Socket;
  const ran: string[] = [];
  const home = copy(mac, {
    connect: () => (socket = room.connect('good')),
    run: async (chat) => {
      ran.push(chat);
    },
  }).start();
  await until(() => home.state === 'live', 'home joins');
  deliver(socket, { t: 'read', limit: 1 });
  await until(() => !!home.status().read, 'home read-only');
  const sender = copy(web).start();
  await until(() => sender.state === 'live', 'sender joins');
  const a = sender.ask('ask', mac, { text: 'ask' });
  await until(() => queued(home, 'ask').includes(a.id), 'home queued');
  assert.deepEqual(ran, []);
  deliver(socket, { t: 'read', limit: null });
  await until(() => !queued(sender, 'ask').includes(a.id), 'home finished');
  assert.deepEqual(ran, ['ask']);
  const done: string[] = [];
  const send = socket.send;
  socket.send = (text) => {
    const m = JSON.parse(text);
    if (m.t === 'done') done.push(m.id);
    send(text);
  };
  // A replay while read-only needs a done once editing is restored.
  deliver(socket, { t: 'read', limit: 1 });
  deliver(socket, { t: 'ask', ask: a, online: true });
  deliver(socket, { t: 'ask', ask: { ...a, id: 'barrier', chat: 'barrier' }, online: true });
  await until(() => queued(home, 'barrier').includes('barrier'), 'read-only replay arrived');
  assert.deepEqual(done, []);
  deliver(socket, { t: 'done', id: 'barrier' });
  deliver(socket, { t: 'read', limit: null });
  await until(() => !home.status().read, 'edit access restored');
  assert.deepEqual(done, [a.id]);
  assert.deepEqual(ran, ['ask']);
});

for (const accepted of [false, true])
  test('unknown outcome on disconnect never reissues a turn, accepted=' + accepted, async (t) => {
    const { room, copy } = fixture(t);
    const ran: string[] = [];
    const home = copy(mac, {
      run: async (chat) => {
        ran.push(chat);
      },
    }).start();
    await until(() => home.state === 'live', 'home joins');
    let attempts = 0;
    let previous!: Socket;
    const caller = copy(web, {
      connect: () => {
        const s = room.connect('good');
        const send = s.send;
        s.send = (text) => {
          if (JSON.parse(text).t === 'ask') {
            attempts++;
            if (!accepted) return;
          }
          send(text);
        };
        previous = s;
        return s;
      },
    }).start();
    await until(() => caller.state === 'live', 'caller joins');
    const old = previous;
    old.onmessage = () => {};
    caller.ask('send', mac, { text: 'send' });
    if (accepted) {
      await until(() => ran.includes('send') && !queued(home, 'send').length, 'the reply reached the room but neither echo reached the sender');
    }
    caller.stop();
    caller.start();
    await until(() => caller.state === 'live' && previous !== old, 'caller rejoined');
    assert.equal(attempts, 1);
    assert.deepEqual(caller.asks.takeBack('send'), []);
    assert.equal(shown(caller, 'send').at(-1)?.status, 'error');
    assert.deepEqual(ran, accepted ? ['send'] : []);
  });
