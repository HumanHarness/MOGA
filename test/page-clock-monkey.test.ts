// A framed preview's play waiting for display frames (runtime/page-clock.ts) with its own callbacks and the answers of
// the page around it coming in any order, late, or never (Safari calls a frame back 30 times a second, #2973): each
// wait goes on once, one ask is out at a time, and the first of the two to come is enough. The model is
// formal/page-clock.
import assert from 'node:assert/strict';
import test from 'node:test';

type Clock = typeof import('../runtime/page-clock.ts');

for (const [seed, answers] of [
  [2973, true],
  [31, true],
  [2973, false],
] as const)
  test(`waits, callbacks and answers in any order, seed ${seed}, ${answers ? 'answered' : 'never answered'}`, async (t) => {
    let state = seed;
    const pick = (n: number) => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16) % n;
    const own: (() => void)[] = [];
    const g = globalThis as { requestAnimationFrame?: unknown };
    const had = g.requestAnimationFrame;
    g.requestAnimationFrame = (f: () => void) => own.push(f);
    t.after(() => void (g.requestAnimationFrame = had));
    const clock = (await import(`../runtime/page-clock.ts?walk=${seed}-${answers}`)) as Clock;
    let out = 0;
    clock.clockFrom(() => out++);
    let begun = 0;
    let over = 0;
    const by = { own: 0, told: 0 };
    const wait = () => {
      const mine = ++begun;
      clock.nextFrame(() => {
        assert.equal(++over, mine, 'a wait goes on once, before the next begins');
      });
    };
    const called = () => {
      const was = over;
      own.splice(pick(own.length), 1)[0]?.();
      by.own += over - was;
    };
    const told = () => {
      const [had, was] = [out > 0, begun > over];
      if (!had) return;
      out--;
      clock.ticked();
      if (was) by.told++;
      assert.equal(begun, over, 'the page around it is enough');
    };
    for (let i = 0; i < 2000; i++) {
      const roll = pick(3);
      if (roll === 0 && begun === over) wait();
      else if (roll === 1) called();
      else if (answers) told();
      assert.ok(out <= 1, 'one ask is out at a time');
    }
    while (own.length) called();
    assert.equal(over, begun, 'every wait goes on, answered or not');
    assert.ok(by.own > 20 && (answers ? by.told > 20 : by.told === 0), JSON.stringify(by));
  });
