// Issue #2045: a chat ask handed to its home device (ops/live-asks.ts, hub/room-asks.ts) when that device's process is
// killed, its network drops, another copy takes the ask over, or access changes between taking the ask and running it.
// The home runs in a child process (test/live-ask-home.ts) killed with SIGKILL and started again from what the device
// kept (the project folder, what it agreed with the room and its copy record), as the app is after a crash. The run
// stands for chat_send: its tool writes compositions/<chat>.json { runs } (an effect the room hears at once), then the
// turn's chat file. `runs` above 1 in the room is the same request executed twice.
//
// The home takes each ask under a lease from the room (hub/room-asks.ts), and the room fences what a lease that is not
// current sends; formal/agent/Takeover.tla is the design.
//
//   node --import ./test/home.ts --test --test-concurrency=1 test/live-agent-handoff.test.ts
//   SCHEDULE_SEED=2 node --import ./test/home.ts --test test/live-agent-handoff.test.ts
import assert from 'node:assert/strict';
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { LiveSync, type Socket } from '../ops/live-copy.ts';
import { deliver, memoryRoom, project, tick, write } from './live-room.ts';
import { schedules } from './collaboration-seeds.ts';

type Room = ReturnType<typeof memoryRoom>;
const mac = { id: 'mac', name: 'Mac' };
const web = { id: 'web', name: 'Browser' };
const CHILD = path.join(import.meta.dirname, 'live-ask-home.ts');

async function until(ok: () => boolean, why: string, rounds = 600) {
  for (let i = 0; i < rounds; i++) {
    if (ok()) return;
    await tick();
  }
  assert.fail(why);
}
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}
/** How often the request's tool ran, as the room has it. */
const runs = (room: Room, chat: string) => (room.saved.files[`compositions/${chat}.json`] as { runs: number } | undefined)?.runs ?? 0;
const waits = (room: Room, id: string) => room.core.asks['asks'].has(id) as boolean;
const askState = (room: Room, id: string) => (room.core.asks['asks'].get(id) as { state?: string } | undefined)?.state;

type Stage = { stage: string; chat: string; text: string; pid: number };

/** The home device: its folder and kept state survive each process; `start` is the app starting again. */
function homeDevice(t: TestContext, room: Room, gates: string[]) {
  const dir = project({});
  const state = path.join(dir, '..', path.basename(dir) + '.kept.json');
  const stages: Stage[] = [];
  let child: ChildProcess | null = null;
  let offline = false;
  const parked: (() => void)[] = [];
  const live = new Map<string, Socket>();
  const device = {
    dir,
    stages,
    state: '',
    start() {
      const me = fork(CHILD, [JSON.stringify({ dir, state, device: mac, gates })], { execArgv: process.execArgv, stdio: 'inherit' });
      child = me;
      me.on('message', (m: { t: string; id: string; text: string; state: string } & Stage) => {
        if (m.t === 'stage')
          stages.push({
            stage: m.stage,
            chat: m.chat,
            text: m.text,
            pid: m.pid,
          });
        if (m.t === 'state') device.state = m.state;
        if (m.t === 'connect') {
          const wire = () => {
            if (child !== me) return;
            const s = room.connect('good');
            live.set(m.id, s);
            s.onopen = () => me.connected && me.send({ t: 'open', id: m.id });
            s.onmessage = (e) => me.connected && me.send({ t: 'msg', id: m.id, data: e.data });
            s.onclose = () => {
              live.delete(m.id);
              if (me.connected) me.send({ t: 'close', id: m.id });
            };
          };
          if (offline) parked.push(wire);
          else wire();
        }
        if (m.t === 'send') live.get(m.id)?.send(m.text);
        if (m.t === 'close') live.get(m.id)?.close();
      });
      me.on('exit', () => {
        // the room sees the socket of a killed process close
        for (const s of live.values()) s.close();
      });
      return device;
    },
    go: () => child?.send({ t: 'go' }),
    /** SIGKILL: no done, no flush, no goodbye. */
    async kill() {
      const me = child!;
      child = null;
      device.state = '';
      if (me.exitCode === null && me.signalCode === null) {
        const exited = new Promise((r) => me.once('exit', r));
        me.kill('SIGKILL');
        await exited;
      }
      await tick();
    },
    /** The network drops: the process runs on, its sockets close and it cannot reach the room until `heal`. */
    partition() {
      offline = true;
      for (const s of live.values()) s.close();
    },
    heal() {
      offline = false;
      for (const w of parked.splice(0)) w();
    },
    ran: (chat: string, stage = 'took') => stages.filter((s) => s.chat === chat && s.stage === stage).length,
  };
  t.after(async () => {
    if (child) await device.kill();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(state, { force: true });
  });
  return device;
}

/** A copy in this process: the person's browser that sends the asks. */
function sender(t: TestContext, room: Room, token = 'good', files: Record<string, unknown> = { 'moga.json': { name: 'asks' } }, device = web) {
  const c = new LiveSync(project(files), 'agents', {
    device,
    gather: 0,
    token: () => token,
    connect: () => room.connect(token),
  });
  t.after(async () => {
    c.stop();
    await c.idle();
    fs.rmSync(c.dir, { recursive: true, force: true });
  });
  return c.start();
}
const shown = (c: LiveSync, chat: string) =>
  c.show({
    id: chat,
    messages: [] as {
      id: string;
      role: 'user' | 'agent';
      text: string;
      at: string;
      status?: 'error' | 'running';
    }[],
  }).messages;

/** The sender carries an ask it took back into a turn of its own (chat_send with an API engine, liveAsk): its tool runs here. */
function runHere(c: LiveSync, chat: string) {
  const f = path.join(c.dir, 'compositions', `${chat}.json`);
  const before = fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as { runs: number }).runs : 0;
  write(c, `compositions/${chat}.json`, { runs: before + 1 });
}

// ---- 1. The home process is killed, another copy may take over, the original comes back --------------------------

test('(a) home killed before it takes the ask: the next process runs it once', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, []).start();
  await until(() => home.state === 'live', 'home joins');
  await home.kill();
  const ask = browser.ask('a', mac, { text: 'make a title' });
  await until(() => waits(room, ask.id), 'room keeps the ask');
  assert.match(shown(browser, 'a').at(-1)!.text, /离线/);
  home.start();
  await until(() => !waits(room, ask.id), 'home ran and completed it');
  assert.equal(home.ran('a'), 1);
  assert.equal(runs(room, 'a'), 1);
});

test('(b) home killed after it took the ask, before any tool ran: the next process starts it again, the tool runs once', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('b', mac, { text: 'make a title' });
  await until(() => home.ran('b') === 1, 'home took it');
  await home.kill();
  home.start();
  await until(() => home.ran('b') === 2, 'the new process takes the same ask again');
  home.go();
  await until(() => !waits(room, ask.id), 'completed');
  // The turn was handed to the engine twice (the Claude Code session saw the message twice); its tool ran once.
  assert.equal(runs(room, 'b'), 1);
});

for (const at of ['executed', 'written'] as const)
  test(`(c) home killed after the tool ran, before done reached the room (${at}): the next process must not run it again`, async (t) => {
    const room = memoryRoom();
    const browser = sender(t, room);
    await until(() => browser.state === 'live', 'sender joins');
    const home = homeDevice(t, room, [at]).start();
    await until(() => home.state === 'live', 'home joins');
    const ask = browser.ask('c', mac, { text: 'make a title' });
    await until(() => runs(room, 'c') === 1 && (at === 'executed' || 'chats/c.json' in room.saved.files), 'the effect reached the room');
    await home.kill();
    assert.equal(waits(room, ask.id), true, 'the room still keeps the ask: no done');
    home.start();
    await until(() => home.state === 'live', 'home back');
    for (let i = 0; i < 40; i++) {
      home.go();
      await tick();
    }
    // what the person and the agents should see instead: the outcome is unknown, not "will run when online"
    assert.equal(runs(room, 'c'), 1, `the tool ran ${runs(room, 'c')} times`);
  });

test('(c) home killed after the tool ran; the sender takes the ask over; the original comes back: the work is done once', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['executed']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('c2', mac, { text: 'make a title' });
  await until(() => runs(room, 'c2') === 1, 'the effect reached the room');
  await home.kill();
  // the sender's socket drops and it rejoins: the room replays the ask with its home offline
  browser.stop();
  browser.start();
  await until(() => browser.state === 'live' && shown(browser, 'c2').at(-1)?.text.includes('离线') === true, 'sender sees home offline');
  // taken: never handed back as unsent words
  const carried = browser.takeBack('c2');
  if (carried.length) runHere(browser, 'c2');
  home.start();
  await until(() => home.state === 'live', 'home back');
  // the new process's hello ends the dead one's lease: something landed under it, so its outcome is unknown
  await until(() => askState(room, ask.id) === 'unknown', 'outcome unknown');
  home.go();
  await tick();
  await browser.idle();
  await until(() => runs(room, 'c2') >= 1, 'synced');
  assert.equal(home.ran('c2'), 1, 'the original home does not run it again: its outcome is unknown, not waiting');
  assert.deepEqual(carried, [], 'an ask whose tool may have run is not handed back as unsent words');
  assert.equal(runs(room, 'c2'), 1);
});

// A home that is only cut off runs on: the sender, seeing it offline, takes the ask over; the home's stale turn ends
// and is written when its network comes back. The seed picks where the cut falls and when the sender rejoins.
schedules(
  'a cut-off home and a sender that takes over never both execute, and the stale turn is not written back',
  async (seed, random, t) => {
    const stages = ['took', 'executed', 'written'] as const;
    // seeds 1, 2, 3 cut at each stage in turn; the low bits of a draw pick the order (the first draws of small seeds are close)
    const at = stages[(seed - 1) % 3]!;
    const rejoinFirst = Math.floor(random() * 2 ** 20) % 2 === 1;
    const room = memoryRoom();
    const browser = sender(t, room);
    await until(() => browser.state === 'live', 'sender joins');
    const home = homeDevice(t, room, [...stages]).start();
    await until(() => home.state === 'live', 'home joins');
    const ask = browser.ask('p', mac, { text: 'make a title' });
    const reached = {
      took: () => home.ran('p') === 1,
      executed: () => home.ran('p', 'executed') === 1,
      written: () => home.ran('p', 'written') === 1,
    };
    for (const s of stages) {
      await until(reached[s], `home at ${s}`);
      if (s === at) break;
      home.go();
    }
    home.partition();
    if (rejoinFirst) {
      browser.stop();
      browser.start();
    }
    await until(() => browser.state === 'live', 'sender live');
    if (!rejoinFirst) {
      browser.stop();
      browser.start();
      await until(() => browser.state === 'live', 'sender rejoined');
    }
    await until(() => shown(browser, 'p').at(-1)?.text.includes('离线') === true, 'sender sees the home offline');
    const carried = browser.takeBack('p');
    if (carried.length) runHere(browser, 'p');
    await browser.idle();
    // the stale executor finishes and comes back
    for (let i = 0; i < 3; i++) {
      home.go();
      await tick();
    }
    home.heal();
    await until(() => home.state === 'live', 'home back');
    await until(() => !waits(room, ask.id), 'settled');
    for (let i = 0; i < 20; i++) await tick();
    const executed = home.ran('p', 'executed') + (carried.length ? 1 : 0);
    // the stale turn's conversation, written by the cut-off home after the sender took the ask over
    const stale = JSON.stringify(room.saved.files['chats/p.json'] ?? null).includes('reply-');
    t.diagnostic(
      `seed=${seed} cut at=${at} rejoinFirst=${rejoinFirst} carried=${carried.length} runs=${runs(room, 'p')} executions=${executed} staleChat=${stale}`,
    );
    assert.equal(stale && carried.length > 0, false, 'the stale executor wrote its turn back after the ask was taken over');
    assert.equal(executed, 1, `executed ${executed} times (cut at ${at})`);
    assert.equal(runs(room, 'p'), 1);
  },
  3,
);

// ---- 2. Permission at the execution boundary ------------------------------------------------------------------

/** An organization's room with the home (owner's computer), the owner's browser and another member who asks. */
async function orgRoom(t: TestContext, runner: (chat: string) => Promise<void>) {
  const org = 'org_agent';
  const room = memoryRoom('u1', undefined, org);
  let homeSocket!: Socket;
  const home = new LiveSync(project({ 'moga.json': { name: 'asks' } }), 'agents', {
    device: mac,
    gather: 0,
    token: () => 'person:owner',
    connect: () => (homeSocket = room.connect('person:owner')),
    run: runner,
  });
  t.after(async () => {
    home.stop();
    await home.idle();
    fs.rmSync(home.dir, { recursive: true, force: true });
  });
  home.start();
  await until(() => home.state === 'live', 'home joins');
  const other = sender(t, room, 'person:other', {}, { id: 'other', name: 'Other' });
  await until(() => other.state === 'live', 'member joins');
  return { room, home, other, org, socket: () => homeSocket };
}

for (const at of ['before the tool', 'after the tool'] as const)
  test(`the asker is removed after the home took the ask, ${at}: nothing runs or is written for them afterwards`, async (t) => {
    const toolGo = gate();
    const writeGo = gate();
    t.after(() => (toolGo.resolve(), writeGo.resolve()));
    const stopped: string[] = [];
    let tool = 0;
    const { room, home, other, org } = await orgRoom(t, async (chat) => {
      await toolGo.promise;
      tool++;
      write(home, `compositions/${chat}.json`, { runs: tool });
      await writeGo.promise;
      write(home, `chats/${chat}.json`, {
        id: chat,
        messages: [{ id: 'reply', role: 'agent', text: 'done' }],
      });
    });
    home['o'].stop = (chat: string) => stopped.push(chat);
    const ask = other.ask('r', mac, { text: 'delete the intro' });
    await until(() => waits(room, ask.id), 'room keeps it');
    if (at === 'after the tool') {
      toolGo.resolve();
      await until(() => runs(room, 'r') === 1, 'tool effect landed');
    }
    // the membership notice: the room cancels the ask and tells every copy
    const notice = await room.core.asks.cancel(org, 'other');
    assert.deepEqual(notice, [{ to: 'all', msg: { t: 'done', id: ask.id } }], 'queue cancel reaches the room');
    toolGo.resolve();
    writeGo.resolve();
    for (let i = 0; i < 20; i++) await tick();
    await home.idle();
    if (at === 'before the tool') {
      assert.deepEqual(stopped, ['r'], 'the home stops the turn it was running for the removed member');
      assert.equal(runs(room, 'r'), 0, 'the tool never ran after removal');
    } else {
      assert.equal(runs(room, 'r'), 1, 'what already ran stays (it cannot be recalled)');
      const chat = room.saved.files['chats/r.json'] as { messages: { status?: string; code?: string }[] } | undefined;
      assert.ok(
        chat?.messages.some((m) => m.status === 'error' && m.code === 'ask/revoked'),
        'the conversation says the turn ran for someone who lost access',
      );
    }
  });

test('the home only views (plan downgrade) between take and execute: the edit waits locally, lands once edit access returns', async (t) => {
  const go = gate();
  t.after(() => go.resolve());
  let tool = 0;
  const { room, home, other, socket } = await orgRoom(t, async (chat) => {
    await go.promise;
    tool++;
    write(home, `compositions/${chat}.json`, { runs: tool });
    write(home, `chats/${chat}.json`, {
      id: chat,
      messages: [{ id: 'reply', role: 'agent', text: 'done' }],
    });
  });
  const ask = other.ask('v', mac, { text: 'tint the sky' });
  await until(() => waits(room, ask.id), 'queued');
  await tick();
  deliver(socket(), { t: 'read', limit: 1 });
  await until(() => !!home.status().read, 'home only views');
  go.resolve();
  for (let i = 0; i < 20; i++) await tick();
  // The tool ran on the home's own files while it only viewed: the room has none of it, and the ask still waits.
  assert.equal(tool, 1);
  assert.equal(runs(room, 'v'), 0);
  assert.equal(waits(room, ask.id), true);
  deliver(socket(), { t: 'read', limit: null });
  await until(() => !waits(room, ask.id), 'done once edit access is back');
  assert.equal(runs(room, 'v'), 1);
  assert.equal(tool, 1);
});

test('the asker only views (plan downgrade) after the ask was accepted: the home re-checks before running it', async (t) => {
  const ran: string[] = [];
  const blocker = gate();
  t.after(() => blocker.resolve());
  const { room, other } = await orgRoom(t, async (chat) => {
    ran.push(chat);
    if (chat === 'first') await blocker.promise;
  });
  other.ask('first', mac, { text: 'first' });
  await until(() => ran.length === 1, 'first runs');
  const second = other.ask('second', mac, { text: 'second' });
  await until(() => waits(room, second.id), 'second queued behind');
  // the asker's copy is turned to a reader: it may not change the project now
  room.read(other['socket']!, 1);
  await until(() => !!other.status().read, 'asker only views');
  blocker.resolve();
  for (let i = 0; i < 20; i++) await tick();
  assert.deepEqual(ran, ['first'], 'an ask whose author may no longer edit does not start');
});

// ---- 3. The same request twice ----------------------------------------------------------------------------------

test('the same ask delivered twice to one running home runs once (request identity, one process)', async (t) => {
  const room = memoryRoom();
  let raw!: Socket;
  const browser = new LiveSync(project({ 'moga.json': { name: 'asks' } }), 'agents', {
    device: web,
    gather: 0,
    token: () => 'good',
    connect: () => (raw = room.connect('good')),
  });
  t.after(async () => {
    browser.stop();
    await browser.idle();
    fs.rmSync(browser.dir, { recursive: true, force: true });
  });
  browser.start();
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, []).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('i', mac, { text: 'once' });
  await until(() => !waits(room, ask.id), 'ran');
  raw.send(JSON.stringify({ t: 'ask', ask }));
  await until(() => waits(room, ask.id), 'the retry is a new entry in the room');
  await until(() => !waits(room, ask.id), 'acknowledged again');
  assert.equal(home.ran('i'), 1, 'the home remembers it ran this id');
  assert.equal(runs(room, 'i'), 1);
});

test('when the home vanished mid-turn the asker sees an unknown outcome and the commits so far, not "runs when online"', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['executed']).start();
  await until(() => home.state === 'live', 'home joins');
  browser.ask('u', mac, { text: 'make a title' });
  await until(() => runs(room, 'u') === 1, 'the effect reached the room');
  await home.kill();
  browser.stop();
  browser.start();
  await until(() => browser.state === 'live', 'sender rejoins');
  await until(() => shown(browser, 'u').length > 0, 'shown');
  const last = shown(browser, 'u').at(-1)!;
  assert.equal(last.status, 'error', `shown as: ${last.status} "${last.text}"`);
  assert.doesNotMatch(last.text, /上线后执行/);
});

// ---- 4. A person gives up on a silent home, then confirms ----------------------------------------------------------

test('a person gives up on a cut-off home: its late result is kept aside there, and runs again only once confirmed', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took', 'executed', 'written']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('g', mac, { text: 'make a title' });
  await until(() => home.ran('g') === 1, 'took');
  home.go();
  await until(() => runs(room, 'g') === 1, 'the tool landed under the lease');
  home.partition();
  browser.stop();
  browser.start();
  await until(() => browser.state === 'live' && shown(browser, 'g').at(-1)?.status === 'error', 'the sender sees the outcome in doubt');
  assert.deepEqual(browser.takeBack('g'), [], 'a taken ask is never handed back');
  assert.equal(browser.asks.abandon(ask.id), true);
  await until(() => askState(room, ask.id) === 'unknown', 'given up: unknown, something landed under it');
  // the cut-off home finishes its turn and comes back under a lease that is not current
  home.go();
  await until(() => home.ran('g', 'written') === 1, 'the stale turn wrote its conversation');
  home.go();
  home.heal();
  await until(() => {
    const chat = room.saved.files['chats/g.json'] as { messages: { code?: string }[] } | undefined;
    return !!chat?.messages.some((m) => m.code === 'ask/fenced');
  }, 'the conversation says the late result was not written');
  assert.ok(!JSON.stringify(room.saved.files['chats/g.json']).includes('reply-'), 'the stale reply did not land');
  assert.ok(fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'chats', 'g.json')), 'kept aside on the home');
  assert.equal(runs(room, 'g'), 1);
  assert.equal(waits(room, ask.id), true, 'unknown until a person decides');
  // the person read the conversation and the commit, and asks for it again
  await until(() => browser.asks.unknown('g')?.id === ask.id, 'the sender knows the ask is in doubt');
  assert.deepEqual(
    browser.asks.unknown('g')!.commits.map((c) => typeof c.rev),
    ['number'],
  );
  assert.equal(browser.asks.confirm(ask.id), true);
  await until(() => home.ran('g') === 2, 'the home runs it again, confirmed');
  for (let i = 0; i < 3; i++) {
    home.go();
    await tick();
  }
  await until(() => !waits(room, ask.id), 'done');
  assert.equal(runs(room, 'g'), 2, 'the second execution is the one the person confirmed');
});

test('a room from before leases: the home runs its asks as before, and its status says so', async (t) => {
  const room = memoryRoom();
  // the room's asks as a room from before says them: no state
  const connect = () => {
    const s = room.connect('good');
    const wrapped: Socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send: (text: string) => {
        const m = JSON.parse(text) as { t: string };
        if (m.t === 'take' || m.t === 'check') assert.fail(`a room from before never hears ${m.t}`);
        s.send(text);
      },
      close: () => s.close(),
    };
    s.onopen = () => wrapped.onopen?.();
    s.onclose = () => wrapped.onclose?.();
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { t: string; state?: string; taken?: unknown };
      if (m.t === 'ask') {
        delete m.state;
        delete m.taken;
      }
      wrapped.onmessage?.({ data: JSON.stringify(m) });
    };
    return wrapped;
  };
  let ran = 0;
  const home = new LiveSync(project({ 'moga.json': { name: 'asks' } }), 'agents', {
    device: mac,
    gather: 0,
    token: () => 'good',
    connect,
    run: async (chat) => {
      ran++;
      write(home, `chats/${chat}.json`, { id: chat, messages: [{ id: 'reply', role: 'agent', text: 'done' }] });
    },
  });
  t.after(async () => {
    home.stop();
    await home.idle();
    fs.rmSync(home.dir, { recursive: true, force: true });
  });
  home.start();
  await until(() => home.state === 'live', 'home joins');
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const ask = browser.ask('o', mac, { text: 'old' });
  await until(() => ran === 1 && !waits(room, ask.id), 'run and done without a lease');
  assert.equal(home.status().asks, 'unleased');
});
