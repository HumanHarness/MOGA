// Exercise both Studio bridges without a window. The renderer supplies callbacks on a controlled clock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { AT_START, moved } from '../studio/features/stage-clock.ts';
import { stageTune } from '../studio/features/stage-tune.ts';

function bridge(file: string) {
  const source = readFileSync(new URL('../studio/features/' + file, import.meta.url), 'utf8');
  return transformSync(source, { loader: file.endsWith('tsx') ? 'tsx' : 'ts', format: 'cjs', jsxFactory: 'jsx' }).code;
}
const preview = bridge('preview-stage.ts');
const stagePageCode = bridge('stage-page.ts');
const feedbackCode = bridge('feedback.ts');
const native = bridge('native-stage.tsx');
const signal = <T>(value: T) => Object.assign(() => value, { set: (next: T) => (value = next) });
type Ref = { postMessage(data: string): void };
type Renderer = {
  t: number;
  held: boolean;
  playing: boolean;
  onShown(data: { request: number; t: number }): Promise<void>;
  onLoaded(data: object): void;
  onTime(data: { t: number; plays?: number }): void;
  onEnded(data?: { plays?: number }): void;
};
type Command = { type: string; held?: boolean; request?: number; tune?: object | null; t?: number; seq?: number; playId?: number };

function studio() {
  let ms = 100;
  let requests = 0;
  const playing = signal(false);
  const playhead = signal(0);
  const composition = signal('cards');
  const revision = signal(0);
  const span = signal<{ from: number; to: number } | null>(null);
  const effects: (() => void)[] = [];
  const sent: Command[] = [];
  const hover: string[] = [];
  const noop = () => undefined;
  let close: () => void = noop;
  const identity = (x: unknown) => x;
  const imports = {
    scoped: signal,
    scopedLinked: identity,
    batch: (f: () => void) => f(),
    signal,
    scopedComputed: identity,
    untracked: (f: () => unknown) => f(),
    perScope: (f: (w: object) => unknown) => {
      const value = f({ run: (g: () => void) => g() });
      return () => value;
    },
    scopeEffect: (f: () => void) => effects.push(f),
    geometryQueries: () => ({ reset: noop }),
    holdWhile: noop,
    stageTune,
    AT_START,
    moved,
    shown: noop,
    drawFrame: (t: number, draw: (t: number, request: number) => void) => draw(t, ++requests),
    frameReset: noop,
    nativeStageShown: () => true,
    hoverAgain: () => hover.push('again'),
    clearHover: () => hover.push('clear'),
    here: () => ({ run: (f: () => void) => f() }),
    bind: identity,
    cleanup: (f: () => void) => (close = f),
    server: () => '',
    base: () => '',
    noteStageFormat: noop,
    refusedByEngine: (message: string) => assert.fail(message),
    stageFrame: noop,
    stageNames: noop,
    stagePage: () => 'engine-stage',
    loadWhat: () => ({ composition: composition() }),
    playing,
    playhead,
    composition,
    previewRevision: revision,
    activeTab: noop,
    duration: () => 10,
    timeline: () => ({ fps: 30 }),
    frameRate: () => 30,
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
  const feedback = run(feedbackCode) as { seek(t: number): void };
  Object.assign(imports, feedback, { workArea: noop });
  const { stageLoads, loadRevision } = run(stagePageCode) as { stageLoads: unknown; loadRevision: unknown };
  Object.assign(imports, { stageLoads, loadRevision });
  const p = run(preview) as {
    attachStage(ref: Ref): void;
    releaseStage(ref: Ref): void;
    onMessage(data: string, source?: Ref): void;
    load(): void;
    ready(): boolean;
    tune(element: string, prop: string, value: unknown): void;
    untune(written?: Promise<boolean>): Promise<void>;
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
  const last = () => {
    const command = sent.at(-1);
    if (!command) return;
    const { playId: _, ...rest } = command;
    return rest;
  };
  return {
    p,
    feedback,
    mount,
    seek(t: number) {
      feedback.seek(t);
      effects.at(-1)!();
    },
    play,
    /** The effects of the playhead (the frame asked for) and of playing (where the playhead lands), in either order. */
    settle(playingFirst = false) {
      const from = playhead();
      for (const at of playingFirst ? [-1, -2] : [-2, -1]) effects.at(at)!();
      if (playhead() !== from) effects.at(-2)!();
    },
    playing,
    playhead,
    composition,
    revision,
    span,
    ready,
    time,
    last,
    sent,
    renderer,
    close: () => close(),
  };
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
  const ops = ['same', 'tick', 'burst', 'load', 'loaded', 'stale', 'pause', 'play', 'seek', 'rewind'] as const;
  for (let seed = 1; seed <= 12; seed++) {
    const s = studio();
    let state = seed;
    let frame = 0;
    let playing = false;
    let pending = 0;
    for (let i = 0; i < 300; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const op = ops[(state >>> 8) % ops.length]!;
      const why: string = JSON.stringify({ seed, i, op, frame, playing, pending });
      switch (op) {
        case 'tick':
        case 'burst':
          if (playing) s.time(++frame, op === 'tick' ? 90 : 5);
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
        case 'same':
          frame = Math.round(s.playhead() * 30);
          s.seek(frame / 30);
          playing = false;
          assert.equal(s.playhead(), frame / 30, why);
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
    const before = [s.playhead(), s.playing(), s.sent.length];
    s.time(200, 100);
    s.ready();
    s.renderer.onEnded();
    assert.equal(s.p.ready(), false);
    assert.deepEqual([s.playhead(), s.playing(), s.sent.length], before);
  }
});

test('a batched seek to the displayed sample overrides a newer stage report', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.time(57);
  s.p.load();
  s.seek(56 / 30);
  s.ready();
  assert.deepEqual(s.last(), { type: 'frame', t: 56 / 30 });
});

test('queued native time and end after pause, seek or a layer loop belong to the previous play', () => {
  for (const action of ['pause', 'seek', 'loop']) {
    const s = studio();
    s.play();
    s.time(30);
    const old = { plays: 1 };
    if (action === 'loop') {
      s.span.set({ from: 1, to: 2 });
      s.time(60);
    } else {
      if (action === 'pause') s.play(false);
      else s.seek(5);
      s.play();
    }
    const count = s.sent.length;
    s.renderer.onTime({ ...old, t: 3 });
    s.renderer.onEnded(old);
    assert.equal(s.playing(), true, action);
    assert.equal(s.sent.length, count, action);
    s.play(false);
    assert.equal(s.playhead(), action === 'seek' ? 5 : 1, action);
    s.span.set(null);
    s.play();
    s.renderer.onTime({ plays: 3, t: 6 });
    s.renderer.onEnded({ plays: 3 });
    assert.equal(s.playing(), false);
    assert.equal(s.playhead(), 10 - 1 / 30);
    s.close();
  }
});

test('monkey: queued stage reports across plays of one composition', () => {
  const ops = ['time', 'end', 'deliver', 'pause', 'seek', 'play', 'loop'] as const;
  for (let seed = 1; seed <= 12; seed++) {
    const s = studio();
    const queue: Command[] = [];
    let state = seed;
    let playId = 0;
    let active = false;
    let ended = false;
    let held = 0;
    const started = () => {
      assert.equal(s.sent.at(-1)?.playId, ++playId);
      active = true;
      ended = false;
    };
    for (let i = 0; i < 250; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const op = ops[(state >>> 8) % ops.length]!;
      const why = JSON.stringify({ seed, i, op, playId });
      switch (op) {
        case 'time':
        case 'end':
          if (active && !ended) {
            ended = op === 'end';
            queue.push({ type: ended ? 'ended' : 'time', t: 3, playId });
          }
          break;
        case 'deliver': {
          const m = queue.shift();
          if (!m) break;
          s.p.onMessage(JSON.stringify(m));
          if (active && m.playId === playId) {
            active = m.type === 'time';
            held = active ? 3 : 10 - 1 / 30;
          }
          break;
        }
        case 'pause':
        case 'seek':
          if (op === 'seek') s.seek((held = 1));
          else s.play(false);
          active = false;
          break;
        case 'play':
          if (active) break;
          if (held === 10 - 1 / 30) held = 0;
          s.play();
          started();
          break;
        case 'loop':
          if (!active || ended || queue.length) break;
          s.span.set({ from: 1, to: 2 });
          s.p.onMessage(JSON.stringify({ type: 'time', t: 2, playId }));
          s.span.set(null);
          held = 1;
          started();
          break;
      }
      assert.equal(s.playing(), active, why);
      if (!active) assert.equal(s.playhead(), held, why);
    }
    s.close();
    const before = [s.playhead(), s.playing(), s.sent.length];
    for (const m of queue) s.p.onMessage(JSON.stringify(m));
    assert.deepEqual([s.playhead(), s.playing(), s.sent.length], before);
  }
});

test('a queued end cannot move a paused playhead', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.play(false);
  s.renderer.onEnded();
  assert.equal(s.playhead(), 56 / 30);
});

test('queued reports from the previous composition cannot advance or end the next one', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.composition.set('other');
  s.p.load();
  s.time(57, 90);
  s.renderer.onEnded();
  s.ready();
  assert.deepEqual(s.last(), { type: 'play', t: 56 / 30 });
});

test('released renderer callbacks are inert even after replacement', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.close();
  const next = s.mount();
  const count = s.sent.length;
  s.ready();
  s.time(57, 90);
  s.renderer.onEnded();
  assert.equal(s.p.ready(), false);
  assert.equal(s.sent.length, count);
  next.onLoaded({ fps: 30, duration: 10 });
  assert.deepEqual(s.last(), { type: 'play', t: 56 / 30 });
  s.close();
});

test('DOM stage stamps the outgoing report before the port queues it and keeps legacy replies', () => {
  const queue: Command[] = [];
  let receive!: (event: { data: string }) => void;
  let report!: (t: number | null) => void;
  const noop = () => undefined;
  const imports = {
    onMounted: noop,
    quietMenu: noop,
    served: noop,
    askVia: noop,
    handSoundTo: noop,
    comparisonSound: noop,
    tally: { frames: 0 },
    span: (_name: string, f: () => void) => f(),
  };
  runInNewContext(bridge('../../runtime/host.ts'), {
    module: {},
    require: () => imports,
    window: {
      nsh: { postMessage: (data: string) => queue.push(JSON.parse(data)) },
      MOGA: { play: (_t: number, cb: typeof report) => (report = cb) },
    },
    visualViewport: null,
    performance: { now: () => 10 },
    requestAnimationFrame: noop,
    setInterval: noop,
    addEventListener: (name: string, cb: typeof receive) => {
      if (name === 'message') receive = cb;
    },
  });
  const play = (playId?: number) => receive({ data: JSON.stringify({ type: 'play', t: 0, playId }) });
  play(41);
  report(1);
  report(null);
  play(42);
  report(2);
  play();
  report(null);
  assert.deepEqual(queue, [
    { type: 'hello' },
    { type: 'time', t: 1, playId: 41 },
    { type: 'ended', playId: 41 },
    { type: 'time', t: 2, playId: 42 },
    { type: 'ended' },
  ]);
});

test('two worker pauses separated by a play each resolve on their own frame', async () => {
  const module = { exports: {} as typeof import('../runtime/engine-client.ts') };
  const commands: { moga: string; playId?: number }[] = [];
  let deliver!: (frame: number) => void;
  class Worker {
    onmessage!: (e: { data: object }) => void;
    postMessage(m: { moga: string; playId?: number }) {
      commands.push(m);
      if (m.moga === 'open') {
        deliver = (frame) => this.onmessage({ data: { moga: 'paused', frame } });
        this.onmessage({ data: { moga: 'opened' } });
      }
    }
  }
  const source = readFileSync(new URL('../runtime/engine-client.ts', import.meta.url), 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs', define: { 'import.meta.url': JSON.stringify('https://example.test/client') } });
  runInNewContext(code, {
    module,
    require: () => ({ mogaSheets: () => [], stageRoot: () => 'https://example.test/' }),
    URL,
    Worker,
    document: { baseURI: 'https://example.test/runtime/engine-stage.html' },
  });
  const canvas = { transferControlToOffscreen: () => ({}) } as HTMLCanvasElement;
  const client = await module.exports.openEngine(canvas, () => {});
  client.play(0, [], 41);
  const first = client.pause();
  client.play(100, [], 42);
  const second = client.pause();
  assert.deepEqual(
    commands.filter((m) => m.moga === 'play').map((m) => m.playId),
    [41, 42],
  );
  deliver(7);
  deliver(101);
  assert.deepEqual(await Promise.all([first, second]), [7, 101]);
});

test('Web engine messages resume at 57 after overlapping loads and ignore a retired port', async () => {
  const s = studio();
  s.close();
  const frames: number[] = [];
  const ids: number[] = [];
  const replies: Command[] = [];
  let receive: (e: { data: string }) => void;
  let report!: (event: object) => void;
  const port = { postMessage: (data: string) => receive({ data }) };
  s.p.attachStage(port);
  const send = (data: string) => {
    replies.push(JSON.parse(data));
    s.p.onMessage(data, port);
  };
  let stops = 0;
  const comparison = {
    load() {},
    stop() {
      stops++;
    },
    play: async () => true,
  };
  let pause = async () => 57;
  const imports = {
    addFonts: async () => {},
    addSheet: async () => {},
    served: () => true,
    handSoundTo() {},
    comparisonSound: () => comparison,
    engineMixer: () => null,
    configChange: () => null,
    colourChanges: () => [],
    workingChange: () => null,
    viewChange: () => null,
    secondsOf: (n: number) => n / 30,
    frameOf: (t: number) => Math.round(t * 30),
    stageRoot: () => 'https://example.test/',
    openEngine: async (_canvas: unknown, callback: typeof report) => {
      report = callback;
      return {
        ask: async () => ({ answer: { diagnostics: [], rate: { num: 30, den: 1 }, duration: 10 } }),
        play: (frame: number, _follow: string[], playId: number) => {
          frames.push(frame);
          ids.push(playId);
        },
        pause: () => pause(),
      };
    },
  };
  runInNewContext(bridge('../../runtime/engine-stage.ts'), {
    module: {},
    require: () => imports,
    URL,
    URLSearchParams,
    window: { origin: 'null', nsh: { postMessage: send } },
    document: { baseURI: 'https://example.test/runtime/engine-stage.html', getElementById: () => ({}) },
    fetch: async () => ({ text: async () => '', json: async () => ({ entry: 'cards', files: {} }) }),
    addEventListener: (event: string, cb: typeof receive) => {
      if (event === 'message') receive = cb;
    },
  });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  await flush();
  assert.equal(s.p.ready(), true, JSON.stringify(replies));
  assert.ok(!replies.some((r) => r.type === 'error'), JSON.stringify(replies));
  s.play();
  await flush();
  report({ moga: 'time', frame: 56 });
  report({ moga: 'time', frame: 57 });
  assert.equal(s.playhead(), 56 / 30);
  s.p.load();
  s.p.load();
  await flush();
  assert.equal(replies.filter((r) => r.type === 'loaded').length, 2);
  assert.deepEqual(frames, [0, 57]);
  assert.ok(ids[1]! > ids[0]!);
  const count = replies.length;
  report({ moga: 'time', frame: 99, playId: ids[0] });
  report({ moga: 'ended', frame: 300, playId: ids[0] });
  assert.equal(replies.length, count);
  report({ moga: 'time', frame: 57, playId: ids[1] });
  assert.deepEqual(replies.at(-1), { type: 'time', t: 57 / 30, playId: ids[1] });
  // This one passed the engine page before the restart but was still in the port.
  s.p.onMessage(JSON.stringify({ type: 'ended', playId: ids[0] }), port);
  assert.equal(s.playing(), true);
  s.p.releaseStage(port);
  const replacement = s.mount();
  replacement.onLoaded({ fps: 30, duration: 10 });
  report({ moga: 'time', frame: 88 });
  report({ moga: 'ended', frame: 300 });
  assert.equal(s.playing(), true);
  s.play(false);
  assert.equal(s.playhead(), 57 / 30);
  // Drive the retired page alone. Resolve the old sound and pause after a new play or seek.
  const post = (m: object) => receive({ data: JSON.stringify(m) });
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const sound = deferred<boolean>();
  const paused = deferred<number>();
  comparison.play = () => sound.promise;
  pause = () => paused.promise;
  const priorStops = stops;
  post({ type: 'play', t: 1, playId: 70 });
  post({ type: 'pause' });
  comparison.play = async () => true;
  post({ type: 'play', t: 2, playId: 71 });
  await flush();
  const before = replies.length;
  sound.resolve(true);
  paused.resolve(99);
  await flush();
  assert.equal(stops, priorStops + 1);
  assert.deepEqual(frames, [0, 57, 60]);
  assert.equal(replies.length, before);
  const oldPause = deferred<number>();
  pause = () => oldPause.promise;
  post({ type: 'pause' });
  post({ type: 'frame', t: 4, request: 81 });
  await flush();
  oldPause.resolve(1);
  await flush();
  assert.deepEqual(replies.at(-1), { type: 'shown', t: 4, request: 81 });
  post({ type: 'pause' });
  await flush();
  assert.deepEqual(replies.at(-1), { type: 'time', t: 4, playId: 71 });
  const late = deferred<boolean>();
  comparison.play = () => late.promise;
  post({ type: 'play', t: 3, playId: 72 });
  post({ type: 'frame', t: 5, request: 82 });
  await flush();
  late.resolve(true);
  await flush();
  assert.deepEqual(frames, [0, 57, 60]);
  assert.deepEqual(replies.at(-1), { type: 'shown', t: 5, request: 82 });
  s.close();
});

test('native load already compiling when replaced keeps its own sequence', () => {
  const s = studio();
  s.play();
  s.time(56);
  s.time(57);
  s.p.load();
  const first = s.last()!.seq!;
  s.p.load();
  const second = s.last()!.seq!;
  assert.ok(second > first);
  const count = s.sent.length;
  s.renderer.onLoaded({ seq: first, fps: 30, duration: 10 });
  assert.equal(s.sent.length, count);
  s.renderer.onLoaded({ seq: second, fps: 30, duration: 10 });
  assert.deepEqual(s.last(), { type: 'play', t: 57 / 30 });
  s.close();
});

test('a written tune covers the old document until the load carrying the write is drawn', async () => {
  for (const end of ['drawn', 'page gone', 'refused']) {
    const s = studio();
    s.p.tune('title', 'x', 40);
    let write!: (ok: boolean) => void;
    let settled = false;
    const back = s.p.untune(new Promise<boolean>((done) => (write = done))).then(() => (settled = true));
    // As a TSX write lands: the tree and its reload come first, then the write's promise.
    if (end !== 'refused') {
      s.revision.set(1);
      s.p.load();
    }
    const count = s.sent.length;
    write(end !== 'refused');
    await new Promise((done) => setImmediate(done));
    const untunes = () => s.sent.slice(count).filter((m) => m.type === 'tune' && m.tune === null).length;
    if (end !== 'refused') {
      assert.equal(untunes(), 0, 'the stage still draws the document from before the write');
      assert.equal(settled, false);
    }
    if (end === 'drawn') s.ready();
    else if (end === 'page gone') s.close();
    await back;
    assert.equal(untunes(), end === 'page gone' ? 0 : 1, end);
  }
});

test('a pause holds the frame the stage drew last, heard of or not, and the playhead goes to it (#2776)', async () => {
  for (let seed = 1; seed <= 40; seed++) {
    let state = seed;
    const random = (below: number) => (state = (state * 48271) % 2147483647) % below;
    const s = studio();
    s.playhead.set(1);
    s.settle();
    for (let round = 0; round < 12; round++) {
      const why = `seed ${seed}, round ${round}`;
      s.play();
      let heard = Math.round(s.playhead() * 30);
      for (let n = 1 + random(6); n > 0; n--) s.time(++heard, 5 + random(60));
      // drawn, and not heard of yet
      const drawn = heard + random(3);
      const byHand = random(3) === 0;
      if (byHand) s.feedback.seek((heard - 1) / 30);
      s.playing.set(false);
      s.settle(random(2) === 0);
      const ask = s.last()!;
      assert.equal(ask.held ?? false, !byHand, why);
      if (byHand) {
        assert.equal(ask.t, (heard - 1) / 30, why);
        continue;
      }
      assert.equal(ask.t, heard / 30, why);
      const moved = random(3) === 0;
      if (moved) {
        // elsewhere and back to the frame the pause named, before the stage has answered
        for (const t of [0, ask.t!]) {
          s.playhead.set(t);
          s.settle();
        }
        assert.equal(s.last()!.held, undefined, why);
      }
      s.p.onMessage(JSON.stringify({ type: 'shown', request: ask.request, t: drawn / 30 }));
      assert.equal(s.playhead(), moved ? ask.t : drawn / 30, why);
      if (s.playhead() !== ask.t) s.settle();
      assert.equal(s.last()!.t, s.playhead(), why);
    }
  }
});
