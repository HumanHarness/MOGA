import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holder, type Adapter } from '../studio/features/held-value.ts';
import { timelinePresses } from '../studio/features/timeline-press.ts';

for (const order of ['old first', 'new first'] as const)
  test(`a closing timeline cannot release or cancel its replacement's drag on the same clip (${order})`, async () => {
    const presses = timelinePresses();
    const h = holder();
    const written: number[] = [];
    const a: Adapter = {
      key: 'move:v1/shot-b',
      frame: 'tuned',
      doc: () => 0,
      draw() {},
      write: async (v) => {
        written.push(Number(v));
        return true;
      },
      settle: async (sent) => void (await sent),
      drop() {},
      undraw() {},
    };
    const pane = () =>
      presses({
        grant() {},
        move: (by: number) => h.hold(a, by),
        release: () => void h.commit(a.key),
        terminate: () => h.cancel(a.key),
      });
    const old = pane();
    old.grant();
    old.move(-30);
    if (order === 'old first') old.dispose();
    const next = pane();
    next.grant();
    next.move(90);
    old.dispose();
    old.move(12);
    old.release();
    old.terminate();
    assert.deepEqual(written, []);
    assert.equal(h.shown(a.key, 0), 90);
    next.release();
    next.release();
    next.dispose();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(written, [90]);
    assert.equal(h.state(a.key), 'idle');
  });

test('a late release after unmount cannot edit, pick, or clear another window’s press', () => {
  const events: string[] = [];
  const pane = (id: string) =>
    timelinePresses()({
      grant() {},
      move() {},
      release: () => events.push('release ' + id),
      terminate: () => events.push('cancel ' + id),
    });
  const first = pane('first');
  const second = pane('second');
  first.grant();
  second.grant();
  first.dispose();
  first.grant();
  first.release();
  second.release();
  second.dispose();
  assert.deepEqual(events, ['cancel first', 'release second']);
});
