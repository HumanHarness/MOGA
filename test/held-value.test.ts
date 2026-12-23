// A value held under the hand (studio/features/held-value.ts): drawn at each move, written once as the hand lets go
// and only when it changed, drawn as written until the stage has it, an older write coming back never draws the old
// value over a newer hold, one value held at a time, and every move in the HELD table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelHeld, HELD, holder, pictures, type Adapter } from '../studio/features/held-value.ts';

/** A value whose writes and stage loads are answered by hand. */
function value(key: string, doc: unknown) {
  const v = {
    doc,
    drawn: doc as unknown,
    writes: [] as { v: unknown; done: (ok: boolean) => void }[],
    loads: [] as (() => void)[],
    adapter(): Adapter {
      return {
        key,
        frame: 'tuned',
        doc: () => v.doc,
        draw: (x) => void (v.drawn = x),
        write: (x) =>
          new Promise<boolean>((done) =>
            v.writes.push({
              v: x,
              done: (ok) => {
                if (ok) v.doc = x;
                done(ok);
              },
            }),
          ),
        settle: (written) =>
          new Promise<void>(
            (back) =>
              void written.then((ok) => {
                if (!ok) return back();
                v.loads.push(() => back());
              }),
          ),
        drop: (x) => {
          if (v.drawn === x) v.drawn = v.doc;
        },
        undraw: () => void (v.drawn = v.doc),
      };
    },
  };
  return v;
}
const tick = () => new Promise((r) => setImmediate(r));

test('every state can be left and idle reached from each', () => {
  for (const [from, to] of Object.entries(HELD)) assert.ok(to.length > 0, from);
  assert.ok(HELD.writing.includes('idle') && HELD.settling.includes('idle'));
});

test('a drag draws every move and writes once, as the hand lets go', async () => {
  const h = holder();
  const v = value('size', 10);
  for (const n of [11, 12, 13]) h.hold(v.adapter(), n);
  assert.equal(v.drawn, 13);
  assert.equal(v.writes.length, 0);
  const back = h.commit('size');
  assert.equal(h.state('size'), 'writing');
  assert.deepEqual(
    v.writes.map((w) => w.v),
    [13],
  );
  v.writes[0]!.done(true);
  await tick();
  assert.equal(h.state('size'), 'settling');
  assert.equal(v.drawn, 13);
  v.loads[0]!();
  await back;
  assert.equal(h.state('size'), 'idle');
});

test('let go where it started: nothing is written', async () => {
  const h = holder();
  const v = value('size', 10);
  h.hold(v.adapter(), 12);
  h.hold(v.adapter(), 10);
  await h.commit('size');
  assert.equal(v.writes.length, 0);
  assert.equal(h.state('size'), 'idle');
});

test('cancel shows the document value again and writes nothing', () => {
  const h = holder();
  const v = value('size', 10);
  h.hold(v.adapter(), 12);
  h.cancel('size');
  assert.equal(v.drawn, 10);
  assert.equal(v.writes.length, 0);
});

test('a failed write shows the document value again', async () => {
  const h = holder();
  const v = value('size', 10);
  h.hold(v.adapter(), 12);
  const back = h.commit('size');
  v.writes[0]!.done(false);
  await back;
  assert.equal(h.state('size'), 'idle');
  assert.equal(v.drawn, 10);
});

test('held again while the write is on its way: the older write coming back changes nothing', async () => {
  const h = holder();
  const v = value('size', 10);
  h.hold(v.adapter(), 12);
  void h.commit('size');
  h.hold(v.adapter(), 15);
  v.writes[0]!.done(true);
  await tick();
  v.loads[0]?.();
  await tick();
  assert.equal(h.state('size'), 'holding');
  assert.equal(v.drawn, 15);
  assert.equal(h.shown('size', v.doc), 15);
});

test('held again over a write and cancelled: what that write wrote shows, never the value before it', async () => {
  const h = holder();
  const v = value('size', 10);
  h.hold(v.adapter(), 12);
  void h.commit('size');
  h.hold(v.adapter(), 15);
  h.cancel('size');
  assert.equal(v.drawn, 12);
  assert.equal(h.state('size'), 'writing');
  v.writes[0]!.done(true);
  await tick();
  assert.equal(h.state('size'), 'settling');
  assert.equal(v.drawn, 12);
  for (const l of v.loads) l();
  await tick();
  assert.equal(h.state('size'), 'idle');
  assert.equal(v.writes.length, 1);
});

test('let go at what the document has now (another device set it meanwhile): nothing is written', async () => {
  const h = holder();
  const v = value('size', 10);
  h.hold(v.adapter(), 12);
  v.doc = 12;
  await h.commit('size');
  assert.equal(v.writes.length, 0);
});

test('holding another value commits the one held first', () => {
  const h = holder();
  const a = value('a', 1);
  const b = value('b', 1);
  h.hold(a.adapter(), 2);
  h.hold(b.adapter(), 3);
  assert.equal(h.state('a'), 'writing');
  assert.equal(h.holding(), 'b');
});

test('commit or cancel of a value not held is no move', () => {
  const said: string[] = [];
  const h = holder((m) => said.push(m));
  const v = value('size', 10);
  h.hold(v.adapter(), 12);
  void h.commit('size');
  // commit of a value no longer holding does nothing, cancel of one being written does nothing: neither is a move
  void h.commit('size');
  h.cancel('size');
  assert.deepEqual(said, []);
});

test('the project turning read-only lets go of every value held, in every window, writing nothing; a write on its way goes on', async () => {
  const one = holder();
  const two = holder();
  const size = value('size', 10);
  const x = value('x', 0);
  const y = value('y', 5);
  one.hold(size.adapter(), 12);
  two.hold(x.adapter(), 3);
  two.commit('x');
  two.hold(y.adapter(), 7);
  cancelHeld();
  assert.equal(size.drawn, 10);
  assert.equal(y.drawn, 5);
  assert.equal(one.state('size'), 'idle');
  assert.equal(two.state('y'), 'idle');
  assert.deepEqual([size.writes.length, y.writes.length], [0, 0]);
  // x was let go before: its write still goes, and the server answers it
  assert.equal(two.state('x'), 'writing');
  x.writes[0].done(false);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(x.drawn, 0);
});

test('the shared picture adapter draws each move, waits for the saved frame and never writes on cancellation', async () => {
  const h = holder();
  const x = value('x', 10);
  const shown: unknown[] = [];
  const row = x.adapter();
  let submitted = 0;
  const stage = pictures({
    run: (f) => f(),
    show: (change) => shown.push(change),
    release: async (written) => {
      if (written) await row.settle(written);
      shown.push(null);
    },
  });
  const a = stage.picture({
    ...row,
    onSubmit: () => submitted++,
    draw: (v) => {
      row.draw(v);
      return { card: { x: v } };
    },
  });
  for (const n of [11, 12, 13]) h.hold(a, n);
  assert.equal(x.writes.length, 0);
  assert.deepEqual(
    shown,
    [11, 12, 13].map((n) => ({ card: { x: n } })),
  );
  const done = h.commit('x');
  assert.equal(submitted, 1);
  await h.commit('x');
  assert.deepEqual(
    x.writes.map((w) => w.v),
    [13],
  );
  x.writes[0]!.done(true);
  await tick();
  assert.equal(h.state('x'), 'settling');
  assert.deepEqual(shown.at(-1), { card: { x: 13 } });
  x.loads[0]!();
  await done;
  assert.equal(shown.at(-1), null);
  h.hold(a, 14);
  h.cancel('x');
  assert.equal(shown.at(-1), null);
  assert.equal(x.drawn, 13);
  assert.equal(x.writes.length, 1);
  assert.equal(submitted, 1);
});

test('a refused earlier edit cannot clear another element under the hand', async () => {
  const h = holder();
  const a = value('width', 10),
    b = value('rotation', 0);
  const releases: string[] = [];
  const stage = pictures({
    run: (f) => f(),
    show: () => {},
    release: async (written) => {
      releases.push(written ? 'after write' : 'now');
      await written;
    },
  });
  const adapter = (v: ReturnType<typeof value>) => stage.picture({ ...v.adapter(), draw: (n) => ['card', 'x', n] });
  h.hold(adapter(a), 15);
  const done = h.commit('width');
  h.hold(adapter(b), 45);
  a.writes[0]!.done(false);
  await done;
  assert.deepEqual(releases, ['after write']);
  assert.equal(h.state('rotation'), 'holding');
  h.cancel('rotation');
  assert.deepEqual(releases, ['after write', 'now']);
});

test('a rejected write releases the preview and leaves no pending hold', async () => {
  const errors: string[] = [];
  const hand = holder((message) => errors.push(message));
  const x = value('x', 10);
  hand.hold(
    {
      ...x.adapter(),
      write: async () => {
        throw new Error('refused');
      },
    },
    20,
  );
  await hand.commit('x');
  assert.equal(hand.state('x'), 'idle');
  assert.equal(x.drawn, 10);
  assert.equal(errors.length, 1);
});

test('an edit released before its target is available waits for its own write without touching another preview', async () => {
  const hand = holder();
  const camera = value('camera', null);
  const stage = pictures({
    run: (f) => f(),
    show: () => assert.fail('no rig yet'),
    release: async () => assert.fail('nothing drawn by this edit'),
  });
  const a = stage.picture({ ...camera.adapter(), draw: () => null });
  hand.hold(a, { dx: 32 });
  const done = hand.commit(a.key);
  await tick();
  assert.equal(hand.state(a.key), 'writing');
  assert.equal(camera.writes.length, 1);
  camera.writes[0]!.done(true);
  await done;
  assert.equal(hand.state(a.key), 'idle');
});

test('a recording clears its final sample on Apply and remains busy until the write returns', async () => {
  const hand = holder();
  const take = value('take', null);
  const frames: unknown[] = [];
  const stage = pictures({
    run: (f) => f(),
    show: (change) => frames.push(change),
    release: async (written) => {
      assert.equal(written, undefined);
      frames.push(null);
    },
  });
  const a = stage.picture({ ...take.adapter(), draw: (x) => ['card', 'x', x] }, true);
  hand.hold(a, 100);
  assert.deepEqual(frames, [['card', 'x', 100]]);
  const done = hand.commit(a.key);
  assert.equal(frames.at(-1), null);
  await tick();
  assert.equal(hand.state(a.key), 'writing');
  take.writes[0]!.done(true);
  await done;
  assert.equal(hand.state(a.key), 'idle');
});

test('a failed refresh after the write releases the draft once the stage loads', async () => {
  const errors: string[] = [];
  const hand = holder((message) => errors.push(message));
  const x = value('x', 1);
  const row = x.adapter();
  const stage = pictures({
    run: (f) => f(),
    show: () => {},
    release: async (written) => {
      if (written) await row.settle(written);
    },
  });
  const a = stage.picture({
    ...row,
    draw: (n) => ['e', 'x', n],
    refresh: async () => {
      throw new Error('refresh refused');
    },
  });
  hand.hold(a, 2);
  const done = hand.commit(a.key);
  x.writes[0]!.done(true);
  await tick();
  assert.equal(hand.state(a.key), 'settling');
  x.loads[0]!();
  await done;
  assert.equal(hand.state(a.key), 'idle');
  assert.match(errors.join(' '), /refresh refused/);
});
