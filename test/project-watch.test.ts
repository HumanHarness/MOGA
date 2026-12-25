// The one look per open project (ops/project-watch.ts, docs/decisions/shared-serve.md#watch): a file changed without
// MOGA is settled, recorded in the history, and only then given to the preview's events and live sync; one that does
// not parse is recorded and given to neither; a git lock holds a taking, for a while; what was written while nothing
// looked is found at the start. The same promises as formal/shared-serve/Watch.tla, on real files. The clock and the
// looks are stepped by hand; the last test lets the watch look on its own.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { OutsideTrouble } from '../core/history.ts';
import * as history from '../ops/history.ts';
import { nameChanges } from '../ops/history-names.ts';
import { LOOK_MS, type Taken } from '../ops/live-stamps.ts';
import { Project } from '../ops/project.ts';
import { GIT_MAX_MS, GIT_QUIET_MS, ProjectWatch, SET_MS, SETTLE_MS, watchProject } from '../ops/project-watch.ts';
import { signalWrite } from '../ops/write-signal.ts';
import { writeFileAtomic } from '../ops/write-atomic.ts';
import { createContext } from '../ops/context.ts';
import { forgetMemos } from '../ops/memo.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';

const SHOT = 'compositions/shot.tsx';
const shot = (text: string) =>
  `export default (\n  <Composition id="shot" width={100} height={100} fps={30} duration={1}>\n    <Text id="title" text="${text}" />\n  </Composition>\n);\n`;
const HALF = 100;
/** Whether a text is one of shot's, whole. */
const whole = (text: string) => text.endsWith(');\n');

/** A project with one commit behind it, and a watch on it stepped by hand. */
async function open(t: TestContext, before?: (dir: string) => void) {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'assets'));
  const p = new Project(dir);
  fs.writeFileSync(path.join(dir, SHOT), shot('one'));
  history.checkpoint(p);
  before?.(dir);
  let now = 1_000_000;
  const w = new ProjectWatch(dir, { now: () => now, follow: false });
  t.after(() => w.stop());
  const given: Taken[] = [];
  w.on({ taken: (x) => given.push(x) });
  return {
    dir,
    p,
    w,
    given,
    write: (f: string, text: string) => fs.writeFileSync(path.join(dir, f), text),
    /** Time passes, then a look: one time brought, or a notice's. */
    async look(ms = 0, timed = false) {
      now += ms;
      w.look(timed);
      await w.idle();
      await Promise.resolve();
    },
    files: () => given.flatMap((x) => x.files),
    commits: () => history.commits(p),
    text: (c: history.Commit, f = SHOT) => fs.readFileSync(history.objectFile(p, c.tree[f]!), 'utf8'),
  };
}

test('a file written without MOGA is taken once it rests, recorded as made outside before it is given', async (t) => {
  const x = await open(t);
  const n = x.commits().length;
  let recorded = -1;
  x.w.on({ taken: () => (recorded = x.commits().length) });
  x.write(SHOT, shot('two'));
  await x.look();
  assert.ok(x.w.pending(SHOT));
  x.write(SHOT, shot('three'));
  await x.look(SETTLE_MS);
  assert.deepEqual([x.commits().length, x.given.length], [n, 0], 'written again meanwhile: not at rest');
  await x.look(SETTLE_MS);
  assert.deepEqual(x.given, [{ files: [SHOT], broken: [] }]);
  assert.equal(recorded, n + 1, 'the history had it when it was given');
  const last = x.commits().at(-1)!;
  assert.deepEqual([last.op, last.author.kind, last.changes.map((c) => c.path), last.down], ['outside', 'person', [SHOT], undefined]);
  assert.equal(x.text(last), shot('three'));
  assert.ok(!x.w.pending(SHOT));
  await x.look(LOOK_MS, true);
  assert.equal(x.commits().length, n + 1);
});

test('what an operation committed is given at once and not recorded again', async (t) => {
  const x = await open(t);
  await history.exclusive(x.p, () =>
    history.around(x.p, { author: { kind: 'person' }, op: 'edit', message: 'edit' }, () => writeFileAtomic(path.join(x.dir, SHOT), shot('by an operation'))),
  );
  const n = x.commits().length;
  await x.look();
  assert.deepEqual(x.files(), [SHOT]);
  assert.equal(x.commits().length, n);
});

test('a version that does not parse is recorded and marked after two timed looks, and never given as a file to show', async (t) => {
  const x = await open(t);
  const n = x.commits().length;
  const half = shot('two').slice(0, HALF);
  x.write(SHOT, half);
  await x.look();
  await x.look(SETTLE_MS);
  await x.look(SETTLE_MS);
  await x.look(LOOK_MS, true);
  assert.equal(x.commits().length, n, 'one timed look: a tool may only be pausing');
  assert.equal(x.given.length, 0);
  await x.look(LOOK_MS, true);
  const last = x.commits().at(-1)!;
  assert.deepEqual([x.commits().length, last.broken, x.text(last)], [n + 1, [SHOT], half]);
  assert.deepEqual(x.given, [{ files: [], broken: [SHOT] }]);
  // undone, the last that parses is on the disk again
  history.undo(x.p, { kind: 'person' });
  assert.equal(fs.readFileSync(path.join(x.dir, SHOT), 'utf8'), shot('one'));
  await x.look();
  x.given.length = 0;
  x.write(SHOT, half);
  for (let k = 0; k < 3; k++) await x.look(LOOK_MS, true);
  // mended: a version like any other, the broken one behind it
  x.write(SHOT, shot('mended'));
  await x.look();
  await x.look(SETTLE_MS);
  assert.equal(x.commits().length, n + 4);
  assert.equal(x.commits().at(-1)!.broken, undefined);
  assert.deepEqual(x.files(), [SHOT]);
});

test('a file that breaks and is mended between two timed looks is never recorded broken', async (t) => {
  const x = await open(t);
  x.write(SHOT, shot('two').slice(0, HALF));
  await x.look();
  await x.look(SETTLE_MS);
  await x.look(LOOK_MS, true);
  x.write(SHOT, shot('two'));
  await x.look();
  await x.look(SETTLE_MS);
  assert.ok(x.commits().every((c) => !c.broken));
  assert.equal(x.text(x.commits().at(-1)!), shot('two'));
});

test('many files at once are one change, taken when a whole look finds nothing newer or after five seconds', async (t) => {
  const x = await open(t);
  const n = x.commits().length;
  const names = Array.from({ length: 5 }, (_, k) => `compositions/n${k}.tsx`);
  for (const f of names) {
    x.write(f, shot(f));
    await x.look(SETTLE_MS);
  }
  assert.equal(x.commits().length, n, 'each look found a newer one');
  await x.look(SETTLE_MS);
  assert.deepEqual(
    [
      x.commits().length,
      x
        .commits()
        .at(-1)!
        .changes.map((c) => c.path),
    ],
    [n + 1, names],
  );
  // a file that never rests does not hold the others for ever
  for (let ms = 0, k = 0; ms <= SET_MS + 1000; ms += 500, k++) {
    if (!k) x.write(names[0]!, shot('rests'));
    x.write(names[1]!, shot(`again ${k}`));
    await x.look(500);
  }
  assert.equal(x.text(x.commits().at(-1)!, names[0]), shot('rests'));
});

test('a git lock holds a taking until the files have rested, and one git left stops nothing', async (t) => {
  const x = await open(t);
  const n = x.commits().length;
  fs.mkdirSync(path.join(x.dir, '.git'));
  const lock = path.join(x.dir, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  x.write(SHOT, shot('two'));
  await x.look();
  await x.look(SET_MS);
  assert.equal(x.commits().length, n);
  await x.look(GIT_QUIET_MS);
  assert.equal(x.commits().length, n + 1, 'left by a git that died: taken all the same');
  // a checkout that goes on for longer than a minute
  for (let ms = 0; ms <= GIT_MAX_MS; ms += 5000) {
    x.write(`compositions/${ms}.tsx`, shot(String(ms)));
    await x.look(5000);
  }
  assert.ok(x.commits().length > n + 1);
  // gone: the usual rest is enough
  const m = x.commits().length;
  fs.rmSync(lock);
  x.write(SHOT, shot('three'));
  await x.look();
  await x.look(SETTLE_MS);
  assert.equal(x.commits().length, m + 1);
});

test('a save that removes the file and writes it again is not a removal; one that is gone twice is', async (t) => {
  const x = await open(t);
  fs.rmSync(path.join(x.dir, SHOT));
  await x.look();
  x.write(SHOT, shot('two'));
  await x.look(SETTLE_MS);
  await x.look(SETTLE_MS);
  assert.equal(x.text(x.commits().at(-1)!), shot('two'));
  fs.rmSync(path.join(x.dir, SHOT));
  await x.look();
  await x.look(SETTLE_MS);
  assert.deepEqual(
    x
      .commits()
      .at(-1)!
      .changes.map((c) => [c.path, c.after]),
    [[SHOT, null]],
  );
});

test("a program's temporary names are never recorded or given", async (t) => {
  const x = await open(t);
  const n = x.commits().length;
  fs.mkdirSync(path.join(x.dir, 'media'), { recursive: true });
  for (const f of [
    'compositions/.shot.tsx.swp.tsx',
    'compositions/~shot.tsx',
    'assets/a.json~',
    'assets/a.json.tmp',
    'media/clip.mp4.partial',
    'media/clip.mp4.part-12',
  ]) {
    fs.mkdirSync(path.dirname(path.join(x.dir, f)), { recursive: true });
    x.write(f, 'half');
  }
  await x.look();
  await x.look(SETTLE_MS);
  await x.look(LOOK_MS, true);
  await x.look(LOOK_MS, true);
  assert.deepEqual([x.commits().length, x.given.length], [n, 0]);
});

test('what was changed while nothing looked is found at the start, and says so', async (t) => {
  const x = await open(t, (dir) => fs.writeFileSync(path.join(dir, SHOT), shot('while down')));
  await x.look(SETTLE_MS);
  const last = x.commits().at(-1)!;
  assert.deepEqual([last.op, last.down, x.text(last)], ['outside', true, shot('while down')]);
});

test('a project with no history starts one, so the first change without MOGA has a version before it', async (t) => {
  const dir = tmpProject();
  fs.writeFileSync(path.join(dir, SHOT), shot('one'));
  const w = new ProjectWatch(dir, { follow: false });
  t.after(() => w.stop());
  await w.idle();
  assert.equal(history.commits(new Project(dir)).at(-1)!.op, 'start');
});

test('an outside agent connected is listed beside a change made outside, never as its author', async (t) => {
  const x = await open(t);
  const file = path.join(x.dir, 'out', 'presence', 'mcp-s1.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const at = Date.now();
  fs.writeFileSync(file, JSON.stringify({ id: 'mcp-s1', kind: 'agent', name: 'Codex', client: 'codex', state: 'here', at, stateAt: at }));
  x.write(SHOT, shot('by somebody'));
  await x.look();
  await x.look(SETTLE_MS);
  const last = x.commits().at(-1)!;
  assert.deepEqual([last.op, last.author, last.beside], ['outside', { kind: 'person' }, [{ session: 's1', client: 'codex' }]]);
  // a chat's agent was seen to write it: the same version, now its own
  const by = { chat: 'c1', message: 'm1' };
  await nameChanges(x.p, { kind: 'agent', surface: 'mcp', by }, [SHOT]);
  assert.deepEqual([x.commits().at(-1)!.id, x.commits().at(-1)!.author.by, x.commits().at(-1)!.beside], [last.id, by, undefined]);
});

test('a person is told once of a version that does not parse and of a git lock left behind, and when each is over', async (t) => {
  const x = await open(t);
  const told: OutsideTrouble[] = [];
  x.w.on({ trouble: (o) => void told.push(o) });
  x.write(SHOT, shot('cut').slice(0, HALF));
  for (let i = 0; i < 4; i++) await x.look(LOOK_MS, true);
  assert.deepEqual(
    told.map((o) => [o.broken.map((b) => b.file), o.gitLock]),
    [[[SHOT], false]],
  );
  assert.deepEqual(x.w.trouble(), told[0], 'a window that opens later hears it too');
  x.write(SHOT, shot('whole'));
  await x.look();
  await x.look(SETTLE_MS);
  assert.deepEqual(told.at(-1), { broken: [], gitLock: false });
  // the lock is said once it held a change back, and is over though nothing waits any more
  const lock = path.join(x.dir, '.git', 'index.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, '');
  x.write(SHOT, shot('late'));
  await x.look();
  await x.look(GIT_QUIET_MS);
  await x.look(LOOK_MS);
  assert.equal(told.at(-1)!.gitLock, true);
  const n = told.length;
  fs.rmSync(lock);
  await x.look(LOOK_MS);
  assert.deepEqual([told.length, told.at(-1)!.gitLock], [n + 1, false]);
});

test('a project whose folder goes away loses no file in its history', async (t) => {
  const x = await open(t);
  const n = x.commits().length;
  const away = `${x.dir}-away`;
  fs.renameSync(x.dir, away);
  await x.look();
  await x.look(SETTLE_MS);
  assert.ok(!fs.existsSync(x.dir));
  fs.renameSync(away, x.dir);
  await x.look();
  assert.deepEqual([x.commits().length, x.given.length], [n, 0]);
});

test('a live copy asks the same looks what changed for it, and its own writes are not changes', async (t) => {
  const x = await open(t);
  const s = x.w.stamps((f) => f.endsWith('.tsx'));
  s.start(() => {});
  t.after(() => s.stop());
  assert.deepEqual(
    s.changed(() => false),
    [],
  );
  x.write(SHOT, shot('two'));
  x.write('assets/a.json', '{}');
  assert.deepEqual(
    s.changed(() => false),
    [SHOT],
  );
  assert.deepEqual(
    s.changed(() => false),
    [],
  );
  assert.ok(x.w.pending(SHOT), 'not to be sent before it is recorded');
  x.write(SHOT, shot('from the room'));
  s.saw(x.dir, [SHOT]);
  assert.deepEqual(
    s.changed(() => false),
    [],
  );
  assert.ok(!x.w.pending(SHOT));
  fs.rmSync(path.join(x.dir, SHOT));
  assert.deepEqual(
    s.changed((f) => f === SHOT),
    [],
  );
});

test('any order of writes, looks, locks and restarts: what is given is in the history and parses, and at rest nothing is missing', async () => {
  for (let seed = 1; seed <= 30; seed++) {
    let r = seed * 7919;
    const rnd = (n: number) => (r = (r * 48271) % 2147483647) % n;
    const dir = tmpProject();
    const p = new Project(dir);
    const files = ['compositions/a.tsx', 'compositions/b.tsx', 'compositions/c.tsx'];
    for (const f of files) fs.writeFileSync(path.join(dir, f), shot(f));
    history.checkpoint(p);
    fs.mkdirSync(path.join(dir, '.git'));
    const lock = path.join(dir, '.git', 'index.lock');
    let now = 1_000_000;
    const shown = new Map<string, string | null>(files.map((f) => [f, shot(f)]));
    const start = () => {
      const w = new ProjectWatch(dir, { now: () => now, follow: false });
      // a serve that starts reads the project as it is
      for (const f of files) {
        const text = fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null;
        if (text === null || whole(text)) shown.set(f, text);
      }
      w.on({
        taken: ({ files: fsd, broken }) => {
          const tree = history.head(p)!.tree;
          for (const f of fsd) {
            const text = tree[f] ? fs.readFileSync(history.objectFile(p, tree[f]), 'utf8') : null;
            assert.ok(text === null || whole(text), `seed ${seed}: ${f} was given broken`);
            shown.set(f, text);
          }
          for (const f of broken)
            assert.ok(tree[f] && !whole(fs.readFileSync(history.objectFile(p, tree[f]), 'utf8')), `seed ${seed}: ${f} is not in the history`);
        },
      });
      return w;
    };
    let w = start();
    const look = async (timed: boolean) => {
      w.look(timed);
      await w.idle();
      await Promise.resolve();
    };
    for (let k = 0; k < 40; k++) {
      now += rnd(400);
      const f = files[rnd(files.length)]!;
      const abs = path.join(dir, f);
      switch (rnd(9)) {
        case 0:
        case 1:
          fs.writeFileSync(abs, shot(`v${k}`));
          break;
        case 2:
          fs.writeFileSync(abs, shot(`half ${k}`).slice(0, HALF));
          break;
        case 3:
          fs.rmSync(abs, { force: true });
          break;
        case 4:
          if (fs.existsSync(lock)) fs.rmSync(lock);
          else fs.writeFileSync(lock, '');
          break;
        case 5:
          w.stop();
          w = start();
          break;
        case 6:
          await history.exclusive(p, () =>
            history.around(p, { author: { kind: 'person' }, op: 'edit', message: 'edit' }, () => writeFileAtomic(abs, shot(`op ${k}`))),
          );
          break;
        case 7:
          now += LOOK_MS;
          await look(true);
          break;
        default:
          await look(false);
      }
    }
    // left alone, whatever git left behind
    for (let k = 0; k < 8; k++) {
      now += LOOK_MS;
      await look(true);
    }
    const tree = history.head(p)!.tree;
    for (const f of files) {
      const abs = path.join(dir, f);
      const text = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
      assert.equal(tree[f] ? fs.readFileSync(history.objectFile(p, tree[f]), 'utf8') : null, text, `seed ${seed}: ${f} is not in the history`);
      if (text === null || whole(text)) assert.equal(shown.get(f) ?? null, text, `seed ${seed}: ${f} was not given`);
    }
    w.stop();
  }
});

test('on its own it hears an operation, the system and time, and one watch serves everyone on the project', async (t) => {
  const dir = tmpProject();
  const p = new Project(dir);
  fs.writeFileSync(path.join(dir, SHOT), shot('one'));
  history.checkpoint(p);
  // no notice of the system's: time alone finds it
  const quiet = t.mock.method(fs, 'watch', () => {
    throw Object.assign(new Error('no watches left'), { code: 'ENOSPC' });
  });
  const a = watchProject(dir);
  const b = watchProject(dir);
  t.after(() => (a.leave(), b.leave()));
  assert.equal(a.watch, b.watch);
  assert.equal(quiet.mock.callCount(), 1);
  const given: string[] = [];
  a.watch.on({ taken: ({ files }) => given.push(...files) });
  fs.writeFileSync(path.join(dir, SHOT), shot('unheard'));
  await t.waitFor(() => assert.deepEqual(given, [SHOT]), { timeout: 20_000 });
  assert.equal(history.head(p)!.op, 'outside');
  fs.writeFileSync(path.join(dir, SHOT), shot('said'));
  signalWrite(dir);
  await t.waitFor(() => assert.deepEqual(given, [SHOT, SHOT]), { timeout: 2500 });
});

test('rows read once the watch has recorded a save made outside MOGA name a version that has it, so a move on them is written (#2450)', async (t) => {
  const dir = tmpProject();
  const file = path.join(dir, 'compositions/cut.tsx');
  const cut = (b: number) =>
    `export default (\n  <Composition id="cut" duration={15} fps={30} height={360} timeline="tracks" width={640}>\n    <Track id="v1">\n      <Rect id="a" duration={3} fill="#ffffff" h={60} start={0} w={80} />\n      <Rect id="b" duration={3} fill="#ffffff" h={60} start={${b}} w={80} />\n    </Track>\n  </Composition>\n);\n`;
  fs.writeFileSync(file, cut(3));
  const ctx = createContext(dir);
  const { watch, leave } = watchProject(dir);
  t.after(async () => (leave(), await ctx.renderer.close(), forgetMemos(dir)));
  history.checkpoint(ctx.project);
  const rows = async () => ((await registry.run('timeline_rows', { composition: 'cut' }, ctx)) as { version: string }).version;
  const move = async () => registry.run('move_elements', { composition: 'cut', elements: ['v1/b'], by: 30, base: await rows() }, ctx);
  await move();
  const moved = history.head(ctx.project)!.id;
  // put back from a text editor
  const given: string[] = [];
  watch.on({ taken: ({ files }) => given.push(...files) });
  fs.writeFileSync(file, cut(3));
  signalWrite(dir);
  await t.waitFor(() => assert.ok(given.length), { timeout: 5000 });
  assert.notEqual(await rows(), moved);
  await move();
  assert.match(fs.readFileSync(file, 'utf8'), /id="b"[^>]*start=\{4\}/);
});
