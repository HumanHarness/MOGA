import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonSound } from '../runtime/compare-sound.ts';
import { handSoundTo } from '../runtime/sound.ts';
import { gridSoundRoute } from '../studio/features/version-grid-sound.ts';

test('only the selected version can hand over sound, even if replies arrive late or in reverse order', () => {
  const calls: string[] = [];
  const route = gridSoundRoute(true, () => calls.push('stop'));
  const stage = (name: string) => (m: { t?: number }) => calls.push(name + ' ' + (m.t ?? 'off'));
  const a = stage('A');
  const b = stage('B');
  route.sync(a, true, 0.25, 5, 1000);
  route.sync(a, true, 0.283, 5, 1033);
  route.sync(a, true, 0.75, 5, 1500);
  route.sync(b, true, 1.75, 4, 1500);
  route.release(a);
  assert.equal(route.accepts(a, 1), false);
  assert.equal(route.accepts(b, 2), true);
  route.sync(b, true, 3, 4, 1600); // seek
  assert.equal(route.accepts(b, 2), false);
  route.sync(b, true, 0, 4, 1650); // loop
  route.sync(b, false, 0, 4, 1650); // pause, mute, or match progress
  route.sync(a, true, -1, 5, 1800); // before its first frame
  route.sync(a, true, 0, Infinity, 1900); // not loaded
  route.sync(a, true, 4.5, 5, 2000);
  route.sync(a, true, 5, 5, 2500);
  route.sync(b, true, 2, 4, 2700);
  route.release(b); // close while playing
  assert.equal(route.accepts(b, 6), false);
  assert.deepEqual(calls, [
    'A 0.25',
    'A off',
    'stop',
    'B 1.75',
    'B off',
    'stop',
    'B 3',
    'B off',
    'stop',
    'B 0',
    'B off',
    'stop',
    'A 4.5',
    'A off',
    'stop',
    'B 2',
    'B off',
    'stop',
  ]);
});

test('a pinned stage hands over only its own timed mix, never a current nested file or a previous load', async () => {
  const replies: object[] = [];
  const mix = comparisonSound((answer) => replies.push(answer));
  const historical = { id: 'music', src: 'data:audio/wav;base64,AAAA', at: 1, in: 0.5, dur: 4 };
  assert.equal(mix.load([historical, { src: '/media/current.wav' }], true), true);
  const start = { t: 2, at: 123, request: 4, hand: true };
  await mix.sync(start);
  assert.deepEqual(replies, [
    { type: 'compare-sound', at: 123, request: 4, voices: [{ url: historical.src, start: 0, skip: 1.5, len: 3, gain: [[0, 1]], fade: [[0, 1]] }] },
  ]);
  assert.equal(mix.load(), false);
  await mix.sync(start);
  assert.equal(replies.length, 1);
});

test('a paused stage cannot start late after decoding, and a fresh start skips the decode delay', async (t) => {
  const calls: (string | number)[] = [];
  let finish!: () => void;
  let started!: () => void;
  const pending = new Promise<void>((resolve) => (finish = resolve));
  const decoding = new Promise<void>((resolve) => (started = resolve));
  const gain = { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} };
  class Context {
    currentTime = 10;
    state = 'running';
    resume = async () => {};
    createGain = () => gain;
    createBufferSource = () => ({
      connect() {},
      start: (_when: number, skip: number) => calls.push(skip),
      stop: () => calls.push('stop'),
    });
    async decodeAudioData() {
      started();
      await pending;
      return { duration: 10 };
    }
  }
  const old = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  Object.defineProperty(globalThis, 'AudioContext', { value: Context, configurable: true });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'AudioContext', old);
    else Reflect.deleteProperty(globalThis, 'AudioContext');
  });
  t.mock.method(Date, 'now', () => 1500);
  const mix = comparisonSound(() => assert.fail('unexpected handoff'));
  mix.load([{ src: 'data:audio/wav;base64,AAAA', in: 1, dur: 6 }]);
  const start = mix.sync({ t: 2, at: 1000 });
  await decoding;
  await mix.sync({});
  const cancelled = mix.play(2);
  mix.stop();
  finish();
  assert.equal(await cancelled, false);
  await start;
  assert.deepEqual(calls, []);
  await mix.sync({ t: 3, at: 1000 });
  await mix.sync({});
  assert.deepEqual(calls, [4.5, 'stop']);
  assert.equal(await mix.play(0), true);
  mix.stop();
  assert.deepEqual(calls, [4.5, 'stop', 1, 'stop']);
});

test('play, replay, load and comparison cancel older starts without doubling the handed sound', async (t) => {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { baseURI: 'https://example.com/runtime/engine-stage.html' } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
  });
  let handed = false;
  let comparisons = 0;
  handSoundTo((m) => {
    if ('voices' in m) {
      assert.equal(handed, false);
      assert.equal(m.voices.length, 1);
      handed = true;
    } else {
      assert.equal(handed, true);
      handed = false;
    }
  });
  t.after(() => handSoundTo(null));
  const sound = [{ src: 'data:audio/wav;base64,AAAA', dur: 6 }];
  const mix = comparisonSound(() => {
    assert.equal(handed, false);
    comparisons++;
  });
  mix.load(sound);
  let seed = 2333;
  for (let round = 0; round < 100; round++) {
    const pending: Promise<boolean>[] = [];
    let latest = -1;
    for (let step = 0; step < 5; step++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      latest = -1;
      switch (seed % 5) {
        case 0:
          mix.stop();
          break;
        case 1:
          mix.load(sound);
          break;
        case 2:
          void mix.sync({ t: 0, at: 100, hand: true });
          break;
        default:
          latest = pending.length;
          pending.push(mix.play(step));
      }
    }
    assert.deepEqual(
      await Promise.all(pending),
      pending.map((_, i) => i === latest),
      'round ' + round,
    );
    assert.equal(handed, latest !== -1);
  }
  mix.stop();
  assert.equal(handed, false);
  assert.ok(comparisons > 0);
});
