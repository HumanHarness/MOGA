import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAll, BORN, diff, stamp, type Files } from '../core/sync-patch.ts';

import { overlap, Overs } from '../ops/live-over.ts';

const note = 'library/examples/n1.json';
const locale = 'locales/en.json';
const reply = (id: string) => ({ id, text: id });

function race(file: string, base: unknown, a: unknown, b: unknown, check: (result: unknown, reverse: boolean) => void) {
  for (const reverse of [false, true]) {
    const files: Files = base === undefined ? {} : { [file]: structuredClone(base) };
    const replay = structuredClone(files);
    let rev = 0;
    for (const target of reverse ? [b, a] : [a, b]) {
      const changes = diff(file, base, target);
      const accepted = applyAll(files, stamp(changes, ++rev));
      assert.equal(accepted.length, changes.length);
      assert.ok(accepted.every((c) => !('merge' in c)));
      applyAll(replay, structuredClone(accepted));
      assert.deepEqual(replay, files);
      const once = structuredClone(files);
      applyAll(files, stamp(changes, rev));
      assert.deepEqual(files, once);
    }
    check(files[file], reverse);
  }
}

test('first replies coexist by id on an existing note, including upgrading a thread without ids', () => {
  for (const thread of [undefined, [], [{ text: 'old' }], [reply('old')]]) {
    const base = thread ? { thread } : {};
    const add = (id: string) => ({ thread: [...(thread?.length ? [reply('old')] : []), reply(id)] });
    race(note, base, add('a'), add('b'), (result, reverse) => {
      const expected = reverse ? ['b', 'a'] : ['a', 'b'];
      const got = (result as { thread: { id: string; [BORN]?: number }[] }).thread;
      assert.deepEqual(
        got.map((x) => x.id),
        [...(thread?.length ? ['old'] : []), ...expected],
      );
      assert.deepEqual(
        got.slice(-2).map((x) => x[BORN]),
        [1, 2],
      );
    });
  }
  assert.deepEqual(applyAll({}, diff(note, {}, { thread: [reply('a')] })), []);
});

test('concurrent tag changes preserve independent additions and removals, including removal of the last tag', () => {
  for (const tags of [undefined, [], ['base']]) {
    const add = (tag: string) => ({ tags: [...(tags ?? []), tag] });
    race(note, tags ? { tags } : {}, add('a'), add('b'), (result, reverse) =>
      assert.deepEqual(result, { tags: [...(tags ?? []), ...(reverse ? ['b', 'a'] : ['a', 'b'])] }),
    );
  }
  race(note, {}, { tags: ['a'] }, { tags: ['a'] }, (result) => assert.deepEqual(result, { tags: ['a'] }));
  race(note, { tags: ['base'] }, {}, { tags: ['base', 'new'] }, (result) => assert.deepEqual(result, { tags: ['new'] }));
  race(note, { tags: ['one', 'two'] }, { tags: ['one'] }, { tags: ['two'] }, (result) => assert.deepEqual(result, {}));
  assert.deepEqual(applyAll({}, diff(note, {}, { tags: ['new'] })), []);
});

test('first translations merge by source string, later values win conflicting translations', () => {
  race(locale, undefined, { a: 'one', x: 'A' }, { b: 'two', x: 'B' }, (result, reverse) =>
    assert.deepEqual(result, { a: 'one', b: 'two', x: reverse ? 'A' : 'B' }),
  );
  assert.deepEqual(applyAll({}, diff(locale, { x: 'old' }, { x: 'new' })), []);
  const existing = { [locale]: { old: 'old' } };
  applyAll(existing, diff(locale, existing[locale], undefined));
  assert.deepEqual(existing, {});
});

test('unrelated arrays and file creation retain ordinary replacement semantics', () => {
  const f = 'assets/card.json';
  assert.deepEqual(diff(f, {}, { tags: ['a'] }), [{ file: f, path: ['tags'], value: ['a'] }]);
  assert.deepEqual(diff(f, undefined, { a: 'one' }), [{ file: f, path: [], value: { a: 'one' } }]);
  assert.deepEqual(diff(note, {}, { details: { thread: [reply('a')] } }), [{ file: note, path: ['details'], value: { thread: [reply('a')] } }]);
});

test('a pre-merge room publishes the actual value it stored even when it echoed a merge hint', () => {
  const changes = diff(note, {}, { tags: ['a'] });
  const fromOldHub = { [note]: { tags: ['b'] } };
  applyAll(fromOldHub, changes, { published: true });
  assert.deepEqual(fromOldHub[note], { tags: ['a'] });
  const fromNewHub = { [note]: { tags: ['b'] } };
  assert.deepEqual(applyAll(fromNewHub, changes), [{ file: note, path: ['tags'], value: ['b', 'a'] }]);
  assert.deepEqual(fromNewHub[note], { tags: ['b', 'a'] });
});

test('malformed merge hints cannot affect unrelated values or overwrite a changed legacy thread', () => {
  const old = [{ text: 'changed' }];
  const files: Files = { [note]: { tags: ['a'], thread: old }, [locale]: { hello: 'hi' } };
  const original = structuredClone(files);
  assert.deepEqual(
    applyAll(files, [
      { file: note, path: ['tags'], value: ['b'], merge: { tags: [17] } },
      { file: note, path: ['thread'], value: [reply('b')], merge: { replies: -1 } },
      { file: note, path: ['thread'], value: [reply('b')], merge: { tags: [] } },
      { file: note, path: [], value: { test: 'a' }, merge: 'translations' },
      { file: locale, path: [], value: { a: 1 }, merge: 'translations' },
      { file: locale, path: ['tags'], value: ['b'], merge: { tags: [] } },
      ...diff(note, { thread: [{ text: 'old' }] }, { thread: [reply('old'), reply('b')] }),
    ] as unknown as Parameters<typeof applyAll>[1]),
    [],
  );
  assert.deepEqual(files, original);
});

test('offline merges never offer to restore the entire collection over an independent contribution', () => {
  const by = { id: 'peer', name: 'Peer' };
  for (const [mine, theirs] of [
    [{ tags: ['a'] }, { tags: ['b'] }],
    [{ thread: [reply('a')] }, { thread: [reply('b')] }],
  ]) {
    const remote = applyAll({ [note]: {} }, diff(note, {}, theirs));
    assert.deepEqual(overlap(diff(note, {}, mine), remote, by), []);
  }
  const mine = diff(locale, undefined, { mine: 'A', shared: 'mine', same: 'ok' });
  const files: Files = {};
  const remote = applyAll(files, diff(locale, undefined, { theirs: 'B', shared: 'theirs', same: 'ok' }));
  const over = [{ file: locale, path: ['shared'], device: by }];
  assert.deepEqual(overlap(mine, remote, by), over);
  assert.deepEqual(overlap(mine, [{ file: locale, path: ['shared'], value: 'theirs' }], by), over);
  assert.deepEqual(overlap(mine, [{ file: locale, path: ['theirs'], value: 'B' }], by), []);
  const pending = new Overs();
  pending.note(overlap(mine, remote, by));
  const before = structuredClone(files[locale]);
  applyAll(files, mine);
  pending.take(diff(locale, before, files[locale]), { [locale]: before });
  applyAll(files, pending.restore());
  assert.deepEqual(files[locale], { mine: 'A', theirs: 'B', shared: 'theirs', same: 'ok' });
});

test('a tag removed locally while the addition is in flight stays removed on rebase', () => {
  const room = { [note]: { tags: ['other'] } };
  const pending = diff(note, {}, { tags: ['pending'] });
  const after = diff(note, { tags: ['pending'] }, {});
  applyAll(room, pending);
  applyAll(room, after);
  assert.deepEqual(room[note], { tags: ['other'] });
});

test('first read marks survive for two readers and for one reader on two devices', () => {
  const file = 'library/reads.json';
  const one = { alice: { n1: 'today' } };
  race(file, undefined, one, { bob: { n1: 'later' } }, (r) => assert.deepEqual(r, { ...one, bob: { n1: 'later' } }));
  for (const base of [undefined, {}, { alice: {} }]) {
    race(file, base, one, { alice: { n2: 'later' } }, (r) => assert.deepEqual(r, { alice: { n1: 'today', n2: 'later' } }));
  }
  race(file, one, { alice: {} }, { alice: { n1: 'today', n2: 'later' } }, (r) => assert.deepEqual(r, { alice: { n2: 'later' } }));
});
