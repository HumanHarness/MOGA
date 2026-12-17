import assert from 'node:assert/strict';
import test from 'node:test';
import { tsxSounds } from '../core/tsx-sounds.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { comparisonSound } from '../runtime/compare-sound.ts';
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

test('the engine source contributes literal audio elements and video with the group clock and switches, at a constant speed along a time map', () => {
  const tree = parseTsx(`export default (
    <Composition id="c" width={640} height={360} fps={30} duration={9}>
      <Group id="g" start={2} duration={4} solo={true}>
        <Audio id="song" src="media/old.wav" start={1} offset={2} volume={0.4} fadeOut={0.2} />
        <Video id="footage" src="media/old.mp4" start={0.5} />
        <Audio id="mute" src="media/no.wav" muted={true} />
        <Video id="fast" src="media/fast.mp4" speed={2} />
        <Audio id="slow" src="media/slow.wav" speed={0.5} pitch="shift" />
        <Video id="held" src="media/no.mp4" speed={0} />
        <Audio id="ramp" src="media/no.wav" speed={[{ at: 0, value: 1 }, { at: 1, value: 2 }]} />
        <Group id="remap" offset={1}><Audio id="skip" src="media/no.wav" /></Group>
        <Audio id="expression" src="media/no.wav" volume={(t) => t} />
      </Group>
      <Audio id="outside" src="media/no.wav" />
    </Composition>
  );`);
  assert.deepEqual(tsxSounds(tree), [
    { id: 'song', src: 'media/old.wav', at: 3, dur: 3, in: 2, volume: 0.4, fadeIn: 0, fadeOut: 0.2 },
    { id: 'footage', src: 'media/old.mp4', video: true, at: 2.5, dur: 3.5, in: 0, volume: 1, fadeIn: 0, fadeOut: 0 },
    // 4 s of the group at 2×: 8 s of its file; at half speed with its pitch moved with it
    {
      id: 'fast',
      src: 'media/fast.mp4',
      video: true,
      at: 2,
      dur: 4,
      in: 0,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      map: [
        [0, 0],
        [4, 8],
      ],
    },
    {
      id: 'slow',
      src: 'media/slow.wav',
      at: 2,
      dur: 4,
      in: 0,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      map: [
        [0, 0],
        [4, 2],
      ],
      pitch: 'shift',
    },
  ]);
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
  finish();
  await start;
  assert.deepEqual(calls, []);
  await mix.sync({ t: 3, at: 1000 });
  await mix.sync({});
  assert.deepEqual(calls, [4.5, 'stop']);
});
