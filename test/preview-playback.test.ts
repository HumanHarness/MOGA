// Exercise both Studio bridges without a window. The renderer supplies callbacks on a controlled clock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';

function bridge(file: string) {
  const source = readFileSync(new URL('../studio/features/' + file, import.meta.url), 'utf8');
  return transformSync(source, { loader: file.endsWith('tsx') ? 'tsx' : 'ts', format: 'cjs', jsxFactory: 'jsx' }).code;
}
const preview = bridge('preview-stage.ts');
const native = bridge('native-stage.tsx');
const signal = <T>(value: T) => Object.assign(() => value, { set: (next: T) => (value = next) });
type Ref = { postMessage(data: string): void };
type Renderer = { onLoaded(data: object): void; onTime(data: { t: number }): void; onEnded(): void };
type Command = { type: string; t?: number; seq?: number };

function studio() {
  let ms = 100;
  const playing = signal(false);
  const playhead = signal(0);
  const composition = signal('cards');
  const span = signal<{ from: number; to: number } | null>(null);
  const effects: (() => void)[] = [];
  const sent: Command[] = [];
  const noop = () => undefined;
  let close: () => void = noop;
  const identity = (x: unknown) => x;
  const imports = {
    scoped: signal,
    signal,
    scopedComputed: identity,
    untracked: (f: () => unknown) => f(),
    perScope: (f: () => unknown) => {
      const value = f();
      return () => value;
    },
    scopeEffect: (f: () => void) => effects.push(f),
    geometryQueries: () => ({ reset: noop }),
    holdWhile: noop,
    frameGate: noop,
    here: () => ({ run: (f: () => void) => f() }),
    bind: identity,
    cleanup: (f: () => void) => (close = f),
    server: () => '',
    base: () => '',
    stageNames: noop,
    stagePage: () => 'engine-stage',
    loadWhat: () => ({ composition: composition() }),
    playing,
    playhead,
    composition,
    duration: () => 10,
    timeline: () => ({ fps: 30 }),
    layerSpan: span,
    comparing: noop,
    asset: noop,
    reference: noop,
    tsxShown: noop,
    mode: noop,
    lang: noop,
    openGroup: noop,
    previewMotion: noop,
    previewScale: noop,
    handsDoc: noop,
    soundPlays: noop,
    playFrom: noop,
    tick: noop,
    proxyFeedback: noop,
    unplayable: noop,
    stopStageSound: noop,
    note: noop,
  };
  function run(code: string) {
    const module = { exports: {} };
    runInNewContext(code, {
      module,
      require: () => imports,
      performance: { now: () => ms },
      URLSearchParams,
      clearInterval: noop,
      clearTimeout: noop,
      setTimeout: noop,
      queueMicrotask: (f: () => void) => f(),
      jsx: (_tag: unknown, props: Renderer) => props,
    });
    return module.exports;
  }
  const p = run(preview) as {
    attachStage(ref: Ref): void;
    releaseStage(ref: Ref): void;
    onMessage(data: string): void;
    load(): void;
    ready(): boolean;
  };
  const n = run(native) as { EngineView(props: object): Renderer };
  const mount = () =>
    n.EngineView({
      attach(ref: Ref) {
        const post = ref.postMessage.bind(ref);
        ref.postMessage = (data) => {
          sent.push(JSON.parse(data));
          post(data);
        };
        p.attachStage(ref);
      },
      release: p.releaseStage,
      onMessage: p.onMessage,
    });
  const renderer = mount();
  const ready = () => renderer.onLoaded({ fps: 30, duration: 10 });
  ready();
  // Run the playback effect when playing or the explicit rewind signal changes.
  const play = (value = true) => {
    playing.set(value);
    effects.at(-1)!();
  };
  const time = (frame: number, dt = 33) => {
    ms += dt;
    renderer.onTime({ t: frame / 30 });
  };
  const last = () => sent.at(-1);
  return { p, play, playing, playhead, composition, span, ready, time, last, sent, renderer, close: () => close() };
}

test('one play, a refresh between UI samples resumes on the last reported frame', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.time(57);
  assert.equal(s.playhead(), 56 / 30);
  s.p.load();
  assert.equal(s.last()?.type, 'load');
  s.ready();
  assert.deepEqual(s.last(), { type: 'play', t: 57 / 30 });
});

test('a frame reported during a refresh survives pause and replay before another UI sample', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.p.load();
  s.time(57);
  s.ready();
  assert.deepEqual(s.last(), { type: 'play', t: 57 / 30 });
  s.time(58, 5);
  s.play(false);
  assert.equal(s.playhead(), 58 / 30);
  s.play();
  assert.deepEqual(s.last(), { type: 'play', t: 58 / 30 });
});

test('a newer load wins, including a different composition at the same sampled position', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.time(57);
  s.p.load();
  const seq = s.last()?.seq;
  assert.ok(seq);
  s.composition.set('other');
  s.p.load();
  const count = s.sent.length;
  s.p.onMessage(JSON.stringify({ type: 'loaded', seq }));
  assert.equal(s.sent.length, count);
  s.ready();
  assert.deepEqual(s.last(), { type: 'play', t: 56 / 30 });
  s.close();
  s.ready();
  assert.equal(s.p.ready(), false);
});

test('an explicit move, a layer loop and the end of the film each supersede the sampled time', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.time(57);
  s.p.load();
  s.playhead.set(1);
  s.ready();
  assert.deepEqual(s.last(), { type: 'play', t: 1 });
  s.span.set({ from: 1, to: 2 });
  s.time(59, 5);
  s.time(60, 5);
  assert.deepEqual(s.last(), { type: 'play', t: 1 });
  s.p.load();
  s.ready();
  assert.deepEqual(s.last(), { type: 'play', t: 1 });
  s.span.set(null);
  s.time(299, 100);
  s.renderer.onEnded();
  assert.equal(s.playing(), false);
  assert.equal(s.playhead(), 10 - 1 / 30);
  s.play();
  assert.deepEqual(s.last(), { type: 'play', t: 0 });
});

test('monkey: each refresh holds the model frame across playback commands and delayed replies', () => {
  const ops = ['tick', 'burst', 'load', 'loaded', 'stale', 'pause', 'play', 'seek', 'rewind'] as const;
  for (let seed = 1; seed <= 12; seed++) {
    const s = studio();
    let state = seed;
    let frame = 0;
    let playing = false;
    let pending = 0;
    for (let i = 0; i < 300; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const op = ops[state % ops.length]!;
      const why: string = JSON.stringify({ seed, i, op, frame, playing, pending });
      switch (op) {
        case 'tick':
        case 'burst':
          if (playing && !pending) s.time(++frame, op === 'tick' ? 90 : 5);
          break;
        case 'load':
          s.p.load();
          pending = s.last()!.seq!;
          break;
        case 'stale': {
          if (!pending) break;
          const count = s.sent.length;
          s.p.onMessage(JSON.stringify({ type: 'loaded', seq: pending - 1 }));
          assert.equal(s.sent.length, count, why);
          break;
        }
        case 'loaded':
          if (!pending) break;
          s.ready();
          pending = 0;
          assert.deepEqual(s.last(), { type: playing ? 'play' : 'frame', t: frame / 30 }, why);
          break;
        case 'pause':
        case 'seek':
          if (playing) s.play(false);
          playing = false;
          if (op === 'seek') {
            frame = state % 120;
            s.playhead.set(frame / 30);
          }
          assert.equal(s.playhead(), frame / 30, why);
          break;
        case 'rewind':
          frame = 0;
          s.playhead.set(0);
          if (playing) s.play();
          break;
        case 'play':
          if (playing) break;
          playing = true;
          s.play();
          assert.deepEqual(s.last(), { type: 'play', t: frame / 30 }, why);
          break;
      }
    }
    s.close();
  }
});
