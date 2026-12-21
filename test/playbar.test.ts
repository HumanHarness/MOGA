// Run the Slider's animation against a controllable clock. A delayed report must
// not pull a handle back from a position the stage never reached.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';

const source = readFileSync(new URL('../studio/ui/scrub.tsx', import.meta.url), 'utf8');
const code = transformSync(source + '\nexport { glider };', { loader: 'tsx', format: 'cjs', jsxFactory: 'jsx' }).code;

function bar() {
  let now = 0,
    position = 0,
    width = 720,
    min = 0,
    max = 24,
    t = 6,
    playing = true;
  let update!: () => void, release!: () => void;
  let run: { from: number; to: number; start: number; duration: number } | undefined;
  const nsh = {
    createAnimatedValue: () => ({
      set: (x: number) => {
        position = x;
      },
    }),
    effect: (fn: () => void) => {
      update = fn;
      fn();
    },
    cleanup: (fn: () => void) => {
      release = fn;
    },
    untracked: (fn: () => void) => fn(),
    Easing: { linear: 0 },
    Animated: {
      timing: (_: unknown, o: { toValue: number; duration: number }) => ({
        start() {
          run = { from: position, to: o.toValue, start: now, duration: o.duration };
        },
        stop() {
          run = undefined;
        },
      }),
    },
  };
  const mod = { exports: {} as { glider: (...args: unknown[]) => unknown } };
  runInNewContext(code, { module: mod, require: () => nsh, performance: { now: () => now } });
  const x = (v: number) => (width * (v - min)) / (max - min);
  mod.exports.glider(
    () => t,
    () => playing,
    () => max,
    () => width,
    x,
    () => min,
    () => 30,
  );
  return {
    advance(ms: number) {
      now += ms;
      if (run) position = run.from + (run.to - run.from) * Math.min(1, (now - run.start) / run.duration);
      return position;
    },
    report(v: number) {
      t = v;
      update();
    },
    zoom() {
      min = 3;
      max = 15;
      width = 600;
      update();
    },
    play(on: boolean) {
      playing = on;
      update();
    },
    running: () => !!run,
    release,
    x,
  };
}

test('the play bar waits through a slow first draw, then follows confirmed positions', () => {
  const b = bar();
  assert.equal(b.advance(7000), b.x(6));
  b.report(8.7);
  assert.equal(b.advance(3000), b.x(8.7));
  b.report(8.7 + 2 / 30);
  const middle = b.advance(33);
  assert.ok(middle > b.x(8.7) && middle < b.x(8.7 + 2 / 30));
  b.zoom();
  assert.equal(b.advance(0), b.x(8.7 + 2 / 30));
  b.report(4);
  assert.equal(b.advance(0), b.x(4));
  b.report(4.05);
  b.play(false);
  assert.ok(!b.running());
  b.report(3);
  b.play(true);
  assert.equal(b.advance(0), b.x(3));
  b.report(3.05);
  assert.ok(b.running());
  b.release();
  assert.ok(!b.running());
});

test('seeded playback can wait, seek back, loop, pause and restart without predicting future frames', () => {
  for (let seed = 2355; seed < 2367; seed++) {
    const b = bar();
    let state = seed,
      t = 6;
    for (let i = 0; i < 300; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const op = state % 6;
      if (op === 0) {
        b.play(false);
        assert.ok(!b.running());
        b.play(true);
      }
      const old = t;
      if (op === 1) t = 0;
      else if (op === 2) t = ((state >>> 8) % 600) / 30;
      else if (op !== 3) t = Math.min(24, t + 2 / 30);
      b.report(t);
      const v = b.advance(op === 4 ? 5000 : 33);
      assert.ok(v <= b.x(t) + 1e-6 && v >= b.x(Math.min(old, t)) - 1e-6, JSON.stringify({ seed, i, t, old, v }));
      assert.ok(Math.abs(b.advance(110) - b.x(t)) < 1e-6);
    }
    b.release();
    assert.ok(!b.running());
  }
});

test('regular reports, a burst after a stall and the end share the same short glide', () => {
  for (const frames of [2, 3, 6]) {
    const b = bar();
    for (let frame = 180 + frames; frame <= 720; frame += frames) {
      const t = frame / 30;
      b.report(t);
      const start = b.advance(0);
      const middle = b.advance(1000 / 30);
      if (frames <= 3) {
        assert.ok(start < middle && middle < b.x(t));
      } else assert.equal(start, b.x(t));
      assert.ok(Math.abs(b.advance(1000 / 30) - b.x(t)) < 1e-6);
      b.advance(((frames - 2) * 1000) / 30);
    }
    b.report(0);
    assert.equal(b.advance(7000), 0);
    b.report(2 / 30);
    b.advance(5);
    b.report(4 / 30);
    assert.ok(Math.abs(b.advance(67) - b.x(4 / 30)) < 1e-6);
    b.report(6 / 30);
    b.play(false);
    b.report(1 / 30);
    b.play(true);
    assert.equal(b.advance(7000), b.x(1 / 30));
    b.release();
  }
});
