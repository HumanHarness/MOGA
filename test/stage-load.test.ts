// The stage answers every load (runtime/host.ts), so the preview never says "Loading the preview…" forever. Driven the
// way the web Studio's preview drives it (studio/features/preview.tsx): a frame, the document handed in with its media
// inlined. A video clip on the frame shown that cannot play (bytes that do
// not decode) or never arrives (a browser that defers media in a background tab, simulated by a MediaSource that never
// gets data) used to hold the answer back for good. Needs Chromium, so it runs in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, type Page } from 'playwright';
import { PNG } from 'pngjs';
import type { Doc, Layer } from '../core/types.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { createHandler } from '../server/http.ts';
import { jsonProject, tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const server = await listen(createStageHandler(ctx.project), 0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

const doc = (src: string) => ({
  version: 1,
  meta: { width: 320, height: 180, fps: 30, theme: 'light' },
  scenes: [
    {
      id: 'one',
      start: 0,
      end: 2,
      layers: [{ id: 'clip', type: 'video', props: { src, in: 0, start: 0, x: 160, y: 90, w: 320, h: 180 } }],
    },
  ],
});

type Answer = { type: string; seq?: number; message?: string };
/** A host page with the stage in a frame; `answers` collects what the stage says. */
async function host(): Promise<{ page: Page; stalled: string }> {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  // any page of the stage server's origin hosts the frame (a 404 is fine)
  await page.goto(`${base}/host`);
  await page.evaluate(() => {
    const w = window as unknown as { answers: Answer[]; send(m: object): void };
    w.answers = [];
    const f = document.createElement('iframe');
    f.id = 'stage';
    f.style.cssText = 'width:320px;height:180px;border:0';
    f.src = '/runtime/stage.html';
    addEventListener('message', (e) => e.source === f.contentWindow && w.answers.push(JSON.parse(e.data)));
    w.send = (m) => f.contentWindow!.postMessage(JSON.stringify(m), '*');
    document.body.appendChild(f);
  });
  await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'hello'));
  // a clip URL, made in the stage's own page, that never gets a byte (a MediaSource with no source buffer) and never errors
  const stalled = await page.evaluate(() => {
    const w = (document.getElementById('stage') as HTMLIFrameElement).contentWindow as Window & typeof globalThis;
    return w.URL.createObjectURL(new w.MediaSource());
  });
  return { page, stalled };
}

/** Loads the document with the playhead on the clip; resolves with the stage's answer to that load. */
async function load(page: Page, src: string, seq: number): Promise<Answer> {
  await page.evaluate(
    ({ d, seq }) => {
      const w = window as unknown as { send(m: object): void };
      w.send({ type: 'frame', t: 1 });
      w.send({ type: 'load', composition: 'clip', theme: 'light', seq, doc: d, tokens: {} });
    },
    { d: doc(src), seq },
  );
  const h = await page.waitForFunction(
    (seq) => (window as unknown as { answers: Answer[] }).answers.find((m) => (m.type === 'loaded' || m.type === 'error') && m.seq === seq),
    seq,
    { timeout: 10000 },
  );
  return (await h.jsonValue()) as Answer;
}

test('holding for original colours reveals the same paused video underneath the camera look', async () => {
  const { page } = await host();
  try {
    const bytes = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=64x64:d=1', '-c:v', 'libvpx', '-f', 'webm', 'pipe:1']);
    await page.evaluate(
      (src) => {
        const stage = (document.getElementById('stage') as HTMLIFrameElement).contentWindow!;
        Object.assign(stage, {
          mogaReferenceLook(video: HTMLVideoElement, _id: string, canvas: HTMLCanvasElement) {
            video.id = 'original';
            canvas.id = 'look';
            const g = canvas.getContext('2d')!;
            g.fillStyle = 'red';
            g.fillRect(0, 0, canvas.width, canvas.height);
          },
        });
        const w = window as unknown as { send(m: object): void };
        w.send({ type: 'load', reference: 'sample.webm', src, colour: 'logc4-awg4', seq: 9 });
      },
      'data:video/webm;base64,' + bytes.toString('base64'),
    );
    await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((a) => a.type === 'loaded' && a.seq === 9), undefined, {
      timeout: 10000,
    });
    const video = await page.frames()[1]!.waitForSelector('#original');
    await video.evaluate((v) => {
      (v as HTMLVideoElement).currentTime = 0.4;
    });
    for (const held of [true, false]) {
      await page.evaluate((held) => (window as unknown as { send(m: object): void }).send({ type: 'previewOriginal', held }), held);
      await page.frames()[1]!.waitForSelector('#look', { state: held ? 'hidden' : 'visible', timeout: 3000 });
      assert.deepEqual(await video.evaluate((v) => [v.isConnected, (v as HTMLVideoElement).paused, (v as HTMLVideoElement).currentTime]), [true, true, 0.4]);
    }
  } finally {
    await page.close();
  }
});

test('a clip whose bytes do not decode does not hold the load', async () => {
  const { page } = await host();
  const a = await load(page, 'data:video/webm;base64,AAAAAAAAAAAAAAAA', 1);
  assert.equal(a.type, 'loaded', a.message);
  await page.close();
});

test('a clip that never arrives does not hold the load', async () => {
  const { page, stalled } = await host();
  const a = await load(page, stalled, 7);
  assert.equal(a.type, 'loaded', a.message);
  assert.equal(a.seq, 7, 'the answer names the load it answers');
  await page.close();
});

test('a load that fails is answered with an error naming it', async () => {
  const { page } = await host();
  // no document and no stage server route for it: the stage cannot open it
  await page.evaluate(() => (window as unknown as { send(m: object): void }).send({ type: 'load', composition: 'no-such-composition', seq: 3 }));
  const h = await page.waitForFunction(
    () => (window as unknown as { answers: Answer[] }).answers.find((m) => m.type === 'error' || m.type === 'loaded'),
    null,
    {
      timeout: 10000,
    },
  );
  const a = (await h.jsonValue()) as Answer;
  assert.equal(a.type, 'error');
  assert.equal(a.seq, 3);
  await page.close();
});

// A stage handed in as HTML with the server as its base (a WebView given a base URL; the served web Studio's preview,
// an about:srcdoc frame) is at about:srcdoc but reads the server's files by its base. A code layer that imports a
// library from the project's media (examples/code's three.js knot) found nothing there and stayed blank.
test('a code layer of a stage loaded as HTML reads its media by the page’s base', async () => {
  const code = createContext(jsonProject('code'));
  const s = await listen(createStageHandler(code.project), 0);
  const at = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  try {
    await page.goto(`${at}/host`);
    const html = (await (await fetch(`${at}/runtime/stage.html`)).text()).replace('<head>', `<head><base href="${at}/runtime/stage.html">`);
    await page.evaluate((html) => {
      const w = window as unknown as { answers: Answer[]; send(m: object): void };
      w.answers = [];
      const f = document.createElement('iframe');
      f.id = 'stage';
      f.style.cssText = 'width:640px;height:360px;border:0';
      f.srcdoc = html;
      addEventListener('message', (e) => e.source === f.contentWindow && w.answers.push(JSON.parse(e.data)));
      w.send = (m) => f.contentWindow!.postMessage(JSON.stringify(m), '*');
      document.body.appendChild(f);
    }, html);
    await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'hello'));
    await page.evaluate(() => {
      const w = window as unknown as { send(m: object): void };
      w.send({ type: 'frame', t: 2 });
      w.send({ type: 'load', composition: 'code', theme: 'light', seq: 1 });
    });
    await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'loaded' && m.seq === 1), null, {
      timeout: 30000,
    });
    // the knot's page imported three.js from /media/ and drew by its own seek. The layer marks how it drove the page
    // once the page answers its first seek, which on a busy machine (the render tests run beside each other) can come
    // after the stage says loaded: wait for the mark, then read it
    const knot = page.frameLocator('#stage').locator('[data-layer="knot"] iframe[data-drive]');
    await knot.waitFor({ state: 'attached', timeout: 30000 });
    const drive = await knot.evaluate((f) => (f as HTMLIFrameElement).dataset.drive);
    assert.equal(drive, 'seek', 'the three.js page loaded its library from the project’s media');
  } finally {
    await page.close();
    s.close();
  }
});

// NSH's web target on `moga serve` hands the stage in the same way (an about:srcdoc frame, no origin of its own, the
// server as its base). Since #685 a page of no origin asked for no footage, so every video layer there was black: a
// stage that fetched its document from its server asks that server for footage stills too. The web version's stage,
// handed its document, still asks for none (its /footage is a 404 across origins).
test('a sandboxed stage shows project pictures under an adjustment and can seek footage from its server', async () => {
  const clips = createContext(tmpProject());
  const dir = clips.project.dir;
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=320x180:rate=30:duration=1',
    '-pix_fmt',
    'yuv420p',
    path.join(dir, 'media', 'clip.mp4'),
  ]);
  fs.writeFileSync(
    path.join(dir, 'media', 'red.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="red"/></svg>',
  );
  const graded = {
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2, background: '#fff' },
    elements: [
      ...doc('/media/clip.mp4').scenes[0]!.layers,
      { id: 'picture', type: 'image', props: { src: '/media/red.svg', w: 64, h: 64, x: 32, y: 32 } },
      { id: 'grade', type: 'adjustment', props: { contrast: 0.1 } },
    ],
  };
  fs.writeFileSync(path.join(dir, 'compositions', 'clip.json'), JSON.stringify(graded));
  // as `moga serve` serves it: open across origins, which a frame of no origin needs for its module scripts
  const s = await listen(createHandler(clips.project, { ctx: clips }), 0);
  const at = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  const html = (await (await fetch(`${at}/runtime/stage.html`)).text()).replace('<head>', `<head><base href="${at}/runtime/stage.html">`);
  const run = async (load: object) => {
    const page = await browser.newPage({
      viewport: { width: 640, height: 400 },
    });
    const footage: string[] = [];
    page.on('request', (r) => r.url().includes('/footage?') && footage.push(r.url()));
    await page.goto(`${at}/host`);
    await page.evaluate((html) => {
      const w = window as unknown as {
        answers: Answer[];
        send(m: object): void;
      };
      w.answers = [];
      const f = document.createElement('iframe');
      f.id = 'stage';
      f.style.cssText = 'width:320px;height:180px;border:0';
      // sandboxed as NSH's web view is: no origin of its own
      f.sandbox.add('allow-scripts');
      f.srcdoc = html;
      addEventListener('message', (e) => e.source === f.contentWindow && w.answers.push(JSON.parse(e.data)));
      w.send = (m) => f.contentWindow!.postMessage(JSON.stringify(m), '*');
      document.body.appendChild(f);
    }, html);
    await page.waitForFunction(() => (window as unknown as { answers: Answer[] }).answers.some((m) => m.type === 'hello'));
    await page.evaluate((load) => {
      const w = window as unknown as { send(m: object): void };
      w.send({ type: 'frame', t: 0.5 });
      w.send({ ...load, type: 'load', theme: 'light', seq: 1 });
    }, load);
    await page.waitForFunction(
      () => (window as unknown as { answers: Answer[] }).answers.some((m) => m.seq === 1 && (m.type === 'loaded' || m.type === 'error')),
      null,
      {
        timeout: 30000,
      },
    );
    const answer = await page.evaluate(() => (window as unknown as { answers: Answer[] }).answers.find((m) => m.seq === 1 && m.type !== 'progress')!);
    assert.equal(answer.type, 'loaded', answer.message);
    return {
      page,
      footage,
      stage: page.frames().find((f) => f !== page.mainFrame())!,
    };
  };
  try {
    const own = await run({ composition: 'clip' });
    // the still for the frame shown arrives and is in the layer
    await own.stage.waitForFunction(
      () => {
        const img = document.querySelector<HTMLImageElement>('[data-layer="clip"] img');
        return !!img && img.complete && img.naturalWidth > 0;
      },
      null,
      { timeout: 30000 },
    );
    assert.ok(own.footage.length > 0, 'the stage asked its server for footage');
    await own.stage.evaluate(async () => {
      await window.renderFrameIndex(15);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    const { data, width, height } = PNG.sync.read(await own.stage.locator('#stage').screenshot());
    const atPixel = (Math.floor((height * 32) / 180) * width + Math.floor((width * 32) / 320)) * 4;
    assert.deepEqual([...data.subarray(atPixel, atPixel + 3)], [255, 0, 0], 'the paused graded frame contains the red picture');
    await own.page.close();

    const handed = await run({
      composition: 'clip',
      doc: doc('/media/clip.mp4'),
    });
    await handed.page.waitForTimeout(1000);
    assert.deepEqual(handed.footage, [], 'a stage handed its document asks no server for footage');
    await handed.page.close();
  } finally {
    s.close();
  }
});

const codeHtml = `<canvas width="320" height="180" style="width:100%;height:100%"></canvas>
  <script>function seek(_t, params) {
     const g = document.querySelector('canvas').getContext('2d');
     g.fillStyle = Number(params.turn) > 1 ? '#04ca8c' : '#e33b70';
     g.fillRect(0,0,320,180);
     document.documentElement.dataset.turn = params.turn;
  }</script>`;
const stageMeta = { width: 320, height: 180, fps: 30, duration: 2, theme: 'light' as const };
const sourceDoc = (turn: number, html = codeHtml) => ({
  version: 2,
  meta: stageMeta,
  elements: [
    {
      id: 'rig',
      type: 'code',
      end: 2,
      props: { html, drive: 'seek', x: 160, y: 90, w: 320, h: 180, params: { turn: { type: 'number', min: 0, max: 10, default: 1 } }, 'param:turn': turn },
    },
  ],
});

async function sendStage(page: Page, data: object) {
  await page.evaluate((data) => (window as unknown as { send(m: object): void }).send(data), data);
}
async function loadedStage(page: Page, seq: number) {
  await page.waitForFunction((s) => (window as unknown as { answers: Answer[] }).answers.some((a) => a.type === 'loaded' && a.seq === s), seq);
}
const shownTurn = (p: Page, turn: number) =>
  p.frameLocator('#stage').frameLocator('[data-layer=rig] iframe').locator(`html[data-turn="${turn}"]`).waitFor({ state: 'attached' });

test('saving a live code keyframe keeps its already-painted frame and accepts the persisted value', async () => {
  const code = createContext(tmpProject());
  fs.writeFileSync(path.join(code.project.dir, 'compositions/lifecycle.json'), JSON.stringify(sourceDoc(1)));
  const s = await listen(createHandler(code.project, { ctx: code, registry }), 0);
  const baseUrl = `http://127.0.0.1:${(s.address() as { port: number }).port}`;
  const { page } = await host();
  try {
    await page.route('**/api/stage?composition=lifecycle*', async (route) => {
      const original = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: baseUrl + original.pathname + original.search }) });
    });
    const stage = page.frameLocator('#stage');
    const frame = stage.locator('[data-layer=rig] iframe');
    await sendStage(page, { type: 'load', composition: 'lifecycle', seq: 1 });
    await loadedStage(page, 1);
    await shownTurn(page, 1);
    await frame.evaluate((el) => ((el as HTMLElement).dataset.keep = 'the-same-frame'));
    await sendStage(page, { type: 'frame', t: 1 });
    await sendStage(page, { type: 'tune', tune: { rig: { 'param:turn': 2 } } });
    await shownTurn(page, 2);
    const before = await frame.screenshot();
    const written = await fetch(baseUrl + '/api/ops/set_param', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ composition: 'lifecycle', element: 'rig', name: 'turn', t: 1, value: 2 }),
    });
    assert.equal((await written.json()).ok, true);
    await sendStage(page, { type: 'load', composition: 'lifecycle', seq: 2, tune: null });
    await loadedStage(page, 2);
    await shownTurn(page, 2);
    assert.equal(await frame.getAttribute('data-keep'), 'the-same-frame');
    assert.deepEqual(await frame.screenshot(), before, 'the submitted value paints the exact same pixels');
  } finally {
    await page.close();
    s.close();
  }
});

test('trimming a layer, adding and editing a Y keyframe, and undoing it preserve the painted view', async () => {
  const { page } = await host();
  try {
    const doc = sourceDoc(1);
    const layer = doc.elements[0]!;
    const key = (value: number) => ({ prop: 'y', from: value, to: value, at: 0 });
    const revisions = [
      layer,
      { ...layer, end: 1.8 },
      { ...layer, end: 1.8, anim: [key(90)] },
      { ...layer, end: 1.8, anim: [key(120)] },
      { ...layer, end: 1.8, anim: [key(90)] },
    ];
    const el = page.frameLocator('#stage').locator('[data-layer=rig]');
    for (const [i, edited] of revisions.entries()) {
      await sendStage(page, { type: 'load', composition: 'lifecycle', seq: i + 1, doc: { ...doc, elements: [edited] }, tokens: {} });
      await loadedStage(page, i + 1);
      if (i === 0) await el.locator('iframe').evaluate((f) => f.setAttribute('data-painted', '1'));
      assert.equal(await el.locator('iframe').getAttribute('data-painted'), '1');
      const y = await el.evaluate((node) => (node as HTMLElement).style.transform);
      assert.match(y, i === 3 ? /120px/ : /90px/);
    }
  } finally {
    await page.close();
  }
});

test('a second live edit while the first is painting keeps the mounted code frame', async () => {
  const { page } = await host();
  try {
    const html = codeHtml.replace(
      'document.documentElement.dataset.turn = params.turn;',
      `document.documentElement.dataset.turn = params.turn;
      if (Number(params.turn) === 2) return new Promise(resolve => { window.finishSeek = resolve; });`,
    );
    const edit = (turn: number) => sendStage(page, { type: 'load', composition: 'lifecycle', seq: turn, doc: sourceDoc(turn, html), tokens: {} });
    await edit(1);
    await loadedStage(page, 1);
    const frame = page.frameLocator('#stage').locator('[data-layer=rig] iframe');
    await frame.evaluate((el) => el.setAttribute('data-painted', '1'));
    await edit(2);
    await shownTurn(page, 2);
    await edit(3);
    // The superseding request can install before this older seek settles.
    const stage = page.frame({ url: /runtime\/stage.html/ })!;
    await stage.waitForFunction(() => (window as any).MOGA.compiled.doc.elements[0].props['param:turn'] === 3);
    assert.equal(await frame.getAttribute('data-painted'), '1');
    await page
      .frameLocator('#stage')
      .frameLocator('[data-layer=rig] iframe')
      .locator('html')
      .evaluate(() => (window as any).finishSeek());
    await loadedStage(page, 3);
    await shownTurn(page, 3);
  } finally {
    await page.close();
  }
});

test('sparse layers leave and return on the first paint after a seek, transition or paused edit', async () => {
  const marks: Layer[] = Array.from({ length: 96 }, (_, i) => ({
    id: 'mark-' + i,
    type: i % 2 ? 'text' : 'shape',
    start: i + 'f',
    end: i + 1 + 'f',
    props: { text: String(i), x: 160, y: 90 },
  }));
  const rig: Layer = { id: 'rig', type: 'code', end: '110f', props: { html: codeHtml, drive: 'seek', 'param:turn': 1, w: 320, h: 180 } };
  const doc: Doc = {
    version: 2,
    meta: { ...stageMeta, duration: '110f' },
    elements: [
      { id: 'marks', type: 'composition', end: '96f', elements: marks },
      { id: 'next', type: 'composition', start: '96f', end: '110f', transition: { type: 'fade', dur: '8f' }, elements: [] },
      rig,
    ],
  };
  const { page } = await host();
  try {
    const stage = page.frame({ url: /runtime\/stage.html/ })!;
    const loadAt = (n: number) => stage.evaluate(({ doc, n }) => window.MOGA.load(doc, {}, { live: true, at: n / 30, previewKey: 'marks' }), { doc, n });
    const mounted = () => stage.locator('[data-layer^="mark-"]').evaluateAll((nodes) => nodes.map((e) => (e as HTMLElement).dataset.layer));
    await loadAt(0);
    for (const n of [31, 32, 95, 97, 103, 104, 2, 78, 78, 3]) {
      await stage.evaluate((n) => window.renderFrameIndex(n), n);
      assert.deepEqual(await mounted(), n < 104 ? ['mark-' + Math.min(n, 95)] : [], 'frame ' + n);
    }

    // Saving just a code parameter reuses the DOM while replacing its compiled groups.
    const iframe = stage.locator('[data-layer=rig] iframe');
    await iframe.evaluate((el) => el.setAttribute('data-kept', 'yes'));
    rig.props!['param:turn'] = 2;
    await loadAt(80);
    assert.equal(await iframe.getAttribute('data-kept'), 'yes');
    assert.deepEqual(await mounted(), ['mark-80']);

    // A structural edit moves a second block under the paused playhead, in document order.
    marks[2]!.start = '80f';
    marks[2]!.end = '81f';
    await loadAt(80);
    assert.deepEqual(await mounted(), ['mark-2', 'mark-80']);
  } finally {
    await page.close();
  }
});

test('structural replacements dispose sandbox listeners and cancel old seek deadlines', async () => {
  const { page } = await host();
  try {
    const stage = page.frame({ url: /runtime\/stage.html/ })!;
    await stage.evaluate(() => {
      const originalAdd = window.addEventListener.bind(window),
        originalRemove = window.removeEventListener.bind(window);
      const live = new Set<unknown>();
      window.addEventListener = (type: string, f: any, opts?: any) => {
        if (type === 'message') live.add(f);
        originalAdd(type, f, opts);
      };
      window.removeEventListener = (type: string, f: any, opts?: any) => {
        if (type === 'message') live.delete(f);
        originalRemove(type, f, opts);
      };
      const clock: { setTimeout(f: TimerHandler, ms?: number, ...args: unknown[]): number; clearTimeout(handle?: number): void } = window;
      const timer = clock.setTimeout.bind(window),
        clear = clock.clearTimeout.bind(window);
      const seeking = new Set<number>();
      clock.setTimeout = (f, time, ...args: unknown[]) => {
        const handle = timer(f, time, ...args);
        if (time === 20000) seeking.add(handle);
        return handle;
      };
      clock.clearTimeout = (handle) => {
        seeking.delete(handle ?? 0);
        clear(handle);
      };
      Object.assign(window, { countFrames: () => live.size, seeking: () => seeking.size });
    });
    for (let seq = 1; seq <= 6; seq++) {
      await sendStage(page, { type: 'load', composition: 'lifecycle', seq, doc: sourceDoc(seq, codeHtml + `<!-- ${seq} -->`), tokens: {} });
      await loadedStage(page, seq);
      await shownTurn(page, seq);
      assert.equal(await stage.locator('[data-layer=rig] iframe').count(), 1);
      assert.equal(await stage.evaluate(() => (window as any).countFrames()), 1);
      assert.equal(await stage.evaluate(() => (window as any).seeking()), 0);
    }
    const stalled = sourceDoc(7, '<script>window.seek = () => new Promise(() => {});</script>');
    await sendStage(page, { type: 'load', composition: 'lifecycle', seq: 7, doc: stalled, tokens: {} });
    await stage.waitForFunction(() => (window as any).seeking() === 1);
    await sendStage(page, { type: 'load', composition: 'lifecycle', seq: 8, doc: sourceDoc(8), tokens: {} });
    await loadedStage(page, 8);
    await shownTurn(page, 8);
    assert.equal(await stage.evaluate(() => (window as any).seeking()), 0, 'does not retain a stalled seek for 20 seconds');
    assert.equal(await stage.evaluate(() => (window as any).countFrames()), 1);
  } finally {
    await page.close();
  }
});

test('a superseded stage load cannot install while the newest document is still fetching', async () => {
  const { page } = await host();
  try {
    const stage = page.frame({ url: /runtime\/stage.html/ })!;
    await sendStage(page, { type: 'load', composition: 'shown', seq: 1, doc: sourceDoc(1), tokens: {} });
    await loadedStage(page, 1);
    await shownTurn(page, 1);
    const slow = {
      version: 2,
      meta: stageMeta,
      elements: [{ id: 'slow', type: 'component', props: { tag: 'delayed-pane' } }],
      components: {
        'delayed-pane': {
          v: '1',
          code: 'await new Promise((r) => { window.releaseComponent = r; }); export default class extends HTMLElement {}',
          props: {},
        },
      },
    };
    await sendStage(page, { type: 'load', composition: 'slow', seq: 2, doc: slow, tokens: {} });
    await stage.waitForFunction(() => !!(window as any).releaseComponent);
    let releaseFetch!: () => void;
    const wait = new Promise<void>((resolve) => (releaseFetch = resolve));
    await page.route('**/api/stage?composition=newest*', async (route) => {
      await wait;
      await route.fulfill({ json: { doc: sourceDoc(3), tokens: {} } });
    });
    const fetchStarted = page.waitForRequest('**/api/stage?composition=newest*');
    await sendStage(page, { type: 'load', composition: 'newest', seq: 3 });
    await fetchStarted;
    await stage.evaluate(async () => {
      (window as any).releaseComponent();
      await customElements.whenDefined('delayed-pane');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await shownTurn(page, 1);
    assert.equal(await stage.locator('[data-layer=slow]').count(), 0);
    releaseFetch();
    await loadedStage(page, 3);
    await shownTurn(page, 3);
    assert.equal(await page.evaluate(() => (window as any).answers.some((a: Answer) => a.type === 'loaded' && a.seq === 2)), false);
  } finally {
    await page.close();
  }
});

test('live and baked code draw at the selected detail in the same box, and exports draw at full detail', async () => {
  const { page } = await host();
  try {
    const html = `<canvas id="gl" style="width:100%;height:100%"></canvas><canvas id="two"></canvas><script>
      const { width, height, logicalWidth, logicalHeight, previewScale } = MOGA_CODE;
      const glCanvas = document.getElementById('gl'), two = document.getElementById('two');
      for (const c of [glCanvas, two]) { c.width = width; c.height = height; }
      const gl = glCanvas.getContext('webgl');
      const ctx = two.getContext('2d');
      window.seek = (t) => {
        gl.clearColor(0, 0.5, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT);
        ctx.fillStyle = '#4269ff'; ctx.fillRect(0, 0, width, height);
        document.body.dataset.drawn = JSON.stringify({
          layout: [logicalWidth, logicalHeight], viewport: [innerWidth, innerHeight],
          gpu: [gl.drawingBufferWidth, gl.drawingBufferHeight],
          canvas: [two.width, two.height], previewScale, t,
        });
      };
    </script>`;
    const base = doc('');
    const d = {
      ...base,
      scenes: [{ ...base.scenes[0], layers: [{ id: 'draw', type: 'code', props: { html, x: 160, y: 90, w: 320, h: 180 } }] }],
    };
    const stage = page.frameLocator('#stage');
    await stage.locator('html').evaluate(() => ((window as unknown as { mogaPictures: boolean }).mogaPictures = true));
    await page.evaluate(() => (window as unknown as { send(m: object): void }).send({ type: 'frame', t: 1 }));
    const sizes = [
      [1, 320, 180, 'live'],
      [0.5, 160, 90, 'live'],
      [0.25, 80, 45, 'live'],
      [0.125, 40, 22, 'live'],
      [0.0625, 20, 11, 'live'],
      [0.5, 160, 90, 'bake'],
      [0.25, 80, 45, 'bake'],
      [0.0625, 320, 180, 'export'],
    ] as const;
    for (const [i, [chosen, width, height, mode]] of sizes.entries()) {
      const seq = i + 1;
      await page.evaluate((m) => (window as unknown as { send(m: object): void }).send(m), {
        type: 'load',
        composition: 'test',
        doc: d,
        tokens: {},
        previewScale: chosen,
        flat: mode !== 'live',
        baking: mode === 'bake',
        seq,
      });
      const ack = (await (
        await page.waitForFunction(
          (seq) => (window as unknown as { answers: Answer[] }).answers.find((a) => ['loaded', 'error'].includes(a.type) && a.seq === seq),
          seq,
        )
      ).jsonValue()) as Answer;
      assert.equal(ack.type, 'loaded', ack.message);
      assert.deepEqual(
        await stage.locator('[data-layer="draw"]').evaluate((el) => {
          const layer = el as HTMLElement & { _code?: { picture?: ImageBitmap } };
          const { picture } = layer._code!;
          return { layout: [layer.offsetWidth, layer.offsetHeight], snapshot: [picture?.width, picture?.height] };
        }),
        { layout: [320, 180], snapshot: [width, height] },
      );
      const paint = stage.frameLocator('[data-layer="draw"] iframe').locator('body[data-drawn]');
      const expected = {
        layout: [320, 180],
        viewport: [320, 180],
        gpu: [width, height],
        canvas: [width, height],
        previewScale: mode === 'export' ? 1 : chosen,
        t: 1,
      };
      assert.deepEqual(JSON.parse((await paint.getAttribute('data-drawn'))!), expected);
    }
  } finally {
    await page.close();
  }
});
