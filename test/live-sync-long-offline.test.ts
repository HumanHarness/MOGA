// A copy away for long (docs/decisions/sync.md#offline, #join) comes back after the room's change log let go of the
// revision it last had, so the room sends its whole project (state) and the copy keeps what it changed meanwhile on
// top. Every case runs twice: the link paused (stopped after LINK_GIVE_UP_MS offline and started again) and the process
// ended and started again from what it kept. The room here keeps 3 changes (LOG is 1000), and the other copy makes 4
// more after the edits, so the log no longer reaches back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Agreed, type CopyRecord, type Socket } from '../ops/live-sync.ts';
import { LOG } from '../hub/room-store.ts';
import { F, memoryRoom, project, settle, write, virtualClock } from './live-room.ts';

virtualClock();

type Layer = { id: string; props: Record<string, unknown>; anim?: unknown[] };
type Comp = { meta: { title: string }; scenes: { id: string; layers: Layer[] }[] };
const G = 'compositions/other.json';
const H = 'compositions/renamed.json';
const start: Comp = {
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
const other: Comp = { meta: { title: 'Other' }, scenes: [{ id: 's1', layers: [{ id: 'g', props: { x: 7 } }] }] };
type Room = ReturnType<typeof memoryRoom>;
const readF = (c: { dir: string }, f = F) => {
  const p = path.join(c.dir, f);
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, 'utf8')) as Comp) : undefined;
};
async function idle(...cs: LiveSync[]) {
  for (let i = 0; i < 3; i++) {
    await settle();
    for (const c of cs) await c.idle();
  }
}
const named = (id: string) => ({ device: { id, name: id }, origin: () => ({ device: { id, name: id }, commits: [] }) });
function device(room: Room, dir: string, name: string) {
  const kept: { agreed: Agreed | null; copy: CopyRecord | null } = { agreed: null, copy: null };
  // what it sends can be held, then released on the socket it was said on, as a message still on the wire
  const held: { socket: Socket; text: string }[] = [];
  let holding = false;
  // the size of what each hello was answered with: the changes since, or the whole project
  const answers: number[] = [];
  const connect = () => {
    const inner = room.connect('good');
    const outer: Socket = {
      send: (t) => (holding && JSON.parse(t).t === 'change' ? held.push({ socket: inner, text: t }) : inner.send(t)),
      close: () => {},
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    };
    inner.onopen = () => outer.onopen?.();
    inner.onclose = () => outer.onclose?.();
    inner.onmessage = (e) => {
      if (/^{"t":"(state|catchup)"/.test(String(e.data))) answers.push(String(e.data).length);
      outer.onmessage?.(e);
    };
    return outer;
  };
  const run = () =>
    new LiveSync(dir, name, {
      token: () => 'good',
      connect,
      gather: 0,
      agreed: structuredClone(kept.agreed),
      onAgreed: (a) => (kept.agreed = structuredClone(a)),
      copy: structuredClone(kept.copy),
      keep: async (c: CopyRecord) => void (kept.copy = structuredClone(c)),
      ...named('Laptop'),
    }).start();
  return {
    run,
    kept,
    dir,
    answers,
    hold: (on: boolean) => (holding = on),
    release: () => {
      for (const h of held.splice(0)) h.socket.send(h.text);
    },
  };
}
async function setup(name: string, keep = 3) {
  const room = memoryRoom('u1', keep);
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, [F]: start, [G]: other }), name, {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    ...named('Desk'),
  });
  one.start();
  await idle(one);
  const b = device(room, project({ 'moga.json': { name: 'empty' } }), name);
  const two = b.run();
  await idle(one, two);
  assert.equal(readF(two)?.meta.title, 'Launch');
  return { room, one, b, two };
}
/** Many changes on A, past what the room keeps. */
async function churn(one: LiveSync, n: number, tag = 't') {
  for (let i = 0; i < n; i++) {
    const c = readF(one)!;
    c.meta.title = `${tag}${i}`;
    write(one, F, c);
    await settle();
    await one.idle();
  }
}
const edit = (c: { dir: string }, f: string, fn: (x: Comp) => void) => {
  const x = readF(c, f)!;
  fn(x);
  fs.writeFileSync(path.join(c.dir, f), JSON.stringify(x, null, 2) + '\n');
};

/** A file as the copy kept it aside (SyncStatus.aside), when it did. */
function aside(c: LiveSync, f: string) {
  const a = c.status().aside?.find((x) => x.files.includes(f));
  return a && (JSON.parse(fs.readFileSync(path.join(c.dir, a.dir, f), 'utf8')) as Comp);
}
const save = (c: LiveSync, f: string, fn: (x: Comp) => void) => {
  edit(c, f, fn);
  c.noteWrite(path.join(c.dir, f));
};
/** B (Laptop) goes away: its link paused (stopped and started again, as LINK_GIVE_UP_MS does) or its process ended
 * and started again from what it kept; `away` runs while it is gone, then B comes back past the room's log. */
async function offline(mode: 'paused' | 'restarted', name: string, away: (x: { one: LiveSync; two: LiveSync }) => Promise<void> | void) {
  const s = await setup(`${name}-${mode}`);
  s.two.stop();
  await away(s);
  await churn(s.one, 4);
  const again = mode === 'restarted' ? s.b.run() : (s.two.start(), s.two);
  await idle(s.one, again);
  assert.ok(s.room.joins.includes('state'), 'B came back past the room log, as a whole project');
  assert.deepEqual(readF(again), readF(s.one), 'both copies agree');
  assert.deepEqual(readF(again, G), readF(s.one, G));
  assert.deepEqual(readF(again, H), readF(s.one, H));
  return { ...s, two: again, done: () => (s.one.stop(), again.stop()) };
}

for (const mode of ['paused', 'restarted'] as const) {
  test(`${mode}: offline edits to values changed meanwhile elsewhere in the file are merged`, async () => {
    const r = await offline(mode, 'merge', ({ one, two }) => {
      edit(two, F, (x) => (x.scenes[0]!.layers[0]!.props.x = 10));
      save(one, F, (x) => (x.scenes[0]!.layers[1]!.props.x = 20));
    });
    assert.deepEqual(
      readF(r.one)!.scenes[0]!.layers.map((l) => l.props.x),
      [10, 20],
    );
    assert.equal(r.two.status().over, undefined, 'nothing overwritten');
    r.done();
  });

  test(`${mode}: an offline edit of a value set meanwhile wins, and both devices are told and can put it back`, async () => {
    const r = await offline(mode, 'over', ({ two }) => edit(two, F, (x) => (x.meta.title = 'Offline')));
    assert.equal(readF(r.one)!.meta.title, 'Offline');
    const b = r.two.status();
    assert.equal(b.over?.n, 1, 'B is told it overwrote a newer value');
    assert.ok(b.kept?.length, 'the room keeps the replaced value');
    const a = r.one.status();
    assert.deepEqual(
      a.kept?.map((k) => [k.file, k.path, k.replacedBy]),
      [[F, ['meta', 'title'], 'Laptop']],
      'Desk is told which value Laptop replaced, and can put it back',
    );
    r.done();
  });

  test(`${mode}: an offline edit to a layer deleted meanwhile does not bring it back, and is counted`, async () => {
    const r = await offline(mode, 'gone-layer', ({ one, two }) => {
      edit(two, F, (x) => (x.scenes[0]!.layers[0]!.props.x = 10));
      save(one, F, (x) => (x.scenes[0]!.layers = x.scenes[0]!.layers.filter((l) => l.id !== 'a')));
    });
    assert.deepEqual(
      readF(r.one)!.scenes[0]!.layers.map((l) => l.id),
      ['b'],
    );
    assert.equal(r.two.status().dropped, 1);
    assert.equal(aside(r.two, F)?.scenes[0]!.layers[0]!.props.x, 10, 'the edit is kept aside, findable');
    r.done();
  });

  test(`${mode}: an offline edit to a file deleted meanwhile does not bring it back, and is counted`, async () => {
    const r = await offline(mode, 'gone-file', ({ one, two }) => {
      edit(two, G, (x) => (x.scenes[0]!.layers[0]!.props.x = 70));
      fs.rmSync(path.join(one.dir, G));
      one.noteWrite(path.join(one.dir, G));
    });
    assert.equal(readF(r.one, G), undefined);
    assert.equal(r.two.status().dropped, 1);
    assert.equal(aside(r.two, G)?.scenes[0]!.layers[0]!.props.x, 70, 'the edit is kept aside, findable');
    // started again, it still says where (read from .moga/dropped/), until the person removes the folder
    r.two.stop();
    const later = r.b.run();
    assert.deepEqual(later.status().aside, r.two.status().aside);
    fs.rmSync(path.join(later.dir, '.moga', 'dropped'), { recursive: true });
    later.stop();
    const cleared = r.b.run();
    assert.equal(cleared.status().aside, undefined, 'removed by the person: no longer said');
    cleared.stop();
    r.one.stop();
  });

  test(`${mode}: a layer deleted offline that was edited meanwhile`, async () => {
    const r = await offline(mode, 'del-here', ({ one, two }) => {
      edit(two, F, (x) => (x.scenes[0]!.layers = x.scenes[0]!.layers.filter((l) => l.id !== 'a')));
      save(one, F, (x) => (x.scenes[0]!.layers[0]!.props.x = 11));
    });
    assert.deepEqual(
      readF(r.one)!.scenes[0]!.layers.map((l) => l.id),
      ['b'],
      'the later delete wins',
    );
    assert.deepEqual(
      r.one.status().kept?.map((k) => [k.path.at(-1), k.replacedBy]),
      [['#a', 'Laptop']],
      'the edited layer is kept to put back',
    );
    assert.equal(r.two.status().over?.n, 1, 'Laptop is told it deleted a newer edit');
    r.done();
  });

  test(`${mode}: a file renamed offline that was edited meanwhile`, async () => {
    const r = await offline(mode, 'rename-here', ({ one, two }) => {
      fs.renameSync(path.join(two.dir, G), path.join(two.dir, H));
      save(one, G, (x) => (x.scenes[0]!.layers[0]!.props.x = 71));
    });
    assert.equal(readF(r.one, G), undefined, 'renamed');
    assert.equal(readF(r.one, H)?.scenes[0]!.layers[0]!.props.x, 7, 'under its new name, as Laptop had it');
    assert.deepEqual(
      r.one.status().kept?.map((k) => [k.file, k.path, k.replacedBy]),
      [[G, [], 'Laptop']],
      'the edited file is kept whole',
    );
    assert.equal(r.two.status().over?.n, 1);
    r.done();
  });

  test(`${mode}: a file renamed meanwhile that was edited offline`, async () => {
    const r = await offline(mode, 'rename-there', ({ one, two }) => {
      edit(two, G, (x) => (x.scenes[0]!.layers[0]!.props.x = 72));
      fs.renameSync(path.join(one.dir, G), path.join(one.dir, H));
      one.noteWrite(path.join(one.dir, G));
      one.noteWrite(path.join(one.dir, H));
    });
    assert.equal(readF(r.one, G), undefined, 'not brought back under its old name');
    assert.equal(readF(r.one, H)?.scenes[0]!.layers[0]!.props.x, 7);
    assert.equal(r.two.status().dropped, 1);
    assert.equal(aside(r.two, G)?.scenes[0]!.layers[0]!.props.x, 72, 'the edit is kept aside, findable');
    r.done();
  });

  test(`${mode}: keyframes of different values keyed on both sides are all kept`, async () => {
    const key = (prop: string, to: number) => ({ prop, from: 0, to, at: 0, dur: 1 });
    const r = await offline(mode, 'keys', ({ one, two }) => {
      edit(two, F, (x) => (x.scenes[0]!.layers[0]!.anim = [key('opacity', 1)]));
      save(one, F, (x) => (x.scenes[0]!.layers[0]!.anim = [key('x', 5)]));
    });
    const anim = readF(r.one)!.scenes[0]!.layers[0]!.anim as { prop: string }[];
    assert.deepEqual(anim.map((g) => g.prop).sort(), ['opacity', 'x']);
    r.done();
  });
}

test('away past the room log twice, the room starting again between: every edit made away lands once, nothing comes back', async () => {
  const { room, one, b, two } = await setup('twice');
  let copy = two;
  for (const round of [1, 2]) {
    copy.stop();
    edit(copy, F, (x) => x.scenes[0]!.layers.push({ id: `away${round}`, props: { x: round } }));
    save(one, F, (x) => (x.scenes[0]!.layers = x.scenes[0]!.layers.filter((l) => l.id !== (round === 1 ? 'a' : 'away1'))));
    await churn(one, 4, `r${round}-`);
    room.restart();
    copy = round === 1 ? (copy.start(), copy) : b.run();
    await idle(one, copy);
    assert.deepEqual(readF(copy), readF(one));
  }
  assert.deepEqual(
    readF(one)!.scenes[0]!.layers.map((l) => l.id),
    ['b', 'away2'],
    'a and away1 deleted on Desk stay deleted',
  );
  assert.deepEqual(
    room.joins.filter((j) => j === 'catchup'),
    [],
    'each time past the log',
  );
  one.stop();
  copy.stop();
});

test('away so long the room forgot the copy (SEEN_FOR), its last change having landed: it is not sent again over a later one', async () => {
  const { room, one, b, two } = await setup('forgot');
  // Laptop's change reaches the room only as its process ends, so it never hears it was applied
  b.hold(true);
  edit(two, F, (x) => (x.meta.title = 'Mine'));
  two.noteWrite(path.join(two.dir, F));
  await idle(two);
  two.stop();
  b.release();
  await idle(one);
  assert.equal(readF(one)!.meta.title, 'Mine', 'the room applied it');
  save(one, F, (x) => (x.meta.title = 'Theirs'));
  await churn(one, 4);
  save(one, F, (x) => (x.meta.title = 'Theirs'));
  await idle(one);
  // 30 days pass: the room lets go of the copy's id and its numbers (room-store.ts load), and starts again
  const id = b.kept.copy!.id;
  delete room.saved.seen[id];
  room.restart();
  b.hold(false);
  const again = b.run();
  await idle(one, again);
  assert.equal(readF(one)!.meta.title, 'Theirs', 'the later title stays');
  assert.equal(readF(again)!.meta.title, 'Theirs');
  assert.equal(again.status().dropped, 1, 'Laptop is told its change was not sent again');
  assert.equal(aside(again, F)?.meta.title, 'Mine', 'and finds it kept aside');
  one.stop();
  again.stop();
});

test('away so long the room forgot the copy, its last change never having landed: not sent blind, kept aside and counted', async () => {
  const { room, one, b, two } = await setup('forgot-lost');
  b.hold(true);
  edit(two, G, (x) => (x.meta.title = 'Lost'));
  two.noteWrite(path.join(two.dir, G));
  await idle(two);
  two.stop();
  await churn(one, 4);
  delete room.saved.seen[b.kept.copy!.id];
  room.restart();
  b.hold(false);
  const again = b.run();
  await idle(one, again);
  // the room cannot say whether it landed: sent again, it could go over a later value (set back to what it was), so it
  // is not; the person's version is kept aside and said
  assert.equal(readF(one, G)?.meta.title, 'Other');
  assert.equal(readF(again, G)?.meta.title, 'Other');
  assert.equal(again.status().dropped, 1);
  assert.equal(aside(again, G)?.meta.title, 'Lost');
  one.stop();
  again.stop();
});

test('a forgotten copy beyond the last logged number can still read that earlier receipt while the log reaches back', async () => {
  const who = { id: 'u1', admin: false };
  const change = (seq: number, title: string) => ({ t: 'change' as const, seq, changes: [{ file: 'moga.json', path: ['title'], value: title }] });
  for (const keep of [100, 1]) {
    const room = memoryRoom('u1', keep);
    await room.core.receive('s1', who, { t: 'hello', copy: 'copy-aaaaaaaa', seq: 0 });
    await room.core.receive('copy-aaaaaaaa', who, change(1, 'mine'));
    await room.core.receive('s2', who, { t: 'hello', copy: 'copy-bbbbbbbb', seq: 0 });
    await room.core.receive('copy-bbbbbbbb', who, change(1, 'theirs'));
    delete room.saved.seen['copy-aaaaaaaa'];
    room.restart();
    const [out] = await room.core.receive('s3', who, { t: 'hello', copy: 'copy-aaaaaaaa', keepUncertain: true, seq: 2, rev: 0 });
    const msg = out!.msg as { t: string; last?: number; forgot?: true };
    if (keep === 100) assert.deepEqual([msg.t, msg.last, msg.forgot], ['catchup', 1, undefined], 'read from the log');
    else assert.deepEqual([msg.t, msg.last, msg.forgot], ['state', 0, true], 'the log no longer says');
  }
});

test('a forgotten copy whose answer was lost says hello again: the room answers the same, never that nothing landed', async () => {
  const who = { id: 'u1', admin: false };
  const change = (seq: number, title: string) => ({ t: 'change' as const, seq, changes: [{ file: 'moga.json', path: ['title'], value: title }] });
  type Msg = { t: string; last?: number; forgot?: true };
  for (const keep of [100, 1]) {
    const room = memoryRoom('u1', keep);
    await room.core.receive('s1', who, { t: 'hello', copy: 'copy-aaaaaaaa', seq: 0 });
    await room.core.receive('copy-aaaaaaaa', who, change(1, 'mine'));
    await room.core.receive('s2', who, { t: 'hello', copy: 'copy-bbbbbbbb', seq: 0 });
    await room.core.receive('copy-bbbbbbbb', who, change(1, 'theirs'));
    delete room.saved.seen['copy-aaaaaaaa'];
    room.restart();
    const hello = { t: 'hello' as const, copy: 'copy-aaaaaaaa', keepUncertain: true as const, seq: 1, rev: 0 };
    const first = (await room.core.receive('s3', who, hello))[0]!.msg as Msg;
    // the answer is lost on the way; the copy says hello again with the same number, to the room as it is or started again
    for (const restart of [false, true]) {
      if (restart) room.restart();
      const again = (await room.core.receive('s4', who, hello))[0]!.msg as Msg;
      assert.deepEqual([again.t, again.last, again.forgot], [first.t, first.last, first.forgot], `keep ${keep}: the same answer`);
    }
    // a number above the fence: the copy heard the answer. Said at hello, it is not forgot any more and was never applied
    const later = (await room.core.receive('s5', who, { ...hello, seq: 2 }))[0]!.msg as Msg;
    assert.deepEqual([later.last, later.forgot], [1, undefined], `keep ${keep}: past the fence`);
    // applied, the copy is known again
    await room.core.receive('copy-aaaaaaaa', who, change(3, 'next'));
    const known = (await room.core.receive('s6', who, { ...hello, seq: 3 }))[0]!.msg as Msg;
    assert.deepEqual([known.last, known.forgot], [3, undefined], `keep ${keep}: known again`);
  }
});

test('a forgotten copy whose catchup is too large to send gets the project with what the log says it applied, not forgot', async () => {
  const who = { id: 'u1', admin: false };
  const change = (seq: number) => ({ t: 'change' as const, seq, changes: [{ file: 'moga.json', path: ['title'], value: 'mine' }] });
  const room = memoryRoom('u1', 100);
  await room.core.receive('s1', who, { t: 'hello', copy: 'copy-aaaaaaaa', seq: 0 });
  await room.core.receive('copy-aaaaaaaa', who, change(1));
  await room.core.receive('s2', who, { t: 'hello', copy: 'copy-bbbbbbbb', seq: 0 });
  // past what a catchup carries (MAX_CATCHUP, 4 MB)
  const big = { file: 'assets/big.json', path: [], value: { big: 'x'.repeat(5 * 1024 * 1024) } };
  await room.core.receive('copy-bbbbbbbb', who, { t: 'change', seq: 1, changes: [big] });
  delete room.saved.seen['copy-aaaaaaaa'];
  room.restart();
  const [out] = await room.core.receive('s3', who, { t: 'hello', copy: 'copy-aaaaaaaa', keepUncertain: true, seq: 2, rev: 0 });
  const msg = out!.msg as { t: string; last?: number; forgot?: true };
  assert.deepEqual([msg.t, msg.last, msg.forgot], ['state', 1, undefined]);
});

test('a forgotten copy whose next number is fenced (a first upload refused) is known again: its next hello is not forgot', async () => {
  const who = { id: 'u1', admin: false };
  const room = memoryRoom('u1', 1);
  const change = (seq: number) => ({ t: 'change' as const, seq, changes: [{ file: 'moga.json', path: [], value: { name: `n${seq}` } }] });
  await room.core.receive('s1', who, { t: 'hello', copy: 'copy-aaaaaaaa', seq: 0 });
  await room.core.receive('copy-aaaaaaaa', who, change(1));
  await room.core.receive('s2', who, { t: 'hello', copy: 'copy-bbbbbbbb', seq: 0 });
  await room.core.receive('copy-bbbbbbbb', who, change(1));
  delete room.saved.seen['copy-aaaaaaaa'];
  room.restart();
  const hello = { t: 'hello' as const, copy: 'copy-aaaaaaaa', keepUncertain: true as const, seq: 1, rev: 0 };
  assert.equal(((await room.core.receive('s3', who, hello))[0]!.msg as { forgot?: true }).forgot, true);
  const [refused] = await room.core.receive('copy-aaaaaaaa', who, { ...change(2), seed: true });
  assert.deepEqual(refused!.msg.t === 'state' && [refused!.msg.refused, refused!.msg.last, refused!.msg.forgot], [true, 1, undefined]);
  const again = (await room.core.receive('s4', who, { ...hello, seq: 2 }))[0]!.msg as { last?: number; forgot?: true };
  assert.deepEqual([again.last, again.forgot], [1, undefined]);
});

for (const how of ['the room forgot the copy', 'its answer was in no log', 'its answer came in the log'] as const)
  test(`a change on its way as the copy went, to a layer deleted meanwhile: said and kept aside (${how})`, async () => {
    const { room, one, b, two } = await setup(`nowhere-${how.length}`, how === 'its answer came in the log' ? 100 : 3);
    b.hold(true);
    edit(two, F, (x) => (x.scenes[0]!.layers[0]!.props.x = 9));
    two.noteWrite(path.join(two.dir, F));
    await idle(two);
    two.stop();
    save(one, F, (x) => (x.scenes[0]!.layers = x.scenes[0]!.layers.filter((l) => l.id !== 'a')));
    await idle(one);
    // it reaches the room only now, with nothing there to change; or never does, and after 30 days the room can't say
    if (how === 'the room forgot the copy') delete room.saved.seen[b.kept.copy!.id];
    else b.release();
    await churn(one, 4);
    room.restart();
    b.hold(false);
    const again = b.run();
    await idle(one, again);
    assert.deepEqual(
      readF(again)!.scenes[0]!.layers.map((l) => l.id),
      ['b'],
      'the layer stays deleted',
    );
    assert.equal(again.status().dropped, 1);
    assert.equal(aside(again, F)?.scenes[0]!.layers[0]!.props.x, 9, 'the edit is kept aside, findable');
    one.stop();
    again.stop();
  });

test('past the real log: the changes since come while the room has them all, the whole project one change later', async (t) => {
  const { room, one, b, two } = await setup('real-log', LOG);
  let copy = two;
  for (const [n, how] of [
    [10, 'catchup'],
    [LOG, 'catchup'],
    [LOG + 1, 'state'],
    [3 * LOG, 'state'],
  ] as const) {
    copy.stop();
    edit(copy, G, (x) => (x.meta.title = `away for ${n}`));
    await churn(one, n, `n${n}-`);
    room.restart();
    const from = performance.now();
    copy = b.run();
    await idle(one, copy);
    t.diagnostic(`${n} changes behind: ${how}, ${b.answers.at(-1)} bytes, ${Math.round(performance.now() - from)} ms until sent and live`);
    assert.equal(room.joins.at(-1), how, `${n} changes behind`);
    assert.equal(readF(copy)!.meta.title, `n${n}-${n - 1}`);
    assert.deepEqual([readF(one, G)!.meta.title, readF(copy, G)!.meta.title], [`away for ${n}`, `away for ${n}`]);
    assert.equal(copy.status().dropped, undefined);
  }
  // however many changes it missed, what it gets is the project's size, not the log's
  assert.ok(b.answers.at(-1)! < b.answers.at(-3)!);
  one.stop();
  copy.stop();
});
