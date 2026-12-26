// Another program writes a file while a copy works out what to write for the room's news (docs/decisions/sync.md#late,
// ops/live-late.ts, #2962): after the copy looked at its files' stamps, or after it read them. It takes no lock of ours,
// so the write is in no plan. It is never written over, and it reaches the room. Each write is put in that very moment.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { formatFile, isBytes } from '../core/sync-patch.ts';
import { livePaths } from '../ops/live-files.ts';
import { FileStamps, type Stamps } from '../ops/live-stamps.ts';
import { LiveSync, type LiveSyncOptions, type MediaMover } from '../ops/live-sync.ts';
import { ProjectWatch } from '../ops/project-watch.ts';
import { memoryRoom, project, settle, tick, write, virtualClock } from './live-room.ts';

virtualClock();

const MAIN = 'compositions/main.json';
const CLIP = 'media/clip.mp4';
const comp = (o: { x?: number; y?: number; title?: string } = {}) => ({
  meta: { title: o.title ?? 'Launch' },
  scenes: [{ id: 's1', layers: [{ id: 'a', props: { x: o.x ?? 1, y: o.y ?? 1 } }] }],
});
type Comp = ReturnType<typeof comp>;
const text = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
const json = (dir: string, f = MAIN) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Comp;
/** The room's version as a copy writes it. */
const inRoom = (v: unknown) => JSON.parse(formatFile(MAIN, v)) as Comp;
const props = (c: unknown) => (c as Comp).scenes[0]!.layers[0]!.props;
const sha = (b: Uint8Array) => 'sha256-' + crypto.createHash('sha256').update(b).digest('hex');

const ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends.splice(0)) end();
});
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 600 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}

type When = 'looked' | 'read';
/** Makes a write once, right after the copy next looks at its stamps, or right after it reads `file` following that look. */
type Meanwhile = (when: When, file: string, put: () => void) => void;
function racing(dir: string, stamps: Stamps): { stamps: Stamps; meanwhile: Meanwhile; done: () => boolean } {
  let next: { when: When; file: string; write: () => void } | undefined;
  let looked = false;
  const run = () => {
    const { write } = next!;
    next = undefined;
    write();
  };
  const real = fs.readFileSync;
  fs.readFileSync = ((file: fs.PathOrFileDescriptor, ...rest: []) => {
    const out = real(file, ...rest);
    if (looked && next?.when === 'read' && file === path.join(dir, next.file)) run();
    return out;
  }) as typeof fs.readFileSync;
  ends.push(() => (fs.readFileSync = real));
  return {
    stamps: {
      start: (look) => stamps.start(look),
      stop: () => stamps.stop(),
      wrote: (d, f) => stamps.wrote(d, f),
      saw: (d, f) => stamps.saw(d, f),
      changed: (skip) => {
        const out = stamps.changed(skip);
        looked = !!next;
        if (next?.when === 'looked') run();
        return out;
      },
    },
    meanwhile: (when, file, write) => {
      looked = false;
      next = { when, file, write };
    },
    done: () => !next,
  };
}

/** Two copies of one project; another program writes in the first one's folder at a chosen moment. */
async function pair(o: { watch?: boolean; keep?: number; one?: Partial<LiveSyncOptions>; files?: Record<string, unknown> } = {}) {
  const room = memoryRoom('u1', o.keep);
  const data = new Map<string, Uint8Array>();
  const media: MediaMover = {
    upload: async (abs, _rel, f) => void data.set(f.sha256, fs.readFileSync(abs)),
    fetch: async (_rel, f, into) => (fs.writeFileSync(into, data.get(f.sha256)!), 'fetched'),
  };
  const all = { token: () => 'good', connect: () => room.connect('good'), gather: 0, media };
  const dir = project({ 'moga.json': { name: 'P' }, [MAIN]: comp(), ...o.files });
  let race!: ReturnType<typeof racing>;
  const one = new LiveSync(dir, 'room-0001', {
    ...all,
    ...o.one,
    stamps: (carries) => {
      const watch = o.watch ? new ProjectWatch(dir, { follow: false }) : undefined;
      if (watch) ends.push(() => watch.stop());
      race = racing(dir, watch?.stamps(carries) ?? new FileStamps(() => [dir, livePaths(dir, carries)]));
      return race.stamps;
    },
  });
  one.start();
  ends.push(() => one.stop());
  await settle();
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0001', all);
  two.start();
  ends.push(() => two.stop());
  await until(() => fs.existsSync(path.join(two.dir, MAIN)), 'two has the project');
  await settle();
  const outside = (v: string | Uint8Array, f = MAIN) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), v);
  };
  const roomSha = (f: string) => {
    const v = room.saved.files[f];
    return isBytes(v) ? v.$bytes.sha256 : undefined;
  };
  return { room, one, two, outside, roomSha, meanwhile: race.meanwhile, done: race.done };
}
const bytes = (s: LiveSync, v: Uint8Array, f = CLIP) => {
  fs.mkdirSync(path.dirname(path.join(s.dir, f)), { recursive: true });
  fs.writeFileSync(path.join(s.dir, f), v);
  s.noteWrite(path.join(s.dir, f));
};

for (const watch of [false, true])
  for (const when of ['looked', 'read'] as const)
    test(`a write made after the copy ${when === 'read' ? 'read' : 'looked at'} its files is kept under another copy's change (${watch ? 'the open project’s watch' : 'its own stamps'})`, async () => {
      const { room, one, two, outside, meanwhile, done } = await pair({ watch });
      meanwhile(when, MAIN, () => outside(text(comp({ x: 72 }))));
      write(two, MAIN, comp({ title: 'Theirs' }));
      await until(done, 'the write was made in that moment');
      await until(() => json(two.dir).scenes[0]!.layers[0]!.props.x === 72, 'the write reaches the other copy');
      for (const at of [json(one.dir), json(two.dir), inRoom(room.saved.files[MAIN])]) assert.deepEqual(at, comp({ x: 72, title: 'Theirs' }));
    });

test("a write made while the copy hears the answer to its own change is kept and sent (#2962's order)", async () => {
  const { room, one, outside, meanwhile, done } = await pair();
  write(one, MAIN, comp({ x: 5 }));
  meanwhile('read', MAIN, () => {
    // the read of what to send; the next one is the answer's
    meanwhile('read', MAIN, () => outside(text(comp({ x: 5, y: 9 }))));
  });
  await until(done, 'the write was made in that moment');
  await until(() => props(room.saved.files[MAIN]).y === 9, 'the write reaches the room');
  assert.deepEqual(json(one.dir), comp({ x: 5, y: 9 }));
});

test('a write made while the copy takes the whole project after a gap is kept', async () => {
  const { room, one, two, outside, meanwhile, done } = await pair({ keep: 1 });
  one.stop();
  // more than the room's log keeps
  write(two, MAIN, comp({ title: 'First' }));
  await settle();
  write(two, MAIN, comp({ title: 'Theirs' }));
  await settle();
  meanwhile('read', MAIN, () => outside(text(comp({ x: 72 }))));
  const joins = room.joins.length;
  one.start();
  await until(done, 'the write was made in that moment');
  await until(() => props(room.saved.files[MAIN]).x === 72, 'the write reaches the room');
  assert.equal(room.joins[joins], 'state', 'the room answered with the whole project');
  assert.deepEqual(json(one.dir), comp({ x: 72, title: 'Theirs' }));
});

test('a file removed meanwhile stays removed', async () => {
  const { room, one, two, meanwhile, done } = await pair();
  meanwhile('looked', MAIN, () => fs.rmSync(path.join(one.dir, MAIN)));
  write(two, MAIN, comp({ title: 'Theirs' }));
  await until(done, 'removed in that moment');
  await until(() => !(MAIN in room.saved.files), 'the removal reaches the room');
  assert.ok(!fs.existsSync(path.join(one.dir, MAIN)));
});

test("a file half written meanwhile is held, and its change goes over the other copy's once it is whole", async () => {
  const { room, one, two, outside, meanwhile, done } = await pair();
  const whole = text(comp({ x: 72 }));
  meanwhile('looked', MAIN, () => outside(whole.slice(0, 60)));
  write(two, MAIN, comp({ title: 'Theirs' }));
  await until(done, 'the write was made in that moment');
  await settle();
  assert.equal(fs.readFileSync(path.join(one.dir, MAIN), 'utf8'), whole.slice(0, 60), 'nothing written over it');
  assert.deepEqual(inRoom(room.saved.files[MAIN]), comp({ title: 'Theirs' }));
  outside(whole);
  one.noteWrite(path.join(one.dir, MAIN));
  await until(() => props(room.saved.files[MAIN]).x === 72, 'the change reaches the room');
  assert.deepEqual(json(one.dir), comp({ x: 72, title: 'Theirs' }));
});

test("a file another copy removed is removed here when a write meanwhile left it as it was, and kept when it didn't", async () => {
  for (const x of [1, 72]) {
    const { room, one, two, outside, meanwhile, done } = await pair();
    meanwhile('looked', MAIN, () => outside(text(comp({ x }))));
    fs.rmSync(path.join(two.dir, MAIN));
    two.noteWrite(path.join(two.dir, MAIN));
    await until(done, 'the write was made in that moment');
    await settle();
    assert.equal(fs.existsSync(path.join(one.dir, MAIN)), x === 72);
    assert.equal(MAIN in room.saved.files, x === 72);
  }
});

test('media replaced meanwhile stays, and goes to the room', async () => {
  const { one, two, outside, roomSha, meanwhile, done } = await pair();
  const [a, theirs, mine] = [1, 2, 3].map(() => crypto.randomBytes(5000));
  bytes(two, a!);
  await until(() => fs.existsSync(path.join(one.dir, CLIP)), 'one has it');
  await one.idle();
  meanwhile('looked', CLIP, () => outside(mine!, CLIP));
  bytes(two, theirs!);
  await until(done, 'the write was made in that moment');
  await until(() => roomSha(CLIP) === sha(mine!), 'the write reaches the room');
  assert.ok(fs.readFileSync(path.join(one.dir, CLIP)).equals(mine!));
});

test('media made meanwhile at the path of another copy’s new file goes beside it: both stay', async () => {
  const { one, two, outside, roomSha, meanwhile, done } = await pair();
  const [theirs, mine] = [1, 2].map(() => crypto.randomBytes(5000));
  meanwhile('looked', CLIP, () => outside(mine!, CLIP));
  bytes(two, theirs!);
  await until(done, 'the write was made in that moment');
  const beside = 'media/clip-2.mp4';
  await until(() => roomSha(beside) === sha(mine!), 'mine reaches the room beside theirs');
  await one.idle();
  assert.equal(roomSha(CLIP), sha(theirs!));
  assert.ok(fs.readFileSync(path.join(one.dir, CLIP)).equals(theirs!));
  assert.ok(fs.readFileSync(path.join(one.dir, beside)).equals(mine!));
});

test("a write made while the other copy's change is recorded is not taken for the copy's own", async () => {
  let recorded: (() => void) | undefined;
  const { room, one, two, outside } = await pair({ one: { commit: () => recorded?.() } });
  recorded = () => {
    recorded = undefined;
    outside(text(comp({ x: 72, title: 'Theirs' })));
  };
  write(two, MAIN, comp({ title: 'Theirs' }));
  await until(() => !recorded, 'recorded');
  // nothing says so: the copy's own next look finds it
  await until(() => props(room.saved.files[MAIN]).x === 72, 'the write reaches the room');
  assert.deepEqual(json(one.dir), comp({ x: 72, title: 'Theirs' }));
});
