// Live sync end to end without Cloudflare (docs/decisions/sync.md): two copies of a project in two folders, each a
// LiveSync, joined to one RoomCore (hub/room.ts) over sockets in memory that deliver in order, as a WebSocket does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commitOf, LiveSync, writes, type Agreed, type Socket } from '../ops/live-sync.ts';
import { LOOK_MS } from '../ops/live-stamps.ts';
import * as history from '../ops/history.ts';
import { Project } from '../ops/project.ts';
import { joinedAs, LOG, RoomCore, type FromRoom, type ToRoom } from '../hub/room.ts';
import type { Applied, Files } from '../core/sync-patch.ts';

const tick = () => new Promise((r) => setTimeout(r, 5));
async function settle() {
  for (let i = 0; i < 20; i++) await tick();
}
/** Waits until cond holds, at most ms: a folder watcher (FSEvents on a Mac) can take far longer than a few ticks to
 * report a write while the whole suite runs at once. */
async function until(cond: () => boolean, ms = 5000) {
  for (const end = Date.now() + ms; !cond() && Date.now() < end;) await tick();
}
/** Watches a copy's folder for live sync, once the watcher reports writes: FSEvents starts a moment after fs.watch
 * returns, and a write made before then is never reported. A file in out/, which live sync does not carry, shows when. */
async function watching(sync: LiveSync): Promise<() => void> {
  const probe = path.join(sync.dir, 'out', 'watch-probe');
  fs.mkdirSync(path.dirname(probe), { recursive: true });
  let seen = false;
  const stop = writes.watch(sync.dir, (abs) => {
    if (abs === probe) seen = true;
    sync.noteWrite(abs);
  });
  for (const end = Date.now() + 10_000; !seen && Date.now() < end;) {
    fs.writeFileSync(probe, String(Date.now()));
    await until(() => seen, 200);
  }
  assert.ok(seen, 'the folder watcher started');
  return stop;
}

function memoryRoom(owner = 'u1', keep = LOG) {
  let saved = { rev: 0, owner: null as string | null, files: {} as Files };
  let log: Applied[] = [];
  const core = new RoomCore({
    load: async () => structuredClone(saved),
    save: async (rev, o, files, applied) => {
      saved = { rev, owner: o, files: { ...saved.files, ...files } };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
      if (applied) log = [...log, structuredClone(applied)].slice(-keep);
    },
    since: async (rev) => {
      const out = log.filter((a) => a.rev > rev);
      return out[0]?.rev === rev + 1 ? out : null;
    },
  });
  /** What the room said to copies on hello, in order (state or catchup). */
  const joins: string[] = [];
  const sockets = new Map<string, { s: Socket; joined: boolean; up: boolean; device?: string }>();
  let chain = Promise.resolve();
  let n = 0;
  return {
    core,
    joins,
    /** Cuts every socket, as a network drop does. */
    drop() {
      for (const x of sockets.values()) {
        x.up = false;
        x.s.onclose?.();
      }
      sockets.clear();
    },
    connect(token: string | undefined): Socket {
      const id = `c${++n}`;
      let name = id;
      const s: Socket = {
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        close: () => {
          if (!sockets.has(id)) return;
          sockets.delete(id);
          setTimeout(() => s.onclose?.(), 0);
        },
        send: (text) => {
          const m = JSON.parse(text) as ToRoom;
          chain = chain.then(async () => {
            if (!sockets.get(id)?.up) return;
            const who = m.t === 'hello' || sockets.get(id)!.joined ? (token === 'good' ? { id: owner, admin: false } : null) : null;
            if (m.t === 'hello') sockets.get(id)!.device = m.device?.id;
            const out = await core.receive(m.t === 'hello' ? id : name, who, m, (d) => [...sockets.values()].some((x) => x.joined && x.device === d));
            if (m.t === 'hello') name = joinedAs(out) ?? id;
            if (m.t === 'hello') joins.push(...out.map((o) => o.msg.t));
            if (m.t === 'hello' && !out.some((o) => o.msg.t === 'error')) sockets.get(id)!.joined = true;
            for (const { to, msg } of out) {
              const targets = to === 'all' ? [...sockets.values()].filter((x) => x.joined) : [sockets.get(id)!];
              for (const t of targets) deliver(t.s, msg);
            }
          });
        },
      };
      sockets.set(id, { s, joined: false, up: true });
      setTimeout(() => s.onopen?.(), 0);
      return s;
    },
  };
}
const deliver = (s: Socket, msg: FromRoom) => setTimeout(() => s.onmessage?.({ data: JSON.stringify(msg) }), 0);

function project(files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sync-'));
  for (const [f, v] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n');
  }
  return dir;
}
const read = (dir: string, f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
/** Writes a file as an operation would, and tells the copy, as the web version's file system does. */
function write(sync: LiveSync, f: string, v: unknown) {
  const p = path.join(sync.dir, f);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
  sync.noteWrite(p);
}

const comp = {
  meta: { title: 'Launch' },
  scenes: [
    {
      id: 's1',
      layers: [
        { id: 'a', props: { x: 1 } },
        { id: 'b', props: { x: 2 } },
      ],
    },
  ],
};

async function pair() {
  const room = memoryRoom();
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, 'compositions/main.json': comp }), 'room-0001', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
  });
  one.start();
  await settle();
  // the second copy is an empty project that joins the room, as another browser opening the room's link
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  two.start();
  await settle();
  return { room, one, two };
}

test('the first copy starts the room; a copy that joins becomes its project', async () => {
  const { one, two } = await pair();
  assert.equal(one.status().state, 'live');
  assert.equal(two.status().state, 'live');
  assert.deepEqual(read(two.dir, 'compositions/main.json'), comp);
  assert.deepEqual(read(two.dir, 'moga.json'), { name: 'P' });
  one.stop();
  two.stop();
});

test('a change in one copy shows in the other, and back', async () => {
  const { one, two } = await pair();
  const c = structuredClone(comp);
  c.scenes[0]!.layers[0]!.props.x = 50;
  write(one, 'compositions/main.json', c);
  await settle();
  assert.equal(read(two.dir, 'compositions/main.json').scenes[0].layers[0].props.x, 50);
  write(two, 'locales/en.json', { Launch: 'Launch' });
  await settle();
  assert.deepEqual(read(one.dir, 'locales/en.json'), { Launch: 'Launch' });
  assert.equal(one.status().rev, two.status().rev);
  one.stop();
  two.stop();
});

test('a write the watcher never reported goes with the next thing heard in the folder', async () => {
  const { one, two } = await pair();
  // a burst of writes on a Mac: the watcher reports the operation's lock, not the files it wrote or removed
  const c = structuredClone(comp);
  c.scenes[0]!.layers[0]!.props.x = 70;
  fs.writeFileSync(path.join(one.dir, 'compositions/main.json'), JSON.stringify(c, null, 2) + '\n');
  fs.mkdirSync(path.join(one.dir, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(one.dir, 'locales/en.json'), JSON.stringify({ Launch: 'Go' }) + '\n');
  one.noteWrite(path.join(one.dir, 'history', 'lock'));
  await settle();
  assert.equal(read(two.dir, 'compositions/main.json').scenes[0].layers[0].props.x, 70);
  assert.deepEqual(read(two.dir, 'locales/en.json'), { Launch: 'Go' });
  fs.rmSync(path.join(one.dir, 'locales/en.json'));
  one.noteWrite(path.join(one.dir, 'history', 'lock'));
  await settle();
  assert.equal(fs.existsSync(path.join(two.dir, 'locales/en.json')), false);
  one.stop();
  two.stop();
});

test('a write nothing at all was heard of (every event lost) goes within a few seconds', async () => {
  const { one, two } = await pair();
  fs.mkdirSync(path.join(one.dir, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(one.dir, 'locales/fr.json'), JSON.stringify({ Launch: 'Lancer' }) + '\n');
  await until(() => fs.existsSync(path.join(two.dir, 'locales/fr.json')), LOOK_MS + 2000);
  assert.deepEqual(read(two.dir, 'locales/fr.json'), { Launch: 'Lancer' });
  one.stop();
  two.stop();
});

test('two copies editing different elements at once both keep their edit', async () => {
  const { one, two } = await pair();
  const a = structuredClone(comp);
  a.scenes[0]!.layers[0]!.props.x = 10;
  const b = structuredClone(comp);
  b.scenes[0]!.layers[1]!.props.x = 20;
  write(one, 'compositions/main.json', a);
  write(two, 'compositions/main.json', b);
  await settle();
  for (const s of [one, two])
    assert.deepEqual(
      read(s.dir, 'compositions/main.json').scenes[0].layers.map((l: { props: { x: number } }) => l.props.x),
      [10, 20],
    );
  one.stop();
  two.stop();
});

test('the same property set in both at once ends the same in both', async () => {
  const { one, two } = await pair();
  write(one, 'compositions/main.json', { ...comp, meta: { title: 'one' } });
  write(two, 'compositions/main.json', { ...comp, meta: { title: 'two' } });
  await settle();
  const t1 = read(one.dir, 'compositions/main.json').meta.title;
  assert.equal(read(two.dir, 'compositions/main.json').meta.title, t1);
  one.stop();
  two.stop();
});

test('a copy cut off keeps its edits and sends them once back', async () => {
  const { room, one, two } = await pair();
  room.drop();
  await settle();
  assert.equal(one.status().state, 'offline');
  write(one, 'compositions/main.json', { ...comp, meta: { title: 'offline edit' } });
  // back after the first retry (1 s)
  await new Promise((r) => setTimeout(r, 1300));
  await settle();
  assert.equal(one.status().state, 'live');
  assert.equal(read(two.dir, 'compositions/main.json').meta.title, 'offline edit');
  one.stop();
  two.stop();
});

test('a copy back after a while gets only what changed meanwhile, then its own edits go after it', async () => {
  const { room, one, two } = await pair();
  room.drop();
  await settle();
  // the other copy comes back first and changes one element three times; this copy changes another while away
  await new Promise((r) => setTimeout(r, 1300));
  await settle();
  one.stop();
  for (const x of [7, 8, 9]) {
    const c = structuredClone(comp);
    c.scenes[0]!.layers[1]!.props.x = x;
    write(two, 'compositions/main.json', c);
    await settle();
  }
  const mine = structuredClone(comp);
  mine.scenes[0]!.layers[0]!.props.x = 5;
  write(one, 'compositions/main.json', mine);
  room.joins.length = 0;
  one.start();
  await settle();
  assert.deepEqual(room.joins, ['catchup'], 'only the missed changes, not the whole project');
  for (const s of [one, two])
    assert.deepEqual(
      read(s.dir, 'compositions/main.json').scenes[0].layers.map((l: { props: { x: number } }) => l.props.x),
      [5, 9],
    );
  assert.equal(one.status().rev, two.status().rev);
  one.stop();
  two.stop();
});

test('a copy further behind than the room keeps gets the whole project; a new copy is joining until it has it', async () => {
  const room = memoryRoom('u1', 2);
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, 'compositions/main.json': comp }), 'room-0003', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
  });
  assert.equal(one.status().joining, true);
  one.start();
  await settle();
  assert.equal(one.status().joining, undefined);
  const two = new LiveSync(project({}), 'room-0003', { token: () => 'good', connect: () => room.connect('good'), gather: 0 }).start();
  await settle();
  two.stop();
  for (const t of ['a', 'b', 'c']) {
    write(one, 'moga.json', { name: t });
    await settle();
  }
  room.joins.length = 0;
  two.start();
  await settle();
  assert.deepEqual(room.joins, ['state']);
  assert.deepEqual(read(two.dir, 'moga.json'), { name: 'c' });
  one.stop();
  two.stop();
});

test('offline edits replay on the project as it is now; one to an element deleted meanwhile is dropped and counted', async () => {
  const { room, one, two } = await pair();
  room.drop();
  await settle();
  one.stop();
  // away: this copy moves a and changes b; the other copy deletes b
  const mine = structuredClone(comp);
  mine.scenes[0]!.layers[0]!.props.x = 50;
  mine.scenes[0]!.layers[1]!.props.x = 60;
  write(one, 'compositions/main.json', mine);
  await new Promise((r) => setTimeout(r, 1300));
  await settle();
  const theirs = structuredClone(comp);
  theirs.scenes[0]!.layers.splice(1, 1);
  write(two, 'compositions/main.json', theirs);
  await settle();
  one.start();
  await settle();
  for (const s of [one, two])
    assert.deepEqual(
      read(s.dir, 'compositions/main.json').scenes[0].layers.map((l: { id: string; props: { x: number } }) => [l.id, l.props.x]),
      [['a', 50]],
    );
  assert.equal(one.status().dropped, 1);
  one.stop();
  two.stop();
});

test('an offline edit over a newer value another device set meanwhile wins, both devices are told, and either puts the other back', async () => {
  const room = memoryRoom();
  const as = (id: string, name: string) => {
    const device = { id, name };
    return { device, origin: () => ({ device, commits: [] }), token: () => 'good', connect: () => room.connect('good'), gather: 0 };
  };
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, 'compositions/main.json': comp }), 'room-0001', as('d1', 'Laptop'));
  one.start();
  await settle();
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0001', as('d2', 'Desk'));
  two.start();
  await settle();
  room.drop();
  await settle();
  one.stop();
  // away, one moves a; meanwhile the other, online, moves a too and later, and changes b
  const mine = structuredClone(comp);
  mine.scenes[0]!.layers[0]!.props.x = 50;
  write(one, 'compositions/main.json', mine);
  await new Promise((r) => setTimeout(r, 1300));
  await settle();
  const theirs = structuredClone(comp);
  theirs.scenes[0]!.layers[0]!.props.x = 70;
  theirs.scenes[0]!.layers[1]!.props.x = 80;
  write(two, 'compositions/main.json', theirs);
  await settle();
  one.start();
  await settle();
  const xs = (s: LiveSync) => read(s.dir, 'compositions/main.json').scenes[0].layers.map((l: { props: { x: number } }) => l.props.x);
  // the later change wins, as before: a is one's; b, which one did not touch, is two's
  for (const s of [one, two]) assert.deepEqual(xs(s), [50, 80]);
  assert.deepEqual(one.status().over, { n: 1, by: ['Desk'], mine: false });
  assert.deepEqual(two.status().over, { n: 1, by: ['Laptop'], mine: true });
  // the device whose value it was puts it back: an edit there, which syncs like any other
  const back = two.overBack();
  assert.deepEqual(back, [{ file: 'compositions/main.json', path: ['scenes', '#s1', 'layers', '#a', 'props', 'x'], value: 70 }]);
  const now = read(two.dir, 'compositions/main.json');
  now.scenes[0].layers[0].props.x = 70;
  write(two, 'compositions/main.json', now);
  await settle();
  for (const s of [one, two]) assert.deepEqual(xs(s), [70, 80]);
  assert.equal(two.status().over, undefined);
  one.stop();
  two.stop();
});

test('a file changed outside MOGA (an editor, git) is sent, and what the room wrote here is not sent back', async () => {
  const { one, two } = await pair();
  const stop = [await watching(one), await watching(two)];
  // an editor saves the composition on the first computer: nothing tells live sync but the folder
  const edited = structuredClone(comp);
  edited.meta.title = 'saved in an editor';
  fs.writeFileSync(path.join(one.dir, 'compositions/main.json'), JSON.stringify(edited, null, 2) + '\n');
  await until(() => read(two.dir, 'compositions/main.json').meta.title === 'saved in an editor');
  assert.equal(read(two.dir, 'compositions/main.json').meta.title, 'saved in an editor');
  // the second computer's watcher saw the room's write too: nothing goes back, so the revision stays
  await new Promise((r) => setTimeout(r, 200));
  await settle();
  const rev = one.status().rev;
  assert.equal(two.status().rev, rev);
  await new Promise((r) => setTimeout(r, 200));
  await settle();
  assert.equal(one.status().rev, rev, 'no echo');
  stop.forEach((f) => f());
  one.stop();
  two.stop();
});

test("while a turn runs, the other copies show it: the person's message and the reply as it grows, its last state included", async () => {
  const room = memoryRoom();
  let turn = false;
  const one = new LiveSync(project({ 'moga.json': { name: 'P' } }), 'room-0014', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    holds: (rel) => rel.startsWith('chats/') && turn,
  }).start();
  await settle();
  const two = new LiveSync(project({}), 'room-0014', { token: () => 'good', connect: () => room.connect('good'), gather: 0 }).start();
  await settle();
  const before = {
    id: 'c1',
    messages: [
      { id: 'u0', role: 'user', text: 'hi' },
      { id: 'a0', role: 'agent', text: 'hello', status: 'done' },
    ],
  };
  write(one, 'chats/c1.json', before);
  await settle();
  turn = true;
  const user = { id: 'u1', role: 'user', text: '把开头改成中文' };
  const at = (tools: number, text: string) => ({
    ...before,
    messages: [
      ...before.messages,
      user,
      { id: 'a1', role: 'agent', text, status: 'running', tools: Array.from({ length: tools }, (_, i) => ({ name: `t${i}` })) },
    ],
  });
  // three saves inside one second: the first goes at once, the last one second later
  write(one, 'chats/c1.json', at(0, ''));
  write(one, 'chats/c1.json', at(1, ''));
  write(one, 'chats/c1.json', at(2, '改好了'));
  await new Promise((r) => setTimeout(r, 1200));
  await settle();
  const shown = two.show(read(two.dir, 'chats/c1.json'));
  assert.deepEqual(
    shown.messages.map((m: { id: string }) => m.id),
    ['u0', 'a0', 'u1', 'a1'],
    "the person's message is shown with the reply",
  );
  assert.equal(shown.messages[3].tools.length, 2, 'the reply as it last was');
  assert.equal(shown.messages[3].text, '改好了');
  assert.equal(shown.messages[3].status, 'running');
  one.stop();
  two.stop();
});

test('a conversation syncs, sent whole when its turn ends, not while it streams', async () => {
  const room = memoryRoom();
  let turn = false;
  const one = new LiveSync(project({ 'moga.json': { name: 'P' } }), 'room-0004', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    holds: (rel) => rel.startsWith('chats/') && turn,
  }).start();
  await settle();
  const two = new LiveSync(project({}), 'room-0004', { token: () => 'good', connect: () => room.connect('good'), gather: 0 }).start();
  await settle();
  const chat = (n: number) => ({
    id: 'c1',
    title: '新对话',
    home: { id: 'd1', name: 'MacBook' },
    messages: Array.from({ length: n }, (_, i) => ({ id: `m${i}`, text: `${i}` })),
  });
  const rev = two.status().rev;
  turn = true;
  write(one, 'chats/c1.json', chat(1));
  await settle();
  write(one, 'chats/c1.json', chat(2));
  await settle();
  assert.equal(fs.existsSync(path.join(two.dir, 'chats/c1.json')), false, 'nothing while the turn runs');
  turn = false;
  one.poke();
  await settle();
  assert.deepEqual(read(two.dir, 'chats/c1.json'), chat(2));
  assert.equal(two.status().rev, rev + 1, 'the turn is one change');
  one.stop();
  two.stop();
});

test("a message to a chat from another device runs on the chat's home device, one at a time, and is shown waiting meanwhile", async () => {
  const room = memoryRoom();
  const mac = { id: 'mac', name: 'MacBook' };
  const ran: string[] = [];
  let turn = false;
  const home = new LiveSync(project({ 'moga.json': { name: 'P' } }), 'room-0005', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    device: mac,
    holds: (rel) => rel.startsWith('chats/') && turn,
    // a Claude Code turn on the Mac: the conversation grows, then is saved whole
    run: async (chat, input) => {
      ran.push(String(input.text));
      turn = true;
      const f = path.join(home.dir, `chats/${chat}.json`);
      const c = read(home.dir, `chats/${chat}.json`);
      c.messages.push({ id: `u${ran.length}`, role: 'user', text: input.text }, { id: `a${ran.length}`, role: 'agent', text: `re: ${input.text}` });
      fs.writeFileSync(f, JSON.stringify(c, null, 2) + '\n');
      home.noteWrite(f);
      await new Promise((r) => setTimeout(r, 30));
      turn = false;
    },
  });
  // the chat was started on the Mac, before the browser joins; the Mac is offline for now
  write(home, 'chats/c1.json', { id: 'c1', engine: 'claude', home: mac, messages: [] });
  home.start();
  await settle();
  home.stop();
  await settle();
  const heard: string[] = [];
  const browser = new LiveSync(project({}), 'room-0005', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    device: { id: 'web', name: 'Chrome' },
    onChat: (chat) => heard.push(chat),
  }).start();
  await settle();
  const c = read(browser.dir, 'chats/c1.json');
  browser.ask('c1', mac, { text: 'one' });
  browser.ask('c1', mac, { text: 'two' });
  await settle();
  const shown = browser.show(c);
  assert.deepEqual(
    shown.messages.map((m: { role: string; later?: string }) => [m.role, m.later]),
    [
      ['user', 'queued'],
      ['user', 'queued'],
      ['agent', undefined],
    ],
  );
  assert.match(shown.messages[2].text, /离线/, 'the Mac is offline: said so');
  assert.ok(heard.includes('c1'), 'the Studio hears that the chat it shows changed');
  // the Mac comes back: it runs both, one after the other, and the browser gets the conversation
  home.start();
  await until(() => read(browser.dir, 'chats/c1.json').messages.length >= 4);
  await home.idle();
  await settle();
  assert.deepEqual(ran, ['one', 'two']);
  assert.deepEqual(
    read(browser.dir, 'chats/c1.json').messages.map((m: { text: string }) => m.text),
    ['one', 're: one', 'two', 're: two'],
  );
  assert.equal(browser.show(read(browser.dir, 'chats/c1.json')).messages.length, 4, 'nothing waits any more');
  home.stop();
  browser.stop();
});

test('with the home device offline, the person goes on here: what waited is taken back and carried into the turn run here', async () => {
  const room = memoryRoom();
  const mac = { id: 'mac2', name: 'MacBook' };
  const browser = new LiveSync(project({ 'moga.json': { name: 'P' } }), 'room-0006', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    device: { id: 'web2', name: 'Chrome' },
  }).start();
  await settle();
  browser.ask('c9', mac, { text: 'make it blue' });
  await settle();
  assert.deepEqual(browser.takeBack('c9'), ['make it blue']);
  await settle();
  // the Mac comes back later: nothing is left for it to run
  const ran: string[] = [];
  const home = new LiveSync(project({}), 'room-0006', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    device: mac,
    run: async (_c, i) => void ran.push(String(i.text)),
  }).start();
  await settle();
  assert.deepEqual(ran, []);
  assert.equal(browser.show({ id: 'c9', messages: [] }).messages.length, 0);
  home.stop();
  browser.stop();
});

test("stopping a chat's turn from another device stops it where it runs", async () => {
  const room = memoryRoom();
  const stopped: string[] = [];
  const home = new LiveSync(project({ 'moga.json': { name: 'P' } }), 'room-0007', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    stop: (chat) => stopped.push(chat),
  }).start();
  await settle();
  const browser = new LiveSync(project({}), 'room-0007', { token: () => 'good', connect: () => room.connect('good'), gather: 0 }).start();
  await settle();
  browser.stopTurn('c1');
  await settle();
  assert.ok(stopped.includes('c1'));
  home.stop();
  browser.stop();
});

test('someone else is turned away', async () => {
  const room = memoryRoom();
  const one = new LiveSync(project({ 'moga.json': { name: 'P' } }), 'room-0002', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
  }).start();
  await settle();
  const other = new LiveSync(project({ 'moga.json': { name: 'X' } }), 'room-0002', {
    token: () => undefined,
    connect: () => room.connect(undefined),
    gather: 0,
  }).start();
  await settle();
  assert.equal(other.status().state, 'error');
  assert.deepEqual(read(other.dir, 'moga.json'), { name: 'X' });
  one.stop();
  other.stop();
});

test('an edit made while the app was closed is sent when it opens, on top of what changed meanwhile', async () => {
  const { room, one, two } = await pair();
  // the app on the first computer closes, keeping what it agreed with the room
  let agreed: Agreed | null = null;
  one.stop();
  await settle();
  const keep = new LiveSync(one.dir, 'room-0001', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    onAgreed: (a) => (agreed = structuredClone(a)),
  });
  keep.start();
  await settle();
  keep.stop();
  await settle();
  assert.ok(agreed);
  // meanwhile: the other copy changes one element, and an agent here changes another with the app closed
  const theirs = structuredClone(comp);
  theirs.scenes[0]!.layers[1]!.props.x = 222;
  write(two, 'compositions/main.json', theirs);
  await settle();
  const mine = structuredClone(comp);
  mine.scenes[0]!.layers[0]!.props.x = 111;
  fs.writeFileSync(path.join(one.dir, 'compositions/main.json'), JSON.stringify(mine, null, 2) + '\n');
  const again = new LiveSync(one.dir, 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0, agreed }).start();
  await settle();
  for (const s of [again, two])
    assert.deepEqual(
      read(s.dir, 'compositions/main.json').scenes[0].layers.map((l: { props: { x: number } }) => l.props.x),
      [111, 222],
    );
  again.stop();
  two.stop();
});

test('what the room sends waits for an operation under way, and lands on top of it as its own commit', async () => {
  const room = memoryRoom();
  const dirA = project({ 'moga.json': { name: 'P' }, 'compositions/main.json': comp });
  const p = new Project(dirA);
  history.checkpoint(p);
  const lockA = <T>(fn: () => T) => history.exclusiveAfter(dirA, fn);
  const one = new LiveSync(dirA, 'room-0003', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    lock: lockA,
    commit: (from) => void history.record(p, { ...commitOf(from), synced: true }),
  }).start();
  await settle();
  const two = new LiveSync(project({ 'moga.json': { name: 'x' } }), 'room-0003', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    origin: () => ({
      device: { id: 'd-two', name: 'Studio iMac' },
      commits: [{ op: 'edit_elements', message: '把 b 移到右边', author: { kind: 'agent', surface: 'mcp', by: { chat: 'c9', message: 'm1' } } }],
    }),
  }).start();
  await settle();
  // an operation here holds the lock, half way through writing the composition
  const file = path.join(dirA, 'compositions/main.json');
  const ours = structuredClone(comp);
  ours.meta.title = 'from the operation';
  let finish!: () => void;
  const op = history.exclusiveDir(dirA, async () => {
    fs.writeFileSync(file, JSON.stringify(ours).slice(0, 20));
    one.noteWrite(file);
    await new Promise<void>((ok) => (finish = ok));
    fs.writeFileSync(file, JSON.stringify(ours, null, 2) + '\n');
    one.noteWrite(file);
  });
  // the other copy changes another element meanwhile
  const theirs = structuredClone(comp);
  theirs.scenes[0]!.layers[1]!.props.x = 9;
  write(two, 'compositions/main.json', theirs);
  await settle();
  // nothing was written or sent while the operation held the lock: the half-written file is as the operation left it
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(ours).slice(0, 20));
  finish();
  await op;
  await settle();
  const after = read(dirA, 'compositions/main.json');
  assert.equal(after.meta.title, 'from the operation');
  assert.equal(after.scenes[0].layers[1].props.x, 9);
  assert.equal(read(two.dir, 'compositions/main.json').meta.title, 'from the operation');
  // the other device's change is in this history as who made it, with what, and on which device
  const commits = fs
    .readFileSync(path.join(dirA, 'history/commits.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  const fromTwo = commits.find((c) => c.synced);
  assert.ok(fromTwo, commits.map((c) => c.op).join(','));
  assert.equal(fromTwo.op, 'edit_elements');
  assert.equal(fromTwo.message, '把 b 移到右边');
  assert.deepEqual(fromTwo.author, { kind: 'agent', surface: 'mcp', by: { chat: 'c9', message: 'm1' } });
  assert.deepEqual(fromTwo.device, { id: 'd-two', name: 'Studio iMac' });
  // and this device's own commits say this device
  assert.ok(commits.filter((c) => !c.synced).every((c) => c.device?.id && c.device.id !== 'd-two'));
  one.stop();
  two.stop();
});

test("one operation's files go to the room as one revision", async () => {
  const { one, two } = await pair();
  const before = two.status().rev;
  const lockless = structuredClone(comp);
  lockless.meta.title = 'both';
  write(one, 'compositions/main.json', lockless);
  write(one, 'locales/en.json', { both: 'both' });
  await settle();
  assert.equal(two.status().rev, before + 1);
  assert.deepEqual(read(two.dir, 'locales/en.json'), { both: 'both' });
  one.stop();
  two.stop();
});

test('several commits from another device are one commit here, by their author when they share one', () => {
  const device = { id: 'd1', name: 'MacBook' };
  const agent = { kind: 'agent' as const, surface: 'mcp' };
  assert.deepEqual(
    commitOf({
      device,
      commits: [
        { op: 'a', message: '一', author: agent },
        { op: 'b', message: '二', author: agent },
      ],
    }),
    { author: agent, op: 'sync', message: '一；二', device },
  );
  assert.equal(
    commitOf({
      device,
      commits: [
        { op: 'a', message: '一', author: agent },
        { op: 'b', message: '二', author: { kind: 'person' } },
      ],
    }).author.kind,
    'person',
  );
  assert.equal(commitOf(undefined).op, 'sync');
});

test("the Durable Object's storage keeps the last changes in order and lets older ones go", async () => {
  // the room's record of a live project (hub/room-meta.ts): a room with none lets nobody in
  const data = new Map<string, unknown>([['meta', { id: 'pjlog000000000000000001', owner: 'u1', name: 'p', latest: null, updated: '', life: 'live' }]]);
  const storage = {
    get: async (k: string) => data.get(k),
    list: async (o: { prefix: string; start?: string }) =>
      new Map([...data.entries()].filter(([k]) => k.startsWith(o.prefix) && (!o.start || k >= o.start)).sort(([a], [b]) => (a < b ? -1 : 1))),
    put: async (e: Record<string, unknown>) => void Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    delete: async (ks: string[]) => ks.filter((k) => data.delete(k)).length,
  };
  const { Room } = await import('../hub/room.ts');
  const room = new Room({ acceptWebSocket() {}, getWebSockets: () => [], storage } as never, {} as never);
  const core = (room as unknown as { core: RoomCore }).core;
  const who = { id: 'u1', admin: false };
  await core.receive('c1', who, { t: 'hello' });
  for (let i = 1; i <= LOG + 5; i++) await core.receive('c1', who, { t: 'change', seq: i, changes: [{ file: 'moga.json', path: [], value: { n: i } }] });
  assert.equal([...data.keys()].filter((k) => k.startsWith('l:')).length, LOG);
  const back = await core.receive('c2', who, { t: 'hello', rev: LOG + 2 });
  assert.equal(back[0]!.msg.t, 'catchup');
  assert.deepEqual(
    (back[0]!.msg as { applied: Applied[] }).applied.map((a) => a.rev),
    [LOG + 3, LOG + 4, LOG + 5],
  );
  assert.equal((await core.receive('c3', who, { t: 'hello', rev: 2 }))[0]!.msg.t, 'state');
});
