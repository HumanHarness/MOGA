// Both Studio bridges without a window (test/preview-playback.test.ts): the preview and its native stage, run from their
// source with what they import stood in for. The renderer supplies callbacks on a controlled clock.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { AT_START, moved } from '../studio/features/stage-clock.ts';
import { onThisComputer } from '../core/serve-info.ts';
import { stageTune } from '../studio/features/stage-tune.ts';

export function bridge(file: string) {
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
export type Command = { type: string; held?: boolean; request?: number; tune?: object | null; t?: number; seq?: number; playId?: number };

export function studio() {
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
  /** the operations asked of the server */
  const asked: string[] = [];
  const noop = () => undefined;
  let close: () => void = noop;
  const identity = (x: unknown) => x;
  const imports = {
    scoped: signal,
    ready: signal(false), // stage-ready.ts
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
    answerClock: (post: (m: object) => void) => post({ type: 'tick' }),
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
    // the desktop app's own server: its address has a key in it (server/serve-key.ts)
    server: () => `http://127.0.0.1:8790/k/${'0a'.repeat(16)}`,
    onThisComputer,
    rpc: async (name: string) => (asked.push(name), { budget: 6 }),
    base: () => '',
    noteStageFormat: noop,
    quietMenu: noop,
    stageFrame: noop,
    stageHtml: () => 'page',
    stageNames: noop,
    loadWhat: () => ({ composition: composition() }),
    playing,
    playhead,
    previewRevision: revision,
    activeTab: noop,
    duration: () => 10,
    timeline: () => ({ fps: 30 }),
    frameRate: () => 30,
    aloneSpan: span,
    comparing: noop,
    reference: noop,
    tsxShown: composition,
    previewMapping: noop,
    mode: noop,
    lang: noop,
    previewMotion: noop,
    previewScale: noop,
    soundPlays: noop,
    playFrom: noop,
    tick: noop,
    proxyFeedback: noop,
    unplayable: noop,
    letGoUnplayable: noop,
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
    asked,
    renderer,
    close: () => close(),
  };
}
