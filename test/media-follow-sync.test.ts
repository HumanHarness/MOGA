// A file named in TSX on several devices, moved on one while another names its old place, or brought in on two devices
// under one name (core/sync-names.ts, core/sync-beside.ts; formal/media-ids/Names.tla): once every copy has heard of
// everything, each element shows the file it was given, on every device. Through the real operations and the room.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { mediaNames } from '../core/media-names.ts';
import { mediaTable } from '../ops/media-ids.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { file, member, memoryMedia, ready, until, type Member } from './collaboration-member.ts';
import { schedules } from './collaboration-seeds.ts';
import { memoryRoom, settle, ticking, virtualClock } from './live-room.ts';

virtualClock();
type Room = ReturnType<typeof memoryRoom>;

async function stage(t: TestContext, names: string[]) {
  const room = memoryRoom('owner', undefined, 'org_team');
  const media = memoryMedia();
  const all: Member[] = [];
  for (const name of names) {
    all.push(member(t, room, name, !all.length, { media }));
    await ready(room, all, 1);
  }
  return { room, all };
}
const run = (m: Member, op: string, args: Record<string, unknown>) => ticking(m.run(op, args) as Promise<any>);
const bring = (m: Member, name: string, bytes: string) => run(m, 'import_file', { name, data: Buffer.from(bytes).toString('base64') });
/** An element of the film showing the file, as an agent writes it. */
async function show(m: Member, id: string, src: string) {
  const at = path.join(m.dir, file);
  fs.writeFileSync(
    at,
    fs.readFileSync(at, 'utf8').replace('  </Composition>', `    <Image id="${id}" src=${JSON.stringify(src)} w={10} h={10} />\n  </Composition>`),
  );
  m.sync.noteWrite(at);
}
async function calm(room: Room, all: Member[]) {
  for (let i = 0; i < 2; i++) {
    await until(all, () => all.every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending));
    await settle();
    await Promise.all(all.map((m) => ticking(m.sync.idle())));
  }
}
/** What each element of the film shows on this device: its file's bytes. */
const shows = (m: Member) =>
  Object.fromEntries(
    mediaNames(parseTsx(fs.readFileSync(path.join(m.dir, file), 'utf8'))).map((n) => {
      const at = path.join(m.dir, n.name);
      return [n.element, fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : `nothing at ${n.name}`];
    }),
  );
/** Sends what is held, the first of these heard first. */
async function hear(room: Room, order: Member[]) {
  for (const m of order) {
    m.hold(false);
    await settle();
  }
  await calm(room, order);
}

for (const first of [0, 1]) {
  const order = (all: Member[]) => (first ? [...all].reverse() : all);

  test(`moved on A while B names where it was, ${'AB'[first]} heard first`, async (t) => {
    const { room, all } = await stage(t, ['A', 'B']);
    const [a, b] = all as [Member, Member];
    const cup = await bring(a, 'cup.png', 'cup');
    await show(a, 'old', cup.src);
    await show(a, 'late', (await bring(a, 'tea.png', 'tea')).src);
    await calm(room, all);
    for (const m of all) m.hold(true);
    await run(a, 'move_media', { media: cup.src, to: 'media/drinks/' });
    await run(b, 'set_tsx_attr', { path: file, element: 'late', attr: 'src', value: '"media/cup.png"' });
    await hear(room, order(all));
    for (const m of all) assert.deepEqual(shows(m), { old: 'cup', late: 'cup' }, m.name);
    // nobody's value was written over, and nothing is left to say so
    for (const m of all) assert.equal(m.sync.status().over, undefined, m.name);
    // B's own step is still B's to take back, and does not bring the old name back
    await run(b, 'undo', {});
    await calm(room, all);
    for (const m of all) assert.deepEqual(shows(m), { old: 'cup', late: 'tea' }, m.name);
    await run(b, 'redo', {});
    await calm(room, all);
    for (const m of all) assert.deepEqual(shows(m), { old: 'cup', late: 'cup' }, m.name);
  });

  test(`moved on both at once, each naming it where it put it, ${'AB'[first]} heard first`, async (t) => {
    const { room, all } = await stage(t, ['A', 'B']);
    const [a, b] = all as [Member, Member];
    const cup = await bring(a, 'cup.png', 'cup');
    await show(a, 'old', cup.src);
    await calm(room, all);
    for (const m of all) m.hold(true);
    const to = [
      await run(a, 'move_media', { media: `media:${cup.id}`, to: 'media/a/' }),
      await run(b, 'move_media', { media: `media:${cup.id}`, to: 'media/b/' }),
    ];
    assert.equal(to.length, 2);
    await show(a, 'fromA', 'media/a/cup.png');
    await show(b, 'fromB', 'media/b/cup.png');
    await hear(room, order(all));
    for (const m of all) assert.deepEqual(shows(m), { old: 'cup', fromA: 'cup', fromB: 'cup' }, m.name);
  });

  test(`two files of one name, each shown on its device, ${'AB'[first]} heard first`, async (t) => {
    const { room, all } = await stage(t, ['A', 'B']);
    for (const m of all) m.hold(true);
    for (const m of all) await show(m, `from${m.name}`, (await bring(m, 'logo.png', `logo of ${m.name}`)).src);
    await hear(room, order(all));
    for (const m of all) assert.deepEqual(shows(m), { fromA: 'logo of A', fromB: 'logo of B' }, m.name);
  });
}

test('an element given another file, brought in where its first one was, all in one go', async (t) => {
  const { room, all } = await stage(t, ['A', 'B']);
  const [a, b] = all as [Member, Member];
  const cup = await bring(a, 'cup.png', 'cup');
  await show(a, 'old', cup.src);
  await show(a, 'swap', cup.src);
  await calm(room, all);
  a.hold(true);
  // on its way: what follows waits behind it
  await run(a, 'set_tsx_attr', { path: file, element: 'old', attr: 'w', value: '{20}' });
  await until(all, () => a.up.length === 1);
  await run(a, 'move_media', { media: cup.src, to: 'media/drinks/' });
  await bring(a, 'cup.png', 'new cup');
  await run(a, 'set_tsx_attr', { path: file, element: 'swap', attr: 'src', value: '"media/cup.png"' });
  await show(b, 'late', 'media/cup.png');
  await settle();
  await hear(room, all);
  for (const m of all) assert.deepEqual(shows(m), { old: 'cup', swap: 'new cup', late: 'cup' }, m.name);
});

schedules('files moved, brought in and shown on three devices, heard in any order, copies starting again', async (seed, random, t) => {
  const { room, all } = await stage(t, ['A', 'B', 'C']);
  const pick = <T>(xs: T[]) => xs[Math.floor(random() * xs.length)]!;
  const want: Record<string, string> = {};
  const own: Record<string, string[]> = { A: [], B: [], C: [] };
  let n = 0;
  for (let round = 0; round < 4; round++) {
    for (const m of all) m.hold(true);
    for (let step = 0; step < 6; step++) {
      const m = pick(all);
      const log = (...x: unknown[]) => process.env.LOG && console.log(round, m.name, n, ...x);
      // a file whose bytes are not here yet cannot be moved here
      const here = Object.entries(mediaTable(m.dir)).filter(([, e]) => fs.existsSync(path.join(m.dir, e.path)));
      const kind = random();
      n++;
      if (random() < 0.08) {
        log('starts again');
        m.restart();
        await settle();
      }
      if (kind < 0.3 || !here.length) {
        const bytes = `file ${n}`;
        const name = `${pick(['logo', 'cup'])}.png`;
        if (fs.existsSync(path.join(m.dir, 'media', name))) continue;
        const { src } = await bring(m, name, bytes);
        log('bring', src, bytes);
        await show(m, `e${n}`, src);
        want[`e${n}`] = bytes;
        own[m.name]!.push(`e${n}`);
      } else {
        const [id, e] = pick(here);
        if (kind < 0.65) {
          want[`e${n}`] = fs.readFileSync(path.join(m.dir, e.path), 'utf8');
          log('show', e.path, want[`e${n}`]);
          // one of this device's own elements given another file, or a new one
          const mine = own[m.name]!;
          if (mine.length && random() < 0.4) {
            const id = pick(mine);
            want[id] = want[`e${n}`]!;
            delete want[`e${n}`];
            await run(m, 'set_tsx_attr', { path: file, element: id, attr: 'src', value: JSON.stringify(e.path) });
          } else {
            await show(m, `e${n}`, e.path);
            mine.push(`e${n}`);
          }
        } else {
          const to = `media/${pick(['a', 'b'])}${n}/`;
          log('move', e.path, to);
          await run(m, 'move_media', { media: `media:${id}`, to });
        }
      }
    }
    await hear(
      room,
      [...all].sort(() => random() - 0.5),
    );
    if (process.env.LOG) for (const a of room.applied) console.log(JSON.stringify({ rev: a.rev, by: a.from?.device.name, changes: a.changes }));
    for (const m of all) assert.deepEqual(shows(m), want, `SEED=${seed} round ${round}, ${m.name}`);
  }
});
