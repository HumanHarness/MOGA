// The comment the onboarding's demo sends does not stay in the person's film, however the guide goes on
// (studio/features/demo-comment.ts).
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { test } from 'node:test';
import { followDemo } from '../studio/features/demo-comment.ts';

/** A demo's comment whose save lands, or fails, when told to. */
function sent(takeBack: (id: string) => Promise<unknown> = async () => {}) {
  let resolve!: (id: string | undefined) => void;
  let reject!: (e: unknown) => void;
  const saving = new Promise<string | undefined>((ok, no) => ([resolve, reject] = [ok, no]));
  const taken: string[] = [];
  const told: unknown[] = [];
  const demo = followDemo(
    saving,
    (id) => (taken.push(id), takeBack(id)),
    (e) => told.push(e),
  );
  return { save: { resolve, reject }, taken, told, demo };
}

test('it stays while it is shown, and is taken back once it has been seen', async () => {
  const { save, taken, demo } = sent();
  save.resolve('n1');
  await turn();
  assert.ok(demo.saved && !demo.gone);
  assert.deepEqual(taken, []);
  demo.seen();
  demo.seen();
  await turn();
  assert.ok(demo.gone);
  assert.deepEqual(taken, ['n1']);
});

test('the guide left before the save lands: it is taken back when it does', async () => {
  const { save, taken, demo } = sent();
  demo.seen();
  await turn();
  assert.deepEqual(taken, []);
  save.resolve('n1');
  await turn();
  assert.deepEqual(taken, ['n1']);
});

test('a comment that cannot be taken back is tried once and said once', async () => {
  const { save, taken, told, demo } = sent(() => Promise.reject(new Error('offline')));
  save.resolve('n1');
  for (let i = 0; i < 3; i++) {
    demo.seen();
    await turn();
  }
  assert.ok(demo.gone);
  assert.deepEqual(taken, ['n1']);
  assert.equal(told.length, 1);
});

test('nothing kept, nothing taken back', async () => {
  const none = sent();
  none.save.resolve(undefined);
  none.demo.seen();
  const lost = sent();
  lost.save.reject(new Error('full'));
  await turn();
  assert.ok(none.demo.gone && lost.demo.gone);
  assert.deepEqual([...none.taken, ...lost.taken], []);
  assert.equal(lost.told.length, 1);
});
