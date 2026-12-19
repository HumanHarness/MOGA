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
import { LEASE_MS, RoomAsks } from '../hub/room-asks.ts';
import { noteFenced } from '../ops/live-fence.ts';
import { adopt, liveAbandon, liveAsk } from '../ops/live-sync.ts';
import type { LeaseWhy } from '../core/sync-patch.ts';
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
function homeDevice(t: TestContext, room: Room, gates: string[], token = 'good') {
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
            const s = room.connect(token);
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
    /** The person edits a file on the home with a MOGA operation (history records it as theirs); merge: into the JSON
     * there; by: a conversation's turn on the home wrote it with its own file tools. */
    edit: (file: string, value: unknown, o: { merge?: boolean; by?: { chat: string; message: string } } = {}) =>
      child?.send({ t: 'edit', file, value, ...o }),
    /** The person on the home sends a message of their own to a chat there. */
    say: (chat: string, text: string) => child?.send({ t: 'say', chat, text }),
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
  c.asks.show({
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
  const ask = browser.ask('caska', mac, { text: 'make a title' });
  await until(() => waits(room, ask.id), 'room keeps the ask');
  assert.match(shown(browser, 'caska').at(-1)!.text, /离线/);
  home.start();
  await until(() => !waits(room, ask.id), 'home ran and completed it');
  assert.equal(home.ran('caska'), 1);
  assert.equal(runs(room, 'caska'), 1);
});

test('(b) home killed after it took the ask, before any tool ran: the next process starts it again, the tool runs once', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskb', mac, { text: 'make a title' });
  await until(() => home.ran('caskb') === 1, 'home took it');
  await home.kill();
  home.start();
  await until(() => home.ran('caskb') === 2, 'the new process takes the same ask again');
  home.go();
  await until(() => !waits(room, ask.id), 'completed');
  // The turn was handed to the engine twice (the Claude Code session saw the message twice); its tool ran once.
  assert.equal(runs(room, 'caskb'), 1);
});

for (const at of ['executed', 'written'] as const)
  test(`(c) home killed after the tool ran, before done reached the room (${at}): the next process must not run it again`, async (t) => {
    const room = memoryRoom();
    const browser = sender(t, room);
    await until(() => browser.state === 'live', 'sender joins');
    const home = homeDevice(t, room, [at]).start();
    await until(() => home.state === 'live', 'home joins');
    const ask = browser.ask('caskc', mac, { text: 'make a title' });
    await until(() => runs(room, 'caskc') === 1 && (at === 'executed' || 'chats/caskc.json' in room.saved.files), 'the effect reached the room');
    await home.kill();
    assert.equal(waits(room, ask.id), true, 'the room still keeps the ask: no done');
    home.start();
    await until(() => home.state === 'live', 'home back');
    for (let i = 0; i < 40; i++) {
      home.go();
      await tick();
    }
    // what the person and the agents should see instead: the outcome is unknown, not "will run when online"
    assert.equal(runs(room, 'caskc'), 1, `the tool ran ${runs(room, 'caskc')} times`);
  });

test('(c) home killed after the tool ran; the sender takes the ask over; the original comes back: the work is done once', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['executed']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskc2', mac, { text: 'make a title' });
  await until(() => runs(room, 'caskc2') === 1, 'the effect reached the room');
  await home.kill();
  // the sender's socket drops and it rejoins: the room replays the ask with its home offline
  browser.stop();
  browser.start();
  await until(() => browser.state === 'live' && shown(browser, 'caskc2').at(-1)?.text.includes('离线') === true, 'sender sees home offline');
  // taken: never handed back as unsent words
  const carried = browser.asks.takeBack('caskc2');
  if (carried.length) runHere(browser, 'caskc2');
  home.start();
  await until(() => home.state === 'live', 'home back');
  // the new process's hello ends the dead one's lease: something landed under it, so its outcome is unknown
  await until(() => askState(room, ask.id) === 'unknown', 'outcome unknown');
  home.go();
  await tick();
  await browser.idle();
  await until(() => runs(room, 'caskc2') >= 1, 'synced');
  assert.equal(home.ran('caskc2'), 1, 'the original home does not run it again: its outcome is unknown, not waiting');
  assert.deepEqual(carried, [], 'an ask whose tool may have run is not handed back as unsent words');
  assert.equal(runs(room, 'caskc2'), 1);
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
    const ask = browser.ask('caskp', mac, { text: 'make a title' });
    const reached = {
      took: () => home.ran('caskp') === 1,
      executed: () => home.ran('caskp', 'executed') === 1,
      written: () => home.ran('caskp', 'written') === 1,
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
    await until(() => shown(browser, 'caskp').at(-1)?.text.includes('离线') === true, 'sender sees the home offline');
    const carried = browser.asks.takeBack('caskp');
    if (carried.length) runHere(browser, 'caskp');
    await browser.idle();
    // the stale executor finishes and comes back
    for (let i = 0; i < 3; i++) {
      home.go();
      await tick();
    }
    home.heal();
    await until(() => home.state === 'live', 'home back');
    // a run that waited for the room while cut off goes on once back
    await until(() => (home.go(), !waits(room, ask.id)), 'settled');
    for (let i = 0; i < 20; i++) await tick();
    const executed = home.ran('caskp', 'executed') + (carried.length ? 1 : 0);
    // the stale turn's conversation, written by the cut-off home after the sender took the ask over
    const stale = JSON.stringify(room.saved.files['chats/caskp.json'] ?? null).includes('done by ');
    t.diagnostic(
      `seed=${seed} cut at=${at} rejoinFirst=${rejoinFirst} carried=${carried.length} runs=${runs(room, 'caskp')} executions=${executed} staleChat=${stale}`,
    );
    assert.equal(stale && carried.length > 0, false, 'the stale executor wrote its turn back after the ask was taken over');
    assert.equal(executed, 1, `executed ${executed} times (cut at ${at})`);
    assert.equal(runs(room, 'caskp'), 1);
  },
  3,
);

// A network drop is not a refusal (formal/agent/Takeover.tla Drop): the tool waits for the room, asks again once back,
// and the run goes on under the lease it still holds.
test('a brief network drop mid-run: the tool waits for the room and the run goes on under its lease, not fenced', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskn', mac, { text: 'make a title' });
  await until(() => home.ran('caskn') === 1, 'took');
  home.partition();
  home.go();
  for (let i = 0; i < 40; i++) await tick();
  assert.equal(home.ran('caskn', 'refused'), 0, 'cut off, the tool waits for the room instead of refusing');
  assert.equal(home.ran('caskn', 'executed'), 0);
  home.heal();
  await until(() => !waits(room, ask.id), 'done under the same lease once back');
  assert.equal(runs(room, 'caskn'), 1);
  const chat = room.saved.files['chats/caskn.json'] as { messages: { code?: string; status?: string; text?: string }[] };
  assert.ok(!chat.messages.some((m) => m.code), `no fence or refusal note: ${JSON.stringify(chat.messages.map((m) => m.code ?? m.status))}`);
  assert.match(chat.messages.at(-1)!.text ?? '', /done by /);
});

// The person goes on editing on the home while another device's ask runs there: their edits are theirs, never the
// run's, whatever becomes of the run.
test("the person edits on the home while a remote ask runs; the asker cancels: their edits sync and stay, and are not the ask's", async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took', 'executed']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskh', mac, { text: 'make a title' });
  await until(() => home.ran('caskh') === 1, 'took');
  home.go();
  await until(() => runs(room, 'caskh') === 1, "the run's tool landed under the lease");
  const intro = { title: 'intro' };
  home.edit('compositions/intro.json', intro);
  await until(() => room.saved.files['compositions/intro.json'] !== undefined, 'the edit reached the room');
  const introRev = room.applied.find((a) => a.changes.some((c) => c.file === 'compositions/intro.json'))!.rev;
  // the asker cancels while the turn still runs: the run has lost its lease
  assert.equal(browser.asks.abandon(ask.id), true);
  await until(() => !waits(room, ask.id), 'cancelled');
  for (let i = 0; i < 10; i++) await tick();
  const outro = { title: 'outro' };
  home.edit('compositions/outro.json', outro);
  await until(() => room.saved.files['compositions/outro.json'] !== undefined, "the person's edit syncs while the cancelled run is still going");
  home.go();
  await until(() => {
    const chat = room.saved.files['chats/caskh.json'] as { messages: { code?: string }[] } | undefined;
    return !!chat?.messages.some((m) => m.code === 'ask/cancelled');
  }, 'the run is fenced');
  for (let i = 0; i < 10; i++) await tick();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home.dir, 'compositions/intro.json'), 'utf8')), intro, 'not reverted on the home');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home.dir, 'compositions/outro.json'), 'utf8')), outro, 'not reverted on the home');
  assert.ok(!fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions', 'intro.json')));
  assert.ok(!fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions', 'outro.json')));
  const note = (room.saved.files['chats/caskh.json'] as { messages: { code?: string; commits?: { rev: number }[] }[] }).messages.find(
    (m) => m.code === 'ask/cancelled',
  )!;
  assert.ok(note.commits?.length, 'the run landed something under its lease');
  assert.ok(!note.commits.some((c) => c.rev === introRev), `the ask's changes leave out the person's edit (rev ${introRev})`);
});

// Another conversation on the home (the person's own Claude Code chat, writing with its own file tools: no MOGA
// operation) and a later turn of the person's in the ask's own chat are the person's, not the run's: when the asker is
// removed, their writes sync, are not counted as the ask's, and are not reverted.
for (const who of ['another conversation', "the person's own turn in the ask's chat"] as const)
  test(`${who} writes on the home while a remote ask runs; the asker is removed: those writes sync and stay`, async (t) => {
    const org = 'org_agent';
    const room = memoryRoom('u1', undefined, org);
    const home = homeDevice(t, room, ['took', 'executed'], 'person:owner').start();
    await until(() => home.state === 'live', 'home joins');
    const other = sender(t, room, 'person:other', { 'moga.json': { name: 'asks' } }, { id: 'other', name: 'Other' });
    await until(() => other.state === 'live', 'member joins');
    const ask = other.ask('caskx', mac, { text: 'make a title' });
    await until(() => home.ran('caskx') === 1, 'took');
    home.go();
    await until(() => runs(room, 'caskx') === 1, "the run's tool landed under the lease");
    const by = who === 'another conversation' ? { chat: 'cy', message: 'my' } : { chat: 'caskx', message: 'mine' };
    const one = { title: 'one' };
    home.edit('compositions/one.json', one, { by });
    await until(() => room.saved.files['compositions/one.json'] !== undefined, 'the write reached the room');
    const oneRev = room.applied.find((a) => a.changes.some((c) => c.file === 'compositions/one.json'))!.rev;
    // the asker is removed: the room cancels what it keeps for them, and refuses the run's changes from here on
    await room.core.asks.cancel(org, 'other');
    assert.equal(waits(room, ask.id), false);
    const two = { title: 'two' };
    home.edit('compositions/two.json', two, { by });
    await until(() => room.saved.files['compositions/two.json'] !== undefined, 'a write after the removal syncs');
    home.go();
    await until(() => {
      const chat = room.saved.files['chats/caskx.json'] as { messages: { code?: string }[] } | undefined;
      return !!chat?.messages.some((m) => m.code === 'ask/revoked');
    }, 'the run is fenced');
    for (let i = 0; i < 10; i++) await tick();
    for (const [f, v] of [
      ['one', one],
      ['two', two],
    ] as const) {
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home.dir, `compositions/${f}.json`), 'utf8')), v, `${f}: not reverted on the home`);
      assert.deepEqual(room.saved.files[`compositions/${f}.json`], v, `${f}: in the room`);
      assert.ok(!fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions', `${f}.json`)), `${f}: not kept aside`);
    }
    const note = (room.saved.files['chats/caskx.json'] as { messages: { code?: string; commits?: { rev: number }[] }[] }).messages.find(
      (m) => m.code === 'ask/revoked',
    )!;
    assert.ok(!note.commits?.some((c) => c.rev === oneRev), `the ask's changes leave out that write (rev ${oneRev})`);
  });

// A file both the run and the person changed is never the person's alone: while the run's lease is lost, it is kept
// aside with the run's result, and what is written back is the room's with the person's edit, whichever came first.
for (const first of ['the run', 'the person'] as const)
  test(`${first} changes a file first, the other after, once the run lost its lease: the run's part is kept aside, the person's stays`, async (t) => {
    const room = memoryRoom();
    const browser = sender(t, room);
    await until(() => browser.state === 'live', 'sender joins');
    const home = homeDevice(t, room, ['took', 'executed', 'late']).start();
    await until(() => home.state === 'live', 'home joins');
    home.edit('compositions/shared.json', { title: 'shared' });
    await until(() => room.saved.files['compositions/shared.json'] !== undefined, 'the file is in the room');
    const ask = browser.ask('casks2', mac, { text: 'make a title' });
    await until(() => home.ran('casks2') === 1, 'took');
    home.go();
    await until(() => home.ran('casks2', 'executed') === 1 && runs(room, 'casks2') === 1, 'the tool landed');
    // the asker cancels: the run's lease is lost from here on
    assert.equal(browser.asks.abandon(ask.id), true);
    await until(() => !waits(room, ask.id), 'cancelled');
    for (let i = 0; i < 10; i++) await tick();
    const shared = () => JSON.parse(fs.readFileSync(path.join(home.dir, 'compositions/shared.json'), 'utf8')) as Record<string, unknown>;
    if (first === 'the run') {
      home.go();
      await until(() => home.ran('casks2', 'late') === 1 && shared().run === 'casks2', 'the run writes the file');
      home.edit('compositions/shared.json', { person: 'p' }, { merge: true });
      await until(() => shared().person === 'p', 'the person writes it after');
    } else {
      // cut off, so the person's edit is not in the room before the run writes over it
      home.partition();
      home.edit('compositions/shared.json', { person: 'p' }, { merge: true });
      await until(() => shared().person === 'p', 'the person writes the file');
      home.go();
      await until(() => home.ran('casks2', 'late') === 1 && shared().run === 'casks2', 'the run writes it after');
      home.heal();
      await until(() => home.state === 'live', 'home back');
    }
    for (let i = 0; i < 20; i++) await tick();
    assert.equal((room.saved.files['compositions/shared.json'] as { run?: string }).run, undefined, "the run's part never reaches the room");
    home.go();
    await until(() => {
      const chat = room.saved.files['chats/casks2.json'] as { messages: { code?: string }[] } | undefined;
      return !!chat?.messages.some((m) => m.code === 'ask/cancelled');
    }, 'the run is fenced');
    const want = { title: 'shared', person: 'p' };
    await until(() => (room.saved.files['compositions/shared.json'] as { person?: string }).person === 'p', "the person's edit reaches the room");
    assert.deepEqual(room.saved.files['compositions/shared.json'], want);
    assert.deepEqual(shared(), want, "the home keeps the person's edit");
    const aside = JSON.parse(fs.readFileSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'compositions', 'shared.json'), 'utf8'));
    assert.equal(aside.run, 'casks2', "the run's result is kept aside");
  });

// The ask's gate is its own turn's: a turn of the person's in the same chat on the home (while the ask waits behind
// it, or after the ask's turn ended but before its end reached the room, as when the home is offline) is never checked
// against the ask's lease, so it neither waits for the room nor is stopped.
test("the ask's gate belongs to its own turn: none for the person's turns in that chat, none once its turn ended", async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const go = gate();
  t.after(() => go.resolve());
  let offline = false;
  let socket!: Socket;
  const home = new LiveSync(project({}), 'agents', {
    device: mac,
    gather: 0,
    token: () => 'good',
    // offline: a socket that never opens
    connect: () => (offline ? { send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null } : (socket = room.connect('good'))),
    run: async () => {
      await go.promise;
    },
  });
  t.after(async () => {
    home.stop();
    await home.idle();
    fs.rmSync(home.dir, { recursive: true, force: true });
  });
  home.start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskg', mac, { text: 'make a title' });
  await until(() => home.asks.runs() !== undefined, 'the home runs it under a lease');
  assert.equal(home.asks.gate('caskg', 'a message of the person'), undefined, "the person's own turn in the chat has no gate");
  assert.equal(typeof home.asks.gate('caskg', ask.id), 'function', "the ask's own turn is gated");
  offline = true;
  socket.close();
  await until(() => home.state !== 'live', 'the home is cut off');
  go.resolve();
  await until(() => home.asks['running']?.complete === true, "the ask's turn ended");
  assert.ok(home.asks.runs(), 'its end is not told yet: it still runs here');
  assert.equal(home.asks.gate('caskg', ask.id), undefined, 'a turn after it has no gate, even under its id');
  assert.equal(home.asks.gate('caskg', 'a later message of the person'), undefined);
});

// A message to a chat where a turn of the person's runs on the home waits for its own turn: its ask is done only once
// that turn ran, gated, never when it was only queued.
test("an ask queued behind the person's own turn on the home is done once its own turn ran, not when queued", async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took']).start();
  await until(() => home.state === 'live', 'home joins');
  home.say('caskq', 'my own message');
  await until(() => home.ran('caskq') === 1, "the person's turn runs on the home");
  const ask = browser.ask('caskq', mac, { text: 'make a title' });
  await until(() => askState(room, ask.id) === 'taken', 'the home took the ask');
  for (let i = 0; i < 40; i++) await tick();
  assert.equal(waits(room, ask.id), true, 'queued behind the running turn: not done yet');
  home.go();
  await until(() => home.ran('caskq') === 2, "the ask's own turn starts after the person's");
  assert.equal(waits(room, ask.id), true, 'its turn is running: not done yet');
  home.go();
  await until(() => !waits(room, ask.id), 'done once its turn ran');
  assert.equal(runs(room, 'caskq'), 2, "the person's turn and the ask's each ran their tool once");
});

// A transient failure of the membership service is no refusal: the room answers retry, the lease stays.
test('the membership service failing at a tool check answers retry, never a refusal: the lease holds', async () => {
  let down = false;
  const access = {
    begin() {},
    member: async () => {
      if (down) throw new Error('membership service unavailable');
      return true;
    },
    allowed: async () => true,
  };
  const asks = new RoomAsks({ access: access as never });
  const ask = { id: 'ask-retry', chat: 'cretry', home: mac, input: { text: 'x' }, at: '' };
  const member = (id: string) => ({ id, admin: false });
  await asks.receive('asker', member('u2'), 'org_a', { t: 'ask', ask }, () => true);
  const took = await asks.receive('home', member('u1'), 'org_a', { t: 'take', id: ask.id }, () => true, { device: mac.id, proc: 'p1' });
  const taken = took.find((o) => o.msg.t === 'taken')!.msg as { epoch: number };
  down = true;
  const check = await asks.receive('home', member('u1'), 'org_a', { t: 'check', id: ask.id, epoch: taken.epoch }, () => true, { device: mac.id, proc: 'p1' });
  assert.deepEqual(
    check.map((o) => o.msg),
    [{ t: 'error', code: 'retry', error: 'the room could not verify membership' }],
  );
  assert.equal(asks.holds('home', { ask: ask.id, epoch: taken.epoch }), null, 'the lease holds');
  down = false;
  const again = await asks.receive('home', member('u1'), 'org_a', { t: 'check', id: ask.id, epoch: taken.epoch }, () => true, { device: mac.id, proc: 'p1' });
  assert.deepEqual(
    again.map((o) => o.msg.t),
    ['checked'],
  );
});

// ---- Stuck asks: a person stops one a silent home took, the asker sees the home come and go, a lease runs out -----

test('a person stops an ask a silent home took before anything ran: it is cancelled, and the home never runs its tool', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('casks', mac, { text: 'make a title' });
  await until(() => home.ran('casks') === 1, 'took');
  home.partition();
  await until(() => shown(browser, 'casks').at(-1)?.text.includes('离线') === true, 'the sender sees the home away');
  assert.equal(browser.asks.stuck('casks'), ask.id, 'a taken ask on a silent home can be given up on');
  assert.equal(browser.asks.abandon(ask.id), true);
  await until(() => !waits(room, ask.id), 'cancelled: nothing had run under it');
  home.go();
  home.heal();
  await until(() => home.state === 'live', 'home back');
  await until(() => home.ran('casks', 'refused') === 1, "the home's tool is refused once back");
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(runs(room, 'casks'), 0);
});

test('the asker sees the home device leave and come back without rejoining', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took']).start();
  await until(() => home.state === 'live', 'home joins');
  // a request the home cannot take yet: the room keeps it waiting for the home device (as for a busy chat)
  const ask = browser.ask('caskw', mac, { text: 'make a title' });
  await until(() => home.ran('caskw') === 1, 'took');
  assert.doesNotMatch(shown(browser, 'caskw').at(-1)?.text ?? '', /离线/);
  await home.kill();
  await until(() => shown(browser, 'caskw').at(-1)?.text.includes('离线') === true, 'told the home left');
  home.start();
  await until(() => home.state === 'live', 'home back');
  await until(() => !(shown(browser, 'caskw').at(-1)?.text ?? '').includes('离线'), 'told the home is back');
  await until(() => (home.go(), !waits(room, ask.id)), 'done');
});

test('a lease whose holder has been away too long ends at the next message to the room, without the holder saying hello', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskl', mac, { text: 'make a title' });
  await until(() => home.ran('caskl') === 1, 'took');
  home.partition();
  await until(() => shown(browser, 'caskl').at(-1)?.text.includes('离线') === true, 'away');
  // the holder has been away past the lease's time
  const held = () => (room.core.asks['asks'].get(ask.id) as { taken: { away?: number } }).taken;
  await until(() => held().away !== undefined, 'the room notes when the holder left');
  held().away = Date.now() - LEASE_MS - 1;
  browser.ask('caskl2', mac, { text: 'something else' });
  await until(() => askState(room, ask.id) === 'waiting', 'nothing ran under it: it waits again');
});

// The lease's 30 minutes count from when its holder left the room, not from when it took the ask: a run longer than
// that keeps its lease through a brief drop, and loses it only once its device has been away that long.
test('a run past 30 minutes keeps its lease through a brief drop; its holder away past 30 minutes loses it', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskt', mac, { text: 'make a title' });
  await until(() => home.ran('caskt') === 1, 'took');
  const held = () => room.core.asks['asks'].get(ask.id) as { taken?: { at: number; away?: number } } | undefined;
  // the run has gone on past the lease's time
  held()!.taken!.at = Date.now() - LEASE_MS - 60_000;
  home.partition();
  await until(() => shown(browser, 'caskt').at(-1)?.text.includes('离线') === true, 'away');
  // another copy says something to the room during the drop
  const other = browser.ask('caskt2', mac, { text: 'something else' });
  await until(() => waits(room, other.id), 'the room has the other ask');
  for (let i = 0; i < 10; i++) await tick();
  assert.equal(askState(room, ask.id), 'taken', 'a few seconds away keeps the lease');
  home.heal();
  await until(() => home.state === 'live', 'home back');
  await until(() => held()?.taken?.away === undefined, 'back: no longer away');
  // away again, now past the lease's time
  home.partition();
  await until(() => held()?.taken?.away !== undefined, 'the room notes when it left');
  held()!.taken!.away = Date.now() - LEASE_MS - 1;
  browser.ask('caskt3', mac, { text: 'and another' });
  await until(() => askState(room, ask.id) === 'waiting', 'away past the lease: it ends (nothing ran under it: waiting again)');
});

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
  const ask = browser.ask('caski', mac, { text: 'once' });
  await until(() => !waits(room, ask.id), 'ran');
  raw.send(JSON.stringify({ t: 'ask', ask }));
  await until(() => waits(room, ask.id), 'the retry is a new entry in the room');
  await until(() => !waits(room, ask.id), 'acknowledged again');
  assert.equal(home.ran('caski'), 1, 'the home remembers it ran this id');
  assert.equal(runs(room, 'caski'), 1);
});

test('when the home vanished mid-turn the asker sees an unknown outcome and the commits so far, not "runs when online"', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['executed']).start();
  await until(() => home.state === 'live', 'home joins');
  browser.ask('casku', mac, { text: 'make a title' });
  await until(() => runs(room, 'casku') === 1, 'the effect reached the room');
  await home.kill();
  browser.stop();
  browser.start();
  await until(() => browser.state === 'live', 'sender rejoins');
  await until(() => shown(browser, 'casku').length > 0, 'shown');
  const last = shown(browser, 'casku').at(-1)!;
  assert.equal(last.status, 'error', `shown as: ${last.status} "${last.text}"`);
  assert.doesNotMatch(last.text, /上线后执行/);
});

// Run again (重新执行) or give up (放弃) while this copy is cut off from the room: neither can reach the room, and the
// person is told so in a coded error, not shown the unknown outcome again or answered as if it were stopped.
test('confirming or giving up on an unknown ask while cut off from the room says it is offline', async (t) => {
  const room = memoryRoom();
  let offline = false;
  let socket!: Socket;
  const browser = new LiveSync(project({ 'moga.json': { name: 'asks' } }), 'agents', {
    device: web,
    gather: 0,
    token: () => 'good',
    connect: () => (offline ? { send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null } : (socket = room.connect('good'))),
  });
  const forget = adopt(browser.dir, browser);
  t.after(async () => {
    forget();
    browser.stop();
    await browser.idle();
    fs.rmSync(browser.dir, { recursive: true, force: true });
  });
  browser.start();
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['executed']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskf', mac, { text: 'make a title' });
  await until(() => runs(room, 'caskf') === 1, 'the effect reached the room');
  await home.kill();
  home.start();
  await until(() => askState(room, ask.id) === 'unknown', 'the new process: its outcome is unknown');
  await until(() => browser.asks.unknown('caskf')?.id === ask.id, 'the sender knows');
  offline = true;
  socket.close();
  await until(() => browser.state !== 'live', 'the sender is cut off');
  const chat = { id: 'caskf', engine: 'claude', home: mac };
  assert.throws(() => liveAsk(browser.dir, chat, { text: '', confirm: ask.id }), (e: { code?: string }) => e.code === 'ask/offline');
  assert.throws(() => liveAbandon(browser.dir, 'caskf'), (e: { code?: string }) => e.code === 'ask/offline');
  assert.equal(askState(room, ask.id), 'unknown', 'nothing reached the room');
});

// ---- 4. A person gives up on a silent home, then confirms ----------------------------------------------------------

test('a person gives up on a cut-off home: its late result is kept aside there, and runs again only once confirmed', async (t) => {
  const room = memoryRoom();
  const browser = sender(t, room);
  await until(() => browser.state === 'live', 'sender joins');
  const home = homeDevice(t, room, ['took', 'executed', 'written']).start();
  await until(() => home.state === 'live', 'home joins');
  const ask = browser.ask('caskg', mac, { text: 'make a title' });
  await until(() => home.ran('caskg') === 1, 'took');
  home.go();
  await until(() => runs(room, 'caskg') === 1, 'the tool landed under the lease');
  home.partition();
  browser.stop();
  browser.start();
  await until(() => browser.state === 'live' && shown(browser, 'caskg').at(-1)?.status === 'error', 'the sender sees the outcome in doubt');
  assert.deepEqual(browser.asks.takeBack('caskg'), [], 'a taken ask is never handed back');
  assert.equal(browser.asks.abandon(ask.id), true);
  await until(() => askState(room, ask.id) === 'unknown', 'given up: unknown, something landed under it');
  // the cut-off home finishes its turn and comes back under a lease that is not current
  home.go();
  await until(() => home.ran('caskg', 'written') === 1, 'the stale turn wrote its conversation');
  home.go();
  home.heal();
  await until(() => {
    const chat = room.saved.files['chats/caskg.json'] as { messages: { code?: string }[] } | undefined;
    return !!chat?.messages.some((m) => m.code === 'ask/given_up');
  }, 'the conversation says the late result was not written');
  assert.ok(!JSON.stringify(room.saved.files['chats/caskg.json']).includes('done by '), 'the stale reply did not land');
  assert.ok(fs.existsSync(path.join(home.dir, '.moga', 'fenced', ask.id, 'chats', 'caskg.json')), 'kept aside on the home');
  assert.equal(runs(room, 'caskg'), 1);
  assert.equal(waits(room, ask.id), true, 'unknown until a person decides');
  // the person read the conversation and the commit, and asks for it again
  await until(() => browser.asks.unknown('caskg')?.id === ask.id, 'the sender knows the ask is in doubt');
  assert.deepEqual(
    browser.asks.unknown('caskg')!.commits.map((c) => typeof c.rev),
    ['number'],
  );
  assert.equal(browser.asks.confirm(ask.id), true);
  await until(() => home.ran('caskg') === 2, 'the home runs it again, confirmed');
  for (let i = 0; i < 3; i++) {
    home.go();
    await tick();
  }
  await until(() => !waits(room, ask.id), 'done');
  assert.equal(runs(room, 'caskg'), 2, 'the second execution is the one the person confirmed');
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

test("the conversation says why a run's result was not written, in the words of each reason", () => {
  const dir = project({});
  try {
    const said = (['access', 'cancelled', 'gone', 'stale', 'unknown', 'home'] as LeaseWhy[]).map((why) => {
      const ask = { id: `ask-${why}`, chat: `cnote${why}`, home: mac, input: { text: 'x' }, at: '' };
      const rel = noteFenced(dir, ask, why, [], { dir: '', files: [] });
      const m = (JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8')) as { messages: { code?: string; error?: string }[] }).messages.at(-1)!;
      return [why, m.code, m.error];
    });
    assert.deepEqual(
      said.map(([why, code]) => [why, code]),
      [
        ['access', 'ask/revoked'],
        ['cancelled', 'ask/cancelled'],
        ['gone', 'ask/cancelled'],
        ['stale', 'ask/taken_over'],
        ['unknown', 'ask/given_up'],
        ['home', 'ask/home_read'],
      ],
    );
    for (const [why, , error] of said) if (why !== 'cancelled' && why !== 'gone') assert.doesNotMatch(String(error), /cancel/, `${why}: ${error}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
