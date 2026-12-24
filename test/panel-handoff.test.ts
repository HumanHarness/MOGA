// What a panel shows as a held edit hands over to what was written: at no moment the old value, nor the edit drawn over
// rows that have it already.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { handDraft } from '../studio/features/hand-draft.ts';
import { latestRead } from '../studio/features/latest-read.ts';
import { eventQueue } from '../studio/features/panel-events.ts';
import { answeredDraft } from '../studio/features/param-draft.ts';
import { sharedNow, type Shared } from '../studio/features/tsx-layers.ts';
import {
  addLayers,
  aheadOf,
  answer,
  asked,
  calls,
  cancelMove,
  clipPress,
  drafts,
  dropMove,
  dropPicked,
  hand,
  holdLayers,
  holdMove,
  holdPicked,
  keyAdapter,
  keyDraft,
  keyId,
  keyParams,
  keyPicked,
  keyShift,
  keys,
  pressKey,
  load,
  layersDrafts,
  loadSent,
  moveDraft,
  movesClips,
  near,
  onPaint,
  paintNow,
  open,
  paramsAt,
  putToken,
  refresh,
  refuse,
  rows,
  rowsAt,
  tokenList,
  told,
  tsxWritten,
  unmounts,
  valuesMoving,
  watch,
} from './panel-rig.ts';

const clipAt = () => near(rows()!.rows[0]!.clips[0]!.start + (moveDraft()?.by ?? 0));
const drag = { composition: 'main', element: 'card', start: 1, fps: 30, version: 'v1', tracks: false };

test('a clip let go stays where it was dropped, its keyframes with it, as the rows read the move back', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const clip = watch(() => `${clipAt()} ${near(keyParams().card!.start + (moveDraft()?.by ?? 0))}`);
  const done = dropMove(drag);
  await answer('move_elements', {});
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  loadSent();
  await done;
  assert.deepEqual(clip, ['3 3']);
  assert.equal(moveDraft(), null);
});

test('a read of the rows overtaken by another does not let the clip go back before the newer one is in', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const clip = watch(clipAt);
  const done = dropMove(drag);
  await answer('move_elements', {});
  // the change heard from the server reads them again while the drop's own read is on its way
  void refresh();
  loadSent();
  await answer('timeline_rows', rowsAt(3));
  await turn();
  assert.notEqual(moveDraft(), null);
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  await done;
  assert.deepEqual(clip, [3]);
});

/** Where the clip and its keyframes are drawn. */
const clipAndKeys = () => `${clipAt()} ${near(keyParams().card!.start + (moveDraft()?.by ?? 0))}`;

test('rows that have the move before its write is answered show it once, with its keyframes', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const seen = watch(clipAndKeys);
  const done = dropMove(drag);
  // another's change is heard first: these rows do not have the move, so it stays drawn over them
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'other' });
  await answer('element_params', paramsAt(1));
  assert.notEqual(moveDraft(), null);
  // then the move itself, heard before its answer
  void refresh();
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  assert.equal(moveDraft(), null);
  await answer('move_elements', {});
  loadSent();
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  await done;
  assert.deepEqual(seen, ['3 3']);
});

// the panel says more of a move than how far: put back, it still does (timeline-panel.tsx)
const stay = { by: 0, track: null, dy: 0, insert: false, overwrite: true, ripple: false };
for (const ok of [true, false])
  test(`a clip taken again and put back ends its first move's drawing when that write is ${ok ? 'answered' : 'refused'}`, async () => {
    await open(1);
    holdMove(drag, { by: 2, track: null, dy: 0 });
    void dropMove(drag);
    holdMove(drag, { by: 1, track: null, dy: 0 });
    holdMove(drag, stay);
    void dropMove(drag);
    // put back writes nothing: the first move is still on its way
    assert.equal(clipAndKeys(), '3 3');
    if (ok) {
      await answer('move_elements', {});
      await answer('timeline_rows', rowsAt(3));
    } else await refuse('move_elements');
    loadSent();
    await turn();
    assert.equal(moveDraft(), null);
    assert.equal(clipAndKeys(), ok ? '3 3' : '1 1');
  });

/** The card with no duration written, as a shape just drawn is: its row runs to the film's end wherever it starts. */
const openEnded = (start: number) => {
  const r = rowsAt(start);
  r.rows[0]!.clips[0]!.end = r.duration;
  return r;
};
for (const order of ['answer first', 'rows first', 'values refused'])
  test(`a clip with no duration keeps its keyframes with it as its move lands (${order})`, async () => {
    await open(1);
    rows.set(openEnded(1));
    holdMove(drag, { by: 2, track: null, dy: 0, insert: false, overwrite: false, ripple: false });
    const seen = watch(clipAndKeys);
    const done = dropMove(drag);
    if (order === 'rows first') {
      void refresh();
      await answer('timeline_rows', openEnded(3));
    }
    await answer('move_elements', {});
    await answer('timeline_rows', openEnded(3));
    // a number typed before the values are read goes on the keyframe under the playhead
    const a = keyAdapter('main', 'card', 'x', () => 4);
    hand.hold(a as never, 9);
    void hand.commit(a.key);
    assert.equal(asked('set_param').input.t, 1);
    if (order === 'values refused') await refuse('element_params');
    assert.deepEqual(seen, ['3 3']);
    while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(3));
    loadSent();
    await done;
    assert.deepEqual(seen, ['3 3']);
  });

test('what a moved group holds takes its keyframes along, though it has no duration; what another trims does not', async () => {
  await open(1);
  const group = (at: number, version: string) => ({
    ...rowsAt(1),
    version,
    rows: ['box', 'box/in', 'box/in/deep', 'far'].map((id) => ({
      id,
      layer: id === 'far' ? {} : { group: id.split('/').slice(0, -1).join('/') || undefined },
      clips: [{ element: id, start: at, end: 10 }],
    })),
  });
  rows.set(group(1, 'v1'));
  keyParams.set(Object.fromEntries(['box', 'box/in', 'box/in/deep', 'far'].map((id) => [id, paramsAt(1)])));
  holdMove({ ...drag, element: 'box' }, { by: 2, track: null, dy: 0 });
  void dropMove({ ...drag, element: 'box' });
  void refresh();
  await answer('timeline_rows', group(3, 'v3'));
  assert.deepEqual(
    ['box', 'box/in', 'box/in/deep', 'far'].map((id) => keyParams()[id]!.start),
    [3, 3, 3, 1],
  );
  await refuse('move_elements');
  // the move is over: what others do with an open end again leaves the keyframes on the clock
  void refresh();
  await answer('timeline_rows', group(4, 'v4'));
  assert.equal(keyParams().box!.start, 3);
});

test('a clip put on another track shows its keyframes there at once', async () => {
  await open(1);
  const tracks = (on: string, start: number) => ({
    ...rowsAt(1),
    layout: 'tracks',
    version: on + start,
    rows: ['v2', 'v1'].map((id) => ({
      id,
      clips: id === on ? [{ element: `${id}/card`, start, end: start + 1, nodes: [{ id: `${id}/card/in`, tag: 'Rect', keyed: true }] }] : [],
    })),
  });
  rows.set(tracks('v1', 1));
  // it was on that track before, somewhere else
  keyParams.set({ 'v1/card': paramsAt(1), 'v1/card/in': paramsAt(1), 'v2/card': paramsAt(7) });
  const d = { ...drag, element: 'v1/card', tracks: true };
  holdMove(d, { by: 2, track: 'v2', dy: -24, insert: false, overwrite: false, ripple: false });
  void dropMove(d);
  await answer('move_elements', {});
  loadSent();
  await answer('timeline_rows', tracks('v2', 3));
  assert.equal(moveDraft(), null);
  assert.deepEqual([keyParams()['v2/card']?.start, keyParams()['v2/card/in']?.start], [3, 3]);
});

const other = (id: string) => ({ id, layer: {}, clips: [{ element: id, start: 0, end: 5 }] });
test('a row added above by another leaves a released clip where it was dropped', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  void dropMove(drag);
  const at = () => near(rows()!.rows.find((r: { id: string }) => r.id === 'card').clips[0].start + (moveDraft()?.by ?? 0));
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'other', rows: [other('new'), ...rowsAt(1).rows] });
  assert.equal(at(), 3);
  await answer('move_elements', {});
  loadSent();
  await answer('timeline_rows', { ...rowsAt(3), rows: [other('new'), ...rowsAt(3).rows] });
  assert.equal(at(), 3);
  assert.equal(moveDraft(), null);
});

test('a layer put in another row ends with rows that have it past that row, not with one added above', async () => {
  await open(1);
  const card = rowsAt(1).rows[0]!;
  rows.set({ ...rowsAt(1), rows: [card, other('low')] });
  holdMove(drag, { by: 0, track: 'low', dy: 24 });
  void dropMove(drag);
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'other', rows: [other('new'), card, other('low')] });
  assert.equal(moveDraft()?.dy, 24);
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'moved', rows: [other('new'), other('low'), card] });
  assert.equal(moveDraft(), null);
  await answer('move_elements', {});
  loadSent();
  await answer('timeline_rows', { ...rowsAt(1), version: 'moved', rows: [other('new'), other('low'), card] });
});

test("another's moves show as they are read, keyframes with them, however often and whatever becomes of the values", async () => {
  await open(1);
  for (let start = 2; start <= 6; start++) {
    void refresh();
    await answer('timeline_rows', rowsAt(start));
    assert.equal(clipAndKeys(), `${start} ${start}`);
    // the values are asked for each time: one read fails, the others are never answered
    if (start === 3) await refuse('element_params');
    assert.equal(clipAndKeys(), `${start} ${start}`);
  }
});

test("a move of one's own lands though its keyframes' values are never answered, with others' changes coming in", async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const seen = watch(clipAndKeys);
  const done = dropMove(drag);
  await answer('move_elements', {});
  await answer('timeline_rows', rowsAt(3));
  for (let i = 0; i < 5; i++) {
    void refresh();
    await answer('timeline_rows', rowsAt(3));
    assert.equal(moveDraft(), null);
  }
  loadSent();
  void done;
  assert.deepEqual(seen, ['3 3']);
});

test('keyframes read ahead of their rows, or of a clip whose rows start elsewhere, are not moved twice', async () => {
  await open(1);
  keyParams.set({ card: paramsAt(3) });
  void refresh();
  await answer('timeline_rows', rowsAt(3));
  assert.equal(keyParams().card!.start, 3);
  // a group with no time of its own: its row starts with what it holds, its values at 0
  await open(1);
  keyParams.set({ card: paramsAt(0) });
  void refresh();
  await answer('timeline_rows', { ...rowsAt(1), version: 'other' });
  assert.equal(rows()!.version, 'other');
  assert.equal(keyParams().card!.start, 0);
});

test('a head trimmed by another leaves the keyframes where they are on the clock', async () => {
  await open(1);
  void refresh();
  const trimmed = rowsAt(1.5);
  trimmed.rows[0]!.clips[0]!.end = 2;
  await answer('timeline_rows', trimmed);
  assert.equal(keyParams().card!.start, 1);
});

for (const answered of [false, true])
  test(`a clip taken again and let go with Escape is drawn moved once (${answered ? 'write answered, rows not read' : 'rows read, write not answered'})`, async () => {
    await open(1);
    holdMove(drag, { by: 2, track: null, dy: 0 });
    void dropMove(drag);
    if (answered) await answer('move_elements', {});
    else {
      void refresh();
      await answer('timeline_rows', rowsAt(3));
    }
    holdMove(drag, { by: 1, track: null, dy: 0 });
    cancelMove(drag);
    assert.equal(clipAndKeys(), '3 3');
    if (!answered) await answer('move_elements', {});
    loadSent();
    await turn();
    // each of the two settles with a read of its own
    while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(3));
    assert.equal(clipAndKeys(), '3 3');
    assert.equal(moveDraft(), null);
  });

test('a written move undone before the rows are read again ends with them, though they have the clip where it was', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const seen = watch(clipAndKeys);
  const done = dropMove(drag);
  await answer('move_elements', {});
  await answer('timeline_rows', { ...rowsAt(1), version: 'undone' });
  await answer('element_params', paramsAt(1));
  assert.deepEqual(seen, ['3 3', '1 1']);
  loadSent();
  await done;
});

test('a clip taken again as its last move lands keeps the new drag, though it is as far', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const done = dropMove(drag);
  await answer('move_elements', {});
  const again = { ...drag, version: 'v3' };
  holdMove(again, { by: 2, track: null, dy: 0 });
  const held = watch(() => moveDraft()?.by ?? 0);
  loadSent();
  await answer('timeline_rows', rowsAt(3));
  await answer('element_params', paramsAt(3));
  await done;
  // the first move is in the rows, the second still under the hand
  assert.equal(rows()!.rows[0]!.clips[0]!.start, 3);
  assert.deepEqual(held, [2]);
  cancelMove(again);
  loadSent();
  await turn();
  assert.equal(clipAndKeys(), '3 3');
});

test('keyframes let go stay where they were dropped, picked, until the values with them are read', async () => {
  await open(0, 1);
  const picked = new Set([keyId({ element: 'card', name: 'x', frame: 30 })]);
  keyPicked.set(picked);
  const d = { composition: 'main', picked, fps: 30, version: 'v0' };
  holdPicked(d, 15);
  const shown = () => {
    const t = keyParams().card!.params[0]!.stops![0]!.t;
    const on = keyPicked().has(keyId({ element: 'card', name: 'x', frame: Math.round(t * 30) }));
    return `${near(on ? t + keyShift() / 30 : t)} ${on}`;
  };
  const seen = watch(shown);
  const done = dropPicked(d);
  await answer('move_keyframes', {});
  await answer('timeline_rows', rowsAt(0));
  await answer('element_params', paramsAt(0, 1.5));
  loadSent();
  await done;
  assert.deepEqual(seen, ['1.5 true']);
  assert.equal(keyShift(), 0);
});

test("a keyframe row's number stays as it was set until the row has read it back, though the stage loads first", async () => {
  await open(0, 0, 1);
  const a = keyAdapter('main', 'card', 'x', () => 0);
  hand.hold(a as never, 9);
  const seen = watch(() => keyDraft()['card:x'] ?? keyParams().card!.params[0]!.value);
  const done = hand.commit(a.key);
  await answer('set_param', {});
  loadSent();
  await turn();
  await answer('timeline_rows', rowsAt(0));
  await answer('element_params', paramsAt(0, 0, 9));
  await done;
  assert.deepEqual(seen, [9]);
  assert.deepEqual(keyDraft(), {});
});

test("a value set on a clip while another's move that trims it is on its way is written at the moment shown, from where the move put it (#2434)", async () => {
  await open(1, 0, 1);
  // a ripple move of another clip, let go: it may move or trim this one, and its rows do not have it yet
  const landed = movesClips(['title'], true);
  const a = keyAdapter('main', 'card', 'x', () => 3);
  hand.hold(a as never, 9);
  const done = hand.commit(a.key);
  await turn();
  assert.equal(
    calls.some((c) => c.name === 'set_param'),
    false,
  );
  // it landed: the card now starts a second later
  const read = refresh();
  await answer('timeline_rows', rowsAt(2));
  await answer('element_params', paramsAt(2));
  await read;
  landed();
  await turn();
  const sent = asked('set_param');
  assert.equal(sent.input.t, 1);
  sent.answer({});
  await turn();
  loadSent();
  await turn();
  while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(2));
  while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(2, 1, 9));
  await done;
  loadSent();
});

test('a value set while a move is on its way and set again once rows that have the move are shown ends as the second (#2434)', async () => {
  await open(1, 0, 1);
  // a ripple move of another clip, let go: its rows have it once they put the card a second later
  const landed = movesClips(['title'], true, undefined, () => rows()?.rows[0]?.clips[0]?.start === 2);
  const type = (v: number) => {
    const a = keyAdapter('main', 'card', 'x', () => 3);
    hand.hold(a as never, v);
    return hand.commit(a.key);
  };
  const first = type(9);
  await turn();
  // rows that have the move come before its write is answered
  const read = refresh();
  await answer('timeline_rows', rowsAt(2));
  await answer('element_params', paramsAt(2));
  await read;
  await turn();
  const second = type(7);
  await turn();
  landed();
  await turn();
  const sets = calls.filter((c) => c.name === 'set_param');
  // both at the moment shown, from where the move put the card, the one set last written last
  assert.deepEqual(
    sets.map((c) => [c.input.value, c.input.t]),
    [
      [9, 1],
      [7, 1],
    ],
  );
  for (const c of sets) c.answer({});
  await turn();
  loadSent();
  await turn();
  while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(2));
  while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(2, 1, 7));
  await Promise.all([first, second]);
  loadSent();
});

test('a value waiting for a move waits too for one let go meanwhile, which may change its clip again (#2434)', async () => {
  await open(1, 0, 1);
  const first = movesClips(['title'], true);
  const a = keyAdapter('main', 'card', 'x', () => 3);
  hand.hold(a as never, 9);
  const done = hand.commit(a.key);
  await turn();
  // another ripple move let go before the first landed
  const second = movesClips(['other'], true);
  first();
  await turn();
  assert.equal(
    calls.some((c) => c.name === 'set_param'),
    false,
  );
  // the second landed: the card now starts a second later
  const read = refresh();
  await answer('timeline_rows', rowsAt(2));
  await answer('element_params', paramsAt(2));
  await read;
  second();
  await turn();
  const sent = asked('set_param');
  assert.equal(sent.input.t, 1);
  sent.answer({});
  await turn();
  loadSent();
  await turn();
  while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(2));
  while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(2, 1, 9));
  await done;
  loadSent();
});

test('a move whose rows were shown stays shown though rows read after it put the clip back, and a value set then goes out at once (#2434)', async () => {
  await open(1, 0, 1);
  const landed = movesClips(['title'], true, undefined, () => rows()?.rows[0]?.clips[0]?.start === 2);
  // rows that have the move, then rows that put the card back (an edit after it), before its write is answered
  for (const at of [2, 1]) {
    const read = refresh();
    await answer('timeline_rows', rowsAt(at));
    await answer('element_params', paramsAt(at));
    await read;
  }
  // as shown as it was: a value set now is worked out from the keyframes shown, never waits on the move again
  assert.equal(valuesMoving(), false);
  const a = keyAdapter('main', 'card', 'x', () => 3);
  hand.hold(a as never, 9);
  const done = hand.commit(a.key);
  const sent = asked('set_param');
  assert.equal(sent.input.t, 2);
  sent.answer({});
  landed();
  await turn();
  loadSent();
  await turn();
  while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(1));
  while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(1, 2, 9));
  await done;
  loadSent();
});

test('an amount dragged onto several layers is not added again once the file has it', async () => {
  let s: Shared = { attr: 'x', values: ['a', 'b'].map((layer) => ({ layer, n: 100 })), same: true };
  holdLayers(() => s, 20);
  const seen = watch(() => sharedNow(s, layersDrafts().x));
  const done = addLayers(() => s, 20);
  // the write's answer brings the tree, and the stage loads it after
  s = { ...s, values: s.values.map((v) => ({ ...v, n: 120 })) };
  paintNow();
  tsxWritten(true);
  await turn();
  loadSent();
  await done;
  assert.deepEqual(seen, [120]);
  assert.deepEqual(layersDrafts(), {});
});

test('a token let go keeps its value until the list has read it back', async () => {
  onPaint(() => {});
  calls.length = 0;
  const token = (value: number) => ({ ref: '{gap}', value, type: 'number' });
  tokenList();
  await answer('list_tokens', [token(4)]);
  const t = tokenList()![0]!;
  const seen = watch(() => drafts()['{gap}']?.value ?? tokenList()![0]!.value);
  const done = putToken(t, { value: 8 });
  await answer('put_token', {});
  loadSent();
  await turn();
  await answer('list_tokens', [token(8)]);
  await done;
  assert.deepEqual(seen, [4, 8]);
});

test('the answer to a change that set no value leaves what is held on it since', () => {
  const held = { x: 7, y: 1 };
  assert.equal(answeredDraft(held, 'x', undefined), held);
  assert.equal(answeredDraft(held, 'x', 5), held);
  assert.deepEqual(answeredDraft(held, 'x', 7), { y: 1 });
});

test("an extension's slider stays where it was let go until the panel has answered it", async () => {
  let at: number | null = null;
  let value = 0;
  const answers: (() => void)[] = [];
  const q = eventQueue((e) => new Promise<void>((done) => answers.push(() => ((value = e.kind === 'input' ? e.value! : value), done()))));
  const slider = handDraft<number>((v) => (at = v));
  const slide = (v: number) => void q.push({ kind: 'input', control: 's', first: slider.move(v), value: v, ms: v });
  slide(1);
  await turn();
  slide(5);
  slide(9);
  slider.release(q.push({ kind: 'end', control: 's' }));
  for (let sent = 0; sent < 3; sent++) {
    assert.equal(at ?? value, 9);
    answers.shift()!();
    await turn();
  }
  assert.deepEqual([at, value], [null, 9]);
  // held again before the answer: the newer hold keeps its place
  slide(2);
  slider.release(q.push({ kind: 'end', control: 's' }));
  slide(3);
  await turn();
  answers.shift()!();
  await turn();
  answers.shift()!();
  await turn();
  assert.equal(at, 3);
  q.stop();
});

test('a read overtaken by another is done when the newest is', async () => {
  const order = latestRead();
  const ends: (() => void)[] = [];
  const read = () => order.read(() => new Promise<void>((done) => ends.push(done)));
  let done = false;
  void read().then(() => (done = true));
  const second = read();
  ends[0]!();
  await turn();
  assert.equal(done, false);
  ends[1]!();
  await second;
  await turn();
  assert.equal(done, true);
});

for (const how of ['lane drawn anew', 'only pressed', 'panel closed'])
  test(`a clip taken again is told of only when a new lane ends its second drag (${how})`, async () => {
    await open(1);
    told.length = unmounts.length = 0;
    holdMove(drag, { by: 2, track: null, dy: 0 });
    const done = dropMove(drag);
    const press = clipPress({
      grant() {},
      move: (by: number) => holdMove(drag, { by, track: null, dy: 0 }),
      release: () => void dropMove(drag),
      terminate: () => cancelMove(drag),
    } as never);
    press.grant(undefined as never);
    if (how !== 'only pressed') press.move(1 as never);
    if (how === 'panel closed') for (const gone of unmounts.splice(0)) gone();
    await answer('move_elements', {});
    await answer('timeline_rows', rowsAt(3));
    // the first move, taken up again as its second drag was given up, reads the rows too
    if (how === 'panel closed') await answer('timeline_rows', rowsAt(3));
    await answer('element_params', paramsAt(3));
    // the row changed, so the lane the hand is on is taken away
    for (const gone of unmounts.splice(0)) gone();
    press.release();
    loadSent();
    await done;
    await turn();
    assert.deepEqual(told, how === 'lane drawn anew' ? ['error.timeline_changed'] : []);
    assert.equal(calls.filter((c) => c.name === 'move_elements').length, 0);
    assert.equal(clipAt(), 3);
  });

for (const first of ['written', 'refused'] as const)
  test(`a clip taken again before the rows have its first move goes on from there, written after it and naming it as its own (first ${first}, #2457)`, async () => {
    await open(1);
    holdMove(drag, { by: 2, track: null, dy: 0 });
    const done = dropMove(drag);
    // pressed again at once: the rows still have it at 1 s, it was let go at 3 s
    const again = { ...drag, ahead: aheadOf('card') };
    assert.equal(again.ahead?.to.by, 2);
    holdMove(again, { by: 3, track: null, dy: 0 });
    const second = dropMove(again);
    await turn();
    // sent only once the first one was answered
    assert.equal(calls.filter((c) => c.name === 'move_elements').length, 1);
    if (first === 'written') await answer('move_elements', { version: 'v3' });
    else await refuse('move_elements');
    await turn();
    const sent = asked('move_elements');
    // as far from where the first one put it, against the rows' version with the first one named as the window's own;
    // the first refused, from where the rows have it
    assert.deepEqual({ by: sent.input.by, base: sent.input.base }, { by: first === 'written' ? 30 : 90, base: 'v1' });
    assert.deepEqual(sent.input.own, first === 'written' ? ['v3'] : undefined);
    sent.answer({ version: 'v4' });
    await turn();
    loadSent();
    while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(4));
    while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(4));
    await Promise.all([done, second]);
    loadSent();
    assert.equal(aheadOf('card'), undefined);
  });

const { holdEdge, dropEdge } = await load('held-timing');
for (const before of ['a head trim of it', 'a move of another clip'] as const)
  test(`a clip moved right after ${before} the rows do not have yet names no edit as its own, so it is refused rather than moved from elsewhere (#2457)`, async () => {
    await open(1);
    const edit =
      before === 'a head trim of it'
        ? (holdEdge({ composition: 'main', element: 'card', edge: 'head', at: 1, fps: 30, version: 'v1' }, 1.5),
          dropEdge({ composition: 'main', element: 'card', edge: 'head', at: 1, fps: 30, version: 'v1' }))
        : (holdMove({ ...drag, element: 'title' }, { by: 1, track: null, dy: 0 }), dropMove({ ...drag, element: 'title' }));
    await answer(before === 'a head trim of it' ? 'trim_elements' : 'move_elements', { version: 'v2' });
    // pressed before the rows have that edit: a move by an amount from where they have it
    holdMove(drag, { by: 2, track: null, dy: 0 });
    const done = dropMove(drag);
    await turn();
    const sent = asked('move_elements');
    assert.deepEqual({ base: sent.input.base, own: sent.input.own }, { base: 'v1', own: undefined });
    sent.refuse(new Error('refused'));
    await turn();
    loadSent();
    while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(1));
    while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(1));
    await Promise.all([edit, done]);
    loadSent();
  });

test('a head trimmed by its lower half (ripple) goes from the edge held straight to the rows that have it, never drawn cut at both ends (#2459)', async () => {
  const { edgeDraft } = await load('held-timing');
  await open(1);
  const edge = { composition: 'main', element: 'card', edge: 'head', at: 1, fps: 30, version: 'v1', ripple: true } as const;
  // drawn as the lane does: the held head over the rows' clip
  const drawn = watch(() => {
    const c = rows()!.rows[0]!.clips[0]!;
    const d = edgeDraft();
    return `${d?.element === 'card' && d.edge === 'head' ? d.at : c.start}-${c.end}`;
  });
  holdEdge(edge, 1.5);
  paintNow();
  const done = dropEdge(edge);
  await answer('trim_elements', { version: 'v2' });
  // a ripple trim of the head keeps the start where it was and brings the end in
  const trimmed = { ...rowsAt(1), version: 'v2', rows: [{ id: 'card', layer: {}, clips: [{ element: 'card', start: 1, end: 1.5 }] }] };
  loadSent();
  while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', trimmed);
  while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(1));
  await done;
  paintNow();
  loadSent();
  assert.deepEqual(drawn, ['1-2', '1.5-2', '1-1.5']);
});

test('a third move of a clip whose second was refused names neither as its own (#2457)', async () => {
  await open(1);
  holdMove(drag, { by: 2, track: null, dy: 0 });
  const first = dropMove(drag);
  const again = { ...drag, ahead: aheadOf('card') };
  holdMove(again, { by: 3, track: null, dy: 0 });
  const second = dropMove(again);
  await answer('move_elements', { version: 'v3' });
  await refuse('move_elements');
  await turn();
  // pressed again before the rows have the first: no move it goes on from
  const third = { ...drag, ahead: aheadOf('card') };
  assert.equal(third.ahead, undefined);
  holdMove(third, { by: 1, track: null, dy: 0 });
  const last = dropMove(third);
  await turn();
  const sent = asked('move_elements');
  assert.deepEqual({ by: sent.input.by, own: sent.input.own }, { by: 30, own: undefined });
  sent.refuse(new Error('refused'));
  await turn();
  loadSent();
  while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(3));
  while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(3));
  await Promise.all([first, second, last]);
  loadSent();
});

test('Escape while a clip is dragged puts it back, writes nothing, and the release after it is ignored (#2451)', async () => {
  await open(1);
  let dropped = 0;
  const press = clipPress({
    grant() {},
    move: (by: number) => holdMove(drag, { by, track: null, dy: 0 }),
    release: () => void (dropped++, dropMove(drag)),
    terminate: () => cancelMove(drag),
  } as never);
  press.grant(undefined as never);
  press.move(2 as never);
  assert.equal(clipAt(), 3);
  pressKey('escape');
  assert.equal(clipAt(), 1);
  press.move(3 as never);
  press.release();
  await turn();
  assert.equal(dropped, 0);
  assert.equal(calls.filter((c) => c.name === 'move_elements').length, 0);
  assert.equal(clipAt(), 1);
  // the next drag works, and Escape is not held for it once let go
  press.grant(undefined as never);
  press.move(1 as never);
  press.release();
  await answer('move_elements', {});
  assert.equal(keys.has('escape'), false);
  loadSent();
  while (calls.some((c) => c.name === 'timeline_rows')) await answer('timeline_rows', rowsAt(2));
  while (calls.some((c) => c.name === 'element_params')) await answer('element_params', paramsAt(2));
  loadSent();
});
