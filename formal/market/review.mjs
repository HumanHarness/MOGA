import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { followedBoxes } from '../../core/preview-boxes.ts';
import { sourceFiles } from '../../ops/engine-preview.ts';
import { marketStageTarget, readLayer } from '../../studio/features/market-stage-target.ts';
import { drawerScript } from '../../test/page-drawer.ts';

// Execute the real controller up to the JSX boundary. Fake time and the WebView only.
function fragment(file, start, end, prefix = '', suffix = '') {
  const text = readFileSync(new URL('../../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const a = text.indexOf(start);
  const b = end ? text.indexOf(end, a) : text.length;
  assert.ok(a >= 0 && b > a, file);
  return stripTypeScriptTypes(prefix + text.slice(a, b) + suffix);
}
/** A phone's app: neither the web version nor a desktop. */
const PHONE = { WEB: false };
const body = fragment('studio/features/market-stage.tsx', '  let web: WebViewRef', '  const meta =');
const item = { package: { name: '@moga/backgrounds' }, kind: 'layer', name: 'dot-field' };
function mount(i = item, native = false, detail = {}, frames = {}) {
  const cleanup = [],
    posts = [],
    timers = new Set(),
    asks = [];
  let active;
  function signal(value) {
    const listeners = new Set();
    const read = () => {
      if (active) listeners.add(active);
      return value;
    };
    read.set = (next) => {
      if (Object.is(value, next)) return;
      value = next;
      for (const run of listeners) run();
    };
    cleanup.push(() => listeners.clear());
    return read;
  }
  function effect(fn) {
    let stop;
    function run() {
      stop?.();
      const prev = active;
      active = run;
      stop = fn();
      active = prev;
    }
    run();
    cleanup.push(() => stop?.());
  }
  const mode = signal('light');
  const splashDone = signal(true);
  const api = runInNewContext(
    '(function(){' +
      body +
      `
    web = view;
    return { ready, phase, completed, failed, content, message, own, doc, idle: () => drawing === undefined && pending === undefined };
  })()`,
    {
      view: { postMessage: (data) => posts.push(JSON.parse(data)) },
      signal,
      effect,
      mode,
      cleanup: (fn) => cleanup.push(fn),
      tr: (key) => key,
      marketStageTarget,
      readLayer,
      splashDone,
      WEB: !native,
      ...frames,
      native: () => native,
      html: signal('stage'),
      rpc: () => new Promise((resolve, reject) => asks.push((error) => (error ? reject(error) : resolve({ doc: {}, tokens: {} })))),
      props: { i, ...detail },
      base: () => '',
      here: () => ({ run: (fn) => fn() }),
      fetch: () => new Promise((resolve, reject) => asks.push((error) => (error ? reject(error) : resolve({ ok: true, text: () => 'html' })))),
      answerAsk: (m, post) => asks.push(() => post({ type: 'fetched', id: m.id })),
      ownTime: () => ({ at: signal(0), playing: signal(true), length: signal(0), time: { fps: () => 30 } }),
      setInterval: (fn) => timers.add(fn) && fn,
      clearInterval: (fn) => timers.delete(fn),
    },
  );
  return {
    ...api,
    splashDone,
    mode,
    timers,
    posts,
    asks,
    send: (m) => api.message(JSON.stringify(m)),
    dispose: () =>
      cleanup
        .splice(0)
        .reverse()
        .forEach((fn) => fn()),
  };
}
test('web, phone and native routing', () => {
  for (const kind of ['component', 'composition', 'layer']) {
    const i = { ...item, kind };
    for (const [web, native] of [
      [true, false],
      [false, true],
      [false, false],
    ]) {
      const route = marketStageTarget(i, web, native);
      assert.equal(route.engine, native || web);
      assert.equal(route.page, web ? 'engine-stage' : 'stage');
      assert.equal(route.target.item, (kind === 'layer' ? 'component' : kind) + ':' + i.name);
    }
  }
});
const ops = [
  'theme',
  'loaded',
  'lateLoaded',
  'lateError',
  'shown',
  'tick',
  'fetch',
  'switch',
  'fail',
  'lateShown',
  'reload',
  'seek',
  'htmlFailure',
  'lateHtmlFailure',
];
test('seeded market operations, release timers and drop answers after switching', () => {
  const seed = Number(process.env.SEED ?? 2296);
  let random = seed,
    stage,
    seq;
  function open() {
    stage = mount();
    stage.send({ type: 'hello' });
    seq = 1;
  }
  function close() {
    const count = stage.posts.length;
    stage.dispose();
    assert.ok(stage.idle());
    assert.equal(stage.timers.size, 0);
    for (const reply of stage.asks) reply();
    assert.equal(stage.posts.length, count);
  }
  open();
  for (let i = 0; i < 512; i++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const op = ops[Math.floor((random / 2 ** 32) * ops.length)];
    const label = 'SEED=' + seed + ' step=' + i + ' ' + op;
    const ready = stage.ready();
    const failed = stage.failed();
    const frame = stage.posts.findLast((m) => m.type === 'frame');
    switch (op) {
      case 'theme':
        seq++;
        stage.mode.set(stage.mode() === 'light' ? 'dark' : 'light');
        if (failed) stage.send({ type: 'hello' });
        assert.equal(stage.posts.at(-1).seq, seq, label);
        assert.equal(stage.ready(), false, label);
        break;
      case 'loaded':
        stage.send({ type: 'loaded', seq, duration: 3 });
        break;
      case 'lateLoaded':
      case 'lateError':
        stage.send({ type: op === 'lateLoaded' ? 'loaded' : 'error', seq: seq - 1, message: 'old' });
        assert.equal(stage.ready(), ready, label);
        assert.equal(stage.failed(), failed, label);
        break;
      case 'shown':
        if (frame) stage.send({ ...frame, type: 'shown' });
        break;
      case 'lateShown':
        stage.send({ type: 'shown', seq: seq - 1, request: frame?.request });
        break;
      case 'reload':
        if (!failed) {
          stage.send({ type: 'hello' });
          seq++;
        }
        break;
      case 'seek':
        stage.own.at.set(i / 30);
        break;
      case 'fail':
        if (ready && frame) stage.send({ ...frame, type: 'error', message: 'failed' });
        else stage.send({ type: 'error', seq, message: 'load failed' });
        break;
      case 'htmlFailure':
        stage.send({ type: 'unplayable', html: true, seq, failed: true });
        assert.equal(stage.ready(), false, label);
        break;
      case 'lateHtmlFailure':
        stage.send({ type: 'unplayable', html: true, seq: seq - 1 });
        assert.equal(stage.ready(), ready, label);
        assert.equal(stage.failed(), failed, label);
        break;
      case 'tick':
        for (const tick of stage.timers) tick();
        break;
      case 'fetch':
        stage.send({ type: 'fetch', id: i });
        break;
      case 'switch':
        close();
        open();
        break;
    }
    assert.equal(stage.timers.size, Number(stage.ready()), label);
    if (!stage.ready()) assert.ok(stage.idle(), label);
    if (stage.failed()) assert.equal(stage.ready(), false, label);
  }
  close();
});
test('loading follows the current layer until first paint and ignores late progress', () => {
  const s = mount();
  s.send({ type: 'hello' });
  assert.equal(s.phase(), 'start');
  s.send({ type: 'loading', seq: 1, phase: 'source' });
  assert.equal(s.phase(), 'source');
  assert.equal(s.completed(), 1);
  s.send({ type: 'loading', seq: 1, phase: 'fonts' });
  assert.equal(s.completed(), 2);
  s.send({ type: 'loading', seq: 1, phase: 'compile' });
  s.send({ type: 'loading', seq: 1, phase: 'source' });
  assert.equal(s.completed(), 3);
  s.send({ type: 'loading', seq: 1, phase: 'draw' });
  assert.equal(s.phase(), 'draw');
  assert.equal(s.timers.size, 0);
  s.mode.set('dark');
  s.send({ type: 'loading', seq: 1, phase: 'draw' });
  assert.equal(s.phase(), 'start');
  s.send({ type: 'loaded', seq: 2, duration: 4.5 });
  s.send({ type: 'loading', seq: 2, phase: 'source' });
  assert.equal(s.phase(), 'start');
  assert.equal(s.ready(), true);
  s.dispose();
  assert.equal(s.timers.size, 0);
});

test('a 4.5 second preview at 30 fps wraps after frame 134', () => {
  const s = mount();
  s.send({ type: 'hello' });
  s.send({ type: 'loaded', seq: 1, duration: 4.5, t: 0 });
  const [tick] = s.timers;
  for (let n = 1; n <= 270; n++) {
    tick();
    const frame = s.posts.at(-1);
    assert.equal(frame.type, 'frame');
    assert.equal(Math.round(frame.t * 30), n % 135);
    s.send({ ...frame, type: 'shown' });
  }
  s.dispose();
});

function playing() {
  const s = mount();
  s.send({ type: 'hello' });
  s.send({ type: 'loaded', seq: 1, duration: 2 });
  assert.equal(s.posts.at(-1).type, 'frame');
  return s;
}
test('failed frame releases playback timer', () => {
  const s = playing();
  s.send({ ...s.posts.at(-1), type: 'error', message: 'draw failed' });
  assert.equal(s.failed(), 'draw failed');
  assert.equal(s.timers.size, 0);
});
test('late frame failure cannot replace the next theme', async () => {
  const draw = Promise.withResolvers();
  let deliver, answer;
  const listener = fragment('runtime/engine-stage.ts', "addEventListener('message'", 'void boot();');
  runInNewContext(listener, {
    leaving: false,
    boot: async () => ({}),
    addEventListener: (_, fn) => {
      deliver = fn;
    },
    handle: () => draw.promise,
    reply: (m) => {
      answer = m;
      s.send(m);
    },
  });
  const s = playing();
  const sent = s.posts.at(-1);
  deliver({ data: JSON.stringify(sent) });
  s.mode.set('dark');
  s.send({ type: 'loaded', seq: 2 });
  draw.reject(new Error('old draw'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(answer.seq, sent.seq);
  assert.equal(answer.request, sent.request);
  assert.equal(answer.message, 'old draw');
  assert.equal(s.failed(), '');
  s.dispose();
});
function transportState() {
  return { transport: 0, running: false, playId: undefined, loadGen: 0, t: 0, bare: false };
}

test('engine echoes the frame request and load sequence on success', async () => {
  const body = fragment('runtime/engine-stage.ts', 'async function handle(', "addEventListener('message'");
  const delayed = Promise.withResolvers();
  const started = Promise.withResolvers();
  let draws = 0;
  const handle = runInNewContext(fragment(stage, 'async function stop(', 'const comparison =') + body + 'handle', {
    ...transportState(),
    loadGen: 3,
    ready: {},
    draw: async () => {
      if (++draws === 2) {
        started.resolve();
        await delayed.promise;
      }
    },
    follow: [],
    reply: (m) => m,
  });
  const shown = await handle({ type: 'frame', t: 1, seq: 3, request: 19 });
  assert.deepEqual({ ...shown }, { type: 'shown', t: 1, seq: 3, request: 19 });
  const late = handle({ type: 'frame', t: 1.25, seq: 3, request: 20 });
  await started.promise;
  const latest = await handle({ type: 'frame', t: 1.5, seq: 3, request: 21 });
  delayed.resolve();
  assert.equal(await late, undefined);
  assert.deepEqual({ ...latest }, { type: 'shown', t: 1.5, seq: 3, request: 21 });
});
/** Values made in the other realm, as this one's. */
const plain = (v) => JSON.parse(JSON.stringify(v));
test('a second frame at the same time or a new load supersedes pending boxes and shown', async () => {
  const code =
    fragment(stage, 'async function reportBoxes(', '/** Every pickable') +
    fragment(stage, 'async function stop(', 'const comparison =') +
    fragment(stage, 'async function load(', "addEventListener('message'") +
    'handle';
  for (const replace of ['frame', 'load']) {
    const started = Promise.withResolvers();
    const delayed = Promise.withResolvers();
    const boot = Promise.withResolvers();
    const replies = [];
    const loads = [];
    let calls = 0;
    const handle = runInNewContext(code, {
      ...transportState(),
      ready: {},
      draw: async () => {},
      comparison: { load() {} },
      boot: () => boot.promise,
      source: async () => (loads.push('source'), null),
      follow: [{ scene: 'scene', layer: 'a' }],
      followedBoxes,
      boxesAt: async () => {
        if (++calls === 1) {
          started.resolve();
          return delayed.promise;
        }
        return [{ id: 'a', box: 'new' }];
      },
      reply: (m) => replies.push(m),
    });
    const frame = { type: 'frame', t: 1, request: 1, seq: 3 };
    const late = handle(frame);
    await started.promise;
    const next = handle(replace === 'frame' ? { ...frame, request: 2 } : { type: 'load', seq: 4, previewScale: 0.5, motion: 'off' });
    boot.resolve({ ask: async (m) => (loads.push(m), { answer: {} }) });
    await next;
    delayed.resolve([{ id: 'a', box: 'old' }]);
    await late;
    // the picked quality is known before anything of the source is read or drawn
    assert.deepEqual(plain(loads), replace === 'frame' ? [] : [{ op: 'quality', scale: 0.5, still: true }, 'source']);
    assert.deepEqual(
      replies.map((m) => [m.type, m.boxes?.[0]?.box ?? m.request]),
      replace === 'frame'
        ? [
            ['boxes', 'new'],
            ['shown', 2],
          ]
        : [],
    );
  }
});
test('disposed stage ignores delayed HTML', async () => {
  const s = mount();
  s.dispose();
  s.asks[0]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(s.content(), '');
});

test('only the outstanding draw releases the latest seek, including after recovery', () => {
  const s = playing();
  const first = s.posts.at(-1);
  s.own.at.set(0.5);
  s.mode.set('dark');
  s.send({ type: 'loaded', seq: 2 });
  const current = s.posts.at(-1);
  assert.equal(current.seq, 2);
  s.own.at.set(1);
  s.own.at.set(1.5);
  s.send({ ...first, type: 'shown' });
  assert.equal(s.posts.at(-1), current);
  s.send({ type: 'shown', request: current.request });
  const next = s.posts.at(-1);
  assert.equal(next.t, 1.5);
  s.send({ ...current, type: 'error', message: 'duplicate' });
  assert.equal(s.failed(), '');
  s.own.at.set(1.75);
  s.send({ ...next, type: 'error', message: 'failed' });
  s.send({ type: 'loaded', seq: 2 });
  assert.ok(s.idle());
  assert.equal(s.ready(), false);
  s.mode.set('light');
  s.send({ type: 'hello' });
  s.send({ type: 'loaded', seq: 3 });
  s.send({ ...next, type: 'error', message: 'late' });
  assert.equal(s.failed(), '');
  assert.equal(s.posts.at(-1).seq, 3);
  assert.equal(s.timers.size, 1);
  s.dispose();
});

test('same name in another package has independent replies and disposal', async () => {
  const a = playing();
  const b = mount({ ...item, package: { name: '@other/backgrounds' } });
  b.send({ type: 'hello' });
  assert.equal(b.posts[0].package, '@other/backgrounds');
  b.send({ type: 'loaded', seq: 1 });
  a.dispose();
  a.send({ ...a.posts.at(-1), type: 'error', message: 'late' });
  a.asks[0](new Error('gone'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(a.failed(), '');
  assert.equal(b.timers.size, 1);
  b.dispose();
});

test('desktop and phone documents keep untagged frames', async () => {
  for (const native of [true, false]) {
    const s = mount({ ...item, kind: 'component' }, native, {}, native ? {} : PHONE);
    s.send({ type: 'hello' });
    if (!native) {
      s.asks[0]();
      await new Promise((resolve) => setImmediate(resolve));
    }
    s.send({ type: 'loaded', seq: native ? 1 : undefined });
    assert.deepEqual(s.posts.at(-1), { type: 'frame', t: 0 });
    s.send({ type: 'error', message: 'failed' });
    s.send({ type: 'loaded' });
    assert.equal(s.timers.size, 0);
    s.dispose();
    assert.equal(s.timers.size, 0);
  }
  const old = mount({ ...item, kind: 'component' }, false, {}, PHONE);
  old.dispose();
  old.asks[0]();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(old.doc(), null);
});

const stage = 'runtime/engine-stage.ts';
const faces = 'runtime/stage-faces.ts';
test('source files follow a relative icon import inside a package', () => {
  const files = new Map([
    ['moga.json', '{}'],
    [
      'compositions/demo.tsx',
      "import Button from '@moga/m3e-ui/icon-button.tsx';\nexport default <Composition id='demo' width={80} height={80} fps={30} duration={1}><Button id='b' /></Composition>;",
    ],
  ]);
  files.set('packages/@moga/m3e-ui/icon-button.tsx', "import Icon from './icon.tsx';\nexport default <Group id='button'><Icon id='i' /></Group>;");
  files.set('packages/@moga/m3e-ui/icon.tsx', "export default <Rect id='heart' w={24} h={24} />;");
  const root = path.resolve('preview');
  const got = sourceFiles(path.join(root, 'compositions/demo.tsx'), { root, read: (key) => files.get(key) });
  assert.ok(Object.entries(got.files).some(([k, v]) => k.endsWith('/m3e-ui/icon.tsx') && v.includes('heart')));
});
test('Saira bytes reach the engine, absent package fonts never fetch from a project', async () => {
  const root = path.resolve('engine/library/industrial-ui');
  const folder = fragment('ops/packages.ts', 'function folderFiles', 'export const hashesOf');
  const fonts = runInNewContext(folder + fragment('ops/market-source.ts', 'function marketFonts', '/** The item') + 'marketFonts()', {
    fs,
    path,
    Buffer,
    sourceDir: () => root,
  });
  assert.deepEqual(Object.keys(fonts.files), ['saira.woff2']);
  const add = runInNewContext(fragment(faces, 'const sheetsAdded', "/** The stage's faces").replace('export async', 'async') + 'addSheet', { atob });
  const calls = [];
  await add(
    {
      ask: async (m, bytes) => {
        if (m.op === 'faces') {
          assert.match(m.css, /url\(saira.woff2\)/);
          return { answer: ['./saira.woff2', '../outside.ttf', 'https://example.invalid/font.ttf'].map((url) => ({ url, family: 'IU Saira', ranges: [] })) };
        }
        calls.push(Buffer.from(bytes));
      },
    },
    'preview.tsx',
    fonts,
  );
  assert.deepEqual(calls, [fs.readFileSync(path.join(root, 'saira.woff2'))]);
});
test('Home and an open project forward the same package query under their own base', async () => {
  const bridge = fragment('studio/features/stage-asks.ts', 'const kept', '/**\n * The media for a stage').replace('export function', 'function');
  for (const prefix of ['', '/p/open']) {
    let url;
    const ask = runInNewContext(bridge + 'answerAsk', {
      base: () => prefix,
      fetch: async (u) => {
        url = u;
        return new Response('{}');
      },
      base64: (b) => Buffer.from(b).toString('base64'),
    });
    const source = runInNewContext(fragment(stage, 'async function source(', '/** Compiles the files') + 'source', {
      shown: { ...marketStageTarget(item, true, false).target, theme: 'dark' },
      URLSearchParams,
      fetch: (u) => new Promise((resolve) => ask({ id: 1, url: u.slice(3) }, (m) => resolve(new Response(Buffer.from(m.data, 'base64'))))),
    });
    assert.equal(await source({}, () => false), false);
    assert.equal(url, prefix + '/api/engine-source?package=%40moga%2Fbackgrounds&item=component%3Adot-field&theme=dark');
  }
});
test('built stage registers Latin once, then only the additional subset for a second source', async () => {
  const helpers = await import('../../runtime/stage-fonts.ts');
  const requests = [];
  const add = runInNewContext(
    fragment(faces, 'const sheetsAdded').replaceAll('export async', 'async').replaceAll('import.meta.url', 'document.baseURI') + 'addFonts',
    {
      ...helpers,
      URL,
      document: { baseURI: 'https://example.test/runtime/engine-stage.html' },
      served: () => false,
      fetch: async (url) => {
        requests.push(new URL(url).pathname);
        return new Response(String(url).endsWith('/stage.html') ? '<link rel="stylesheet" crossorigin href="/assets/stage.css">' : 'bytes');
      },
    },
  );
  const added = [];
  const engine = {
    ask: async (m) => {
      if (m.op === 'faces')
        return {
          answer: [
            { family: 'Roboto', ranges: [[0, 255]], url: 'latin.woff2' },
            { family: 'Noto', ranges: [[0x4e00, 0x9fff]], url: 'cn.woff2' },
          ],
        };
      added.push(m.family);
    },
  };
  await add(engine, [], { 'button.tsx': 'Get started' });
  assert.deepEqual(added, ['Roboto']);
  await add(engine, [], { 'button.tsx': 'Get started', 'next.tsx': '新' });
  assert.deepEqual(added, ['Roboto', 'Noto']);
  assert.deepEqual(requests, ['/runtime/stage.html', '/assets/stage.css', '/assets/latin.woff2', '/assets/cn.woff2']);
});
test('dot-field and longer clips reserve space through whole seconds and minutes', () => {
  const format = fragment('studio/features/market-items.tsx', 'export function lengthOf', '/** The peaks').replace('export function', 'function');
  const width = fragment('studio/features/market-player.tsx', 'function timeWidth', '/** ▶');
  const { lengthOf, timeWidth } = runInNewContext(format + width + '({lengthOf,timeWidth})');
  for (const duration of [5, 9.9, 10, 59.99, 60, 601, 6000, 36000]) {
    const reserved = timeWidth(duration);
    for (const t of [0, 0.1, 3.9, 4, 4.1, 4.99, 5, 9.9, 10, 59.99, 60, 600, duration]) {
      if (t > duration) continue;
      const label = lengthOf(t) + ' / ' + lengthOf(duration);
      assert.ok(label.length * 7 <= reserved, label);
    }
  }
});

function openDetail() {
  let timer;
  let releases = 0;
  let cleanup;
  const body = fragment('studio/features/market-item-detail.tsx', '  const closing = signal(false);', '  return (');
  const detail = runInNewContext(body + '({ back: retire, closing, onDraw })', {
    signal: (v) =>
      Object.assign(() => v, {
        set: (next) => {
          v = next;
        },
      }),
    sounding: () => false,
    props: { register() {}, onClose: () => releases++ },
    cleanup: (f) => {
      cleanup = f;
    },
    setTimeout: (f) => (timer = f),
    clearTimeout: () => {
      timer = undefined;
    },
  });
  const s = mount(item, false, detail);
  s.send({ type: 'hello' });
  return { ...s, ...detail, releases: () => releases, timeout: () => timer?.(), cleanup };
}

test('Back during the first draw hides the detail and waits for its own load before release', () => {
  for (const type of ['loaded', 'error']) {
    const s = openDetail();
    s.send({ type: 'loading', phase: 'draw', seq: 1 });
    s.back();
    assert.equal(s.closing(), true);
    s.mode.set('dark');
    s.send({ type, seq: 0, message: 'old' });
    assert.equal(s.releases(), 0);
    s.send({ type, seq: 1, message: 'failed' });
    assert.equal(s.releases(), 1);
    assert.deepEqual(
      s.posts.map((m) => m.type),
      ['load'],
    );
    assert.equal(s.timers.size, 0);
    s.dispose();
    s.cleanup();
    s.timeout();
    assert.equal(s.releases(), 1);
  }
});

test('Back during fetch releases immediately and a lost draw cannot retain a hidden detail forever', () => {
  const fetching = openDetail();
  fetching.back();
  assert.equal(fetching.releases(), 1);
  const lost = openDetail();
  lost.send({ type: 'loading', phase: 'draw', seq: 1 });
  lost.back();
  lost.timeout();
  assert.equal(lost.releases(), 1);
});

test('a painted load skips only its matching time and Back drops a queued seek', () => {
  const s = openDetail();
  s.send({ type: 'loaded', seq: 1, t: 0, duration: 2 });
  assert.equal(s.posts.length, 1);
  s.own.at.set(1);
  const frame = s.posts.at(-1);
  assert.equal(frame.t, 1);
  s.own.at.set(1.5);
  s.back();
  s.send({ ...frame, type: 'shown', request: 999 });
  assert.equal(s.releases(), 0);
  s.send({ ...frame, type: 'shown' });
  assert.equal(s.releases(), 1);
  assert.equal(s.posts.length, 2);
  s.dispose();
  s.cleanup();
});

test('the package load brackets its first engine draw so Back can release without replaying it', async () => {
  const s = openDetail();
  const painting = Promise.withResolvers();
  const done = Promise.withResolvers();
  const load = runInNewContext(
    fragment(stage, 'async function stop(', 'const comparison =') + fragment(stage, 'const soundTrack', 'async function handle(') + 'load',
    {
      ...transportState(),
      comparison: { load() {} },
      boot: async () => ({ ask: async ({ op }) => ({ answer: op === 'meta' ? { rate: { num: 30, den: 1 }, duration: 2 } : null }) }),
      source: async () => ({}),
      draw: () => {
        painting.resolve();
        return done.promise;
      },
      requestAnimationFrame: (f) => f(),
      setTimeout,
      clearTimeout,
      reply: s.send,
    },
  );
  const loaded = load(s.posts[0]);
  await painting.promise;
  s.back();
  assert.equal(s.releases(), 0);
  done.resolve();
  await loaded;
  assert.equal(s.releases(), 1);
  assert.equal(s.posts.length, 1);
  s.dispose();
  s.cleanup();
});

test('a layer loaded behind the launch animation stays at zero until the Studio is visible', () => {
  for (const close of [false, true]) {
    let closing = false;
    const s = mount(item, false, { closing: () => closing });
    s.splashDone.set(false);
    s.send({ type: 'hello' });
    s.send({ type: 'loaded', seq: 1, t: 0, duration: 4.5 });
    assert.equal(s.timers.size, 0);
    closing = close;
    s.splashDone.set(true);
    assert.equal(s.timers.size, close ? 0 : 1);
    s.dispose();
  }
});

test('fresh and cached opens present frame zero before ticking, and cancel pending paints', () => {
  for (const closeAt of [0, 1, 2, 3]) {
    const paints = new Set();
    const s = mount(
      item,
      false,
      {},
      {
        requestAnimationFrame: (fn) => paints.add(fn) && fn,
        cancelAnimationFrame: (fn) => paints.delete(fn),
      },
    );
    s.send({ type: 'hello' });
    s.send({ type: 'loaded', seq: 1, t: 0, duration: 4.5 });
    for (let i = 0; i < closeAt; i++) {
      assert.equal(s.own.at(), 0);
      assert.equal(s.timers.size, 0);
      const [paint] = paints;
      paints.delete(paint);
      paint(i * 17);
    }
    if (closeAt === 3) {
      assert.equal(s.posts.length, 1);
      [...s.timers][0]();
      assert.equal(s.posts.at(-1).t, 1 / 30);
    }
    s.dispose();
    assert.equal(paints.size + s.timers.size, 0);
  }
});

test('reuse only verified public sources of the same version, layer and theme, with bounded storage', async (t) => {
  const entries = new Map();
  const cache = {
    match: async (key) => entries.get(key)?.clone(),
    put: async (key, value) => entries.set(key, value),
    keys: async () => [...entries.keys()],
    delete: async (key) => entries.delete(key),
  };
  const card = { visibility: 'public', listed: true, hash: 'a' };
  const url = '/api/engine-source?package=p&item=component%3Aa&theme=dark';
  const before = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'caches', before);
    else delete globalThis.caches;
  });
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: {
      open: async (name) => {
        assert.equal(name, 'moga-market-source-v2');
        return cache;
      },
    },
  });
  let calls = 0,
    actual = 'a',
    status = 200;
  t.mock.method(globalThis, 'fetch', async () => new Response(String(++calls), { status, headers: { 'x-moga-preview-hash': actual } }));
  const read = async (c = card, u = url) => (await readLayer(c, u, {})).text();
  assert.equal(await read(), '1');
  assert.equal(await read(), '1');
  await read(card, url.replace('dark', 'light'));
  await read(card, url.replace('3Aa', '3Ab'));
  await read({ ...card, visibility: 'private' });
  await read({ ...card, listed: false });
  assert.equal(calls, 5);
  card.hash = 'b';
  await read();
  actual = 'b';
  status = 503;
  await read();
  status = 200;
  assert.equal(await read(), '8');
  assert.equal(await read(), '8');
  for (let n = 0; n < 12; n++) await read(card, url + '&n=' + n);
  await new Promise((r) => setImmediate(r));
  assert.equal(entries.size, 8);
  cache.match = async () => {
    throw Error('unavailable');
  };
  assert.equal(await read(), '21');
});

test('HTML failure releases loading and playback, old events cannot stop a new layer', () => {
  for (const ready of [true, false]) {
    const s = ready ? playing() : mount();
    if (!ready) s.send({ type: 'hello' });
    s.send({ type: 'unplayable', seq: 1, request: 999, html: true });
    s.send({ type: 'unplayable', seq: 1 });
    assert.equal(s.failed(), '');
    s.send({ type: 'unplayable', html: true, seq: 1 });
    assert.equal(s.failed(), 'market.preview.htmlUnsupported');
    assert.equal(s.timers.size, 0);
    assert.ok(s.idle());
    s.send({ type: 'loaded', seq: 1 });
    assert.equal(s.ready(), false);
    s.mode.set('dark');
    s.send({ type: 'hello' });
    s.send({ type: 'loaded', seq: 2 });
    s.send({ type: 'unplayable', html: true, seq: 1 });
    assert.equal(s.failed(), '');
    assert.ok(s.ready());
    s.send({ ...s.posts.at(-1), type: 'error', message: 'market.preview.htmlFailed' });
    assert.equal(s.failed(), 'market.preview.htmlFailed');
    assert.equal(s.timers.size, 0);
    s.dispose();
  }
});

test('only the reviewed package page passes and only its exact path opens without a URL', async () => {
  const { createHash } = await import('node:crypto');
  const { deviceDocument } = await import('../../runtime/engine-pages.ts');
  const root = path.resolve('engine/library/product-ui');
  const folder = fragment('ops/packages.ts', 'function folderFiles', 'export const hashesOf');
  const read = runInNewContext(folder + fragment('ops/market-source.ts', 'function marketDevice', '/** The sandbox') + 'marketDevice', {
    fs,
    path,
    TextDecoder,
    sourceDir: () => root,
    sha: (html) => createHash('sha256').update(html).digest('hex'),
  });
  const html = read();
  assert.ok(html?.startsWith('<!doctype html>'));
  const src = 'packages/@moga/product-ui/pages/device-3d.html';
  const doc = deviceDocument(src, html, 'clock()');
  assert.ok(doc.indexOf("default-src 'none'") < doc.indexOf('<script>'));
  assert.ok(doc.includes("base-uri 'none'"));
  for (const path of ['../' + src, '/' + src, src + '?x', 'https://example.org', 'data:,x', 'blob:x', '__proto__'])
    assert.throws(() => deviceDocument(path, html, ''));
  assert.throws(() => deviceDocument(src, '', ''));
});

test('market draws wait for HTML and fail closed without consulting the project', async () => {
  const body = fragment('runtime/engine-serve.ts', '  const draw = async (at: At)', "// the preview's own bake");
  const page = { key: 'phone', frame: 2, owed: true };
  function run(pages, drawPages, wanted = [page]) {
    const calls = [];
    const draw = runInNewContext(body + 'draw', {
      lastAt: null,
      tries: 0,
      target: {},
      opts: { pages },
      media: { want() {} },
      playingNow: false,
      market: true,
      quality: {},
      shim: 'clock',
      queue: Promise.resolve(),
      drawPages,
      ask: async () => ({ answer: { pages: calls.length ? [] : wanted } }),
      engine: { handPage: (...args) => calls.push(args) },
    });
    return { calls, done: draw({ frame: 2 }) };
  }
  await assert.rejects(run('none').done, /htmlUnsupported/);
  await assert.rejects(run('server').done, /htmlUnsupported/);
  await assert.rejects(run('canvas', async () => ({ drawn: [], errors: [{}] })).done, /htmlFailed/);
  await run('none', undefined, []).done;
  const pending = Promise.withResolvers();
  const { calls, done } = run('canvas', async (pages, budget, shim) => {
    assert.equal(pages[0], page);
    assert.equal(shim, 'clock');
    return pending.promise;
  });
  assert.deepEqual(calls, []);
  pending.resolve({ drawn: [{ ...page, bitmap: 42 }], errors: [] });
  await done;
  assert.deepEqual(calls, [['phone', 2, 42]]);
});

test('packaged page drawer uses an opaque frame and cancels a pending clock on disposal', async () => {
  const body = drawerScript();
  const attrs = {};
  let iframe,
    removed = 0;
  const createElement = (tag) => {
    const el = { setAttribute: (k, v) => (attrs[k] = v), style: {}, getContext: () => ({}), appendChild() {}, remove: () => removed++ };
    if (tag === 'iframe') iframe = el;
    return el;
  };
  const drawer = runInNewContext(body + 'pageDrawer', {
    document: { createElement, body: { appendChild() {} }, addEventListener() {}, removeEventListener() {} },
    MessageChannel,
    AbortController,
    performance,
    setTimeout,
    clearTimeout,
  })(() => assert.fail('URL resolution'), 'clock()', '<!doctype html>');
  const wanted = { key: 'x', src: 'packages/@moga/product-ui/pages/device-3d.html', css: [80, 60], frame: 1, owed: true };
  const pending = drawer.draw([wanted], 5000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(attrs.sandbox, 'allow-scripts');
  assert.ok(iframe.srcdoc.includes("default-src 'none'"));
  drawer.dispose();
  assert.equal((await pending).errors.length, 1);
  assert.equal(removed, 2);
  assert.equal((await drawer.draw([wanted], 5000)).errors.length, 1);
});

test('a late or duplicate worker response closes every unclaimed bitmap', async () => {
  const me = {};
  const drawing = new Map();
  const handler = fragment('runtime/engine-worker.ts', 'me.onmessage = async', "  if ('moga' in m && m.moga === 'open')", '', '};');
  runInNewContext(handler, { me, drawing });
  let closed = 0;
  const reply = () => me.onmessage({ data: { moga: 'pages-drawn', id: 7, drawn: [{ bitmap: { close: () => closed++ } }], errors: [] } });
  let received = 0;
  drawing.set(7, () => received++);
  await reply();
  assert.deepEqual([received, closed, drawing.size], [1, 0, 0]);
  await reply();
  assert.equal(closed, 1);
});

test('a replaced drawer or failed transfer releases pixels and answers the worker', async () => {
  const body = fragment('runtime/engine-client.ts', "        if (m.moga === 'draw-pages')", "        if (m.moga === 'time'", '(m) => {', '}');
  for (const replace of [true, false]) {
    let closed = 0;
    const replies = [];
    const pending = Promise.withResolvers();
    const ctx = {
      drawer: {},
      shim: '',
      drawPages: () => pending.promise,
      worker: {
        postMessage: (m) => {
          if (m.drawn.length) throw new Error('transfer failed');
          replies.push(m);
        },
      },
    };
    const send = runInNewContext(body, ctx);
    send({ moga: 'draw-pages', id: 8, pages: [{ key: 'device' }] });
    if (replace) ctx.drawer = {};
    pending.resolve({ drawn: [{ bitmap: { close: () => closed++ } }], errors: [] });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(closed, 1);
    assert.equal(replies.length, 1);
    assert.equal(replies[0].id, 8);
    assert.equal(replies[0].errors[0].key, 'device');
  }
});

test('the device clock drops a late bitmap on timeout or a failed send', async () => {
  const body = drawerScript();
  for (const fail of [true, false]) {
    let closed = 0,
      dropped = 0;
    class Bitmap {
      close() {
        dropped++;
      }
    }
    const port = {
      close() {
        closed++;
      },
      postMessage() {
        if (fail) throw new Error('port closed');
      },
    };
    class Channel {
      port1 = port;
      port2 = { close() {} };
    }
    const createElement = () => ({
      style: {},
      setAttribute() {},
      getContext() {
        return {};
      },
      appendChild() {},
      remove() {},
    });
    const drawer = runInNewContext(body + 'pageDrawer', {
      document: { createElement, body: { appendChild() {} }, addEventListener() {}, removeEventListener() {} },
      MessageChannel: Channel,
      AbortController,
      ImageBitmap: Bitmap,
      performance,
      setTimeout,
      clearTimeout,
    })(() => assert.fail('URL resolution'), 'clock()', '<!doctype html>');
    const wanted = { key: 'x', src: 'packages/@moga/product-ui/pages/device-3d.html', css: [80, 60], width: 80, height: 60, frame: 1, owed: true };
    const answer = await drawer.draw([wanted], 1);
    assert.equal(answer.errors.length, 1);
    assert.equal(closed, 1);
    port.onmessage({ data: { frame: 1, bitmap: new Bitmap() } });
    assert.equal(dropped, 1);
    drawer.dispose();
  }
});

test('canvas-v1 binds a private channel and releases wrong, late and duplicate frames (seed 2389)', async () => {
  const body = drawerScript();
  let seed = 2389;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let i = 0; i < 48; i++) {
    const fault = next() % 7;
    let released = 0,
      iframe;
    class Bitmap {
      width = 80;
      height = 60;
      close() {
        released++;
      }
    }
    const port = {
      close() {},
      postMessage(m) {
        const bitmap = new Bitmap();
        const reply = (data) => port.onmessage({ data: { ...m, bitmap, ...data } });
        if (fault === 0) return reply({ frame: m.frame + 1 });
        if (fault === 1) return reply({ generation: m.generation + 1 });
        if (fault === 2) return reply({ width: 81 });
        if (fault === 3) {
          bitmap.height = 61;
          return reply({});
        }
        if (fault === 4) throw Error('transfer');
        if (fault === 5) return;
        reply({ generation: m.generation - 1 });
        reply({ bitmap: new Bitmap() });
      },
    };
    class Channel {
      port1 = port;
      port2 = { close() {} };
    }
    const createElement = (tag) => {
      const el = { style: {}, setAttribute() {}, getContext: () => ({}), appendChild() {}, remove() {} };
      if (tag === 'iframe') iframe = el;
      return el;
    };
    const { pageDrawer, captureHeader } = runInNewContext(body + ';({pageDrawer,captureHeader})', {
      document: { createElement, body: { appendChild() {} }, addEventListener() {}, removeEventListener() {} },
      performance,
      setTimeout,
      clearTimeout,
      AbortController,
      crypto,
      URL,
      window: { origin: 'https://host.example' },
      MessageChannel: Channel,
      ImageBitmap: Bitmap,
      OffscreenCanvas: class {
        transferToImageBitmap() {}
      },
    });
    const drawer = pageDrawer(() => assert.fail('resolver'), '', { src: 'card', html: captureHeader });
    const got = await drawer.draw([{ key: 'a', src: 'card', width: 80, height: 60, frame: next() % 300, fps: 30, css: [80, 60], owed: true }], 5);
    assert.equal(got.drawn.length, Number(fault === 6));
    assert.equal(released, Number(fault !== 4 && fault !== 5));
    drawer.dispose();
    const before = released;
    port.onmessage({ data: { bitmap: new Bitmap() } });
    assert.equal(released, before + 1);
    got.drawn[0]?.bitmap.close();
    if (i !== 0) continue;
    let connect,
      accepted = 0;
    // the page is in a frame of its own inside the one the drawer makes
    const page = iframe.srcdoc.split('<template>')[1].split('</template>')[0].replaceAll('&lt;', '<').replaceAll('&amp;', '&');
    const script = page.split('<script>')[1].split('</script>')[0];
    const parent = {};
    const window = { moga: { onFrame() {} }, __moga: {} };
    runInNewContext(script, {
      parent,
      window,
      Element: class {},
      requestAnimationFrame() {},
      addEventListener(_, fn) {
        connect = fn;
      },
      removeEventListener() {
        accepted++;
      },
    });
    const data = script.match(/e.data !== '([0-9-]+)'/)[1];
    const good = { source: parent, origin: 'null', ports: [{}], data };
    for (const bad of [{ source: {} }, { origin: 'https://other.example' }, { data: 'wrong' }, { ports: [] }]) connect({ ...good, ...bad });
    assert.equal(accepted, 0);
    connect(good);
    assert.equal(accepted, 1);
  }
});
