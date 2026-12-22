// A clip let go on tracks that moves, trims or cuts other clips: their keyframes are never drawn or written at a time
// they have not, whether their values are read with the rows, late or not at all.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import {
  answer,
  asked,
  calls,
  dropMove,
  hand,
  holdCurve,
  holdMove,
  keyAdapter,
  keyDraft,
  keyId,
  keyParams,
  keyPicked,
  laneCurves,
  letGoCurve,
  loadPicked,
  loadRows,
  loadSent,
  moveDraft,
  movesClips,
  open,
  opened,
  paramsAt,
  refresh,
  refuse,
  rows,
  switchProject,
  watch,
} from './panel-rig.ts';

type Windows = Record<string, [start: number, end: number]>;
/** Two tracks with these clips on them. */
const lanes = (clips: Windows, version: string) => ({
  layout: 'tracks',
  fps: 30,
  duration: 10,
  version,
  rows: ['v2', 'v1'].map((id) => ({
    id,
    clips: Object.entries(clips)
      .filter(([c]) => c.startsWith(id + '/'))
      .map(([element, [start, end]]) => ({ element, start, end })),
  })),
});
const titleAt = (start: number) => ({ ...paramsAt(start), element: 'v1/title' });
const onto = (by: number, how: { insert?: boolean; overwrite?: boolean; ripple?: boolean }) => ({
  by,
  track: 'v1',
  dy: 24,
  insert: false,
  overwrite: false,
  ripple: false,
  ...how,
});
const landings: { name: string; before: Windows; after: Windows; to: ReturnType<typeof onto>; title: number; t: number }[] = [
  {
    name: 'an insert that brings it forward and cuts it',
    before: { 'v2/card': [0, 1], 'v1/title': [4, 8] },
    after: { 'v1/title': [3, 5], 'v1/card': [5, 6], 'v1/title-2': [6, 8] },
    to: onto(6, { insert: true, ripple: true }),
    title: 3,
    t: 3,
  },
  {
    name: 'an insert that pushes it, with no duration',
    before: { 'v2/card': [0, 1], 'v1/title': [2, 10] },
    after: { 'v1/card': [2, 3], 'v1/title': [3, 10] },
    to: onto(2, { insert: true }),
    title: 3,
    t: 3,
  },
  {
    name: 'an overwrite that brings it forward and takes its head',
    before: { 'v2/card': [0, 1], 'v1/title': [4, 8] },
    after: { 'v1/card': [2.5, 3.5], 'v1/title': [3.5, 7] },
    to: onto(3.5, { overwrite: true, ripple: true }),
    title: 3.5,
    t: 2.5,
  },
  {
    name: 'an insert that pushes it whole',
    before: { 'v2/card': [0, 1], 'v1/title': [2, 5] },
    after: { 'v1/card': [2, 3], 'v1/title': [3, 6] },
    to: onto(2, { insert: true }),
    title: 3,
    t: 3,
  },
];
const onTracks = { composition: 'main', element: 'v2/card', start: 0, fps: 30, version: 'a', tracks: true };
/** The two tracks with the title picked on its open track, its keyframes read. */
async function openLanes(before: Windows) {
  await open(1);
  opened.set({ v1: 'all' });
  keyParams.set({});
  void loadRows('main', () => true, undefined, { layer: 'v1/title' });
  await answer('timeline_rows', lanes(before, 'a'));
  await answer('element_params', titleAt(before['v1/title']![0]));
}
/** The time a value of the title typed at 6 s is written at. */
const typedAt = async () => {
  const a = keyAdapter('main', 'v1/title', 'x', () => 6);
  hand.hold(a as never, 9);
  void hand.commit(a.key);
  const sent = asked('set_param');
  // refused, so nothing of it is left for the next test
  sent.refuse(new Error('enough'));
  await turn();
  return sent.input.t;
};
for (const c of landings)
  for (const order of ['answer first', 'rows first'])
    test(`the keyframes of a clip another's landing changes are never drawn or written at a time it has not: ${c.name} (${order})`, async () => {
      await openLanes(c.before);
      holdMove(onTracks, c.to);
      void dropMove(onTracks);
      const seen = watch(() => {
        const row = rows()!.rows.flatMap((r: { clips: { element: string; start: number }[] }) => r.clips);
        return `${row.find((x: { element: string }) => x.element === 'v1/title')!.start} ${keyParams()['v1/title']!.start}`;
      });
      if (order === 'rows first') void refresh();
      else await answer('move_elements', {});
      await answer('timeline_rows', lanes(c.after, 'b'));
      // the rows wait for the values, the clip drawn where it was let go
      assert.equal(moveDraft()?.by, c.to.by);
      await answer('element_params', titleAt(c.title));
      assert.equal(moveDraft(), null);
      assert.deepEqual(seen, [`${c.before['v1/title'][0]} ${c.before['v1/title'][0]}`, `${c.after['v1/title'][0]} ${c.title}`]);
      assert.equal(await typedAt(), c.t);
      if (order === 'rows first') await answer('move_elements', {});
      loadSent();
    });

for (const c of landings)
  for (const how of ['more than two seconds late', 'refused'])
    test(`a value set before a changed clip's values are read is never written at a time it has not: ${c.name} (values ${how})`, async () => {
      await openLanes(c.before);
      const id = keyId({ element: 'v1/title', name: 'x', frame: 0 });
      const own = keyId({ element: 'v1/card', name: 'x', frame: 0 });
      keyPicked.set(new Set([id, own]));
      keyParams.set({ ...keyParams(), 'v2/card': { ...paramsAt(0), element: 'v2/card' } });
      mock.timers.enable({ apis: ['setTimeout', 'Date'] });
      try {
        holdMove(onTracks, c.to);
        void dropMove(onTracks);
        await answer('move_elements', {});
        await answer('timeline_rows', lanes(c.after, 'b'));
        const late = asked('element_params');
        if (how === 'refused') late.refuse(new Error('refused'));
        else mock.timers.tick(2000);
        await turn();
        assert.equal(rows()!.version, 'b');
        assert.equal(moveDraft(), null);
        // the moved clip's keyframes went with it, the title's are not known
        assert.deepEqual([keyParams()['v1/card']?.start, keyParams()['v1/title']], [c.after['v1/card'][0], undefined]);
        // nothing takes its picked keyframes to where they were
        assert.deepEqual([...keyPicked()], [own]);
        calls.length = 0;

        const type = () => {
          const a = keyAdapter('main', 'v1/title', 'x', () => 6);
          hand.hold(a as never, 9);
          return hand.commit(a.key);
        };
        // its values cannot be read: not written
        void type();
        await turn();
        assert.deepEqual(
          calls.map((x) => x.name),
          ['element_params'],
        );
        await refuse('element_params');
        assert.deepEqual(calls, []);
        assert.equal(keyDraft()['v1/title:x'], undefined);
        // read first, then written at the time they give
        void type();
        await turn();
        await answer('element_params', titleAt(c.title));
        const sent = asked('set_param');
        assert.equal(sent.input.t, c.t);
        sent.refuse(new Error('enough'));
        await turn();

        // the values come late, or with the next read
        if (how === 'refused') {
          void refresh();
          await answer('timeline_rows', lanes(c.after, 'c'));
          await answer('element_params', titleAt(c.title));
        } else {
          late.answer(titleAt(c.title));
          await turn();
        }
        assert.equal(keyParams()['v1/title']?.start, c.title);
        assert.equal(await typedAt(), c.t);
      } finally {
        mock.timers.reset();
        keyPicked.set(new Set());
        loadSent();
      }
    });

test('a landing shown without its values leaves none read before it, and asks again for what the open rows lack', async () => {
  const c = landings[1]!;
  await openLanes(c.before);
  holdMove(onTracks, c.to);
  void dropMove(onTracks);
  await answer('move_elements', {});
  await answer('timeline_rows', lanes(c.after, 'b'));
  const title = asked('element_params');
  // another element's values, read meanwhile, before the rows they belong with
  opened.set({ v1: 'all', v2: 'all' });
  keyParams.set({ ...keyParams(), 'v1/other': { ...paramsAt(1), element: 'v1/other' } });
  title.refuse(new Error('refused'));
  await turn();
  assert.equal(keyParams()['v1/other'], undefined);
  // what the open rows show and lack is asked for again
  await answer('element_params', titleAt(c.title));
  assert.equal(keyParams()['v1/title']?.start, c.title);
  assert.equal(await typedAt(), c.t);
  loadSent();
});

test('a value set while a move that may change its clip is not answered yet waits for it, then for the times it left', async () => {
  const c = landings[2]!;
  await openLanes(c.before);
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    holdMove(onTracks, c.to);
    void dropMove(onTracks);
    // read before the server has made the move, and shown without the values
    void refresh();
    await answer('timeline_rows', lanes(c.before, 'a'));
    mock.timers.tick(2000);
    await turn();
    calls.splice(
      calls.findIndex((x) => x.name === 'element_params'),
      1,
    );
    assert.equal(keyParams()['v1/title'], undefined);
    const a = keyAdapter('main', 'v1/title', 'x', () => 6);
    hand.hold(a as never, 9);
    void hand.commit(a.key);
    await turn();
    assert.deepEqual(
      calls.map((x) => x.name),
      ['move_elements'],
    );
    await answer('move_elements', {});
    await answer('timeline_rows', lanes(c.after, 'b'));
    await answer('element_params', titleAt(c.title));
    await turn();
    const sent = asked('set_param');
    assert.equal(sent.input.t, c.t);
    sent.refuse(new Error('enough'));
    await turn();
  } finally {
    mock.timers.reset();
    loadSent();
  }
});

for (const how of ['read with the rows', 'refused, then read'])
  test(`a curve under the lanes keeps its clip's keyframes though another clip is picked (${how})`, async () => {
    const c = landings[2]!;
    await openLanes(c.before);
    laneCurves.set([
      { element: 'v1/title', name: 'x' },
      { element: 'v1/deleted', name: 'x' },
    ]);
    try {
      // another clip is picked, whose track is not open
      loadPicked({ layer: 'v2/card' });
      holdMove(onTracks, c.to);
      void dropMove(onTracks);
      await answer('move_elements', {});
      await answer('timeline_rows', lanes(c.after, 'b'));
      // only what is still there is asked for
      assert.deepEqual(
        calls.map((x) => x.input.element),
        ['v1/title'],
      );
      if (how === 'refused, then read') {
        await refuse('element_params');
        assert.equal(keyParams()['v1/title'], undefined);
      }
      await answer('element_params', titleAt(c.title));
      assert.equal(moveDraft(), null);
      assert.equal(keyParams()['v1/title']?.start, c.title);
    } finally {
      laneCurves.set([]);
      loadSent();
    }
  });

test('a value that waited for a move is not written once the window is on another project', async () => {
  for (const left of ['before the move ends', 'before the values are read']) {
    await openLanes(landings[2]!.before);
    keyParams.set({});
    const moved = movesClips(['v2/card'], true);
    const a = keyAdapter('main', 'v1/title', 'x', () => 6);
    hand.hold(a as never, 9);
    void hand.commit(a.key);
    if (left === 'before the move ends') switchProject();
    moved();
    await turn();
    if (left === 'before the values are read') {
      switchProject();
      await answer('element_params', titleAt(3));
    }
    assert.deepEqual(
      calls.map((x) => x.name),
      [],
      left,
    );
    loadSent();
  }
});

test('a curve let go once its keyframes are gone is given up, not written', () => {
  calls.length = 0;
  const c = { p: paramsAt(0), x: paramsAt(0).params[0], key: 'card#x' };
  const drag = (known: boolean) => {
    const g = holdCurve(
      c,
      null,
      () => ({ at: () => 0 }),
      () => {},
      () => {},
    );
    g.move({ ts: [0], ease: [0, 0, 1, 1] });
    void letGoCurve(g, known);
  };
  drag(true);
  assert.deepEqual(asked('set_param').input, { name: 'x', ts: [0] });
  drag(false);
  assert.deepEqual(calls, []);
});

test('a value of a keyframe that is no longer there is not written', async () => {
  await open(0);
  const a = keyAdapter('main', 'card', 'x', () => undefined);
  hand.hold(a as never, 9);
  void hand.commit(a.key);
  await turn();
  assert.deepEqual(calls, []);
  assert.deepEqual(keyDraft(), {});
  loadSent();
});

test('a landing whose values cannot be read shows its rows all the same', async () => {
  const c = landings[1]!;
  await openLanes(c.before);
  holdMove(onTracks, c.to);
  void dropMove(onTracks);
  await answer('move_elements', {});
  await answer('timeline_rows', lanes(c.after, 'b'));
  await refuse('element_params');
  assert.equal(moveDraft(), null);
  assert.equal(rows()!.version, 'b');
  loadSent();
});

test('a landing waits for its values only so long, whether they never come or newer reads keep coming, and takes them late', async () => {
  const c = landings[1]!;
  await openLanes(c.before);
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    holdMove(onTracks, c.to);
    void dropMove(onTracks);
    await answer('move_elements', {});
    await answer('timeline_rows', lanes(c.after, 'b'));
    for (let i = 0; i < 3; i++) {
      mock.timers.tick(500);
      void refresh();
      await answer('timeline_rows', lanes(c.after, 'b' + i));
      assert.equal(moveDraft()?.by, 2);
    }
    mock.timers.tick(500);
    await turn();
    assert.equal(moveDraft(), null);
    assert.equal(rows()!.version, 'b2');
    // the last read's values, after all
    calls.splice(0, calls.length - 1);
    await answer('element_params', titleAt(3));
    assert.equal(await typedAt(), 3);
  } finally {
    mock.timers.reset();
    loadSent();
  }
});
