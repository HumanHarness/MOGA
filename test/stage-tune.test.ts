// What the stage draws while edits are held, written and loaded (studio/features/stage-tune.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stageTune, type Tuned } from '../studio/features/stage-tune.ts';
import { random } from './monkey/project.ts';

function setup() {
  const stage = { drawn: null as Tuned | null, shows: 'poster', revision: 0, sent: true, waiting: [] as (() => void)[], frames: [] as (() => void)[] };
  const tune = stageTune({
    post: (over) => (stage.drawn = over),
    frame: (f) => stage.frames.push(f),
    shows: () => stage.shows,
    revision: () => String(stage.revision),
    sent: () => stage.sent,
    drawn: (done) => stage.waiting.push(done),
  });
  const settle = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
    for (let i = 0; i < 3; i++) for (const f of stage.frames.splice(0)) f();
  };
  const draw = () => stage.waiting.splice(0).forEach((f) => f());
  return { stage, tune, settle, draw };
}

test('an element let go keeps its place while the next one is dragged, until its write is drawn', async () => {
  const { stage, tune, settle, draw } = setup();
  let back = false;
  let wrote: (ok: boolean) => void = () => {};
  tune.tuneAll({ a: { x: 10 } });
  void tune.untune(new Promise((r) => (wrote = r))).then(() => (back = true));
  tune.tuneAll({ b: { x: 5 } });
  await settle();
  assert.deepEqual(stage.drawn, { a: { x: 10 }, b: { x: 5 } });
  stage.revision++;
  assert.deepEqual(tune.forLoad(), { a: { x: 10 }, b: { x: 5 } }, 'a load asked before the write returned carries both');
  wrote(true);
  await settle();
  assert.equal(back, false, 'the stage has not drawn the write');
  assert.deepEqual(stage.drawn, { a: { x: 10 }, b: { x: 5 } });
  draw();
  await settle();
  assert.equal(back, true);
  assert.deepEqual(stage.drawn, { b: { x: 5 } });
  await tune.untune();
  assert.equal(stage.drawn, null);
});

test('Escape or a failed write takes off its own edit only', async () => {
  const { stage, tune, settle } = setup();
  let wrote: (ok: boolean) => void = () => {};
  tune.tuneAll({ a: { x: 10 } });
  void tune.untune(new Promise((r) => (wrote = r)));
  tune.tuneProp('a', 'y', 3);
  await settle();
  assert.deepEqual(stage.drawn, { a: { x: 10, y: 3 } });
  await tune.untune();
  assert.deepEqual(stage.drawn, { a: { x: 10 } });
  tune.tuneAll({ b: { x: 1 } });
  await settle();
  wrote(false);
  await settle();
  assert.deepEqual(stage.drawn, { b: { x: 1 } });
});

test('a value is not drawn on another composition', async () => {
  const { stage, tune, settle } = setup();
  tune.tuneAll({ a: { x: 10 } });
  stage.shows = 'copy';
  assert.equal(tune.forLoad(), null);
  await settle();
  assert.equal(stage.drawn, null);
});

const seed = Number(process.env.SEED ?? 2314);
test(`monkey: what the hand has and what is not yet drawn always shows, seed ${seed}`, async () => {
  const next = random(seed);
  for (let run = 0; run < 60; run++) {
    const { stage, tune, settle, draw } = setup();
    // the model: each element's value the stage must show, by what the document it drew lacks
    const pending: { id: string; x: number; loaded: boolean; finish: (ok: boolean) => void }[] = [];
    let hand = null as { id: string; x: number } | null;
    let settled: { id: string; x: number }[] = [];
    const trace: string[] = [];
    for (let i = 0; i < 40; i++) {
      const roll = Math.floor(next() * 6);
      if (roll < 2) {
        hand = { id: hand?.id ?? 'abc'[Math.floor(next() * 3)]!, x: i + 1 };
        tune.tuneAll({ [hand.id]: { x: hand.x } });
        trace.push(`hold ${hand.id}=${hand.x}`);
      } else if (roll === 2 && hand) {
        const { id, x } = hand;
        void tune.untune(new Promise((finish) => pending.push({ id, x, loaded: false, finish })));
        hand = null;
        trace.push('release');
      } else if (roll === 3 && hand) {
        await tune.untune();
        hand = null;
        trace.push('escape');
      } else if (roll === 4 && pending.length) {
        const [w] = pending.splice(0, 1);
        const ok = next() < 0.8;
        if (ok) {
          stage.revision++;
          settled.push(w!);
        }
        w!.finish(ok);
        trace.push(`write ${w!.id} ${ok}`);
      } else if (roll === 5) {
        draw();
        settled = [];
        trace.push('draw');
      }
      await settle();
      const want: Tuned = {};
      for (const v of [...settled, ...pending, ...(hand ? [hand] : [])]) want[v.id] = { x: v.x };
      assert.deepEqual(stage.drawn ?? {}, want, `SEED=${seed} run ${run}: ${trace.join(', ')}`);
    }
  }
});
