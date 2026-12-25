// A composition in TSX open in a tab (studio/features/tsx-phase.ts), by a monkey: tabs opened and closed, edits made
// (some refused), the file changed by someone else (live sync, an agent) and read again, answers coming back late and
// the server answering in its own time. After every step one request at most is in flight, the revision never goes down
// and goes up exactly when the text taken changes; at the end, once everything is answered, every edit made was written
// or refused (none dropped) and the tab holds the file as it is. formal/tsx-open checks the same under TLC. Seeded:
// SEED=7 replays one; SEEDS=500 STEPS=200 for a longer run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOSED, shownPhase, step, type TsxEvent, type TsxSend, type TsxState } from '../studio/features/tsx-phase.ts';
import type { TsxTree } from '../core/tsx-tree.ts';

const SEEDS = Number(process.env.SEEDS ?? 60);
const STEPS = Number(process.env.STEPS ?? 120);
const PATHS = ['compositions/a.tsx', 'compositions/b.tsx'];

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}
const tree = (text: string): TsxTree => ({ $tsx: 1, tops: [], form: 'value', root: [{ id: text, tag: 'Composition', attrs: {}, children: [] }] });

test('a tab reads its file, writes an edit, and says what it is doing at each step', () => {
  let s: TsxState = CLOSED;
  let out: TsxSend[];
  [s, out] = step(s, { type: 'open', path: 'compositions/a.tsx' });
  assert.equal(shownPhase(s), 'reading');
  assert.deepEqual(out, [{ type: 'read', n: 1, path: 'compositions/a.tsx' }]);
  [s, out] = step(s, { type: 'edit', edit: { layer: 'l', edit: { edit: 'delete', nodes: ['x'] } } });
  assert.equal(s.refused, 'the file is not read yet', 'an edit before the file is read is refused, and says so');
  [s] = step(s, { type: 'read', n: 1, tree: tree('v0'), text: 'v0' });
  assert.equal(shownPhase(s), 'ready');
  assert.equal(s.revision, 1);
  [s, out] = step(s, { type: 'edit', edit: { layer: 'l', edit: { edit: 'value', node: 'x', attr: 'w', value: '{1}' } } });
  assert.equal(shownPhase(s), 'writing');
  assert.equal(out[0]?.type, 'write');
  [s, out] = step(s, { type: 'reread' });
  assert.deepEqual(out, [], 'a read asked for while writing waits for the write');
  [s, out] = step(s, { type: 'written', n: 2, tree: tree('v1'), text: 'v1' });
  assert.equal(s.revision, 2);
  assert.deepEqual(out, [{ type: 'read', n: 3, path: 'compositions/a.tsx' }]);
  [s] = step(s, { type: 'unread', n: 3, why: 'syntax: Unexpected token' });
  assert.equal(shownPhase(s), 'failed');
  assert.equal(s.why, 'syntax: Unexpected token');
});

test('a read that answers what is held keeps the tree held; other text, or other imports under the same text, is taken', () => {
  let s: TsxState = CLOSED;
  const read = (t: TsxTree, text: string) => {
    [s] = step(s, { type: 'reread' });
    [s] = step(s, { type: 'read', n: s.flight!.n, tree: t, text });
  };
  [s] = step(s, { type: 'open', path: 'compositions/a.tsx' });
  [s] = step(s, { type: 'read', n: 1, tree: tree('v0'), text: 'v0' });
  const held = s.tree;
  read(tree('v0'), 'v0');
  assert.equal(s.tree, held);
  read({ ...tree('v0'), importErrors: { Card: 'components/card.tsx' } }, 'v0');
  assert.deepEqual(s.tree?.importErrors, { Card: 'components/card.tsx' });
  read(tree('v1'), 'v1');
  assert.equal(s.tree?.root[0]!.id, 'v1');
});

test('a change heard before a read was sent is not read again; one heard after it is', () => {
  let s: TsxState = CLOSED;
  let out: TsxSend[];
  // moga.json changes as the project opens (heard with nothing sent: 0), then the tab opens its file and reads it
  [s, out] = step(s, { type: 'open', path: 'compositions/a.tsx' });
  assert.deepEqual(out, [{ type: 'read', n: 1, path: 'compositions/a.tsx' }]);
  [s, out] = step(s, { type: 'reread', after: 0 });
  assert.deepEqual(out, [], 'the read in flight was sent after the change was heard');
  assert.equal(s.owed, false);
  [s, out] = step(s, { type: 'read', n: 1, tree: tree('v0'), text: 'v0' });
  assert.deepEqual(out, [], 'one read, not two');
  // heard while read 1 was the last request: read again
  [s, out] = step(s, { type: 'reread', after: 1 });
  assert.deepEqual(out, [{ type: 'read', n: 2, path: 'compositions/a.tsx' }]);
  // told without when it was heard: read again, as before
  [s] = step(s, { type: 'read', n: 2, tree: tree('v1'), text: 'v1' });
  [s, out] = step(s, { type: 'reread' });
  assert.deepEqual(out, [{ type: 'read', n: 3, path: 'compositions/a.tsx' }]);
});

for (let seed = 1; seed <= SEEDS; seed++) {
  if (process.env.SEED && Number(process.env.SEED) !== seed) continue;
  test(`monkey ${seed}: one request in flight, the revision follows the text, no edit dropped, the tab ends on the file`, () => {
    const r = rng(seed);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
    // the files on the server, and its answers on their way back (a closed tab's included)
    const files = new Map(PATHS.map((p) => [p, `${p}:0`]));
    let version = 0;
    const broken = new Set<string>();
    const coming: TsxEvent[] = [];
    // changes heard and not told yet: the tab's last request when each was heard
    const notices: (number | undefined)[] = [];
    let s: TsxState = CLOSED;
    // edits made on the file open, and their ends
    let made = 0;
    let ended = 0;

    const serve = (out: TsxSend[]) => {
      for (const o of out) {
        const text = files.get(o.path)!;
        if (o.type === 'read') coming.push(broken.has(o.path) ? { type: 'unread', n: o.n, why: 'syntax' } : { type: 'read', n: o.n, tree: tree(text), text });
        else if (r() < 0.3) coming.push({ type: 'refused', n: o.n, why: 'node-arity' });
        else {
          const next = `${o.path}:${++version}`;
          files.set(o.path, next);
          coming.push({ type: 'written', n: o.n, tree: tree(next), text: next });
        }
      }
    };
    const apply = (e: TsxEvent) => {
      const before = s;
      const [after, out] = step(s, e);
      // an edit ends when it is refused at once, or answered while it was the one in flight
      if (e.type === 'edit' && before.path && before.phase !== 'ready') ended++;
      const owner = 'n' in e ? [before, ...(before.draining ?? [])].find((x) => x.flight?.n === e.n) : undefined;
      if ((e.type === 'written' || e.type === 'refused') && owner && !owner.flight?.read) ended++;
      if (e.type === 'unread' && owner?.flight?.read) ended += owner.queue.length;
      s = after;
      const filesInFlight = [after, ...(after.draining ?? [])].filter((x) => x.flight);
      assert.equal(new Set(filesInFlight.map((x) => x.path)).size, filesInFlight.length);
      assert.equal(new Set(filesInFlight.map((x) => x.flight?.n)).size, filesInFlight.length);
      for (const file of filesInFlight) assert.ok([...coming, ...out].some((x) => 'n' in x && x.n === file.flight?.n));
      if (before.path === after.path && after.path) {
        assert.ok(after.revision >= before.revision, 'the revision never goes down');
        assert.equal(after.revision !== before.revision, after.text !== before.text, 'the revision goes up exactly when the text changes');
      }
      serve(out);
      // nothing in flight, owed, waiting or still to be told (formal/tsx-open's Fresh): the tab holds the file as it is
      if (s.path && !s.flight && !s.owed && !s.queue.length && !notices.length && !broken.has(s.path)) {
        assert.equal(s.text, files.get(s.path), 'with nothing left to do, the tab holds the file as it is');
      }
    };
    for (let i = 0; i < STEPS; i++) {
      const c = r();
      if (c < 0.08) apply({ type: 'open', path: pick(PATHS) });
      else if (c < 0.11) apply({ type: 'close' });
      else if (c < 0.4) {
        if (s.path) made++;
        apply({ type: 'edit', edit: { layer: 'l', edit: { edit: 'value', node: 'x', attr: 'w', value: `{${i}}` } } });
      } else if (c < 0.5) {
        // someone else changes a file, or breaks it, or mends it
        const p = pick(PATHS);
        if (r() < 0.2) broken.add(p);
        else broken.delete(p);
        files.set(p, `${p}:${++version}`);
        // heard now and told later (live.ts waits for more changes): with the tab's last request when it was heard,
        // or without (any other refresh)
        notices.push(r() < 0.5 ? s.asked : undefined);
      } else if (c < 0.6 && notices.length) {
        const after = notices.shift();
        // some are told again later with the same number, as an undo is (store.ts loadProject)
        if (r() < 0.3) notices.push(after);
        apply({ type: 'reread', ...(after !== undefined ? { after } : {}) });
      } else if (coming.length) apply(coming.splice(Math.floor(r() * coming.length), 1)[0]!);
    }
    // the broken files mended (a change, heard like any other), every change told, everything answered: the tab holds
    // the file as it is
    for (const p of broken) {
      files.set(p, `${p}:${++version}`);
      notices.push(s.asked);
    }
    broken.clear();
    while (notices.length || coming.length) {
      if (notices.length) {
        const after = notices.shift();
        apply({ type: 'reread', ...(after !== undefined ? { after } : {}) });
      }
      while (coming.length) apply(coming.shift()!);
    }
    if (s.path) assert.equal(s.text, files.get(s.path), 'told of every change, the tab holds the file as it is');
    if (s.path) {
      apply({ type: 'reread' });
      while (coming.length) apply(coming.shift()!);
      assert.equal(s.text, files.get(s.path), 'the tab ends on the file');
      assert.equal(shownPhase(s), 'ready');
    }
    assert.equal(s.flight, null);
    assert.deepEqual(s.queue, []);
    assert.equal(ended, made, 'every edit made was written or refused');
  });
}

test('a rename invalidates an old read but keeps edits in order and waits for an outstanding write', () => {
  const [reading] = step(CLOSED, { type: 'open', path: 'compositions/a.tsx' });
  const path = 'compositions/b.tsx';
  const [renamed, requests] = step(reading, { type: 'rename', path });
  assert.deepEqual(requests, [{ type: 'read', path, n: 2 }]);
  assert.equal(step(renamed, { type: 'unread', n: 1, why: 'gone' })[0], renamed);
  const [ready] = step(reading, { type: 'read', n: 1, text: 'a', tree: tree('a') });
  const edit = (value: string): TsxEvent => ({ type: 'edit', edit: { set: { element: 'title', attr: 'text', value } } });
  const [writing] = step(ready, edit('first'));
  const [queued] = step(writing, edit('second'));
  const [moved, out] = step(queued, { type: 'rename', path });
  assert.deepEqual(out, []);
  const [second, sent] = step(moved, { type: 'written', n: 2, text: 'one', tree: tree('one') });
  assert.deepEqual(sent, [{ type: 'write', path, n: 3, edit: { set: { element: 'title', attr: 'text', value: 'second' } } }]);
  assert.deepEqual(step(second, { type: 'written', n: 3, text: 'two', tree: tree('two') })[1], [{ type: 'read', path, n: 4 }]);
});

test('close and reopen a renamed tab while the second edit waits, even across another file', () => {
  const [a, b] = PATHS;
  let state = CLOSED;
  function apply(e: TsxEvent) {
    const [next, out] = step(state, e);
    state = next;
    return out;
  }
  const path = 'compositions/c.tsx';
  apply({ type: 'open', path: a! });
  apply({ type: 'read', n: 1, tree: tree('a'), text: 'a' });
  for (const value of ['one', 'two']) apply({ type: 'edit', edit: { set: { element: 't', attr: 'text', value } } });
  apply({ type: 'rename', path });
  apply({ type: 'close' });
  assert.equal(state.path, null);
  apply({ type: 'open', path: b! });
  const sent = apply({ type: 'written', n: 2, tree: tree('one'), text: 'one' });
  assert.deepEqual(sent, [{ type: 'write', path, n: 4, edit: { set: { element: 't', attr: 'text', value: 'two' } } }]);
  assert.equal(state.path, b);
  assert.deepEqual(apply({ type: 'open', path }), []);
  assert.deepEqual(apply({ type: 'written', n: 4, tree: tree('two'), text: 'two' }), [{ type: 'read', path, n: 5 }]);
});

test('deleting a background file or abandoning the project cancels the unsent edit', () => {
  const path = 'compositions/a.tsx';
  const edit: TsxEvent = { type: 'edit', edit: { set: { element: 't', attr: 'text', value: 'one' } } };
  const events: TsxEvent[] = [{ type: 'open', path }, { type: 'read', n: 1, text: 'a', tree: tree('a') }, edit, edit, { type: 'close' }];
  const hidden = events.reduce<TsxState>((s, e) => step(s, e)[0], CLOSED);
  for (const e of [{ type: 'abandon', path }, { type: 'abandon' }] as const) {
    const [gone] = step(hidden, e);
    assert.deepEqual(gone.draining, []);
    assert.deepEqual(step(gone, { type: 'written', n: 2, text: 'one', tree: tree('one') })[1], []);
  }
});

test('a reused path opens a separate file while the original queue follows the rename', () => {
  const path = 'compositions/a.tsx',
    target = 'compositions/b.tsx';
  const edit: TsxEvent = { type: 'edit', edit: { set: { element: 't', attr: 'text', value: 'one' } } };
  const events: TsxEvent[] = [{ type: 'open', path, origin: 'original' }, { type: 'read', n: 1, text: 'a', tree: tree('a') }, edit, edit, { type: 'close' }];
  const hidden = events.reduce<TsxState>((s, e) => step(s, e)[0], CLOSED);
  const [fresh, read] = step(hidden, { type: 'open', path, origin: 'new' });
  assert.deepEqual(read, [{ type: 'read', path, n: 3 }]);
  const [moved] = step(fresh, { type: 'rename', from: path, path: target, origin: 'original' });
  const [next, writes] = step(moved, { type: 'written', n: 2, text: 'one', tree: tree('one') });
  assert.equal(next.origin, 'new');
  assert.equal(next.path, path);
  assert.equal(next.text, null);
  assert.deepEqual(writes, [{ type: 'write', path: target, n: 4, edit: edit.edit }]);
});

test('deleting old B after moving A to B cancels only the old queue', () => {
  const a = 'compositions/a.tsx',
    b = 'compositions/b.tsx';
  let s = CLOSED;
  function apply(event: TsxEvent) {
    const [next, out] = step(s, event);
    s = next;
    return out;
  }
  for (const path of [b, a]) {
    apply({ type: 'open', path, origin: path });
    apply({ type: 'read', n: s.asked, text: path, tree: tree(path) });
    for (const value of ['one', 'two']) apply({ type: 'edit', edit: { set: { element: 'title', attr: 'text', value } } });
  }
  apply({ type: 'rename', from: a, path: b, origin: a });
  apply({ type: 'abandon', path: b, origin: b });
  assert.equal(s.origin, a);
  assert.deepEqual(s.draining, []);
  assert.deepEqual(apply({ type: 'written', n: 2, text: 'old', tree: tree('old') }), []);
  assert.equal(apply({ type: 'written', n: 4, text: 'one', tree: tree('one') })[0]?.path, b);
});
