// Exercise Slider's actual TSX without a display. A layout supplies a 1000 px track.
// The native timing double advances linearly when the test advances the display clock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';

const code = transformSync(readFileSync(new URL('../studio/ui/scrub.tsx', import.meta.url), 'utf8'), {
  loader: 'tsx',
  format: 'cjs',
  jsxFactory: 'view',
  jsxFragment: 'fragment',
}).code;

function bar() {
  let ms = 0,
    left = NaN,
    offset: (() => number) | undefined;
  const listeners = new Set<() => void>();
  const running = new Set<() => void>();
  const cleanups: (() => void)[] = [];
  const module: { exports: { Slider?: (props: object) => void } } = { exports: {} };
  const host = {
    View: 'View',
    computed: (f: unknown) => f,
    scrubCursor: () => '',
    signal: (v: unknown) => () => (v === 0 ? 1000 : v),
    effect: (f: () => void) => {
      listeners.add(f);
      f();
    },
    untracked: (f: () => void) => f(),
    cleanup: (f: () => void) => cleanups.push(f),
    Easing: {},
    createAnimatedValue: () => ({
      set(x: number) {
        offset = () => x;
      },
      add() {},
    }),
    Animated: {
      timing(_: unknown, config: { duration: number; toValue: number }) {
        const start = ms,
          x = offset!();
        const stop = () => running.delete(stop);
        return {
          stop,
          start() {
            running.add(stop);
            offset = () => x + (config.toValue - x) * Math.min(1, (ms - start) / config.duration);
          },
        };
      },
    },
  };
  runInNewContext(code, {
    module,
    require: () => host,
    performance: { now: () => ms },
    If: 'If',
    fragment: '',
    view(_: unknown, props: { testID?: string; style: { left: number; transform?: unknown } } | null) {
      if (props?.testID === 'handle') {
        left = props.style.left;
        if (!props.style.transform) offset = undefined;
      }
    },
  });
  function close() {
    for (const dispose of cleanups.splice(0)) dispose();
    assert.equal(running.size, 0);
  }
  return {
    show(frame: number, playing: boolean) {
      close();
      module.exports.Slider!({ value: frame / 30, min: 0, max: 10, step: 1 / 30, playing, time: true, size: 'lg', handleTestID: 'handle' });
    },
    position(elapsed = 0) {
      ms += elapsed;
      return left + (offset?.() ?? 0);
    },
    subscriptions: () => listeners.size,
    close,
  };
}

test('a held frame followed by one slow frame never pulls the handle back', () => {
  const b = bar();
  b.show(30, true);
  const held = b.position(200);
  b.show(31, true);
  const next = b.position();
  b.close();
  assert.ok(next >= held, `${held} -> ${next}`);
  assert.equal(held, 100);
  assert.ok(Math.abs(next - 310 / 3) < 1e-9);
});

test('seeded play bar samples follow the ruler through holds and deliberate jumps', () => {
  const ops = ['play', 'hold', 'slow', 'advance', 'pause', 'seek', 'loop', 'switch', 'end', 'unmount'] as const;
  const seen = new Set<string>();
  const b = bar();
  let seed = 2232,
    frame = 0,
    playing = false;
  const random = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  for (let i = 0; i < 2000; i++) {
    const op = ops[random(ops.length)]!;
    seen.add(op);
    switch (op) {
      case 'play':
        playing = true;
        if (frame === 299) frame = 0;
        break;
      case 'hold':
        break;
      case 'slow':
        if (playing) frame = Math.min(299, frame + 1);
        break;
      case 'advance':
        if (playing) frame = Math.min(299, frame + 5);
        break;
      case 'pause':
        playing = false;
        break;
      case 'seek':
        frame = random(300);
        break;
      case 'loop':
        frame = 30;
        playing = true;
        break;
      case 'switch':
        frame = 0;
        playing = false;
        break;
      case 'end':
        frame = 299;
        playing = false;
        break;
      case 'unmount':
        b.close();
        continue;
    }
    b.show(frame, playing);
    assert.ok(Math.abs(b.position(random(500)) - (frame * 100) / 30) < 1e-9, `step ${i} ${op}`);
  }
  b.close();
  assert.equal(b.subscriptions(), 0);
  assert.equal(seen.size, ops.length);
});
