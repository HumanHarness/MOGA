import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAll, BORN, diff, stamp, type Change, type Files } from '../core/sync-patch.ts';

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
      assert.ok(accepted.every((c) => !('merge' in c) && !('onto' in c)));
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

const filing = 'library/folders.json';

test("an index file made on two devices at once keeps both devices' entries (#1812)", () => {
  for (const file of ['library/media.json', 'descriptions.json']) {
    const [a, b] = [{ a: { path: 'media/a.png' } }, { b: { path: 'media/b.png' } }];
    race(file, undefined, a, b, (r) => assert.deepEqual(r, { ...a, ...b }));
    race(file, undefined, a, { a: { path: 'media/later.png' } }, (r, reverse) =>
      assert.deepEqual(r, reverse ? a : { a: { path: 'media/later.png' } }, 'an entry is one value'),
    );
  }
  const at = (folder: string, item: string) => ({ folders: [folder], items: { [item]: folder }, tags: { [item]: [folder], both: [folder] } });
  race(filing, undefined, at('x', 'media:a'), at('y', 'media:b'), (r, reverse) => {
    const both = reverse ? ['y', 'x'] : ['x', 'y'];
    assert.deepEqual(r, { folders: both, items: { 'media:a': 'x', 'media:b': 'y' }, tags: { 'media:a': ['x'], 'media:b': ['y'], both } });
  });
  race('moga.json', { name: 'P' }, { name: 'P', packages: { a: 1 } }, { name: 'P', packages: { b: 2 }, references: ['/v.mp4'] }, (r) =>
    assert.deepEqual(r, { name: 'P', packages: { a: 1, b: 2 }, references: ['/v.mp4'] }),
  );
});

test('a list of names keeps what each device added and loses only what one took out (#1812)', () => {
  const base = { folders: ['old', 'shared'], items: {}, tags: { m: ['t'] } };
  const with_ = (o: object) => ({ ...base, ...o });
  race(filing, base, with_({ folders: ['a', 'old', 'shared'] }), with_({ folders: ['b', 'shared'] }), (r) =>
    assert.deepEqual([...(r as typeof base).folders].sort(), ['a', 'b', 'shared']),
  );
  race(filing, base, with_({ folders: [] }), with_({ folders: ['old', 'shared', 'new'] }), (r) => assert.deepEqual((r as typeof base).folders, ['new']));
  race(filing, base, with_({ tags: {} }), with_({ tags: { m: ['t', 'u'] } }), (r) => assert.deepEqual((r as typeof base).tags, { m: ['u'] }));
});

test('a room from before takes the same change whole, and a hint out of place changes nothing', () => {
  const [change] = diff(filing, { folders: ['a'], items: {} }, { folders: ['a', 'b'], items: {} });
  // what an older room does: the value set as it is, the hint passed on with it
  const reader: Files = { [filing]: { folders: ['a', 'c'], items: {} } };
  applyAll(reader, [change!], { published: true });
  assert.deepEqual(reader[filing], { folders: ['a', 'b'], items: {} });
  const doc: Files = { 'assets/card.json': { tags: ['kept'] } };
  applyAll(doc, [{ file: 'assets/card.json', path: ['tags'], value: ['set'], onto: null } as Change]);
  assert.deepEqual(doc, { 'assets/card.json': { tags: ['set'] } });
});

test('names and entries added side by side are never offered as overwritten', () => {
  const by = { id: 'peer', name: 'Peer' };
  const base = { folders: ['old'], items: {} };
  const remote = applyAll({ [filing]: structuredClone(base) }, diff(filing, base, { ...base, folders: ['old', 'b'] }));
  assert.deepEqual(overlap(diff(filing, base, { ...base, folders: ['old', 'a'] }), remote, by), []);
});
